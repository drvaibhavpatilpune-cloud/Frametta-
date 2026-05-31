/**
 * exportPresets — the 4 curated gallery presentation environments.
 *
 * Each preset is a calibrated atmosphere, not just a background color.
 * The values were tuned together so a single mode change re-orchestrates
 * the entire canvas: background, vignette, drop shadow softness, frame
 * breathing room, and UI chrome ink — all at once.
 *
 * Design constraints (locked in by product direction):
 *   • Calm gallery aesthetic — never cinematic, never social-media glossy
 *   • Charcoal Studio uses a soft dark neutral, NOT a black void
 *   • The frame + artwork remain the hero — every value here SUPPORTS
 *     the artwork quietly rather than competing for attention
 *   • Restrained motion / restrained light — depth comes from geometry,
 *     not effects
 */

export type ExportPreset = {
  id: ExportPresetId;
  name: string;          // 1-2 word display name
  subtitle: string;      // 2-4 word atmosphere description
  /** Primary canvas background (the wall behind the artwork). */
  canvas: string;
  /** Subtle corner vignette tint — gives the canvas a gallery-wall feel. */
  vignette: string;
  /** Vignette intensity (0..1). Lower = airier, higher = more atmospheric. */
  vignetteOpacity: number;
  /** Studio drop-shadow under the framed piece — softness + density. */
  shadow: {
    color: string;       // shadow color (subtle warmth for paper modes)
    opacity: number;     // 0..1
    radius: number;      // blur radius in px at 1× scale
    offsetY: number;     // vertical offset in px at 1× scale
  };
  /** Frame-to-canvas margin ratio multipliers — bigger = more breathing room. */
  marginScale: number;   // 0..1 (1 = full default budget)
  /** UI chrome ink. Light on dark modes, dark on light modes. */
  ink: {
    primary: string;     // headers, frame name
    secondary: string;   // EXPORT label, subtitles
    onPrimaryBtn: string; // text on the primary action button (Save)
    primaryBtnBg: string; // bg of the primary action button
    border: string;       // hairline borders / button outlines
  };
  /** Background of the screen chrome (above/below the canvas). */
  chromeBg: string;
  /** Tone class — used by composition helpers / FramedPhoto biasing. */
  tone: "light" | "warm" | "dark" | "neutral";
};

export type ExportPresetId =
  | "gallery-white"
  | "warm-paper"
  | "charcoal-studio"
  | "collector-neutral";

