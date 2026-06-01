/**
 * wallRecommendation.ts — Display Advisor recommendation engine.
 *
 * Pure-logic module. No React, no UI. Takes the artwork's framed
 * dimensions + frame catalogue entry and produces a structured
 * recommendation the Display Advisor screen can render into a
 * professional assessment with concrete, decision-quality data.
 *
 * REPOSITIONING (June 2025): the prior version surfaced editorial
 * Curator Notes + Room Suitability star ratings. Both were
 * deprecated by user feedback as "arbitrary" and "skim-friendly,
 * decision-poor". The engine now produces:
 *
 *   1. Tier classification (XS/S/M/L/XL) + visual presence label.
 *   2. Wall-fit range (min / ideal / max).
 *   3. Display Impact Score — Artwork Scale / Frame Presence /
 *      Mat Balance / Wall Readiness / Overall (0–100). Computed
 *      from real properties; transparent, no LLM, stable.
 *   4. Print-size upgrade ladder — three larger standard sizes
 *      matching the artwork's aspect ratio, each tagged with an
 *      impact label + star rating.
 *   5. Collector Readiness — checklist + score from the
 *      artwork's PlacardMetadata.
 *   6. Placement Advice — concise bullets: Best Use / Avoid /
 *      To Increase Presence. Maximum 3–4 items per group, no
 *      paragraphs.
 *
 * Legacy fields (curatorNotes, roomConfidence) are still emitted
 * for backward compatibility but the Display Advisor screen no
 * longer reads them.
 */

import type { FrameOption, SizePreset } from "@/src/lib/api";
import type { PlacardMetadata } from "@/src/lib/placardMetadata";

// ── Size tiers ─────────────────────────────────────────────────────
export type SizeTier = "XS" | "S" | "M" | "L" | "XL";

const TIER_ORDER: SizeTier[] = ["XS", "S", "M", "L", "XL"];

export type WallRecommendation = {
  tier: SizeTier;
  tierLabel: string;
  /** Short adjective for the artwork's visual weight on a wall. */
  visualPresence: "Subtle" | "Moderate" | "Strong" | "Commanding" | "Architectural";
  /** Framed dimensions used by the engine — in inches. */
  framedWidthIn: number;
  framedHeightIn: number;
  /** Unframed (raw artwork) dimensions — in inches. */
  artworkWidthIn: number;
  artworkHeightIn: number;
  orientation: "portrait" | "landscape" | "square";
  /** Wall-fit recommendation in inches (UI converts to ft for display). */
  wallFit: {
    minIn: number;
    idealIn: number;
    maxIn: number;
  };

  /** PROFESSIONAL ASSESSMENT — 0–100 scores. */
  impact: DisplayImpactScores;

  /** Three larger standard sizes matching the artwork's aspect ratio. */
  printLadder: PrintRecommendation[];

  /** Collector readiness checklist + score derived from metadata. */
  collectorReadiness: CollectorReadiness;

  /** Concise placement advice — bullets, not paragraphs. */
  placementAdvice: PlacementAdvice;

  /** Wall-fit feedback when the user has typed their own wall width. */
  userWallFeedback?: UserWallFeedback;

  // ── DEPRECATED legacy fields (kept for backward-compat) ───────────
  /** @deprecated Removed from the Display Advisor UI. */
  roomConfidence: RoomConfidenceEntry[];
  /** @deprecated Removed from the Display Advisor UI. */
  curatorNotes: string[];
  /** @deprecated Replaced by placementAdvice.increase. */
  upgradeSuggestions: string[];
  /** @deprecated No longer surfaced. */
  recommendedInteriorIds: string[];
};

export type DisplayImpactScores = {
  /** How visually weighted the unframed artwork is in physical terms. */
  artworkScale: number;
  /** Presence the frame brings — width × material weight. */
  framePresence: number;
  /** Mat-to-artwork balance (archival ratios score higher). */
  matBalance: number;
  /** Readiness for a typical wall (tier-driven, aspect-aware). */
  wallReadiness: number;
  /** Weighted overall — 30/20/20/30. */
  overall: number;
};

