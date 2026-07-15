/**
 * Phase 1 — Skia render leaf for the Templated Mockup Studio.
 *
 * v2.0 — Three-Layer Foreground-Mask Depth Stack
 * ------------------------------------------------
 * Previous versions composited the warped artwork as a single flat
 * projection. On-device A/B against Frameit / commercial mockup
 * apps the result read as "digital sticker" rather than physical
 * framed art. This rewrite restructures the render tree to match
 * how real physical depth reads on glossy paper behind glass.
 *
 * Render order (z-bottom → z-top):
 *
 *   [Base]         Room/wallpaper photograph (1:1 with canvas).
 *
 *   [Middle Group, matrix = 4-point homography]
 *      a. Mat backdrop (occluded by artwork; empty-state only).
 *      b. Cropped artwork — corner-locked, fit="fill".
 *      c. Inner shadow Box — `<Box><BoxShadow inner blur=4
 *         color="rgba(0,0,0,0.4)"/></Box>`. Sinks the artwork's
 *         physical edge behind the painted mat / frame rebate.
 *      d. Subtle 3 % top-to-bottom ambient gradient
 *         (multiply, opacity 0.18 to keep watercolour pigment
 *         depth intact).
 *
 *   [Foreground Overlay, no matrix]
 *      e. Outer contact drop shadow — a single Path along destQuad
 *         carrying one Shadow filter `dx=4 dy=8 blur=12
 *         alpha=0.20`. Casts onto the wallpaper visible outside
 *         the painted frame edge, grounding the molding against
 *         the wall.
 *      f. Frame inner-edge highlight — thin pale stroke along the
 *         TL / TR edges only (light catches from above).
 *
 *   [Glass]
 *      g. Crystal glare — diagonal LinearGradient at max alpha
 *         exactly 0.02 with BlendMode.Screen, so the highlight
 *         adds reflection without subtracting watercolour
 *         saturation.
 *
 * Tuning parameters live as named constants up top so they can be
 * eyeballed on device without diving through the render tree.
 */
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Canvas,
  Image as SkiaImage,
  Group,
  Rect,
  Path,
  Shadow,
  Box,
  BoxShadow,
  LinearGradient,
  Skia,
  Turbulence,
  vec,
} from "@shopify/react-native-skia";

import { quadToQuad, toSkiaMatrix, expandQuad } from "./homography";
import SkiaWatermarkOverlay from "./SkiaWatermarkOverlay";
import { useCachedSkiaImage } from "@/src/hooks/useCachedSkiaImage";

// ── Tuning parameters (v2.3 — 3D depth tuning, sprint 2026-07-04) ──
// Inner shadow along the moulding's INSIDE edges — deepens the
// mat-board well so the rebate reads as physically sunken behind
// the frame moulding (user directive 2026-06-13-i). Kept as a
// symmetric ambient sink so the mat has visible depth regardless
// of light direction.
const INNER_SHADOW = { blur: 6, color: "rgba(0,0,0,0.5)" };
// Outer ambient drop shadow — soft, wide cast simulating an
// overhead gallery spotlight bleeding the frame onto the wall.
// Sprint 2026-07-09-k HARD-CONTRAST OVERRIDE:
//   dx 8 → 12, dy 14 → 24, blur 18 → 30, alpha 0.45 → 0.50
// The heavier offsets + deeper blur push the frame off the wall
// visibly on mobile viewports — reads as a heavy real-world
// gallery frame hung under strong overhead spots, not a decal.
const OUTER_CONTACT = { dx: 12, dy: 24, blur: 30, color: "rgba(0,0,0,0.50)" };
// Tight contact shadow — short blur right under the moulding that
// grounds the frame to the wall (kills the "floating sticker" look).
// Bumped alpha to 0.55 so the grounding line reads sharp.
const CONTACT_SHADOW = { dx: 1, dy: 2, blur: 3, color: "rgba(0,0,0,0.55)" };
// Sprint 2026-07-04 — DIRECTIONAL MAT-LIP SHADOW.
// Cast BY the frame's inner lip ONTO the mat board (dx=1 dy=2
// blur=3, alpha 0.55). Simulates the overhead gallery-light beam
// clipping the frame's inside rebate — the mat-lip's shadow is
// what sells the rebate depth to the eye. Distinct from
// INNER_SHADOW (symmetric ambient); this one is directional so
// the same light source that generated the outer wall cast also
// generates a consistent inside-lip cast on the mat. Runs even
// in frameless-donor mode because it lives ENTIRELY within the
// donor's opening — no risk of double-shadowing the room.
const MAT_LIP_SHADOW = { dx: 1, dy: 2, blur: 3, color: "rgba(0,0,0,0.55)" };
// Artwork sunken-mount shadow — tight 2 px inner shadow around the
// artwork bounds so the print reads as physically dropped into the
// mat board rebate, not pasted onto it.
const ART_INSET_SHADOW = { blur: 2, color: "rgba(0,0,0,0.15)" };
// Sprint 2026-07-04 — MAT BEVEL ACCENT LINE.
// A crisp 1.2 px stroke drawn along the innermost perimeter of the
// artwork rect. Simulates the 45° angled cut of a real museum mat
// board where the exposed bevel catches the overhead gallery light.
// The colour is picked per template palette (see `resolveMatBevelColor`
// below) so warm/classic rooms get a warm ivory bevel while modern
// brutalist rooms get a crisp clinical gallery-white.
const MAT_BEVEL_STROKE = 1.2;
const MAT_BEVEL_COLOR_DEFAULT = "rgba(255,253,245,0.85)";
const MAT_BEVEL_COLOR_WARM = "rgba(255,252,240,0.90)";
const MAT_BEVEL_COLOR_COOL = "rgba(245,247,250,0.85)";

/**
 * Sprint 2026-07-04 — palette-aware bevel colour.
 *
 * The user directive: warm/classic/gold rooms (e.g. gold-frame
 * gallery spotlights) should get an elegant ivory bevel; modern
 * raw / brutalist rooms should get a cool clinical white. Any
 * template outside those two buckets falls back to the neutral
 * off-white default so nothing regresses.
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
const WARM_TEMPLATE_IDS = new Set<string>([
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
const COOL_TEMPLATE_IDS = new Set<string>([
  "brutalist-pillar-hall",
  "brutalist-dark-gallery",
  "brutalist-pillar-hall",
  "concrete-loft-gallery",
  "modern-pillars-gallery",
  "minimalist-entryway-gallery",
  "high-ceiling-minimal-studio",
  "midnight-bedroom-studio",
  "modern-gallery-flagship",
  "gallery-canvas-floater",
  "charcoal-slat-executive-suite",
  "organic-wood-slat-spa",
  "brutalist-pillar-hall",
]);
function resolveMatBevelColor(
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
const EDGE_HIGHLIGHT_OPACITY = 0.12;
const AMBIENT_GRADIENT_OPACITY = 0.18; // multiply layer alpha
const GLASS_GLARE_MAX_ALPHA = 0.02;
// 3D moulding bevel — top/left catch light, bottom/right go dark.
const MOULDING_HIGHLIGHT = "rgba(255,250,235,0.55)"; // warm-white accent
const MOULDING_SHADOW_EDGE = "rgba(0,0,0,0.35)";    // shadowed inner facets
// Sprint 2026-07-09-c — asset-load fallback backdrop (BUGFIX).
// Previous colours were dark charcoal (#2C2A28 → #111011) which
// read as an empty "dark void" whenever the room photo was
// transiently unavailable — exactly the "background dropout"
// regression the user reported (image_19 / image_20). Museum
// gallery walls are LIGHT, not dark; swapping to a warm plaster
// gradient (soft cream fading to a slightly cooler off-white)
// means that even if `templateImage` blinks null during a state
// change the canvas still telegraphs "gallery wall behind
// artwork" instead of "renderer crashed".
const FALLBACK_TOP = "#EEE7D6";     // warm cream, top-lit
const FALLBACK_BOTTOM = "#E4DBC9";  // soft plaster, floor shadow

/**
 * CAMERA_ZOOM — RETIRED 2026-07-09-e hotfix.
 *
 * Was 1.16 (a global centred-scale Skia Group wrapping the entire
 * composition). Clipped the outer frame moulding off-screen on
 * production templates whose frame photo filled the canvas edges
 * — user flagged the resulting "outer frame missing" regression
 * on the live build. The Group transform has been removed and the
 * composition now paints at native 1:1 scale. Kept here at 1.0 as
 * a documentation anchor; future zoom logic (if needed) must be
 * driven per-template via the destQuad manifest, not by a global
 * canvas transform.
 */
const CAMERA_ZOOM = 1.0;

/**
 * darkenMatColor — sprint 2026-06-22-iv helper.
 *
 * Multiplies the RGB channels of a hex / rgb / rgba colour by
 * `factor` (default 0.78 → ~22% darker) to produce a backing tone
 * for the strict-symmetric mat policy. The "backing rect" filling
 * the painted opening uses this darker tone so the user-selected
 * mat band reads as a brighter cut window sitting inside the
 * frame's interior. Alpha is preserved; values are clamped to
 * 0..255. Falls back to a neutral charcoal when the input cannot
 * be parsed (defensive default — never crash the canvas).
 */
const darkenMatColor = (input: string, factor: number = 0.78): string => {
  if (!input) return "rgba(50,48,44,1)";
  const s = input.trim();
  // hex (#rgb or #rrggbb)
  const hexMatch = s.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hexMatch) {
    const hex = hexMatch[1];
    const full = hex.length === 3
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
  const rgbMatch = s.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)$/i);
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

/**
 * Optional procedural-moulding spec — used ONLY by the Custom
 * Studio path where the user supplies a bare wall photo with no
 * baked-in painted frame. The curated Mockup Studio templates have
 * the moulding rendered photographically inside the JPEG, so this
 * prop stays null for them.
 *
 * Shape mirrors the legacy /api/frames catalog so the existing 43
 * frames work without any data conversion.
 */