export const EXPORT_PRESETS: ExportPreset[] = [
  // ─── GALLERY WHITE ──────────────────────────────────────────────────
  // Museum-clean. The default. A soft off-white wall under restrained
  // overhead diffuse light. The drop shadow is delicate so the framed
  // piece appears to rest on, not press into, the wall.
  {
    id: "gallery-white",
    name: "Gallery White",
    subtitle: "Museum Presentation",
    canvas: "#F4EFE6",
    vignette: "rgba(150,135,110,0.10)",
    vignetteOpacity: 0.45,
    // Phase H polish — softer floating separation. Lower opacity + wider
    // radius + shorter Y-offset reads as a gentle rest on the wall rather
    // than a pressed-into-paper drop. Calm, gallery-grade. No drama.
    //
    // Micro-Refinement Pass — opacity 0.11 → 0.09, radius 34 → 38, Y 16 → 14.
    // The shadow now feels archival rather than supportive. The artwork
    // is held by air, not by a printed underline.
    shadow: {
      color: "#000000",
      opacity: 0.09,
      radius: 38,
      offsetY: 14,
    },
    marginScale: 1.00,
    ink: {
      primary: "#262420",
      secondary: "#7A6E5C",
      onPrimaryBtn: "#F4EFE6",
      primaryBtnBg: "#262420",
      border: "rgba(38,36,32,0.18)",
    },
    chromeBg: "#EDE6D8",
    tone: "light",
  },

  // ─── WARM PAPER ──────────────────────────────────────────────────────
  // Editorial fine-art print. Ivory paper tone with a faint amber edge,
  // mimicking the soft warmth of a printed catalogue page lit by tungsten
  // gallery spots. Shadow tinted slightly warm to match the ambience.
  {
    id: "warm-paper",
    name: "Warm Paper",
    subtitle: "Editorial Print",
    canvas: "#E9DEC8",
    vignette: "rgba(125,95,55,0.13)",
    vignetteOpacity: 0.55,
    // Phase H polish — slightly warm-biased + softer. Editorial print
    // restraint: lower opacity, wider radius, shorter Y so the framed
    // piece feels held by paper, not pressed into it.
    //
    // Micro-Refinement Pass — opacity 0.12 → 0.10, radius 34 → 38, Y 14 → 13.
    // Warm-bias preserved (#2A1E0E) so it still feels paper-on-paper, but
    // the depth now reads as catalogue-page restraint, not gallery weight.
    shadow: {
      // Slightly warm-biased shadow — pure black would feel cold against ivory.
      color: "#2A1E0E",
      opacity: 0.10,
      radius: 38,
      offsetY: 13,
    },
    marginScale: 0.98,
    ink: {
      primary: "#3A2E20",
      secondary: "#8C7758",
      onPrimaryBtn: "#E9DEC8",
      primaryBtnBg: "#3A2E20",
      border: "rgba(58,46,32,0.20)",
    },
    chromeBg: "#E1D5BD",
    tone: "warm",
  },

  // ─── CHARCOAL STUDIO ────────────────────────────────────────────────
  // Professional collector preview. A soft dark neutral — NOT a black
  // void — that lets light wood, bronze and ash mouldings glow without
  // appearing dramatic. The drop shadow here uses a slightly cooler tone
  // and lower opacity (the dark canvas already contains the shadow's job;
  // we just add gentle floating separation). Ink is warm off-white so
  // the chrome reads as calm gallery signage, not bright UI.
  {
    id: "charcoal-studio",
    name: "Charcoal Studio",
    subtitle: "Collector Preview",
    canvas: "#2A2926",
    vignette: "rgba(0,0,0,0.22)",
    vignetteOpacity: 0.40,
    // Phase H polish — drama removed. The dark canvas already carries
    // most of the shadow's grounding; opacity dropped from 0.40 → 0.32
    // and radius widened from 38 → 42 so the shadow reads as gentle
    // floating separation rather than a heavy underline.
    //
    // Micro-Refinement Pass — opacity 0.32 → 0.26, radius 42 → 48, Y 18 → 16.
    // On the dark canvas the previous shadow was still doubling as a heavy
    // anchor under the artwork. The new values keep the grounding feeling
    // present but archival — closer to "atmospheric weight" than "drop".
    shadow: {
      color: "#000000",
      opacity: 0.26,
      radius: 48,
      offsetY: 16,
    },
    marginScale: 1.02,
    ink: {
      primary: "#E8E2D6",
      secondary: "#9A9285",
      onPrimaryBtn: "#1A1916",
      primaryBtnBg: "#E8E2D6",
      border: "rgba(232,226,214,0.18)",
    },
    chromeBg: "#222220",
    tone: "dark",
  },

  // ─── COLLECTOR NEUTRAL ──────────────────────────────────────────────
  // Archival auction-preview presentation. A balanced neutral gray —
  // calmer than white, calmer than warm paper. Designed for archival
  // catalogue exports where the artwork must be assessed on its own
  // merits without atmospheric bias.
  {
    id: "collector-neutral",
    name: "Collector",
    subtitle: "Archival Neutral",
    canvas: "#D8D4CC",
    vignette: "rgba(70,65,55,0.10)",
    vignetteOpacity: 0.50,
    // Phase H polish — most restrained shadow of the four presets.
    // Archival neutral should be the calmest, most confident grounding.
    //
    // Micro-Refinement Pass — opacity 0.10 → 0.085, radius 32 → 36, Y 14 → 12.
    // Already the quietest preset; trimmed one more notch so it reads as
    // a print catalogue plate rather than a wall-mounted work.
    shadow: {
      color: "#000000",
      opacity: 0.085,
      radius: 36,
      offsetY: 12,
    },
    marginScale: 1.00,
    ink: {
      primary: "#2E2D29",
      secondary: "#7A766E",
      onPrimaryBtn: "#D8D4CC",
      primaryBtnBg: "#2E2D29",
      border: "rgba(46,45,41,0.20)",
    },
    chromeBg: "#CFCAC0",
    tone: "neutral",
  },
];

export const DEFAULT_EXPORT_PRESET_ID: ExportPresetId = "gallery-white";

/**
 * getExportPreset — safe lookup with a fallback. Used everywhere the
 * mode id flows in from persisted state, deeplinks, or share targets.
 */
export function getExportPreset(id: string | undefined | null): ExportPreset {
  return EXPORT_PRESETS.find((p) => p.id === id) ?? EXPORT_PRESETS[0];
}

