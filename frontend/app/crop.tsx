import React, { useMemo, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Dimensions,
  PanResponder,
  ActivityIndicator,
  Alert,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import * as ImageManipulator from "expo-image-manipulator";
import * as Haptics from "expo-haptics";

import { Colors, Fonts } from "@/src/lib/theme";
import { cropResultBus } from "@/src/lib/cropResult";

const { width: SCREEN_W, height: SCREEN_H } = Dimensions.get("window");
const HEADER_H = 56;
const FOOTER_H = 130;
const STAGE_H = SCREEN_H - HEADER_H - FOOTER_H - 60; // leave breathing room
const STAGE_W = SCREEN_W;
const MIN_BOX = 64;
const HANDLE_HIT = 28; // touch slop for handle

type Rect = { x: number; y: number; w: number; h: number };

// Compute displayed photo bounds inside the stage (contain fit)
function fitToStage(photoAspect: number): Rect {
  let dispW = STAGE_W;
  let dispH = STAGE_W / photoAspect;
  if (dispH > STAGE_H) {
    dispH = STAGE_H;
    dispW = STAGE_H * photoAspect;
  }
  return {
    x: (STAGE_W - dispW) / 2,
    y: (STAGE_H - dispH) / 2,
    w: dispW,
    h: dispH,
  };
}

const ASPECT_PRESETS = [
  { id: "free", label: "FREE", aspect: null as number | null },
  { id: "frame", label: "FRAME", aspect: undefined as number | undefined }, // filled at runtime
  { id: "1:1", label: "1:1", aspect: 1 },
  { id: "4:5", label: "4:5", aspect: 4 / 5 },
  { id: "3:4", label: "3:4", aspect: 3 / 4 },
  { id: "2:3", label: "2:3", aspect: 2 / 3 },
  { id: "16:9", label: "16:9", aspect: 16 / 9 },
];

export default function CropScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{
    photo?: string;
    aspect?: string;
    frameAspect?: string;
  }>();

  const initialPhotoAspect = useMemo(
    () => (params.aspect ? parseFloat(params.aspect) : 1),
    [params.aspect],
  );
  const frameAspect = params.frameAspect ? parseFloat(params.frameAspect) : 4 / 5;

  // Current displayed-photo aspect (changes only when user rotates 90/270)
  const [photoAspect, setPhotoAspect] = useState(initialPhotoAspect);
  // Accumulated rotation (will be baked at Done time): 0, 90, 180, 270
  const [rotation, setRotation] = useState(0);

  // Aspect lock — null = free
  const [lockAspect, setLockAspect] = useState<number | null>(frameAspect);
  const [activeAspectId, setActiveAspectId] = useState<string>("frame");

  // Photo display box (contain fit)
  const photoBox = useMemo(() => fitToStage(photoAspect), [photoAspect]);

  // Initial crop = full photo box (centered)
  const [crop, setCrop] = useState<Rect>(() => {
    const base = fitToStage(initialPhotoAspect);
    return constrainToAspect(base, frameAspect);
  });

  const [busy, setBusy] = useState(false);

  // Refs used during gesture so PanResponder reads latest state without re-binding
  const startRef = useRef<Rect>({ x: 0, y: 0, w: 0, h: 0 });
  const startCrop = (c: Rect) => {
    startRef.current = { ...c };
  };

  const applyLock = (next: Rect, anchor: "tl" | "tr" | "bl" | "br" | "center"): Rect => {
    if (!lockAspect) return next;
    // Re-derive w from h or h from w based on which dimension changed most.
    let w = next.w;
    let h = next.h;
    // Choose dominant axis
    if (Math.abs(next.w - startRef.current.w) >= Math.abs(next.h - startRef.current.h)) {
      h = w / lockAspect;
    } else {
      w = h * lockAspect;
    }
    // Reposition based on anchor
    let { x, y } = next;
    if (anchor === "tl") {
      x = next.x + next.w - w;
      y = next.y + next.h - h;
    } else if (anchor === "tr") {
      y = next.y + next.h - h;
    } else if (anchor === "bl") {
      x = next.x + next.w - w;
    }
    // center keeps x/y as set
    return { x, y, w, h };
  };

  const clampToPhoto = (r: Rect): Rect => {
    const minX = photoBox.x;
    const minY = photoBox.y;
    const maxX = photoBox.x + photoBox.w;
    const maxY = photoBox.y + photoBox.h;
    let { x, y, w, h } = r;
    w = Math.max(MIN_BOX, Math.min(w, photoBox.w));
    h = Math.max(MIN_BOX, Math.min(h, photoBox.h));
    x = Math.max(minX, Math.min(x, maxX - w));
    y = Math.max(minY, Math.min(y, maxY - h));
    return { x, y, w, h };
  };

  // ----- PanResponders -----
  const makeHandle = (
    anchor: "tl" | "tr" | "bl" | "br" | "t" | "b" | "l" | "r" | "inside",
  ) =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        startCrop(crop);
        Haptics.selectionAsync().catch(() => {});
      },
      onPanResponderMove: (_, g) => {
        const s = startRef.current;
        let next: Rect = { ...s };
        switch (anchor) {
          case "tl":
            next = { x: s.x + g.dx, y: s.y + g.dy, w: s.w - g.dx, h: s.h - g.dy };
            next = applyLock(next, "br");
            break;
          case "tr":
            next = { x: s.x, y: s.y + g.dy, w: s.w + g.dx, h: s.h - g.dy };
            next = applyLock(next, "bl");
            break;
          case "bl":
            next = { x: s.x + g.dx, y: s.y, w: s.w - g.dx, h: s.h + g.dy };
            next = applyLock(next, "tr");
            break;
          case "br":
            next = { x: s.x, y: s.y, w: s.w + g.dx, h: s.h + g.dy };
            next = applyLock(next, "tl");
            break;
          case "t":
            next = { x: s.x, y: s.y + g.dy, w: s.w, h: s.h - g.dy };
            if (lockAspect) {
              const w = next.h * lockAspect;
              next = { x: s.x + (s.w - w) / 2, y: next.y, w, h: next.h };
            }
            break;
          case "b":
            next = { x: s.x, y: s.y, w: s.w, h: s.h + g.dy };
            if (lockAspect) {
              const w = next.h * lockAspect;
              next = { x: s.x + (s.w - w) / 2, y: s.y, w, h: next.h };
            }
            break;
          case "l":
            next = { x: s.x + g.dx, y: s.y, w: s.w - g.dx, h: s.h };
            if (lockAspect) {
              const h = next.w / lockAspect;
              next = { x: next.x, y: s.y + (s.h - h) / 2, w: next.w, h };
            }
            break;
          case "r":
            next = { x: s.x, y: s.y, w: s.w + g.dx, h: s.h };
            if (lockAspect) {
              const h = next.w / lockAspect;
              next = { x: s.x, y: s.y + (s.h - h) / 2, w: next.w, h };
            }
            break;
          case "inside":
            next = { x: s.x + g.dx, y: s.y + g.dy, w: s.w, h: s.h };
            break;
        }
        if (next.w < MIN_BOX) next = { ...next, w: MIN_BOX };
        if (next.h < MIN_BOX) next = { ...next, h: MIN_BOX };
        setCrop(clampToPhoto(next));
      },
      onPanResponderRelease: () => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      },
    });

  // Memoize handles to avoid re-creating responders on every render
  const handles = useMemo(
    () => ({
      tl: makeHandle("tl"),
      tr: makeHandle("tr"),
      bl: makeHandle("bl"),
      br: makeHandle("br"),
      t: makeHandle("t"),
      b: makeHandle("b"),
      l: makeHandle("l"),
      r: makeHandle("r"),
      inside: makeHandle("inside"),
    }),
    [crop, lockAspect, photoBox],
  );

  const resetCrop = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setCrop(constrainToAspect(photoBox, lockAspect ?? null));
  };

  const rotate = (deg: 90 | -90) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    const newRot = (rotation + (deg === 90 ? 90 : 270)) % 360;
    setRotation(newRot);
    const newPhotoAspect = 1 / photoAspect;
    setPhotoAspect(newPhotoAspect);
    // Reset crop to fit new orientation
    const newBox = fitToStage(newPhotoAspect);
    setCrop(constrainToAspect(newBox, lockAspect ?? null));
  };

  const selectAspect = (id: string) => {
    Haptics.selectionAsync().catch(() => {});
    setActiveAspectId(id);
    let a: number | null;
    if (id === "free") a = null;
    else if (id === "frame") a = frameAspect;
    else a = ASPECT_PRESETS.find((p) => p.id === id)?.aspect ?? null;
    setLockAspect(a);
    setCrop((c) => constrainToAspect(c, a));
  };

  const doneCrop = async () => {
    if (!params.photo) {
      router.back();
      return;
    }
    setBusy(true);
    try {
      // Build action list: rotation (if any) -> crop in source coordinates.
      const actions: ImageManipulator.Action[] = [];
      if (rotation !== 0) {
        actions.push({ rotate: rotation });
      }

      // Convert displayed crop to source-pixel crop.
      // After rotation, source-photo aspect = photoAspect (current displayed)
      // We need actual source dims AFTER rotation.
      // Get the source image dims for safety.
      const probe = await ImageManipulator.manipulateAsync(
        params.photo,
        rotation !== 0 ? [{ rotate: rotation }] : [],
        { compress: 1, format: ImageManipulator.SaveFormat.JPEG },
      );
      const srcW = probe.width;
      const srcH = probe.height;

      // Relative crop within the displayed photo box:
      const relX = (crop.x - photoBox.x) / photoBox.w;
      const relY = (crop.y - photoBox.y) / photoBox.h;
      const relW = crop.w / photoBox.w;
      const relH = crop.h / photoBox.h;

      const cropAction = {
        crop: {
          originX: Math.max(0, Math.round(relX * srcW)),
          originY: Math.max(0, Math.round(relY * srcH)),
          width: Math.max(1, Math.round(relW * srcW)),
          height: Math.max(1, Math.round(relH * srcH)),
        },
      };

      const result = await ImageManipulator.manipulateAsync(
        probe.uri,
        [cropAction],
        { compress: 0.92, format: ImageManipulator.SaveFormat.JPEG, base64: true },
      );
      const aspect = result.width / result.height;
      cropResultBus.set({
        uri: result.base64 ? `data:image/jpeg;base64,${result.base64}` : result.uri,
        aspect,
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      router.back();
    } catch (e) {
      Alert.alert("Crop failed", "Please try again.");
    } finally {
      setBusy(false);
    }
  };

  if (!params.photo) {
    return (
      <View style={[styles.root, { alignItems: "center", justifyContent: "center" }]}>
        <Text style={{ color: Colors.textPrimary, fontFamily: Fonts.body }}>No photo to crop.</Text>
      </View>
    );
  }

  // Inside-drag responder is attached to the crop area
  const insideResponder = handles.inside;

  return (
    <View style={styles.root} testID="crop-screen">
      <SafeAreaView edges={["top"]} style={{ backgroundColor: Colors.bg }}>
        <View style={styles.header}>
          <TouchableOpacity
            onPress={() => router.back()}
            style={styles.headerBtn}
            testID="crop-cancel"
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Text style={styles.headerTxt}>CANCEL</Text>
          </TouchableOpacity>
          <View>
            <Text style={styles.topLabel}>EDIT</Text>
            <Text style={styles.topTitle}>Crop</Text>
          </View>
          <TouchableOpacity
            onPress={doneCrop}
            disabled={busy}
            style={[styles.headerBtn, { borderColor: Colors.accent }]}
            testID="crop-done"
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            {busy ? (
              <ActivityIndicator color={Colors.accent} size="small" />
            ) : (
              <Text style={[styles.headerTxt, { color: Colors.accent }]}>DONE</Text>
            )}
          </TouchableOpacity>
        </View>
      </SafeAreaView>

      {/* Stage */}
      <View style={[styles.stage, { width: STAGE_W, height: STAGE_H }]}>
        <Image
          source={{ uri: params.photo }}
          style={{
            position: "absolute",
            left: photoBox.x,
            top: photoBox.y,
            width: photoBox.w,
            height: photoBox.h,
            transform: [{ rotate: `${rotation}deg` }],
          }}
          contentFit="cover"
        />

        {/* Dim mask outside the crop area — four overlays */}
        <View pointerEvents="none" style={[styles.mask, { left: 0, top: 0, width: STAGE_W, height: crop.y }]} />
        <View
          pointerEvents="none"
          style={[styles.mask, { left: 0, top: crop.y + crop.h, width: STAGE_W, height: STAGE_H - (crop.y + crop.h) }]}
        />
        <View
          pointerEvents="none"
          style={[styles.mask, { left: 0, top: crop.y, width: crop.x, height: crop.h }]}
        />
        <View
          pointerEvents="none"
          style={[styles.mask, { left: crop.x + crop.w, top: crop.y, width: STAGE_W - (crop.x + crop.w), height: crop.h }]}
        />

        {/* Crop box */}
        <View
          style={[styles.cropBox, { left: crop.x, top: crop.y, width: crop.w, height: crop.h }]}
          {...insideResponder.panHandlers}
          testID="crop-box-inside"
        >
          {/* Rule of thirds grid */}
          <View pointerEvents="none" style={[styles.gridLineV, { left: crop.w / 3 }]} />
          <View pointerEvents="none" style={[styles.gridLineV, { left: (crop.w * 2) / 3 }]} />
          <View pointerEvents="none" style={[styles.gridLineH, { top: crop.h / 3 }]} />
          <View pointerEvents="none" style={[styles.gridLineH, { top: (crop.h * 2) / 3 }]} />

          {/* Center snap guide cross */}
          <View pointerEvents="none" style={styles.centerH} />
          <View pointerEvents="none" style={styles.centerV} />

          {/* Corner brackets (visual) */}
          <View pointerEvents="none" style={[styles.corner, styles.cornerTL]} />
          <View pointerEvents="none" style={[styles.corner, styles.cornerTR]} />
          <View pointerEvents="none" style={[styles.corner, styles.cornerBL]} />
          <View pointerEvents="none" style={[styles.corner, styles.cornerBR]} />
        </View>

        {/* Edge handles — wider hit areas, thin visible bars */}
        <View
          style={[styles.edgeT, { left: crop.x + crop.w / 2 - 24, top: crop.y - HANDLE_HIT / 2, width: 48, height: HANDLE_HIT }]}
          {...handles.t.panHandlers}
          testID="crop-edge-top"
        >
          <View style={styles.edgeBar} />
        </View>
        <View
          style={[styles.edgeT, { left: crop.x + crop.w / 2 - 24, top: crop.y + crop.h - HANDLE_HIT / 2, width: 48, height: HANDLE_HIT }]}
          {...handles.b.panHandlers}
          testID="crop-edge-bottom"
        >
          <View style={styles.edgeBar} />
        </View>
        <View
          style={[styles.edgeL, { left: crop.x - HANDLE_HIT / 2, top: crop.y + crop.h / 2 - 24, width: HANDLE_HIT, height: 48 }]}
          {...handles.l.panHandlers}
          testID="crop-edge-left"
        >
          <View style={styles.edgeBarV} />
        </View>
        <View
          style={[styles.edgeL, { left: crop.x + crop.w - HANDLE_HIT / 2, top: crop.y + crop.h / 2 - 24, width: HANDLE_HIT, height: 48 }]}
          {...handles.r.panHandlers}
          testID="crop-edge-right"
        >
          <View style={styles.edgeBarV} />
        </View>

        {/* Corner handles — hit pads (visual corners drawn inside cropBox above) */}
        <View
          style={[styles.cornerHit, { left: crop.x - HANDLE_HIT / 2, top: crop.y - HANDLE_HIT / 2 }]}
          {...handles.tl.panHandlers}
          testID="crop-corner-tl"
        />
        <View
          style={[styles.cornerHit, { left: crop.x + crop.w - HANDLE_HIT / 2, top: crop.y - HANDLE_HIT / 2 }]}
          {...handles.tr.panHandlers}
          testID="crop-corner-tr"
        />
        <View
          style={[styles.cornerHit, { left: crop.x - HANDLE_HIT / 2, top: crop.y + crop.h - HANDLE_HIT / 2 }]}
          {...handles.bl.panHandlers}
          testID="crop-corner-bl"
        />
        <View
          style={[styles.cornerHit, { left: crop.x + crop.w - HANDLE_HIT / 2, top: crop.y + crop.h - HANDLE_HIT / 2 }]}
          {...handles.br.panHandlers}
          testID="crop-corner-br"
        />
      </View>

      {/* Footer */}
      <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
        <View style={styles.aspectRow}>
          {ASPECT_PRESETS.map((p) => {
            const active = activeAspectId === p.id;
            return (
              <TouchableOpacity
                key={p.id}
                onPress={() => selectAspect(p.id)}
                style={[styles.aspectChip, active && styles.aspectChipActive]}
                testID={`crop-aspect-${p.id}`}
              >
                <Text style={[styles.aspectChipTxt, active && { color: Colors.accent }]}>
                  {p.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
        <View style={styles.actionsRow}>
          <FooterAction icon="refresh-outline" label="RESET" onPress={resetCrop} testID="crop-reset" />
          <FooterAction icon="return-up-back-outline" label="ROT −90°" onPress={() => rotate(-90)} testID="crop-rotate-l" />
          <FooterAction icon="return-up-forward-outline" label="ROT +90°" onPress={() => rotate(90)} testID="crop-rotate-r" />
          <FooterAction
            icon={lockAspect ? "lock-closed-outline" : "lock-open-outline"}
            label={lockAspect ? "LOCKED" : "FREE"}
            onPress={() => selectAspect(lockAspect ? "free" : "frame")}
            active={!!lockAspect}
            testID="crop-lock"
          />
        </View>
      </View>
    </View>
  );
}

function constrainToAspect(r: Rect, aspect: number | null): Rect {
  if (!aspect) return r;
  let w = r.w;
  let h = r.h;
  if (w / h > aspect) {
    w = h * aspect;
  } else {
    h = w / aspect;
  }
  return {
    x: r.x + (r.w - w) / 2,
    y: r.y + (r.h - h) / 2,
    w,
    h,
  };
}

function FooterAction({
  icon,
  label,
  onPress,
  active,
  testID,
}: {
  icon: any;
  label: string;
  onPress: () => void;
  active?: boolean;
  testID?: string;
}) {
  return (
    <TouchableOpacity onPress={onPress} style={styles.footerAction} testID={testID} activeOpacity={0.8}>
      <Ionicons name={icon} size={18} color={active ? Colors.accent : Colors.textPrimary} />
      <Text style={[styles.footerActionTxt, active && { color: Colors.accent }]}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#000" },
  header: {
    height: HEADER_H,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  },
  headerBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  headerTxt: {
    color: Colors.textPrimary,
    fontFamily: Fonts.bodyMedium,
    fontSize: 11,
    letterSpacing: 2,
  },
  topLabel: {
    color: Colors.accent,
    fontFamily: Fonts.bodyMedium,
    fontSize: 9,
    letterSpacing: 2.4,
    textAlign: "center",
  },
  topTitle: {
    color: Colors.textPrimary,
    fontFamily: Fonts.display,
    fontSize: 18,
    textAlign: "center",
    marginTop: 2,
  },
  stage: { backgroundColor: "#000", position: "relative", overflow: "hidden" },
  mask: { position: "absolute", backgroundColor: "rgba(0,0,0,0.62)" },
  cropBox: {
    position: "absolute",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.85)",
  },
  gridLineV: {
    position: "absolute",
    top: 0,
    bottom: 0,
    width: StyleSheet.hairlineWidth,
    backgroundColor: "rgba(255,255,255,0.35)",
  },
  gridLineH: {
    position: "absolute",
    left: 0,
    right: 0,
    height: StyleSheet.hairlineWidth,
    backgroundColor: "rgba(255,255,255,0.35)",
  },
  centerH: {
    position: "absolute",
    left: "50%",
    top: "50%",
    width: 14,
    height: 1,
    marginLeft: -7,
    marginTop: 0,
    backgroundColor: Colors.accent,
  },
  centerV: {
    position: "absolute",
    left: "50%",
    top: "50%",
    width: 1,
    height: 14,
    marginLeft: 0,
    marginTop: -7,
    backgroundColor: Colors.accent,
  },
  // Visual corner brackets
  corner: {
    position: "absolute",
    width: 18,
    height: 18,
    borderColor: Colors.accent,
  },
  cornerTL: { top: -2, left: -2, borderTopWidth: 3, borderLeftWidth: 3 },
  cornerTR: { top: -2, right: -2, borderTopWidth: 3, borderRightWidth: 3 },
  cornerBL: { bottom: -2, left: -2, borderBottomWidth: 3, borderLeftWidth: 3 },
  cornerBR: { bottom: -2, right: -2, borderBottomWidth: 3, borderRightWidth: 3 },
  // Edge handle hit pads
  edgeT: { position: "absolute", alignItems: "center", justifyContent: "center" },
  edgeL: { position: "absolute", alignItems: "center", justifyContent: "center" },
  edgeBar: {
    width: 28,
    height: 3,
    backgroundColor: Colors.accent,
  },
  edgeBarV: {
    width: 3,
    height: 28,
    backgroundColor: Colors.accent,
  },
  // Corner hit pads (transparent, on top of visual corners)
  cornerHit: {
    position: "absolute",
    width: HANDLE_HIT,
    height: HANDLE_HIT,
  },
  footer: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: Colors.bg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.border,
    paddingTop: 10,
  },
  aspectRow: {
    flexDirection: "row",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 12,
    marginBottom: 10,
    flexWrap: "wrap",
  },
  aspectChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  aspectChipActive: { borderColor: Colors.accent, backgroundColor: "rgba(196,162,101,0.1)" },
  aspectChipTxt: {
    color: Colors.textSecondary,
    fontFamily: Fonts.bodyMedium,
    fontSize: 10,
    letterSpacing: 1.4,
  },
  actionsRow: {
    flexDirection: "row",
    justifyContent: "space-around",
    paddingHorizontal: 12,
  },
  footerAction: { alignItems: "center", gap: 4, paddingVertical: 6, paddingHorizontal: 10 },
  footerActionTxt: {
    color: Colors.textSecondary,
    fontFamily: Fonts.bodyMedium,
    fontSize: 9,
    letterSpacing: 1.4,
  },
});
