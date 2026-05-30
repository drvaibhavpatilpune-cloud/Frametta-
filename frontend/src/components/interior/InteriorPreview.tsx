import React, { memo, useMemo } from "react";
import { View, StyleSheet } from "react-native";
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
 * INTERIORS V2 RESET — Print-size-aware scale reference (rebalanced).
 *
 * The placement zone in each env is the MAX area (calibrated for
 * a 16×20 print — by far the most common decorative size in the
 * catalogue). The user's print width is mapped to a multiplier on
 * that zone so smaller prints hang smaller and larger prints hang
 * larger, but the default product reads HERO not postage-stamp.
 *
 *   • REF (16")    — a 16" print fills 100% of the zone
 *   • FLOOR (0.70) — even small prints (5×7, 8×10) keep ≥70% of the
 *                    zone so the artwork remains the HERO in the
 *                    composite. Previously 0.40 + REF 22 produced
 *                    postage-stamp art on the wall on every env.
 *   • CEIL  (1.10) — over-sized prints (30×40) extend slightly past
 *                    the calibrated zone but never overflow the
 *                    wall section or crop at scene edges.
 */
const PRINT_FILL_REF_INCHES = 16;
const PRINT_SCALE_FLOOR = 0.70;
const PRINT_SCALE_CEIL = 1.10;

/**
 * PHASE I2-A FIX — Normalise a SizePreset's width to inches regardless
 * of its native unit. The catalogue mixes US imperial sizes (8×10,
 * 16×20) with metric (A4, 30×40 cm); the scale calibration is
 * inch-anchored so the conversion happens once here.
 */
function sizePresetWidthInInches(size: SizePreset): number {
  switch (size.unit) {
    case "in":
      return size.width;
    case "cm":
      return size.width / 2.54;
    case "mm":
      return size.width / 25.4;
    default:
      return size.width;
  }
}

/**
 * PHASE I2-C — Helper for the per-environment shadow boxShadow color.
 * Converts a hex string + opacity into an rgba() literal. Used only
 * inside this module; kept simple (no validation) since input is
 * always from our own interiorEnvironments catalog.
 */
function hexToRgba(hex: string, alpha: number): string {
  const h = hex.replace("#", "");
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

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
    const widthInches = sizePresetWidthInInches(size);
    const sizeScale = Math.min(
      PRINT_SCALE_CEIL,
      Math.max(PRINT_SCALE_FLOOR, widthInches / PRINT_FILL_REF_INCHES),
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
    size,
  ]);

  // ─── Cast shadow geometry ────────────────────────────────────────
  //
  // INTERIORS V2 RESET — TWO-LAYER SHADOW for physical anchoring.
  //
  // The "sticker look" problem traces to a single missing physical
  // cue: a real frame on a wall casts BOTH a soft directional cast
  // shadow AND a tight contact shadow where the frame's back edge
  // meets the wall surface. Without the contact shadow, even a
  // perfectly-tuned cast shadow reads as a layered overlay rather
  // than a physically present object.
  //
  // Layer 1 — CONTACT shadow (universal across envs):
  //   • offset 0 / +1px → directly under and slightly below the
  //     frame's bottom edge, simulating the frame's depth touching
  //     the wall
  //   • blur 2px → tight, hard near-edge feathering
  //   • color rgba(0,0,0,0.22) → restrained neutral
  // This layer is the same for every env because frame depth doesn't
  // change with the room — every wall mount produces this same
  // physical contact cue.
  //
  // Layer 2 — CAST shadow (per-env, from shadowProfile):
  //   • offset opposite the room's light direction
  //   • blur, color, opacity per env (Phase I2-C tuning)
  // This layer is the directional cast we tuned previously.
  //
  // The combination reads as "frame physically mounted on this
  // specific wall under this specific light" — which is the precise
  // perception needed to defeat the sticker effect.
  const shadowStyle = useMemo(() => {
    const profile = environment.shadowProfile;
    const lightRad = (environment.lightAngleDeg * Math.PI) / 180;
    const dirX = -Math.sin(lightRad);
    const dirY = Math.cos(lightRad);
    const longest = Math.max(geometry.frameOuterW, geometry.frameOuterH);
    const off = longest * profile.offset;
    const castX = Math.round(dirX * off * 100) / 100;
    const castY = Math.round(dirY * off * 100) / 100;
    const cast = `${castX}px ${castY}px ${profile.blur}px 0px ${hexToRgba(
      profile.color,
      profile.opacity,
    )}`;
    // Layer 1 — CONTACT shadow (universal across envs):
    //   • offset 0 / +2px → directly under the frame, simulating the
    //     frame's depth touching the wall
    //   • blur 4px → tight feathering, but not hard-edged
    //   • color rgba(0,0,0,0.32) → restrained but DEFINITIVELY
    //     anchoring — strong enough to defeat the sticker effect on
    //     light walls (gallery, scandi) and dark walls (charcoal).
    // The contact-shadow opacity was increased from the original
    // 0.22 to 0.32 after the real-device review identified residual
    // sticker-look across every env. This single change is what
    // physically anchors the frame to the wall surface.
    const contact = `0px 2px 4px 0px rgba(0,0,0,0.32)`;
    return {
      // CSS box-shadow accepts multiple comma-separated layers — RN
      // ≥ 0.76 parses this on iOS / Android / web. Render order:
      // first layer is OUTERMOST. We put contact FIRST (close to
      // frame, on top) and cast SECOND (further from frame).
      boxShadow: `${contact}, ${cast}`,
    } as const;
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

      {/* PHASE I2-C — Per-environment cast shadow.
          Implemented as `boxShadow` on the frame slot wrapper, giving
          a true gaussian-blurred shadow that projects from the frame
          outward in the direction opposite the room's light source.
          Replaces the prior solid-rectangle plate which had hard
          edges; the gaussian blur is what makes the shadow read as
          atmospheric rather than styled. */}
      <View
        style={[
          styles.framedSlot,
          shadowStyle,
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
          showShadow={false /* shadow is rendered by us via boxShadow */}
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
  // PHASE I2-C — shadow now rendered via cross-platform `boxShadow`
  // applied directly to `framedSlot`, so no separate shadowPlate style.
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
