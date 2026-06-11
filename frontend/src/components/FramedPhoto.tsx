import React, { memo, useMemo } from "react";
import { View, StyleSheet } from "react-native";
import Animated from "react-native-reanimated";
import { Shadows } from "@/src/lib/theme";
import type { FrameOption } from "@/src/lib/api";
import {
  getProfileCue,
  getSideWallDepthFactor,
  getInnerLipDepthFactor,
  getOuterChamferFactor,
  getCornerOcclusionFactor,
} from "@/src/lib/frameProfile";
import type { FrameMaterial } from "@/src/lib/frameProfile";
import {
  computeFramedLayout,
  type FramedLayoutInput,
} from "@/src/lib/framedPhotoLayout";
import {
  woodGrainTarget as woodGrainTargetFn,
  aluminumSheenTarget as aluminumSheenTargetFn,
  bronzeSheenTarget as bronzeSheenTargetFn,
  depthShadowTarget as depthShadowTargetFn,
} from "@/src/lib/framedPhotoMaterialTargets";
import { useFramedPhotoAnimation } from "@/src/components/framed/useFramedPhotoAnimation";
import ArtworkRenderer from "@/src/components/framed/ArtworkRenderer";
import MaterialOverlay from "@/src/components/framed/MaterialOverlay";
import FrameFinishLayer from "@/src/components/framed/FrameFinishLayer";
import MatInnerDepthShadow from "@/src/components/framed/MatInnerDepthShadow";
import ProfileCues from "@/src/components/framed/ProfileCues";
import FramedPhotoNinePatch from "@/src/components/framed/FramedPhotoNinePatch";
// ── Pass 1–3 realism leaves (June 2026) ─────────────────────────────
// All three are gated by `useRendererMode() === "enhanced"` so the
// legacy renderer remains byte-identical to its pre-pass state. The
// settings developer toggle flips between them at runtime.
import RebateInnerWalls from "@/src/components/framed/RebateInnerWalls";
import MatBevelHighlight from "@/src/components/framed/MatBevelHighlight";
import Fillet from "@/src/components/framed/Fillet";
import { useRendererMode } from "@/src/lib/rendererMode";

/**
 * FramedPhoto — the rendering engine for the framed-presentation core.
 *
 * Post-modular-cleanup structure:
 *
 *   • Layout math       → /app/frontend/src/lib/framedPhotoLayout.ts
 *     (computeSizeScale, computeEffectiveMat, computeFramedLayout —
 *     dispatches between the 3 modes: exportFill / photoLocked /
 *     outerLocked)
 *
 *   • Material targets  → /app/frontend/src/lib/framedPhotoMaterialTargets.ts
 *     (woodGrainTarget, aluminumSheenTarget, bronzeSheenTarget,
 *     depthShadowTarget)
 *
 *   • Animation system  → /app/frontend/src/components/framed/useFramedPhotoAnimation.ts
 *     (owns ~20 useSharedValue declarations, 5 useEffect cross-fade
 *     state-machines, and 19 useAnimatedStyle declarations — same
 *     320 ms ease-out timing as before, byte-identical interpolation)
 *
 *   • Leaf renderers    → /app/frontend/src/components/framed/*.tsx
 *     - ArtworkRenderer.tsx    — the photo + glass sheen + inner shadow
 *     - MaterialOverlay.tsx    — wood grain / metal sheen / patina
 *     - MatInnerDepthShadow.tsx — depth shadow from frame inner edge
 *     - ProfileCues.tsx         — 5 directional lighting cues
 *
 * This file now owns ONLY:
 *   1. Type contract (Props, PhotoTransform).
 *   2. Memo-comparator + sameTransform.
 *   3. Calling computeFramedLayout, getProfileCue, useFramedPhotoAnimation.
 *   4. JSX composition of the leaf renderers around the animated layers.
 *
 * REFACTOR INVARIANT — visual output is byte-identical to the
 * pre-cleanup ~1140-LOC version. The user should perceive no change.
 */