export type PrintRecommendation = {
  /** Width × height in inches. */
  widthIn: number;
  heightIn: number;
  /** Display label, e.g. "16 × 20 in". */
  label: string;
  /** 1–5 stars; 5 is the marquee upgrade. */
  stars: number;
  /** Editorial tag — "Good Upgrade" / "Collector Scale" / "Statement Piece". */
  impactLabel: string;
  /** One-line description of what changes at this size. */
  description: string;
};

export type CollectorReadinessItem = {
  label: string;
  ok: boolean;
};

export type CollectorReadiness = {
  items: CollectorReadinessItem[];
  /** 0–100. Percentage of checklist items that pass. */
  score: number;
};

export type PlacementAdvice = {
  bestUse: string[];
  avoid: string[];
  /** "To Increase Presence" — quiet upgrades for small / medium pieces. */
  increase: string[];
};

export type RoomConfidenceEntry = {
  room: string;
  stars: number;
  note?: string;
};

export type UserWallFeedback = {
  wallIn: number;
  verdict: "ideal" | "small-works" | "overscaled" | "tight";
  copy: string;
};

// ── Public API ─────────────────────────────────────────────────────

export function computeWallRecommendation(args: {
  artworkSize: SizePreset;
  frame: FrameOption;
  metadata?: PlacardMetadata | null;
  /** Optional user-typed wall width, in inches. */
  userWallIn?: number;
}): WallRecommendation {
  const { artworkSize, frame, metadata, userWallIn } = args;

  // Framed margin heuristic: ~2 in mat + ~1.5 in moulding per side
  // → +7 in total on each dimension.
  const usableMargin = 7;

  const aw = Math.max(1, artworkSize.width ?? 8);
  const ah = Math.max(1, artworkSize.height ?? 10);
  const framedWidthIn = aw + usableMargin;
  const framedHeightIn = ah + usableMargin;
  const artworkAreaSqIn = aw * ah;

  const orientation: "portrait" | "landscape" | "square" =
    Math.abs(framedWidthIn - framedHeightIn) < 1
      ? "square"
      : framedWidthIn > framedHeightIn
        ? "landscape"
        : "portrait";

  const tier = classifyTier(artworkAreaSqIn);
  const tierLabel = TIER_LABELS[tier];
  const visualPresence = VISUAL_PRESENCE_BY_TIER[tier];

  // Wall-fit envelope (calibrated to designer practice). 16×20 spec
  // example: 3 ft min → 4.5 ft ideal → 6.5 ft max.
  const dominantSpan = Math.max(framedWidthIn, framedHeightIn);
  const wallFit = {
    minIn: round(dominantSpan / 0.70),
    idealIn: round(dominantSpan / 0.48),
    maxIn: round(dominantSpan / 0.35),
  };

  // Display impact scores.
  const impact = buildDisplayImpactScores({
    artworkAreaSqIn,
    frame,
    framedWidthIn,
    framedHeightIn,
    tier,
  });

  // Print-size ladder (aspect-matched upgrades).
  const printLadder = buildPrintLadder({
    artworkWidthIn: aw,
    artworkHeightIn: ah,
  });

  // Collector readiness from metadata.
  const collectorReadiness = buildCollectorReadiness(metadata ?? null);

  // Placement advice.
  const placementAdvice = PLACEMENT_ADVICE[tier];

  const userWallFeedback =
    typeof userWallIn === "number" && userWallIn > 0
      ? buildUserWallFeedback(userWallIn, wallFit, tier)
      : undefined;

  // Legacy fields — kept for backward-compat with any caller still
  // referencing them but no longer rendered by the Display Advisor.
  const roomConfidence = ROOM_CONFIDENCE_BY_TIER[tier];
  const curatorNotes = buildCuratorNotes(tier, orientation);
  const upgradeSuggestions = placementAdvice.increase;
  const recommendedInteriorIds = INTERIOR_PRESETS_BY_TIER[tier];

  return {
    tier,
    tierLabel,
    visualPresence,
    framedWidthIn,
    framedHeightIn,
    artworkWidthIn: aw,
    artworkHeightIn: ah,
    orientation,
    wallFit,
    impact,
    printLadder,
    collectorReadiness,
    placementAdvice,
    userWallFeedback,
    roomConfidence,
    curatorNotes,
    upgradeSuggestions,
    recommendedInteriorIds,
  };
}

