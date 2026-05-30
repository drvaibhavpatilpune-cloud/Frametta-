import React, { memo, useMemo } from "react";
import { View, StyleSheet, Platform } from "react-native";
import { Image } from "expo-image";

import FramedPhoto from "@/src/components/FramedPhoto";
import type { FrameOption, SizePreset } from "@/src/lib/api";
import type { InteriorEnvironment } from "@/src/lib/interiorEnvironments";

/**
 * INTERIOR PREVIEW — Phase 1 composite renderer.
 *
 * Renders the user's framed artwork onto a curated photographic
 * backplate (one of the four Phase-1 environments). Composition is:
 *
 *   [backplate Image fills container]
 *   [drop-shadow View positioned where the frame will sit, offset
 *    opposite the room's light direction]
 *   [FramedPhoto rendered in exportFillMode at the placement-zone
 *    pixel dimensions, positioned over the shadow]
 *
 * No perspective warping in Phase 1 — backplates are chosen to be as
 * head-on as possible and the affine scale-and-translate keeps the
 * frame believable for moderate frame sizes. The Phase-1 placement
 * zones are intentionally modest (≤40% of backplate width) so any
 * residual perspective in the backplate is masked by the room
 * context surrounding the frame.
 *
 * ARTWORK-FIRST RULE — The frame is the visual hero; the room is
 * supporting context. Shadow is subtle (default intensity 0.16–0.32
 * depending on wall), no edge-glow, no synthetic vignettes, no
 * decorative captioning. The room is left alone.
 */

type InteriorPreviewProps = {
  environment: InteriorEnvironment;
  photoUri: string;
  photoAspect: number; // print aspect — width / height
  frame: FrameOption;
  /** PHASE I2-A — the user's chosen print size. Drives realistic
   *  scale: an 8×10 hangs noticeably smaller than a 24×36 on the
   *  same wall. Previously, every print rendered at the same size
   *  regardless of inches — which was the proven scale-realism gap. */
  size: SizePreset;
  matColor: string;
  matWidth: number;
  frameWidth: number;
  /** Width to render the preview at. Height is derived from
   *  environment.imageAspect so the backplate is never letterboxed. */
  containerWidth: number;
};

/**
 * PHASE I2-A — Print-size-aware scale reference.
 *
 * The placement zone in each env is calibrated for the catalogue
 * median print width (≈22 inches — between 18×24 and 24×30). A
 * print of that width fills the zone at 100%. Smaller prints scale
 * down proportionally; larger prints scale up slightly. Floor of
 * 0.40 prevents tiny prints (4×6) from disappearing into the wall;
 * ceiling of 1.10 lets oversized prints (30×40) extend slightly past
 * the calibrated zone without overflowing the wall section.
 */
const PRINT_FILL_REF_INCHES = 22;
const PRINT_SCALE_FLOOR = 0.40;
const PRINT_SCALE_CEIL = 1.10;

