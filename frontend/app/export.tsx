import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Dimensions,
  Alert,
  ActivityIndicator,
  Platform,
  ScrollView,
  Animated,
  Image,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import * as MediaLibrary from "expo-media-library";
import * as Sharing from "expo-sharing";
import ViewShot, { captureRef } from "react-native-view-shot";

import { Colors, Fonts } from "@/src/lib/theme";
import FramedPhoto, { DEFAULT_PHOTO_TRANSFORM } from "@/src/components/FramedPhoto";
import { exportBus, type ExportSnapshot } from "@/src/lib/exportBus";
import {
  EXPORT_PRESETS,
  DEFAULT_EXPORT_PRESET_ID,
  getExportPreset,
  getCanvasComposition,
  getExportComposition,
  EXPORT_CANVAS_SIZE,
  type ExportPreset,
  type ExportPresetId,
} from "@/src/lib/exportPresets";

const { width: SCREEN_W, height: SCREEN_H } = Dimensions.get("window");

// Export rendering is decoupled from device pixel ratio: the off-screen
// replica renders at EXPORT_CANVAS_SIZE (1080) logical points, and iOS /
// Android automatically capture it at native DPR (typically @3×) for
// a 3240×3240 final PNG. We never multiply the view by a DPR — that was
// the iOS drawViewHierarchyInRect crash root cause (see RCA log).

