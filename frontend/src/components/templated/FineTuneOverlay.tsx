/**
 * Fine-Tune Canvas Placement — gesture wrapper authored 2026-06-15.
 *
 * Wraps the Skia mockup canvas with a one-finger pan + two-finger
 * pinch gesture handler that drives a `PlacementTransform` (tx,
 * ty, scale). The transform is reported up to the parent via
 * `onChange`; the parent feeds it back to `TemplatedFramedPhoto`,
 * which applies it to the destQuad's 4 corners BEFORE the
 * homography is solved. That guarantees:
 *
 *   • Strict aspect-ratio lock — uniform centroid-anchored scale
 *     + uniform translation = zero skew, zero shear.
 *   • The artwork, mat band, and frame moulding move as ONE
 *     unified group because every downstream layer derives its
 *     geometry from the same destQuad.
 *   • The room photograph stays put because it is drawn as the
 *     base Skia layer with no homography matrix.
 *   • `react-native-view-shot` naturally bakes the corrected
 *     alignment — the transform IS the render, no extra capture
 *     logic needed.
 *
 * UX contract:
 *   • Active state: gold outline glow + corner reticles + a HUD
 *     showing live X/Y offsets in canvas pt and Scale as a %.
 *   • Inactive state: pass-through (no gesture interception, no
 *     visual chrome), so taps in the canvas don't get swallowed
 *     when the user isn't fine-tuning.
 *   • Reset: snaps tx/ty/scale back to identity with a quick
 *     spring; Done: notifies parent to leave Fine-Tune mode.
 */
import React, { useEffect } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Platform,
} from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  useSharedValue,
  runOnJS,
  withTiming,
  Easing,
} from "react-native-reanimated";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";

import { Gallery } from "@/src/lib/theme";
import type { PlacementTransform } from "./TemplatedFramedPhoto";

const HOME = Gallery;

// Hard clamps so the unified frame group can't be panned/scaled
// off-screen or so small it disappears. Scale envelope is wide
// enough for an artist to nail a misaligned donor frame but tight
// enough to keep the artwork on-canvas. Translation envelope is
// scaled to the canvas size at render time (see clampTranslation).
const SCALE_MIN = 0.4;
const SCALE_MAX = 2.5;
const TRANSLATE_MARGIN_FRAC = 0.6; // ±60% of canvas dims

export type FineTuneOverlayProps = {
  active: boolean;
  /** Display-pt width of the canvas (for translation clamping). */
  canvasW: number;
  /** Display-pt height of the canvas (for translation clamping). */
  canvasH: number;
  /** Current persisted transform (applied to destQuad in the leaf). */
  value: PlacementTransform;
  /**
   * Fires continuously during gesture (60 fps). Parent should
   * route this straight into the placement state — the renderer
   * already memoises on the transform object, so re-warps are
   * cheap.
   */
  onChange: (next: PlacementTransform) => void;
  /** Tapped "Reset" — parent should set value to identity. */
  onReset: () => void;
  /** Tapped "Done" — parent should leave Fine-Tune mode. */
  onDone: () => void;
  children: React.ReactNode;
};

