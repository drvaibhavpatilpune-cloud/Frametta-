import React, { memo, useEffect, useMemo, useRef } from "react";
import { View, StyleSheet } from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import Animated, {
  Easing,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { Colors, Shadows } from "@/src/lib/theme";
import type { FrameOption } from "@/src/lib/api";
import {
  getProfileCue,
  getSideWallDepthFactor,
  getInnerLipDepthFactor,
  getOuterChamferFactor,
  getCornerOcclusionFactor,
} from "@/src/lib/frameProfile";
import type { FrameMaterial } from "@/src/lib/frameProfile";

/**
 * Premium-tool transition timing. Apple-style ease-out (no overshoot, no
 * bounce) at 320 ms — long enough to read as intentional, short enough to
 * feel responsive. Used for frame / mat / colour cross-transitions.
 */
const TRANSITION_DURATION = 320;
const TRANSITION_EASING = Easing.bezier(0.32, 0.72, 0, 1);
const TIMING = { duration: TRANSITION_DURATION, easing: TRANSITION_EASING };

/**
 * Subtle wood-grain overlay applied only to the Scandinavian Oak archetype.
 * Kept at low opacity so the material reads as real wood, not a decal.
 */
const WOOD_GRAIN_URL =
  "https://static.prod-images.emergentagent.com/jobs/55c0d61d-c36c-423f-8634-94e04248b6b0/images/b680ff5ba3a2d2ef0a7c2414a75fe3bdbd597e63032d72d0879ef0627d9bacc0.png";

/**
 * PhotoTransform — kept as a typed surface for future fine-tuning. In Phase 1
 * Foundation the editor surfaces NO sliders for these values; they remain at
 * DEFAULT_PHOTO_TRANSFORM. The crop tool bakes the user's composition into
 * the photo URI itself so this struct stays at its identity.
 */
export type PhotoTransform = {
  zoom: number; // 1 = identity
  panX: number; // -1..1 (fraction of stable photo window)
  panY: number; // -1..1
  rotate: number; // degrees of visual rotation
  fit: "cover" | "contain";
};

export const DEFAULT_PHOTO_TRANSFORM: PhotoTransform = {
  zoom: 1,
  panX: 0,
  panY: 0,
  rotate: 0,
  fit: "cover",
};

type Props = {
  photoUri: string | null;
  frame: FrameOption;
  containerWidth: number;
  /** Optional max outer height budget (photo-locked layout only). */
  containerHeight?: number;
  aspect: number; // print aspect = width / height
  /** Override mat width (px proportional units). Defaults to frame.matWidth. */
  matWidth?: number;
  /** Override mat color. Defaults to frame.matColor. */
  matColor?: string;
  /** Override frame thickness (px proportional units). Defaults to frame.defaultWidth. */
  frameWidth?: number;
  showShadow?: boolean;
  /** Subtle single-sheen highlight — defaults ON. */
  showGlassReflection?: boolean;
  photoTransform?: PhotoTransform;
  /** Source photo aspect — drives adaptive contain/cover for composition preservation. */
  photoAspect?: number;
  /**
   * Photo-Locked Additive Layout — when true, the photo window is sized first
   * from (containerWidth, aspect), then the frame + mat are added OUTSIDE.
   * The total composition is uniformly scaled down to fit
   * (containerWidth, containerHeight). Switching frame style / mat width
   * therefore CANNOT change what's visible inside the photo.
   *
   * Default false → legacy outer-locked layout used by tiny swatches.
   */
  photoLockedLayout?: boolean;
  /**
   * EXPORT FILL MODE — when true, the framed artwork's OUTER bounds
   * exactly equal (containerWidth, containerHeight). The frame + mat
   * thicknesses are computed inward from there. This is the layout used
   * by the export pipeline so the framed art completely fills the
   * artwork box inside the social-grade ExportCanvas (no FramedPhoto-
   * internal whitespace eating into the export's 88% artwork budget).
   *
   * Default false → preview / catalogue / archetype-card layouts keep
   * their existing size-driven internal whitespace behaviour. This flag
   * affects ONLY the export pipeline.
   */
  exportFillMode?: boolean;
  /**
   * Physical print dimensions in inches (or any consistent unit). When
   * provided, the renderer maps the LONGEST dimension to a perceptual
   * visual scale so larger prints visibly read as bigger / more
   * substantial on screen, and small prints feel more intimate. The
   * composition INSIDE the photo is unchanged — only the relative size
   * of (photo + frame + mat) scales together. No fake zoom or stretch.
   */
  printDimensions?: { width: number; height: number };
};

const BASE_REF = 320;

/**
 * REF_LONGEST is the longest dimension (in inches) of the LARGEST print
 * preset we expose (24×36). The renderer fits the largest composition into
 * the canvas, then scales every other size proportionally to that reference
 * — so smaller prints visibly read as smaller artwork, and larger prints
 * fill more of the canvas.
 */
const REF_LONGEST_INCHES = 36;

/**
 * Convert a print's longest dimension (inches) into a perceptual scale factor.
 *
 * Curve: sizeScale = (longest / 36)^0.35
 *   5×7   → 0.56     8×10  → 0.62     11×14 → 0.70
 *   16×20 → 0.80     24×36 → 1.00
 *
 * Linear ratio 5×7 → 24×36 ≈ 1.8× — clearly perceptible but calm,
 * gallery-believable, never dramatic. Frame & mat multipliers track a much
 * gentler curve so mouldings stay stable in feel across sizes (a single
 * physical "Museum Heritage" moulding shouldn't visibly double in thickness
 * when you move from 8×10 to 24×36 — only the artwork should command attention).
 */
function computeSizeScale(longestInches: number) {
  const norm = Math.min(1, Math.max(0.1, longestInches) / REF_LONGEST_INCHES);
  const sizeScale = Math.pow(norm, 0.35);
  const frameMul = 0.70 + 0.30 * sizeScale; // 0.70 → 1.00 — restrained
  const matMul = 0.75 + 0.25 * sizeScale;   // 0.75 → 1.00 — restrained
  return { sizeScale, frameMul, matMul };
}

/**
 * Restrained mat intelligence: shrink the mat when the photo is portrait or
 * the frame uses a flat-edge profile so the mat never overpowers the artwork.
 */
function computeEffectiveMat(
  baseMat: number,
  containerWidth: number,
  frameWidthPx: number,
  photoAspect: number | undefined,
): number {
  if (!baseMat) return 0;
  let mw = baseMat;
  if (photoAspect && photoAspect > 0) {
    if (photoAspect < 0.75) mw = baseMat * 0.65;       // tall portrait
    else if (photoAspect < 1.0) mw = baseMat * 0.8;    // portrait
  }
  // Cap mat so it can never consume more than a quarter of the inside area.
  const maxAllowed = Math.max(0, (containerWidth - 2 * frameWidthPx) * 0.28);
  return Math.min(mw, maxAllowed);
}

function FramedPhotoImpl({
  photoUri,
  frame,
  containerWidth,
  containerHeight,
  aspect,
  matWidth,
  matColor,
  frameWidth,
  showShadow = true,
  showGlassReflection = true,
  photoTransform,
  photoAspect,
  photoLockedLayout = false,
  exportFillMode = false,
  printDimensions,
}: Props) {
  const t = photoTransform ?? DEFAULT_PHOTO_TRANSFORM;

  // ─────────────────────────────────────────────────────────────────────
  // LAYOUT
  //
  // PHOTO-LOCKED MODE:
  //   - Photo renders at its TRUE cropped aspect.
  //   - contentFit is ALWAYS "cover" so no letterbox bands can ever appear.
  //   - Mat is SYMMETRIC at the user's chosen preset thickness — never
  //     extended to force the outer onto a different aspect. The mat is
  //     the only visible border system, exactly at the thickness the user
  //     selected. No invisible vertical letterboxing.
  //   - Outer dimensions = photo + 2*(mat + frame) on each axis. The SIZE
  //     preset is a print-intent label only — it does not drive layout.
  //   - The whole composition is uniformly scaled to fit
  //     (containerWidth, containerHeight) so it never overflows.
  // ─────────────────────────────────────────────────────────────────────
  const layout = useMemo(() => {
    const resolvedMatColor = matColor ?? frame.matColor;
    const resolvedMatWidthUnits = matWidth ?? frame.matWidth;

    if (exportFillMode) {
      // ─── EXPORT FILL LAYOUT ────────────────────────────────────────────
      // Used by the export pipeline. The framed art's OUTER bounds
      // exactly equal (containerWidth, containerHeight), which the
      // export's ExportCanvas pre-sized to the print aspect inside the
      // 88% artwork budget of a 1080×1080 social-grade canvas. Frame +
      // mat thicknesses are then computed INWARD from the outer bounds
      // (the opposite of photoLockedLayout's outward-expanding behaviour)
      // so the framed art completely fills the wrapper with NO internal
      // whitespace. This was the root cause of "exported artwork looks
      // small": photoLockedLayout produces ~65% framed-art-to-container
      // ratio because it sizes the photo at 78% of the container then
      // adds frame+mat outside.
      // ──────────────────────────────────────────────────────────────────
      const outerW = containerWidth;
      const outerH = containerHeight ?? containerWidth / aspect;

      // Frame + mat thickness — scaled to the export's outer dimensions
      // so the moulding looks proportionally correct at the larger size.
      // Print-size multipliers (frameMul / matMul) still apply so a
      // 24×36 export still reads "heavier" than a 5×7 export.
      const longest = printDimensions
        ? Math.max(printDimensions.width, printDimensions.height)
        : 20;
      const { sizeScale, frameMul, matMul } = computeSizeScale(longest);
      // Calibrated against BASE_REF (320 px) — the same reference the
      // preview's photoLockedLayout uses, so frame/mat proportions look
      // consistent between preview and export.
      const baseScale = (Math.min(outerW, outerH) / BASE_REF) * sizeScale;
      let rawFw = Math.max(
        1.6,
        (frameWidth ?? frame.defaultWidth) * baseScale * frameMul,
      );
      let baseMat = (resolvedMatWidthUnits || 0) * baseScale * matMul;

      // ─── SAFE-AREA CAP ────────────────────────────────────────────
      // Frame + mat together must NEVER exceed 28% of the smaller
      // outer dimension on EACH SIDE — guarantees the photo stays at
      // a minimum of ~44% of the outer (after both sides eat in). For
      // very thick mouldings on a small artwork box, this prevents
      // the photo from being crushed and the artwork (TIER 1 in the
      // safe-area priority order) from being effectively cropped.
      const maxPerSide = Math.min(outerW, outerH) * 0.28;
      const totalPerSide = rawFw + baseMat;
      if (totalPerSide > maxPerSide && totalPerSide > 0) {
        const cap = maxPerSide / totalPerSide;
        rawFw *= cap;
        baseMat *= cap;
      }

      // Photo size — outer bounds minus frame + mat thickness on each
      // side. Because the outer bounds match the print aspect exactly,
      // the resulting photo bounds also preserve aspect.
      const photoW = Math.max(20, outerW - 2 * (rawFw + baseMat));
      const photoH = Math.max(20, outerH - 2 * (rawFw + baseMat));

      return {
        outerW,
        outerH,
        photoW,
        photoH,
        fw: rawFw,
        mwH: baseMat,
        mwV: baseMat,
        resolvedMatColor,
      };
    }

    if (photoLockedLayout) {
      // ─── SIZE-DRIVEN LAYOUT ────────────────────────────────────────────
      // The renderer sizes the LARGEST possible composition (24×36 + max
      // mouldings) to fit ~78% of the canvas. Every smaller print is then
      // scaled DOWN from that reference using a √ curve. This guarantees a
      // perceptible, intentional size difference between e.g. 5×7 and 16×20
      // — the user sees their print choice on the wall, not just a label.
      // ─────────────────────────────────────────────────────────────────
      const longest = printDimensions
        ? Math.max(printDimensions.width, printDimensions.height)
        : 20;
      const { sizeScale, frameMul, matMul } = computeSizeScale(longest);

      const renderAspect = photoAspect && photoAspect > 0 ? photoAspect : aspect;
      const canvasW = containerWidth;
      const canvasH = containerHeight ?? canvasW * 1.4;

      // Reference: at sizeScale = 1 (24×36), the longest edge of the PHOTO
      // window occupies ~78% of the smaller canvas dimension. The remaining
      // 22% headroom absorbs the thickest possible mat + frame stack.
      const refLongestPx = Math.min(canvasW, canvasH) * 0.78;
      const photoLongestPx = refLongestPx * sizeScale;

      let photoBaseW: number;
      let photoBaseH: number;
      if (renderAspect >= 1) {
        photoBaseW = photoLongestPx;
        photoBaseH = photoLongestPx / renderAspect;
      } else {
        photoBaseH = photoLongestPx;
        photoBaseW = photoLongestPx * renderAspect;
      }

      const baseScale = photoBaseW / BASE_REF;
      // Floor frame thickness at 1.6 px so the bevel + hairline still render
      // on tiny prints (gallery-minimal on 4×6 would otherwise be sub-pixel).
      const rawFw = Math.max(
        1.6,
        (frameWidth ?? frame.defaultWidth) * baseScale * frameMul,
      );
      const baseMat = (resolvedMatWidthUnits || 0) * baseScale * matMul;
      const mw = computeEffectiveMat(baseMat, photoBaseW, rawFw, photoAspect);

      const outerWNatural = photoBaseW + 2 * (rawFw + mw);
      const outerHNatural = photoBaseH + 2 * (rawFw + mw);

      // Safety net only — at sizeScale ≤ 1 the composition is engineered to
      // fit, so this clamp is effectively identity for in-spec sizes.
      const overflowScale = Math.min(
        1,
        canvasW / outerWNatural,
        canvasH / outerHNatural,
      );
      const photoW = photoBaseW * overflowScale;
      const photoH = photoBaseH * overflowScale;
      const fw = rawFw * overflowScale;
      const mwScaled = mw * overflowScale;
      return {
        outerW: photoW + 2 * (fw + mwScaled),
        outerH: photoH + 2 * (fw + mwScaled),
        photoW,
        photoH,
        fw,
        mwH: mwScaled,
        mwV: mwScaled,
        resolvedMatColor,
      };
    }

    // OUTER-LOCKED LAYOUT (small swatches / cards) — uniform mat.
    const w = containerWidth;
    const h = w / aspect;
    const scale = w / BASE_REF;
    const rawFw = (frameWidth ?? frame.defaultWidth) * scale;
    const baseMat = (resolvedMatWidthUnits || 0) * scale;
    const rawMw = computeEffectiveMat(baseMat, w, rawFw, photoAspect);
    const fw = rawFw;
    const photoW = Math.max(1, w - 2 * (fw + rawMw));
    const photoH = Math.max(1, h - 2 * (fw + rawMw));
    return {
      outerW: w,
      outerH: h,
      photoW,
      photoH,
      fw,
      mwH: rawMw,
      mwV: rawMw,
      resolvedMatColor,
    };
  }, [
    containerWidth,
    containerHeight,
    aspect,
    frame,
    matWidth,
    matColor,
    frameWidth,
    photoAspect,
    photoLockedLayout,
    exportFillMode,
    printDimensions,
  ]);

  const { outerW, outerH, photoW, photoH, fw, mwH, mwV, resolvedMatColor } = layout;

  // ─────────────────────────────────────────────────────────────────────
  // PREMIUM TRANSITION SYSTEM (photo-locked layout only)
  //
  // All visible frame / mat properties live in shared values that smoothly
  // interpolate via withTiming on any prop change. This is what makes
  // archetype switching read as "another premium presentation of the same
  // artwork" rather than "the UI rebuilding itself".
  //
  // The photo's centre never moves (the outer composition is centred), so
  // the artwork stays visually locked — only the frame & mat breathe.
  //
  // Small swatch instances (containerWidth = 96 in archetype cards) keep
  // the snap behaviour: they're decorative selectors, not the hero.
  // ─────────────────────────────────────────────────────────────────────
  // Animations only in the interactive editor preview. Both the small
  // catalogue swatches AND the off-screen export renderer use the static
  // path — captureRef needs a settled tree, not in-flight Reanimated values.
  const animate = photoLockedLayout && !exportFillMode;
  const hasMat = mwH > 0 || mwV > 0;

  // ─── PHASE 2 — Material identity helpers ─────────────────────────────
  // Resolved at render time from the frame data — each material drives a
  // specific overlay (wood grain, brushed sheen, patina) and a specific
  // depth-shadow intensity inside the mat.
  const material = (frame as any).material as FrameMaterial;
  const profileDepth = ((frame as any).profileDepth as
    | "slim"
    | "medium"
    | "gallery"
    | undefined) ?? "medium";

  // ─── PHASE 2 REALISM OVERHAUL — physical profile cue calibration ─────
  // Single source of truth in /src/lib/frameProfile.ts. The same cue
  // calibration is used by the catalogue thumbnails (FrameCornerPreview),
  // this editor preview, AND the export pipeline — so a frame's identity
  // (top-face highlight strength, side-wall depth, inner-lip recess
  // intensity, etc.) is identical across every surface of the app.
  const cue = useMemo(() => getProfileCue(material), [material]);
  const sideWallFactor = getSideWallDepthFactor(profileDepth);
  const innerLipFactor = getInnerLipDepthFactor(profileDepth);
  // F1A — extra-realism factors. Chamfer = thin outer-edge highlight
  // band width; cornerSize = side length of the corner-occlusion AO
  // square. Both scale with frame thickness so slim mouldings get
  // subtle cues and gallery mouldings get more pronounced ones.
  const chamferFactor = getOuterChamferFactor(profileDepth);
  const cornerOcclusionFactor = getCornerOcclusionFactor(profileDepth);

  // ─── Phase 2 refinement — silhouette geometry ────────────────────────
  // outerRadius — softens the frame's outer corners (oak slightly, ash
  // barely, others razor-sharp). Drives differentiation by SHAPE.
  // linerWidth + linerColor — a thin coloured ring between the frame and
  // the mat. Used by Museum Heritage bronze for the collector-style
  // stepped bevel inner shadow line.
  // floatGap — a thin "air" ring between the frame interior and the
  // mat/liner. Used by Scandinavian Ash to read as an architectural
  // floater frame (airy, lifted).
  const rawOuterRadius = ((frame as any).outerRadius as number | undefined) ?? 0;
  const rawLinerWidth = ((frame as any).linerWidth as number | undefined) ?? 0;
  const rawLinerColor =
    ((frame as any).linerColor as string | undefined) ?? "transparent";
  const rawFloatGap = ((frame as any).floatGap as number | undefined) ?? 0;

  // Material-driven overlay opacities — restrained, artwork-first.
  // Wood materials: subtle grain modulation over the dominant frame colour.
  // Metal materials: faint directional sheen (matte) or brushed sheen + patina (bronze).
  //
  // MICRO-LIGHTING REFINEMENT — walnut grain dropped 0.30 → 0.24 so the
  // dark wood absorbs light into tonal depth instead of reading as a
  // surface decal. Ash and oak unchanged (already restrained).
  const woodGrainTarget = (() => {
    if (material === "natural-oak") return 0.22;
    if (material === "dark-walnut") return 0.24; // softer absorption
    if (material === "white-ash") return 0.10;   // very subtle on pale wood
    return 0;
  })();
  const aluminumSheenTarget = material === "matte-aluminum" ? 1 : 0;
  const bronzeSheenTarget = material === "antique-bronze" ? 1 : 0;

  // Depth shadow intensity inside the mat — the frame's inner edge casts a
  // soft shadow onto the mat. The deeper the profile, the more pronounced.
  const depthShadowTarget = (() => {
    if (!hasMat) return 0; // no mat = no inner-edge shadow surface
    if (profileDepth === "slim") return 0.35;
    if (profileDepth === "gallery") return 1.0;
    return 0.65; // medium
  })();

  const fwShared = useSharedValue(fw);
  const mwHShared = useSharedValue(mwH);
  const mwVShared = useSharedValue(mwV);
  const photoWShared = useSharedValue(photoW);
  const photoHShared = useSharedValue(photoH);
  const outerWShared = useSharedValue(outerW);
  const outerHShared = useSharedValue(outerH);
  // Phase 2 silhouette geometry — animated so swapping ash↔oak / bronze↔
  // anything else interpolates the float gap, liner, and outer corner
  // radius smoothly instead of snapping between treatments.
  const outerRadiusShared = useSharedValue(rawOuterRadius);
  const linerWidthShared = useSharedValue(rawLinerWidth);
  const floatGapShared = useSharedValue(rawFloatGap);
  const linerColorPrev = useSharedValue<string>(rawLinerColor);
  const linerColorNext = useSharedValue<string>(rawLinerColor);
  const linerColorProgress = useSharedValue(1);

  // ─── Colour cross-fade via shared values (NOT refs) ──────────────────
  // Previously these were useRef objects, which Reanimated tried to
  // serialize for worklet execution and then warn about. Using
  // useSharedValue<string> avoids the warning entirely and gives correct
  // UI-thread interpolation.
  const frameColorPrev = useSharedValue<string>(frame.color);
  const frameColorNext = useSharedValue<string>(frame.color);
  const frameColorProgress = useSharedValue(1);

  const matColorPrev = useSharedValue<string>(resolvedMatColor);
  const matColorNext = useSharedValue<string>(resolvedMatColor);
  const matColorProgress = useSharedValue(1);

  const bevelColorPrev = useSharedValue<string>(
    frame.bevelColor ?? "rgba(0,0,0,0.45)",
  );
  const bevelColorNext = useSharedValue<string>(
    frame.bevelColor ?? "rgba(0,0,0,0.45)",
  );
  const bevelColorProgress = useSharedValue(1);

  // Material overlay opacities — all driven smoothly so swapping a wood
  // frame for a metal frame fades grain ↔ sheen with no flicker.
  const woodGrainOpacity = useSharedValue(woodGrainTarget);
  const aluminumSheenOpacity = useSharedValue(aluminumSheenTarget);
  const bronzeSheenOpacity = useSharedValue(bronzeSheenTarget);
  const depthShadowOpacity = useSharedValue(depthShadowTarget);

  // Bevel + inner shadow opacity track frame thickness — a near-zero
  // bevel on a thin gallery-minimal frame fades out gracefully instead
  // of snapping off at fw < 3.
  const bevelOpacity = useSharedValue(fw >= 3 ? 1 : 0);
  const matInnerShadowOpacity = useSharedValue(hasMat ? 1 : 0);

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

  useEffect(() => {
    if (!animate) {
      frameColorPrev.value = frame.color;
      frameColorNext.value = frame.color;
      frameColorProgress.value = 1;
      return;
    }
    if (frame.color !== frameColorNext.value) {
      frameColorPrev.value = frameColorNext.value;
      frameColorNext.value = frame.color;
      frameColorProgress.value = 0;
      frameColorProgress.value = withTiming(1, TIMING);
    }
  }, [animate, frame.color, frameColorProgress, frameColorPrev, frameColorNext]);

  useEffect(() => {
    if (!animate) {
      matColorPrev.value = resolvedMatColor;
      matColorNext.value = resolvedMatColor;
      matColorProgress.value = 1;
      return;
    }
    if (resolvedMatColor !== matColorNext.value) {
      matColorPrev.value = matColorNext.value;
      matColorNext.value = resolvedMatColor;
      matColorProgress.value = 0;
      matColorProgress.value = withTiming(1, TIMING);
    }
  }, [animate, resolvedMatColor, matColorProgress, matColorPrev, matColorNext]);

  useEffect(() => {
    const nextBevel = frame.bevelColor ?? "rgba(0,0,0,0.45)";
    if (!animate) {
      bevelColorPrev.value = nextBevel;
      bevelColorNext.value = nextBevel;
      bevelColorProgress.value = 1;
      return;
    }
    if (nextBevel !== bevelColorNext.value) {
      bevelColorPrev.value = bevelColorNext.value;
      bevelColorNext.value = nextBevel;
      bevelColorProgress.value = 0;
      bevelColorProgress.value = withTiming(1, TIMING);
    }
  }, [
    animate,
    frame.bevelColor,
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
    if (!animate) {
      linerColorPrev.value = rawLinerColor;
      linerColorNext.value = rawLinerColor;
      linerColorProgress.value = 1;
      return;
    }
    if (rawLinerColor !== linerColorNext.value) {
      linerColorPrev.value = linerColorNext.value;
      linerColorNext.value = rawLinerColor;
      linerColorProgress.value = 0;
      linerColorProgress.value = withTiming(1, TIMING);
    }
  }, [animate, rawLinerColor, linerColorPrev, linerColorNext, linerColorProgress]);

  // ─── Animated styles (UI-thread interpolation) ───────────────────────
  // CRITICAL: every animated layer carries EXPLICIT width / height (not
  // intrinsic sizing). Reanimated's UI-thread style updates bypass Yoga's
  // reflow pass, so an intrinsic-sized parent would lag behind its
  // animated children — that's what produces visible mat asymmetry during
  // frame transitions. Pinning explicit dimensions guarantees every layer
  // grows / shrinks in perfect sync.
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
  // padding interpolates to/from 0 so the liner appears/disappears cleanly
  // when switching between bronze and other frames.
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

  // Wall colour captured as a primitive before the worklet so it's safe
  // to reference inside useAnimatedStyle (worklets can't dereference
  // imported objects on the UI thread without the babel plugin).
  const WALL_COLOR = Colors.bg;

  // Float gap (ash architectural floater) — paints the wall colour as a
  // thin ring between the frame interior and the mat. Padding interpolates
  // to/from 0 so the floater effect fades in/out smoothly.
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
  // whole moulding profile therefore breathes in perfect sync with frame
  // thickness changes — no snap, no lag — and reads as a single physical
  // object whose 3D structure stays coherent through transitions.
  //
  // The factors (sideWallFactor / innerLipFactor) are captured outside
  // the worklet as plain numbers — Reanimated's babel plugin lifts them
  // into the UI thread as constants on each style recomposition.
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

  // ─────────────────────────────────────────────────────────────────────
  // PHOTO TRANSFORM (currently a no-op at defaults — kept for crop tool feed)
  // ─────────────────────────────────────────────────────────────────────
  const photoTransformStyle = useMemo(
    () => ({
      transform: [
        { translateX: t.panX * photoW * 0.5 },
        { translateY: t.panY * photoH * 0.5 },
        { scale: t.zoom },
        { rotate: `${t.rotate}deg` },
      ] as any,
    }),
    [t.panX, t.panY, t.zoom, t.rotate, photoW, photoH],
  );

  const outerShadowStyle = showShadow ? Shadows.artwork : undefined;

  // ─────────────────────────────────────────────────────────────────────
  // RENDERERS — animated paths for photo-locked layout; fallback static
  // paths preserved for the small swatch / archetype-card instances.
  // ─────────────────────────────────────────────────────────────────────
  const renderPhoto = () => {
    const photoBoxStyle = animate
      ? photoBoxAnimStyle
      : { width: photoW, height: photoH };
    // ─── PHOTO FIT MODE (E8 fix) ────────────────────────────────────────
    // In exportFillMode the frame's APERTURE aspect doesn't exactly
    // match the photo aspect (a mathematical consequence of subtracting
    // a uniform frame+mat thickness from non-square outer bounds — the
    // aperture is always slightly more square than the outer). With
    // contentFit "cover" the photo gets cropped to fill the slight
    // aspect mismatch — the user reported this as "left side of the
    // artwork is disappearing during share".
    //
    // FIX: in exportFillMode use contentFit "contain" so the FULL
    // photo is always visible. Any tiny aspect mismatch is absorbed
    // by a sliver of mat color on the short axis (the photoBox bg is
    // explicitly set to the mat color so the sliver visually reads as
    // a touch of extra mat, not a void).
    //
    // The on-screen preview (photoLockedLayout) continues to use
    // cover-fit because there the aperture is sized exactly to the
    // photo aspect at layout time — cover and contain produce
    // identical output.
    const resolvedMatColor = matColor ?? frame.matColor ?? "#F4EFE6";
    const photoContentFit: "cover" | "contain" = exportFillMode ? "contain" : "cover";
    const photoBoxBgColor = exportFillMode ? resolvedMatColor : "transparent";
    if (!photoUri) {
      return (
        <Animated.View
          style={[
            { overflow: "hidden", backgroundColor: photoBoxBgColor },
            photoBoxStyle as any,
          ]}
        >
          <View style={styles.placeholder} />
        </Animated.View>
      );
    }
    return (
      <Animated.View
        style={[
          { overflow: "hidden", backgroundColor: photoBoxBgColor },
          photoBoxStyle as any,
        ]}
      >
        <Image
          source={{ uri: photoUri }}
          style={[{ width: "100%", height: "100%" }, photoTransformStyle]}
          contentFit={photoContentFit}
          cachePolicy="memory-disk"
          transition={120}
          recyclingKey={`fg-${photoUri.slice(-32)}`}
        />
        {/* Single restrained sheen — a very subtle diagonal highlight. */}
        {showGlassReflection && (
          <LinearGradient
            pointerEvents="none"
            colors={["rgba(255,255,255,0.06)", "rgba(255,255,255,0)"]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={StyleSheet.absoluteFillObject}
          />
        )}
        {/* Subtle inner shadow ring — grounds the photo inside the mat. */}
        {animate ? (
          <Animated.View
            pointerEvents="none"
            style={[styles.photoInnerShadow, matInnerShadowAnimStyle]}
          />
        ) : (
          hasMat && (
            <View pointerEvents="none" style={styles.photoInnerShadow} />
          )
        )}
      </Animated.View>
    );
  };

  // ─────────────────────────────────────────────────────────────────────
  // INNER DEPTH SHADOW — the frame's inner edge casts a soft shadow on
  // the mat top. Proportional to profileDepth (slim / medium / gallery).
  // Rendered inside the mat as an absolute overlay so the photo never
  // moves; only the perceived depth changes between archetypes.
  // ─────────────────────────────────────────────────────────────────────
  const renderInnerDepthShadow = () => {
    if (!animate) {
      if (!hasMat || depthShadowTarget <= 0) return null;
      return (
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFillObject, { opacity: depthShadowTarget }]}
        >
          <LinearGradient
            pointerEvents="none"
            colors={["rgba(0,0,0,0.16)", "rgba(0,0,0,0)"]}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 0.5 }}
            style={{ position: "absolute", top: 0, left: 0, right: 0, height: "16%" }}
          />
          <LinearGradient
            pointerEvents="none"
            colors={["rgba(0,0,0,0.10)", "rgba(0,0,0,0)"]}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 0.5, y: 0.5 }}
            style={{ position: "absolute", top: 0, bottom: 0, left: 0, width: "6%" }}
          />
          <LinearGradient
            pointerEvents="none"
            colors={["rgba(0,0,0,0)", "rgba(0,0,0,0.10)"]}
            start={{ x: 0.5, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={{ position: "absolute", top: 0, bottom: 0, right: 0, width: "6%" }}
          />
        </View>
      );
    }
    return (
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFillObject, depthShadowAnimStyle]}
      >
        <LinearGradient
          pointerEvents="none"
          colors={["rgba(0,0,0,0.16)", "rgba(0,0,0,0)"]}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 0.5 }}
          style={{ position: "absolute", top: 0, left: 0, right: 0, height: "16%" }}
        />
        <LinearGradient
          pointerEvents="none"
          colors={["rgba(0,0,0,0.10)", "rgba(0,0,0,0)"]}
          start={{ x: 0, y: 0.5 }}
          end={{ x: 0.5, y: 0.5 }}
          style={{ position: "absolute", top: 0, bottom: 0, left: 0, width: "6%" }}
        />
        <LinearGradient
          pointerEvents="none"
          colors={["rgba(0,0,0,0)", "rgba(0,0,0,0.10)"]}
          start={{ x: 0.5, y: 0.5 }}
          end={{ x: 1, y: 0.5 }}
          style={{ position: "absolute", top: 0, bottom: 0, right: 0, width: "6%" }}
        />
      </Animated.View>
    );
  };

  const renderMat = () => {
    // Photo-locked path: ALWAYS render the mat wrapper so its padding +
    // background colour can interpolate smoothly to/from zero — switching
    // mat presets never mounts/unmounts a node and never flickers.
    //
    // Layer hierarchy in the animated path (all always mounted; layers
    // collapse to padding-zero when inactive):
    //   Liner (bronze stepped accent)  →
    //     FloatGap (ash architectural gap, wall colour) →
    //       Mat (mat colour) → photo
    // Photo position stays locked at the centre regardless of which
    // intermediate layers are active — pure geometry-driven identity.
    if (animate) {
      return (
        <Animated.View
          style={[
            {
              position: "relative",
              alignItems: "center",
              justifyContent: "center",
              overflow: "hidden",
            },
            linerAnimStyle,
          ]}
        >
          <Animated.View
            style={[
              {
                position: "relative",
                alignItems: "center",
                justifyContent: "center",
                overflow: "hidden",
              },
              floatGapAnimStyle,
            ]}
          >
            <Animated.View
              style={[
                {
                  position: "relative",
                  alignItems: "center",
                  justifyContent: "center",
                  overflow: "hidden",
                },
                matAnimStyle,
              ]}
            >
              {renderInnerDepthShadow()}
              {renderPhoto()}
            </Animated.View>
          </Animated.View>
        </Animated.View>
      );
    }
    // Static path (small swatches / archetype cards).
    if (mwH <= 0 && mwV <= 0) {
      return renderPhoto();
    }
    return (
      <View
        style={{
          paddingHorizontal: mwH,
          paddingVertical: mwV,
          backgroundColor: resolvedMatColor,
          position: "relative",
          overflow: "hidden",
        }}
      >
        {renderInnerDepthShadow()}
        {renderPhoto()}
      </View>
    );
  };

  // ─────────────────────────────────────────────────────────────────────
  // PHYSICAL PROFILE CUES — Phase 2 realism.
  //
  // Renders the moulding as a dimensional 3D object using 5 restrained
  // directional gradients (calibrated per material in frameProfile.ts).
  // Lighting direction is FIXED (key light from top-left) for every
  // frame on every surface — catalogue, editor, and export share the
  // exact same physical profile language.
  //
  //   ┌─────────────────────────────────┐
  //   │ TOP HIGHLIGHT  (top-face light) │
  //   ├──┬───────────────────────────┬──┤
  //   │L │                           │R │  L = LEFT highlight
  //   │  │       inner-lip-top       │  │  R = RIGHT side-wall shadow
  //   │  │ ┌─────────────────────┐ │  │
  //   │  │ │ il                  │ │  │   il = inner-lip-left recess
  //   │  │ │                     │ │  │   (these recesses sit OVER the
  //   │  │ │     (mat / photo)   │ │  │    mat's outer edge so the
  //   │  │ │                     │ │  │    frame reads as PHYSICALLY
  //   │  │ └─────────────────────┘ │  │    stepping down to the mat)
  //   │  │                           │  │
  //   ├──┴───────────────────────────┴──┤
  //   │ BOTTOM SHADOW (side-wall depth) │
  //   └─────────────────────────────────┘
  //
  // The depth doesn't come from a single bevel stripe — it comes from
  // the COMPOSITION of all 5 cues working together.
  // ─────────────────────────────────────────────────────────────────────
  const renderProfileCues = () => {
    if (animate) {
      return (
        <>
          {/* TOP FACE — directional key-light highlight. The light source
              is fixed top-left, so the top face catches the strongest
              warmth. Height tracks fwShared so it grows / shrinks with
              frame thickness without lag.
              BEVEL SMOOTHING: 3-stop gradient compresses the highlight
              into the top ~40% of the face and fades softly after, so
              the transition reads as physically diffuse instead of as
              a hard linear ramp. */}
          {cue.topHighlight > 0 && (
            <Animated.View
              pointerEvents="none"
              style={[
                { position: "absolute", top: 0, left: 0, right: 0 },
                topHighlightAnimStyle,
              ]}
            >
              <LinearGradient
                pointerEvents="none"
                colors={[
                  `rgba(255,255,255,${cue.topHighlight})`,
                  `rgba(255,255,255,${cue.topHighlight * 0.25})`,
                  "rgba(255,255,255,0)",
                ]}
                locations={[0, 0.4, 1]}
                start={{ x: 0.5, y: 0 }}
                end={{ x: 0.5, y: 1 }}
                style={StyleSheet.absoluteFillObject}
              />
            </Animated.View>
          )}

          {/* LEFT FACE — same key light grazes the left face, subtler.
              Restraint matters here: too much makes it feel game-engine.
              BEVEL SMOOTHING: same 3-stop softening as the top face. */}
          {cue.leftHighlight > 0 && (
            <Animated.View
              pointerEvents="none"
              style={[
                { position: "absolute", top: 0, bottom: 0, left: 0 },
                leftHighlightAnimStyle,
              ]}
            >
              <LinearGradient
                pointerEvents="none"
                colors={[
                  `rgba(255,255,255,${cue.leftHighlight})`,
                  `rgba(255,255,255,${cue.leftHighlight * 0.25})`,
                  "rgba(255,255,255,0)",
                ]}
                locations={[0, 0.4, 1]}
                start={{ x: 0, y: 0.5 }}
                end={{ x: 1, y: 0.5 }}
                style={StyleSheet.absoluteFillObject}
              />
            </Animated.View>
          )}

          {/* RIGHT SIDE-WALL — opposite the key light, the right face
              falls into shadow. This is the DEPTH cue — without it the
              moulding reads as flat. Width is proportional to frame
              thickness via sideWallFactor.
              BEVEL SMOOTHING: 3-stop gradient lets the shadow sit
              quietly in the middle, only deepening toward the outer
              edge so the falloff feels naturally lit. */}
          {cue.sideWallShadow > 0 && (
            <Animated.View
              pointerEvents="none"
              style={[
                { position: "absolute", top: 0, bottom: 0, right: 0 },
                rightShadowAnimStyle,
              ]}
            >
              <LinearGradient
                pointerEvents="none"
                colors={[
                  "rgba(0,0,0,0)",
                  `rgba(0,0,0,${cue.sideWallShadow * 0.30})`,
                  `rgba(0,0,0,${cue.sideWallShadow})`,
                ]}
                locations={[0, 0.55, 1]}
                start={{ x: 0, y: 0.5 }}
                end={{ x: 1, y: 0.5 }}
                style={StyleSheet.absoluteFillObject}
              />
            </Animated.View>
          )}

          {/* BOTTOM SIDE-WALL — light falls off as we move down the
              moulding. Same depth cue as the right wall.
              BEVEL SMOOTHING: matching 3-stop softening. */}
          {cue.sideWallShadow > 0 && (
            <Animated.View
              pointerEvents="none"
              style={[
                { position: "absolute", left: 0, right: 0, bottom: 0 },
                bottomShadowAnimStyle,
              ]}
            >
              <LinearGradient
                pointerEvents="none"
                colors={[
                  "rgba(0,0,0,0)",
                  `rgba(0,0,0,${cue.sideWallShadow * 0.30})`,
                  `rgba(0,0,0,${cue.sideWallShadow})`,
                ]}
                locations={[0, 0.55, 1]}
                start={{ x: 0.5, y: 0 }}
                end={{ x: 0.5, y: 1 }}
                style={StyleSheet.absoluteFillObject}
              />
            </Animated.View>
          )}

          {/* INNER LIP — TOP. The single most important cue. Paints a
              thin dark recess where the moulding steps down to the mat.
              Position is offset by fwShared so it sits exactly at the
              inner edge of the frame ring, overlapping the mat's top.
              This is what separates "physical profile" from "colored
              border" perception.
              BEVEL SMOOTHING: 3-stop gradient with the heaviest density
              concentrated in the first ~25% of the lip depth, then a
              gentle tail — reads as a soft recess shadow, not a hard
              line. */}
          {cue.innerLipShadow > 0 && (
            <Animated.View
              pointerEvents="none"
              style={[
                { position: "absolute" },
                innerLipTopAnimStyle,
              ]}
            >
              <LinearGradient
                pointerEvents="none"
                colors={[
                  `rgba(0,0,0,${cue.innerLipShadow})`,
                  `rgba(0,0,0,${cue.innerLipShadow * 0.35})`,
                  "rgba(0,0,0,0)",
                ]}
                locations={[0, 0.45, 1]}
                start={{ x: 0.5, y: 0 }}
                end={{ x: 0.5, y: 1 }}
                style={StyleSheet.absoluteFillObject}
              />
            </Animated.View>
          )}

          {/* INNER LIP — LEFT. Same recess on the left inner edge. The
              alpha is reduced 30% relative to the top so the lighting
              hierarchy (top is brighter / more shadowed at recess) stays
              physically believable.
              BEVEL SMOOTHING: matching 3-stop falloff. */}
          {cue.innerLipShadow > 0 && (
            <Animated.View
              pointerEvents="none"
              style={[
                { position: "absolute" },
                innerLipLeftAnimStyle,
              ]}
            >
              <LinearGradient
                pointerEvents="none"
                colors={[
                  `rgba(0,0,0,${cue.innerLipShadow * 0.7})`,
                  `rgba(0,0,0,${cue.innerLipShadow * 0.25})`,
                  "rgba(0,0,0,0)",
                ]}
                locations={[0, 0.45, 1]}
                start={{ x: 0, y: 0.5 }}
                end={{ x: 1, y: 0.5 }}
                style={StyleSheet.absoluteFillObject}
              />
            </Animated.View>
          )}

          {/* F1A — OUTER CHAMFER — thin grazing-light highlight on the
              top + left outer edges of the moulding. Communicates a
              real cut edge rather than a printed border. Width tracks
              frame thickness; alpha is tiny (≤0.12). Top stripe is
              brighter (key light direct hit); left stripe is softer
              (grazing angle). */}
          {cue.outerChamfer > 0 && fw >= 3 && (
            <>
              <View
                pointerEvents="none"
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  right: 0,
                  height: Math.max(1.2, fw * chamferFactor),
                  backgroundColor: `rgba(255,255,255,${cue.outerChamfer})`,
                }}
              />
              <View
                pointerEvents="none"
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  bottom: 0,
                  width: Math.max(1.2, fw * chamferFactor),
                  backgroundColor: `rgba(255,255,255,${cue.outerChamfer * 0.65})`,
                }}
              />
            </>
          )}

          {/* F1A — CORNER OCCLUSION — soft ambient-occlusion darkening
              at the 4 corners where two moulding sticks meet. Diagonal
              linear-gradients simulate the radial AO falloff. Suggests
              physical construction depth where the mitre joint sits.
              Stronger on collector-grade mouldings (walnut, oak). */}
          {cue.cornerOcclusion > 0 && fw >= 3 && (() => {
            const cs = Math.max(8, fw * cornerOcclusionFactor);
            const c0 = `rgba(0,0,0,${cue.cornerOcclusion})`;
            const c1 = "rgba(0,0,0,0)";
            return (
              <>
                <View pointerEvents="none" style={{ position: "absolute", top: 0, left: 0, width: cs, height: cs }}>
                  <LinearGradient colors={[c0, c1]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFillObject} />
                </View>
                <View pointerEvents="none" style={{ position: "absolute", top: 0, right: 0, width: cs, height: cs }}>
                  <LinearGradient colors={[c0, c1]} start={{ x: 1, y: 0 }} end={{ x: 0, y: 1 }} style={StyleSheet.absoluteFillObject} />
                </View>
                <View pointerEvents="none" style={{ position: "absolute", bottom: 0, left: 0, width: cs, height: cs }}>
                  <LinearGradient colors={[c0, c1]} start={{ x: 0, y: 1 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFillObject} />
                </View>
                <View pointerEvents="none" style={{ position: "absolute", bottom: 0, right: 0, width: cs, height: cs }}>
                  <LinearGradient colors={[c0, c1]} start={{ x: 1, y: 1 }} end={{ x: 0, y: 0 }} style={StyleSheet.absoluteFillObject} />
                </View>
              </>
            );
          })()}
        </>
      );
    }

    // Static path — used by archetype cards and small swatches that
    // never animate. Same cue language, no shared values.
    // Multi-stop gradients keep the bevel transitions soft (item 5
    // of the micro-lighting refinement) so depth reads as physical
    // diffusion, not as a hard linear ramp.
    if (fw < 3) return null;
    const sideWall = Math.max(4, fw * sideWallFactor);
    const lipDepth = Math.max(3, fw * innerLipFactor);
    return (
      <>
        {cue.topHighlight > 0 && (
          <LinearGradient
            pointerEvents="none"
            colors={[
              `rgba(255,255,255,${cue.topHighlight})`,
              `rgba(255,255,255,${cue.topHighlight * 0.25})`,
              "rgba(255,255,255,0)",
            ]}
            locations={[0, 0.4, 1]}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={{ position: "absolute", top: 0, left: 0, right: 0, height: fw }}
          />
        )}
        {cue.leftHighlight > 0 && (
          <LinearGradient
            pointerEvents="none"
            colors={[
              `rgba(255,255,255,${cue.leftHighlight})`,
              `rgba(255,255,255,${cue.leftHighlight * 0.25})`,
              "rgba(255,255,255,0)",
            ]}
            locations={[0, 0.4, 1]}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={{ position: "absolute", top: 0, bottom: 0, left: 0, width: fw }}
          />
        )}
        {cue.sideWallShadow > 0 && (
          <LinearGradient
            pointerEvents="none"
            colors={[
              "rgba(0,0,0,0)",
              `rgba(0,0,0,${cue.sideWallShadow * 0.30})`,
              `rgba(0,0,0,${cue.sideWallShadow})`,
            ]}
            locations={[0, 0.55, 1]}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={{ position: "absolute", top: 0, bottom: 0, right: 0, width: sideWall }}
          />
        )}
        {cue.sideWallShadow > 0 && (
          <LinearGradient
            pointerEvents="none"
            colors={[
              "rgba(0,0,0,0)",
              `rgba(0,0,0,${cue.sideWallShadow * 0.30})`,
              `rgba(0,0,0,${cue.sideWallShadow})`,
            ]}
            locations={[0, 0.55, 1]}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: sideWall }}
          />
        )}
        {cue.innerLipShadow > 0 && (
          <>
            <LinearGradient
              pointerEvents="none"
              colors={[
                `rgba(0,0,0,${cue.innerLipShadow})`,
                `rgba(0,0,0,${cue.innerLipShadow * 0.35})`,
                "rgba(0,0,0,0)",
              ]}
              locations={[0, 0.45, 1]}
              start={{ x: 0.5, y: 0 }}
              end={{ x: 0.5, y: 1 }}
              style={{ position: "absolute", top: fw, left: fw, right: fw, height: lipDepth }}
            />
            <LinearGradient
              pointerEvents="none"
              colors={[
                `rgba(0,0,0,${cue.innerLipShadow * 0.7})`,
                `rgba(0,0,0,${cue.innerLipShadow * 0.25})`,
                "rgba(0,0,0,0)",
              ]}
              locations={[0, 0.45, 1]}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={{ position: "absolute", top: fw, left: fw, bottom: fw, width: lipDepth }}
            />
          </>
        )}

        {/* F1A — OUTER CHAMFER (static path) — same as animated branch.
            Thin grazing-light highlight on the top + left outer edges. */}
        {cue.outerChamfer > 0 && (
          <>
            <View
              pointerEvents="none"
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                right: 0,
                height: Math.max(1.2, fw * chamferFactor),
                backgroundColor: `rgba(255,255,255,${cue.outerChamfer})`,
              }}
            />
            <View
              pointerEvents="none"
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                bottom: 0,
                width: Math.max(1.2, fw * chamferFactor),
                backgroundColor: `rgba(255,255,255,${cue.outerChamfer * 0.65})`,
              }}
            />
          </>
        )}

        {/* F1A — CORNER OCCLUSION (static path) — 4 diagonal AO gradients. */}
        {cue.cornerOcclusion > 0 && (() => {
          const cs = Math.max(8, fw * cornerOcclusionFactor);
          const c0 = `rgba(0,0,0,${cue.cornerOcclusion})`;
          const c1 = "rgba(0,0,0,0)";
          return (
            <>
              <View pointerEvents="none" style={{ position: "absolute", top: 0, left: 0, width: cs, height: cs }}>
                <LinearGradient colors={[c0, c1]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFillObject} />
              </View>
              <View pointerEvents="none" style={{ position: "absolute", top: 0, right: 0, width: cs, height: cs }}>
                <LinearGradient colors={[c0, c1]} start={{ x: 1, y: 0 }} end={{ x: 0, y: 1 }} style={StyleSheet.absoluteFillObject} />
              </View>
              <View pointerEvents="none" style={{ position: "absolute", bottom: 0, left: 0, width: cs, height: cs }}>
                <LinearGradient colors={[c0, c1]} start={{ x: 0, y: 1 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFillObject} />
              </View>
              <View pointerEvents="none" style={{ position: "absolute", bottom: 0, right: 0, width: cs, height: cs }}>
                <LinearGradient colors={[c0, c1]} start={{ x: 1, y: 1 }} end={{ x: 0, y: 0 }} style={StyleSheet.absoluteFillObject} />
              </View>
            </>
          );
        })()}
      </>
    );
  };

  // ─────────────────────────────────────────────────────────────────────
  // MATERIAL OVERLAY — material-specific surface character. Painted as an
  // absoluteFillObject layer INSIDE the frame view but BEFORE the mat in
  // JSX order, so the solid mat background covers the texture in the
  // central region and the material is only visible on the frame border.
  //
  // • Wood (oak / walnut / ash) — shared grain image at material-specific
  //   opacity. The frame.color dominates; the grain just modulates it.
  // • Matte aluminum — very faint vertical sheen, no texture.
  // • Antique bronze — directional brushed sheen + soft corner patina.
  // ─────────────────────────────────────────────────────────────────────
  const renderMaterialOverlay = () => {
    if (animate) {
      return (
        <>
          {/* Wood grain — opacity per material (oak 0.22 / walnut 0.30 /
              ash 0.10 / non-wood 0) animates smoothly between transitions. */}
          <Animated.View
            pointerEvents="none"
            style={[StyleSheet.absoluteFillObject, woodGrainAnimStyle]}
          >
            <Image
              source={{ uri: WOOD_GRAIN_URL }}
              style={StyleSheet.absoluteFillObject}
              contentFit="cover"
              cachePolicy="memory-disk"
              recyclingKey="mat-wood"
              pointerEvents="none"
            />
          </Animated.View>
          {/* Matte aluminum — very subtle vertical sheen suggesting
              anodised surface picking up diffuse studio light.
              MICRO-LIGHTING: dialled back from (0.05, 0, 0.04) →
              (0.03, 0, 0.025) so the metal stays matte-machined
              instead of catching a glossy specular highlight. */}
          <Animated.View
            pointerEvents="none"
            style={[StyleSheet.absoluteFillObject, aluminumSheenAnimStyle]}
          >
            <LinearGradient
              pointerEvents="none"
              colors={[
                "rgba(255,255,255,0.03)",
                "rgba(255,255,255,0)",
                "rgba(255,255,255,0.025)",
              ]}
              locations={[0, 0.5, 1]}
              start={{ x: 0, y: 0 }}
              end={{ x: 0, y: 1 }}
              style={StyleSheet.absoluteFillObject}
            />
          </Animated.View>
          {/* Antique bronze — restrained horizontal brushed sheen +
              soft corner patina. MICRO-LIGHTING: warm-cream hue shifted
              from (255,235,210) → (245,232,215) (cooler, less yellow),
              opacity 0.07 → 0.05; patina darken 0.16 → 0.12 so the
              metal feels aged and matte, not casino-gold. */}
          <Animated.View
            pointerEvents="none"
            style={[StyleSheet.absoluteFillObject, bronzeSheenAnimStyle]}
          >
            <LinearGradient
              pointerEvents="none"
              colors={[
                "rgba(245,232,215,0)",
                "rgba(245,232,215,0.05)",
                "rgba(245,232,215,0)",
              ]}
              locations={[0, 0.5, 1]}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={StyleSheet.absoluteFillObject}
            />
            <LinearGradient
              pointerEvents="none"
              colors={["rgba(25,18,5,0.12)", "rgba(0,0,0,0)"]}
              start={{ x: 0, y: 0 }}
              end={{ x: 0.55, y: 0.55 }}
              style={StyleSheet.absoluteFillObject}
            />
          </Animated.View>
        </>
      );
    }
    // Static fallback for archetype cards / small swatches.
    if (material === "natural-oak" || material === "dark-walnut" || material === "white-ash") {
      const op =
        material === "natural-oak" ? 0.22 : material === "dark-walnut" ? 0.30 : 0.10;
      return (
        <Image
          source={{ uri: WOOD_GRAIN_URL }}
          style={[StyleSheet.absoluteFillObject, { opacity: op }]}
          contentFit="cover"
          cachePolicy="memory-disk"
          recyclingKey="mat-wood"
          pointerEvents="none"
        />
      );
    }
    if (material === "matte-aluminum") {
      return (
        <LinearGradient
          pointerEvents="none"
          colors={[
            "rgba(255,255,255,0.03)",
            "rgba(255,255,255,0)",
            "rgba(255,255,255,0.025)",
          ]}
          locations={[0, 0.5, 1]}
          start={{ x: 0, y: 0 }}
          end={{ x: 0, y: 1 }}
          style={StyleSheet.absoluteFillObject}
        />
      );
    }
    if (material === "antique-bronze") {
      return (
        <>
          <LinearGradient
            pointerEvents="none"
            colors={[
              "rgba(245,232,215,0)",
              "rgba(245,232,215,0.05)",
              "rgba(245,232,215,0)",
            ]}
            locations={[0, 0.5, 1]}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={StyleSheet.absoluteFillObject}
          />
          <LinearGradient
            pointerEvents="none"
            colors={["rgba(25,18,5,0.12)", "rgba(0,0,0,0)"]}
            start={{ x: 0, y: 0 }}
            end={{ x: 0.55, y: 0.55 }}
            style={StyleSheet.absoluteFillObject}
          />
        </>
      );
    }
    return null;
  };

  const renderFrame = () => {
    if (animate) {
      return (
        <Animated.View
          style={[
            {
              position: "relative",
              alignItems: "center",
              justifyContent: "center",
              overflow: "hidden",
            },
            frameAnimStyle,
          ]}
        >
          {/* Material overlay FIRST — mat (rendered next) covers it in
              the central region, so the texture only shows on the frame
              border, not over the mat or photo. */}
          {renderMaterialOverlay()}
          {renderMat()}
          {/* Profile cues LAST — the inner-lip recess shadows need to
              overlay the mat's outer edge so the frame reads as PHYSICALLY
              stepping down into the mat (a real moulding profile), not as
              a colored band painted next to a colored band. */}
          {renderProfileCues()}
          {/* 1px inner crisp edge — colour interpolates with the frame */}
          <Animated.View
            pointerEvents="none"
            style={[styles.innerHairline, hairlineAnimStyle]}
          />
        </Animated.View>
      );
    }
    return (
      <View
        style={{
          padding: fw,
          backgroundColor: frame.color,
          position: "relative",
          overflow: "hidden",
        }}
      >
        {renderMaterialOverlay()}
        {renderMat()}
        {renderProfileCues()}
        <View
          pointerEvents="none"
          style={[styles.innerHairline, { borderColor: frame.bevelColor ?? "rgba(0,0,0,0.45)" }]}
        />
      </View>
    );
  };

  if (animate) {
    return (
      <Animated.View
        style={[
          { alignItems: "center", justifyContent: "center" },
          outerAnimStyle,
          outerShadowStyle,
        ]}
      >
        {renderFrame()}
      </Animated.View>
    );
  }
  return (
    <View
      style={[
        { width: outerW, height: outerH, alignItems: "center", justifyContent: "center" },
        outerShadowStyle,
      ]}
    >
      <View style={{ width: outerW, height: outerH }}>{renderFrame()}</View>
    </View>
  );
}

