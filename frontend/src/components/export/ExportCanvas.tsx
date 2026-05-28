import React, { memo, useMemo } from "react";
import { View } from "react-native";

import FramedPhoto, { DEFAULT_PHOTO_TRANSFORM } from "@/src/components/FramedPhoto";
import type { ExportPreset, ShareAspect } from "@/src/lib/exportPresets";
import type { ExportSnapshot } from "@/src/lib/exportBus";
import { getExportComposition } from "@/src/lib/exportPresets";
import { studioShadowFromPreset } from "./shadow";
import InventoryCard from "./InventoryCard";

/**
 * ExportCanvas — the EXPORT-ONLY composition (1080² logical points).
 *
 * Renders the framed artwork as the visual hero (88% of a 1080² square),
 * surrounded by a thin presentation rim of the active preset's atmosphere
 * (canvas color + tightened vignettes + scaled drop shadow). This is
 * what the user sees on WhatsApp / Instagram / Photos — NOT a screenshot
 * of the preview's spacious gallery composition.
 *
 * Hierarchy lock per product brief:
 *   1. artwork + frame   (largest, sharpest, centered)
 *   2. depth / shadow    (proportional, restrained)
 *   3. atmosphere / bg   (suggestive thin rim, never the hero)
 *
 * Phase E3 — when `withCollectorCard` is true the artwork shifts to the
 * upper region of the canvas (using comp.artworkCenterY) and a
 * gallery-placard InventoryCard is rendered at comp.card's calibrated
 * coordinates. The VISIBLE_SAFE_AREA = 0.82 platform-crop protection is
 * preserved either way — the card simply consumes part of the safe
 * rectangle's bottom region instead of growing into the sacrificial
 * atmospheric rim.
 *
 * Extracted from /app/frontend/app/export.tsx during the modular
 * cleanup — pure architecture move, no visual change.
 */
type ExportCanvasProps = {
  preset: ExportPreset;
  sizeAspect: number;
  photoUri: string;
  frame: ExportSnapshot["frame"];
  size: ExportSnapshot["size"];
  matWidth: number;
  matColor: string;
  frameWidth: number;
  photoAspect: number;
  withCollectorCard?: boolean;
  /** F3 P0-3 — canvas geometry for the active social share target. */
  shareAspect?: ShareAspect;
};

function ExportCanvas({
  preset,
  sizeAspect,
  photoUri,
  frame,
  size,
  matWidth,
  matColor,
  frameWidth,
  photoAspect,
  withCollectorCard,
  shareAspect,
}: ExportCanvasProps) {
  const comp = getExportComposition(preset, sizeAspect, !!withCollectorCard, shareAspect);
  // Artwork wrapper coordinates — absolute positioning using
  // comp.artworkCenterY so the artwork can occupy the upper region of
  // the canvas when a collector card is appended below.
  const artworkLeft = (comp.canvasW - comp.artworkW) / 2;
  const artworkTop = comp.artworkCenterY - comp.artworkH / 2;
  return (
    <View
      style={{
        width: comp.canvasW,
        height: comp.canvasH,
        backgroundColor: preset.canvas,
        position: "relative",
        overflow: "hidden",
      }}
    >
      {/* Top-left vignette — tightened relative to preview so it doesn't
          rim the artwork. Still carries the mode atmosphere. */}
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: comp.vignetteTL,
          height: comp.vignetteTL,
          borderRadius: comp.vignetteTL,
          backgroundColor: preset.vignette,
          opacity: preset.vignetteOpacity * 0.70,
          transform: [
            { translateX: -comp.vignetteTL / 2 },
            { translateY: -comp.vignetteTL / 2 },
          ],
        }}
      />
      {/* Bottom-right vignette — slightly stronger so the artwork sits
          in the upper-left lit area, an editorial photography convention. */}
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          bottom: 0,
          right: 0,
          width: comp.vignetteBR,
          height: comp.vignetteBR,
          borderRadius: comp.vignetteBR,
          backgroundColor: preset.vignette,
          opacity: preset.vignetteOpacity * 0.85,
          transform: [
            { translateX: comp.vignetteBR / 2 },
            { translateY: comp.vignetteBR / 2 },
          ],
        }}
      />

      {/* Artwork — absolutely positioned at the composition's
          calculated artworkCenterY so the same render path supports
          both the plain centered layout AND the upper-region layout
          when a collector card is appended below. */}
      <View
        style={[
          studioShadowFromPreset(comp.shadow),
          {
            position: "absolute",
            top: artworkTop,
            left: artworkLeft,
            width: comp.artworkW,
            height: comp.artworkH,
          },
        ]}
      >
        <FramedPhoto
          photoUri={photoUri}
          frame={frame}
          containerWidth={comp.artworkW}
          containerHeight={comp.artworkH}
          aspect={sizeAspect}
          matWidth={matWidth}
          matColor={matColor}
          frameWidth={frameWidth}
          photoTransform={DEFAULT_PHOTO_TRANSFORM}
          photoAspect={photoAspect}
          exportFillMode
          printDimensions={{ width: size.width, height: size.height }}
          showShadow={false}
          showGlassReflection={false}
        />
      </View>

      {/* Collector card — gallery placard pinned to the bottom of the
          safe area. Same component used in the on-screen preview so
          the user sees exactly what gets exported. */}
      {comp.card && withCollectorCard ? (
        <View
          style={{
            position: "absolute",
            left: comp.card.x,
            top: comp.card.y,
            width: comp.card.w,
            height: comp.card.h,
          }}
        >
          <InventoryCard preset={preset} frame={frame} size={size} scale={1.0} />
        </View>
      ) : null}
    </View>
  );
}

export default memo(ExportCanvas);
