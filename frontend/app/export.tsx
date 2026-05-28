import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Dimensions,
  Alert,
  ActivityIndicator,
  ScrollView,
  Animated,
  Easing,
  InteractionManager,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import * as MediaLibrary from "expo-media-library";
import * as Sharing from "expo-sharing";
import ViewShot, { captureRef } from "react-native-view-shot";

import { Colors, Fonts } from "@/src/lib/theme";
import { exportBus, type ExportSnapshot } from "@/src/lib/exportBus";
import {
  EXPORT_PRESETS,
  DEFAULT_EXPORT_PRESET_ID,
  getExportPreset,
  getCanvasComposition,
  EXPORT_CANVAS_W,
  EXPORT_CANVAS_H,
  EXPORT_CANVAS_ASPECT,
  SHARE_ASPECT_DIMS,
  DEFAULT_SHARE_ASPECT,
  type ShareAspect,
  type ExportPresetId,
  type ExportPreset,
} from "@/src/lib/exportPresets";
import CanvasInterior from "@/src/components/export/CanvasInterior";
import ExportCanvas from "@/src/components/export/ExportCanvas";
import CompareTogglePill from "@/src/components/export/CompareTogglePill";
import OriginalPreview from "@/src/components/export/OriginalPreview";
import ShareAspectPill from "@/src/components/export/ShareAspectPill";
import TactileButton from "@/src/components/TactileButton";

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
  // F3 P0-3 — SHARE-ASPECT toggle. Three canvas geometries one per
  // social target family: square (universal-safe), portrait (default
  // — IG / WhatsApp / iMessage), landscape (Twitter / FB link card).
  // Affects BOTH the on-screen preview and the captured PNG so what
  // the user sees IS what gets shared.
  const [shareAspect, setShareAspect] = useState<ShareAspect>(DEFAULT_SHARE_ASPECT);
  const shareDims = SHARE_ASPECT_DIMS[shareAspect];
  // canvasAspect = height / width — matches the existing
  // EXPORT_CANVAS_ASPECT semantics so any width-bound or height-bound
  // fitter that worked for 4:5 keeps working for 1:1 and 1.91:1.
  const canvasAspect = shareDims.h / shareDims.w;
  const shotRef = useRef<ViewShot>(null);
  const exportShotRef = useRef<ViewShot>(null);

  // ─── DEV REFRESH HOOK ───────────────────────────────────────────────
  // Subscribe to a global "re-read snapshot" trigger so dev tooling
  // (Playwright verification harness, in-browser console seeding) can
  // populate the export bus and force a snapshot re-read without a full
  // page reload — page reload would reset the module-level _snapshot.
  // No-op in production: nothing in shipping code calls this.
  const [seedTick, setSeedTick] = useState(0);
  // Mount-flag for the export off-screen replica. F4 perf — instead of
  // mounting only during a capture (which paid a ~115ms mount + paint-
  // flush cost on every tap), we eager-mount the off-screen 1080-pt
  // tree once the user lands on the export screen, gated by
  // InteractionManager.runAfterInteractions so the mount happens in
  // idle time AFTER the screen-arrival animation has settled. The user
  // never sees the mount cost — by the time they tap Share/Save, the
  // tree is already laid out and decoded, and captureRef can snapshot
  // it directly.
  //
  // Memory cost: a single 1080×1080 logical-point view subtree with
  // opacity=0 at left=-20000 — negligible on modern phones and only
  // alive while the user is on the export screen (cleared on
  // unmount/close). Native DPR capture (~3×) still yields a 3240×3240
  // PNG without rendering a 3240-pt view (which crashed iOS
  // drawViewHierarchyInRect, see RCA log).
  const [exportMounted, setExportMounted] = useState(false);
  // F4 perf — tracks whether the warmed off-screen tree has at least
  // one settled paint frame for the CURRENT (preset / share-aspect /
  // collector-card) prop set. captureExport uses this to decide
  // whether to wait for a RAF (prop change in flight → wait one frame)
  // or skip the wait entirely (tree is fully settled → fire capture
  // immediately, sub-1s exports).
  const exportSettledRef = useRef(false);
  useEffect(() => {
    if (typeof window === "undefined") return;
    (window as any).__exportRefresh = () => setSeedTick((t) => t + 1);
    return () => { delete (window as any).__exportRefresh; };
  }, []);

  // F4 perf — EAGER OFF-SCREEN MOUNT.
  //
  // Mount the 1080-pt off-screen export tree on idle once a snapshot
  // is available. By the time the user taps Share/Save the tree is
  // already laid out, the wood-grain texture is decoded, and any
  // Reanimated transitions have settled. Capture becomes a near-
  // instantaneous snapshot of a static tree.
  //
  // InteractionManager.runAfterInteractions defers the mount until the
  // navigation-arrival animation has completed, so the warmup itself
  // never hitches the screen transition into export.
  const snapshotReady = exportBus.read() != null;
  useEffect(() => {
    if (!snapshotReady) return;
    const handle = InteractionManager.runAfterInteractions(() => {
      setExportMounted(true);
      // The tree just mounted — give it a couple of paint frames
      // before flagging it as "settled" so the FIRST capture still
      // waits a single RAF if the user is exceptionally fast.
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          exportSettledRef.current = true;
        });
      });
    });
    return () => {
      // @ts-ignore — runAfterInteractions returns a Cancellable
      if (handle && typeof handle.cancel === "function") handle.cancel();
    };
  }, [snapshotReady]);

  const snapshot = useMemo<ExportSnapshot | null>(
    () => exportBus.read(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [seedTick],
  );

  const preset = useMemo(() => getExportPreset(presetId), [presetId]);

  // F4 perf — when any prop that affects the off-screen tree's layout
  // changes, mark it as un-settled so the next captureExport call
  // waits a single paint frame before snapshotting. Without this,
  // mode-switch → immediate Share would capture a stale tree.
  useEffect(() => {
    exportSettledRef.current = false;
    // Re-settle on the next frame pair so a subsequent capture from
    // the same prop set skips the wait again.
    const r1 = requestAnimationFrame(() => {
      const r2 = requestAnimationFrame(() => {
        exportSettledRef.current = true;
      });
      // Cleanup handled by parent unmount path; this nested handle is
      // intentionally fire-and-forget.
      void r2;
    });
    return () => cancelAnimationFrame(r1);
  }, [presetId, shareAspect, collectorCard]);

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
  // ─── ARTWORK ASPECT — Phase E8 fix ─────────────────────────────────
  // CRITICAL: the artwork's bounding box uses the PHOTO's aspect ratio,
  // NOT the print-size aspect. Earlier builds used the print aspect
  // (size.width / size.height), which made the frame opening a different
  // shape than the photo and forced FramedPhoto to cover-crop the photo
  // — the left side of the artwork was being silently chopped off in
  // shared exports.
  //
  // By using photoAspect here, the frame's opening EXACTLY matches the
  // original uploaded photo, so the photo fills the aperture with zero
  // cropping (cover-fit and contain-fit produce identical output when
  // aperture aspect == photo aspect). The print size's `label`
  // ("8 × 10 in") remains shown on the inventory card for reference,
  // but no longer dictates the artwork's bounding shape.
  //
  // Fallback to 1.0 (square) if the snapshot is missing — keeps the
  // hooks pure during early renders.
  const artworkAspect = snapshot && snapshot.photoAspect && snapshot.photoAspect > 0
    ? snapshot.photoAspect
    : 1;
  // Kept under the legacy name `sizeAspect` so downstream composition
  // math (which is just "an aspect ratio in") doesn't need changes.
  const sizeAspect = artworkAspect;
  const profileDepth = snapshot
    ? ((snapshot.frame as any).profileDepth as
        | "slim"
        | "medium"
        | "gallery"
        | undefined)
    : undefined;

  // Canvas dimensions — generous breathing room around the frame.
  // Canvas footprint — locked to the ACTIVE SHARE ASPECT (square / 4:5
  // portrait / 1.91:1 landscape) so the on-screen preview shows EXACTLY
  // what gets shared. We measure the canvasFlex region via onLayout
  // and fit an aspect-matched box inside it (width-bound on tablets,
  // height-bound on most phones). This also guarantees the Share/Save
  // CTAs are always visible without scrolling on every iPhone.
  const [canvasFlex, setCanvasFlex] = useState({ w: SCREEN_W, h: Math.round(SCREEN_H * 0.45) });
  const { w: canvasW, h: canvasH } = useMemo(() => {
    // F3 P0-3 — canvasAspect is dynamic (h/w). 1.25 for portrait,
    // 1.0 for square, ~0.524 for landscape.
    const targetAspect = canvasAspect;
    let h = canvasFlex.h;
    let w = h / targetAspect;
    if (w > canvasFlex.w) {
      w = canvasFlex.w;
      h = w * targetAspect;
    }
    return { w: Math.round(w), h: Math.round(h) };
  }, [canvasFlex.w, canvasFlex.h, canvasAspect]);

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
   * dominant) off-screen, wait for layout/paint to flush if not warm,
   * capture as PNG. The tree STAYS mounted between captures so the
   * second/third tap is even faster.
   *
   * F4 perf — capture path now branches on `exportSettledRef`:
   *   • Settled (common case — user paused on this preset for > 2
   *     frames): skip mount, skip RAFs, fire captureRef immediately.
   *     Total setup time ≈ 0–8 ms.
   *   • Not settled (cold path — user tapped Export immediately after
   *     swiping a preset chip): wait a single RAF for the layout
   *     commit, then capture. Total setup ≈ 16 ms.
   *   • Not mounted (cold-cold path — user tapped before the post-
   *     navigation idle warmup completed; rare): full mount + 2-RAF
   *     wait. Total setup ≈ 32 ms. The settled prop change effect
   *     then re-arms the fast path for subsequent taps.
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
    const tStart = Date.now();

    let pathTaken: "warm" | "warming" | "cold" = "warm";
    if (!exportMounted) {
      // Cold-cold path — user beat the idle warmup. Mount now and
      // wait two paint frames.
      pathTaken = "cold";
      setExportMounted(true);
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
    } else if (!exportSettledRef.current) {
      // Cold path — props changed within the last ~33 ms. Single RAF
      // lets the prop change commit + paint before capture.
      pathTaken = "warming";
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    }
    // Mark settled for subsequent rapid taps (e.g. Save then Share).
    exportSettledRef.current = true;
    const tSetup = Date.now() - tStart;

    if (!exportShotRef.current) {
      throw new Error("export capture node not mounted");
    }
    let uri: string;
    const tCaptureStart = Date.now();
    try {
      uri = await captureRef(exportShotRef, { format: "png", quality: 1 });
      const tCapture = Date.now() - tCaptureStart;
      const tTotal = Date.now() - tStart;
      console.log(
        `[export] F4 timing — total=${tTotal}ms  ` +
        `setup=${tSetup}ms (path=${pathTaken})  ` +
        `captureRef=${tCapture}ms  ` +
        `(native DPR) — uri:`,
        uri,
      );
    } catch (nativeErr) {
      console.warn("[export] native-DPR capture failed, forcing share-aspect dims:", nativeErr);
      uri = await captureRef(exportShotRef, {
        format: "png",
        quality: 1,
        width: shareDims.w,
        height: shareDims.h,
      });
      const tCapture = Date.now() - tCaptureStart;
      const tTotal = Date.now() - tStart;
      console.log(
        `[export] F4 timing — total=${tTotal}ms  ` +
        `setup=${tSetup}ms (path=${pathTaken})  ` +
        `captureRef=${tCapture}ms  ` +
        `(forced ${shareDims.w}×${shareDims.h}) — uri:`,
        uri,
      );
    }
    if (!uri || typeof uri !== "string") {
      throw new Error("captureRef returned invalid URI");
    }
    // Leaving the off-screen tree mounted between captures is the
    // entire point of the warmup optimization. It's torn down on
    // screen unmount.
    return uri;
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
      // F2 — success haptic on share completion. Restrained
      // notificationAsync(Success) — the apple-native "ding" tactile
      // pulse that confirms the share went through.
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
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

      {/* CANVAS REGION — flex-fills the space between the header and
          the dock. onLayout measures the actual size so the composition
          math reads pixel-accurate values. This guarantees the dock
          (and its critical Share/Save buttons) is always visible on
          every iPhone (incl. SE) without scrolling, regardless of
          screen height. */}
      <View
        style={styles.canvasFlex}
        onLayout={(e) => {
          const { width, height } = e.nativeEvent.layout;
          if (width !== canvasFlex.w || height !== canvasFlex.h) {
            setCanvasFlex({ w: Math.round(width), h: Math.round(height) });
          }
        }}
      >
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
      </View>

      {/* EXPORT OFF-SCREEN REPLICA — mounted ONLY during capture (when
          exportMounted is true). Sized to the ACTIVE share-aspect's
          logical points (1080×1080 / 1080×1350 / 1620×850) — iOS &
          Android capture at native DPR (typically @3×) producing
          3240/4860-px wide PNGs without us rendering a 3240-point view
          (which was the drawViewHierarchyInRect crash root cause). */}
      {exportMounted && (
        <View
          style={[
            styles.hiResStage,
            {
              width: shareDims.w,
              height: shareDims.h,
            },
          ]}
        >
          <ViewShot
            ref={exportShotRef}
            options={{ format: "png", quality: 1 }}
            style={{
              width: shareDims.w,
              height: shareDims.h,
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
              shareAspect={shareAspect}
            />
          </ViewShot>
        </View>
      )}

      {/* F2 — Quiet busy overlay with cinematic fade. 240ms ease-out
          fade-in when work begins; 320ms ease-out fade-out when it
          completes. Eliminates the previous abrupt snap-in/out and
          gives the export flow the calm, intentional rhythm of a
          luxury app. */}
      <BusyOverlay visible={saving || sharing} preset={preset} />

      {/* PRESENTATION MODE SELECTOR — the 4 curated environments. Each
          card carries a swatch + name + atmosphere subtitle so the mode
          choice feels like selecting a gallery, not toggling a UI option.
          Dock compacted in Phase E5 so the critical Share/Save CTAs sit
          ABOVE the iPhone safe-area inset and never fall below the fold. */}
      <View style={[styles.bottomDock, { paddingBottom: insets.bottom + 8, backgroundColor: preset.chromeBg, borderTopColor: preset.ink.border }]}>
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

        {/* F3 P0-3 — SHARE-ASPECT toggle. Quiet 3-segment selector
            (SQUARE / PORTRAIT / LANDSCAPE) so the user picks the
            canvas geometry that survives their target platform's
            crop heuristic. Lives BETWEEN the mode dock and the
            collector-card toggle so the visual hierarchy reads as:
            (1) presentation mode → (2) share aspect → (3) optional
            collector card → (4) action CTAs. */}
        <ShareAspectPill
          preset={preset}
          value={shareAspect}
          onChange={(next) => {
            Haptics.selectionAsync().catch(() => {});
            setShareAspect(next);
          }}
        />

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
          </View>
        </TouchableOpacity>

        <View style={styles.actionRow}>
          <TactileButton
            onPress={share}
            disabled={sharing || saving}
            disableFeedback={sharing || saving}
            haptic={false /* the share() handler fires its own light haptic */}
            style={[
              styles.actionBtn,
              styles.actionSecondary,
              { borderColor: preset.ink.border },
              (sharing || saving) && styles.actionBtnDisabled,
            ]}
            testID="export-share"
          >
            <View style={styles.actionBtnInner}>
              {sharing ? (
                <ActivityIndicator color={preset.ink.primary} size="small" />
              ) : (
                <>
                  <Ionicons name="share-outline" size={16} color={preset.ink.primary} />
                  <Text style={[styles.actionSecondaryTxt, { color: preset.ink.primary }]}>SHARE</Text>
                </>
              )}
            </View>
          </TactileButton>
          <TactileButton
            onPress={saveToPhotos}
            disabled={saving || sharing}
            disableFeedback={saving || sharing}
            haptic={false /* saveToPhotos() fires its own light haptic */}
            style={[
              styles.actionBtn,
              styles.actionPrimary,
              { backgroundColor: preset.ink.primaryBtnBg },
              (saving || sharing) && styles.actionBtnDisabled,
            ]}
            testID="export-save"
          >
            <View style={styles.actionBtnInner}>
              {saving ? (
                <ActivityIndicator color={preset.ink.onPrimaryBtn} size="small" />
              ) : (
                <>
                  <Ionicons name="download-outline" size={16} color={preset.ink.onPrimaryBtn} />
                  <Text style={[styles.actionPrimaryTxt, { color: preset.ink.onPrimaryBtn }]}>SAVE TO PHOTOS</Text>
                </>
              )}
            </View>
          </TactileButton>
        </View>
      </View>
    </View>
  );
}