// ── Classification ─────────────────────────────────────────────────

function classifyTier(artworkAreaSqIn: number): SizeTier {
  if (artworkAreaSqIn < 110) return "XS";
  if (artworkAreaSqIn < 240) return "S";
  if (artworkAreaSqIn < 500) return "M";
  if (artworkAreaSqIn < 1200) return "L";
  return "XL";
}

const TIER_LABELS: Record<SizeTier, string> = {
  XS: "Intimate",
  S: "Studio",
  M: "Gallery",
  L: "Statement",
  XL: "Architectural",
};

const VISUAL_PRESENCE_BY_TIER: Record<
  SizeTier,
  "Subtle" | "Moderate" | "Strong" | "Commanding" | "Architectural"
> = {
  XS: "Subtle",
  S: "Moderate",
  M: "Strong",
  L: "Commanding",
  XL: "Architectural",
};

// ── Display Impact Scores ──────────────────────────────────────────

function buildDisplayImpactScores(args: {
  artworkAreaSqIn: number;
  frame: FrameOption;
  framedWidthIn: number;
  framedHeightIn: number;
  tier: SizeTier;
}): DisplayImpactScores {
  const { artworkAreaSqIn, frame, framedWidthIn, framedHeightIn, tier } = args;

  // ── Artwork Scale ─────────────────────────────────────────────────
  // Calibrated targets:
  //   80 sq in (8×10)   → ~60
  //   192 sq in (12×16) → ~71
  //   320 sq in (16×20) → ~78
  //   864 sq in (24×36) → ~91
  //   1728 sq in (36×48)→ ~99
  const artworkScale = clamp(
    Math.round(60 + 30 * Math.log10(Math.max(1, artworkAreaSqIn / 80))),
    30,
    99,
  );

  // ── Frame Presence ────────────────────────────────────────────────
  // frame.defaultWidth is a point scalar in the catalogue. Common
  // values: 6 (slim/gallery-minimal), 14 (medium archival), 22 (wide).
  // Material weight adjusts: dark woods / bronzes feel weightier;
  // matte aluminum feels lighter.
  const fw = (frame as any)?.defaultWidth ?? 14;
  let framePresence = clamp(Math.round(40 + (fw - 4) * 3.2), 30, 95);
  const mat = (frame as any)?.material;
  if (mat === "dark-walnut" || mat === "antique-bronze") {
    framePresence = Math.min(99, framePresence + 5);
  } else if (mat === "matte-aluminum") {
    framePresence = Math.max(30, framePresence - 4);
  }
  // Hairline-thin minimal frames score lower regardless of material —
  // they're a stylistic choice, not a presence builder.
  if (fw <= 6) framePresence = Math.min(framePresence, 58);

  // ── Mat Balance ───────────────────────────────────────────────────
  // matWidth in the catalogue is a point scalar; we use it as a
  // proxy for "how much breathing room the artist gave the work".
  //   0    → no mat (stylistic choice)         → 70
  //   <12  → narrow mat                         → 78
  //   12-21→ classic archival mat               → 86
  //   22-31→ wide archival mat (best practice)  → 92
  //   ≥32  → unusually wide                     → 84
  const mw = (frame as any)?.matWidth ?? 0;
  let matBalance: number;
  if (mw === 0) matBalance = 70;
  else if (mw < 12) matBalance = 78;
  else if (mw < 22) matBalance = 86;
  else if (mw < 32) matBalance = 92;
  else matBalance = 84;

  // ── Wall Readiness ────────────────────────────────────────────────
  // Tracks tier with a light aspect-extremity penalty (very wide
  // panoramics / very tall portraits read trickier on standard walls).
  const tierScore: Record<SizeTier, number> = {
    XS: 62,
    S: 74,
    M: 86,
    L: 93,
    XL: 96,
  };
  const aspect = framedWidthIn / framedHeightIn;
  let aspectPenalty = 0;
  if (aspect > 2.4 || aspect < 0.42) aspectPenalty = 8;
  else if (aspect > 1.8 || aspect < 0.56) aspectPenalty = 3;
  const wallReadiness = clamp(tierScore[tier] - aspectPenalty, 30, 99);

  // ── Overall (weighted) ────────────────────────────────────────────
  const overall = Math.round(
    artworkScale * 0.30 +
      framePresence * 0.20 +
      matBalance * 0.20 +
      wallReadiness * 0.30,
  );

  return { artworkScale, framePresence, matBalance, wallReadiness, overall };
}

