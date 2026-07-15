/**
 * useSkiaShaders — shader tuning constants + palette resolvers
 * ─────────────────────────────────────────────────────────────────
 * Sprint 2026-07-15 extraction. This module houses the entire
 * "shader vocabulary" that used to live inline at the top of
 * `SkiaTemplateCanvas.tsx`:
 *
 *   • Inner/outer/contact/mat-lip drop-shadow tuning knobs.
 *   • Palette-aware mat-bevel colour resolver + template-id sets.
 *   • Moulding highlight / shadow edge accent colours (used by
 *     the specular inner light lip and satin-lacquer overlays).
 *   • Ambient gradient / glass glare alpha constants.
 *   • Fallback plaster gradient stops (used when the room bitmap
 *     is still resolving).
 *   • The `darkenMatColor` helper that generates the strict-symmetric
 *     "mat backing rect" tone from the user's mat pick.
 *
 * These are the tuning parameters the eye actually sees; they used
 * to be a chattering block of 100+ lines above the render function.
 * The JSX render tree in the parent still owns the ACTUAL Skia
 * shader components (`<LinearGradient>`, `<Turbulence>`, `<Shadow>`),
 * because their order + nesting is what produces the byte-identical
 * lacquer / satin / cotton texture the user has verified.
 *
 * Only the numbers move here — the pixel output is unchanged.
 */
import { useMemo } from "react";

/** ── DROP SHADOW STACKS ─────────────────────────────────────── */

/** Inner ambient shadow along the moulding's INSIDE edges — deepens
 *  the mat-board well so the rebate reads as physically sunken behind
 *  the frame moulding (user directive 2026-06-13-i). Symmetric ambient
 *  sink so the mat has visible depth regardless of light direction. */
export const INNER_SHADOW = { blur: 6, color: "rgba(0,0,0,0.5)" };

/** Outer ambient drop shadow — soft, wide cast simulating an overhead
 *  gallery spotlight bleeding the frame onto the wall.
 *  Sprint 2026-07-09-k HARD-CONTRAST OVERRIDE: heavier offsets +
 *  deeper blur push the frame off the wall visibly on mobile
 *  viewports — reads as a heavy real-world gallery frame hung under
 *  strong overhead spots, not a decal. */
export const OUTER_CONTACT = {
  dx: 12,
  dy: 24,
  blur: 30,
  color: "rgba(0,0,0,0.50)",
};

/** Tight contact shadow — short blur right under the moulding that
 *  grounds the frame to the wall (kills the "floating sticker" look).
 *  Alpha 0.55 so the grounding line reads sharp. */
export const CONTACT_SHADOW = {
  dx: 1,
  dy: 2,
  blur: 3,
  color: "rgba(0,0,0,0.55)",
};

/** DIRECTIONAL MAT-LIP SHADOW — cast BY the frame's inner lip ONTO
 *  the mat board (sprint 2026-07-04). Simulates the overhead gallery-
 *  light beam clipping the frame's inside rebate — the mat-lip's
 *  shadow is what sells the rebate depth to the eye. Distinct from
 *  `INNER_SHADOW` (symmetric ambient); this one is directional so
 *  the same light source that generated the outer wall cast also
 *  generates a consistent inside-lip cast on the mat. Runs even in
 *  frameless-donor mode because it lives ENTIRELY within the donor's
 *  opening — no risk of double-shadowing the room. */
export const MAT_LIP_SHADOW = {
  dx: 1,
  dy: 2,
  blur: 3,
  color: "rgba(0,0,0,0.55)",
};

/** Artwork sunken-mount shadow — tight 2 px inner shadow around the
 *  artwork bounds so the print reads as physically dropped into the
 *  mat board rebate, not pasted onto it. */
export const ART_INSET_SHADOW = { blur: 2, color: "rgba(0,0,0,0.15)" };

/** ── MAT BEVEL ACCENT LINE (sprint 2026-07-04) ─────────────── */

/** A crisp 1.2 px stroke drawn along the innermost perimeter of the
 *  artwork rect. Simulates the 45° angled cut of a real museum mat
 *  board where the exposed bevel catches the overhead gallery light. */