/**
 * EXPORT-ONLY composition spec. Completely separate from preview.
 *
 * The preview (on-screen) intentionally renders a spacious gallery-wall
 * presentation — calm breathing room, framed art floating in atmosphere.
 * That cinematic feel is correct for in-app viewing but WRONG for shared
 * files: shrunk to a WhatsApp/Instagram preview thumbnail the artwork
 * becomes microscopic and the frame stops being readable.
 *
 * The EXPORT renderer therefore uses a totally separate composition:
 *
 *   • 1080×1080 LOGICAL-POINT canvas (1:1 — the only ratio that never
 *     gets cropped by any social preview). iOS / Android automatically
 *     capture the View at the device's native DPR (typically @3× on
 *     iPhone, @3× on Pixel) so the resulting PNG is 3240×3240 px on
 *     a @3× device WITHOUT us having to render a 3240-pt view (which
 *     was crashing iOS drawViewHierarchyInRect — see RCA log).
 *   • Artwork occupies ~72% of the canvas height (no card) or ~60%
 *     (with collector card) — directly targeting a visual hierarchy
 *     where the artwork is unambiguously the visual hero even after
 *     aggressive WhatsApp / Instagram center-crops
 *   • A thin rim of the mode's atmosphere (canvas color + tightened
 *     vignettes + scaled drop shadow) is retained — enough to carry
 *     the gallery feel, not enough to compete with the artwork
 *   • Drop shadow uses preset values × EXPORT_SHADOW_MULTIPLIER (in
 *     points — iOS scales them to device pixels automatically)
 *   • FramedPhoto receives exportFillMode=true so the framed art's
 *     outer bounds EQUAL the wrapper bounds (no FramedPhoto-internal
 *     78%-of-container whitespace — that was the second root cause)
 *
 * Hierarchy lock per product brief:
 *   1. artwork + frame   (largest, sharpest, centered)
 *   2. depth / shadow    (proportional, restrained)
 *   3. atmosphere / bg   (suggestive thin rim, never the hero)
 */
/**
 * EXPORT canvas dimensions — 4:5 PORTRAIT, the Instagram-feed-native
 * aspect ratio and the safest ratio for WhatsApp / iMessage chat
 * thumbnails which preview as portrait cards (1:1 squares were getting
 * visually compressed in WhatsApp chat preview thumbnails — the
 * artwork ended up tiny in vertical chat lists).
 *
 * 4:5 ratio benefits:
 *   • Instagram feed renders at 4:5 natively — zero crop
 *   • WhatsApp chat thumbnails preview at ~4:5 — full artwork visible
 *   • iMessage inline previews honour the source aspect at 4:5
 *   • Twitter/X timeline shows ~5:4 cropped from 4:5 — still strong
 *
 * iOS / Android still capture at native DPR (typically @3×) yielding
 * a 3240×4050 px PNG on a @3× device WITHOUT us having to render a
 * 3240-pt view (which crashes iOS drawViewHierarchyInRect — see RCA).
 */
export const EXPORT_CANVAS_W = 1080;
export const EXPORT_CANVAS_H = 1350;   // 4:5 portrait
/** @deprecated kept for backwards compat — use EXPORT_CANVAS_W / EXPORT_CANVAS_H */
export const EXPORT_CANVAS_SIZE = EXPORT_CANVAS_W;
/** Logical aspect ratio used by the on-screen preview canvas so the
 *  preview's visual hierarchy mirrors what gets exported. */
export const EXPORT_CANVAS_ASPECT = EXPORT_CANVAS_H / EXPORT_CANVAS_W;

/**
 * SHARE-ASPECT PRESETS (Phase F3 P0-3 fix).
 *
 * Three discrete canvas geometries, one per social-share target family.
 * Default is "portrait" — the original 4:5 export sized for Instagram
 * portrait feed, WhatsApp profile previews, iMessage rich previews, and
 * Telegram. The "square" 1:1 is the universal-safe variant (preserved
 * intact by every crop heuristic). The "landscape" 1.91:1 survives
 * Twitter/X & Facebook link-card cropping without losing the artwork's
 * vertical extent.
 *
 * All three preserve the canvas WIDTH at 1080 logical points so iOS
 * captureRef and Android view-shot keep the same memory footprint and
 * DPR scaling behavior. Height varies per aspect.
 */
export type ShareAspect = "square" | "portrait" | "landscape";

export const SHARE_ASPECT_DIMS: Record<ShareAspect, { w: number; h: number }> = {
  square:    { w: 1080, h: 1080 },  // 1:1
  portrait:  { w: 1080, h: 1350 },  // 4:5 (default — IG / WhatsApp / iMessage)
  landscape: { w: 1620, h: 850 },   // 1.91:1 (Twitter / Facebook link card)
};