// ── Print-size ladder ──────────────────────────────────────────────

/** Standard-edition print sizes — the ladder we recommend upsizing
 *  into. Aspect-matched per the artwork's current orientation. Sizes
 *  are stored in portrait (w ≤ h) form; the matcher flips them when
 *  the source is landscape. */
const STANDARD_PRINT_SIZES: Array<{ w: number; h: number }> = [
  { w: 4, h: 6 },
  { w: 5, h: 7 },
  { w: 6, h: 6 },
  { w: 8, h: 8 },
  { w: 8, h: 10 },
  { w: 8, h: 12 },
  { w: 11, h: 14 },
  { w: 12, h: 12 },
  { w: 12, h: 16 },
  { w: 12, h: 18 },
  { w: 16, h: 16 },
  { w: 16, h: 20 },
  { w: 16, h: 24 },
  { w: 18, h: 18 },
  { w: 18, h: 24 },
  { w: 20, h: 20 },
  { w: 20, h: 30 },
  { w: 24, h: 24 },
  { w: 24, h: 30 },
  { w: 24, h: 36 },
  { w: 30, h: 40 },
  { w: 36, h: 36 },
  { w: 36, h: 48 },
];

function buildPrintLadder(args: {
  artworkWidthIn: number;
  artworkHeightIn: number;
}): PrintRecommendation[] {
  const { artworkWidthIn, artworkHeightIn } = args;
  const isLandscape = artworkWidthIn > artworkHeightIn;
  // Use portrait form for matching.
  const cw = isLandscape ? artworkHeightIn : artworkWidthIn;
  const ch = isLandscape ? artworkWidthIn : artworkHeightIn;
  const currentAspect = cw / ch; // portrait → ≤ 1
  const currentArea = cw * ch;

  // Find aspect-matched larger sizes (within 12% aspect tolerance).
  const candidates = STANDARD_PRINT_SIZES.filter((s) => {
    const aspect = s.w / s.h;
    const aspectMatch = Math.abs(aspect - currentAspect) / currentAspect < 0.12;
    const area = s.w * s.h;
    return aspectMatch && area > currentArea * 1.1; // must be > 10% bigger
  }).sort((a, b) => a.w * a.h - b.w * b.h);

  if (candidates.length === 0) return [];

  // Target area multipliers: ~1.5–2.5×, ~3–5×, ~7–11× the current area.
  const pick = (targetRatio: number) => {
    const target = currentArea * targetRatio;
    let best = candidates[0];
    let bestDist = Math.abs(best.w * best.h - target);
    for (const c of candidates) {
      const d = Math.abs(c.w * c.h - target);
      if (d < bestDist) {
        best = c;
        bestDist = d;
      }
    }
    return best;
  };

  const good = pick(1.9);
  const collector = pick(4.0);
  const statement = pick(8.5);

  const selected: Array<{ w: number; h: number }> = [];
  const seenKey = new Set<string>();
  for (const s of [good, collector, statement]) {
    const k = `${s.w}x${s.h}`;
    if (!seenKey.has(k)) {
      seenKey.add(k);
      selected.push(s);
    }
  }
  // Sort by area
  selected.sort((a, b) => a.w * a.h - b.w * b.h);

  const ladder: PrintRecommendation[] = selected.map((s, i) => {
    const isPortraitSource = !isLandscape;
    const widthIn = isPortraitSource ? s.w : s.h;
    const heightIn = isPortraitSource ? s.h : s.w;
    const label = `${widthIn} × ${heightIn} in`;
    return {
      widthIn,
      heightIn,
      label,
      ...PRINT_LADDER_TIERS[i],
    };
  });
  return ladder;
}