export const MAT_BEVEL_STROKE = 1.2;
export const MAT_BEVEL_COLOR_DEFAULT = "rgba(255,253,245,0.85)";
export const MAT_BEVEL_COLOR_WARM = "rgba(255,252,240,0.90)";
export const MAT_BEVEL_COLOR_COOL = "rgba(245,247,250,0.85)";

/** ── PALETTE-AWARE ROOM CLASSIFICATION ───────────────────────
 *
 * Sprint 2026-07-04 palette selector. Warm/classic/gold rooms
 * (e.g. gold-frame gallery spotlights) should get an elegant ivory
 * bevel; modern raw / brutalist rooms should get a cool clinical
 * white. Any template outside those two buckets falls back to the
 * neutral off-white default so nothing regresses.
 *
 * Selection strategy (first match wins):
 *   1. Explicit template-id membership in `WARM_TEMPLATE_IDS` or
 *      `COOL_TEMPLATE_IDS` — hand-curated for the flagship rooms
 *      the user calls out by name.
 *   2. Template style hint (`style` field on the manifest) — a
 *      broader safety net so future rooms tagged "classic" or
 *      "brutalist" pick up the correct palette automatically
 *      without needing to be listed in the ID sets above.
 *   3. Fallback to the neutral default.
 */
export const WARM_TEMPLATE_IDS = new Set<string>([
  "gallery-spotlight-gold-frame",
  "rose-gold-luxury-runway",
  "walnut-foyer-lounge",
  "marble-fireplace-penthouse",
  "boutique-fluted-lounge",
  "pink-floral-boutique-lobby",
  "classical-grand-museum-hall",
  "japandi-entryway-console",
  "japandi-platform-bedroom",
  "aged-plaster-textured-wall",
  "venetian-plaster-nook",
  "arched-plaster-nook",
  "modern-executive-lounge-nook",
  "beige-sofa-gallery-wall",
]);

export const COOL_TEMPLATE_IDS = new Set<string>([
  "brutalist-pillar-hall",
  "brutalist-dark-gallery",
  "concrete-loft-gallery",
  "modern-pillars-gallery",
  "minimalist-entryway-gallery",
  "high-ceiling-minimal-studio",
  "midnight-bedroom-studio",
  "modern-gallery-flagship",
  "gallery-canvas-floater",
  "charcoal-slat-executive-suite",
  "organic-wood-slat-spa",
]);

export function resolveMatBevelColor(
  templateId?: string | null,
  templateStyle?: string | null,
): string {
  if (templateId) {
    if (WARM_TEMPLATE_IDS.has(templateId)) return MAT_BEVEL_COLOR_WARM;
    if (COOL_TEMPLATE_IDS.has(templateId)) return MAT_BEVEL_COLOR_COOL;
  }
  if (templateStyle) {
    const s = templateStyle.toLowerCase();
    if (
      s.includes("classic") ||
      s.includes("gold") ||
      s.includes("warm") ||
      s.includes("japandi") ||
      s.includes("baroque")
    ) {
      return MAT_BEVEL_COLOR_WARM;
    }
    if (
      s.includes("brutalist") ||
      s.includes("industrial") ||
      s.includes("minimal") ||
      s.includes("clinic") ||
      s.includes("concrete")
    ) {
      return MAT_BEVEL_COLOR_COOL;
    }
  }
  return MAT_BEVEL_COLOR_DEFAULT;
}

/** ── EDGE HIGHLIGHTS + GLASS GLARE ──────────────────────────── */
export const EDGE_HIGHLIGHT_OPACITY = 0.12;
export const AMBIENT_GRADIENT_OPACITY = 0.18; // multiply layer alpha
export const GLASS_GLARE_MAX_ALPHA = 0.02;

/** 3D moulding bevel — top/left catch light, bottom/right go dark. */
export const MOULDING_HIGHLIGHT = "rgba(255,250,235,0.55)"; // warm-white accent
export const MOULDING_SHADOW_EDGE = "rgba(0,0,0,0.35)"; // shadowed inner facets

