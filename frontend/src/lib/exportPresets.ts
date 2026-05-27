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
 *   • Square 1080×1080 canvas (the only ratio that never gets cropped
 *     by any social preview — IG / WhatsApp / iMessage / Twitter all
 *     respect 1:1)
 *   • Artwork occupies EXPORT_ARTWORK_WIDTH (88%) of the square so it
 *     is unambiguously the visual hero
 *   • A thin rim of the mode's atmosphere (canvas color + tightened
 *     vignettes + scaled drop shadow) is retained — enough to carry
 *     the gallery feel, not enough to compete with the artwork
 *   • Drop shadow scales proportionally to the artwork box so the
 *     floating-presentation language stays identical to preview but
 *     proportionally larger (it has more room to breathe at 1080²)
 *
 * Hierarchy lock per product brief:
 *   1. artwork + frame   (largest, sharpest, centered)
 *   2. depth / shadow    (proportional, restrained)
 *   3. atmosphere / bg   (suggestive thin rim, never the hero)
 */
export const EXPORT_CANVAS_SIZE = 1080;       // 1:1 square
export const EXPORT_ARTWORK_WIDTH = 0.88;     // 88% of canvas
export const EXPORT_HI_RES_SCALE = 3;         // → 3240×3240 final PNG

/**
 * Shadow-multiplier applied to the preset's preview shadow values when
 * we render for export. The preview shadow was tuned against a ~523px
 * canvas. The export canvas is 1080px. Without scaling, the same shadow
 * would look proportionally tiny under the much-larger artwork. 2.5×
 * keeps the floating-presentation feel identical between preview and
 * export — a frame that "rests" on the wall in preview also "rests"
 * in the export, just at a larger native size.
 */
const EXPORT_SHADOW_MULTIPLIER = 2.5;

export type ExportComposition = {
  canvasSize: number;        // 1080 or 3240
  artworkW: number;          // actual artwork box width (aspect-preserving)
  artworkH: number;          // actual artwork box height
  vignetteTL: number;        // top-left vignette radius
  vignetteBR: number;        // bottom-right vignette radius
  shadow: {
    color: string;
    opacity: number;
    radius: number;
    offsetY: number;
  };
};

/**
 * getExportComposition — the export-only sizing math.
 *
 *   preset      — which mode's atmosphere to render (canvas / vignette /
 *                 shadow language)
 *   sizeAspect  — the print's width / height (16/20 = 0.8 portrait,
 *                 20/16 = 1.25 landscape). The artwork box is sized to
 *                 the largest rectangle that fits inside the 88% budget
 *                 while preserving this aspect.
 *   scale       — 1 for lo-res / fallback, EXPORT_HI_RES_SCALE for the
 *                 primary social-grade PNG.
 *
 * Returns ALL the px values needed to render ExportCanvas at the chosen
 * scale. Everything is calculated in absolute px (not percentages) so
 * the React/native renderer doesn't have to do any flex math during the
 * capture — eliminates an entire class of mount-race issues that hurt
 * the previous on-screen capture.
 */
export function getExportComposition(
  preset: ExportPreset,
  sizeAspect: number,
  scale: number,
): ExportComposition {
  const canvasSize = EXPORT_CANVAS_SIZE * scale;
  const artworkBudget = canvasSize * EXPORT_ARTWORK_WIDTH;

  // Fit the artwork's natural aspect ratio inside the 88% × 88% budget,
  // centered. Portrait prints become narrower; landscape become shorter.
  // Square prints fill the budget exactly.
  let artworkW: number;
  let artworkH: number;
  if (sizeAspect >= 1) {
    // Landscape or square — width-bounded.
    artworkW = artworkBudget;
    artworkH = artworkBudget / sizeAspect;
  } else {
    // Portrait — height-bounded.
    artworkH = artworkBudget;
    artworkW = artworkBudget * sizeAspect;
  }

  return {
    canvasSize,
    artworkW: Math.round(artworkW),
    artworkH: Math.round(artworkH),
    // Tightened vignettes — they still carry mode atmosphere but at the
    // square scale they need to be relatively smaller than in preview
    // so they don't visually rim the artwork.
    vignetteTL: Math.round(380 * scale),
    vignetteBR: Math.round(460 * scale),
    shadow: {
      color: preset.shadow.color,
      opacity: preset.shadow.opacity,
      radius: preset.shadow.radius * EXPORT_SHADOW_MULTIPLIER * scale,
      offsetY: preset.shadow.offsetY * EXPORT_SHADOW_MULTIPLIER * scale,
    },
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
}): CanvasComposition {
  const { preset, canvasW, canvasH, sizeAspect, profileDepth = "medium", scale } = args;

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