const PRINT_LADDER_TIERS: Array<{
  stars: number;
  impactLabel: string;
  description: string;
}> = [
  {
    stars: 4,
    impactLabel: "Good Upgrade",
    description: "Noticeably more wall presence without changing how it's hung.",
  },
  {
    stars: 5,
    impactLabel: "Collector Scale",
    description: "Reads as a curated piece — the sweet spot for serious collectors.",
  },
  {
    stars: 3,
    impactLabel: "Statement Piece",
    description: "Anchors a room. Demands a feature wall with breathing room.",
  },
];

// ── Collector Readiness ────────────────────────────────────────────

function buildCollectorReadiness(
  metadata: PlacardMetadata | null,
): CollectorReadiness {
  const hasTitle = Boolean(metadata?.title?.trim());
  const hasArtist = Boolean(metadata?.artistName?.trim());
  const hasYear = Boolean(metadata?.year?.trim());

  const items: CollectorReadinessItem[] = [
    {
      label: "Artwork Documentation",
      ok: hasTitle && hasArtist,
    },
    {
      label: "Certificate Available",
      ok: hasTitle && hasArtist && hasYear,
    },
    {
      label: "Exhibition Label Available",
      ok: hasTitle && hasArtist,
    },
    {
      label: "Presentation Materials",
      ok: true, // app always provides these
    },
  ];
  const passed = items.filter((i) => i.ok).length;
  const score = Math.round((passed / items.length) * 100);
  return { items, score };
}

// ── Placement Advice (concise bullets) ─────────────────────────────

const PLACEMENT_ADVICE: Record<SizeTier, PlacementAdvice> = {
  XS: {
    bestUse: [
      "Reading nooks and intimate corners",
      "Bedside walls and dressers",
      "Hallway passages",
    ],
    avoid: [
      "Uninterrupted walls wider than 8 ft",
      "Open feature walls",
    ],
    increase: [
      "Wider mat",
      "Larger print size",
      "Diptych pairing",
    ],
  },
  S: {
    bestUse: [
      "Bedroom anchor above a dresser",
      "Office walls and reading corners",
      "Above a console or desk",
    ],
    avoid: [
      "Open-plan feature walls",
      "Walls wider than 10 ft on its own",
    ],
    increase: [
      "Pair as a diptych",
      "Step up to gallery scale",
      "Heavier moulding profile",
    ],
  },
  M: {
    bestUse: [
      "Living room above a sofa or console",
      "Bedroom anchor",
      "Dining room walls",
    ],
    avoid: [
      "Powder rooms and bedside walls",
      "Hallways under 4 ft wide",
    ],
    increase: [
      "Cluster with two companion pieces",
      "Add a wider archival mat",
    ],
  },
  L: {
    bestUse: [
      "Feature walls and staircase landings",
      "Above long sofas and dining tables",
      "Foyer / entryway anchor",
    ],
    avoid: [
      "Narrow hallways and powder rooms",
      "Bedroom walls under 8 ft wide",
    ],
    increase: [],
  },
  XL: {
    bestUse: [
      "Feature walls in open-plan lounges",
      "Staircase walls and double-height foyers",
      "Architectural anchor in dining rooms",
    ],
    avoid: [
      "Passage spaces and powder rooms",
      "Bedrooms under 12 ft wide",
    ],
    increase: [],
  },
};