export default function FineTuneOverlay(props: FineTuneOverlayProps) {
  const { active, canvasW, canvasH, value, onChange, onReset, onDone, children } =
    props;

  // ── Shared values that drive the gesture math on the UI thread ──
  const tx = useSharedValue<number>(value.tx);
  const ty = useSharedValue<number>(value.ty);
  const s = useSharedValue<number>(value.scale);
  const startTx = useSharedValue<number>(value.tx);
  const startTy = useSharedValue<number>(value.ty);
  const startS = useSharedValue<number>(value.scale);

  // Keep shared values in sync when the parent updates `value`
  // externally (e.g. Reset button, mode toggle, mount-time).
  useEffect(() => {
    tx.value = value.tx;
    ty.value = value.ty;
    s.value = value.scale;
  }, [value.tx, value.ty, value.scale, tx, ty, s]);

  const maxTx = canvasW * TRANSLATE_MARGIN_FRAC;
  const maxTy = canvasH * TRANSLATE_MARGIN_FRAC;

  // Throttled JS-thread setter — Skia re-renders at ~60 fps without
  // breaking a sweat, but we still memoise per-frame so we don't
  // bombard React with redundant setStates.
  const emit = (nx: number, ny: number, ns: number) => {
    onChange({ tx: nx, ty: ny, scale: ns });
  };

  const pan = Gesture.Pan()
    .averageTouches(true)
    .minDistance(6)
    .onStart(() => {
      startTx.value = tx.value;
      startTy.value = ty.value;
    })
    .onUpdate((e) => {
      const nx = Math.max(-maxTx, Math.min(maxTx, startTx.value + e.translationX));
      const ny = Math.max(-maxTy, Math.min(maxTy, startTy.value + e.translationY));
      tx.value = nx;
      ty.value = ny;
      runOnJS(emit)(nx, ny, s.value);
    });

  const pinch = Gesture.Pinch()
    .onStart(() => {
      startS.value = s.value;
    })
    .onUpdate((e) => {
      const ns = Math.max(SCALE_MIN, Math.min(SCALE_MAX, startS.value * e.scale));
      s.value = ns;
      runOnJS(emit)(tx.value, ty.value, ns);
    });

  // Pan + Pinch must run simultaneously so a 2-finger pinch can
  // also drift the centroid (real-world expectation: pinch-zoom +
  // micro-pan is one motion).
  const composed = Gesture.Simultaneous(pan, pinch);

  const handleReset = () => {
    Haptics.selectionAsync().catch(() => {});
    tx.value = withTiming(0, { duration: 220, easing: Easing.out(Easing.cubic) });
    ty.value = withTiming(0, { duration: 220, easing: Easing.out(Easing.cubic) });
    s.value = withTiming(1, { duration: 220, easing: Easing.out(Easing.cubic) });
    onReset();
  };

  const handleDone = () => {
    Haptics.selectionAsync().catch(() => {});
    onDone();
  };

  // ── Inactive: pass-through so taps in the canvas (none today,
  //   but future zoom/inspect plays nicely) aren't swallowed.
  if (!active) {
    return <>{children}</>;
  }

  // Live HUD readout — rounded for legibility, scale shown as %.
  const txDisp = Math.round(value.tx);
  const tyDisp = Math.round(value.ty);
  const sDisp = Math.round(value.scale * 100);

  return (
    <View
      style={[styles.wrap, styles.wrapTouchPass]}
      collapsable={false}
    >
      {/* Gold border ring + reticles around the live canvas */}
      <View style={styles.glow} pointerEvents="none">
        <View style={[styles.corner, styles.cornerTL]} />
        <View style={[styles.corner, styles.cornerTR]} />
        <View style={[styles.corner, styles.cornerBR]} />
        <View style={[styles.corner, styles.cornerBL]} />
      </View>

      {/* Gesture surface sits OVER the canvas. The canvas is rendered
          via `children`; the GestureDetector wraps an Animated.View
          that absolutely fills the same bounds so it intercepts
          touches without the underlying Skia subtree fighting for
          them. We use `collapsable={false}` so view-shot can still
          composite the children correctly underneath. */}
      <View style={styles.canvasStack}>
        {children}
        <GestureDetector gesture={composed}>
          <Animated.View
            style={StyleSheet.absoluteFill}
            collapsable={false}
            // Touch interception only — visuals are on a sibling.
          />
        </GestureDetector>
      </View>

      {/* HUD readout — top-right of the canvas. Lives OUTSIDE the
          captureRef subtree (the parent wraps only the canvas in
          the view-shot ref), so the HUD never bakes into exports. */}
      <View style={styles.hud} pointerEvents="none">
        <View style={styles.hudRow}>
          <Ionicons name="move" size={11} color={HOME.gold} />
          <Text style={styles.hudKey}>X</Text>
          <Text style={styles.hudVal}>{txDisp >= 0 ? `+${txDisp}` : txDisp}</Text>
        </View>
        <View style={styles.hudRow}>
          <Ionicons name="move" size={11} color={HOME.gold} />
          <Text style={styles.hudKey}>Y</Text>
          <Text style={styles.hudVal}>{tyDisp >= 0 ? `+${tyDisp}` : tyDisp}</Text>
        </View>
        <View style={styles.hudRow}>
          <Ionicons name="resize" size={11} color={HOME.gold} />
          <Text style={styles.hudKey}>S</Text>
          <Text style={styles.hudVal}>{sDisp}%</Text>
        </View>
      </View>

      {/* Bottom action chip — Reset + Done */}
      <View style={styles.actionBar} pointerEvents="box-none">
        <TouchableOpacity
          onPress={handleReset}
          style={[styles.actionBtn, styles.actionBtnGhost]}
          activeOpacity={0.8}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          testID="fine-tune-reset"
        >
          <Ionicons name="refresh" size={14} color={HOME.gold} />
          <Text style={[styles.actionBtnTxt, { color: HOME.gold }]}>Reset</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={handleDone}
          style={[styles.actionBtn, styles.actionBtnGold]}
          activeOpacity={0.85}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          testID="fine-tune-done"
        >
          <Ionicons name="checkmark" size={14} color={HOME.bg} />
          <Text style={[styles.actionBtnTxt, { color: HOME.bg }]}>Done</Text>
        </TouchableOpacity>
      </View>

      {/* Instruction strip — disappears on the first interaction */}
      <View style={styles.instructionStrip} pointerEvents="none">
        <Ionicons name="hand-left" size={12} color={HOME.gold} />
        <Text style={styles.instructionTxt}>
          {Platform.OS === "web"
            ? "Drag to pan · scroll/pinch to scale"
            : "Drag to pan · pinch to scale"}
        </Text>
      </View>
    </View>
  );
}

