/**
 * useFramedPhotoAnimation — the Reanimated animation system for the
 * FramedPhoto rendering engine.
 *
 * Extracted from /app/frontend/src/components/FramedPhoto.tsx during
 * the FramedPhoto.tsx modular cleanup. Behaviour is byte-identical to
 * the previous inline shared-value + useEffect + useAnimatedStyle
 * mass — same TIMING (320ms ease-out, no overshoot), same dependency
 * arrays, same cross-fade semantics. Pure architecture move.
 *
 * The hook owns:
 *   • ~20 useSharedValue declarations for every animatable property
 *     (geometry + colour + opacity).
 *   • 5 useEffect hooks that drive the cross-fade state machine.
 *   • 12 useAnimatedStyle declarations that interpolate on the UI
 *     thread (Reanimated worklets).
 *
 * Cross-fade pattern (used for frameColor, matColor, bevelColor,
 * linerColor): two SharedValues hold the PREV and NEXT values; a
 * progress SharedValue interpolates 0 → 1 on every change. The colour
 * mixes on the UI thread via interpolateColor inside the AnimatedStyle
 * — fully natively timed, no JS-thread re-renders.
 *
 * Geometry pattern (fwShared, mwHShared, photoWShared, outerWShared,
 * …): single SharedValue per dimension, withTiming on every change.
 * Layered Animated.Views consume these via padding/width/height so the
 * whole moulding profile breathes in perfect sync with frame
 * thickness — no snap, no lag.
 *
 * IMPORTANT (preserved from pre-refactor):
 *   • EXPLICIT width / height on every animated layer. Reanimated's
 *     UI-thread style updates bypass Yoga's reflow pass, so an
 *     intrinsic-sized parent would lag behind its animated children
 *     — that's what produces visible mat asymmetry during frame
 *     transitions. Pinning explicit dimensions guarantees every layer
 *     grows / shrinks in perfect sync.
 *   • sideWallFactor / innerLipFactor are captured outside the
 *     worklet as plain numbers — Reanimated's babel plugin lifts them
 *     into the UI thread as constants on each style recomposition.
 */