// ── Legacy: room confidence (unused by current UI) ─────────────────

const ROOM_CONFIDENCE_BY_TIER: Record<SizeTier, RoomConfidenceEntry[]> = {
  XS: [
    { room: "Bedside", stars: 5 },
    { room: "Hallway", stars: 5 },
    { room: "Reading Nook", stars: 4.5 },
  ],
  S: [
    { room: "Bedroom", stars: 5 },
    { room: "Office", stars: 5 },
  ],
  M: [
    { room: "Living Room", stars: 5 },
    { room: "Bedroom", stars: 5 },
  ],
  L: [{ room: "Living Room", stars: 5 }],
  XL: [{ room: "Feature Wall", stars: 5 }],
};

const INTERIOR_PRESETS_BY_TIER: Record<SizeTier, string[]> = {
  XS: ["warm-console", "charcoal"],
  S: ["warm-console", "charcoal", "living-room"],
  M: ["living-room", "warm-console", "charcoal"],
  L: ["living-room", "charcoal"],
  XL: ["living-room"],
};

// ── Legacy: curator notes (unused by current UI) ──────────────────

function buildCuratorNotes(
  tier: SizeTier,
  _orientation: "portrait" | "landscape" | "square",
): string[] {
  const base: Record<SizeTier, string[]> = {
    XS: ["An intimate piece."],
    S: ["A quiet, considered work."],
    M: ["A gallery-scale piece."],
    L: ["A statement work."],
    XL: ["An architectural piece."],
  };
  return base[tier];
}

// ── User wall input feedback ───────────────────────────────────────

function buildUserWallFeedback(
  wallIn: number,
  fit: { minIn: number; idealIn: number; maxIn: number },
  _tier: SizeTier,
): UserWallFeedback {
  if (wallIn < fit.minIn) {
    return {
      wallIn,
      verdict: "tight",
      copy: "Your wall reads tight for this piece. Consider a smaller artwork, or look for a more generous wall in the room.",
    };
  }
  if (wallIn <= fit.minIn * 1.08) {
    return {
      wallIn,
      verdict: "small-works",
      copy: "Workable, but the piece will feel snug. Allow extra negative space around it where possible.",
    };
  }
  if (wallIn <= fit.maxIn) {
    return {
      wallIn,
      verdict: "ideal",
      copy: "Beautifully matched — this wall and this piece are in conversation.",
    };
  }
  return {
    wallIn,
    verdict: "overscaled",
    copy: "The wall is generous enough to absorb the piece. Consider a companion work, a wider mat, or stepping up to a larger print.",
  };
}

// ── Helpers ────────────────────────────────────────────────────────

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function round(n: number): number {
  return Math.round(n * 2) / 2;
}

export function tierIndex(tier: SizeTier): number {
  return TIER_ORDER.indexOf(tier);
}

/** Inches → "X ft" / "X.5 ft" / "X in" — never decimals, always
 *  half-foot precision so the copy reads like a stylist, not a
 *  calculator. */
export function formatInchesAsFeet(inches: number): string {
  const ft = inches / 12;
  if (ft >= 1) {
    const rounded = Math.round(ft * 2) / 2;
    return rounded === Math.floor(rounded)
      ? `${rounded.toFixed(0)} ft`
      : `${rounded.toFixed(1)} ft`;
  }
  return `${Math.round(inches)} in`;
}

/** Inches → "X in" — for the print-size labels and ideal-wall
 *  ranges where inches read more precisely than feet. */
export function formatInches(inches: number): string {
  return `${Math.round(inches)} in`;
}
