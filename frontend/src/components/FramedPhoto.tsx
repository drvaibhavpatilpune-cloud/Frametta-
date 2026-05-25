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
