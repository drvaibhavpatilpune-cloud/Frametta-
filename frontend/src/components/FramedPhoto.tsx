import React, { memo, useMemo } from "react";
import { View, StyleSheet } from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { Shadows } from "@/src/lib/theme";
import type { FrameOption } from "@/src/lib/api";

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
 * Convert a print's longest dimension (inches) into perceptual visual
 * multipliers. Tuned for a clearly perceptible spread on a phone preview
 * — the linear footprint of 24×36 vs 4×6 is ~2.3× on screen, the most
 * physical scale ratio you can fit without making the small prints
 * invisible. Frame & mat multipliers track the same curve so larger
 * prints get visibly substantial mouldings (real framing-studio practice).
 */
function computeSizeMultipliers(longestInches: number) {
  const photoFill = Math.max(0.40, Math.min(0.94, 0.297 + 0.0173 * longestInches));
  const frameMult = Math.max(0.72, Math.min(1.45, 0.68 + 0.020 * longestInches));
  const matMult = Math.max(0.75, Math.min(1.35, 0.72 + 0.016 * longestInches));
  return { photoFill, frameMult, matMult };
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

    if (photoLockedLayout) {
      // Apply size-driven visual multipliers — small prints shrink the
      // whole composition, large prints fill more of the canvas, frame &
      // mat scale modestly with print size (real framing-studio
      // proportions: 24×36 mouldings are visibly thicker than 8×10).
      const sizeMul = printDimensions
        ? computeSizeMultipliers(Math.max(printDimensions.width, printDimensions.height))
        : { photoFill: 1, frameMult: 1, matMult: 1 };
      const renderAspect = photoAspect && photoAspect > 0 ? photoAspect : aspect;
      const photoBaseW = containerWidth * sizeMul.photoFill;
      const photoBaseH = photoBaseW / renderAspect;
      const baseScale = photoBaseW / BASE_REF;
      const rawFw = (frameWidth ?? frame.defaultWidth) * baseScale * sizeMul.frameMult;
      const baseMat = (resolvedMatWidthUnits || 0) * baseScale * sizeMul.matMult;
      const mw = computeEffectiveMat(baseMat, photoBaseW, rawFw, photoAspect);

      // SYMMETRIC mat — same thickness on every side. No asymmetric
      // letterboxing under any circumstance.
      const outerWNatural = photoBaseW + 2 * (rawFw + mw);
      const outerHNatural = photoBaseH + 2 * (rawFw + mw);
      const heightBudget = containerHeight ?? outerHNatural;
      const scale = Math.min(
        containerWidth / outerWNatural,
        heightBudget / outerHNatural,
        1,
      );
      const photoW = photoBaseW * scale;
      const photoH = photoBaseH * scale;
      const fw = rawFw * scale;
      const mwScaled = mw * scale;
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
  ]);

  const { outerW, outerH, photoW, photoH, fw, mwH, mwV, resolvedMatColor } = layout;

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
  // RENDERERS
  // ─────────────────────────────────────────────────────────────────────
  const renderPhoto = () => {
    if (!photoUri) {
      return <View style={styles.placeholder} />;
    }
    // CRITICAL: always contentFit="cover" so the photo fills its window
    // edge-to-edge. The photo window is sized to the photo's TRUE aspect
    // (computed in `layout`), so cover is identity — no cropping happens,
    // no letterbox bands appear. The mat (if any) handles ALL borders.
    return (
      <View
        style={{
          width: photoW,
          height: photoH,
          overflow: "hidden",
          backgroundColor: "transparent",
        }}
      >
        <Image
          source={{ uri: photoUri }}
          style={[{ width: "100%", height: "100%" }, photoTransformStyle]}
          contentFit="cover"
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
        {(mwH > 0 || mwV > 0) && (
          <View pointerEvents="none" style={styles.photoInnerShadow} />
        )}
      </View>
    );
  };

  const renderMat = () => {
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
        }}
      >
        {renderPhoto()}
        {/* Very soft top mat shadow — gives the mat physical depth */}
        <LinearGradient
          pointerEvents="none"
          colors={["rgba(0,0,0,0.08)", "rgba(0,0,0,0)"]}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={{
            position: "absolute",
            left: mwH,
            right: mwH,
            top: mwV,
            height: Math.min(8, Math.max(mwH, mwV) * 0.4),
          }}
        />
      </View>
    );
  };

  const renderBevel = () => {
    if (fw < 3) return null;
    const highlight = "rgba(255,255,255,0.16)";
    const shadow = "rgba(0,0,0,0.30)";
    const stripe = Math.max(1.5, fw * 0.22);
    return (
      <>
        <LinearGradient
          pointerEvents="none"
          colors={[highlight, "rgba(255,255,255,0)"]}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={{ position: "absolute", left: 0, right: 0, top: 0, height: stripe }}
        />
        <LinearGradient
          pointerEvents="none"
          colors={["rgba(0,0,0,0)", shadow]}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: stripe }}
        />
      </>
    );
  };

  const renderMaterialOverlay = () => {
    const overlay = (frame as any).materialOverlay as "wood" | null | undefined;
    if (overlay !== "wood") return null;
    return (
      <Image
        source={{ uri: WOOD_GRAIN_URL }}
        style={[StyleSheet.absoluteFillObject, { opacity: 0.22 }]}
        contentFit="cover"
        cachePolicy="memory-disk"
        recyclingKey="mat-wood"
        pointerEvents="none"
      />
    );
  };

  const renderFrame = () => {
    return (
      <View style={{ padding: fw, backgroundColor: frame.color, position: "relative" }}>
        {renderMat()}
        {renderMaterialOverlay()}
        {renderBevel()}
        {/* 1px inner crisp edge — makes the frame meet the mat with intention */}
        <View
          pointerEvents="none"
          style={[styles.innerHairline, { borderColor: frame.bevelColor ?? "rgba(0,0,0,0.45)" }]}
        />
      </View>
    );
  };

  return (
    <View style={[{ width: outerW, height: outerH, alignItems: "center", justifyContent: "center" }, outerShadowStyle]}>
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