export default function ExportScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [presetId, setPresetId] = useState<ExportPresetId>(DEFAULT_EXPORT_PRESET_ID);
  const [saving, setSaving] = useState(false);
  const [sharing, setSharing] = useState(false);
  // Phase E2 — BEFORE/AFTER preview comparison. `comparing` flips the
  // canvas to render the user's original (unframed) photo in place of
  // the framed presentation. This affects ONLY the on-screen preview;
  // the off-screen ExportCanvas always renders the framed "After"
  // composition, so saved/shared files are unchanged regardless of
  // which side the user is currently inspecting.
  const [comparing, setComparing] = useState(false);
  const compareFade = useRef(new Animated.Value(0)).current; // 0=After, 1=Before
  // Phase E3 — COLLECTOR CARD. When enabled the export composition
  // reserves a strip below the artwork for a gallery-placard with the
  // frame archetype, material, and print size. UNLIKE the Before/After
  // toggle, this DOES alter the exported file: the on-screen preview
  // and the captured PNG both render the card so users see exactly
  // what they're sharing.
  const [collectorCard, setCollectorCard] = useState(false);
  const shotRef = useRef<ViewShot>(null);
  const exportShotRef = useRef<ViewShot>(null);

  // ─── DEV REFRESH HOOK ───────────────────────────────────────────────
  // Subscribe to a global "re-read snapshot" trigger so dev tooling
  // (Playwright verification harness, in-browser console seeding) can
  // populate the export bus and force a snapshot re-read without a full
  // page reload — page reload would reset the module-level _snapshot.
  // No-op in production: nothing in shipping code calls this.
  const [seedTick, setSeedTick] = useState(0);
  // Mount-flag for the export off-screen replica. true ONLY during a
  // capture so we don't keep a heavy 1080-pt node tree alive between
  // captures. Single flag (no DPR multiplication) — iOS/Android capture
  // at native device pixel ratio automatically (~3× on most phones),
  // yielding a 3240×3240 PNG without us having to render a 3240-point
  // view (which crashed iOS drawViewHierarchyInRect, see RCA log).
  const [exportMounted, setExportMounted] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined") return;
    (window as any).__exportRefresh = () => setSeedTick((t) => t + 1);
    return () => { delete (window as any).__exportRefresh; };
  }, []);

  const snapshot = useMemo<ExportSnapshot | null>(
    () => exportBus.read(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [seedTick],
  );

  const preset = useMemo(() => getExportPreset(presetId), [presetId]);

  useEffect(() => {
    return () => {
      // Don't clear the snapshot on unmount — user may navigate back &
      // forward, we want the same export config preserved. Cleared on
      // close button.
    };
  }, []);

  // Hooks that depend on the snapshot must run BEFORE the early return
  // (Rules of Hooks). When snapshot is null, we feed safe placeholder
  // inputs so the memos still execute and we keep a stable hook count.
  const sizeAspect = snapshot ? snapshot.size.width / snapshot.size.height : 1;
  const profileDepth = snapshot
    ? ((snapshot.frame as any).profileDepth as
        | "slim"
        | "medium"
        | "gallery"
        | undefined)
    : undefined;

  // Canvas dimensions — generous breathing room around the frame.
  const canvasW = SCREEN_W;
  const canvasH = SCREEN_H * 0.62;

  // Smart composition for the on-screen PREVIEW only — preview keeps
  // its spacious gallery feel. Export composition is calculated inside
  // ExportCanvas at render time from getExportComposition(). The two
  // pipelines are intentionally decoupled.
  const composition = useMemo(
    () =>
      getCanvasComposition({
        preset,
        canvasW,
        canvasH,
        sizeAspect,
        profileDepth,
        scale: 1,
        withCollectorCard: collectorCard,
      }),
    [preset, canvasW, canvasH, sizeAspect, profileDepth, collectorCard],
  );

  if (!snapshot) {
    return (
      <View style={[styles.root, styles.center]}>
        <Text style={[styles.fallbackTxt, { color: Colors.textPrimary }]}>Nothing to export.</Text>
        <TouchableOpacity onPress={() => router.back()} style={{ marginTop: 16 }}>
          <Text style={{ color: Colors.accent, fontFamily: Fonts.bodyMedium, letterSpacing: 2 }}>CLOSE</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const { photoUri, photoAspect, frame, size, matColor, matWidth, frameWidth } = snapshot;

  const close = () => {
    exportBus.clear();
    router.back();
  };

  /**
   * Phase E2 — toggle between the framed "After" composition and the
   * original "Before" photo in the preview canvas. Uses an opacity
   * crossfade (no layout shift, no Reanimated to keep this side-effect
   * free from the existing capture pipeline). Toggle does NOT mutate
   * the export pipeline — saved/shared output is always the framed
   * presentation regardless of the toggle state.
   */
  const toggleCompare = () => {
    Haptics.selectionAsync().catch(() => {});
    const next = !comparing;
    setComparing(next);
    Animated.timing(compareFade, {
      toValue: next ? 1 : 0,
      duration: 280,
      useNativeDriver: true,
    }).start();
  };

  /**
   * Mount the EXPORT composition (1080×1080 LOGICAL POINTS, artwork-
   * dominant) off-screen, wait for layout/paint to flush, capture as
   * PNG, then unmount.
   *
   * RCA: the previous implementation rendered a 3240-point view and
   * relied on captureRef at native DPR — iOS's drawViewHierarchyInRect
   * crashed because the effective pixel target (3240 pt × 3× DPR =
   * 9720 px) exceeded its capture limit. We now render a fixed 1080-pt
   * square and let iOS/Android capture at their native DPR — typically
   * @3× on phones → 3240×3240 px PNG. Same final resolution, no crash.
   */
  const captureExport = async (): Promise<string> => {
    console.log("[export] captureExport start — preset:", preset.id);
    setExportMounted(true);
    // Three RAFs — first commits state, second commits layout, third
    // ensures paint has flushed. Cheap insurance for slow devices.
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() =>
        requestAnimationFrame(() =>
          requestAnimationFrame(() => resolve()),
        ),
      ),
    );
    // Image-decode + paint stabilisation. 180 ms is sufficient — the
    // node tree is now only 1080-pt (not 3240-pt), so far cheaper.
    await new Promise((r) => setTimeout(r, 180));
    try {
      if (!exportShotRef.current) {
        throw new Error("export capture node not mounted");
      }
      // First try: capture at the device's native DPR. On a @3× iPhone
      // this yields a 3240×3240 PNG. No `width`/`height` options so
      // view-shot uses pixel-perfect native rendering.
      let uri: string;
      try {
        uri = await captureRef(exportShotRef, { format: "png", quality: 1 });
        console.log("[export] captureExport ok (native DPR) — uri:", uri);
      } catch (nativeErr) {
        // Fallback — force a fixed 1080×1080 px output (the OS capture
        // will downscale on its end). Reliably succeeds on devices that
        // choke on the larger native-DPR capture.
        console.warn("[export] native-DPR capture failed, forcing 1080×1080:", nativeErr);
        uri = await captureRef(exportShotRef, {
          format: "png",
          quality: 1,
          width: EXPORT_CANVAS_SIZE,
          height: EXPORT_CANVAS_SIZE,
        });
        console.log("[export] captureExport ok (forced 1080) — uri:", uri);
      }
      if (!uri || typeof uri !== "string") {
        throw new Error("captureRef returned invalid URI");
      }
      return uri;
    } finally {
      setExportMounted(false);
    }
  };

  // Alias retained for the save/share call sites (no behaviour change).
  const captureForExport = captureExport;

  const saveToPhotos = async () => {
    if (saving) return;
    setSaving(true);
    console.log("[export] saveToPhotos invoked");
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    try {
      const perm = await MediaLibrary.requestPermissionsAsync();
      console.log("[export] media perm:", perm.status, "granted:", perm.granted);
      if (!perm.granted) {
        Alert.alert("Permission Needed", "Allow media library access to save the image.");
        return;
      }
      const uri = await captureForExport();
      console.log("[export] saving uri to library:", uri);
      const asset = await MediaLibrary.saveToLibraryAsync(uri);
      console.log("[export] saveToLibraryAsync result:", asset);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      Alert.alert("Saved", "Your composition is in your photo library.");
    } catch (err) {
      // Surface the real error so the user (and us) can see exactly
      // what went wrong instead of a generic "try again".
      const msg = err instanceof Error ? err.message : String(err);
      console.error("[export] saveToPhotos failed:", msg, err);
      Alert.alert("Export failed", msg || "Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const share = async () => {
    if (sharing) return;
    setSharing(true);
    console.log("[export] share invoked");
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    try {
      const uri = await captureForExport();
      const available = await Sharing.isAvailableAsync();
      console.log("[export] Sharing.isAvailableAsync:", available);
      if (!available) {
        Alert.alert("Share unavailable", "Sharing isn't available on this device. Try Save to Photos.");
        return;
      }
      console.log("[export] invoking shareAsync with uri:", uri);
      await Sharing.shareAsync(uri, {
        mimeType: "image/png",
        dialogTitle: `${frame.name} · ${size.label}`,
      });
      console.log("[export] shareAsync resolved (user dismissed or completed)");
    } catch (err) {
      // shareAsync rejects on user cancel — that's normal, don't alert.
      // But surface anything else for debugging.
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes("cancel") || msg.toLowerCase().includes("dismiss")) {
        console.log("[export] share cancelled by user");
      } else {
        console.error("[export] share failed:", msg, err);
        Alert.alert("Share failed", msg || "Please try again.");
      }
    } finally {
      setSharing(false);
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: preset.chromeBg }]} testID="export-screen">
      {/* Header — chrome adapts to the active preset so the mood reads
          coherently from the top of the screen through to the canvas. */}
      <View style={[styles.header, { paddingTop: insets.top + 10, backgroundColor: preset.chromeBg, borderBottomColor: preset.ink.border }]}>
        <TouchableOpacity
          onPress={close}
          style={styles.headerBtn}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          testID="export-close"
        >
          <Ionicons name="close" size={22} color={preset.ink.primary} />
        </TouchableOpacity>
        <View style={styles.headerCenter}>
          <Text style={[styles.headerLabel, { color: preset.ink.secondary }]}>EXPORT</Text>
          <Text style={[styles.headerTitle, { color: preset.ink.primary }]} numberOfLines={1}>
            {frame.name} · {size.label}
          </Text>
        </View>
        {/* Resolution badge — subtle premium tell */}
        <View style={styles.headerBtn}>
          <Text style={[styles.resBadge, { color: preset.ink.secondary }]}>HD</Text>
        </View>
      </View>

      {/* CANVAS — full-bleed export preview. Wraps the ViewShot in a
          relatively-positioned container so we can overlay the Before/
          After toggle pill at the canvas's bottom without it being
          captured by the (unused, on-screen) ViewShot. */}
      <View style={[styles.canvas, { width: canvasW, height: canvasH, backgroundColor: preset.canvas }]}>
        <ViewShot
          ref={shotRef}
          options={{ format: "png", quality: 1 }}
          style={{ width: "100%", height: "100%", alignItems: "center", justifyContent: "center" }}
        >
          {/* AFTER layer — framed presentation. Fades OUT to 0 when
              the user requests the Before view. absoluteFill so both
              layers occupy identical bounds (no shift during fade). */}
          <Animated.View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFillObject,
              styles.compareLayer,
              { opacity: compareFade.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) },
            ]}
          >
            <CanvasInterior
              preset={preset}
              scale={1}
              previewBudgetW={composition.previewBudgetW}
              previewBudgetH={composition.previewBudgetH}
              shadow={composition.shadow}
              photoUri={photoUri}
              frame={frame}
              size={size}
              sizeAspect={sizeAspect}
              matWidth={matWidth}
              matColor={matColor}
              frameWidth={frameWidth}
              photoAspect={photoAspect}
              withCollectorCard={collectorCard}
            />
          </Animated.View>

          {/* BEFORE layer — original uncropped photo at natural aspect,
              displayed within the same outer budget as the framed piece
              so the transition feels like a respectful "lifting of the
              frame" rather than a layout swap. Subtle preset-tinted
              shadow keeps it grounded; small hairline ring + "ORIGINAL"
              caption make clear this is the source file. */}
          <Animated.View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFillObject,
              styles.compareLayer,
              { opacity: compareFade },
            ]}
          >
            <OriginalPreview
              preset={preset}
              budgetW={composition.previewBudgetW}
              budgetH={composition.previewBudgetH}
              shadow={composition.shadow}
              photoUri={photoUri}
              photoAspect={photoAspect}
            />
          </Animated.View>
        </ViewShot>

        {/* Compare toggle pill — quiet two-segment control. Lives in the
            canvas but outside the ViewShot, so it never appears in any
            on-screen capture (and is irrelevant to the off-screen
            export pipeline by design). */}
        <CompareTogglePill
          preset={preset}
          comparing={comparing}
          onToggle={toggleCompare}
        />
      </View>

      {/* EXPORT OFF-SCREEN REPLICA — mounted ONLY during capture (when
          exportMounted is true). 1080×1080 LOGICAL POINTS — iOS/Android
          capture at native DPR (typically @3×), producing a 3240×3240
          px PNG without us rendering a 3240-point view (which was the
          drawViewHierarchyInRect crash root cause). */}
      {exportMounted && (
        <View
          style={[
            styles.hiResStage,
            {
              width: EXPORT_CANVAS_SIZE,
              height: EXPORT_CANVAS_SIZE,
            },
          ]}
        >
          <ViewShot
            ref={exportShotRef}
            options={{ format: "png", quality: 1 }}
            style={{
              width: EXPORT_CANVAS_SIZE,
              height: EXPORT_CANVAS_SIZE,
            }}
          >
            <ExportCanvas
              preset={preset}
              sizeAspect={sizeAspect}
              photoUri={photoUri}
              frame={frame}
              size={size}
              matWidth={matWidth}
              matColor={matColor}
              frameWidth={frameWidth}
              photoAspect={photoAspect}
              withCollectorCard={collectorCard}
            />
          </ViewShot>
        </View>
      )}

      {/* Quiet busy overlay while we render & write the hi-res file */}
      {(saving || sharing) && (
        <View pointerEvents="auto" style={[styles.busyOverlay, { backgroundColor: preset.tone === "dark" ? "rgba(28,28,26,0.65)" : "rgba(244,239,230,0.55)" }]}>
          <View style={[styles.busyPill, { backgroundColor: preset.chromeBg, borderColor: preset.ink.border }]}>
            <ActivityIndicator color={preset.ink.primary} size="small" />
            <Text style={[styles.busyTxt, { color: preset.ink.primary }]}>PREPARING HI-RES EXPORT</Text>
          </View>
        </View>
      )}

      {/* PRESENTATION MODE SELECTOR — the 4 curated environments. Each
          card carries a swatch + name + atmosphere subtitle so the mode
          choice feels like selecting a gallery, not toggling a UI option. */}
      <View style={[styles.bottomDock, { paddingBottom: insets.bottom + 12, backgroundColor: preset.chromeBg }]}>
        <Text style={[styles.dockLabel, { color: preset.ink.secondary }]}>PRESENTATION MODE</Text>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.modeRow}
          style={styles.modeScroll}
        >
          {EXPORT_PRESETS.map((p) => {
            const active = p.id === presetId;
            return (
              <TouchableOpacity
                key={p.id}
                onPress={() => {
                  Haptics.selectionAsync().catch(() => {});
                  setPresetId(p.id);
                }}
                style={[
                  styles.modeCard,
                  {
                    borderColor: active ? preset.ink.primary : preset.ink.border,
                    backgroundColor: active ? preset.canvas : "transparent",
                  },
                ]}
                testID={`export-mode-${p.id}`}
                activeOpacity={0.85}
              >
                <View style={[styles.modeSwatch, { backgroundColor: p.canvas, borderColor: preset.ink.border }]}>
                  {/* Miniature representation of a framed piece — a thin
                      inner rectangle that reads as "presentation" not "swatch". */}
                  <View style={[styles.modeSwatchInner, { backgroundColor: p.tone === "dark" ? "#E8E2D6" : "#3A2E20" }]} />
                </View>
                <Text style={[styles.modeName, { color: preset.ink.primary }]}>{p.name}</Text>
                <Text style={[styles.modeSubtitle, { color: preset.ink.secondary }]}>{p.subtitle}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* COLLECTOR CARD toggle — quiet row above the action buttons.
            Unlike the Before/After comparison toggle (preview-only),
            this DOES change the exported file: a small gallery placard
            with the frame archetype, material, and print size is
            included beside the artwork. */}
        <TouchableOpacity
          onPress={() => {
            Haptics.selectionAsync().catch(() => {});
            setCollectorCard((v) => !v);
          }}
          activeOpacity={0.85}
          style={[
            styles.cardToggleRow,
            { borderColor: preset.ink.border },
          ]}
          testID="export-collector-toggle"
        >
          <View
            style={[
              styles.cardToggleCheckbox,
              {
                borderColor: collectorCard ? preset.ink.primary : preset.ink.border,
                backgroundColor: collectorCard ? preset.ink.primary : "transparent",
              },
            ]}
          >
            {collectorCard ? (
              <Ionicons name="checkmark" size={11} color={preset.ink.onPrimaryBtn} />
            ) : null}
          </View>
          <View style={styles.cardToggleLabels}>
            <Text style={[styles.cardToggleTitle, { color: preset.ink.primary }]}>
              COLLECTOR CARD
            </Text>
            <Text style={[styles.cardToggleSubtitle, { color: preset.ink.secondary }]}>
              Add a gallery placard with frame · material · size
            </Text>
          </View>
        </TouchableOpacity>

        <View style={styles.actionRow}>
          <TouchableOpacity
            onPress={share}
            disabled={sharing || saving}
            style={[
              styles.actionBtn,
              styles.actionSecondary,
              { borderColor: preset.ink.border },
              (sharing || saving) && styles.actionBtnDisabled,
            ]}
            testID="export-share"
            activeOpacity={0.85}
          >
            {sharing ? (
              <ActivityIndicator color={preset.ink.primary} size="small" />
            ) : (
              <>
                <Ionicons name="share-outline" size={16} color={preset.ink.primary} />
                <Text style={[styles.actionSecondaryTxt, { color: preset.ink.primary }]}>SHARE</Text>
              </>
            )}
          </TouchableOpacity>
          <TouchableOpacity
            onPress={saveToPhotos}
            disabled={saving || sharing}
            style={[
              styles.actionBtn,
              styles.actionPrimary,
              { backgroundColor: preset.ink.primaryBtnBg },
              (saving || sharing) && styles.actionBtnDisabled,
            ]}
            testID="export-save"
            activeOpacity={0.85}
          >
            {saving ? (
              <ActivityIndicator color={preset.ink.onPrimaryBtn} size="small" />
            ) : (
              <>
                <Ionicons name="download-outline" size={16} color={preset.ink.onPrimaryBtn} />
                <Text style={[styles.actionPrimaryTxt, { color: preset.ink.onPrimaryBtn }]}>SAVE TO PHOTOS</Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

// ─────────────────────────────────────────────────────────────────────────
// OriginalPreview — Phase E2 "Before" layer for the comparison toggle.
//
// Shows the user's source photo at its natural aspect ratio inside the
// same outer budget allocated to the framed piece. Uses resizeMode
// "contain" so the photo is never cropped — the whole point of a
// before/after is to honestly show what they uploaded. A soft
// preset-tinted shadow + thin hairline ring keep it grounded so the
// fade transition reads as "lifting the frame off" rather than a UI
// state swap. A tiny "ORIGINAL" caption sits beneath the photo to give
// the moment a quiet editorial label.
// ─────────────────────────────────────────────────────────────────────────
type OriginalPreviewProps = {
  preset: ExportPreset;
  budgetW: number;
  budgetH: number;
  shadow: { color: string; opacity: number; radius: number; offsetY: number };
  photoUri: string;
  photoAspect: number;
};

function OriginalPreview({
  preset,
  budgetW,
  budgetH,
  shadow,
  photoUri,
  photoAspect,
}: OriginalPreviewProps) {
  // Fit the photo's natural aspect inside the budget rect.
  const aspect = photoAspect && photoAspect > 0 ? photoAspect : 1;
  let w = budgetW;
  let h = w / aspect;
  if (h > budgetH) {
    h = budgetH;
    w = h * aspect;
  }
  // Slight inset so the original feels a touch smaller than the framed
  // piece — sets up a quiet "before it was art, it was a photo" beat.
  const inset = 0.94;
  w *= inset;
  h *= inset;

  // Shadow is softer than the framed piece's so the original reads as
  // "uncomposed" — not bad, just less weighty.
  const lightShadow = {
    color: shadow.color,
    opacity: shadow.opacity * 0.55,
    radius: shadow.radius * 0.7,
    offsetY: Math.round(shadow.offsetY * 0.65),
  };

  return (
    <View style={styles.originalCenter}>
      <View style={[studioShadowFromPreset(lightShadow), { width: w, height: h, backgroundColor: preset.canvas }]}>
        <Image
          source={{ uri: photoUri }}
          style={{ width: "100%", height: "100%" }}
          resizeMode="cover"
        />
        {/* Hairline ring — gives the bare photo a quiet "print on paper"
            edge so it doesn't look like it's floating in the canvas. */}
        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFillObject,
            { borderWidth: StyleSheet.hairlineWidth, borderColor: preset.ink.border },
          ]}
        />
      </View>
      <Text style={[styles.originalCaption, { color: preset.ink.secondary }]}>ORIGINAL</Text>
    </View>
  );
}

// ─────────────────────────────────────────────────────────────────────────
// CompareTogglePill — quiet two-segment selector that flips the canvas
// between the framed presentation and the original photo. Sits at the
// bottom-center of the canvas. Designed to read as a viewer control,
// not as something that mutates the export — saved/shared output is
// always the framed "After" composition.
// ─────────────────────────────────────────────────────────────────────────
type CompareTogglePillProps = {
  preset: ExportPreset;
  comparing: boolean;
  onToggle: () => void;
};

function CompareTogglePill({ preset, comparing, onToggle }: CompareTogglePillProps) {
  return (
    <View
      pointerEvents="box-none"
      style={styles.comparePillWrap}
    >
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={onToggle}
        style={[
          styles.comparePill,
          {
            backgroundColor: preset.chromeBg,
            borderColor: preset.ink.border,
          },
        ]}
        testID="export-compare-toggle"
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      >
        <View
          style={[
            styles.compareSegment,
            comparing && { backgroundColor: preset.ink.primaryBtnBg },
          ]}
        >
          <Text
            style={[
              styles.compareSegmentTxt,
              { color: comparing ? preset.ink.onPrimaryBtn : preset.ink.secondary },
            ]}
          >
            BEFORE
          </Text>
        </View>
        <View
          style={[
            styles.compareSegment,
            !comparing && { backgroundColor: preset.ink.primaryBtnBg },
          ]}
        >
          <Text
            style={[
              styles.compareSegmentTxt,
              { color: !comparing ? preset.ink.onPrimaryBtn : preset.ink.secondary },
            ]}
          >
            AFTER
          </Text>
        </View>
      </TouchableOpacity>
    </View>
  );
}

// ─────────────────────────────────────────────────────────────────────────
// CanvasInterior — the SAME layout rendered both for the on-screen 1× view
// and the off-screen Nx hi-res capture. Everything that has a px size is
// multiplied by `scale` so the captured image is true-pixel sharp instead
// of being a blurry up-sample of the on-screen bitmap.
//
// Reads its presentation atmosphere (canvas color, vignette tint, shadow
// softness, breathing-room budget) from the active ExportPreset so a
// single mode change re-orchestrates the entire composition.
// ─────────────────────────────────────────────────────────────────────────
type CanvasInteriorProps = {
  preset: ExportPreset;
  scale: number;
  previewBudgetW: number;
  previewBudgetH: number;
  shadow: { color: string; opacity: number; radius: number; offsetY: number };
  photoUri: string;
  frame: ExportSnapshot["frame"];
  size: ExportSnapshot["size"];
  sizeAspect: number;
  matWidth: number;
  matColor: string;
  frameWidth: number;
  photoAspect: number;
  withCollectorCard?: boolean;
};

function CanvasInterior({
  preset,
  scale,
  previewBudgetW,
  previewBudgetH,
  shadow,
  photoUri,
  frame,
  size,
  sizeAspect,
  matWidth,
  matColor,
  frameWidth,
  photoAspect,
  withCollectorCard,
}: CanvasInteriorProps) {
  // Vignette base sizes — the soft radial darkening at the canvas corners.
  // Charcoal Studio uses larger, denser vignettes so the soft-dark wall
  // gets a touch of atmospheric depth without ever sliding into "void".
  const vignetteTLSize = (preset.tone === "dark" ? 260 : 220) * scale;
  const vignetteBRSize = (preset.tone === "dark" ? 320 : 280) * scale;

  return (
    <>
      {/* Soft corner vignette — top-left + bottom-right. Adds gallery-wall
          ambience without darkening the canvas as a whole. */}
      <View
        pointerEvents="none"
        style={[
          styles.canvasVignetteBase,
          {
            backgroundColor: preset.vignette,
            top: 0,
            left: 0,
            width: vignetteTLSize,
            height: vignetteTLSize,
            borderRadius: vignetteTLSize,
            opacity: preset.vignetteOpacity * 0.85,
            transform: [
              { translateX: -vignetteTLSize / 2 },
              { translateY: -vignetteTLSize / 2 },
            ],
          },
        ]}
      />
      <View
        pointerEvents="none"
        style={[
          styles.canvasVignetteBase,
          {
            backgroundColor: preset.vignette,
            bottom: 0,
            right: 0,
            width: vignetteBRSize,
            height: vignetteBRSize,
            borderRadius: vignetteBRSize,
            opacity: preset.vignetteOpacity,
            transform: [
              { translateX: vignetteBRSize / 2 },
              { translateY: vignetteBRSize / 2 },
            ],
          },
        ]}
      />

      {/* Soft studio drop shadow + framed artwork. Shadow values are the
          preset's calibrated values pre-scaled for the current DPR — so
          the captured hi-res PNG has the same proportional softness as
          the on-screen preview, not a blurry up-sample.

          When collector card is on, the artwork + card stack as a
          vertical column so the card sits as the closing line of a
          gallery placard composition. The outer flex centering
          (provided by the parent ViewShot wrapper) keeps the stack
          centered in the canvas. */}
      <View style={styles.canvasContentStack}>
        <View style={[styles.artworkWrap, studioShadowFromPreset(shadow)]}>
          <FramedPhoto
            photoUri={photoUri}
            frame={frame}
            containerWidth={previewBudgetW}
            containerHeight={previewBudgetH}
            aspect={sizeAspect}
            matWidth={matWidth}
            matColor={matColor}
            frameWidth={frameWidth}
            photoTransform={DEFAULT_PHOTO_TRANSFORM}
            photoAspect={photoAspect}
            photoLockedLayout
            printDimensions={{ width: size.width, height: size.height }}
            showShadow={false}
            showGlassReflection={false}
          />
        </View>
        {withCollectorCard ? (
          <View style={[styles.previewCardWrap, { width: previewBudgetW }]}>
            <InventoryCard
              preset={preset}
              frame={frame}
              size={size}
              scale={scale * 0.45}
            />
          </View>
        ) : null}
      </View>
    </>
  );
}

/**
 * humanizeMaterial — turns a backend material slug like "natural-oak"
 * or "matte-aluminum" into a gallery-card-readable string ("Natural
 * Oak", "Matte Aluminum"). Falls back to the raw slug if it can't be
 * humanized so we never render an empty card line.
 */
function humanizeMaterial(slug: string | null | undefined): string {
  if (!slug) return "";
  return slug
    .split("-")
    .map((s) => (s.length === 0 ? s : s[0].toUpperCase() + s.slice(1)))
    .join(" ");
}

// ─────────────────────────────────────────────────────────────────────────
// InventoryCard — Phase E3 gallery placard.
//
// A quiet editorial card: hairline rule at top, archetype name as the
// display line, material · print size as the sub-line. Designed to read
// as a real gallery placard, not a UI badge — short lines, generous
// letter-spacing, restrained ink. Uses preset.ink so it integrates
// visually with each presentation mode (Charcoal Studio renders the
// card in off-white ink on the dark canvas; light modes render in deep
// ink on the warm canvas).
//
// The same component renders in BOTH the on-screen preview (at preview
// scale ~0.45) and the exported PNG (at full 1× scale). This guarantees
// the user sees exactly what gets shared.
// ─────────────────────────────────────────────────────────────────────────
type InventoryCardProps = {
  preset: ExportPreset;
  frame: ExportSnapshot["frame"];
  size: ExportSnapshot["size"];
  /** Linear scale applied to every typographic value so the same
   *  layout serves both the preview (≈0.45) and export (1.0) sizes. */
  scale: number;
};

function InventoryCard({ preset, frame, size, scale }: InventoryCardProps) {
  // ── Content lines ─────────────────────────────────────────────────
  // Archetype — fall back to `frame.name` if `archetype` is missing.
  const archetype = ((frame as any).archetype || frame.name || "").toString().toUpperCase();
  // Material — humanized from backend slug; appended with size.
  const material = humanizeMaterial((frame as any).material as string | undefined);
  const sizeLabel = size.label || `${size.width} × ${size.height}`;
  const subline = [material, sizeLabel].filter(Boolean).join("  ·  ");

  // ── Typography scales ─────────────────────────────────────────────
  // Tuned so at scale=1.0 (export, 1080² canvas) the display line is
  // ~38pt with 4.4 letter-spacing, and at scale=0.45 (preview) it
  // settles to ~17pt — both readable, neither shouting.
  const ruleW = 64 * scale;
  const ruleH = Math.max(1, Math.round(1.5 * scale));
  const ruleGap = 20 * scale;
  const titleSize = 38 * scale;
  const titleSpacing = 4.4 * scale;
  const sublineSize = 17 * scale;
  const sublineSpacing = 2.6 * scale;
  const titleSublineGap = 12 * scale;

  return (
    <View style={styles.inventoryCard}>
      {/* Top hairline rule — gallery-placard convention */}
      <View
        style={{
          width: ruleW,
          height: ruleH,
          backgroundColor: preset.ink.secondary,
          opacity: 0.7,
          marginBottom: ruleGap,
        }}
      />
      <Text
        style={[
          styles.inventoryTitle,
          {
            color: preset.ink.primary,
            fontSize: titleSize,
            letterSpacing: titleSpacing,
            lineHeight: titleSize * 1.05,
          },
        ]}
        numberOfLines={1}
      >
        {archetype}
      </Text>
      {subline.length > 0 ? (
        <Text
          style={[
            styles.inventorySubline,
            {
              color: preset.ink.secondary,
              fontSize: sublineSize,
              letterSpacing: sublineSpacing,
              marginTop: titleSublineGap,
            },
          ]}
          numberOfLines={1}
        >
          {subline}
        </Text>
      ) : null}
    </View>
  );
}

/**
 * studioShadowFromPreset — turns a preset's calibrated shadow values
 * into a platform-native StyleSheet object. Each mode gets a different
 * softness + density bias (Charcoal Studio is heavier; Warm Paper is
 * warmer; Collector Neutral is the lightest archival kiss). Same
 * cross-platform implementation pattern as before — iOS uses native
 * shadow props, Android uses elevation, web falls back to box-shadow.
 */
function studioShadowFromPreset(
  shadow: { color: string; opacity: number; radius: number; offsetY: number },
) {
  // Web box-shadow expects rgba; convert opacity into the alpha channel
  // of the shadow color. Native props get opacity directly.
  const webColor = hexToRgba(shadow.color, shadow.opacity);
  return Platform.select({
    ios: {
      shadowColor: shadow.color,
      shadowOpacity: shadow.opacity,
      shadowRadius: shadow.radius,
      shadowOffset: { width: 0, height: shadow.offsetY },
    },
    android: {
      // Android elevation can't accept a color/opacity directly. We map
      // the visual density into the 12–22 range — the same band the
      // original (pre-E1) constant 18 lived in. Going above ~22 caused
      // render-layer issues / shadow clipping on some devices, which is
      // believed to be a contributor to the post-E1 export regression.
      elevation: Math.max(12, Math.min(22, Math.round(shadow.radius * 0.5 + shadow.opacity * 12))),
    },
    default: {
      // @ts-ignore web-only
      boxShadow: `0 ${shadow.offsetY}px ${shadow.radius * 1.2}px ${webColor}, 0 ${Math.round(shadow.offsetY * 0.3)}px ${Math.round(shadow.radius * 0.4)}px ${hexToRgba(shadow.color, shadow.opacity * 0.6)}`,
    },
  }) as any;
}

/**
 * hexToRgba — tiny helper for the web shadow fallback. Accepts 3- or
 * 6-digit hex with optional leading #. Falls back to neutral black if
 * the input is malformed (shadows should never crash the renderer).
 */
function hexToRgba(hex: string, alpha: number): string {
  let h = hex.replace("#", "").trim();
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  if (h.length !== 6) return `rgba(0,0,0,${alpha})`;
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  if ([r, g, b].some((n) => Number.isNaN(n))) return `rgba(0,0,0,${alpha})`;
  return `rgba(${r},${g},${b},${alpha})`;
}

// ─────────────────────────────────────────────────────────────────────────
// ExportCanvas — the EXPORT-ONLY composition.
//
// Renders the framed artwork as the visual hero (88% of a 1080² square),
// surrounded by a thin presentation rim of the active preset's atmosphere
// (canvas color + tightened vignettes + scaled drop shadow). This is what
// the user sees on WhatsApp / Instagram / Photos — NOT a screenshot of the
// preview's spacious gallery composition.
//
// Hierarchy lock per product brief:
//   1. artwork + frame   (largest, sharpest, centered)
//   2. depth / shadow    (proportional, restrained)
//   3. atmosphere / bg   (suggestive thin rim, never the hero)
//
// Completely independent from <CanvasInterior>: the on-screen preview keeps
// its calm gallery-on-wall feel for in-app viewing while the exported file
// is artwork-dominant and social-share-optimised.
// ─────────────────────────────────────────────────────────────────────────
type ExportCanvasProps = {
  preset: ExportPreset;
  sizeAspect: number;
  photoUri: string;
  frame: ExportSnapshot["frame"];
  size: ExportSnapshot["size"];
  matWidth: number;
  matColor: string;
  frameWidth: number;
  photoAspect: number;
  withCollectorCard?: boolean;
};

function ExportCanvas({
  preset,
  sizeAspect,
  photoUri,
  frame,
  size,
  matWidth,
  matColor,
  frameWidth,
  photoAspect,
  withCollectorCard,
}: ExportCanvasProps) {
  const comp = getExportComposition(preset, sizeAspect, !!withCollectorCard);
  // Artwork wrapper coordinates — absolute positioning using
  // comp.artworkCenterY so the artwork can occupy the upper region of
  // the canvas when a collector card is appended below.
  const artworkLeft = (comp.canvasSize - comp.artworkW) / 2;
  const artworkTop = comp.artworkCenterY - comp.artworkH / 2;
  return (
    <View
      style={{
        width: comp.canvasSize,
        height: comp.canvasSize,
        backgroundColor: preset.canvas,
        position: "relative",
        overflow: "hidden",
      }}
    >
      {/* Top-left vignette — tightened relative to preview so it doesn't
          rim the artwork. Still carries the mode atmosphere. */}
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: comp.vignetteTL,
          height: comp.vignetteTL,
          borderRadius: comp.vignetteTL,
          backgroundColor: preset.vignette,
          opacity: preset.vignetteOpacity * 0.70,
          transform: [
            { translateX: -comp.vignetteTL / 2 },
            { translateY: -comp.vignetteTL / 2 },
          ],
        }}
      />
      {/* Bottom-right vignette — slightly stronger so the artwork sits
          in the upper-left lit area, an editorial photography convention. */}
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          bottom: 0,
          right: 0,
          width: comp.vignetteBR,
          height: comp.vignetteBR,
          borderRadius: comp.vignetteBR,
          backgroundColor: preset.vignette,
          opacity: preset.vignetteOpacity * 0.85,
          transform: [
            { translateX: comp.vignetteBR / 2 },
            { translateY: comp.vignetteBR / 2 },
          ],
        }}
      />

      {/* Artwork — absolutely positioned at the composition's calculated
          artworkCenterY so the same render path supports both the plain
          centered layout AND the upper-region layout when a collector
          card is appended below. */}
      <View
        style={[
          studioShadowFromPreset(comp.shadow),
          {
            position: "absolute",
            top: artworkTop,
            left: artworkLeft,
            width: comp.artworkW,
            height: comp.artworkH,
          },
        ]}
      >
        <FramedPhoto
          photoUri={photoUri}
          frame={frame}
          containerWidth={comp.artworkW}
          containerHeight={comp.artworkH}
          aspect={sizeAspect}
          matWidth={matWidth}
          matColor={matColor}
          frameWidth={frameWidth}
          photoTransform={DEFAULT_PHOTO_TRANSFORM}
          photoAspect={photoAspect}
          exportFillMode
          printDimensions={{ width: size.width, height: size.height }}
          showShadow={false}
          showGlassReflection={false}
        />
      </View>

      {/* Collector card — gallery placard pinned to the bottom of the
          safe area. Same component used in the on-screen preview so
          the user sees exactly what gets exported. */}
      {comp.card && withCollectorCard ? (
        <View
          style={{
            position: "absolute",
            left: comp.card.x,
            top: comp.card.y,
            width: comp.card.w,
            height: comp.card.h,
          }}
        >
          <InventoryCard
            preset={preset}
            frame={frame}
            size={size}
            scale={1.0}
          />
        </View>
      ) : null}
    </View>
  );
}