const FramedPhoto = memo(FramedPhotoImpl, (prev, next) => {
  return (
    prev.photoUri === next.photoUri &&
    prev.containerWidth === next.containerWidth &&
    prev.containerHeight === next.containerHeight &&
    prev.aspect === next.aspect &&
    prev.matWidth === next.matWidth &&
    prev.matColor === next.matColor &&
    prev.frameWidth === next.frameWidth &&
    prev.showShadow === next.showShadow &&
    prev.showGlassReflection === next.showGlassReflection &&
    prev.photoAspect === next.photoAspect &&
    prev.photoLockedLayout === next.photoLockedLayout &&
    prev.printDimensions?.width === next.printDimensions?.width &&
    prev.printDimensions?.height === next.printDimensions?.height &&
    prev.frame.id === next.frame.id &&
    prev.frame.color === next.frame.color &&
    prev.frame.matColor === next.frame.matColor &&
    sameTransform(prev.photoTransform, next.photoTransform)
  );
});

function sameTransform(a?: PhotoTransform, b?: PhotoTransform) {
  if (a === b) return true;
  if (!a || !b) return a === b;
  return (
    a.zoom === b.zoom &&
    a.panX === b.panX &&
    a.panY === b.panY &&
    a.rotate === b.rotate &&
    a.fit === b.fit
  );
}

export default FramedPhoto;

const styles = StyleSheet.create({
  innerHairline: { ...StyleSheet.absoluteFillObject, borderWidth: 1 },
  placeholder: { flex: 1, backgroundColor: "#E2D9C7" },
  photoInnerShadow: {
    ...StyleSheet.absoluteFillObject,
    borderWidth: 1,
    borderColor: "rgba(0,0,0,0.18)",
  },
});
