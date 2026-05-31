/**
 * kitFormatting — shared text-formatting helpers for the
 * Artwork Presentation Kit. Centralises the conventions used
 * across the three layouts (Collector Card, Exhibition Label,
 * Artwork Information Sheet) so the typographic voice stays
 * consistent regardless of which layout is being exported.
 *
 * Editorial conventions (museum / collector style):
 *   • Artist name → SMALL CAPS, letter-spaced.
 *   • Title → italic display, sentence case as entered.
 *   • Year / medium / dimensions → small caps, dot-separated
 *     when packed onto a single line.
 *   • Frame / material → sentence case, secondary ink.
 *
 * Dimensions formatter uses the same string convention as the
 * existing SideMetadata component so the Collector Card and the
 * Presentation Kit don't disagree about "is it × or x, in or in.,
 * which order".
 */

import type { PlacardMetadata } from "@/src/lib/placardMetadata";
import type { FrameOption, SizePreset } from "@/src/lib/api";

export type KitProjectSnapshot = {
  metadata: PlacardMetadata;
  frame: FrameOption;
  size: SizePreset;
  photoUri: string;
  photoAspect: number;
};

/** Format a SizePreset as the museum-card dimensions string.
 *  Mirrors the convention used by SideMetadata ("20.3 \u00d7 25.4 cm")
 *  but converts to inches when the preset's `unit` field requests it. */
export function formatDimensions(size: SizePreset): string {
  if (!size) return "";
  const w = size.width;
  const h = size.height;
  if (!w || !h) return size.label ?? "";
  const unit = size.unit === "cm" ? "cm" : "in";
  // Inch values are already integers / clean halves; cm values get one
  // decimal as is the museum-card convention.
  const fmt = (n: number) =>
    unit === "cm" ? n.toFixed(1).replace(/\.0$/, "") : `${n}`;
  return `${fmt(w)} \u00d7 ${fmt(h)} ${unit}`;
}

/** Compose the medium / material line.
 *  Preference order: user-entered medium (future field) → frame.material
 *  → frame.name fallback. Returns a single string ready for rendering.
 *
 *  Editorial polish — frame catalogue stores material as a
 *  machine-friendly slug ("dark-walnut", "matte-aluminum"). The
 *  presentation kit needs editorial title-case ("Dark Walnut",
 *  "Matte Aluminum") because it sits next to italic display type
 *  on a museum-style card. We do the conversion HERE so the change
 *  is single-point and doesn't leak into the rest of the app's
 *  data layer. */
export function formatMaterial(frame: FrameOption): string {
  if (!frame) return "";
  const raw = frame.material || frame.name || "";
  // Title-case + strip slug hyphens. Idempotent against already-
  // editorial strings ("Matte Aluminum" → "Matte Aluminum").
  return raw
    .replace(/[-_]+/g, " ")
    .split(/\s+/)
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : ""))
    .join(" ")
    .trim();
}

/** Title fallback used when no editorial title has been entered.
 *  Returns null (not undefined) so callers can branch with explicit
 *  truthiness checks. */
export function effectiveTitle(meta: PlacardMetadata): string | null {
  return meta?.title?.trim() || null;
}

/** Artist fallback. Same pattern as effectiveTitle. */
export function effectiveArtist(meta: PlacardMetadata): string | null {
  return meta?.artistName?.trim() || null;
}

/** Year fallback. */
export function effectiveYear(meta: PlacardMetadata): string | null {
  return meta?.year?.trim() || null;
}

/** Hairline divider character for packed inline metadata. Uses the
 *  middle-dot (U+00B7) with breathing space so the editorial voice
 *  stays restrained vs. the busier interpunct-plus-space style. */
export const META_SEPARATOR = " \u00b7 ";

/** Pack zero-or-more meta fragments into a single line, dropping any
 *  empty / null fragments before joining. Returns an empty string
 *  when nothing survives so callers can skip rendering. */
export function packMetaLine(...fragments: Array<string | null | undefined>): string {
  return fragments
    .map((s) => (s ? s.trim() : ""))
    .filter((s) => s.length > 0)
    .join(META_SEPARATOR);
}
