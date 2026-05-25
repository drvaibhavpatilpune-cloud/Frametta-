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

export default function ExportScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const snapshot = useMemo<ExportSnapshot | null>(() => exportBus.read(), []);

  const [bgId, setBgId] = useState<string>(BACKGROUNDS[0].id);
  const [saving, setSaving] = useState(false);
  const [sharing, setSharing] = useState(false);
  const shotRef = useRef<ViewShot>(null);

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
      const uri = await captureRef(shotRef, { format: "png", quality: 1.0 });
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
      const uri = await captureRef(shotRef, { format: "png", quality: 1.0 });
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
        {/* spacer to keep the title centred */}
        <View style={styles.headerBtn} />
      </View>

      {/* CANVAS — full-bleed export preview captured by ViewShot */}
      <ViewShot
        ref={shotRef}
        options={{ format: "png", quality: 1 }}
        style={[styles.canvas, { width: canvasW, height: canvasH, backgroundColor: bg.color }]}
      >
        {/* Subtle vignette — adds gallery-wall ambience without darkening */}
        <View pointerEvents="none" style={[styles.canvasVignetteTL, { backgroundColor: bg.edge }]} />
        <View pointerEvents="none" style={[styles.canvasVignetteBR, { backgroundColor: bg.edge }]} />

        {/* Soft studio drop shadow + framed artwork */}
        <View style={[styles.artworkWrap, softStudioShadow]}>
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
      </ViewShot>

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
            disabled={sharing}
            style={[styles.actionBtn, styles.actionSecondary]}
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
            disabled={saving}
            style={[styles.actionBtn, styles.actionPrimary]}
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

/**
 * Soft single-layer studio drop shadow — gives the frame physical depth
 * without becoming dramatic. Tuned to read well over light backgrounds.
 */
const softStudioShadow = Platform.select({
  ios: {
    shadowColor: "#000",
    shadowOpacity: 0.18,
    shadowRadius: 28,
    shadowOffset: { width: 0, height: 22 },
  },
  android: { elevation: 18 },
  default: {
    // @ts-ignore web-only
    boxShadow: "0 22px 38px rgba(0,0,0,0.18), 0 6px 12px rgba(0,0,0,0.10)",
  },
}) as any;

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
  canvas: {
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
    overflow: "hidden",
  },
  canvasVignetteTL: {
    position: "absolute",
    top: 0,
    left: 0,
    width: 220,
    height: 220,
    borderRadius: 220,
    opacity: 0.45,
    transform: [{ translateX: -110 }, { translateY: -110 }],
  },
  canvasVignetteBR: {
    position: "absolute",
    bottom: 0,
    right: 0,
    width: 280,
    height: 280,
    borderRadius: 280,
    opacity: 0.55,
    transform: [{ translateX: 140 }, { translateY: 140 }],
  },
  artworkWrap: {
    alignItems: "center",
    justifyContent: "center",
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