/** Default share aspect — preserved behaviour from pre-toggle exports. */
export const DEFAULT_SHARE_ASPECT: ShareAspect = "portrait";

/**
 * MOBILE-SHARE LAYOUT CONSTANTS — Phase E7 (WhatsApp side-clip fix).
 *
 * The previous 0.90 horizontal max-width allowed the artwork's frame
 * to land within 5% of each canvas edge. WhatsApp's preview rendering
 * applies internal side cropping + rounded corner masking + thumbnail
 * edge trimming on TOP of the platform crop — the artwork's left edge
 * was disappearing into that trim region.
 *
 * NEW: STRICT HORIZONTAL SAFE ZONES — 11% padding on each side, so the
 * artwork's max width is 0.78 of the canvas width = 842pt of 1080. The
 * remaining 22% horizontal rim (11% each side) absorbs WhatsApp's
 * thumbnail edge trimming + rounded corner masking + iMessage rounded
 * bubble crop. The card width matches so the placard typography also
 * lives inside the protected region.
 */
const ARTWORK_TARGET_HEIGHT_NO_CARD = 0.78;
const ARTWORK_TARGET_HEIGHT_WITH_CARD = 0.68;
const ARTWORK_MAX_WIDTH_PCT = 0.78;    // STRICT — 11% safe rim each side
const TOP_MARGIN_PCT_NO_CARD = 0.11;
const TOP_MARGIN_PCT_WITH_CARD = 0.10;
const CARD_HEIGHT_PCT = 0.16;

// ─── LANDSCAPE COMPOSITION REFINEMENT ──────────────────────────────
//
// The landscape canvas (1620 × 850, 1.91:1) is so wide-and-shallow
// that the portrait/square constants above produce a visually undersized
// framed piece floating in excess horizontal dead-space. Wide formats
// amplify empty-space perception — what reads as "calm breathing room"
// at 4:5 reads as "tiny artwork lost on a wall" at 1.91:1.
//
// Landscape composition philosophy: PANORAMIC GALLERY PRESENTATION.
// Tighter safe rim, near-full vertical budget, restrained shadow spread.
// Result: the artwork gains cinematic exhibition presence instead of
// shrinking into the background.
//
// Calibration vs portrait (per user spec — stronger visual presence,
// NOT maximal fill, NEVER edge-to-edge or poster-like):
//   • Horizontal rim 11% → 6% per side  → artwork occupies 88% width
//     (vs 78%). Each piece still has a calm 96 px atmospheric rim on
//     the 1620-px canvas — never cramped.
//   • Vertical budget 78% → 92% no-card → artwork uses 782 px of the
//     850 px canvas (vs 663 px). The remaining 68 px split equally
//     above/below keeps the composition centered without dead-space.
//   • With-card vertical 68% → 74% so the card still seats cleanly in
//     the lower 16% region with a small breathing gap above.
//   • Shadow multiplier 1.30 → 1.05 in landscape ONLY — wide formats
//     don't need the extra spread for social-share read-through, and
//     a wider shadow eats into the precious horizontal margin.
//   • With-card top margin 0.10 → 0.07 — pulls the artwork up a touch
//     so the card has its full 16% lower-region budget without crowding.
//
// Square and Portrait remain untouched (they read well at their
// existing 78%/78%/1.30 calibration).
const ARTWORK_MAX_WIDTH_PCT_LANDSCAPE = 0.88;
const ARTWORK_TARGET_HEIGHT_NO_CARD_LANDSCAPE = 0.92;
const ARTWORK_TARGET_HEIGHT_WITH_CARD_LANDSCAPE = 0.74;
const TOP_MARGIN_PCT_WITH_CARD_LANDSCAPE = 0.07;
const EXPORT_SHADOW_MULTIPLIER_LANDSCAPE = 1.05;
const CARD_WIDTH_PCT = 0.78;           // matches artwork safe zone
const CARD_BOTTOM_MARGIN_PCT = 0.04;

/**
 * VISIBLE_SAFE_AREA — kept for reference & legacy documentation only.
 * The new layout directly targets visual percentages (above) and does
 * NOT use a unified safe-area bounding box. Shadows are intentionally
 * permitted to extend past these bounds because shadow clipping reads
 * as natural lighting in social previews, while artwork clipping reads
 * as broken composition.
 */
export const VISIBLE_SAFE_AREA = 0.82;

