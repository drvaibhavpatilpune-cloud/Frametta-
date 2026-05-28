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
 * Two adaptive layouts:
 *
 *  (A) DEFAULT — no editorial metadata → IDENTICAL to the previous
 *      Phase G layout (zero regression).
 *
 *        ─── hairline ───
 *
 *        Scandinavian Oak              ← display italic, primary
 *        NATURAL OAK                   ← small caps, secondary
 *        8 × 10 in  ·  20.3 × 25.4 cm  ← small caps, secondary muted
 *
 *        ─── hairline ───
 *
 *  (B) EDITORIAL — title and/or year/edition present → exhibition-
 *      label hierarchy. The title becomes the primary line; the frame
 *      name demotes to the inventory tier so the spec lines (material
 *      / dimensions) keep their existing tier. Collection, when set,
 *      becomes a quiet italic footer line below the dimensions.
 *
 *        ─── hairline ───
 *
 *        Light Falling on Eastern Slopes   ← display italic, primary
 *        2024  ·  12 / 100                 ← small caps secondary
 *        SCANDINAVIAN OAK · NATURAL OAK    ← small caps inventory line
 *        8 × 10 in  ·  20.3 × 25.4 cm      ← small caps secondary muted
 *        Carpathian Studies                ← italic body footer (opt.)
 *
 *        ─── hairline ───
 *
 * Visual rules followed:
 *   • Title styled like an editorial book title — display italic, mixed
 *     case, restrained letter-spacing. Never oversized. The composition
 *     remains hero; the placard is a quiet curator's hand.
 *   • The Phase H hairline rules (top + bottom, opacity 0.4) preserved
 *     as the placard's structural seal.
 *   • Spacing tightens (22/14/8/22 → 14/10/8/8/8/14) when more lines
 *     are present so the placard stays inside the existing card budget
 *     without growing into the artwork's safe area.
 *   • Every text colour comes from preset.ink so the placard adapts
 *     coherently across Gallery White, Warm Paper, Charcoal Studio,
 *     and Collector Neutral WITHOUT changing the editorial language.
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

  // ── Editorial metadata (P1) ──────────────────────────────────────
  const meta = normalizePlacardMetadata(metadata);
  const editorial = hasEditorialHeader(meta);
  const yearEdition = formatYearEdition(meta);

  // ── Typography scales ────────────────────────────────────────────
  // Default tier (no editorial metadata) — unchanged from Phase G.
  // Editorial tier — title takes the primary slot at 22pt (slightly
  //   smaller than the legacy 26pt frame-name so the placard does
  //   not visually compete with the artwork), frame name demotes to
  //   12pt small caps, year/edition is 11pt small caps secondary.
  const ruleW = 84 * scale;
  const ruleH = Math.max(1, Math.round(1 * scale));

  // Title (editorial tier) — display italic, restrained.
  const titleSize = 22 * scale;
  const titleSpacing = 1.6 * scale;
  const titleLineHeight = titleSize * 1.18;

  // Year · edition (editorial tier) — small caps secondary.
  const yearEditionSize = 10 * scale;
  const yearEditionSpacing = 2.2 * scale;

  // Frame name — primary line in DEFAULT layout (26pt), inventory line
  //   in EDITORIAL layout (12pt small caps).
  const nameDefaultSize = 26 * scale;
  const nameDefaultSpacing = 2.2 * scale;
  const nameDefaultLineHeight = nameDefaultSize * 1.18;
  const nameEditorialSize = 11 * scale;
  const nameEditorialSpacing = 2.6 * scale;

  const materialSize = 11 * scale;
  const materialSpacing = 2.6 * scale;

  const dimensionsSize = 10 * scale;
  const dimensionsSpacing = 2.0 * scale;

  // Collection footer (editorial tier only) — quiet italic.
  const collectionSize = 11 * scale;
  const collectionLineHeight = collectionSize * 1.2;

  // Breathing-room gaps — generous default; tighter in editorial mode
  // so the additional lines fit within the existing card budget.
  const gapTopRuleToFirst = (editorial ? 16 : 22) * scale;
  const gapTitleToYearEdition = 8 * scale;
  const gapToInventory = 10 * scale;
  const gapNameToMaterial = (editorial ? 6 : 14) * scale;
  const gapMaterialToDimensions = (editorial ? 6 : 8) * scale;
  const gapDimensionsToCollection = 10 * scale;
  const gapLastToBottomRule = (editorial ? 16 : 22) * scale;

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
          marginBottom: gapTopRuleToFirst,
        }}
      />

      {/* ─── EDITORIAL TIER (title + optional year/edition) ─────── */}
      {editorial ? (
        <>
          {meta.title ? (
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
              numberOfLines={2}
            >
              {meta.title}
            </Text>
          ) : null}

          {yearEdition ? (
            <Text
              style={[
                styles.inventorySmallCaps,
                {
                  color: preset.ink.secondary,
                  fontSize: yearEditionSize,
                  letterSpacing: yearEditionSpacing,
                  marginTop: meta.title ? gapTitleToYearEdition : 0,
                  opacity: 0.9,
                },
              ]}
              numberOfLines={1}
            >
              {yearEdition}
            </Text>
          ) : null}

          {/* Frame name — demoted to inventory line. */}
          {name.length > 0 ? (
            <Text
              style={[
                styles.inventorySmallCaps,
                {
                  color: preset.ink.secondary,
                  fontSize: nameEditorialSize,
                  letterSpacing: nameEditorialSpacing,
                  marginTop: gapToInventory,
                },
              ]}
              numberOfLines={1}
            >
              {name}
            </Text>
          ) : null}
        </>
      ) : (
        // ─── DEFAULT TIER — frame name as primary identity line ──
        name.length > 0 ? (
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
        ) : null
      )}

      {/* Material — small caps. */}
      {material.length > 0 ? (
        <Text
          style={[
            styles.inventorySmallCaps,
            {
              color: preset.ink.secondary,
              fontSize: materialSize,
              letterSpacing: materialSpacing,
              marginTop: gapNameToMaterial,
            },
          ]}
          numberOfLines={1}
        >
          {material}
        </Text>
      ) : null}

      {/* Dimensions — small caps, secondary muted. */}
      {dimensions.length > 0 ? (
        <Text
          style={[
            styles.inventorySmallCaps,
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

      {/* Collection — quiet italic footer (editorial only). */}
      {meta.collection ? (
        <Text
          style={[
            styles.inventoryCollection,
            {
              color: preset.ink.secondary,
              fontSize: collectionSize,
              lineHeight: collectionLineHeight,
              marginTop: gapDimensionsToCollection,
              opacity: 0.7,
            },
          ]}
          numberOfLines={1}
        >
          {meta.collection}
        </Text>
      ) : null}

      {/* Bottom hairline rule — closes the placard. */}
      <View
        style={{
          width: ruleW,
          height: ruleH,
          backgroundColor: preset.ink.secondary,
          opacity: ruleOpacity,
          marginTop: gapLastToBottomRule,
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