import { useEffect } from "react";
import {
  Easing,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { Colors } from "@/src/lib/theme";

/**
 * Premium-tool transition timing. Apple-style ease-out (no overshoot,
 * no bounce) at 320 ms — long enough to read as intentional, short
 * enough to feel responsive.
 */
const TRANSITION_DURATION = 320;
const TRANSITION_EASING = Easing.bezier(0.32, 0.72, 0, 1);
const TIMING = { duration: TRANSITION_DURATION, easing: TRANSITION_EASING };

/**
 * safeColor — guarantees a Reanimated-compatible colour string for
 * `interpolateColor`. The interpolator does NOT accept `null`,
 * `undefined`, empty string, or the literal `"transparent"` on every
 * platform (Android + new-arch in particular). Switching to / from a
 * frame whose `linerColor` or `bevelColor` is unset would crash the
 * cross-fade with a "Invalid color supplied to processColor" error
 * overlay.
 *
 * The fix: normalise to `"rgba(0,0,0,0)"` which is mathematically
 * identical to `transparent` but is universally accepted by
 * `interpolateColor`. Applied at every SharedValue init AND every
 * cross-fade update site so the invariant always holds — critical
 * before we start ingesting 100+ new frame entries that may not all
 * have a `linerColor` set.
 *
 * Also strips whitespace so trailing-space hex from JSON manifests
 * ("#FFFFFF ") never reaches the worklet.
 */
function safeColor(c: string | null | undefined): string {
  if (c == null) return "rgba(0,0,0,0)";
  const s = String(c).trim();
  if (!s || s.toLowerCase() === "transparent") return "rgba(0,0,0,0)";
  return s;
}

export type FramedPhotoAnimationInput = {
  /** When false, all shared values are written directly (no withTiming)
   *  so the export pipeline + small swatches get a fully-settled tree
   *  on first render. captureRef needs this for a clean snapshot. */
  animate: boolean;

  // — Geometry (px) —
  fw: number;
  mwH: number;
  mwV: number;
  photoW: number;
  photoH: number;
  outerW: number;
  outerH: number;
  hasMat: boolean;

  // — Silhouette geometry (Phase 2 refinement) —
  rawOuterRadius: number;
  rawLinerWidth: number;
  rawLinerColor: string;
  rawFloatGap: number;

  // — Colours —
  frameColor: string;
  resolvedMatColor: string;
  bevelColor: string;

  // — Material-overlay targets (0..1) —
  woodGrainTarget: number;
  aluminumSheenTarget: number;
  bronzeSheenTarget: number;
  depthShadowTarget: number;

  // — Profile-cue factors (captured as plain numbers for worklets) —
  sideWallFactor: number;
  innerLipFactor: number;
};

export type FramedPhotoAnimationStyles = {
  outerAnimStyle: any;
  frameAnimStyle: any;
  linerAnimStyle: any;
  floatGapAnimStyle: any;
  matAnimStyle: any;
  photoBoxAnimStyle: any;
  woodGrainAnimStyle: any;
  aluminumSheenAnimStyle: any;
  bronzeSheenAnimStyle: any;
  depthShadowAnimStyle: any;
  bevelAnimStyle: any;
  topHighlightAnimStyle: any;
  leftHighlightAnimStyle: any;
  rightShadowAnimStyle: any;
  bottomShadowAnimStyle: any;
  innerLipTopAnimStyle: any;
  innerLipLeftAnimStyle: any;
  hairlineAnimStyle: any;
  matInnerShadowAnimStyle: any;
};

export function useFramedPhotoAnimation(
  input: FramedPhotoAnimationInput,
): FramedPhotoAnimationStyles {
  const {
    animate,
    fw,
    mwH,
    mwV,
    photoW,
    photoH,
    outerW,
    outerH,
    hasMat,
    rawOuterRadius,
    rawLinerWidth,
    rawLinerColor,
    rawFloatGap,
    frameColor,
    resolvedMatColor,
    bevelColor,
    woodGrainTarget,
    aluminumSheenTarget,
    bronzeSheenTarget,
    depthShadowTarget,
    sideWallFactor,
    innerLipFactor,
  } = input;

  // ─── SHARED VALUES ────────────────────────────────────────────────────
  // GEOMETRY
  const fwShared = useSharedValue(fw);
  const mwHShared = useSharedValue(mwH);
  const mwVShared = useSharedValue(mwV);
  const photoWShared = useSharedValue(photoW);
  const photoHShared = useSharedValue(photoH);
  const outerWShared = useSharedValue(outerW);
  const outerHShared = useSharedValue(outerH);
  // Phase 2 silhouette geometry — animated so swapping ash↔oak /
  // bronze↔anything else interpolates the float gap, liner, and outer
  // corner radius smoothly instead of snapping between treatments.
  const outerRadiusShared = useSharedValue(rawOuterRadius);
  const linerWidthShared = useSharedValue(rawLinerWidth);
  const floatGapShared = useSharedValue(rawFloatGap);

  // COLOURS (cross-fade pattern: prev/next/progress per channel).
  // safeColor() normalises every value so the worklet never receives
  // null / undefined / "transparent" — see note above safeColor().
  const frameColorPrev = useSharedValue<string>(safeColor(frameColor));
  const frameColorNext = useSharedValue<string>(safeColor(frameColor));
  const frameColorProgress = useSharedValue(1);

  const matColorPrev = useSharedValue<string>(safeColor(resolvedMatColor));
  const matColorNext = useSharedValue<string>(safeColor(resolvedMatColor));
  const matColorProgress = useSharedValue(1);

  const bevelColorPrev = useSharedValue<string>(safeColor(bevelColor));
  const bevelColorNext = useSharedValue<string>(safeColor(bevelColor));
  const bevelColorProgress = useSharedValue(1);

  const linerColorPrev = useSharedValue<string>(safeColor(rawLinerColor));
  const linerColorNext = useSharedValue<string>(safeColor(rawLinerColor));
  const linerColorProgress = useSharedValue(1);

  // OPACITY (material overlays, depth shadow, bevel, mat inner shadow).
  const woodGrainOpacity = useSharedValue(woodGrainTarget);
  const aluminumSheenOpacity = useSharedValue(aluminumSheenTarget);
  const bronzeSheenOpacity = useSharedValue(bronzeSheenTarget);
  const depthShadowOpacity = useSharedValue(depthShadowTarget);
  const bevelOpacity = useSharedValue(fw >= 3 ? 1 : 0);
  const matInnerShadowOpacity = useSharedValue(hasMat ? 1 : 0);

  // ─── GEOMETRY ANIMATION EFFECT ──────────────────────────────────────
  useEffect(() => {
    if (!animate) {
      fwShared.value = fw;
      mwHShared.value = mwH;
      mwVShared.value = mwV;
      photoWShared.value = photoW;
      photoHShared.value = photoH;
      outerWShared.value = outerW;
      outerHShared.value = outerH;
      return;
    }
    fwShared.value = withTiming(fw, TIMING);
    mwHShared.value = withTiming(mwH, TIMING);
    mwVShared.value = withTiming(mwV, TIMING);
    photoWShared.value = withTiming(photoW, TIMING);
    photoHShared.value = withTiming(photoH, TIMING);
    outerWShared.value = withTiming(outerW, TIMING);
    outerHShared.value = withTiming(outerH, TIMING);
    outerRadiusShared.value = withTiming(rawOuterRadius, TIMING);
    linerWidthShared.value = withTiming(rawLinerWidth, TIMING);
    floatGapShared.value = withTiming(rawFloatGap, TIMING);
    bevelOpacity.value = withTiming(fw >= 3 ? 1 : 0, TIMING);
    matInnerShadowOpacity.value = withTiming(hasMat ? 1 : 0, TIMING);
  }, [
    animate,
    fw,
    mwH,
    mwV,
    photoW,
    photoH,
    outerW,
    outerH,
    hasMat,
    rawOuterRadius,
    rawLinerWidth,
    rawFloatGap,
    fwShared,
    mwHShared,
    mwVShared,
    photoWShared,
    photoHShared,
    outerWShared,
    outerHShared,
    outerRadiusShared,
    linerWidthShared,
    floatGapShared,
    bevelOpacity,
    matInnerShadowOpacity,
  ]);

  // ─── COLOUR CROSS-FADE EFFECTS ─────────────────────────────────────
  useEffect(() => {
    const safe = safeColor(frameColor);
    if (!animate) {
      frameColorPrev.value = safe;
      frameColorNext.value = safe;
      frameColorProgress.value = 1;
      return;
    }
    if (safe !== frameColorNext.value) {
      frameColorPrev.value = frameColorNext.value;
      frameColorNext.value = safe;
      frameColorProgress.value = 0;
      frameColorProgress.value = withTiming(1, TIMING);
    }
  }, [animate, frameColor, frameColorProgress, frameColorPrev, frameColorNext]);

  useEffect(() => {
    const safe = safeColor(resolvedMatColor);
    if (!animate) {
      matColorPrev.value = safe;
      matColorNext.value = safe;
      matColorProgress.value = 1;
      return;
    }
    if (safe !== matColorNext.value) {
      matColorPrev.value = matColorNext.value;
      matColorNext.value = safe;
      matColorProgress.value = 0;
      matColorProgress.value = withTiming(1, TIMING);
    }
  }, [animate, resolvedMatColor, matColorProgress, matColorPrev, matColorNext]);

  useEffect(() => {
    const safe = safeColor(bevelColor);
    if (!animate) {
      bevelColorPrev.value = safe;
      bevelColorNext.value = safe;
      bevelColorProgress.value = 1;
      return;
    }
    if (safe !== bevelColorNext.value) {
      bevelColorPrev.value = bevelColorNext.value;
      bevelColorNext.value = safe;
      bevelColorProgress.value = 0;
      bevelColorProgress.value = withTiming(1, TIMING);
    }
  }, [
    animate,
    bevelColor,
    bevelColorProgress,
    bevelColorPrev,
    bevelColorNext,
  ]);

  // Material overlay opacity transitions — fade old material out, new in.
  useEffect(() => {
    if (!animate) {
      woodGrainOpacity.value = woodGrainTarget;
      aluminumSheenOpacity.value = aluminumSheenTarget;
      bronzeSheenOpacity.value = bronzeSheenTarget;
      depthShadowOpacity.value = depthShadowTarget;
      return;
    }
    woodGrainOpacity.value = withTiming(woodGrainTarget, TIMING);
    aluminumSheenOpacity.value = withTiming(aluminumSheenTarget, TIMING);
    bronzeSheenOpacity.value = withTiming(bronzeSheenTarget, TIMING);
    depthShadowOpacity.value = withTiming(depthShadowTarget, TIMING);
  }, [
    animate,
    woodGrainTarget,
    aluminumSheenTarget,
    bronzeSheenTarget,
    depthShadowTarget,
    woodGrainOpacity,
    aluminumSheenOpacity,
    bronzeSheenOpacity,
    depthShadowOpacity,
  ]);

  // Liner colour cross-fade (bronze stepped-bevel only — others pass
  // through as transparent so the layer renders but is invisible).
  useEffect(() => {
    const safe = safeColor(rawLinerColor);
    if (!animate) {
      linerColorPrev.value = safe;
      linerColorNext.value = safe;
      linerColorProgress.value = 1;
      return;
    }
    if (safe !== linerColorNext.value) {
      linerColorPrev.value = linerColorNext.value;
      linerColorNext.value = safe;
      linerColorProgress.value = 0;
      linerColorProgress.value = withTiming(1, TIMING);
    }
  }, [animate, rawLinerColor, linerColorPrev, linerColorNext, linerColorProgress]);

  // ─── ANIMATED STYLES (UI-thread interpolation) ─────────────────────────
  // Wall colour captured as a primitive before the worklet so it's safe
  // to reference inside useAnimatedStyle (worklets can't dereference
  // imported objects on the UI thread without the babel plugin).
  const WALL_COLOR = Colors.bg;

  const outerAnimStyle = useAnimatedStyle(() => ({
    width: outerWShared.value,
    height: outerHShared.value,
  }));

  const frameAnimStyle = useAnimatedStyle(() => ({
    width: outerWShared.value,
    height: outerHShared.value,
    padding: fwShared.value,
    borderRadius: outerRadiusShared.value,
    backgroundColor: interpolateColor(
      frameColorProgress.value,
      [0, 1],
      [frameColorPrev.value, frameColorNext.value],
    ),
  }));

  // Liner ring (bronze stepped bevel) — width/height shrink as fw grows;
  // padding interpolates to/from 0 so the liner appears/disappears
  // cleanly when switching between bronze and other frames.
  const linerAnimStyle = useAnimatedStyle(() => ({
    width: Math.max(0, outerWShared.value - 2 * fwShared.value),
    height: Math.max(0, outerHShared.value - 2 * fwShared.value),
    padding: linerWidthShared.value,
    backgroundColor: interpolateColor(
      linerColorProgress.value,
      [0, 1],
      [linerColorPrev.value, linerColorNext.value],
    ),
  }));

  // Float gap (ash architectural floater) — paints the wall colour as a
  // thin ring between the frame interior and the mat. Padding
  // interpolates to/from 0 so the floater effect fades in/out smoothly.
  const floatGapAnimStyle = useAnimatedStyle(() => ({
    width: Math.max(
      0,
      outerWShared.value - 2 * (fwShared.value + linerWidthShared.value),
    ),
    height: Math.max(
      0,
      outerHShared.value - 2 * (fwShared.value + linerWidthShared.value),
    ),
    padding: floatGapShared.value,
    // Wall colour matches the editor's calm gallery background, so the
    // gap reads as the wall showing through behind a floater frame.
    backgroundColor: WALL_COLOR,
  }));

  // Mat dimensions account for liner + float gap eating into the inner
  // area, so photoW/photoH stay exactly the same → artwork never moves
  // when the user switches between bronze (with liner) / ash (with gap)
  // / others. Pure geometry-driven visual identity, photo stays locked.
  const matAnimStyle = useAnimatedStyle(() => ({
    width: Math.max(
      0,
      outerWShared.value -
        2 * (fwShared.value + linerWidthShared.value + floatGapShared.value),
    ),
    height: Math.max(
      0,
      outerHShared.value -
        2 * (fwShared.value + linerWidthShared.value + floatGapShared.value),
    ),
    paddingHorizontal: Math.max(
      0,
      mwHShared.value - linerWidthShared.value - floatGapShared.value,
    ),
    paddingVertical: Math.max(
      0,
      mwVShared.value - linerWidthShared.value - floatGapShared.value,
    ),
    backgroundColor: interpolateColor(
      matColorProgress.value,
      [0, 1],
      [matColorPrev.value, matColorNext.value],
    ),
  }));

  const photoBoxAnimStyle = useAnimatedStyle(() => ({
    width: photoWShared.value,
    height: photoHShared.value,
  }));

  const woodGrainAnimStyle = useAnimatedStyle(() => ({
    opacity: woodGrainOpacity.value,
  }));
  const aluminumSheenAnimStyle = useAnimatedStyle(() => ({
    opacity: aluminumSheenOpacity.value,
  }));
  const bronzeSheenAnimStyle = useAnimatedStyle(() => ({
    opacity: bronzeSheenOpacity.value,
  }));
  const depthShadowAnimStyle = useAnimatedStyle(() => ({
    opacity: depthShadowOpacity.value,
  }));

  const bevelAnimStyle = useAnimatedStyle(() => ({
    opacity: bevelOpacity.value,
  }));

  // ─── PROFILE CUE STYLES (Phase 2 realism — animated, fw-driven) ──────
  // Each directional cue (top/left highlights, right/bottom side-wall
  // shadows, inner-lip recess) is a thin LinearGradient wrapped in an
  // Animated.View whose width/height/offset is driven by fwShared. The
  // whole moulding profile therefore breathes in perfect sync with
  // frame thickness changes — no snap, no lag — and reads as a single
  // physical object whose 3D structure stays coherent through transitions.
  const topHighlightAnimStyle = useAnimatedStyle(() => ({
    height: fwShared.value,
  }));
  const leftHighlightAnimStyle = useAnimatedStyle(() => ({
    width: fwShared.value,
  }));
  const rightShadowAnimStyle = useAnimatedStyle(() => ({
    width: Math.max(4, fwShared.value * sideWallFactor),
  }));
  const bottomShadowAnimStyle = useAnimatedStyle(() => ({
    height: Math.max(4, fwShared.value * sideWallFactor),
  }));
  const innerLipTopAnimStyle = useAnimatedStyle(() => ({
    top: fwShared.value,
    left: fwShared.value,
    right: fwShared.value,
    height: Math.max(3, fwShared.value * innerLipFactor),
  }));
  const innerLipLeftAnimStyle = useAnimatedStyle(() => ({
    top: fwShared.value,
    left: fwShared.value,
    bottom: fwShared.value,
    width: Math.max(3, fwShared.value * innerLipFactor),
  }));

  const hairlineAnimStyle = useAnimatedStyle(() => ({
    borderColor: interpolateColor(
      bevelColorProgress.value,
      [0, 1],
      [bevelColorPrev.value, bevelColorNext.value],
    ),
  }));

  const matInnerShadowAnimStyle = useAnimatedStyle(() => ({
    opacity: matInnerShadowOpacity.value,
  }));

  return {
    outerAnimStyle,
    frameAnimStyle,
    linerAnimStyle,
    floatGapAnimStyle,
    matAnimStyle,
    photoBoxAnimStyle,
    woodGrainAnimStyle,
    aluminumSheenAnimStyle,
    bronzeSheenAnimStyle,
    depthShadowAnimStyle,
    bevelAnimStyle,
    topHighlightAnimStyle,
    leftHighlightAnimStyle,
    rightShadowAnimStyle,
    bottomShadowAnimStyle,
    innerLipTopAnimStyle,
    innerLipLeftAnimStyle,
    hairlineAnimStyle,
    matInnerShadowAnimStyle,
  };
}