/**
 * Shadow-multiplier applied to the preset's preview shadow values when
 * we render for export. The preview shadow was tuned against a ~523px
 * canvas. The export canvas is 1080px (logical points). Without scaling,
 * the same shadow would look proportionally tiny under the much-larger
 * artwork.
 *
 * Reduced from 2.5× → 1.6× in the Phase E4 rebalance: the new artwork
 * sizes are 10–15% larger, so the proportional shadow extent stays
 * visually identical while leaving more breathing room above/below the
 * artwork for the natural shadow tail.
 */
const EXPORT_SHADOW_MULTIPLIER = 1.3;

/**
 * COLLECTOR-CARD WHISPER DAMPENING — Micro-Refinement Pass.
 *
 * Per user direction, the two export modes carry different emotional
 * weight in their shadow:
 *
 *   • Frame-only mode → archival grounding. The artwork sits on a wall
 *     and the shadow communicates that physical relationship.
 *   • Collector-card mode → whisper-soft. The composition is now a
 *     printed catalogue plate (artwork above, placard below), and a
 *     printed plate should not cast a wall-shadow. The shadow becomes
 *     a faint paper-on-paper hint, not a hung-on-wall drop.
 *
 * Applied uniformly across all 4 presets and both share aspects when
 * withCollectorCard=true:
 *   • opacity × 0.72 (whisper)
 *   • radius  × 1.10 (wider, airier diffusion)
 *   • offsetY × 0.85 (sits closer to the artwork, less "hung" feeling)
 */
const CARD_SHADOW_OPACITY_DAMPEN = 0.72;
const CARD_SHADOW_RADIUS_LIFT = 1.10;
const CARD_SHADOW_OFFSET_DAMPEN = 0.85;

export type ExportComposition = {
  /** Canvas width in logical points (1080 for 4:5 portrait export). */
  canvasW: number;
  /** Canvas height in logical points (1350 for 4:5 portrait export). */
  canvasH: number;
  /** @deprecated kept for backwards-compat — equals canvasW. */
  canvasSize: number;
  artworkW: number;
  artworkH: number;
  /** Absolute Y of artwork center in canvas coordinates (logical points). */
  artworkCenterY: number;
  /** Absolute X of artwork center in canvas coordinates. Was implicit
   * canvasW/2 before E15; now the artwork shifts LEFT in with-card
   * mode to make room for the side metadata, so callers MUST use this
   * value rather than re-centering manually. */
  artworkCenterX: number;
  vignetteTL: number;
  vignetteBR: number;
  shadow: {
    color: string;
    opacity: number;
    radius: number;
    offsetY: number;
  };
  /** Card layout — populated ONLY when withCollectorCard=true. */
  card?: {
    /** Top-left X of the card in canvas coordinates. */
    x: number;
    /** Top-left Y of the card in canvas coordinates. */
    y: number;
    w: number;
    h: number;
  };
};

/**
 * Collector card design constants. The card is a quiet editorial placard
 * — a thin hairline rule above, then the frame archetype as a display
 * line, then a sub-line carrying material · print size. The card now
 * occupies 20% of the canvas height (~216pt at 1080²) per the Phase E4
 * mobile-share rebalance — see CARD_HEIGHT_PCT / CARD_WIDTH_PCT above
 * for the exact layout values used by `getExportComposition`.
 */

/**
 * getExportComposition — export sizing math with the protected-bounds
 * safe-area guarantee.
 *
 *   SAFE-AREA PRIORITY (locked product rule):
 *     1. artwork
 *     2. mat
 *     3. frame
 *     4. shadow padding
 *     5. atmosphere / background
 *
 *   Tiers 1–4 are NEVER cropped. When the protected perimeter
 *   (artwork + shadow padding) cannot fit inside the safe export
 *   budget (canvas - 4% minimum rim each side), the entire artwork
 *   + shadow scale DOWN proportionally so nothing is clipped. The
 *   atmospheric rim absorbs the size loss, never the artwork.
 *
 * All values returned are in LOGICAL POINTS. iOS / Android capture at
 * native DPR — typically @3× on phones → 3240×3240 px PNG.
 */
