import React, { memo } from "react";
import { View, Text, StyleSheet } from "react-native";

import { Fonts } from "@/src/lib/theme";
import type { ExportPreset } from "@/src/lib/exportPresets";
import type { ExportSnapshot } from "@/src/lib/exportBus";
import { type PlacardMetadata, normalizePlacardMetadata } from "@/src/lib/placardMetadata";
import { humanizeMaterial } from "./InventoryCard";

/**
 * SideMetadata — collector card refinement.
 *
 * This component replaces the "InventoryCard hung beneath the frame"
 * presentation with a museum-wall-label layout: a slim left-aligned
 * column of metadata that sits immediately to the RIGHT of the artwork,
 * with its bottom edge approximately level with the artwork's bottom.
 *
 * Editorial reading order (top to bottom):
 *   1. Artist Name          — small caps, restrained
 *   2. Artwork Title        — LARGEST in the block, primary emphasis
 *   3. Year                 — small secondary line
 *   4. Frame Name           — small caps
 *   5. Material             — small caps
 *   6. Dimensions           — smallest informational line
 *
 * Visual rules:
 *   • Left-aligned text (museum-label convention, never centered)
 *   • No hairline rules around the block (the artwork's right edge
 *     provides the implicit framing)
 *   • Generous line gaps so the block reads as a sequence of labelled
 *     records, never as a single compressed paragraph
 *   • Every colour from preset.ink so the block adapts coherently
 *     across the four export chromes (Gallery White / Warm Paper /
 *     Charcoal Studio / Collector Neutral)
 *
 * Sizing:
 *   • `scale` is the same multiplier used by InventoryCard — 0.45 for
 *     the on-screen preview, 1.0 for the off-screen export capture.
 *   • The container itself is sized by the parent (right-of-artwork
 *     column from getExportComposition); this component lays out
 *     its content with `justifyContent: 'flex-end'` so the LAST line
 *     (dimensions) lands at the container's bottom — which the parent
 *     has aligned to the artwork's bottom edge.
 *
 * When a field is missing (no title, no artist, no year) the line is
 * omitted entirely rather than rendered as blank space — the block
 * gracefully shrinks to whatever metadata is actually available.
 *
 * The original InventoryCard still exists for legacy paths (diptych
 * placard pair, no-editorial default layout). It is no longer used in
 * the single-piece presentation.
 */
type SideMetadataProps = {
  preset: ExportPreset;
  frame: ExportSnapshot["frame"];
  size: ExportSnapshot["size"];
  /** Linear scale — matches InventoryCard's scale convention. */
  scale: number;
  /** Optional editorial metadata. */
  metadata?: PlacardMetadata;
};

function formatDimensionsCompact(size: ExportSnapshot["size"]): string {
  const w = size.width ?? 0;
  const h = size.height ?? 0;
  const unit = ((size as any).unit as string | undefined) ?? "in";
  if (!w || !h) return (size.label ?? "").toUpperCase();
  const fmt = (n: number, decimals = 1) => {
    const r = Math.round(n * Math.pow(10, decimals)) / Math.pow(10, decimals);
    return Number.isInteger(r) ? String(r) : r.toFixed(decimals);
  };
  // Per the layout spec the canonical museum order is METRIC then IMPERIAL.
  if (unit === "in") {
    return `${fmt(w * 2.54, 1)} × ${fmt(h * 2.54, 1)} CM  •  ${fmt(w, 1)} × ${fmt(h, 1)} IN`;
  }
  if (unit === "cm") {
    return `${fmt(w, 1)} × ${fmt(h, 1)} CM  •  ${fmt(w / 2.54, 1)} × ${fmt(h / 2.54, 1)} IN`;
  }
  return (size.label ?? `${w} × ${h}`).toUpperCase();
}