const styles = StyleSheet.create({
  root: { flex: 1 },
  center: { alignItems: "center", justifyContent: "center" },
  fallbackTxt: { fontFamily: Fonts.body, fontSize: 14 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerBtn: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  headerCenter: { alignItems: "center" },
  headerLabel: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 9,
    letterSpacing: 2.4,
  },
  headerTitle: {
    fontFamily: Fonts.display,
    fontSize: 17,
    marginTop: 2,
  },
  resBadge: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 10,
    letterSpacing: 1.8,
  },
  canvas: {
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
    overflow: "hidden",
  },
  canvasVignetteBase: {
    position: "absolute",
  },
  compareLayer: {
    alignItems: "center",
    justifyContent: "center",
  },
  originalCenter: {
    alignItems: "center",
    justifyContent: "center",
  },
  originalCaption: {
    marginTop: 12,
    fontFamily: Fonts.bodyMedium,
    fontSize: 9,
    letterSpacing: 2.6,
  },
  comparePillWrap: {
    position: "absolute",
    bottom: 14,
    left: 0,
    right: 0,
    alignItems: "center",
  },
  comparePill: {
    flexDirection: "row",
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 22,
    overflow: "hidden",
  },
  compareSegment: {
    paddingVertical: 7,
    paddingHorizontal: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  compareSegmentTxt: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 10,
    letterSpacing: 2,
  },
  artworkWrap: {
    alignItems: "center",
    justifyContent: "center",
  },
  canvasContentStack: {
    alignItems: "center",
    justifyContent: "center",
  },
  previewCardWrap: {
    marginTop: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  inventoryCard: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
  },
  inventoryTitle: {
    fontFamily: Fonts.display,
    textAlign: "center",
  },
  inventorySubline: {
    fontFamily: Fonts.bodyMedium,
    textAlign: "center",
    textTransform: "uppercase",
  },
  cardToggleRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 12,
    paddingHorizontal: 12,
    marginTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  cardToggleCheckbox: {
    width: 18,
    height: 18,
    borderWidth: 1.4,
    alignItems: "center",
    justifyContent: "center",
  },
  cardToggleLabels: {
    flex: 1,
    flexDirection: "column",
    gap: 2,
  },
  cardToggleTitle: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 11,
    letterSpacing: 2,
  },
  cardToggleSubtitle: {
    fontFamily: Fonts.body,
    fontSize: 11.5,
    letterSpacing: 0.2,
  },
  hiResStage: {
    position: "absolute",
    left: -20000,
    top: 0,
    opacity: 0,
  },
  busyOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
  },
  busyPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderWidth: 1,
  },
  busyTxt: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 11,
    letterSpacing: 1.8,
  },

  // ─── BOTTOM DOCK: presentation mode selector + actions ─────────────
  // Single coherent block. Section header → mode selector (4 cards in a
  // horizontal scroll for safety on 320px-wide phones, but typically
  // fits without scrolling) → action row.
  bottomDock: {
    flex: 1,
    paddingTop: 14,
    paddingHorizontal: 16,
    justifyContent: "space-between",
  },
  dockLabel: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 9,
    letterSpacing: 2.4,
    textAlign: "center",
    marginBottom: 10,
  },
  modeScroll: {
    flexGrow: 0,
  },
  modeRow: {
    paddingHorizontal: 4,
    gap: 10,
    alignItems: "stretch",
  },
  modeCard: {
    width: 78,
    paddingVertical: 10,
    paddingHorizontal: 6,
    borderWidth: 1,
    alignItems: "center",
    gap: 6,
  },
  modeSwatch: {
    width: 56,
    height: 34,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  // Tiny "framed piece" inside the swatch — gives the selector a clearly
  // presentational read instead of "color picker".
  modeSwatchInner: {
    width: 18,
    height: 12,
    opacity: 0.9,
  },
  modeName: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 11,
    textAlign: "center",
    letterSpacing: 0.4,
  },
  modeSubtitle: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 8.5,
    letterSpacing: 1.4,
    textAlign: "center",
    textTransform: "uppercase",
  },

  actionRow: {
    flexDirection: "row",
    gap: 10,
    paddingTop: 16,
  },
  actionBtn: {
    flex: 1,
    paddingVertical: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  actionBtnDisabled: { opacity: 0.55 },
  actionPrimary: { flex: 1.4 },
  actionPrimaryTxt: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 11,
    letterSpacing: 2,
  },
  actionSecondary: {
    backgroundColor: "transparent",
    borderWidth: 1,
  },
  actionSecondaryTxt: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 11,
    letterSpacing: 2,
  },
});
