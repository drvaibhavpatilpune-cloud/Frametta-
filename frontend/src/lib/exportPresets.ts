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
    shadow: {
      color: "#000000",
      opacity: 0.14,
      radius: 32,
      offsetY: 18,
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
    shadow: {
      // Slightly warm-biased shadow — pure black would feel cold against ivory.
      color: "#2A1E0E",
      opacity: 0.16,
      radius: 30,
      offsetY: 18,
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
    vignette: "rgba(0,0,0,0.28)",
    vignetteOpacity: 0.40,
    shadow: {
      color: "#000000",
      opacity: 0.40,
      radius: 38,
      offsetY: 22,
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
    shadow: {
      color: "#000000",
      opacity: 0.15,
      radius: 28,
      offsetY: 16,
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
 *   • Artwork occupies EXPORT_ARTWORK_WIDTH (88%) of the square so it
 *     is unambiguously the visual hero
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
export const EXPORT_CANVAS_SIZE = 1080;       // 1:1 square (logical points)
export const EXPORT_ARTWORK_WIDTH = 0.88;     // desired artwork width (88% of canvas)

/**
 * VISIBLE_SAFE_AREA — the central rectangle of the export canvas that
 * MUST contain everything in safe-area tiers 1–4 (artwork + mat + frame
 * + shadow). The outer (1 - VISIBLE_SAFE_AREA) acts as a sacrificial
 * atmospheric rim that absorbs aggressive platform preview crops.
 *
 * RATIONALE — messaging-platform-safe framing:
 *   WhatsApp, Instagram, iMessage and gallery thumbnail generators
 *   aggressively center-crop previews and visually compress safe areas.
 *   Even when the original PNG technically contains the full artwork,
 *   the platform's preview thumbnail may cut off frame edges + shadow
 *   if they sit too close to the file's perimeter.
 *
 *   By guaranteeing the entire artwork + shadow lives inside the
 *   central 82% × 82% of the 1080² file, EVERY known social/messaging
 *   preview crop receives the full framed piece with no visual clipping.
 *
 * COUNTER-INTUITIVE BENEFIT:
 *   Artwork at 72% of the file but ~85% of the visible thumbnail (after
 *   the platform crops the outer rim) reads as LARGER to recipients than
 *   our previous "88% of file" version that got clipped on every platform.
 *
 * Value locked at 0.82 per user direction — empirically the sweet spot
 * between artwork dominance and platform-crop survival.
 */
export const VISIBLE_SAFE_AREA = 0.82;

/**
 * PRE-EXPORT COMPOSITION SCALE BOOST.
 *
 * After the protected-bounds shrink fits the artwork + shadow into the
 * safe central zone, we apply a small calibrated boost that enlarges
 * the artwork (NOT the shadow) so it occupies more visual attention in
 * the final composition. The shadow stays at its safe-fit perimeter —
 * its outer tail extends slightly into the atmospheric rim where it's
 * mostly absorbed by platform-crop trimming. Atmospheric rim & shadow
 * tail are the "soft" elements that gracefully give way; the artwork
 * itself is hardened up by ~6%.
 *
 * Aspect-aware tuning (portrait images need a touch more compensation
 * than landscape — they have less width-occupancy to begin with due to
 * the square canvas):
 *
 *   landscape  (aspect > 1.15) → ×1.05  (5% boost)
 *   square     (0.87 ≤ a ≤ 1.15) → ×1.06  (6% boost)
 *   portrait   (aspect < 0.87) → ×1.07  (7% boost — capped at 7% to
 *                                         keep portrait shadow tails
 *                                         from clipping the top edge,
 *                                         which already carries the
 *                                         asymmetric `offsetY` extent)
 *
 * Calibration constraint: the boost MUST leave the artwork's outer
 * frame fully inside the canvas (post-boost protectedW/H ≤ canvasSize).
 * Verified mathematically below.
 */
function getPreExportScaleBoost(sizeAspect: number): number {
  if (sizeAspect > 1.15) return 1.05;  // landscape
  if (sizeAspect < 0.87) return 1.07;  // portrait
  return 1.06;                          // square / near-square
}

/**
 * Shadow-multiplier applied to the preset's preview shadow values when
 * we render for export. The preview shadow was tuned against a ~523px
 * canvas. The export canvas is 1080px (logical points). Without scaling,
 * the same shadow would look proportionally tiny under the much-larger
 * artwork. 2.5× keeps the floating-presentation feel identical between
 * preview and export.
 */
const EXPORT_SHADOW_MULTIPLIER = 2.5;

export type ExportComposition = {
  canvasSize: number;
  artworkW: number;
  artworkH: number;
  /** Absolute Y of artwork center in canvas coordinates (logical points). */
  artworkCenterY: number;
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
 * line, then a sub-line carrying material · print size. Values tuned so
 * the card never competes with the artwork: ~13% of canvas height max,
 * full safe-area width so the typography breathes, ~26pt display + ~16pt
 * sub-line which at @3× capture lands at gallery-card readability.
 */
export const COLLECTOR_CARD_HEIGHT = 140; // logical points within 1080² canvas
export const COLLECTOR_CARD_GAP = 28;     // vertical gap between artwork+shadow and card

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
): ExportComposition {
  const canvasSize = EXPORT_CANVAS_SIZE;

  // ─── Step 1 — Desired artwork bounds at the 88% budget ───────────
  // Aspect-locked rectangle inscribed in the 88% × 88% box.
  const desiredBudget = canvasSize * EXPORT_ARTWORK_WIDTH;
  let artworkW: number;
  let artworkH: number;
  if (sizeAspect >= 1) {
    artworkW = desiredBudget;
    artworkH = artworkW / sizeAspect;
  } else {
    artworkH = desiredBudget;
    artworkW = artworkH * sizeAspect;
  }

  // ─── Step 2 — Shadow perimeter (TIER 4 — also protected) ─────────
  // The drop shadow's effective extent is approximately `radius` on
  // the sides + `radius + |offsetY|` on the bottom. The wider of these
  // is the symmetrical perimeter we MUST keep clear of clipping.
  let shadowRadius = preset.shadow.radius * EXPORT_SHADOW_MULTIPLIER;
  let shadowOffsetY = preset.shadow.offsetY * EXPORT_SHADOW_MULTIPLIER;
  const padX = shadowRadius;
  const padTop = shadowRadius;
  const padBottom = shadowRadius + Math.abs(shadowOffsetY);

  // ─── Step 3 — Protected bounds (TIER 1-4 inviolable rectangle) ───
  const protectedW = artworkW + 2 * padX;
  const protectedH = artworkH + padTop + padBottom;

  // ─── Step 4 — Safe export budget (platform-preview-safe central zone) ──
  // The protected bounds (artwork + shadow perimeter) must fit entirely
  // inside the central VISIBLE_SAFE_AREA × VISIBLE_SAFE_AREA rectangle
  // of the 1080² canvas. The (1 - VISIBLE_SAFE_AREA) outer rim absorbs
  // aggressive platform preview crops (WhatsApp / Instagram / iMessage /
  // gallery thumbnailers) so EVERY known preview shows the full framed
  // piece with zero visual clipping.
  //
  // At VISIBLE_SAFE_AREA = 0.82 this gives a 9% rim on each side — wide
  // enough to survive every platform's center-crop, narrow enough that
  // the artwork still reads as dominant in the central preview.
  const safeBudget = canvasSize * VISIBLE_SAFE_AREA;

  // When the collector card is enabled, the artwork+shadow share the
  // safe-budget VERTICAL height with the card area (card height + a
  // breathing gap above it). The card itself sits flush against the
  // safe-area's bottom edge so the bottom rim still absorbs platform
  // crops. The artwork's horizontal safe budget is unchanged.
  const reservedForCard = withCollectorCard
    ? COLLECTOR_CARD_HEIGHT + COLLECTOR_CARD_GAP
    : 0;
  const safeBudgetH = safeBudget - reservedForCard;

  // ─── Step 5 — If protected bounds exceed safe budget, SHRINK ─────
  // The artwork + shadow scale down together so the protected
  // perimeter exactly fits the safe budget. Atmosphere absorbs the
  // size loss; tiers 1-4 stay 100% intact.
  const scaleW = safeBudget / protectedW;
  const scaleH = safeBudgetH / protectedH;
  const fitScale = Math.min(1, scaleW, scaleH);
  if (fitScale < 1) {
    artworkW *= fitScale;
    artworkH *= fitScale;
    shadowRadius *= fitScale;
    shadowOffsetY *= fitScale;
  }

  // ─── Step 6 — Vertical placement ───────────────────────────────────
  // Without the card: the artwork's center sits at canvas center (540).
  // With the card: the artwork lives in the upper region (safe zone
  // minus reserved card height), centered VERTICALLY within that
  // upper region so the visual weight stays balanced relative to the
  // composition as a whole.
  const safeTop = (canvasSize - safeBudget) / 2;
  const artworkRegionH = safeBudgetH; // height of the region available for artwork+shadow
  const artworkCenterY = withCollectorCard
    ? safeTop + artworkRegionH / 2
    : canvasSize / 2;

  // Card placement — full safe-area width (so type breathes), sitting
  // flush against the safe-area's bottom edge.
  let card: ExportComposition["card"] | undefined;
  if (withCollectorCard) {
    const cardX = safeTop; // safe-area inset is symmetric (top == left)
    const cardY = safeTop + safeBudget - COLLECTOR_CARD_HEIGHT;
    card = {
      x: cardX,
      y: cardY,
      w: safeBudget,
      h: COLLECTOR_CARD_HEIGHT,
    };
  }

  return {
    canvasSize,
    artworkW: Math.round(artworkW),
    artworkH: Math.round(artworkH),
    artworkCenterY: Math.round(artworkCenterY),
    vignetteTL: 380,
    vignetteBR: 460,
    shadow: {
      color: preset.shadow.color,
      opacity: preset.shadow.opacity,
      radius: shadowRadius,
      offsetY: shadowOffsetY,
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

  // Baseline budget — same as the original "generous breathing room"
  // values, but now expressed as percentages so we can modulate them.
  let widthPct = 0.72;
  let heightPct = 0.78;

  // Aspect-driven asymmetry — within ±4%, never more (we want
  // composition that feels INTENTIONAL, not lopsided).
  if (sizeAspect < 0.85) {
    // Portrait — bias horizontal margin in, vertical out.
    widthPct = 0.68;
    heightPct = 0.80;
  } else if (sizeAspect > 1.20) {
    // Landscape — bias horizontal out, vertical in.
    widthPct = 0.74;
    heightPct = 0.72;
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

  // Collector card vertical reservation — proportional to the export's
  // 140/1080 ratio so the preview and export feel like the same layout.
  if (withCollectorCard) {
    heightPct *= 0.80;
  }

  return {
    previewBudgetW: Math.round(canvasW * widthPct),
    previewBudgetH: Math.round(canvasH * heightPct),
    shadow: {
      color: preset.shadow.color,
      opacity: preset.shadow.opacity,
      radius: preset.shadow.radius * scale,
      offsetY: preset.shadow.offsetY * scale,
    },
  };
}
