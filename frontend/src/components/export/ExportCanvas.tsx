import React, { memo, useMemo } from "react";
import { View, StyleSheet } from "react-native";

import FramedPhoto, { DEFAULT_PHOTO_TRANSFORM } from "@/src/components/FramedPhoto";
import type { ExportPreset, ShareAspect } from "@/src/lib/exportPresets";
import type { ExportSnapshot } from "@/src/lib/exportBus";
import { getExportComposition } from "@/src/lib/exportPresets";
import { studioShadowFromPreset } from "./shadow";
import InventoryCard from "./InventoryCard";
import {
  computeDiptychLayout,
  type PresentationFormat,
} from "@/src/lib/diptychLayout";
import {
  type PlacardMetadata,
  countEditorialLines,
  cardHeightMultiplierFromLineCount,
} from "@/src/lib/placardMetadata";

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
  /** Phase I-1 — presentation format. "single" = one framed piece (default);
   *  "diptych" = two mirrored pieces in an exhibition pairing. */
  presentationFormat?: PresentationFormat;
  /** P1 — optional editorial metadata for the collector placard. */
  metadata?: PlacardMetadata;
  /** P1 Phase 3 — right-piece editorial metadata for diptych mode. */
  rightMetadata?: PlacardMetadata;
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
  presentationFormat = "single",
  metadata,
  rightMetadata,
}: ExportCanvasProps) {
  // Phase 2 hybrid scaling — total placard lines = 3 (always-present
  // inventory tier) + editorial lines from metadata. The card height
  // grows beyond the base 16% only when total exceeds 6 (the threshold
  // at which typography compression alone harms hierarchy).
  const totalPlacardLines = 3 + countEditorialLines(metadata);
  const cardHeightMult = withCollectorCard
    ? cardHeightMultiplierFromLineCount(totalPlacardLines)
    : 1.0;
  const comp = getExportComposition(
    preset,
    sizeAspect,
    !!withCollectorCard,
    shareAspect,
    cardHeightMult,
  );
  // Artwork wrapper coordinates. Pre-E15 the artwork was always
  // horizontally centered in the canvas. Post-E15 the with-card layout
  // shifts the artwork LEFT to make room for the right-side metadata,
  // so we read the authoritative center X from the composition rather
  // than re-deriving it.
  const artworkLeft = comp.artworkCenterX - comp.artworkW / 2;
  const artworkTop = comp.artworkCenterY - comp.artworkH / 2;
  // Phase I-1 — diptych geometry (mirrored MVP). When format = "diptych"
  // we sub-divide the artwork box into two per-piece sub-boxes via the
  // pure helper. Photo aspect drives orientation (portrait → row,
  // landscape → column). The 28%-per-side frame+mat cap inside
  // FramedPhoto's exportFillMode still applies to each sub-box so the
  // artwork remains the visual hero in every piece.
  const diptych = useMemo(
    () =>
      presentationFormat === "diptych"
        ? computeDiptychLayout(comp.artworkW, comp.artworkH, photoAspect || sizeAspect)
        : null,
    [presentationFormat, comp.artworkW, comp.artworkH, photoAspect, sizeAspect],
  );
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
          when a collector card is appended below.
          
          Phase I-1 — when `presentationFormat === "diptych"` we render
          TWO mirrored FramedPhoto instances inside the artwork box via
          the computed diptych layout. The outer box position is the
          same; only the inner composition changes. Each piece carries
          its OWN restrained shadow (Phase H values) so the diptych
          never reads as a single stacked shadow blob — it reads as
          two distinct physical pieces hung on a calm wall. */}
      {diptych ? (
        diptych.pieces.map((piece, idx) => (
          <View
            key={idx}
            style={[
              studioShadowFromPreset(comp.shadow),
              {
                position: "absolute",
                top: artworkTop + piece.y,
                left: artworkLeft + piece.x,
                width: piece.w,
                height: piece.h,
              },
            ]}
          >
            <FramedPhoto
              photoUri={photoUri}
              frame={frame}
              containerWidth={piece.w}
              containerHeight={piece.h}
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
        ))
      ) : (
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
      )}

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
          {presentationFormat === "diptych" && rightMetadata ? (
            // P1 Phase 3 — diptych export placard pair. Same split
            // layout used in the on-screen preview so what the user
            // sees IS what they export.
            <View style={styles.exportDiptychCardRow}>
              <View style={styles.exportDiptychCardHalf}>
                <InventoryCard
                  preset={preset}
                  frame={frame}
                  size={size}
                  scale={0.9}
                  metadata={metadata}
                />
              </View>
              <View style={styles.exportDiptychCardHalf}>
                <InventoryCard
                  preset={preset}
                  frame={frame}
                  size={size}
                  scale={0.9}
                  metadata={rightMetadata}
                />
              </View>
            </View>
          ) : (
            <SideMetadata preset={preset} frame={frame} size={size} scale={1.0} metadata={metadata} />
          )}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  exportDiptychCardRow: {
    flexDirection: "row",
    alignItems: "stretch",
    width: "100%",
    height: "100%",
    gap: 16,
  },
  exportDiptychCardHalf: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
});

export default memo(ExportCanvas);
 },
});

export default memo(ExportCanvas);