export function getExportComposition(
  preset: ExportPreset,
  sizeAspect: number,
  withCollectorCard: boolean = false,
  shareAspect: ShareAspect = DEFAULT_SHARE_ASPECT,
  cardHeightMultiplier: number = 1.0,
): ExportComposition {
  const dims = SHARE_ASPECT_DIMS[shareAspect];
  const canvasW = dims.w;
  const canvasH = dims.h;
  const isLandscape = shareAspect === "landscape";

  // ─── Step 1 — Target artwork height from the visual hierarchy ────
  // Height-driven targeting since the export canvas is portrait (4:5).
  // Artwork occupies 68-78% of canvas HEIGHT — meeting user's 65-75%
  // visible-thumbnail spec after platform crops.
  //
  // F3 P0-3 — When the canvas is landscape (1.91:1), height is so
  // shallow that a height-driven target produces a tiny artwork. Drive
  // by WIDTH instead and let height follow the photo aspect. Same
  // intent (artwork dominant, atmospheric rim), different axis.
  //
  // Phase L1 (Landscape Refinement) — landscape mode now uses tighter
  // safe-area constants (88% width / 92% height / 1.05× shadow) for
  // panoramic gallery presence instead of "tiny artwork on a wide wall".
  // Portrait + square preserve their existing 78%/78%/1.30 calibration.
  const heightTargetPct = isLandscape
    ? (withCollectorCard
      ? ARTWORK_TARGET_HEIGHT_WITH_CARD_LANDSCAPE
      : ARTWORK_TARGET_HEIGHT_NO_CARD_LANDSCAPE)
    : (withCollectorCard
      ? ARTWORK_TARGET_HEIGHT_WITH_CARD
      : ARTWORK_TARGET_HEIGHT_NO_CARD);
  const widthPctActive = isLandscape
    ? ARTWORK_MAX_WIDTH_PCT_LANDSCAPE
    : ARTWORK_MAX_WIDTH_PCT;

  let artworkH: number;
  let artworkW: number;
  if (isLandscape) {
    // Width-driven (canvas width is the longest axis).
    artworkW = canvasW * widthPctActive;
    artworkH = artworkW / Math.max(sizeAspect, 0.1);
    // If photo is wider than landscape canvas, cap by canvas height.
    const heightCap = canvasH * heightTargetPct;
    if (artworkH > heightCap) {
      const k = heightCap / artworkH;
      artworkH = heightCap;
      artworkW = artworkW * k;
    }
  } else {
    // Height-driven (portrait / square — height is the constrained axis).
    artworkH = canvasH * heightTargetPct;
    artworkW = artworkH * sizeAspect;
    // Width cap — wide aspect ratios (landscape, panoramic) would
    // otherwise spill past the 90% horizontal envelope. When width
    // hits the cap, height shrinks proportionally to keep print aspect.
    const widthCap = canvasW * widthPctActive;
    if (artworkW > widthCap) {
      const k = widthCap / artworkW;
      artworkW = widthCap;
      artworkH = artworkH * k;
    }
  }

  // ─── Step 2 — Shadow extent (decorative, may extend into rim) ────
  // Shadows are NOT part of the protected bounds — they extend past
  // the artwork into the canvas rim because shadow clipping reads as
  // natural lighting in social previews, while artwork clipping reads
  // as broken composition.
  //
  // Phase L1 — landscape mode uses a tighter 1.05× multiplier (vs the
  // default 1.30×) because the wide format already reads shadows
  // clearly without extra spread, and trimming the spread reclaims
  // horizontal margin for the artwork.
  const shadowMult = isLandscape
    ? EXPORT_SHADOW_MULTIPLIER_LANDSCAPE
    : EXPORT_SHADOW_MULTIPLIER;
  const shadowRadius = preset.shadow.radius * shadowMult;
  const shadowOffsetY = preset.shadow.offsetY * shadowMult;

  // Micro-Refinement Pass — collector-card mode whispers. The composition
  // becomes a printed catalogue plate, not a hung wall piece, so the
  // shadow should not announce itself. Frame-only mode retains the full
  // archival grounding tuned per preset.
  const cardOp = withCollectorCard ? CARD_SHADOW_OPACITY_DAMPEN : 1;
  const cardRad = withCollectorCard ? CARD_SHADOW_RADIUS_LIFT : 1;
  const cardOff = withCollectorCard ? CARD_SHADOW_OFFSET_DAMPEN : 1;

  // ─── Step 3 — Horizontal & vertical placement ────────────────────
  //
  // E15 — Side-metadata layout. The collector card was previously
  // pinned BELOW the artwork, full-canvas-width, occupying the lower
  // 16% of the canvas. Per the museum-wall-label refinement the card
  // now sits to the RIGHT of the artwork, with its bottom aligned to
  // the artwork's bottom edge. The artwork shifts slightly LEFT so
  // the artwork+card pair reads as centered together rather than
  // artwork-centered + card-attached.
  //
  // Constants (kept inline for tractability since this is the only
  // call site that needs them):
  //   SIDE_CARD_WIDTH_PCT  — narrow band: 22% of canvas width
  //   SIDE_CARD_GAP_PCT    — breathing gap artwork → card: 3% of canvasW
  //   SIDE_CARD_HEIGHT_PCT — fraction of artwork height the card uses:
  //                          50% (lower-right quadrant + a touch above)
  //
  // For frame-only mode (no card), artwork remains centered.
  const SIDE_CARD_WIDTH_PCT = 0.22;
  const SIDE_CARD_GAP_PCT = 0.03;
  const SIDE_CARD_HEIGHT_FRAC = 0.55;

  // Allowance — if the artwork is already wide, we may need to shrink
  // it further to make room for the side card without overflowing the
  // canvas. Reserve (card + gap) of horizontal budget.
  let artworkLeft: number;
  let cardX: number | undefined;
  let cardY: number | undefined;
  let cardW: number | undefined;
  let cardH: number | undefined;

  const topMarginPct = withCollectorCard
    ? (isLandscape ? TOP_MARGIN_PCT_WITH_CARD_LANDSCAPE : TOP_MARGIN_PCT_WITH_CARD)
    : TOP_MARGIN_PCT_NO_CARD;
  const topMargin = canvasH * topMarginPct;

  if (withCollectorCard) {
    // Side-metadata layout. Compute card geometry first so we can clamp
    // the artwork width if the pair would overflow the canvas.
    cardW = canvasW * SIDE_CARD_WIDTH_PCT;
    const gap = canvasW * SIDE_CARD_GAP_PCT;

    // Reserve horizontal budget for card+gap. If the artwork is wider
    // than canvasW - cardW - gap - 2*minMargin, scale it down.
    const minHorizMargin = canvasW * 0.04;
    const reservedRight = cardW + gap + minHorizMargin;
    const maxArtworkW = canvasW - reservedRight - minHorizMargin;
    if (artworkW > maxArtworkW) {
      const k = maxArtworkW / artworkW;
      artworkW = maxArtworkW;
      artworkH = artworkH * k;
    }

    // Center the artwork+gap+card pair horizontally.
    const pairW = artworkW + gap + cardW;
    artworkLeft = (canvasW - pairW) / 2;
    cardX = artworkLeft + artworkW + gap;

    // Card height — a fraction of artwork height, pinned to the
    // artwork's bottom (so the last line lands at the same Y as the
    // bottom edge of the moulding).
    cardH = artworkH * SIDE_CARD_HEIGHT_FRAC;
    const artworkTop = topMargin;
    cardY = artworkTop + artworkH - cardH;
  } else {
    artworkLeft = (canvasW - artworkW) / 2;
  }

  // Vertical placement of the artwork. In with-card mode the artwork
  // pins to the top margin (same as the legacy below-card layout) so
  // the card has space to grow at the lower-right. In no-card mode it
  // centers vertically.
  const artworkCenterY = withCollectorCard
    ? topMargin + artworkH / 2
    : canvasH / 2;

  const artworkCenterX = artworkLeft + artworkW / 2;

  // ─── Step 4 — Card placement object ──────────────────────────────
  let card: ExportComposition["card"] | undefined;
  if (withCollectorCard && cardX != null && cardY != null && cardW != null && cardH != null) {
    card = { x: cardX, y: cardY, w: cardW, h: cardH };
  }

  return {
    canvasW,
    canvasH,
    canvasSize: canvasW, // legacy alias
    artworkW: Math.round(artworkW),
    artworkH: Math.round(artworkH),
    artworkCenterY: Math.round(artworkCenterY),
    artworkCenterX: Math.round(artworkCenterX),
    vignetteTL: 420,
    vignetteBR: 500,
    shadow: {
      color: preset.shadow.color,
      opacity: preset.shadow.opacity * cardOp,
      radius: shadowRadius * cardRad,
      offsetY: shadowOffsetY * cardOff,
    },
    card,
  };
}

