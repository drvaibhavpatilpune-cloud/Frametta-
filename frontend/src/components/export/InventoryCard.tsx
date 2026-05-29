import React, { memo } from "react";
import { View, Text, StyleSheet } from "react-native";

import { Fonts } from "@/src/lib/theme";
import type { ExportPreset } from "@/src/lib/exportPresets";
import type { ExportSnapshot } from "@/src/lib/exportBus";
import {
  type PlacardMetadata,
  normalizePlacardMetadata,
  hasEditorialHeader,
  formatYearEdition,
  countEditorialLines,
} from "@/src/lib/placardMetadata";

/**
 * humanizeMaterial — turns a backend material slug like "natural-oak"
 * or "matte-aluminum" into a gallery-card-readable string ("Natural
 * Oak", "Matte Aluminum"). Falls back to an empty string if the slug
 * is missing so the card never renders an empty line.
 */
export function humanizeMaterial(slug: string | null | undefined): string {
  if (!slug) return "";
  return slug
    .split("-")
    .map((s) => (s.length === 0 ? s : s[0].toUpperCase() + s.slice(1)))
    .join(" ");
}

/**
 * Convert a print's physical dimensions to a museum-placard string:
 * "8 × 10 in  ·  20.3 × 25.4 cm". Imperial + metric, comma-separated
 * by a thin centred middle dot — the canonical auction-catalogue
 * convention.
 */
function formatDimensions(size: ExportSnapshot["size"]): string {
  const w = size.width ?? 0;
  const h = size.height ?? 0;
  const unit = ((size as any).unit as string | undefined) ?? "in";
  if (!w || !h) return size.label ?? "";

  const fmt = (n: number, decimals = 1) => {
    const rounded = Math.round(n * Math.pow(10, decimals)) / Math.pow(10, decimals);
    return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(decimals);
  };

  if (unit === "in") {
    const wCm = w * 2.54;
    const hCm = h * 2.54;
    return `${fmt(w, 0)} × ${fmt(h, 0)} in  ·  ${fmt(wCm, 1)} × ${fmt(hCm, 1)} cm`;
  }
  if (unit === "cm") {
    const wIn = w / 2.54;
    const hIn = h / 2.54;
    return `${fmt(w, 1)} × ${fmt(h, 1)} cm  ·  ${fmt(wIn, 1)} × ${fmt(hIn, 1)} in`;
  }
  if (unit === "mm") {
    const wCm = w / 10;
    const hCm = h / 10;
    const wIn = w / 25.4;
    const hIn = h / 25.4;
    return `${fmt(wCm, 1)} × ${fmt(hCm, 1)} cm  ·  ${fmt(wIn, 1)} × ${fmt(hIn, 1)} in`;
  }
  return size.label ?? `${w} × ${h}`;
}

/**
 * InventoryCard — collector placard.
 *
 * THREE-PHASE LAYOUT (all derived from PlacardMetadata):
 *
 *   (A) DEFAULT — no editorial metadata.
 *       Renders Phase G layout exactly:
 *       ─── hairline ───
 *       Scandinavian Oak              ← display italic 26pt primary
 *       NATURAL OAK                   ← small caps 11pt secondary
 *       8 × 10 in · 20.3 × 25.4 cm    ← small caps 10pt secondary muted
 *       ─── hairline ───
 *
 *   (B) EDITORIAL HEADER — any of title/artistName/year/edition set.
 *       Title becomes primary; frame name demotes to inventory tier.
 *       ─── hairline ───
 *       Light Falling on Eastern Slopes   ← display italic primary
 *       LIAM KOLODNY                       ← small caps attribution
 *       2024 · 12 / 100                    ← small caps secondary
 *       Carpathian Studies                 ← italic body footer
 *       Spring Selections, 2024            ← small caps subtle
 *       Inv. KOL-2024-014                  ← smallest, most muted
 *       SCANDINAVIAN OAK                   ← inventory tier (demoted)
 *       NATURAL OAK                        ← small caps
 *       8 × 10 in · 20.3 × 25.4 cm         ← small caps secondary muted
 *       ─── hairline ───
 *
 * Phase 2 hybrid scaling cooperates with this component:
 *   • 0–6 total lines → typography compression alone keeps the placard
 *     inside the base 16% card height.
 *   • 7   total lines → card region grows to 18% (handled in
 *     getExportComposition via cardHeightMultiplier).
 *   • 8   total lines → 20%.
 *   • ≥ 9 total lines → 22% (maximum).
 *
 * The artwork remains the visual hero at every tier — even at 9 lines
 * the placard still occupies the lower fifth of the canvas.
 *
 * Every text colour comes from preset.ink so the placard adapts
 * coherently across Gallery White, Warm Paper, Charcoal Studio,
 * and Collector Neutral WITHOUT changing the editorial language.
 *
 * FUTURE COMPATIBILITY: each piece in a future diptych/exhibition/
 * portfolio layout will receive its own PlacardMetadata instance and
 * render through this same component. No structural changes required.
 */