function SideMetadata({ preset, frame, size, scale, metadata }: SideMetadataProps) {
  const meta = normalizePlacardMetadata(metadata);
  const frameName = (frame.name || "").trim();
  const material = humanizeMaterial((frame as any).material as string | undefined);
  const dimensions = formatDimensionsCompact(size);
  const yearText = meta.year ? String(meta.year) : null;

  // Typography hierarchy — restrained, museum-wall convention.
  // Sizes are tuned so Title is the visual hero of the block, Artist
  // sits just below as attribution, and the lower three lines whisper
  // the inventory data. All values multiply with `scale` so preview
  // (0.45) and export (1.0) produce identical proportions.
  const s = scale;
  const artistSize = 11 * s;
  const artistSpacing = 2.6 * s;

  const titleSize = 28 * s;          // LARGEST in the block — primary emphasis
  const titleLineHeight = titleSize * 1.10;
  const titleSpacing = 0.6 * s;       // display italic prefers minimal tracking

  const yearSize = 11 * s;
  const yearSpacing = 2.0 * s;

  const inventorySize = 10.5 * s;
  const inventorySpacing = 2.4 * s;

  const dimsSize = 9.5 * s;
  const dimsSpacing = 1.8 * s;

  // Gaps — small enough that the block reads as a unit, large enough
  // that each line stays individually legible.
  const gapAttribution = 6 * s;   // artist → title
  const gapAfterTitle = 9 * s;    // title → year
  const gapAfterYear = 18 * s;    // year → inventory tier (visual break)
  const gapInventory = 5 * s;     // frame name → material → dimensions

  return (
    <View style={styles.container}>
      {meta.artistName ? (
        <Text
          numberOfLines={1}
          style={[
            styles.smallCaps,
            {
              color: preset.ink.secondary,
              fontSize: artistSize,
              letterSpacing: artistSpacing,
              opacity: 0.92,
            },
          ]}
        >
          {meta.artistName.toUpperCase()}
        </Text>
      ) : null}

      {meta.title ? (
        <Text
          numberOfLines={3}
          style={[
            styles.title,
            {
              color: preset.ink.primary,
              fontSize: titleSize,
              lineHeight: titleLineHeight,
              letterSpacing: titleSpacing,
              marginTop: meta.artistName ? gapAttribution : 0,
            },
          ]}
        >
          {meta.title}
        </Text>
      ) : null}

      {yearText ? (
        <Text
          numberOfLines={1}
          style={[
            styles.smallCaps,
            {
              color: preset.ink.secondary,
              fontSize: yearSize,
              letterSpacing: yearSpacing,
              opacity: 0.85,
              marginTop: meta.title ? gapAfterTitle : 0,
            },
          ]}
        >
          {yearText}
        </Text>
      ) : null}

      {/* Inventory tier — visual break before the technical specs */}
      {frameName ? (
        <Text
          numberOfLines={1}
          style={[
            styles.smallCaps,
            {
              color: preset.ink.secondary,
              fontSize: inventorySize,
              letterSpacing: inventorySpacing,
              opacity: 0.78,
              marginTop:
                yearText || meta.title || meta.artistName
                  ? gapAfterYear
                  : 0,
            },
          ]}
        >
          {frameName.toUpperCase()}
        </Text>
      ) : null}

      {material ? (
        <Text
          numberOfLines={1}
          style={[
            styles.smallCaps,
            {
              color: preset.ink.secondary,
              fontSize: inventorySize,
              letterSpacing: inventorySpacing,
              opacity: 0.72,
              marginTop: frameName ? gapInventory : 0,
            },
          ]}
        >
          {material.toUpperCase()}
        </Text>
      ) : null}

      {dimensions ? (
        <Text
          numberOfLines={1}
          style={[
            styles.smallCaps,
            {
              color: preset.ink.secondary,
              fontSize: dimsSize,
              letterSpacing: dimsSpacing,
              opacity: 0.62,
              marginTop: material || frameName ? gapInventory : 0,
            },
          ]}
        >
          {dimensions}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    // Aligned to the BOTTOM so the last line (dimensions) terminates
    // at the parent's bottom — which the parent has aligned to the
    // artwork's bottom edge. Left-aligned text is the museum-label
    // convention (centered would read as a poster caption).
    flex: 1,
    flexDirection: "column",
    justifyContent: "flex-end",
    alignItems: "flex-start",
    overflow: "hidden",
  },
  smallCaps: {
    fontFamily: Fonts.bodySemibold,
    textTransform: "uppercase",
    textAlign: "left",
  },
  title: {
    fontFamily: Fonts.display,
    fontStyle: "italic",
    textAlign: "left",
  },
});

export default memo(SideMetadata);
