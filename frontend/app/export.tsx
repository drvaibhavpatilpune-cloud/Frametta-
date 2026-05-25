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

const { width: SCREEN_W, height: SCREEN_H } = Dimensions.get("window");

/**
 * 3 restrained background presets — never pure white, no fake interiors.
 * Each one offers a different mood while keeping the artwork the hero.
 */
type Background = {
  id: string;
  name: string;
  color: string;
  /** Foreground text colour for top-bar contrast. */
  ink: string;
  /** Subtle vignette tint to give the canvas a gallery wall feel. */
  edge: string;
};

const BACKGROUNDS: Background[] = [
  { id: "soft-white",   name: "Soft White",   color: "#F8F4ED", ink: "#2A2A28", edge: "rgba(160,150,130,0.10)" },
  { id: "warm-gallery", name: "Warm Gallery", color: "#EBE4D4", ink: "#3A332A", edge: "rgba(120,100,70,0.12)" },
  { id: "bone",         name: "Bone",         color: "#EFE8DA", ink: "#332E26", edge: "rgba(140,120,90,0.11)" },
];

/**
 * EXPORT_DPR — pixel-ratio multiplier for hi-resolution capture. The
 * off-screen replica canvas is laid out at this scale, then captured. 3×
 * gives crisp, editorial-quality output at all print sizes without the
 * memory cost of true 300-DPI print rasters.
 */
const EXPORT_DPR = 3;