export type CanvasComposition = {
  previewBudgetW: number;
  previewBudgetH: number;
  /** Scaled studio shadow values for the chosen DPR (1× or 3×). */
  shadow: {
    color: string;
    opacity: number;
    radius: number;
    offsetY: number;
  };
};

/**
 * getCanvasComposition — composition intelligence.
 *
 * Decides how much room the framed artwork takes inside the canvas,
 * how soft its drop shadow is, and how those values scale up at hi-res
 * capture time. The decisions blend three inputs:
 *
 *   • preset.marginScale  — atmospheric breathing baseline (Charcoal
 *     Studio gets a touch more room so the frame "floats" on dark;
 *     Warm Paper gets a touch less so the editorial layout feels dense).
 *
 *   • sizeAspect (w/h)    — portrait artwork needs more vertical
 *     breathing room, landscape needs more horizontal room. Square
 *     is the balanced baseline.
 *
 *   • profileDepth        — slim mouldings sit closer to edges naturally;
 *     gallery-depth mouldings need extra surround so they don't feel
 *     crammed against the vignette.
 *
 * The function returns the budget AT THE GIVEN SCALE — pass scale=1 for
 * the on-screen preview, scale=3 for the hi-res capture. Shadow blur
 * and offset are scaled the same way so the captured PNG is true-pixel
 * sharp at print resolution rather than a blurry up-sample.
 */
