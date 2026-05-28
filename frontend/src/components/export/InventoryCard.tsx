import React, { memo } from "react";
import { View, Text, StyleSheet } from "react-native";

import { Fonts } from "@/src/lib/theme";
import type { ExportPreset } from "@/src/lib/exportPresets";
import type { ExportSnapshot } from "@/src/lib/exportBus";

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
 * convention. If the source unit is already cm or mm we keep it as
 * primary and append imperial.
 *
 * Rounding rule: cm → 1 decimal (20.3 × 25.4), in → 0 decimals when
 * the value is a whole inch (8 × 10), otherwise 1 decimal. Avoids
 * "20.32" precision-creep noise on the placard while keeping the
 * conversion exact when it matters (A4 = 21.0 × 29.7 cm).
 */
function formatDimensions(size: ExportSnapshot["size"]): string {
  const w = size.width ?? 0;
  const h = size.height ?? 0;
  const unit = ((size as any).unit as string | undefined) ?? "in";
  if (!w || !h) return size.label ?? "";

  const fmt = (n: number, decimals = 1) => {
    const rounded = Math.round(n * Math.pow(10, decimals)) / Math.pow(10, decimals);
    // Drop trailing zero after a decimal point so "10.0" becomes "10".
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
 * InventoryCard — Collector Presentation Refinement (Phase G).
 *
 * A quiet auction-catalogue placard. Three editorial lines:
 *
 *   ┄┄┄┄┄┄┄┄┄┄                          ← restrained hairline (top)
 *
 *   Scandinavian Oak                    ← FRAME NAME — display, mixed case
 *
 *   NATURAL OAK                         ← MATERIAL — small caps
 *
 *   8 × 10 in  ·  20.3 × 25.4 cm        ← DIMENSIONS — small caps, imperial + metric
 *
 *   ┄┄┄┄┄┄┄┄┄┄                          ← restrained hairline (bottom)
 *
 * Design rules followed:
 *   • UNDERSTATED SOPHISTICATION — title type dropped from 44pt+5.2
 *     letter-spacing (SHOUTY display headline) to 26pt+2.2 (editorial
 *     book-title feel). Mixed case instead of upper case so the name
 *     reads as a name, not a brand.
 *   • SOFT TONAL HIERARCHY — the three lines use three distinct ink
 *     weights: primary (frame name) → secondary (material) → secondary
 *     at slightly lower opacity (dimensions). Each line is visually
 *     subordinated to the artwork above it.
 *   • PRECISE ALIGNMENT — every line is centered with the same
 *     horizontal anchor as the framed artwork above. The two hairline
 *     rules (top + bottom) provide a quiet symmetry that "seals" the
 *     metadata block the same way an auction-catalogue placard does.
 *   • BREATHING ROOM — generous vertical gaps (22 / 14 / 8 / 22) so
 *     the placard reads as composed, not crowded.
 *   • MUSEUM-PLACARD METRIC CONVENTION — dimensions always show
 *     imperial AND metric ("8 × 10 in · 20.3 × 25.4 cm"), the
 *     canonical museum / auction-catalogue notation.
 *
 * Avoided (per the Phase G brief):
 *   • Oversized titles, fake luxury branding, UI-heavy borders, loud
 *     shadows, decorative embellishment. The card is structurally a
 *     flexbox column with two hairlines — no rounded corners, no fill,
 *     no drop-shadow, no icons.
 *
 * Renders identically across the on-screen preview (scale ≈ 0.45) and
 * the exported PNG (scale = 1.0) — the user sees exactly what gets
 * shared.
 */
type InventoryCardProps = {
  preset: ExportPreset;
  frame: ExportSnapshot["frame"];
  size: ExportSnapshot["size"];
  /** Linear scale applied to every typographic value so the same
   *  layout serves both the preview (≈0.45) and export (1.0) sizes. */
  scale: number;
};

function InventoryCard({ preset, frame, size, scale }: InventoryCardProps) {
  // ── Content lines ────────────────────────────────────────────────
  // Use the human-readable frame name (e.g. "Scandinavian Oak") in
  // mixed case. The archetype slug ("wood-bevel-medium") is reserved
  // for system / catalogue logic and never surfaces to the placard.
  const name = (frame.name || "").trim();
  // Material is humanised from the backend slug ("natural-oak" →
  // "Natural Oak") then up-cased on render via textTransform.
  const material = humanizeMaterial((frame as any).material as string | undefined);
  // Dimensions with metric conversion — auction-catalogue convention.
  const dimensions = formatDimensions(size);

  // ── Typography scales — RESTRAINED EDITORIAL TIER ────────────────
  // All values express their @1× export-pixel size; multiplied by
  // `scale` so the preview (scale≈0.45) renders the same composition
  // at preview pixel size. The numbers below are calibrated against
  // the Phase E5 mobile-share card region (~16% of the 1080² canvas
  // ≈ 173 pt at @1×) so all three lines + two hairlines fit
  // comfortably with the new generous gaps.
  const ruleW = 84 * scale;
  const ruleH = Math.max(1, Math.round(1 * scale));

  const titleSize = 26 * scale;
  const titleSpacing = 2.2 * scale;
  const titleLineHeight = titleSize * 1.18;

  const materialSize = 11 * scale;
  const materialSpacing = 2.6 * scale;

  const dimensionsSize = 10 * scale;
  const dimensionsSpacing = 2.0 * scale;

  // Breathing-room gaps — generous, museum-like, not crowded.
  const gapTopRuleToTitle = 22 * scale;
  const gapTitleToMaterial = 14 * scale;
  const gapMaterialToDimensions = 8 * scale;
  const gapDimensionsToBottomRule = 22 * scale;

  // Rule colour — drops to opacity 0.4 (down from 0.7) so the hairlines
  // read as quiet structure, not as bold dividers. Sealing, not
  // partitioning.
  const ruleOpacity = 0.4;

  return (
    <View style={styles.inventoryCard}>
      {/* Top hairline rule — opens the placard. */}
      <View
        style={{
          width: ruleW,
          height: ruleH,
          backgroundColor: preset.ink.secondary,
          opacity: ruleOpacity,
          marginBottom: gapTopRuleToTitle,
        }}
      />

      {/* LINE 1 — Frame name. Display, mixed case. The identity line. */}
      <Text
        style={[
          styles.inventoryTitle,
          {
            color: preset.ink.primary,
            fontSize: titleSize,
            letterSpacing: titleSpacing,
            lineHeight: titleLineHeight,
          },
        ]}
        numberOfLines={1}
      >
        {name}
      </Text>

      {/* LINE 2 — Material. Small caps, classification tier. */}
      {material.length > 0 ? (
        <Text
          style={[
            styles.inventoryMaterial,
            {
              color: preset.ink.secondary,
              fontSize: materialSize,
              letterSpacing: materialSpacing,
              marginTop: gapTitleToMaterial,
            },
          ]}
          numberOfLines={1}
        >
          {material}
        </Text>
      ) : null}

      {/* LINE 3 — Dimensions in imperial + metric. Auction-catalogue
          convention; smallest tier, secondary ink with slight opacity
          drop so the line reads as quiet measurement. */}
      {dimensions.length > 0 ? (
        <Text
          style={[
            styles.inventoryDimensions,
            {
              color: preset.ink.secondary,
              fontSize: dimensionsSize,
              letterSpacing: dimensionsSpacing,
              marginTop: gapMaterialToDimensions,
              opacity: 0.78,
            },
          ]}
          numberOfLines={1}
        >
          {dimensions}
        </Text>
      ) : null}

      {/* Bottom hairline rule — closes the placard, quiet symmetry. */}
      <View
        style={{
          width: ruleW,
          height: ruleH,
          backgroundColor: preset.ink.secondary,
          opacity: ruleOpacity,
          marginTop: gapDimensionsToBottomRule,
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
  inventoryMaterial: {
    fontFamily: Fonts.bodyMedium,
    textAlign: "center",
    textTransform: "uppercase",
  },
  inventoryDimensions: {
    fontFamily: Fonts.body,
    textAlign: "center",
    textTransform: "uppercase",
  },
});

export default memo(InventoryCard);