type InventoryCardProps = {
  preset: ExportPreset;
  frame: ExportSnapshot["frame"];
  size: ExportSnapshot["size"];
  /** Linear scale applied to every typographic value so the same
   *  layout serves both the preview (≈0.45) and export (1.0) sizes. */
  scale: number;
  /** P1 — optional editorial metadata. Omitted or all-empty fields
   *  preserve the legacy 3-line layout (zero regression). */
  metadata?: PlacardMetadata;
};

function InventoryCard({ preset, frame, size, scale, metadata }: InventoryCardProps) {
  // ── Content lines ────────────────────────────────────────────────
  const name = (frame.name || "").trim();
  const material = humanizeMaterial((frame as any).material as string | undefined);
  const dimensions = formatDimensions(size);

  // ── Editorial metadata (P1 Phase 2) ──────────────────────────────
  const meta = normalizePlacardMetadata(metadata);
  const editorial = hasEditorialHeader(meta) || Boolean(meta.artistName);
  const yearEdition = formatYearEdition(meta);
  const editorialLineCount = countEditorialLines(meta);

  // ── Typography scaling ───────────────────────────────────────────
  //
  // Compression curve for 0–6 line cases. The placard's card region
  // grows for 7+ lines (handled in ExportCanvas via the line-count
  // multiplier passed to getExportComposition), so within this
  // component we always size for the "comfortable" reading regime.
  //
  // The compression knob below shaves typography slightly when 4+
  // editorial lines exist so the placard reads tight-but-not-cramped
  // before the card region grows.
  const compress = editorialLineCount >= 4 ? 0.92 : 1.0;
  const s = scale * compress;

  const ruleW = 84 * scale;
  const ruleH = Math.max(1, Math.round(1 * scale));

  // Title (editorial tier) — display italic, the editorial book-title
  // tier. Restrained letter-spacing, NEVER oversized. Sits below 26pt
  // (the default-tier frame name) so it never out-shouts the artwork.
  const titleSize = 22 * s;
  const titleSpacing = 1.6 * s;
  const titleLineHeight = titleSize * 1.18;

  // Artist attribution — small caps, slightly stronger than year/edition
  // since attribution is the second most identity-defining piece of
  // information after the title itself.
  const artistSize = 11 * s;
  const artistSpacing = 2.8 * s;

  // Year · edition — secondary small caps.
  const yearEditionSize = 10 * s;
  const yearEditionSpacing = 2.2 * s;

  // Collection — quiet italic body (editorial atmosphere transition).
  const collectionSize = 11 * s;
  const collectionLineHeight = collectionSize * 1.2;

  // Exhibition title — small caps, slightly muted.
  const exhibitionSize = 10 * s;
  const exhibitionSpacing = 2.4 * s;

  // Archival reference — smallest, most muted (like an accession number
  // on a museum label, present but never assertive).
  const archivalSize = 9 * s;
  const archivalSpacing = 2.0 * s;

  // Frame name — primary in DEFAULT (26pt), inventory in EDITORIAL (13pt).
  //
  // P1 EDITORIAL POLISH — INVENTORY-TIER LEGIBILITY (evidence-based).
  // The previous 11/10pt sizes were proven hard to read in social-share
  // thumbnails (WhatsApp / Instagram feed previews). Material + dimensions
  // bumped to 13/12pt respectively. nameEditorialSize bumped in lock-step
  // (11 → 13) ONLY to preserve the inventory-tier visual hierarchy
  // (frame archetype must not appear smaller than its own material /
  // dimensions sub-lines). Letter-spacing values intentionally left
  // unchanged — the size bump alone restores legibility without
  // altering the editorial language. No other typography touched.
  const nameDefaultSize = 26 * scale;
  const nameDefaultSpacing = 2.2 * scale;
  const nameDefaultLineHeight = nameDefaultSize * 1.18;
  const nameEditorialSize = 13 * s;
  const nameEditorialSpacing = 2.6 * s;

  const materialSize = 13 * (editorial ? s : scale);
  const materialSpacing = 2.6 * (editorial ? s : scale);
  const dimensionsSize = 12 * (editorial ? s : scale);
  const dimensionsSpacing = 2.0 * (editorial ? s : scale);

  // Breathing-room gaps — generous in DEFAULT tier; compressed in
  // EDITORIAL tier so 9 lines remain readable inside the grown card.
  const ruleGapTop = (editorial ? 14 : 22) * scale;
  const ruleGapBottom = (editorial ? 14 : 22) * scale;
  const editorialGap = 7 * s;
  const collectionGap = 9 * s;
  const inventoryDividerGap = 11 * s; // small extra breath between editorial header and inventory tier
  const inventoryGap = (editorial ? 6 : 14) * s;
  const dimensionsGap = (editorial ? 6 : 8) * s;

  const ruleOpacity = 0.4;

  // Helper to render a single editorial line with consistent style.
  const renderSmallCaps = (
    text: string,
    fontSize: number,
    letterSpacing: number,
    opacity: number,
    marginTop: number,
    key: string,
  ) => (
    <Text
      key={key}
      style={[
        styles.inventorySmallCaps,
        {
          color: preset.ink.secondary,
          fontSize,
          letterSpacing,
          marginTop,
          opacity,
        },
      ]}
      numberOfLines={1}
    >
      {text}
    </Text>
  );

  // Helper to track whether the upcoming editorial line is the first.
  // Used so the first editorial line doesn't get a top margin (the
  // top hairline rule already supplies the gap).
  let editorialFirstLineRendered = false;
  const editorialMarginTop = (custom?: number) => {
    if (!editorialFirstLineRendered) {
      editorialFirstLineRendered = true;
      return 0;
    }
    return custom ?? editorialGap;
  };

  return (
    <View style={styles.inventoryCard}>
      {/* Top hairline rule — opens the placard. */}
      <View
        style={{
          width: ruleW,
          height: ruleH,
          backgroundColor: preset.ink.secondary,
          opacity: ruleOpacity,
          marginBottom: ruleGapTop,
        }}
      />

      {editorial ? (
        <>
          {/* TITLE — primary editorial line, display italic. */}
          {meta.title ? (
            <Text
              style={[
                styles.inventoryTitle,
                {
                  color: preset.ink.primary,
                  fontSize: titleSize,
                  letterSpacing: titleSpacing,
                  lineHeight: titleLineHeight,
                  marginTop: editorialMarginTop(0),
                },
              ]}
              numberOfLines={2}
            >
              {meta.title}
            </Text>
          ) : null}

          {/* ARTIST NAME — attribution. */}
          {meta.artistName
            ? renderSmallCaps(
                meta.artistName,
                artistSize,
                artistSpacing,
                0.95,
                editorialMarginTop(),
                "artist",
              )
            : null}

          {/* YEAR · EDITION — secondary. */}
          {yearEdition
            ? renderSmallCaps(
                yearEdition,
                yearEditionSize,
                yearEditionSpacing,
                0.9,
                editorialMarginTop(),
                "year-edition",
              )
            : null}

          {/* COLLECTION — quiet italic, editorial atmosphere transition. */}
          {meta.collection ? (
            <Text
              key="collection"
              style={[
                styles.inventoryCollection,
                {
                  color: preset.ink.secondary,
                  fontSize: collectionSize,
                  lineHeight: collectionLineHeight,
                  marginTop: editorialMarginTop(collectionGap),
                  opacity: 0.78,
                },
              ]}
              numberOfLines={1}
            >
              {meta.collection}
            </Text>
          ) : null}

          {/* EXHIBITION TITLE — small caps, subtle. */}
          {meta.exhibitionTitle
            ? renderSmallCaps(
                meta.exhibitionTitle,
                exhibitionSize,
                exhibitionSpacing,
                0.75,
                editorialMarginTop(),
                "exhibition",
              )
            : null}

          {/* ARCHIVAL REFERENCE — smallest, most muted. */}
          {meta.archivalReference
            ? renderSmallCaps(
                meta.archivalReference,
                archivalSize,
                archivalSpacing,
                0.6,
                editorialMarginTop(),
                "archival",
              )
            : null}

          {/* Inventory tier (frame archetype + material + dimensions).
              Slightly more breathing room before the frame name to mark
              the transition from editorial atmosphere to physical specs. */}
          {name.length > 0
            ? renderSmallCaps(
                name,
                nameEditorialSize,
                nameEditorialSpacing,
                1.0,
                inventoryDividerGap,
                "name",
              )
            : null}

          {material.length > 0
            ? renderSmallCaps(
                material,
                materialSize,
                materialSpacing,
                1.0,
                inventoryGap,
                "material",
              )
            : null}

          {dimensions.length > 0
            ? renderSmallCaps(
                dimensions,
                dimensionsSize,
                dimensionsSpacing,
                0.78,
                dimensionsGap,
                "dimensions",
              )
            : null}
        </>
      ) : (
        // ─── DEFAULT TIER — frame name primary, then material + dims. ──
        <>
          {name.length > 0 ? (
            <Text
              style={[
                styles.inventoryTitle,
                {
                  color: preset.ink.primary,
                  fontSize: nameDefaultSize,
                  letterSpacing: nameDefaultSpacing,
                  lineHeight: nameDefaultLineHeight,
                },
              ]}
              numberOfLines={1}
            >
              {name}
            </Text>
          ) : null}
          {material.length > 0 ? (
            <Text
              style={[
                styles.inventorySmallCaps,
                {
                  color: preset.ink.secondary,
                  fontSize: materialSize,
                  letterSpacing: materialSpacing,
                  marginTop: inventoryGap,
                },
              ]}
              numberOfLines={1}
            >
              {material}
            </Text>
          ) : null}
          {dimensions.length > 0 ? (
            <Text
              style={[
                styles.inventorySmallCaps,
                {
                  color: preset.ink.secondary,
                  fontSize: dimensionsSize,
                  letterSpacing: dimensionsSpacing,
                  marginTop: dimensionsGap,
                  opacity: 0.78,
                },
              ]}
              numberOfLines={1}
            >
              {dimensions}
            </Text>
          ) : null}
        </>
      )}

      {/* Bottom hairline rule — closes the placard. */}
      <View
        style={{
          width: ruleW,
          height: ruleH,
          backgroundColor: preset.ink.secondary,
          opacity: ruleOpacity,
          marginTop: ruleGapBottom,
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  inventoryCard: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
  },
  inventoryTitle: {
    fontFamily: Fonts.display,
    textAlign: "center",
    fontStyle: "italic",
  },
  inventorySmallCaps: {
    fontFamily: Fonts.bodyMedium,
    textAlign: "center",
    textTransform: "uppercase",
  },
  inventoryCollection: {
    fontFamily: Fonts.body,
    textAlign: "center",
    fontStyle: "italic",
  },
});

export default memo(InventoryCard);