/**
 * BusyOverlay — Phase F2 cinematic fade for the export busy state.
 *
 * Replaces the previous abrupt-snap "{cond && <View/>}" pattern with
 * a graceful 240ms fade-in + 320ms fade-out using Animated.Value.
 * Keeps the overlay mounted briefly during the fade-out so the user
 * sees the indicator gently dissolve rather than vanish.
 *
 * The asymmetric timing (slightly slower fade-out than fade-in) is the
 * same rhythm Apple Photos uses for its "Saving…" overlay — the
 * vanishing motion feels deliberate, the appearance feels responsive.
 */
function BusyOverlay({ visible, preset }: { visible: boolean; preset: ExportPreset }) {
  const fade = useRef(new Animated.Value(0)).current;
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    if (visible) {
      setMounted(true);
      Animated.timing(fade, {
        toValue: 1,
        duration: 240,
        easing: Easing.bezier(0.22, 1, 0.36, 1),
        useNativeDriver: true,
      }).start();
    } else if (mounted) {
      Animated.timing(fade, {
        toValue: 0,
        duration: 320,
        easing: Easing.bezier(0.22, 1, 0.36, 1),
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) setMounted(false);
      });
    }
  }, [visible, fade, mounted]);

  if (!mounted) return null;
  return (
    <Animated.View
      pointerEvents={visible ? "auto" : "none"}
      style={[
        styles.busyOverlay,
        {
          backgroundColor: preset.tone === "dark" ? "rgba(28,28,26,0.65)" : "rgba(244,239,230,0.55)",
          opacity: fade,
        },
      ]}
    >
      <View style={[styles.busyPill, { backgroundColor: preset.chromeBg, borderColor: preset.ink.border }]}>
        <ActivityIndicator color={preset.ink.primary} size="small" />
        <Text style={[styles.busyTxt, { color: preset.ink.primary }]}>PREPARING HI-RES EXPORT</Text>
      </View>
    </Animated.View>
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
  canvasFlex: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  compareLayer: {
    alignItems: "center",
    justifyContent: "center",
  },
  cardToggleRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 9,
    paddingHorizontal: 12,
    marginTop: 8,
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
  // Compact layout — auto-height (not flex:1). The canvasFlex region
  // above takes the remaining vertical space. This guarantees the
  // Share/Save CTAs are ALWAYS visible above the iPhone home-bar safe
  // area without scrolling, on every device from iPhone SE to Pro Max.
  bottomDock: {
    paddingTop: 8,
    paddingHorizontal: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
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
    width: 74,
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderWidth: 1,
    alignItems: "center",
    gap: 5,
  },
  modeSwatch: {
    width: 52,
    height: 30,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  // Tiny "framed piece" inside the swatch — gives the selector a clearly
  // presentational read instead of "color picker".
  modeSwatchInner: {
    width: 16,
    height: 11,
    opacity: 0.9,
  },
  modeName: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 10.5,
    textAlign: "center",
    letterSpacing: 0.4,
  },
  modeSubtitle: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 8,
    letterSpacing: 1.2,
    textAlign: "center",
    textTransform: "uppercase",
  },

  actionRow: {
    flexDirection: "row",
    gap: 10,
    paddingTop: 10,
  },
  actionBtn: {
    flex: 1,
    paddingVertical: 13,
  },
  actionBtnInner: {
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
