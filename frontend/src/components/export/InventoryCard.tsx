import React from "react";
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
 * InventoryCard — Phase E3 gallery placard.
 *
 * A quiet editorial card: hairline rule at top, archetype name as the
 * display line, material · print size as the sub-line. Designed to
 * read as a real gallery placard, not a UI badge — short lines,
 * generous letter-spacing, restrained ink. Uses preset.ink so it
 * integrates visually with each presentation mode (Charcoal Studio
 * renders the card in off-white ink on the dark canvas; light modes
 * render in deep ink on the warm canvas).
 *
 * The same component renders in BOTH the on-screen preview (at
 * preview scale ~0.45) and the exported PNG (at full 1× scale). This
 * guarantees the user sees exactly what gets shared.
 *
 * Extracted from /app/frontend/app/export.tsx during the modular
 * cleanup — pure architecture move, no visual change.
 */
type InventoryCardProps = {
  preset: ExportPreset;
  frame: ExportSnapshot["frame"];
  size: ExportSnapshot["size"];
  /** Linear scale applied to every typographic value so the same
   *  layout serves both the preview (≈0.45) and export (1.0) sizes. */
  scale: number;
};

export default function InventoryCard({ preset, frame, size, scale }: InventoryCardProps) {
  // ── Content lines ─────────────────────────────────────────────────
  // Archetype — fall back to `frame.name` if `archetype` is missing.
  const archetype = ((frame as any).archetype || frame.name || "").toString().toUpperCase();
  // Material — humanized from backend slug; appended with size.
  const material = humanizeMaterial((frame as any).material as string | undefined);
  const sizeLabel = size.label || `${size.width} × ${size.height}`;
  const subline = [material, sizeLabel].filter(Boolean).join("  ·  ");

  // ── Typography scales ─────────────────────────────────────────────
  // Tuned for the Phase E4 enlarged card region (now 20% of the
  // canvas height ≈ 216pt at @1×, vs the previous 140pt). Title lands
  // at ~52pt @1× with generous tracking so the placard reads as a
  // gallery label rather than a UI badge.
  const ruleW = 86 * scale;
  const ruleH = Math.max(1, Math.round(1.6 * scale));
  const ruleGap = 22 * scale;
  const titleSize = 52 * scale;
  const titleSpacing = 6.0 * scale;
  const sublineSize = 23 * scale;
  const sublineSpacing = 3.4 * scale;
  const titleSublineGap = 14 * scale;

  return (
    <View style={styles.inventoryCard}>
      {/* Top hairline rule — gallery-placard convention */}
      <View
        style={{
          width: ruleW,
          height: ruleH,
          backgroundColor: preset.ink.secondary,
          opacity: 0.7,
          marginBottom: ruleGap,
        }}
      />
      <Text
        style={[
          styles.inventoryTitle,
          {
            color: preset.ink.primary,
            fontSize: titleSize,
            letterSpacing: titleSpacing,
            lineHeight: titleSize * 1.05,
          },
        ]}
        numberOfLines={1}
      >
        {archetype}
      </Text>
      {subline.length > 0 ? (
        <Text
          style={[
            styles.inventorySubline,
            {
              color: preset.ink.secondary,
              fontSize: sublineSize,
              letterSpacing: sublineSpacing,
              marginTop: titleSublineGap,
            },
          ]}
          numberOfLines={1}
        >
          {subline}
        </Text>
      ) : null}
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
  },
  inventorySubline: {
    fontFamily: Fonts.bodyMedium,
    textAlign: "center",
    textTransform: "uppercase",
  },
});
