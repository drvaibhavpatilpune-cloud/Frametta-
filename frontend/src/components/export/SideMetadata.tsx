import React, { memo } from "react";
import { View, Text, StyleSheet, Platform } from "react-native";

import { Fonts } from "@/src/lib/theme";
import type { ExportPreset } from "@/src/lib/exportPresets";
import type { ExportSnapshot } from "@/src/lib/exportBus";
import { type PlacardMetadata, normalizePlacardMetadata } from "@/src/lib/placardMetadata";
import { humanizeMaterial } from "./InventoryCard";

/**
 * SideMetadata — museum wall label.
 *
 * Replaces InventoryCard for single-piece "Frame Only" exports. Sits to
 * the RIGHT of the artwork (lower-right quadrant), with its last line
 * terminating approximately at the frame's bottom edge. Never extends
 * visibly below the frame.
 *
 * Editorial reading order (top → bottom):
 *   1. Artist Name   — small caps, letter-spaced, subtle attribution
 *   2. Artwork Title — LARGEST text element; primary editorial emphasis
 *   3. Year          — small secondary text
 *   4. Frame Name    — Title Case (e.g. "Gallery Minimal")
 *   5. Material      — Title Case (e.g. "Matte Aluminum")
 *   6. Dimensions    — smallest informational line, metric • imperial
 *
 * Whitespace hierarchy (per product brief):
 *   • Most whitespace:   Artist → Title
 *   • Second largest:    Year   → Frame Name
 *   • Remaining gaps stay compact so the block reads attached to the
 *     artwork, not as a separate column.
 *
 * Visual rules:
 *   • Left-aligned (museum-label convention)
 *   • No hairline rules — the artwork's right edge implies the frame
 *   • All colour drawn from preset.ink so the block adapts coherently
 *     across the 4 export chromes
 *   • Lines with missing data are omitted entirely rather than rendered
 *     as blank space — the block gracefully shrinks
 *
 * Sizing:
 *   • `scale` multiplier — 0.45 on-screen preview, 1.0 export capture.
 *   • Parent positions the container (right-of-artwork column); this
 *     component lays out its content with `justifyContent: 'flex-end'`
 *     so the LAST line (dimensions) lands at the container's bottom —
 *     which the parent has aligned to the artwork's bottom edge.
 *
 * The original InventoryCard remains for legacy paths (diptych placard
 * pair). It is no longer used in the single-piece presentation.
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

/**
 * Dimensions string — METRIC then IMPERIAL, lowercase units, separated
 * by a thin centred bullet. Per spec: "42 × 59.4 cm • 16.5 × 23.4 in".
 */
function formatDimensionsCompact(size: ExportSnapshot["size"]): string {
  const w = size.width ?? 0;
  const h = size.height ?? 0;
  const unit = ((size as any).unit as string | undefined) ?? "in";
  if (!w || !h) return size.label ?? "";
  const fmt = (n: number, decimals = 1) => {
    const r = Math.round(n * Math.pow(10, decimals)) / Math.pow(10, decimals);
    return Number.isInteger(r) ? String(r) : r.toFixed(decimals);
  };
  if (unit === "in") {
    return `${fmt(w * 2.54, 1)} × ${fmt(h * 2.54, 1)} cm  •  ${fmt(w, 1)} × ${fmt(h, 1)} in`;
  }
  if (unit === "cm") {
    return `${fmt(w, 1)} × ${fmt(h, 1)} cm  •  ${fmt(w / 2.54, 1)} × ${fmt(h / 2.54, 1)} in`;
  }
  if (unit === "mm") {
    return `${fmt(w / 10, 1)} × ${fmt(h / 10, 1)} cm  •  ${fmt(w / 25.4, 1)} × ${fmt(h / 25.4, 1)} in`;
  }
  return size.label ?? `${w} × ${h}`;
}

/**
 * toTitleCase — defensive Title Case for incoming frame names that
 * may arrive lowercased or kebab-cased from various sources. If the
 * value already contains a capital letter we trust it (most curated
 * frames are seeded as "Gallery Minimal" etc.).
 */
function toTitleCase(input: string): string {
  if (!input) return "";
  if (/[A-Z]/.test(input) && !/^[A-Z\s\-]+$/.test(input)) {
    // Already mixed case — trust upstream casing.
    return input;
  }
  return input
    .replace(/[-_]+/g, " ")
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(" ");
}