export default function ExportScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const snapshot = useMemo<ExportSnapshot | null>(() => exportBus.read(), []);

  const [bgId, setBgId] = useState<string>(BACKGROUNDS[0].id);
  const [saving, setSaving] = useState(false);
  const [sharing, setSharing] = useState(false);
  // hiResMode: true only during a capture — temporarily mounts the
  // off-screen 3× replica so we don't keep that heavy node tree alive.
  const [hiResMode, setHiResMode] = useState(false);
  const shotRef = useRef<ViewShot>(null);
  const hiResShotRef = useRef<ViewShot>(null);

  const bg = useMemo(() => BACKGROUNDS.find((b) => b.id === bgId) ?? BACKGROUNDS[0], [bgId]);

  useEffect(() => {
    return () => {
      // Don't clear the snapshot on unmount — user may navigate back &
      // forward, we want the same export config preserved. Cleared on
      // close button.
    };
  }, []);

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
  const sizeAspect = size.width / size.height;

  // Canvas budget — generous breathing room around the frame for hero presentation.
  // Reserve ~26% for the framed art so it sits with editorial space around it.
  const canvasW = SCREEN_W;
  const canvasH = SCREEN_H * 0.62;
  const previewBudgetW = Math.round(canvasW * 0.72);
  const previewBudgetH = Math.round(canvasH * 0.78);

  const close = () => {
    exportBus.clear();
    router.back();
  };

  /**
   * Mount the hi-res off-screen replica, wait for two animation frames so
   * RN guarantees a flush, capture as PNG, then unmount. Returns the
   * tmpfile URI of the captured hi-DPR image.
   */
  const captureHiRes = async (): Promise<string> => {
    setHiResMode(true);
    // Wait two frames → ensure both layout & paint are flushed.
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
    // Extra micro-delay for slower devices / images decoding.
    await new Promise((r) => setTimeout(r, 80));
    try {
      const uri = await captureRef(hiResShotRef, { format: "png", quality: 1 });
      return uri;
    } finally {
      setHiResMode(false);
    }
  };

  const saveToPhotos = async () => {
    if (saving) return;
    setSaving(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    try {
      const perm = await MediaLibrary.requestPermissionsAsync();
      if (!perm.granted) {
        Alert.alert("Permission Needed", "Allow media library access to save the image.");
        return;
      }
      const uri = await captureHiRes();
      await MediaLibrary.saveToLibraryAsync(uri);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      Alert.alert("Saved", "Your composition is in your photo library.");
    } catch {
      Alert.alert("Export failed", "Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const share = async () => {
    if (sharing) return;
    setSharing(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    try {
      const uri = await captureHiRes();
      const available = await Sharing.isAvailableAsync();
      if (!available) {
        Alert.alert("Share unavailable", "Sharing isn't available on this device. Try Save to Photos.");
        return;
      }
      await Sharing.shareAsync(uri, {
        mimeType: "image/png",
        dialogTitle: `${frame.name} · ${size.label}`,
      });
    } catch {
      // user-cancel is normal — swallow.
    } finally {
      setSharing(false);
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: Colors.bg }]} testID="export-screen">
      {/* Header — sits on the dark app chrome above the export canvas */}
      <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
        <TouchableOpacity
          onPress={close}
          style={styles.headerBtn}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          testID="export-close"
        >
          <Ionicons name="close" size={22} color={Colors.textPrimary} />
        </TouchableOpacity>
        <View style={styles.headerCenter}>
          <Text style={styles.headerLabel}>EXPORT</Text>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {frame.name} · {size.label}
          </Text>
        </View>
        {/* Resolution badge — subtle premium tell */}
        <View style={styles.headerBtn}>
          <Text style={styles.resBadge}>HD</Text>
        </View>
      </View>

      {/* CANVAS — full-bleed export preview captured by ViewShot at 1× for the on-screen view */}
      <ViewShot
        ref={shotRef}
        options={{ format: "png", quality: 1 }}
        style={[styles.canvas, { width: canvasW, height: canvasH, backgroundColor: bg.color }]}
      >
        <CanvasInterior
          bg={bg}
          scale={1}
          previewBudgetW={previewBudgetW}
          previewBudgetH={previewBudgetH}
          photoUri={photoUri}
          frame={frame}
          size={size}
          sizeAspect={sizeAspect}
          matWidth={matWidth}
          matColor={matColor}
          frameWidth={frameWidth}
          photoAspect={photoAspect}
        />
      </ViewShot>

      {/* HI-RES OFF-SCREEN REPLICA — mounted ONLY during capture. Positioned
          far off-screen and opacity 0 so it never flashes to the user. */}
      {hiResMode && (
        <View
          style={[
            styles.hiResStage,
            { width: canvasW * EXPORT_DPR, height: canvasH * EXPORT_DPR },
          ]}
        >
          <ViewShot
            ref={hiResShotRef}
            options={{ format: "png", quality: 1 }}
            style={[
              styles.canvas,
              {
                width: canvasW * EXPORT_DPR,
                height: canvasH * EXPORT_DPR,
                backgroundColor: bg.color,
              },
            ]}
          >
            <CanvasInterior
              bg={bg}
              scale={EXPORT_DPR}
              previewBudgetW={previewBudgetW * EXPORT_DPR}
              previewBudgetH={previewBudgetH * EXPORT_DPR}
              photoUri={photoUri}
              frame={frame}
              size={size}
              sizeAspect={sizeAspect}
              matWidth={matWidth}
              matColor={matColor}
              frameWidth={frameWidth}
              photoAspect={photoAspect}
            />
          </ViewShot>
        </View>
      )}

      {/* Quiet busy overlay while we render & write the hi-res file */}
      {(saving || sharing) && (
        <View pointerEvents="auto" style={styles.busyOverlay}>
          <View style={styles.busyPill}>
            <ActivityIndicator color={Colors.inkPrimary} size="small" />
            <Text style={styles.busyTxt}>PREPARING HI-RES EXPORT</Text>
          </View>
        </View>
      )}

      {/* Background swatches — restrained, no labels by default */}
      <View style={[styles.bgPickerRow, { paddingBottom: insets.bottom + 12 }]}>
        <View style={styles.bgPicker}>
          {BACKGROUNDS.map((b) => {
            const active = b.id === bgId;
            return (
              <TouchableOpacity
                key={b.id}
                onPress={() => {
                  Haptics.selectionAsync().catch(() => {});
                  setBgId(b.id);
                }}
                style={styles.bgChip}
                testID={`export-bg-${b.id}`}
                activeOpacity={0.85}
              >
                <View
                  style={[
                    styles.bgSwatch,
                    { backgroundColor: b.color },
                    active && styles.bgSwatchActive,
                  ]}
                />
                <Text style={[styles.bgName, active && { color: Colors.accent }]}>
                  {b.name}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={styles.actionRow}>
          <TouchableOpacity
            onPress={share}
            disabled={sharing || saving}
            style={[styles.actionBtn, styles.actionSecondary, (sharing || saving) && styles.actionBtnDisabled]}
            testID="export-share"
            activeOpacity={0.85}
          >
            {sharing ? (
              <ActivityIndicator color={Colors.textPrimary} size="small" />
            ) : (
              <>
                <Ionicons name="share-outline" size={16} color={Colors.textPrimary} />
                <Text style={styles.actionSecondaryTxt}>SHARE</Text>
              </>
            )}
          </TouchableOpacity>
          <TouchableOpacity
            onPress={saveToPhotos}
            disabled={saving || sharing}
            style={[styles.actionBtn, styles.actionPrimary, (saving || sharing) && styles.actionBtnDisabled]}
            testID="export-save"
            activeOpacity={0.85}
          >
            {saving ? (
              <ActivityIndicator color={Colors.inkOn} size="small" />
            ) : (
              <>
                <Ionicons name="download-outline" size={16} color={Colors.inkOn} />
                <Text style={styles.actionPrimaryTxt}>SAVE TO PHOTOS</Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

// ─────────────────────────────────────────────────────────────────────────
// CanvasInterior — the SAME layout rendered both for the on-screen 1× view
// and the off-screen Nx hi-res capture. Everything that has a px size is
// multiplied by `scale` so the captured image is true-pixel sharp instead
// of being a blurry up-sample of the on-screen bitmap.
// ─────────────────────────────────────────────────────────────────────────
type CanvasInteriorProps = {
  bg: Background;
  scale: number;
  previewBudgetW: number;
  previewBudgetH: number;
  photoUri: string;
  frame: ExportSnapshot["frame"];
  size: ExportSnapshot["size"];
  sizeAspect: number;
  matWidth: number;
  matColor: string;
  frameWidth: number;
  photoAspect: number;
};

function CanvasInterior({
  bg,
  scale,
  previewBudgetW,
  previewBudgetH,
  photoUri,
  frame,
  size,
  sizeAspect,
  matWidth,
  matColor,
  frameWidth,
  photoAspect,
}: CanvasInteriorProps) {
  const vignetteTLSize = 220 * scale;
  const vignetteBRSize = 280 * scale;
  return (
    <>
      {/* Subtle vignette — adds gallery-wall ambience without darkening */}
      <View
        pointerEvents="none"
        style={[
          styles.canvasVignetteBase,
          {
            backgroundColor: bg.edge,
            top: 0,
            left: 0,
            width: vignetteTLSize,
            height: vignetteTLSize,
            borderRadius: vignetteTLSize,
            opacity: 0.45,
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
            backgroundColor: bg.edge,
            bottom: 0,
            right: 0,
            width: vignetteBRSize,
            height: vignetteBRSize,
            borderRadius: vignetteBRSize,
            opacity: 0.55,
            transform: [
              { translateX: vignetteBRSize / 2 },
              { translateY: vignetteBRSize / 2 },
            ],
          },
        ]}
      />

      {/* Soft studio drop shadow + framed artwork — shadow values scale
          with `scale` so the captured image has the same proportional
          softness as the on-screen preview. */}
      <View style={[styles.artworkWrap, studioShadow(scale)]}>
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
    </>
  );
}

/**
 * Soft single-layer studio drop shadow — gives the frame physical depth
 * without becoming dramatic. Tuned to read well over light backgrounds.
 * Shadow values are multiplied by `scale` so the hi-res capture stays
 * proportional (a 28-px blur at 1× becomes 84-px at 3×).
 */
function studioShadow(scale: number) {
  return Platform.select({
    ios: {
      shadowColor: "#000",
      shadowOpacity: 0.18,
      shadowRadius: 28 * scale,
      shadowOffset: { width: 0, height: 22 * scale },
    },
    android: { elevation: 18 },
    default: {
      // @ts-ignore web-only
      boxShadow: `0 ${22 * scale}px ${38 * scale}px rgba(0,0,0,0.18), 0 ${6 * scale}px ${12 * scale}px rgba(0,0,0,0.10)`,
    },
  }) as any;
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
    backgroundColor: Colors.bg,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  },
  headerBtn: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  headerCenter: { alignItems: "center" },
  headerLabel: {
    color: Colors.accent,
    fontFamily: Fonts.bodyMedium,
    fontSize: 9,
    letterSpacing: 2.4,
  },
  headerTitle: {
    color: Colors.textPrimary,
    fontFamily: Fonts.display,
    fontSize: 17,
    marginTop: 2,
  },
  resBadge: {
    color: Colors.accent,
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
  artworkWrap: {
    alignItems: "center",
    justifyContent: "center",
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
    backgroundColor: "rgba(244,239,230,0.55)",
  },
  busyPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: Colors.bg,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
  },
  busyTxt: {
    color: Colors.textPrimary,
    fontFamily: Fonts.bodyMedium,
    fontSize: 11,
    letterSpacing: 1.8,
  },
  bgPickerRow: {
    flex: 1,
    backgroundColor: Colors.bg,
    paddingTop: 16,
    paddingHorizontal: 16,
    justifyContent: "space-between",
  },
  bgPicker: {
    flexDirection: "row",
    justifyContent: "center",
    gap: 14,
  },
  bgChip: {
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 4,
  },
  bgSwatch: {
    width: 64,
    height: 40,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
  },
  bgSwatchActive: {
    borderColor: Colors.accent,
    borderWidth: 2,
  },
  bgName: {
    color: Colors.textSecondary,
    fontFamily: Fonts.bodyMedium,
    fontSize: 10,
    letterSpacing: 1.2,
  },
  actionRow: {
    flexDirection: "row",
    gap: 10,
    paddingTop: 18,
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
  actionPrimary: { backgroundColor: Colors.inkPrimary, flex: 1.4 },
  actionPrimaryTxt: {
    color: Colors.inkOn,
    fontFamily: Fonts.bodySemibold,
    fontSize: 11,
    letterSpacing: 2,
  },
  actionSecondary: {
    backgroundColor: "transparent",
    borderWidth: 1,
    borderColor: Colors.borderStrong,
  },
  actionSecondaryTxt: {
    color: Colors.textPrimary,
    fontFamily: Fonts.bodyMedium,
    fontSize: 11,
    letterSpacing: 2,
  },
});