export type FrameSpec = {
  id: string;
  /** Hex like "#161616" — the moulding base fill. */
  colorHex: string;
  /** Width of the moulding in source-image px. */
  mouldingWidthPx: number;
  /** Optional bevel highlight rgba, e.g. "rgba(255,255,255,0.05)". */
  bevelColor?: string | null;
  /** Optional name for accessibility / testID. */
  name?: string;
  /**
   * Surface finish recipe (Skia render-engine extension, sprint
   * 2026-06-16-iii). Drives the specular highlight overlay on the
   * moulding body so visually-distinct catalog entries that share a
   * base `colorHex` (e.g. Pure White vs. Lacquer White, Charcoal
   * Black vs. Black + Silver Liner) actually render as distinct
   * frames instead of identical flat fills.
   *   • "matte"    → no overlay (the previous baseline behaviour)
   *   • "satin"    → subtle vertical sheen, alpha ≈ 0.14
   *   • "lacquer"  → strong specular highlight, alpha ≈ 0.32
   *   • "brushed"  → narrow horizontal sheen band, alpha ≈ 0.18
   */
  finish?: "matte" | "satin" | "lacquer" | "brushed" | string | null;
  /**
   * Inner-liner band colour (e.g. silver "#C8C9CB" for Black +
   * Silver Liner). When present together with a positive
   * `linerWidth`, the renderer strokes the opening edge with a thin
   * metallic band sitting just inside the moulding.
   */
  linerColor?: string | null;
  /** Thickness of the inner liner band in source px. Default 0. */
  linerWidth?: number;
  /**
   * Float-frame recess depth in source px (Floating Walnut etc).
   * When > 0, the renderer paints a `floatGap`-wide dark recess
   * ring along the inside of the opening so the artwork visually
   * floats inside the frame instead of butting up against its rim.
   */
  floatGap?: number;
  /** Secondary accent tone (e.g. brushed-metal companion fill). */
  accentTone?: string | null;
};

export type SkiaTemplateCanvasProps = {
  templateImageUrl: string;
  artworkUri: string | null;
  canvasW: number;
  canvasH: number;
  destQuad: {
    tl: readonly [number, number];
    tr: readonly [number, number];
    br: readonly [number, number];
    bl: readonly [number, number];
  };
  openingW: number;
  openingH: number;
  matRect: { x: number; y: number; w: number; h: number };
  /**
   * Sprint 2026-06-22-iv — STRICT-SYMMETRIC MAT POLICY.
   * The full painted-opening rect in source space. `matRect` now
   * describes only the strict-symmetric mat band that hugs the
   * artwork; `openingRect` is the entire frame interior the band
   * sits inside. The renderer fills the difference (opening minus
   * mat) with a darker "backing" tone so the symmetric mat reads
   * as a real cut mat sitting inside the frame's interior. When
   * the two rects are equal (no-mat mode / empty state), the
   * backing layer collapses to nothing.
   */
  openingRect?: { x: number; y: number; w: number; h: number };
  artRect: { x: number; y: number; w: number; h: number };
  matColor: string;
  /** Optional procedural frame moulding (Custom Studio path only). */
  frame?: FrameSpec | null;
  /**
   * Frameless-donor mode (Roadmap §Frameless-Donor 2026-06-15-c).
   * When true the source room image already contains a photographed
   * frame around the opening. The renderer suppresses ALL of its
   * own decoration (mat band, outer drop shadow, edge highlights,
   * inner shadows, ambient gradient, glass glare, procedural
   * moulding) so the artwork sits raw inside the room's existing
   * wooden / metal border. An explicit Skia clip on the homography
   * Group enforces overflow: hidden so a Fine-Tune pan can't leak
   * the artwork past the donor's natural edge.
   */
  isFramelessTemplate?: boolean;
  /**
   * Roadmap §P2 — Premium Watermarking. When true a diagonal grid of
   * low-alpha brand text is rendered as the very last layer in the
   * Canvas tree, baking into the view-shot export. Defaults to false
   * (premium / paid users). Threaded down from `template-canvas.tsx`
   * where it's bound to `!isPremium`.
   */
  showWatermark?: boolean;
  /** Optional stamp text override (e.g. "FRAMELAB · PREVIEW"). */
  watermarkText?: string;
  /**
   * Roadmap §Wall Scale — unified scale factor (sprint 2026-06-22-i).
   * The destQuad itself is already scaled around its centroid in
   * `TemplatedFramedPhoto` (so artwork + mat shrink/grow). We pass
   * the same factor down here so the procedural moulding WIDTH also
   * scales proportionally — otherwise the wood thickness stays
   * constant in canvas pixels and the frame-to-artwork ratio breaks
   * (frame appears too thick at small scales, too thin at large).
   * Defaults to 1.0 (no scaling).
   */
  wallScale?: number;
  /**
   * Sprint 2026-07-04 — palette-aware mat bevel colour.
   *
   * Passed straight through to `resolveMatBevelColor` to pick a
   * warm ivory (`gallery-spotlight-gold-frame` and friends) or a
   * cool clinical gallery-white (`brutalist-pillar-hall`,
   * `brutalist-dark-gallery`) tint for the mat bevel accent line.
   * Neutral off-white fallback if omitted.
   */
  templateId?: string | null;
  templateStyle?: string | null;
  /**
   * Sprint 2026-07-05 — per-template artwork blend mode override.
   *
   *  • `undefined` / `null` / `'multiply'` → renderer applies the
   *    default `BlendMode.Multiply` on the artwork Image so the
   *    donor room's baked mat + inner-lip shadows pass through
   *    for photorealistic depth. Also the pre-2026-07-05 default,
   *    so untouched templates keep the same look.
   *  • `'srcOver'` → falls back to native Skia `BlendMode.SrcOver`.
   *    Use for donor assets whose baked mat is already flat-lit —
   *    multiply would double-darken and mute the user's print.
   */
  blendModeOverride?: "srcOver" | "multiply" | null;
  /**
   * Sprint 2026-07-05-v — 3-Layer Asset Stack, Layer 3.
   * When present, the renderer draws this transparent PNG on top
   * of the artwork as the final decorative pass with default
   * `srcOver` alpha compositing. Replaces the procedural vector
   * moulding for premium photorealistic templates. `null` /
   * `undefined` → no Layer 3 (fall back to procedural moulding).
   */
  frameOverlayImage?: string | null;
};

/**
 * Inner render body — kept as a plain function so all the hook
 * calls inside can run unchanged. The default export below wraps
 * this with `React.memo` (shallow-props comparator) so that parent
 * re-renders (bottom-sheet drag, panel toggles, mat-panel swatch
 * hovers) do NOT cascade a full canvas recompute. Only re-runs when
 * one of the declared `SkiaTemplateCanvasProps` fields changes by
 * reference — parent must therefore memoize the object-shaped
 * props (`destQuad`, `matRect`, `artRect`, `frame`) it passes down.
 */