function InteriorPreviewImpl({
  environment,
  photoUri,
  photoAspect,
  frame,
  size,
  matColor,
  matWidth,
  frameWidth,
  containerWidth,
}: InteriorPreviewProps) {
  const containerHeight = containerWidth / environment.imageAspect;

  // ─── Frame placement geometry ────────────────────────────────────
  //
  // PHASE I2-A — print-size-aware scaling. The placement zone is the
  // MAX area (calibrated for a ~22" print). The user's chosen print
  // size scales the effective zone proportionally so smaller prints
  // hang noticeably smaller than larger prints — fixes the proven
  // scale-realism gap where 5×7 and 30×40 previously rendered at
  // identical on-wall sizes. Clamped [0.40, 1.10] so tiny prints
  // remain visible and oversized prints don't overflow the wall.
  const geometry = useMemo(() => {
    const fp = environment.framePlacement;
    const sizeScale = Math.min(
      PRINT_SCALE_CEIL,
      Math.max(PRINT_SCALE_FLOOR, size.widthInches / PRINT_FILL_REF_INCHES),
    );
    const zoneW = containerWidth * fp.maxFractionWidth * sizeScale;
    const zoneH = containerHeight * fp.maxFractionHeight * sizeScale;
    // Frame outer aspect matches the user's print aspect (the
    // exportFillMode below sizes its outer bounds to exactly
    // [frameOuterW, frameOuterH]).
    const frameAspect = photoAspect;
    // Fit-within: scale by the more restrictive dimension.
    let frameOuterW: number;
    let frameOuterH: number;
    if (zoneW / zoneH > frameAspect) {
      // zone is wider relative to its height than the frame —
      // frame is height-limited.
      frameOuterH = zoneH;
      frameOuterW = frameOuterH * frameAspect;
    } else {
      frameOuterW = zoneW;
      frameOuterH = frameOuterW / frameAspect;
    }
    const cx = fp.centerX * containerWidth;
    const cy = fp.centerY * containerHeight;
    return {
      frameOuterW,
      frameOuterH,
      left: cx - frameOuterW / 2,
      top: cy - frameOuterH / 2,
    };
  }, [
    containerWidth,
    containerHeight,
    environment.framePlacement,
    photoAspect,
    size.widthInches,
  ]);

  // ─── Cast shadow geometry ────────────────────────────────────────
  //
  // The shadow projects OPPOSITE to the light direction. We render it
  // as a soft dark layer offset by ~3% of the frame's longest edge.
  // No render-time blur (cross-platform expensive) — we instead use a
  // subtle inset border-radius + low opacity to read as soft cast.
  const shadow = useMemo(() => {
    const lightRad = (environment.lightAngleDeg * Math.PI) / 180;
    // Shadow direction = light direction + 180°.
    // In screen coordinates, +x is right, +y is DOWN. Light angle is
    // measured clockwise from top:
    //   angle 0   → light from top  → shadow goes DOWN  (dx=0,  dy=+1)
    //   angle 90  → light from right→ shadow goes LEFT  (dx=-1, dy=0)
    //   angle 180 → light from below→ shadow goes UP    (dx=0,  dy=-1)
    //   angle 270 → light from left → shadow goes RIGHT (dx=+1, dy=0)
    const dirX = -Math.sin(lightRad);
    const dirY = Math.cos(lightRad);
    const longest = Math.max(geometry.frameOuterW, geometry.frameOuterH);
    const offset = longest * 0.035; // 3.5% of longest edge
    return {
      dx: dirX * offset,
      dy: dirY * offset,
      opacity: environment.shadowIntensity,
    };
  }, [environment, geometry]);

  return (
    <View
      style={[
        styles.container,
        { width: containerWidth, height: containerHeight },
      ]}
    >
      {/* Backplate — fills the container. expo-image's HTTP cache makes
          subsequent picks of the same environment instant. */}
      <Image
        source={{ uri: environment.imageUri }}
        style={styles.backplate}
        contentFit="cover"
        cachePolicy="memory-disk"
        transition={120}
      />

      {/* Cast shadow plate — a subtle dark rectangle offset toward the
          shadow direction. Renders BENEATH the frame so the frame's
          own outer edge crisply overlaps it. */}
      <View
        style={[
          styles.shadowPlate,
          {
            left: geometry.left + shadow.dx,
            top: geometry.top + shadow.dy,
            width: geometry.frameOuterW,
            height: geometry.frameOuterH,
            opacity: shadow.opacity,
          },
        ]}
      />

      {/* User's framed artwork — composited at the placement zone with
          exportFillMode so its OUTER bounds exactly equal
          (frameOuterW, frameOuterH). */}
      <View
        style={[
          styles.framedSlot,
          {
            left: geometry.left,
            top: geometry.top,
            width: geometry.frameOuterW,
            height: geometry.frameOuterH,
          },
        ]}
        pointerEvents="none"
      >
        <FramedPhoto
          photoUri={photoUri}
          frame={frame}
          containerWidth={geometry.frameOuterW}
          containerHeight={geometry.frameOuterH}
          aspect={photoAspect}
          matWidth={matWidth}
          matColor={matColor}
          frameWidth={frameWidth}
          photoAspect={photoAspect}
          exportFillMode
          showShadow={false /* shadow is rendered by us via shadowPlate */}
          showGlassReflection
        />
      </View>

      {/* PHASE I1 — SUBTLE ENVIRONMENTAL COLOR SPILL.
          A frame-area-only tint plate sitting directly over the frame
          composite, simulating ambient room light reaching the
          surface of the hung frame. Calibrated CONSERVATIVE per env
          (0.0–0.06 opacity) so:
            • the artwork's color shift stays imperceptible (≤ ΔE 1.5)
            • the frame material identity (walnut / oak / aluminum) is
              preserved by the underlying FramedPhoto render
            • White Gallery's spill opacity is 0 → no grading at all
              for the most color-correct environment
          Mounted as the topmost layer ABOVE the frame so the spill
          reads as ambient light landing on top of the piece — the
          physically correct reading. pointerEvents:none so the plate
          never blocks any (currently absent) tap handlers above. */}
      {environment.colorGrading.spillOpacity > 0 ? (
        <View
          pointerEvents="none"
          style={[
            styles.spillPlate,
            {
              left: geometry.left,
              top: geometry.top,
              width: geometry.frameOuterW,
              height: geometry.frameOuterH,
              backgroundColor: environment.colorGrading.spillColor,
              opacity: environment.colorGrading.spillOpacity,
            },
          ]}
          testID={`interior-spill-${environment.id}`}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: "relative",
    overflow: "hidden",
    backgroundColor: "#000", // letterbox color if image is loading
  },
  backplate: {
    position: "absolute",
    top: 0,
    left: 0,
    width: "100%",
    height: "100%",
  },
  shadowPlate: {
    position: "absolute",
    backgroundColor: "#000",
    // No border-radius — the shadow is a true rectangular cast. RN's
    // platform shadow APIs vary; this manual approach reads consistent
    // across iOS / Android / web. Slight blur perception comes from the
    // offset combined with the muted opacity (0.14–0.32).
    ...Platform.select({
      ios: {
        shadowColor: "#000",
        shadowOpacity: 0.5,
        shadowRadius: 4,
        shadowOffset: { width: 0, height: 2 },
      },
      android: { elevation: 2 },
      default: {},
    }),
  },
  framedSlot: {
    position: "absolute",
  },
  // PHASE I1 — Subtle environmental color spill plate. Mounted at the
  // exact same coords/size as the framedSlot so the ambient tint
  // covers the entire framed composite. Opacity is controlled per
  // env (0.0–0.06) from interiorEnvironments.colorGrading.
  spillPlate: {
    position: "absolute",
  },
});

export default memo(InteriorPreviewImpl);