/** ── FALLBACK PLASTER GRADIENT ──────────────────────────────
 *
 * Sprint 2026-07-09-c — asset-load fallback backdrop (BUGFIX).
 * Previous colours were dark charcoal (#2C2A28 → #111011) which
 * read as an empty "dark void" whenever the room photo was
 * transiently unavailable. Museum gallery walls are LIGHT, not dark;
 * swapping to a warm plaster gradient means that even if
 * `templateImage` blinks null during a state change the canvas
 * still telegraphs "gallery wall behind artwork" instead of
 * "renderer crashed".
 */
export const FALLBACK_TOP = "#EEE7D6"; // warm cream, top-lit
export const FALLBACK_BOTTOM = "#E4DBC9"; // soft plaster, floor shadow

/**
 * CAMERA_ZOOM — RETIRED 2026-07-09-e hotfix. Kept here at 1.0 as a
 * documentation anchor; future zoom logic (if needed) must be
 * driven per-template via the destQuad manifest, not by a global
 * canvas transform.
 */
export const CAMERA_ZOOM = 1.0;

/** ── MAT DARKENER HELPER ───────────────────────────────────── */

/**
 * darkenMatColor — sprint 2026-06-22-iv helper.
 *
 * Multiplies the RGB channels of a hex / rgb / rgba colour by
 * `factor` (default 0.78 → ~22% darker) to produce a backing tone
 * for the strict-symmetric mat policy. Alpha is preserved; values
 * are clamped to 0..255. Falls back to a neutral charcoal when the
 * input cannot be parsed (defensive default — never crash the canvas).
 */
export const darkenMatColor = (input: string, factor: number = 0.78): string => {
  if (!input) return "rgba(50,48,44,1)";
  const s = input.trim();
  // hex (#rgb or #rrggbb)
  const hexMatch = s.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hexMatch) {
    const hex = hexMatch[1];
    const full =
      hex.length === 3
        ? hex.split("").map((c) => c + c).join("")
        : hex;
    const r = parseInt(full.slice(0, 2), 16);
    const g = parseInt(full.slice(2, 4), 16);
    const b = parseInt(full.slice(4, 6), 16);
    const rr = Math.max(0, Math.min(255, Math.round(r * factor)));
    const gg = Math.max(0, Math.min(255, Math.round(g * factor)));
    const bb = Math.max(0, Math.min(255, Math.round(b * factor)));
    return `rgb(${rr},${gg},${bb})`;
  }
  // rgb()/rgba()
  const rgbMatch = s.match(
    /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)$/i,
  );
  if (rgbMatch) {
    const r = parseInt(rgbMatch[1], 10);
    const g = parseInt(rgbMatch[2], 10);
    const b = parseInt(rgbMatch[3], 10);
    const a = rgbMatch[4] !== undefined ? parseFloat(rgbMatch[4]) : 1;
    const rr = Math.max(0, Math.min(255, Math.round(r * factor)));
    const gg = Math.max(0, Math.min(255, Math.round(g * factor)));
    const bb = Math.max(0, Math.min(255, Math.round(b * factor)));
    return `rgba(${rr},${gg},${bb},${a})`;
  }
  return "rgba(50,48,44,1)";
};

/** ── SHADER HOOK ─────────────────────────────────────────────
 *
 * Very small hook — returns the two derived values consumers care
 * about (`matBevelColor`, `shadowScale`). All the constants above
 * are re-exported for direct import when the JSX render tree needs
 * to reference them literally (order in the tree matters for the
 * 3D realism, so we don't hide them behind an opaque object).
 */

export interface UseSkiaShadersInput {
  templateId?: string | null;
  templateStyle?: string | null;
  wallScale: number;
}

export interface UseSkiaShadersResult {
  /** Palette-aware bevel colour for the mat-board bevel accent line. */
  matBevelColor: string;
  /** Clamped [0.5, 2] multiplier applied to every shadow stack so
   *  drop / contact / ambient shadows visually track wallScale. */
  shadowScale: number;
}

export function useSkiaShaders(
  input: UseSkiaShadersInput,
): UseSkiaShadersResult {
  const { templateId, templateStyle, wallScale } = input;
  const matBevelColor = useMemo(
    () => resolveMatBevelColor(templateId, templateStyle),
    [templateId, templateStyle],
  );
  const shadowScale = useMemo(
    () => Math.min(2, Math.max(0.5, wallScale)),
    [wallScale],
  );
  return { matBevelColor, shadowScale };
}