export function getCanvasComposition(args: {
  preset: ExportPreset;
  canvasW: number;
  canvasH: number;
  sizeAspect: number; // print width / height
  profileDepth?: "slim" | "medium" | "gallery";
  scale: number;
  /** When true, reduce the artwork's vertical budget so a collector
   * card can render beneath it without shifting the canvas layout. */
  withCollectorCard?: boolean;
}): CanvasComposition {
  const { preset, canvasW, canvasH, sizeAspect, profileDepth = "medium", scale, withCollectorCard = false } = args;

  // Baseline budget — mirrors the export composition's visual hierarchy
  // (78%/68% height target on the export side) so the on-screen preview
  // previews EXACTLY what the user will share. Phase E11 — bumped from
  // 0.82/0.72 → 0.90/0.82 so the framed composition occupies ~58-65%
  // of the visible canvas area (per user spec 55-70%). This eliminates
  // the "AFTER feels tiny" perception: the artwork content (which is
  // ~78% of the budget) now lands at a visually dominant size rather
  // than a small centered island.
  //
  // Phase L1 (Landscape Preview Parity) — when the preview canvas is
  // landscape (canvasW / canvasH > 1.5 ≈ 1.91:1 share aspect), tighten
  // the budget so the framed piece inside the preview reads with the
  // same panoramic confidence as the exported file. Mirrors the
  // export-side landscape constants (88% width / 92% height / 74% with
  // card) so preview ↔ export are emotionally identical.
  const previewIsLandscape = canvasW > canvasH * 1.5;
  let widthPct: number;
  let heightPct: number;
  if (previewIsLandscape) {
    widthPct = 0.96;                              // tight rim — mirrors export 88% + a small preview-only buffer
    heightPct = withCollectorCard ? 0.74 : 0.92;  // claim near-full vertical budget
  } else {
    widthPct = 0.90;
    heightPct = withCollectorCard ? 0.68 : 0.82;
  }

  // Aspect-driven asymmetry — within ±4%, never more (we want
  // composition that feels INTENTIONAL, not lopsided).
  if (sizeAspect < 0.85) {
    // Portrait — bias horizontal margin in, vertical out.
    widthPct *= 0.94;
    heightPct *= 1.02;
  } else if (sizeAspect > 1.20) {
    // Landscape — bias horizontal out, vertical in.
    widthPct *= 1.00;
    heightPct *= 0.96;
  }

  // Frame-depth modulation — gallery mouldings need slightly more space.
  if (profileDepth === "gallery") {
    widthPct *= 0.97;
    heightPct *= 0.97;
  } else if (profileDepth === "slim") {
    widthPct *= 1.01;
    heightPct *= 1.01;
  }

  // Apply preset's atmospheric margin multiplier.
  widthPct *= preset.marginScale;
  heightPct *= preset.marginScale;

  // Micro-Refinement Pass — collector-card mode whispers (preview mirrors
  // export). See getExportComposition for the rationale. Shadow opacity,
  // radius, and offset are dampened identically so preview ↔ export are
  // emotionally identical.
  const cardOp = withCollectorCard ? CARD_SHADOW_OPACITY_DAMPEN : 1;
  const cardRad = withCollectorCard ? CARD_SHADOW_RADIUS_LIFT : 1;
  const cardOff = withCollectorCard ? CARD_SHADOW_OFFSET_DAMPEN : 1;

  return {
    previewBudgetW: Math.round(canvasW * widthPct),
    previewBudgetH: Math.round(canvasH * heightPct),
    shadow: {
      color: preset.shadow.color,
      opacity: preset.shadow.opacity * cardOp,
      radius: preset.shadow.radius * scale * cardRad,
      offsetY: preset.shadow.offsetY * scale * cardOff,
    },
  };
}