function SideMetadata({ preset, frame, size, scale, metadata }: SideMetadataProps) {
  const meta = normalizePlacardMetadata(metadata);
  const frameName = toTitleCase((frame.name || "").trim());
  const material = humanizeMaterial((frame as any).material as string | undefined);
  const dimensions = formatDimensionsCompact(size);
  const yearText = meta.year ? String(meta.year) : null;

  // ─── Typography hierarchy ────────────────────────────────────────
  // STABILIZATION PASS — sizes bumped ~30% so the museum-label block
  // survives WhatsApp / iMessage compression and remains readable on
  // a 200-px thumbnail. Maintains the same hierarchy ratios so the
  // editorial register of the layout is unchanged.
  const s = scale;
  const artistSize = 14 * s;
  const artistSpacing = 2.6 * s;

  // SMART TITLE SHRINK (Option A) — on native iOS/Android the Text below
  // uses adjustsFontSizeToFit + minimumFontScale={0.70} so the platform
  // gracefully shrinks long artwork titles to fit the column without
  // wrapping into illegible fragments. react-native-web does NOT honor
  // adjustsFontSizeToFit, so we mirror the behavior on web with a
  // character-budget heuristic — long titles get pre-scaled down before
  // layout. This keeps the on-screen preview faithful to native render.
  //
  // Budget rationale: the side column at 0.45 preview-scale fits ≈6
  // italic display chars per line. 12 chars across 2 lines is the
  // comfortable headroom at full size; anything beyond shrinks. Floor
  // is 0.70 (matches minimumFontScale). Artist line, year, frame name,
  // material, dimensions are all UNCHANGED — only the title scales.
  const TITLE_CHAR_BUDGET = 12;
  const titleLen = (meta.title || "").length;
  const webShrink =
    Platform.OS === "web" && titleLen > TITLE_CHAR_BUDGET
      ? Math.max(0.7, TITLE_CHAR_BUDGET / titleLen)
      : 1;
  const titleSize = 40 * s * webShrink; // LARGEST in the block — primary emphasis
  const titleLineHeight = titleSize * 1.06;
  const titleSpacing = 0.4 * s;

  const yearSize = 14 * s;
  const yearSpacing = 2.0 * s;

  // Frame Name & Material — Title Case (NOT uppercase). Slightly
  // larger than dimensions, lighter weight than the title, restrained.
  const inventorySize = 16 * s;
  const inventoryLineHeight = inventorySize * 1.22;
  const inventorySpacing = 0.3 * s;

  const dimsSize = 13 * s;
  const dimsSpacing = 1.6 * s;

  // ─── Whitespace hierarchy ────────────────────────────────────────
  // Per product spec:
  //   • LARGEST gap:  Artist → Title
  //   • SECOND:       Year   → Frame Name
  //   • Compact rest: Title→Year, Frame→Material, Material→Dimensions
  // Gaps bumped proportionally with the new type sizes so the visual
  // breath remains balanced relative to the larger glyphs.
  const gapArtistToTitle = 26 * s;  // LARGEST — primary breath
  const gapTitleToYear = 12 * s;    // tight — year is a footnote to the title
  const gapYearToFrame = 20 * s;    // SECOND LARGEST — visual break to meta tier
  const gapFrameToMaterial = 5 * s; // tight — same tier
  const gapMaterialToDims = 10 * s; // small breath before the smallest line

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
          adjustsFontSizeToFit
          minimumFontScale={0.7}
          style={[
            styles.title,
            {
              color: preset.ink.primary,
              fontSize: titleSize,
              lineHeight: titleLineHeight,
              letterSpacing: titleSpacing,
              marginTop: meta.artistName ? gapArtistToTitle : 0,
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
              opacity: 0.82,
              marginTop: meta.title ? gapTitleToYear : 0,
            },
          ]}
        >
          {yearText}
        </Text>
      ) : null}

      {/* Inventory tier — Title Case, editorial sans, no longer all caps. */}
      {frameName ? (
        <Text
          numberOfLines={1}
          style={[
            styles.titleCase,
            {
              color: preset.ink.primary,
              fontSize: inventorySize,
              lineHeight: inventoryLineHeight,
              letterSpacing: inventorySpacing,
              opacity: 0.88,
              marginTop:
                yearText || meta.title || meta.artistName ? gapYearToFrame : 0,
            },
          ]}
        >
          {frameName}
        </Text>
      ) : null}

      {material ? (
        <Text
          numberOfLines={1}
          style={[
            styles.titleCase,
            {
              color: preset.ink.secondary,
              fontSize: inventorySize,
              lineHeight: inventoryLineHeight,
              letterSpacing: inventorySpacing,
              opacity: 0.78,
              marginTop: frameName ? gapFrameToMaterial : 0,
            },
          ]}
        >
          {material}
        </Text>
      ) : null}

      {dimensions ? (
        <Text
          numberOfLines={1}
          style={[
            styles.dims,
            {
              color: preset.ink.secondary,
              fontSize: dimsSize,
              letterSpacing: dimsSpacing,
              opacity: 0.62,
              marginTop: material || frameName ? gapMaterialToDims : 0,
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
    // Aligned to BOTTOM so the last line (dimensions) terminates at the
    // parent's bottom — which the parent has aligned to the artwork's
    // bottom edge. Left-aligned text is the museum-label convention.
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
  titleCase: {
    fontFamily: Fonts.body,
    textAlign: "left",
  },
  dims: {
    fontFamily: Fonts.body,
    textAlign: "left",
  },
});

export default memo(SideMetadata);