/**
 * PhotoTransform — kept as a typed surface for future fine-tuning. In
 * Phase 1 Foundation the editor surfaces NO sliders for these values;
 * they remain at DEFAULT_PHOTO_TRANSFORM. The crop tool bakes the
 * user's composition into the photo URI itself so this struct stays at
 * its identity.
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
   * Photo-Locked Additive Layout — when true, the photo window is sized
   * first from (containerWidth, aspect), then the frame + mat are added
   * OUTSIDE. The total composition is uniformly scaled down to fit
   * (containerWidth, containerHeight). Switching frame style / mat
   * width therefore CANNOT change what's visible inside the photo.
   *
   * Default false → legacy outer-locked layout used by tiny swatches.
   */
  photoLockedLayout?: boolean;
  /**
   * EXPORT FILL MODE — when true, the framed artwork's OUTER bounds
   * exactly equal (containerWidth, containerHeight). The frame + mat
   * thicknesses are computed inward from there. This is the layout
   * used by the export pipeline so the framed art completely fills
   * the artwork box inside the social-grade ExportCanvas.
   *
   * Default false → preview / catalogue / archetype-card layouts keep
   * their existing size-driven internal whitespace behaviour.
   */
  exportFillMode?: boolean;
  /**
   * Physical print dimensions in inches. When provided, the renderer
   * maps the LONGEST dimension to a perceptual visual scale so larger
   * prints visibly read as bigger / more substantial on screen, and
   * small prints feel more intimate. The composition INSIDE the photo
   * is unchanged — only the relative size of (photo + frame + mat)
   * scales together. No fake zoom or stretch.
   */
  printDimensions?: { width: number; height: number };
  /**
   * Override the global developer renderer-mode toggle. Used ONLY by
   * the temporary side-by-side comparison route at /dev/realism-compare
   * so reviewers can see both renderers on the same screen without
   * flipping the persisted setting. Removable along with the route
   * after the Pass 1–3 review is approved.
   */
  forceRendererMode?: "legacy" | "enhanced";
};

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
  forceRendererMode,
}: Props) {
  const t = photoTransform ?? DEFAULT_PHOTO_TRANSFORM;

  // ─── RENDERER MODE (Pass 1–3 toggle) ─────────────────────────────────
  // "enhanced" enables the June 2026 realism pass (rebate side-walls,
  // directional + contact shadow pair, mat bevel highlight, fillet
  // support). "legacy" reproduces the pre-pass output byte-identically.
  // The optional `forceRendererMode` prop overrides the global setting
  // and exists ONLY for the side-by-side comparison route.
  const liveMode = useRendererMode();
  const rendererMode = forceRendererMode ?? liveMode;
  const enhanced = rendererMode === "enhanced";

  // ─── LAYOUT ──────────────────────────────────────────────────────────
  // Pure math — dispatches between the 3 modes (exportFill / photoLocked
  // / outerLocked) based on the flags in the input. See
  // /src/lib/framedPhotoLayout.ts for the full annotated implementation.
  const layout = useMemo(() => {
    const input: FramedLayoutInput = {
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
    };
    return computeFramedLayout(input);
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

  // Animations only in the interactive editor preview. Both the small
  // catalogue swatches AND the off-screen export renderer use the
  // static path — captureRef needs a settled tree, not in-flight
  // Reanimated values.
  const animate = photoLockedLayout && !exportFillMode;
  const hasMat = mwH > 0 || mwV > 0;

  // ─── MATERIAL IDENTITY ───────────────────────────────────────────────
  // Resolved at render time from the frame data — each material drives
  // a specific overlay (wood grain, brushed sheen, patina) and a
  // specific depth-shadow intensity inside the mat.
  const material = (frame as any).material as FrameMaterial;
  const profileDepth = ((frame as any).profileDepth as
    | "slim"
    | "medium"
    | "gallery"
    | undefined) ?? "medium";

  // ─── PHYSICAL PROFILE CUE CALIBRATION ────────────────────────────────
  // Single source of truth in /src/lib/frameProfile.ts. The same cue
  // calibration is used by the catalogue thumbnails, this editor
  // preview, AND the export pipeline — so a frame's identity is
  // identical across every surface of the app.
  const cue = useMemo(() => getProfileCue(material), [material]);
  const sideWallFactor = getSideWallDepthFactor(profileDepth);
  const innerLipFactor = getInnerLipDepthFactor(profileDepth);
  const chamferFactor = getOuterChamferFactor(profileDepth);
  const cornerOcclusionFactor = getCornerOcclusionFactor(profileDepth);

  // ─── SILHOUETTE GEOMETRY (Phase 2 refinement) ────────────────────────
  // outerRadius — softens the frame's outer corners.
  // linerWidth / linerColor — a thin coloured ring between the frame
  //   and the mat. Used by Museum Heritage bronze for the collector-
  //   style stepped bevel inner shadow line.
  // floatGap — a thin "air" ring between the frame interior and the
  //   mat/liner. Used by Scandinavian Ash to read as an architectural
  //   floater frame.
  const rawOuterRadius = ((frame as any).outerRadius as number | undefined) ?? 0;
  const rawLinerWidth = ((frame as any).linerWidth as number | undefined) ?? 0;
  const rawLinerColor =
    ((frame as any).linerColor as string | undefined) ?? "transparent";
  const rawFloatGap = ((frame as any).floatGap as number | undefined) ?? 0;

  // ─── MATERIAL OVERLAY TARGETS ────────────────────────────────────────
  const woodGrainTargetVal = woodGrainTargetFn(material);
  const aluminumSheenTargetVal = aluminumSheenTargetFn(material);
  const bronzeSheenTargetVal = bronzeSheenTargetFn(material);
  const depthShadowTargetVal = depthShadowTargetFn(profileDepth, hasMat);

  // ─── ANIMATION SYSTEM ────────────────────────────────────────────────
  // All Reanimated shared values, effects, and animated styles live in
  // the dedicated hook. Returns the styles object that the JSX below
  // consumes. See useFramedPhotoAnimation.ts for the full implementation.
  const anim = useFramedPhotoAnimation({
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
    frameColor: frame.color,
    resolvedMatColor,
    bevelColor: frame.bevelColor ?? "rgba(0,0,0,0.45)",
    woodGrainTarget: woodGrainTargetVal,
    aluminumSheenTarget: aluminumSheenTargetVal,
    bronzeSheenTarget: bronzeSheenTargetVal,
    depthShadowTarget: depthShadowTargetVal,
    sideWallFactor,
    innerLipFactor,
  });

  // ─── PHOTO TRANSFORM ─────────────────────────────────────────────────
  // Currently a no-op at defaults — kept for crop tool feed.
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

  const outerShadowStyle =
    showShadow && !enhanced ? Shadows.artwork : undefined;
  // Resolved fillet config (Pass 3b). None of the 43 published frames
  // currently set these — the wiring is here so a future per-frame
  // update can opt-in by setting `filletWidth` / `filletColor` on the
  // FrameOption without touching the renderer again.
  const filletWidth = ((frame as any).filletWidth as number | undefined) ?? 0;
  const filletColor =
    ((frame as any).filletColor as string | undefined) ?? "transparent";
  const showFillet = enhanced && filletWidth > 0 && filletColor !== "transparent";
  const resolvedMatColorForArtwork = matColor ?? frame.matColor ?? "#F4EFE6";

  // ─── RENDERERS ───────────────────────────────────────────────────────
  // The four leaf renderers (Artwork, MatInnerDepthShadow, ProfileCues,
  // MaterialOverlay) live in /src/components/framed/. Each is memo'd
  // so a frame switch only re-renders the leaves whose props actually
  // changed. The mat / frame wrappers are composed inline here because
  // they nest the leaves with specific layout constraints.

  const renderPhoto = () => (
    <ArtworkRenderer
      animate={animate}
      photoUri={photoUri}
      photoW={photoW}
      photoH={photoH}
      photoBoxAnimStyle={anim.photoBoxAnimStyle}
      exportFillMode={exportFillMode}
      resolvedMatColor={resolvedMatColorForArtwork}
      photoTransformStyle={photoTransformStyle}
      showGlassReflection={showGlassReflection}
      hasMat={hasMat}
      matInnerShadowAnimStyle={anim.matInnerShadowAnimStyle}
    />
  );

  const renderInnerDepthShadow = () => (
    <MatInnerDepthShadow
      animate={animate}
      hasMat={hasMat}
      depthShadowTarget={depthShadowTargetVal}
      depthShadowAnimStyle={anim.depthShadowAnimStyle}
    />
  );

  // Mat layer hierarchy (animated path; all layers always mounted; they
  // collapse to padding-zero when inactive):
  //   Liner (bronze stepped accent)  →
  //     FloatGap (ash architectural gap, wall colour) →
  //       Mat (mat colour) → photo
  //
  // Photo position stays locked at the centre regardless of which
  // intermediate layers are active — pure geometry-driven identity.
  const renderMat = () => {
    if (animate) {
      return (
        <Animated.View style={[matWrapperStyle, anim.linerAnimStyle]}>
          <Animated.View style={[matWrapperStyle, anim.floatGapAnimStyle]}>
            <Animated.View style={[matWrapperStyle, anim.matAnimStyle]}>
              {renderInnerDepthShadow()}
              {/* Pass 3a — mat bevel catch-light. Sits just outside the
                  photo so the inner edge of the mat reads as 45°-cut. */}
              {enhanced && hasMat ? (
                <MatBevelHighlight matColor={resolvedMatColorForArtwork} />
              ) : null}
              {/* Pass 3b — fillet ring. Renders only when the frame
                  has filletWidth + filletColor set (none today). */}
              {showFillet ? (
                <Fillet width={filletWidth} color={filletColor} />
              ) : null}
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
        {enhanced && hasMat ? (
          <MatBevelHighlight matColor={resolvedMatColorForArtwork} />
        ) : null}
        {showFillet ? (
          <Fillet width={filletWidth} color={filletColor} />
        ) : null}
        {renderPhoto()}
      </View>
    );
  };

  // PHYSICAL PROFILE CUES — Phase 2 realism.
  //
  // The moulding renders as a dimensional 3D object using 5 restrained
  // directional gradients (calibrated per material in frameProfile.ts).
  // Lighting direction is FIXED (key light from top-left) for every
  // frame on every surface — catalogue, editor, and export share the
  // exact same physical profile language. Depth doesn't come from a
  // single bevel stripe — it comes from the COMPOSITION of all 5 cues
  // working together.
  const renderProfileCues = () => (
    <ProfileCues
      animate={animate}
      cue={cue}
      fw={fw}
      sideWallFactor={sideWallFactor}
      innerLipFactor={innerLipFactor}
      chamferFactor={chamferFactor}
      cornerOcclusionFactor={cornerOcclusionFactor}
      topHighlightAnimStyle={anim.topHighlightAnimStyle}
      leftHighlightAnimStyle={anim.leftHighlightAnimStyle}
      rightShadowAnimStyle={anim.rightShadowAnimStyle}
      bottomShadowAnimStyle={anim.bottomShadowAnimStyle}
      innerLipTopAnimStyle={anim.innerLipTopAnimStyle}
      innerLipLeftAnimStyle={anim.innerLipLeftAnimStyle}
    />
  );

  const renderMaterialOverlay = () => (
    <MaterialOverlay
      animate={animate}
      material={material}
      woodGrainAnimStyle={anim.woodGrainAnimStyle}
      aluminumSheenAnimStyle={anim.aluminumSheenAnimStyle}
      bronzeSheenAnimStyle={anim.bronzeSheenAnimStyle}
    />
  );

  // ─── FINISH LAYER ───────────────────────────────────────────────
  // Reads `finish` from the frame option and paints a visible micro-
  // treatment (brushed streaks, satin highlight, matte shading) on
  // top of the moulding. Pure additive — no-op if `finish` is unset
  // or unrecognised. See FrameFinishLayer.tsx for the recipes.
  const renderFinishLayer = () => (
    <FrameFinishLayer
      finish={(frame as any).finish}
      frameColor={frame.color}
    />
  );

  const renderFrame = () => {
    if (animate) {
      return (
        <Animated.View style={[matWrapperStyle, anim.frameAnimStyle]}>
          {/* Material overlay FIRST — mat (rendered next) covers it in
              the central region, so the texture only shows on the
              frame border, not over the mat or photo. */}
          {renderMaterialOverlay()}
          {renderFinishLayer()}
          {renderMat()}
          {/* Profile cues LAST — the inner-lip recess shadows need to
              overlay the mat's outer edge so the frame reads as
              PHYSICALLY stepping down into the mat (a real moulding
              profile), not as a colored band painted next to a
              colored band. */}
          {renderProfileCues()}
          {/* Pass 1 — REBATE INNER WALLS. Painted OVER the inner edge
              of the frame face so they sit between the outer face and
              the mat. They take ownership of the last ~22% of the
              frame thickness visually, but do NOT change the layout. */}
          {enhanced ? (
            <RebateInnerWalls frameColor={frame.color} fw={fw} />
          ) : null}
          {/* 1px inner crisp edge — colour interpolates with the frame */}
          <Animated.View
            pointerEvents="none"
            style={[styles.innerHairline, anim.hairlineAnimStyle]}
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
        {enhanced ? (
          <RebateInnerWalls frameColor={frame.color} fw={fw} />
        ) : null}
        <View
          pointerEvents="none"
          style={[
            styles.innerHairline,
            { borderColor: frame.bevelColor ?? "rgba(0,0,0,0.45)" },
          ]}
        />
      </View>
    );
  };

  // Pass 2 — DIRECTIONAL + CONTACT SHADOW WRAPPERS.
  // The outer FramedPhoto returns are wrapped in a CAST wrapper (wide
  // soft directional shadow) which itself wraps a CONTACT wrapper
  // (tight dark shadow anchoring the frame to the wall). The legacy
  // path uses the symmetric Shadows.artwork single shadow instead.
  const enhancedCastShadow = enhanced && showShadow ? Shadows.artworkCast : undefined;
  const enhancedContactShadow = enhanced && showShadow ? Shadows.artworkContact : undefined;

  if (animate) {
    if (enhanced && showShadow) {
      // Two nested wrappers — cast outside, contact inside, frame in.
      // Width / height come from the animated outer style so each
      // shadow renders against the same geometric box.
      return (
        <Animated.View style={[{ alignItems: "center", justifyContent: "center" }, anim.outerAnimStyle, enhancedCastShadow]}>
          <Animated.View style={[{ position: "absolute", inset: 0, alignItems: "center", justifyContent: "center" } as any, enhancedContactShadow]}>
            {renderFrame()}
          </Animated.View>
        </Animated.View>
      );
    }
    return (
      <Animated.View
        style={[
          { alignItems: "center", justifyContent: "center" },
          anim.outerAnimStyle,
          outerShadowStyle,
        ]}
      >
        {renderFrame()}
      </Animated.View>
    );
  }
  if (enhanced && showShadow) {
    return (
      <View
        style={[
          { width: outerW, height: outerH, alignItems: "center", justifyContent: "center" },
          enhancedCastShadow,
        ]}
      >
        <View
          style={[
            { width: outerW, height: outerH, alignItems: "center", justifyContent: "center" },
            enhancedContactShadow,
          ]}
        >
          <View style={{ width: outerW, height: outerH }}>{renderFrame()}</View>
        </View>
      </View>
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

const FramedPhotoDispatch = (props: Props) => {
  // ─── RENDER ENGINE DISPATCH ────────────────────────────────────────
  // The scalable v2 catalogue supports multiple render engines per
  // frame. "procedural" remains the engine for the existing 8 frames
  // and is the implicit default. "ninePatch" is the asset-based path
  // for the 100+ frames in the curation pipeline — when a manifest
  // entry sets `renderEngine: "ninePatch"` AND provides assetWidth /
  // assetHeight / borderInset in renderConfig, the asset path
  // activates here with zero edits to the procedural pipeline below.
  const engine = (props.frame as any).renderEngine;
  if (engine === "ninePatch") {
    return <FramedPhotoNinePatch {...props} />;
  }
  return <FramedPhotoImpl {...props} />;
};
FramedPhotoDispatch.displayName = "FramedPhoto";

const framedPhotoPropsEqual = (prev: Props, next: Props) => {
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
    (prev.frame as any).renderEngine === (next.frame as any).renderEngine &&
    sameTransform(prev.photoTransform, next.photoTransform)
  );
};

const FramedPhoto = memo(FramedPhotoDispatch, framedPhotoPropsEqual);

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

// Shared wrapper style for the nested mat / frame / liner layers —
// every wrapper relies on the same flexbox primitives.
const matWrapperStyle = {
  position: "relative" as const,
  alignItems: "center" as const,
  justifyContent: "center" as const,
  overflow: "hidden" as const,
};

const styles = StyleSheet.create({
  innerHairline: { ...StyleSheet.absoluteFillObject, borderWidth: 1 },
});