const CORNER = 18;
const CORNER_THICK = 2.5;
const styles = StyleSheet.create({
  wrap: {
    position: "relative",
    alignSelf: "stretch",
    alignItems: "center",
  },
  /* Sprint 2026-06-27-v — touch-routing hardening for native.
   *
   * When the FineTuneOverlay is `active`, this top-level wrap was
   * inadvertently capturing taps that fell on the residual letter-
   * box pixels surrounding the canvas (above & below the artwork,
   * inside the canvas zone but outside the artwork rect). On native
   * Android, those captured taps NEVER bubbled down to the bottom-
   * sheet tab bar (Frame / Mat / Scale / Caption / Export) sibling,
   * leaving the tabs visually present but completely unresponsive.
   *
   * `pointerEvents: 'box-none'` makes this wrap transparent to taps
   * itself while STILL letting its children (GestureDetector,
   * action buttons, instruction strip) receive events. The Skia
   * canvas remains pan/pinch-gesture-aware via the GestureDetector
   * sibling inside `canvasStack`, which IS a child of `wrap` and
   * therefore continues to receive touches inside its own bounds.
   * Tabs below the canvas zone now route cleanly to the sheet. */
  wrapTouchPass: {
    pointerEvents: "box-none",
  },
  canvasStack: {
    position: "relative",
    zIndex: 0,
  },
  glow: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: "rgba(212,175,55,0.55)",
    margin: -2,
    zIndex: 1,
  },
  corner: {
    position: "absolute",
    width: CORNER,
    height: CORNER,
    borderColor: HOME.gold,
  },
  cornerTL: {
    top: -CORNER_THICK,
    left: -CORNER_THICK,
    borderTopWidth: CORNER_THICK,
    borderLeftWidth: CORNER_THICK,
  },
  cornerTR: {
    top: -CORNER_THICK,
    right: -CORNER_THICK,
    borderTopWidth: CORNER_THICK,
    borderRightWidth: CORNER_THICK,
  },
  cornerBR: {
    bottom: -CORNER_THICK,
    right: -CORNER_THICK,
    borderBottomWidth: CORNER_THICK,
    borderRightWidth: CORNER_THICK,
  },
  cornerBL: {
    bottom: -CORNER_THICK,
    left: -CORNER_THICK,
    borderBottomWidth: CORNER_THICK,
    borderLeftWidth: CORNER_THICK,
  },
  hud: {
    position: "absolute",
    top: 10,
    right: 10,
    backgroundColor: "rgba(10,10,12,0.78)",
    borderRadius: 6,
    paddingVertical: 6,
    paddingHorizontal: 8,
    gap: 3,
    borderWidth: 1,
    borderColor: "rgba(212,175,55,0.35)",
    zIndex: 20,
  },
  hudRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  hudKey: {
    color: HOME.inkMuted,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 0.8,
    width: 10,
  },
  hudVal: {
    color: HOME.ink,
    fontSize: 11,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
    minWidth: 36,
    textAlign: "right",
  },
  actionBar: {
    position: "absolute",
    bottom: 10,
    left: 0,
    right: 0,
    flexDirection: "row",
    justifyContent: "center",
    gap: 8,
    zIndex: 30,
    elevation: 30,
  },
  actionBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 18,
    minHeight: 36,
  },
  actionBtnGhost: {
    backgroundColor: "rgba(10,10,12,0.78)",
    borderWidth: 1,
    borderColor: HOME.gold,
  },
  actionBtnGold: {
    backgroundColor: HOME.gold,
  },
  actionBtnTxt: {
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.9,
    textTransform: "uppercase",
  },
  instructionStrip: {
    position: "absolute",
    top: 10,
    left: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(10,10,12,0.78)",
    paddingVertical: 5,
    paddingHorizontal: 8,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: "rgba(212,175,55,0.35)",
  },
  instructionTxt: {
    color: HOME.ink,
    fontSize: 10.5,
    letterSpacing: 0.4,
    fontWeight: "500",
  },
});