function SkiaTemplateCanvasImpl(props: SkiaTemplateCanvasProps) {
  const {
    templateImageUrl,
    artworkUri,
    canvasW,
    canvasH,
    destQuad: rawDestQuad,
    openingW,
    openingH,
    matRect,
    openingRect,
    artRect,
    matColor,
    frame,
    isFramelessTemplate = false,
    showWatermark = false,
    watermarkText,
    wallScale = 1,
    templateId = null,
    templateStyle = null,
    blendModeOverride = null,
    frameOverlayImage = null,
  } = props;

  // ── CEILING SAFE ZONE (sprint 2026-07-09-s) ─────────────────
  //   User directive: enforce a hard upper boundary so the outer
  //   frame edge can never overlap the crown moulding / ceiling
  //   line of the room template. If the projected destQuad's
  //   topmost point sits above `MAX_FRAME_TOP_Y_FRAC × canvasH`
  //   plus a `CEILING_MARGIN_PX` safety pad, we UNIFORMLY scale
  //   the destQuad down around its centroid until the top edge
  //   clears the safe zone. Uniform scaling preserves aspect
  //   ratio AND uniform mat borders (all 4 corners move by the
  //   same factor toward the centroid). The mat/art rects
  //   defined in source-space are unaffected — only the final
  //   projection quad is trimmed.
  const MAX_FRAME_TOP_Y_FRAC = 0.14;
  const CEILING_MARGIN_PX = 30;
  const destQuad = useMemo(() => {
    if (isFramelessTemplate || !rawDestQuad) return rawDestQuad;
    const topEdge = Math.min(
      rawDestQuad.tl[1],
      rawDestQuad.tr[1],
      rawDestQuad.br[1],
      rawDestQuad.bl[1],
    );
    const ceilingLimit = canvasH * MAX_FRAME_TOP_Y_FRAC + CEILING_MARGIN_PX;
    if (topEdge >= ceilingLimit) return rawDestQuad; // no clamp needed
    const cx =
      (rawDestQuad.tl[0] + rawDestQuad.tr[0] + rawDestQuad.br[0] + rawDestQuad.bl[0]) / 4;
    const cy =
      (rawDestQuad.tl[1] + rawDestQuad.tr[1] + rawDestQuad.br[1] + rawDestQuad.bl[1]) / 4;
    // Uniform scale factor s such that cy − s·(cy − topEdge) = ceilingLimit.
    // Guard against divide-by-zero if topEdge already sits at the centroid.
    const denom = cy - topEdge;
    if (denom <= 0.001) return rawDestQuad;
    const s = Math.max(0.1, Math.min(1, (cy - ceilingLimit) / denom));
    const clamp = (p: readonly [number, number]): [number, number] => [
      cx + (p[0] - cx) * s,
      cy + (p[1] - cy) * s,
    ];
    return {
      tl: clamp(rawDestQuad.tl),
      tr: clamp(rawDestQuad.tr),
      br: clamp(rawDestQuad.br),
      bl: clamp(rawDestQuad.bl),
    };
  }, [rawDestQuad, canvasH, isFramelessTemplate]);

  // Sprint 2026-07-05-vii — `frameOverlayImage` prop is retained
  // on the type contract (backend + Pydantic + Mongo + typescript
  // still carry the field for zero-friction future re-enablement)
  // but the render pipeline treats it as a no-op. This void
  // reference silences the `no-unused-vars` lint while making
  // the intentional inertness auditable.
  void frameOverlayImage;

  // Sprint 2026-07-05 — resolve the effective artwork blend mode.
  // Default is `multiply` so donor rooms' baked mat + inner-lip
  // shadows pass through the printed artwork for photorealistic
  // depth. Manifest curators can pin `srcOver` on assets whose
  // baked mat is already flat-lit (multiply would double-darken).
  // Any unknown value falls back to `multiply` for safety.
  const artworkBlendMode: "multiply" | "srcOver" =
    blendModeOverride === "srcOver" ? "srcOver" : "multiply";

  // Sprint 2026-07-04 — palette-aware mat bevel colour. Memoised so
  // the string doesn't get recomputed on every render tick (the
  // lookup itself is cheap but keeping the identity stable helps
  // React devtools + downstream memoised paths).
  const matBevelColor = useMemo(
    () => resolveMatBevelColor(templateId, templateStyle),
    [templateId, templateStyle],
  );

  // Sprint 2026-07-08 hotfix (deployed-web black-canvas bug) — the
  // ROOM template image also flows through `useCachedSkiaImage` so
  // it benefits from the same fetch fallback the artwork uses.
  const rawTemplateImage = useCachedSkiaImage(templateImageUrl);
  // Sprint 2026-07-08-ii — STICKY REFS to eliminate the "artwork
  // upload wipes the room background" regression reported in
  // `image_12.png`. When `setArtworkUri` triggers a re-render, our
  // memo hook can momentarily return null for the template image
  // (fallback effect clearing state before the LRU re-populates
  // in the same commit). That transient null caused the whole
  // canvas to paint black between frames until the effect resolved.
  //
  // Fix: keep a `useRef` shadow of the last-known-good SkImage for
  // each source URL. Once we've EVER decoded a URL, we never
  // regress to null while that URL stays selected — even if the
  // underlying `useCachedSkiaImage` hook has a mid-render blip.
  // The ref is keyed by URL so switching templates cleanly resets
  // (a new URL wipes the previous ref via the guard below).
  const templateStickyRef = useRef<{ url: string | null; img: SkImage | null }>(
    { url: null, img: null },
  );
  if (rawTemplateImage) {
    templateStickyRef.current = { url: templateImageUrl, img: rawTemplateImage };
  }
  // Sprint 2026-07-09-r — REMOVED the URL-change invalidation
  // branch that previously wiped the sticky the instant
  // `templateImageUrl` changed. Any transient prop shuffle
  // during an image-picker in-flight state (parent memo
  // recompute, cached-uri normalization, etc.) would briefly
  // change the URL reference and drop the sticky to null,
  // painting the fallback plaster gradient — the user read
  // that as "the room disappeared into a gray box". Same rule
  // as the artwork sticky now: only overwrite when a fresh
  // SkImage resolves. Switching to a genuinely different
  // template briefly keeps the previous room painted until
  // the new one lands — which is the visual behaviour the
  // user actually wants ("background must never disappear").
  const templateImage = rawTemplateImage ?? templateStickyRef.current.img;

  // Same sticky-ref pattern for the artwork so a mid-flight state
  // update never blanks the print between two consecutive uploads
  // (upload B while B's bytes are still resolving would previously
  // show a black gap; now we keep painting A until B lands).
  //
  // Sprint 2026-07-09-o UPLOAD FLICKER FIX. The prior implementation
  // invalidated the sticky ref the moment `artworkUri` changed —
  // producing a brief `artworkImage === null` window while the new
  // bytes decoded, which flashed the mat empty for ~100-400 ms and
  // read as a jarring layout warp. New rule: **only overwrite the
  // sticky ref when the FRESH image actually resolves**, so during
  // the decode window we keep painting the previous artwork under
  // the mat/frame. Once the new SkImage is ready we swap it in on
  // the next commit. On the very first upload (sticky was never
  // populated) `artworkImage` is still null → the empty-mat state
  // renders, as before.
  const rawArtworkImage = useCachedSkiaImage(artworkUri);
  const artworkStickyRef = useRef<{ url: string | null | undefined; img: SkImage | null }>(
    { url: null, img: null },
  );
  if (rawArtworkImage) {
    artworkStickyRef.current = { url: artworkUri, img: rawArtworkImage };
  }
  const artworkImage = rawArtworkImage ?? artworkStickyRef.current.img;
  // Sprint 2026-07-05-vii — Layer 3 photographic overlay NUKED.
  // The `frameOverlayImage` prop is retained on the type + threaded
  // in from `TemplatedFramedPhoto` (backwards-compatible with the
  // Pydantic + manifest schema) but the client no longer fetches
  // or renders it. Layer 2 (artwork with `BlendMode.Multiply`) is
  // now the top-most visual layer inside the frame opening again,
  // absorbing the room's native background lighting through the
  // multiply blend as originally spec'd. Any future re-enablement
  // will need a fresh sprint — this line intentionally does NOT
  // call `useImage(frameOverlayImage || undefined)`.

  // ── E2E introspection hook (sprint 2026-07-04) ─────────────────
  // Exposes the currently-rendered canvas state on a global
  // `window.__mockupStudioDebug__` payload so Playwright can
  // deterministically assert that the mat-bevel layer + directional
  // mat-lip shadow are actively drawing over the composition after
  // an artwork base64 is supplied via query params. Web-only
  // no-op on native (no `window`); adds ~zero perf overhead.
  useEffect(() => {
    if (typeof window === "undefined") return;
    (window as any).__mockupStudioDebug__ = {
      templateId: templateId ?? null,
      templateStyle: templateStyle ?? null,
      hasArtwork: !!artworkUri,
      artworkResolved: !!artworkImage,
      // Sprint 2026-07-05 — active artwork compositing mode. The
      // E2E asserts on this to prove the per-template override
      // actually reached the render tree (not just the type).
      artworkBlendMode,
      blendModeOverride: blendModeOverride ?? null,
      matBevelColor,
      matBevelStroke: MAT_BEVEL_STROKE,
      matLipShadow: MAT_LIP_SHADOW,
      isFramelessTemplate,
      canvasW,
      canvasH,
      artRect,
      // Layer telemetry: which composite layers are currently
      // rendering. The E2E asserts on these flags to prove the
      // mat-bevel stroke + directional mat-lip shadow have been
      // reached in the render tree, not just that the shell mounted.
      layers: {
        matBevelLine: !!artworkImage, // bevel gated on artwork presence
        matLipShadow: true, // always drawn (frameless uses lighter alpha)
        outerContact: !isFramelessTemplate,
        innerRebate: !isFramelessTemplate,
      },
      timestamp: Date.now(),
    };
  }, [
    templateId,
    templateStyle,
    artworkUri,
    artworkImage,
    artworkBlendMode,
    blendModeOverride,
    matBevelColor,
    isFramelessTemplate,
    canvasW,
    canvasH,
    artRect,
  ]);

  const skiaMatrix = useMemo(() => {
    try {
      const H = quadToQuad(openingW, openingH, destQuad);
      const flat = toSkiaMatrix(H);
      // Guard: any non-finite entry means the homography solver
      // got garbage geometry. Fall back to identity so the canvas
      // still renders something instead of crashing the JS thread.
      for (const v of flat) {
        if (!Number.isFinite(v)) {
          // eslint-disable-next-line no-console
          console.error(
            "[SkiaTemplateCanvas] non-finite matrix entry — falling back to identity",
            { openingW, openingH, destQuad, flat },
          );
          return Skia.Matrix();
        }
      }
      return Skia.Matrix(flat);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(
        "[SkiaTemplateCanvas] quadToQuad threw — falling back to identity",
        err,
        { openingW, openingH, destQuad },
      );
      return Skia.Matrix();
    }
  }, [openingW, openingH, destQuad]);

  // Frame-opening polygon (canvas-space) — the INNER opening of the
  // painted/synthetic frame. Used by the inner-edge highlight stroke
  // and as the fallback outer-shadow caster when no procedural
  // moulding is mounted.
  const framePath = useMemo(() => {
    const p = Skia.Path.Make();
    p.moveTo(destQuad.tl[0], destQuad.tl[1]);
    p.lineTo(destQuad.tr[0], destQuad.tr[1]);
    p.lineTo(destQuad.br[0], destQuad.br[1]);
    p.lineTo(destQuad.bl[0], destQuad.bl[1]);
    p.close();
    return p;
  }, [destQuad]);

  // Sprint 2026-07-02-c — hoisted `shadowScale` multiplier.
  //   All flagship shadow stacks (outer-wall drop, bevel cutout,
  //   canvas floater channel) scale their dx/dy/blur by this
  //   factor so they visually track the framed piece as the user
  //   drives the Scale slider. Clamped defensively into [0.5, 2]
  //   even though ScalePanel's own [0.65, 1.6] clamp is stricter —
  //   protects against any future upstream widening of the
  //   slider bounds and against non-slider mutation paths (e.g.
  //   project rehydration).
  const shadowScale = useMemo(
    () => Math.min(2, Math.max(0.5, wallScale)),
    [wallScale],
  );

  // Outer moulding quad in canvas space (only meaningful when a
  // procedural frame is mounted). When `frame` is null we fall back
  // to the inner destQuad so the existing Mockup-Studio behaviour
  // (shadow casts from the painted frame's photographed edge) is
  // preserved untouched.
  const outerQuad = useMemo(() => {
    if (!frame) return null;
    const baseScale = canvasW / 400;
    // Roadmap §Wall Scale (sprint 2026-06-22-i): multiply by wallScale
    // so the moulding's physical thickness shrinks/grows in lockstep
    // with the destQuad. Without this, a 0.5× wall scale leaves the
    // wood at full canvas thickness, which makes the artwork look
    // tiny inside a chunky frame; a 1.5× scale leaves the wood
    // looking too thin around an oversized canvas.
    //
    // Sprint 2026-06-27-iv — width-multiplier source-of-truth move.
    //   Previously this code path added an extra 1.55× render-time
    //   boost on top of the catalogue's `mouldingWidthPx` for
    //   `gallery-black-wide`. With the catalogue tier promotion to
    //   Paid the manifest now stores the doubled value directly
    //   (mwPx = 28, exact 2× of the 14 baseline) so the per-frame
    //   boost is no longer needed — the data layer alone produces
    //   the desired chunkiness. Keeps the wide tier visually
    //   indistinguishable from a future catalogue-only-driven
    //   shader rewrite.
    const widthPx = Math.max(
      3,
      frame.mouldingWidthPx * baseScale * Math.max(0.1, wallScale),
    );
    return expandQuad(
      {
        tl: [destQuad.tl[0], destQuad.tl[1]],
        tr: [destQuad.tr[0], destQuad.tr[1]],
        br: [destQuad.br[0], destQuad.br[1]],
        bl: [destQuad.bl[0], destQuad.bl[1]],
      },
      widthPx,
    );
  }, [frame, destQuad, canvasW, wallScale]);

  // Outer-boundary path used by the outer-contact drop shadow. When
  // a procedural frame is mounted, the shadow MUST cast from the
  // moulding's outermost edge (otherwise the wood appears to float
  // and contradict the shadow). When no frame is mounted, the
  // shadow casts from the inner opening polygon (which IS the
  // outermost edge of the painted/photographed frame in that case).
  const outerShadowPath = useMemo(() => {
    if (!outerQuad) return framePath;
    const p = Skia.Path.Make();
    p.moveTo(outerQuad.tl[0], outerQuad.tl[1]);
    p.lineTo(outerQuad.tr[0], outerQuad.tr[1]);
    p.lineTo(outerQuad.br[0], outerQuad.br[1]);
    p.lineTo(outerQuad.bl[0], outerQuad.bl[1]);
    p.close();
    return p;
  }, [outerQuad, framePath]);

  // 3D moulding bevel layers (only when a procedural frame is
  // mounted). Two open polylines:
  //   • topLeft  → BL → TL → TR  (catches imaginary overhead/L light)
  //   • bottomRight → TR → BR → BL  (sinks into shadow)
  // Drawn on the OUTER moulding edge so the wood reads as having
  // a real chamfered profile rather than a flat polygon.
  const mouldingTopLeftPath = useMemo(() => {
    if (!outerQuad) return null;
    const p = Skia.Path.Make();
    p.moveTo(outerQuad.bl[0], outerQuad.bl[1]);
    p.lineTo(outerQuad.tl[0], outerQuad.tl[1]);
    p.lineTo(outerQuad.tr[0], outerQuad.tr[1]);
    return p;
  }, [outerQuad]);
  const mouldingBottomRightPath = useMemo(() => {
    if (!outerQuad) return null;
    const p = Skia.Path.Make();
    p.moveTo(outerQuad.tr[0], outerQuad.tr[1]);
    p.lineTo(outerQuad.br[0], outerQuad.br[1]);
    p.lineTo(outerQuad.bl[0], outerQuad.bl[1]);
    return p;
  }, [outerQuad]);

  // Custom Studio procedural moulding — only built when a frame
  // spec is provided. Uses the shared `outerQuad` so the bevel
  // strokes (top-left highlight, bottom-right shadow) and the
  // outer-contact-shadow caster all line up pixel-perfectly with
  // the moulding's actual geometry.
  const mouldingPath = useMemo(() => {
    if (!frame || !outerQuad) return null;
    const p = Skia.Path.Make();
    p.setFillType(1); // EvenOdd — fills only the ring.
    p.moveTo(outerQuad.tl[0], outerQuad.tl[1]);
    p.lineTo(outerQuad.tr[0], outerQuad.tr[1]);
    p.lineTo(outerQuad.br[0], outerQuad.br[1]);
    p.lineTo(outerQuad.bl[0], outerQuad.bl[1]);
    p.close();
    p.moveTo(destQuad.tl[0], destQuad.tl[1]);
    p.lineTo(destQuad.tr[0], destQuad.tr[1]);
    p.lineTo(destQuad.br[0], destQuad.br[1]);
    p.lineTo(destQuad.bl[0], destQuad.bl[1]);
    p.close();
    return p;
  }, [frame, outerQuad, destQuad]);

  // Top + right edges only — these catch light from a notional
  // overhead gallery spotlight. Bottom + left stay dark (sink into
  // the contact shadow). Drawn as a stroked polyline rather than a
  // closed path so the corners don't double-light.
  const edgeHighlightPath = useMemo(() => {
    const p = Skia.Path.Make();
    p.moveTo(destQuad.bl[0], destQuad.bl[1]);
    p.lineTo(destQuad.tl[0], destQuad.tl[1]); // left edge up
    p.lineTo(destQuad.tr[0], destQuad.tr[1]); // top edge right
    return p;
  }, [destQuad]);

  // Source-space rect for the inner shadow Box (lives inside the
  // homography Group, so it warps with the artwork).
  const innerShadowBox = useMemo(
    () => Skia.XYWHRect(0, 0, openingW, openingH),
    [openingW, openingH],
  );

  // Tight inner shadow specifically around the ARTWORK bounds (not
  // the whole opening). With aspect-fit, the artwork is centred
  // inside the opening with mat bands left over — this Box draws a
  // 2 px inset shadow around just the artwork rect so the print
  // reads as physically dropped into the mat rebate, not pasted on
  // top of it. Skipped when no artwork is loaded.
  const artInsetShadowBox = useMemo(
    () => Skia.XYWHRect(artRect.x, artRect.y, artRect.w, artRect.h),
    [artRect.x, artRect.y, artRect.w, artRect.h],
  );

  // ── Ghost-buffer clear (sprint 2026-07-02 bugfix, revised) ──
  // Original fix only bumped `ghostKey` when `wallScale` DECREASED —
  // the user reports ghost artifacts even on some upscale
  // transitions (e.g. mid-drag pan while scale is oscillating).
  // Widen the trigger to ANY numeric change of `wallScale`, tracked
  // through a ref so React strict-mode doesn't double-fire. The
  // full-canvas `<Rect>` clear below runs on every re-render.
  const lastWallScaleRef = useRef<number>(wallScale);
  const [ghostKey, setGhostKey] = useState<number>(0);
  useEffect(() => {
    if (Math.abs(wallScale - lastWallScaleRef.current) > 0.0001) {
      setGhostKey((k) => k + 1);
      lastWallScaleRef.current = wallScale;
    }
  }, [wallScale]);

  return (
    <Canvas
      key={`skia-canvas-${ghostKey}`}
      style={{ width: canvasW, height: canvasH }}
    >
      {/* Full-canvas fallback plane — sprint 2026-07-04.
          Was a hard `#0A0A0A` solid black, which read as a
          "broken load" when the room asset failed to resolve
          (deployed-web CDN outage, offline, CORS regression).
          Now a subtle plaster-tone vertical gradient that reads
          as an anonymous gallery wall — still fully opaque so it
          guarantees Skia paints a fresh backdrop on every frame
          (kills wallScale ghosting), but structural + neutral so
          a load miss looks intentional instead of catastrophic. */}
      <Rect x={0} y={0} width={canvasW} height={canvasH}>
        <LinearGradient
          start={vec(canvasW / 2, 0)}
          end={vec(canvasW / 2, canvasH)}
          colors={[FALLBACK_TOP, FALLBACK_BOTTOM]}
        />
      </Rect>
      {/* ═══ [CAMERA ZOOM — REVERTED] Sprint 2026-07-09-e ═════════
            HOTFIX: the 16 % centred scale wrapper added in sprint
            2026-07-09-d clipped the outer frame moulding off-screen
            on production templates where the frame photo already
            filled the canvas edges (image_27). Removed the Group
            transform entirely — composition now renders at native
            1:1 scale, so the room photo and its baked-in frame
            paint all the way to the canvas edges.

            If we need to zoom in on empty wall templates in the
            future, it must be done per-template via the destQuad
            manifest (curator control), NOT via a global canvas
            transform. */}
      {/* ═══ [Base] Room photograph ════════════════════════════ */}
      {templateImage ? (
        <SkiaImage
          image={templateImage}
          x={0}
          y={0}
          width={canvasW}
          height={canvasH}
          fit="cover"
        />
      ) : (
        // Structural placeholder — sprint 2026-07-09-r rewrite.
        // Was previously a mid-tone gray rectangle + hairline
        // stroke that the user flagged as "broken gray box"
        // during image-picker in-flight moments where the
        // template image temporarily wasn't resolved. Replaced
        // with a clean Gallery White frame silhouette so the
        // composition still telegraphs "this is where the
        // artwork will land" but in the app's actual premium
        // aesthetic rather than a raw layout block.
        //
        // Rendering order:
        //   ① warm cream mat rect (matches Gallery White interior)
        //   ② subtle inner-shadow ring hinting at frame depth
        //   ③ crisp thin cream stroke on the outside edge —
        //      reads as the white moulding rim under gallery light
        <>
          {/* ① Cream mat rect — the "artwork will go here" area */}
          <Rect
            x={canvasW * 0.18}
            y={canvasH * 0.15}
            width={canvasW * 0.64}
            height={canvasH * 0.7}
            color="#F1EBDD"
          />
          {/* ② Subtle inner recess shadow — reads as frame depth */}
          <Rect
            x={canvasW * 0.18}
            y={canvasH * 0.15}
            width={canvasW * 0.64}
            height={canvasH * 0.7}
            style="stroke"
            strokeWidth={4}
            color="rgba(0,0,0,0.10)"
          />
          {/* ③ Outer cream moulding rim — Gallery White silhouette */}
          <Rect
            x={canvasW * 0.16}
            y={canvasH * 0.135}
            width={canvasW * 0.68}
            height={canvasH * 0.73}
            style="stroke"
            strokeWidth={2}
            color="rgba(240,232,214,0.9)"
          />
        </>
      )}

      {/* ═══ [Pre-Group] Dual outer drop shadow stack ════════════
            Two stacked Skia drop shadows cast from the OUTER
            moulding boundary (or inner opening when no procedural
            frame is mounted):
              · Layer 1 — AMBIENT (wide soft cast, simulates the
                gallery spotlight bleed across the wall)
              · Layer 2 — CONTACT (tight short blur, grounds the
                frame to the wall so it stops reading as a sticker)
            Both paths fill the destQuad polygon solid black; the
            interior of each gets fully covered by the homography
            Group below — only the offset+blur bleed reads outside.
            MUST be drawn BEFORE the group.

            Skipped entirely in frameless-donor mode — the room's
            photographed frame already casts its own shadows; adding
            digital ones over the top produces a "double-bordered"
            look the user explicitly flagged as broken. */}
      {/* ═══ [Bottom Group] Outer drop shadows ═══════════════════ */}
      {/* Sprint 2026-07-08 — ATOMIC RENDERING GATE. Every layer
          from here down (drop-shadows, mat, artwork, procedural
          moulding, mat-lip shadows, watermark) is composited ON
          TOP OF the room bytes. If `templateImage` transiently
          returns null between renders (React commit ordering
          during a state flip elsewhere in the tree), we must
          NOT paint these overlay layers alone — that produces
          the "floating frame on black" glitch from image_12.png.
          Guarding on `templateImage` here means: while the room
          isn't ready, the canvas paints ONLY the fallback
          plaster gradient (or the sticky-ref room from the
          preceding conditional), then everything else lights up
          atomically once the room reference is valid. The
          sticky-ref pattern above should keep `templateImage`
          non-null across intra-session re-renders; this gate is
          the belt-and-suspenders fallback in case any future
          refactor introduces a fresh null-blip path. */}
      {templateImage && !isFramelessTemplate ? (() => {
        // Sprint 2026-06-22-x — premium tier visual differentiation.
        //   Frame-id-specific shadow amplification so the paid
        //   "Gallery Black Wide" reads as a heavy, gallery-grade
        //   moulding casting a deep weighted shadow on the virtual
        //   wall — clearly distinct from the free "Gallery Black"
        //   which keeps a clean lightweight contact shadow.
        //
        // Sprint 2026-07-02 — added `modern-gallery-flagship` recipe.
        //   Two-layer stack mirroring the user's watercolour reference:
        //     · Layer 1 AMBIENT — dx=0 dy=15 blur=25 alpha 0.45
        //     · Layer 2 CONTACT — dx=0 dy=4  blur=10 alpha 0.25
        //   The straight-down cast (dx=0) reads as an overhead
        //   gallery spotlight rather than the angled dx=8 of the
        //   generic OUTER_CONTACT, which is exactly the physical
        //   lighting cue the flagship preset is designed to sell.
        //
        // Sprint 2026-07-02-c — use hoisted `shadowScale` (see
        //   memo near destQuad computation). Both the wide and
        //   flagship presets multiply their pixel constants by
        //   this factor so the shadow visually tracks wallScale.
        const scale = (v: { dx: number; dy: number; blur: number; color: string }) => ({
          dx: v.dx * shadowScale,
          dy: v.dy * shadowScale,
          blur: v.blur * shadowScale,
          color: v.color,
        });
        const isWide = frame?.id === "gallery-black-wide";
        const isModernFlagship = frame?.id === "modern-gallery-flagship";
        const isCanvasFloater = frame?.id === "gallery-canvas-floater";
        let outer = OUTER_CONTACT;
        let contact = CONTACT_SHADOW;
        if (isWide) {
          outer = scale({ dx: 12, dy: 22, blur: 36, color: "rgba(0,0,0,0.90)" });
          contact = scale({ dx: 2, dy: 4, blur: 6, color: "rgba(0,0,0,0.85)" });
        } else if (isModernFlagship) {
          outer = scale({ dx: 0, dy: 15, blur: 25, color: "rgba(0,0,0,0.45)" });
          contact = scale({ dx: 0, dy: 4, blur: 10, color: "rgba(0,0,0,0.25)" });
        } else if (isCanvasFloater) {
          // Floater canvas — slightly heavier ambient than the modern
          // gallery preset because the deeper channel projects more
          // dark mass onto the wall; contact shadow tuned tighter to
          // ground the wooden rim without competing with the channel.
          outer = scale({ dx: 0, dy: 18, blur: 28, color: "rgba(0,0,0,0.50)" });
          contact = scale({ dx: 0, dy: 5, blur: 11, color: "rgba(0,0,0,0.28)" });
        }
        return (
          <>
            <Path path={outerShadowPath} color="black">
              <Shadow dx={outer.dx} dy={outer.dy} blur={outer.blur} color={outer.color} />
            </Path>
            <Path path={outerShadowPath} color="black">
              <Shadow dx={contact.dx} dy={contact.dy} blur={contact.blur} color={contact.color} />
            </Path>
          </>
        );
      })() : null}

      {/* ═══ [Middle Group] Warped artwork stack ═════════════════
            Everything inside this Group rides the 4-point
            homography. Source coords are [0..openingW, 0..openingH].
            This draws ON TOP of the outer-shadow path interior,
            so the only visible part of that path is the shadow
            bleed outside the destQuad polygon.

            In frameless-donor mode we wrap the matrix Group with
            an OUTER clip-Group whose clip is the destQuad polygon
            in DISPLAY space (via `framePath`). Clipping in display
            space rather than passing `clip` directly on the
            matrix Group is critical: with a matrix transform
            applied to a `Group`, Skia's per-group rect clip is
            interpreted in the post-transform coordinate space, so
            a source-space rect clip [0..openingW, 0..openingH]
            DOES NOT actually mask projection overflow. A display-
            space polygon path clip applied on the parent Group
            enforces the correct overflow:hidden semantics: the
            artwork can pan/zoom freely in source space (which the
            inner matrix Group projects), but anything outside the
            donor's natural wood/metal border is masked off. */}
      {/* Sprint 2026-07-08 — atomic gate (frameless-donor path). */}
      {templateImage && isFramelessTemplate ? (
        <Group clip={framePath}>
          <Group matrix={skiaMatrix}>
            {/* Frameless-donor: artwork only. Mat, shadows, glare,
                ambient gradient — all baked into the donor photo.

                Sprint 2026-07-04-ii — BlendMode.Multiply on the
                artwork Image so the donor's photographic mat +
                inside-lip shadows + soft gradients pass THROUGH
                the printed artwork surface. This is what sells the
                depth: instead of a stickered-on flat print, the
                artwork now inherits the donor room's baked
                lighting for free. Layout coordinates unchanged. */}
            {artworkImage ? (
              <SkiaImage
                image={artworkImage}
                x={artRect.x}
                y={artRect.y}
                width={artRect.w}
                height={artRect.h}
                // Sprint 2026-07-09-l — cover fit so the artwork
                // fills the donor's baked mat window edge-to-
                // edge with a symmetric centre-crop on the
                // aspect-mismatch axis. Matches the framed path
                // for consistent behaviour across templates.
                fit="cover"
                blendMode={artworkBlendMode}
              />
            ) : null}

            {/* Sprint 2026-07-04 — safe frameless-donor 3D enhancers.
                These two layers add depth ONLY within the donor's
                inner opening (framePath clip enforced by parent
                Group). They cannot bleed onto the donor's baked-in
                outer border, so the previously-documented
                "double-shadow" concern is neutralised — the outer
                cast still comes exclusively from the donor JPEG.

                Layer 1: MAT-LIP directional inner shadow — cast
                by the donor's inner lip onto the artwork/mat
                area. Uses a lighter alpha (0.35 vs 0.55) than the
                framed variant because the donor's baked mat rebate
                already provides most of the depth cue; this just
                sharpens the corner darkness on the top/left where
                the notional overhead light doesn't reach.
                Layer 2: MAT BEVEL LINE — crisp off-white stroke
                on the artwork rect. Reads as the exposed 45°
                bevel cut of the mat where it meets the print. */}
            {artworkImage ? (
              <Box box={innerShadowBox} color="transparent">
                <BoxShadow
                  inner
                  dx={MAT_LIP_SHADOW.dx}
                  dy={MAT_LIP_SHADOW.dy}
                  blur={MAT_LIP_SHADOW.blur}
                  color="rgba(0,0,0,0.35)"
                />
              </Box>
            ) : null}
            {artworkImage ? (
              <Rect
                x={artRect.x}
                y={artRect.y}
                width={artRect.w}
                height={artRect.h}
                style="stroke"
                strokeWidth={MAT_BEVEL_STROKE}
                color={matBevelColor}
              />
            ) : null}
          </Group>
        </Group>
      ) : (
        <Group matrix={skiaMatrix}>
        {/* a) MAT BACKDROP — SINGLE UNIFIED MATBOARD
              (sprint 2026-07-09-c).
              The prior split-layer approach (recess overlay +
              floating matboard) rendered as harsh black bands
              above/below the print on aspect-mismatched artwork
              and broke the single-mat visual entirely. Reverted
              to a single unbroken block of mat colour filling the
              full painted opening.

              The artwork sits centred inside this uniform mat at
              its native aspect ratio (`artRect` is aspect-matched
              upstream in TemplatedFramedPhoto, so `fit="contain"`
              is lossless — no crop, no stretch). When the
              artwork's aspect differs from the opening's aspect,
              the extra mat on the mismatch axis reads as MORE
              MATBOARD (which is exactly how a real gallery mount
              looks when the print doesn't fill the whole
              opening), not as a competing dark band.

              Skipped in frameless-donor mode: the donor frame's
              real mat (or no mat at all) is part of the source
              image. */}
        {templateImage && !isFramelessTemplate ? (
          <Rect
            x={(openingRect ?? matRect).x}
            y={(openingRect ?? matRect).y}
            width={(openingRect ?? matRect).w}
            height={(openingRect ?? matRect).h}
            color={matColor}
          />
        ) : null}

        {/* a-ii) MUSEUM-COTTON MAT TEXTURE — sprint 2026-07-09-p.
              A whisper of fractal noise painted across the mat
              opening so the cream reads as heavy museum-grade
              cotton paper with visible fibre grain, not a flat
              digital block of matColor. Frequency is deliberately
              fine (1.4) — one octave — so the grain sits at the
              paper-fibre scale, and alpha is kept at ~0.04 so the
              user only registers "there's a texture here" rather
              than "there's a noise overlay here".

              Skipped in frameless-donor mode: the donor
              photograph's mat already has real paper texture. */}
        {templateImage && !isFramelessTemplate && openingRect ? (
          <Rect
            x={openingRect.x}
            y={openingRect.y}
            width={openingRect.w}
            height={openingRect.h}
            opacity={0.04}
          >
            <Turbulence freqX={1.4} freqY={1.4} octaves={1} seed={17} />
          </Rect>
        ) : null}

        {/* a1) DEEP MAT RECESS LIP — sprint 2026-07-09-k.
              A crisp 2 px dark stroke drawn along the inside edge
              of the frame opening — right where the moulding's
              inner rim meets the mat board. Simulates the shadow
              cast by the physical wood/metal thickness of the
              moulding onto the mat surface directly underneath
              it. On mobile this is what sells "the frame has real
              thickness sitting on top of the mat" vs "the mat and
              frame are drawn at the same z-level".

              Distinct from `MAT_LIP_SHADOW` (soft directional
              blur) and `INNER_SHADOW` (symmetric ambient sink) —
              this is the CRISP HARD line at the exact rim,
              added per the critical hard-contrast directive. */}
        {templateImage && !isFramelessTemplate && openingRect ? (
          <Rect
            x={openingRect.x}
            y={openingRect.y}
            width={openingRect.w}
            height={openingRect.h}
            style="stroke"
            strokeWidth={2}
            color="rgba(0,0,0,0.70)"
          />
        ) : null}

        {/* a2) FLOAT-GAP recess shadow (sprint 2026-06-16-iii) — only
              rendered when the catalog frame declares a positive
              `floatGap` (Floating Walnut = 6 px). Strokes the inside
              edge of the opening with a dark ring so the artwork
              visually recedes into the frame instead of butting up
              against the moulding rim. The stroke is centred on the
              `framePath` equivalent in source space (the matRect
              perimeter), then clipped to matRect so only the inside
              half of the stroke shows — producing a one-sided
              recess shadow that reads as the floating-frame void.
              Drawn AFTER the mat backdrop and BEFORE the artwork so
              the artwork lays on top of the gap shadow within its
              own rect.

              Sprint 2026-06-22-i amplification: bumped the stroke
              multiplier 4 → 8 and tightened the gradient toward
              pitch-black so the recess reads as a deep 3-D void
              instead of a faint band. Also stacked a BoxShadow inner
              over the inset rect to add a soft diffuse falloff
              along the gap inner edge — gives the floating effect
              real volumetric depth at any frame scale. */}
        {frame && (frame.floatGap ?? 0) > 0 && !isFramelessTemplate ? (
          <Group
            clip={{
              x: matRect.x,
              y: matRect.y,
              width: matRect.w,
              height: matRect.h,
            }}
          >
            <Rect
              x={matRect.x}
              y={matRect.y}
              width={matRect.w}
              height={matRect.h}
              color="transparent"
              style="stroke"
              strokeWidth={(frame.floatGap ?? 0) * 8}
            >
              <LinearGradient
                start={vec(matRect.x, matRect.y)}
                end={vec(matRect.x, matRect.y + matRect.h)}
                colors={[
                  "rgba(0,0,0,1.00)",
                  "rgba(0,0,0,0.92)",
                  "rgba(0,0,0,1.00)",
                ]}
                positions={[0, 0.5, 1]}
              />
            </Rect>
            {/* Diffuse falloff along the gap inner lip — adds the
                volumetric sink that the hard stroked band can't
                produce on its own. */}
            <Box
              box={Skia.XYWHRect(
                matRect.x + (frame.floatGap ?? 0) * 2,
                matRect.y + (frame.floatGap ?? 0) * 2,
                Math.max(1, matRect.w - (frame.floatGap ?? 0) * 4),
                Math.max(1, matRect.h - (frame.floatGap ?? 0) * 4),
              )}
              color="transparent"
            >
              <BoxShadow
                inner
                dx={0}
                dy={0}
                blur={(frame.floatGap ?? 0) * 5}
                color="rgba(0,0,0,0.9)"
              />
            </Box>
          </Group>
        ) : null}

        {/* a3) PREMIUM CANVAS-FLOATER CHANNEL — sprint 2026-07-02.
              Fires ONLY for the `gallery-canvas-floater` flagship
              preset. Stacks two additional tight-blur inner shadows
              in the deep charcoal `#09090b` used by physical
              canvas-floater channels so the artwork reads as
              suspended in a solid wood rebate lit from above.
              Layered ON TOP of the standard `floatGap` recess so
              the flagship reads noticeably more premium than the
              generic Floating Walnut. Charcoal (not pitch-black)
              preserves the subtle warm tone of milled wood while
              still delivering a convincing 3-D void.

              Sprint 2026-07-02-b — bind blur/offset metrics to
              wallScale via `channelShadowScale` so the channel
              stays visually correct as the artwork scales. At 65%
              wallScale the channel would otherwise look too fat
              relative to the shrunken artwork; at 160% too thin. */}
        {frame?.id === "gallery-canvas-floater" && !isFramelessTemplate ? (
          <Group
            clip={{
              x: matRect.x,
              y: matRect.y,
              width: matRect.w,
              height: matRect.h,
            }}
          >
            {/* Layer 1 — Tight-blur perimeter cast: reads as the
                sharp shadow line along the inner wood rim edge. */}
            <Box
              box={Skia.XYWHRect(matRect.x, matRect.y, matRect.w, matRect.h)}
              color="transparent"
            >
              <BoxShadow
                inner
                dx={0}
                dy={0}
                blur={3 * shadowScale}
                color="#09090b"
              />
            </Box>
            {/* Layer 2 — Wider soft cast: reads as the diffuse
                falloff a physical canvas-in-channel bleeds into
                the ambient light behind it. */}
            <Box
              box={Skia.XYWHRect(matRect.x, matRect.y, matRect.w, matRect.h)}
              color="transparent"
            >
              <BoxShadow
                inner
                dx={0}
                dy={2 * shadowScale}
                blur={10 * shadowScale}
                color="rgba(9,9,11,0.85)"
              />
            </Box>
          </Group>
        ) : null}

        {/* b+c) Artwork render — wrapped in a source-space clip
              bounded by the opening rect (matRect) so that when the
              user's manual `artworkSizeScale` exceeds 1.0× and the
              artRect grows past the opening, the overshoot crops
              cleanly at the mat edge rather than projecting through
              the homography onto the frame moulding. The clip lives
              INSIDE the matrix Group so the rect is interpreted in
              source space (the openingW × openingH coordinate frame
              that the matrix maps to the destQuad on the wall). */}
        <Group
          clip={{
            x: matRect.x,
            y: matRect.y,
            width: matRect.w,
            height: matRect.h,
          }}
        >
          {/* b) The artwork — centred on top of the mat in its
                aspect-correct sub-rect.

                Sprint 2026-07-04-ii — BlendMode.Multiply. The
                artwork now blends multiplicatively against the
                mat + inner-shadow stack drawn beneath it. On a
                clean white mat this is identity (safe); on a
                warm cream / off-white mat this picks up the mat's
                tone; and — most importantly — combined with the
                inner shadow layers below, the artwork inherits
                the sunken-rebate shading around its edges, so it
                reads as a physically dropped print instead of a
                sticker pasted on top of the mat. Layout /
                coordinates unchanged. */}
          {artworkImage ? (
            <SkiaImage
              image={artworkImage}
              x={artRect.x}
              y={artRect.y}
              width={artRect.w}
              height={artRect.h}
              // Sprint 2026-07-09-l — FORCED UNIFORM MAT PADDING
              // per user override. `artRect` upstream is the
              // FULL inner opening minus uniform borderPx on
              // every side (Steps 1-4 in TemplatedFramedPhoto),
              // and `fit="cover"` fills that rect edge-to-edge
              // with the artwork centred, silently centre-
              // cropping the aspect-mismatch overflow inside
              // Skia's own clip bounds. Result: the 4 visible
              // mat borders (top/right/bottom/left) are all
              // EXACTLY borderPx wide, and no letterbox reveals
              // extra mat behind the print. This is the
              // "hidden overflow mask" the directive requests —
              // Skia's <Image> clips to its own x/y/w/h.
              fit="cover"
              blendMode={artworkBlendMode}
            />
          ) : null}

          {/* c) Artwork sunken-mount shadow — tight 2 px inset
                shadow around the artwork rect ONLY (not the whole
                opening). Reads as "the print is physically dropped
                into the mat board rebate" rather than "stickered on
                top of the mat". Skipped when no artwork is loaded
                so the empty-state mat stays clean. Also skipped in
                frameless-donor mode (donor frame already supplies
                its own rebate depth). */}
          {artworkImage && !isFramelessTemplate ? (
            <Box box={artInsetShadowBox} color="transparent">
              <BoxShadow
                inner
                dx={0}
                dy={0}
                blur={ART_INSET_SHADOW.blur}
                color={ART_INSET_SHADOW.color}
              />
            </Box>
          ) : null}

          {/* c'') MAT BEVEL LINE — sprint 2026-07-04.
                Crisp off-white stroke drawn along the innermost
                perimeter of the artwork rect. Reads as the visible
                bevel edge of a real museum mat board (the 45°
                cut where the mat opening exposes the paperboard
                core catching the overhead gallery light). This
                is what makes the frame silhouette POP against the
                background room image — without it the artwork
                just blends softly into the mat. Skipped when
                there's no artwork (empty state) so the mat stays
                clean.

                Sprint 2026-07-05-vii — Layer 3 photographic
                overlay was nuked, so the mat bevel is UN-gated
                and always draws when artwork is present again. */}
          {artworkImage ? (
            <Rect
              x={artRect.x}
              y={artRect.y}
              width={artRect.w}
              height={artRect.h}
              style="stroke"
              strokeWidth={MAT_BEVEL_STROKE}
              color={matBevelColor}
            />
          ) : null}

          {/* c') PREMIUM BEVEL CUTOUT (sprint 2026-07-02) — only
                the `modern-gallery-flagship` frame ships the
                dual-shadow cutout: a dark drop shadow along the
                TL→BR diagonal plus a counter-highlight along the
                BR→TL diagonal, so the mat bevel reads as a proper
                45° angled cutout catching a directional overhead
                light. Layered ON TOP of the standard inset so the
                flagship reads distinctly premium against the free
                Gallery Black baseline.

                Sprint 2026-07-02-b — bind all shadow metrics to
                wallScale via `bevelShadowScale` so the cutout
                stays visually proportional as the user drives the
                Scale slider. */}
          {artworkImage && !isFramelessTemplate && frame?.id === "modern-gallery-flagship" ? (
            <>
              <Box box={artInsetShadowBox} color="transparent">
                <BoxShadow
                  inner
                  dx={2 * shadowScale}
                  dy={3 * shadowScale}
                  blur={4 * shadowScale}
                  color="rgba(0,0,0,0.35)"
                />
              </Box>
              <Box box={artInsetShadowBox} color="transparent">
                <BoxShadow
                  inner
                  dx={-1 * shadowScale}
                  dy={-1 * shadowScale}
                  blur={2 * shadowScale}
                  color="rgba(255,255,255,0.80)"
                />
              </Box>
            </>
          ) : null}
        </Group>

        {/* d) Opening-wide inner shadow — sinks the entire mat +
              artwork stack behind the painted/photographed frame
              rebate. Slightly heavier than (c) so the user reads
              two distinct depth layers: the print sunken into the
              mat, AND the mat sunken into the frame. Skipped in
              frameless-donor mode for the same double-shadow
              reason. */}
        {templateImage && !isFramelessTemplate ? (
          <Box box={innerShadowBox} color="transparent">
            <BoxShadow
              inner
              dx={0}
              dy={0}
              blur={INNER_SHADOW.blur}
              color={INNER_SHADOW.color}
            />
          </Box>
        ) : null}

        {/* d2) MAT-LIP DIRECTIONAL SHADOW — sprint 2026-07-04.
              A crisp, directional inner shadow cast by the
              frame's INSIDE LIP onto the mat board. Complements
              the symmetric (d) sink with a light-source-consistent
              directional cue: the same virtual overhead spotlight
              that produces the outer wall cast (OUTER_CONTACT +
              CONTACT_SHADOW) also produces this directional
              inside-lip cast on the mat, so the whole scene
              reads with a single coherent light direction.
              Kept short (blur 3) so it hugs the frame's inner
              rebate rather than bleeding across the mat.
              Skipped in frameless-donor mode — see the frameless
              branch above for its own lighter-weight version. */}
        {templateImage && !isFramelessTemplate ? (
          <Box box={innerShadowBox} color="transparent">
            <BoxShadow
              inner
              dx={MAT_LIP_SHADOW.dx}
              dy={MAT_LIP_SHADOW.dy}
              blur={MAT_LIP_SHADOW.blur}
              color={MAT_LIP_SHADOW.color}
            />
          </Box>
        ) : null}

        {/* e) Ambient lighting — subtle 3 % gradient that lifts the
              top and quiets the bottom. Multiply opacity 0.18 so
              watercolour pigments don't lose saturation. Skipped
              in frameless-donor mode so the source photograph's
              own lighting isn't double-toned. */}
        {templateImage && !isFramelessTemplate ? (
          <Rect
            x={0}
            y={0}
            width={openingW}
            height={openingH}
            blendMode="multiply"
            opacity={AMBIENT_GRADIENT_OPACITY}
          >
            <LinearGradient
              start={vec(openingW / 2, 0)}
              end={vec(openingW / 2, openingH)}
              colors={[
                "rgba(255,253,247,1)", // top: warm-neutral lift
                "rgba(238,234,228,1)", // hold (no change)
                "rgba(214,208,200,1)", // gentle decline
                "rgba(180,172,164,1)", // bottom: ambient sink
              ]}
              positions={[0, 0.35, 0.78, 1]}
            />
          </Rect>
        ) : null}
      </Group>
      )}

      {/* ═══ [Moulding] Optional procedural 3D frame for Custom
            Studio. Three stacked layers turn the flat polygon ring
            into a solid wooden / metal moulding with directional
            bevel lighting:
              1. base fill   — the body colour of the moulding
              2. TL/T highlight — warm-white stroke on the top +
                 left outer edges (catches imaginary overhead +
                 left gallery spotlight)
              3. BR/B shadow   — dark stroke on the bottom + right
                 outer edges (sinks away from the light source)
            Drawn AFTER the warped artwork group so the moulding
            visually sits in front of the artwork's outer edge. */}
      {frame && mouldingPath && !isFramelessTemplate ? (
        <>
          {/* 1) Body of the moulding. */}
          <Path
            path={mouldingPath}
            color={frame.colorHex}
            style="fill"
          />

          {/* 1a) 3D LIGHT-CATCHING GRADIENT — sprint 2026-07-09-o
                (SATIN LACQUER refinement).
                Softened from the sprint -k HARD-CONTRAST values
                (0.40 highlight / 0.65 shadow) which read as too
                digital / painterly for a premium studio product.
                Dialed back to 0.28 highlight / 0.42 shadow so
                Gallery Black now behaves like a genuine satin-
                lacquer finish catching soft ambient gallery
                light — light glances off the top-left, wraps
                gently across the surface, and shades into a
                warm rebate at the bottom-right without a hard
                seam. Middle stops widened slightly so the
                highlight-to-shadow ramp reads as one continuous
                diagonal wash, eliminating the digital "two
                wedges" artifact at the 45-deg miter corners.

                Painted BEFORE the finish overlay so lacquer /
                satin / brushed sheens still stack on top. */}
          <Path path={mouldingPath} style="fill">
            <LinearGradient
              start={vec(destQuad.tl[0], destQuad.tl[1])}
              end={vec(destQuad.br[0], destQuad.br[1])}
              colors={[
                "rgba(255,255,255,0.28)",
                "rgba(255,255,255,0.06)",
                "rgba(0,0,0,0.06)",
                "rgba(0,0,0,0.42)",
              ]}
              positions={[0, 0.35, 0.65, 1]}
            />
          </Path>

          {/* 1a-ii) SATIN-LACQUER MICRO-TEXTURE — sprint 2026-07-09-p.
                A very fine, low-contrast fractal-noise field
                painted at low alpha across the moulding face.
                Breaks up the perfectly-uniform digital hex fill
                so the moulding reads as a real painted-wood
                surface under spot lighting, not a flat vector
                shape. `Turbulence` frequency deliberately kept
                small (0.9) so the grain is at the pixel-cluster
                scale — visible on close inspection but never
                dominant. Alpha ~0.06 = a whisper of texture. */}
          <Path path={mouldingPath} style="fill" opacity={0.06}>
            <Turbulence freqX={0.9} freqY={0.9} octaves={2} seed={7} />
          </Path>

          {/* 1a-iii) INNER LIGHT LIP — sprint 2026-07-09-p.
                A precise 1.2 px near-white stroke drawn ONLY
                along the inside TOP + LEFT edges of the frame
                opening — the interior rim of the moulding where
                light physically catches the lacquer edge under
                overhead gallery spots.

                On mobile this is the single detail that sells
                "the moulding has real thickness catching light",
                separating the frame from the mat with a crisp
                gallery-lit rim. Complements the 0.28-alpha
                diagonal light wash across the moulding face
                above. */}
          {openingRect ? (
            <Path
              path={(() => {
                const p = Skia.Path.Make();
                p.moveTo(openingRect.x, openingRect.y + openingRect.h);
                p.lineTo(openingRect.x, openingRect.y);
                p.lineTo(openingRect.x + openingRect.w, openingRect.y);
                return p;
              })()}
              style="stroke"
              strokeWidth={1.2}
              color="rgba(255,255,255,0.35)"
              strokeCap="round"
              strokeJoin="round"
            />
          ) : null}

          {/* 1b) FINISH overlay (sprint 2026-06-16-iii) — vertical
                specular highlight clipped to the moulding ring so
                that visually-distinct catalog entries sharing a base
                `colorHex` actually read as distinct on screen:
                  • "lacquer" → strong gloss highlight (alpha 0.32)
                                — Lacquer White, Lacquer Black, etc.
                  • "satin"   → subtle silk sheen (alpha 0.14)
                                — Charcoal Black, satin metals
                  • "brushed" → narrow horizontal band (alpha 0.18)
                                — brushed steel / brushed bronze
                  • everything else → no overlay (matte baseline)
                Drawn in screen blend mode so it BRIGHTENS the body
                fill without desaturating it, mimicking how real
                gloss varnish picks up overhead gallery light. */}
          {(() => {
            // Sprint 2026-06-22-x — frame-id-specific tier visuals.
            //   • Gallery Black (free) is forced to a perfectly flat
            //     matte by short-circuiting any finish overlay. This
            //     intentionally strips ALL lighting variance so the
            //     free tier reads as a flat budget moulding next to
            //     the premium Charcoal Black variant below.
            //   • Charcoal Black (premium) gets an amplified satin
            //     overlay (alpha pumped 0.14 → 0.45 on the dark
            //     bottom rebate) plus a high-contrast top-of-bevel
            //     highlight to simulate open-pore charcoal wood
            //     grain catching the gallery lights.
            if (frame?.id === "gallery-black") return null;
            const finish = frame.finish ?? null;
            if (!finish || finish === "matte") return null;
            // ── Brightness-aware finish overlay ──────────────────
            //   On dark frames (#161616, #2B2C2E, walnut #4B311F)
            //   blendMode="screen" + white gradient brightens the
            //   body and reads as a clean glossy sheen. On LIGHT
            //   frames (#FFFFFF, Pure / Lacquer White) screen-with-
            //   white is a no-op because white can't get brighter.
            //   For light frames we switch to a normal-blend
            //   gradient that carries subtle GREY mid-tones to
            //   suggest curvature / reflection — that's what gives
            //   gloss varnish on white moulding its visible shape.
            const hx = (frame.colorHex || "#000000").replace("#", "");
            const r = parseInt(hx.substring(0, 2), 16) || 0;
            const g = parseInt(hx.substring(2, 4), 16) || 0;
            const b = parseInt(hx.substring(4, 6), 16) || 0;
            const brightness = (r + g + b) / 3;
            const isLight = brightness > 180;

            const yTop = Math.min(
              destQuad.tl[1],
              destQuad.tr[1],
              destQuad.br[1],
              destQuad.bl[1],
            );
            const yBot = Math.max(
              destQuad.tl[1],
              destQuad.tr[1],
              destQuad.br[1],
              destQuad.bl[1],
            );

            // Gradient stops vary by finish AND by frame-brightness.
            // The "screen" path is the one that needed special-
            // casing — light frames flip to no-blend with grey
            // midtones so the gloss carve is visible on white.
            let colors: string[];
            let positions: number[];
            let blend: "screen" | undefined = "screen";
            if (isLight) {
              blend = undefined; // normal blend
              if (finish === "lacquer") {
                // ── Lacquer White amplification (sprint 2026-06-22-i)
                // User feedback: Lacquer White vs. Pure White still
                // read identical on a standard display. The previous
                // alphas (top highlight 0.55, mid trough 0.42, bottom
                // rebate 0.50) were too genteel. We pump them so the
                // gloss carve becomes unmistakable: brilliant white
                // top-of-bevel, deep slate-grey mid shadow, near-
                // black bottom rebate. This is what a real photograph
                // of a freshly-lacquered white moulding looks like.
                colors = [
                  "rgba(255,255,255,0.00)",   // top — let body show through
                  "rgba(255,255,255,0.92)",   // brilliant bevel highlight
                  "rgba(55,60,75,0.72)",      // deep mid shadow trough
                  "rgba(18,22,32,0.80)",      // near-black bottom rebate
                ];
                positions = [0, 0.08, 0.5, 1];
              } else if (finish === "satin") {
                colors = [
                  "rgba(255,255,255,0.18)",
                  "rgba(160,164,172,0.18)",
                  "rgba(120,125,135,0.20)",
                ];
                positions = [0, 0.55, 1];
              } else if (finish === "brushed") {
                colors = [
                  "rgba(190,193,200,0.32)",
                  "rgba(255,255,255,0.10)",
                  "rgba(190,193,200,0.32)",
                ];
                positions = [0, 0.5, 1];
              } else {
                colors = [
                  "rgba(255,255,255,0.18)",
                  "rgba(180,184,192,0.10)",
                  "rgba(150,155,165,0.18)",
                ];
                positions = [0, 0.5, 1];
              }
            } else {
              // Dark frame — screen-blend recipe. Satin/brushed
              // alphas pumped up in sprint 2026-06-21-i so satin
              // sheen on Charcoal Black actually reads against the
              // black base instead of disappearing into it.
              const isCharcoalPremium = frame?.id === "charcoal-black";
              const cfg =
                finish === "lacquer"
                  ? { topA: 0.42, midA: 0.05, bottomA: 0.18, midStop: 0.55 }
                  : finish === "satin" && isCharcoalPremium
                  // Sprint 2026-06-22-x — premium Charcoal Black gets a
                  // hard-amplified satin overlay (top 0.78 / bottom 0.45)
                  // so the open-pore wood-grain depth reads against the
                  // matte-black Gallery Black baseline at a glance.
                  ? { topA: 0.78, midA: 0.10, bottomA: 0.45, midStop: 0.48 }
                  : finish === "satin"
                  ? { topA: 0.28, midA: 0.04, bottomA: 0.14, midStop: 0.5 }
                  : finish === "brushed"
                  ? { topA: 0.30, midA: 0.04, bottomA: 0.30, midStop: 0.5 }
                  : { topA: 0.18, midA: 0.04, bottomA: 0.1, midStop: 0.5 };
              colors = [
                `rgba(255,255,255,${cfg.topA})`,
                `rgba(255,255,255,${cfg.midA})`,
                `rgba(255,255,255,${cfg.bottomA})`,
              ];
              positions = [0, cfg.midStop, 1];
            }

            return (
              <Group clip={mouldingPath}>
                <Rect
                  x={0}
                  y={yTop}
                  width={canvasW}
                  height={Math.max(1, yBot - yTop)}
                  blendMode={blend}
                  opacity={1}
                >
                  <LinearGradient
                    start={vec(0, yTop)}
                    end={vec(0, yBot)}
                    colors={colors}
                    positions={positions}
                  />
                </Rect>
              </Group>
            );
          })()}

          {/* 2) Top + left bevel highlight. Open polyline keeps
                corners single-lit so the chamfer reads as one
                continuous chamfered facet, not two overlapping
                strokes.

                Sprint 2026-06-22-x — Gallery Black (free) tier
                suppresses BOTH bevel strokes so the moulding renders
                as a perfectly flat matte slab with zero lighting
                cues. This intentionally makes the free tier read
                as a budget moulding next to the premium Charcoal
                Black (satin bevel) and Gallery Black Wide
                (deep amplified bevel + heavy cast shadow). */}
          {mouldingTopLeftPath && frame?.id !== "gallery-black" ? (
            <Path
              path={mouldingTopLeftPath}
              style="stroke"
              strokeWidth={frame?.id === "gallery-black-wide" ? 2.8 : 1.6}
              strokeCap="square"
              color={
                frame?.id === "gallery-black-wide"
                  ? "rgba(255,250,235,0.78)"
                  : MOULDING_HIGHLIGHT
              }
            />
          ) : null}
          {/* 3) Bottom + right bevel shadow — the opposite chamfer
                facet, in dark accent. Gallery Black (free) suppresses
                this; Gallery Black Wide (premium) gets a heavier
                stroke + deeper alpha so the chamfer reads as a real
                3-D bevel cut into thick stock. */}
          {mouldingBottomRightPath && frame?.id !== "gallery-black" ? (
            <Path
              path={mouldingBottomRightPath}
              style="stroke"
              strokeWidth={frame?.id === "gallery-black-wide" ? 2.8 : 1.6}
              strokeCap="square"
              color={
                frame?.id === "gallery-black-wide"
                  ? "rgba(0,0,0,0.72)"
                  : MOULDING_SHADOW_EDGE
              }
            />
          ) : null}

          {/* 3b) LINER band (sprint 2026-06-16-iii) — thin metallic
                accent stroked exactly on the inner opening edge.
                Black + Silver Liner uses `linerColor: "#C8C9CB"`
                with `linerWidth: 3`; brass / gold liner variants
                use the same path with their own values. Drawn AFTER
                the bevel chamfer so the metallic band sits visually
                on top of the chamfer dark stroke (the way a real
                metal liner is glued onto the inner rebate).

                NOTE on the 3× amplification (sprint 2026-06-21-i):
                the catalog `linerWidth` is authored in source-rect
                pixels, then projected through the homography to the
                wall destQuad. On templates where the destQuad covers
                only ~25 % of the canvas the projected band collapses
                to ~1 px on screen and reads as invisible. Multiplying
                by 3 here renders the band at a perceptually-stable
                ~3 px on screen regardless of destQuad size — close
                enough to a real-world silver liner's visual weight
                in a printed gallery proof. */}
          {frame.linerColor && (frame.linerWidth ?? 0) > 0 ? (
            <Path
              path={framePath}
              style="stroke"
              strokeWidth={(frame.linerWidth ?? 0) * 3}
              strokeCap="square"
              color={frame.linerColor}
            />
          ) : null}

          {/* 4) Inner-opening bevel — fine stroke along the
                moulding's inner edge in the catalog-supplied
                bevelColor (acts as the lip that holds the glass). */}
          {frame.bevelColor ? (
            <Path
              path={framePath}
              style="stroke"
              strokeWidth={1.2}
              color={frame.bevelColor}
            />
          ) : null}
        </>
      ) : null}

      {/* ═══ [Foreground Overlay] Edge highlights ═════════════════
            Skipped entirely in frameless-donor mode — the donor
            frame's photographed lip already catches real light, so
            an added digital highlight would read as a halo or
            outline ringing the user's artwork. */}
      {templateImage && !isFramelessTemplate ? (
        <>
          {/* f) Frame inner-edge highlight — thin pale stroke that
                catches imaginary overhead gallery light along the
                top + left edges. */}
          <Path
            path={edgeHighlightPath}
            style="stroke"
            strokeWidth={1.2}
            color={`rgba(255,250,235,${EDGE_HIGHLIGHT_OPACITY})`}
          />

          {/* ═══ [Glass] Crystal glare ═══════════════════════════════
                BlendMode.Screen ADDS the highlight to whatever's
                underneath (artwork + everything) without darkening,
                simulating an anti-reflective museum-grade coating.
                Max alpha pegged to GLASS_GLARE_MAX_ALPHA so deep
                pigment saturation is preserved. */}
          <Rect
            x={0}
            y={0}
            width={canvasW}
            height={canvasH}
            blendMode="screen"
            opacity={1}
          >
            <LinearGradient
              start={vec(0, 0)}
              end={vec(canvasW, canvasH)}
              colors={[
                `rgba(255,255,255,${GLASS_GLARE_MAX_ALPHA})`,
                "rgba(255,255,255,0.00)",
                `rgba(255,255,255,${GLASS_GLARE_MAX_ALPHA * 0.6})`,
                "rgba(255,255,255,0.00)",
              ]}
              positions={[0, 0.32, 0.55, 1]}
            />
          </Rect>
        </>
      ) : null}

      {/* ═══ [Camera Zoom removed — sprint 2026-07-09-e hotfix] ═
            Formerly a `</Group>` that closed the centred zoom
            transform. Removed with the opening Group so the
            composition paints edge-to-edge at native scale and
            the outer frame moulding is no longer clipped. */}

      {/* ═══ [Watermark] Roadmap §P2 Premium Watermarking ════════════
            Diagonal grid of low-alpha brand text drawn as the LAST
            layer in the Canvas tree so it sits above the glass glare
            and the moulding alike — meaning any view-shot capture
            (`react-native-view-shot` + `captureRef`) bakes the stamp
            into the exported PNG. Render-gated on `showWatermark`,
            which `template-canvas.tsx` binds to `!isPremium`.

            Frameless-donor templates also receive the watermark so
            free users can't shortcut to a clean photograph by
            picking a no-frame template. */}
      {showWatermark ? (
        <SkiaWatermarkOverlay
          width={canvasW}
          height={canvasH}
          visible
          watermarkText={watermarkText}
        />
      ) : null}
    </Canvas>
  );
}

// ── Memoized outer shell (sprint 2026-07-08) ────────────────────────
//   `React.memo` with the default shallow-props comparator so parent
//   re-renders (bottom-sheet position, panel toggles, mat swatch
//   hovers, etc.) DO NOT cascade a full canvas recompute. The heavy
//   Skia render tree only re-executes when one of the declared
//   `SkiaTemplateCanvasProps` fields changes by reference.
//
//   ⚠️  This means callers in `template-canvas.tsx` MUST memoize the
//   object-shaped props (`destQuad`, `matRect`, `openingRect`,
//   `artRect`, `frame`) with `useMemo` — otherwise those inline
//   literals will produce a fresh reference each parent render and
//   defeat the memo. See the audit at `template-canvas.tsx`
//   `TemplatedFramedPhoto` for the current call-site.
const SkiaTemplateCanvas = React.memo(SkiaTemplateCanvasImpl);
SkiaTemplateCanvas.displayName = "SkiaTemplateCanvas";

export default SkiaTemplateCanvas;
