/**
 * wallRecommendation.ts — Phase T3 recommendation engine.
 *
 * Pure-logic module. No React, no UI. Takes the artwork's framed
 * dimensions and produces a structured recommendation the UI layer
 * can render into curator-grade copy + visual scale guides.
 *
 * Design contract (per user spec):
 *   • No calculators. No raw formulas. No percentages exposed in the
 *     output strings. The numbers exist internally so the engine can
 *     reason about scale; the UI only ever surfaces the conclusions
 *     as editorial guidance.
 *   • Tone: interior stylist / gallery curator. Never robotic.
 *   • Classification anchored on framed visual area (sq in) — the
 *     metric that correlates most cleanly with "wall presence."
 */

import type { FrameOption, SizePreset } from "@/src/lib/api";

// ── Size tiers ─────────────────────────────────────────────────────
// Anchored to the user-supplied examples:
//   8×10  → XS (80 sq in)
//   12×16 → S  (192)
//   16×20 → M  (320)
//   24×36 → L  (864)
//   36×48 → XL (1728)
// Thresholds chosen so the user's examples sit comfortably mid-band
// of each tier (XS ≤ 130; S 130-260; M 260-500; L 500-1200; XL ≥ 1200).
export type SizeTier = "XS" | "S" | "M" | "L" | "XL";

const TIER_ORDER: SizeTier[] = ["XS", "S", "M", "L", "XL"];

export type WallRecommendation = {
  tier: SizeTier;
  /** Editorial label e.g. "Intimate" / "Studio" / "Statement". */
  tierLabel: string;
  /** Framed dimensions used by the engine — width × height in inches. */
  framedWidthIn: number;
  framedHeightIn: number;
  orientation: "portrait" | "landscape" | "square";
  /** Wall-fit recommendation in inches (UI converts to ft for display). */
  wallFit: {
    minIn: number;
    idealIn: number;
    maxIn: number;
  };
  /** Per-room confidence — 0–5 in 0.5 steps. UI renders as star rows. */
  roomConfidence: RoomConfidenceEntry[];
  /** Editorial curator copy. Always at least one note. */
  curatorNotes: string[];
  /** Optional upgrade suggestions when the piece reads small. */
  upgradeSuggestions: string[];
  /** Wall-fit feedback when the user has typed their own wall width. */
  userWallFeedback?: UserWallFeedback;
  /** Interior preset IDs the engine considers a match for this tier.
   *  Used by the room-mockup integration to filter the gallery wall to
   *  preset rooms where this piece scales naturally. */
  recommendedInteriorIds: string[];
};

export type RoomConfidenceEntry = {
  room: string;
  /** 0–5, can be in 0.5 increments — UI renders as half-star aware. */
  stars: number;
  /** Optional one-line micro-copy when the room is a particularly
   *  strong (or weak) fit; UI may show / hide depending on density. */
  note?: string;
};

export type UserWallFeedback = {
  /** The user's typed wall width in inches. */
  wallIn: number;
  verdict: "ideal" | "small-works" | "overscaled" | "tight";
  /** Editorial sentence the UI surfaces beneath the wall-width input. */
  copy: string;
};

// ── Public API ─────────────────────────────────────────────────────

export function computeWallRecommendation(args: {
  artworkSize: SizePreset;
  frame: FrameOption;
  /** Optional user-typed wall width, in inches. Pass undefined to
   *  skip personalised feedback. */
  userWallIn?: number;
}): WallRecommendation {
  const { artworkSize, frame, userWallIn } = args;

  // FRAMED MARGIN HEURISTIC — frame.defaultWidth / frame.matWidth in
  // the catalogue are on-screen point values, not real-world inches.
  // For wall-fit purposes we assume a representative archival framing
  // setup: ~2 in mat + ~1.5 in moulding on every side, so the outer
  // framed dimension is roughly artwork + 7 in (3.5 in per side × 2).
  // This is intentionally conservative — over-estimating the margin
  // would push recommendations toward unnecessarily large walls.
  const usableMargin = 7; // inches added to both width and height

  const aw = Math.max(1, artworkSize.width ?? 8);
  const ah = Math.max(1, artworkSize.height ?? 10);
  const framedWidthIn = aw + usableMargin;
  const framedHeightIn = ah + usableMargin;
  // CLASSIFICATION uses the UNFRAMED artwork area — that's the metric
  // the user spec's tier examples are calibrated against (8×10→XS,
  // 12×16→S, 16×20→M, 24×36→L, 36×48→XL). Including the framing margin
  // would push every piece one tier up artificially. Wall-fit math
  // below uses the framed outer dimension since that's what actually
  // occupies wall span.
  const artworkAreaSqIn = aw * ah;

  const orientation: "portrait" | "landscape" | "square" =
    Math.abs(framedWidthIn - framedHeightIn) < 1
      ? "square"
      : framedWidthIn > framedHeightIn
        ? "landscape"
        : "portrait";

  const tier = classifyTier(artworkAreaSqIn);
  const tierLabel = TIER_LABELS[tier];

  // ── Wall-fit math ──
  // Calibrated against real interior-design practice + the user's
  // spec example: a 16×20 artwork should land on walls roughly 3–6 ft
  // wide with the sweet spot near 4.5 ft. The ratios below
  // intentionally allow the artwork to fill a smaller share of the
  // wall than the naive "55–75%" rule — designers regularly leave
  // 60–70% negative space around modestly-sized works.
  //   • min wall  → artwork occupies ~70% (snug)
  //   • ideal     → artwork occupies ~48% (designer sweet spot)
  //   • max wall  → artwork occupies ~35% (still anchors the wall)
  const dominantSpan = Math.max(framedWidthIn, framedHeightIn);
  const wallFit = {
    minIn: round(dominantSpan / 0.70),
    idealIn: round(dominantSpan / 0.48),
    maxIn: round(dominantSpan / 0.35),
  };

  const roomConfidence = ROOM_CONFIDENCE_BY_TIER[tier];
  const curatorNotes = buildCuratorNotes(tier, orientation);
  // Pass a conservative mat-inch hint to the upgrade-suggestion builder
  // — for the M / L / XL tiers it's unused; for XS / S it nudges
  // whether to recommend a wider mat. We don't actually have a
  // reliable real-world mat width in the catalogue today (mat values
  // are point-based on-screen scalars), so we treat all artworks as
  // having a "narrow mat" by default — the suggestion will always
  // appear for small pieces, which is the desired editorial direction.
  const upgradeSuggestions = buildUpgradeSuggestions(tier);
  const recommendedInteriorIds = INTERIOR_PRESETS_BY_TIER[tier];

  const userWallFeedback =
    typeof userWallIn === "number" && userWallIn > 0
      ? buildUserWallFeedback(userWallIn, wallFit, tier)
      : undefined;

  return {
    tier,
    tierLabel,
    framedWidthIn,
    framedHeightIn,
    orientation,
    wallFit,
    roomConfidence,
    curatorNotes,
    upgradeSuggestions,
    userWallFeedback,
    recommendedInteriorIds,
  };
}

// ── Classification ─────────────────────────────────────────────────

function classifyTier(artworkAreaSqIn: number): SizeTier {
  // Anchored on UNFRAMED area (per user spec example calibration):
  //   8×10  → 80    → XS
  //   12×16 → 192   → S
  //   16×20 → 320   → M
  //   24×36 → 864   → L
  //   36×48 → 1728+ → XL
  // Thresholds chosen so each example sits comfortably mid-band.
  if (artworkAreaSqIn < 110) return "XS";   // up to ~10×10
  if (artworkAreaSqIn < 240) return "S";    // up to ~14×16
  if (artworkAreaSqIn < 500) return "M";    // up to ~20×24
  if (artworkAreaSqIn < 1200) return "L";   // up to ~30×40
  return "XL";
}

const TIER_LABELS: Record<SizeTier, string> = {
  XS: "Intimate",
  S: "Studio",
  M: "Gallery",
  L: "Statement",
  XL: "Architectural",
};

// ── Heuristic tables ───────────────────────────────────────────────
// Hard-coded per-tier room heuristics, exposed as a constant so future
// tuning is a single-file change. Star values are 0-5 in 0.5 steps;
// UI is half-star aware.

const ROOM_CONFIDENCE_BY_TIER: Record<SizeTier, RoomConfidenceEntry[]> = {
  XS: [
    { room: "Bedside", stars: 5, note: "Personal, intimate viewing distance." },
    { room: "Hallway", stars: 5, note: "Reads beautifully in passage spaces." },
    { room: "Reading Nook", stars: 4.5 },
    { room: "Powder Room", stars: 4.5 },
    { room: "Office Wall", stars: 4 },
    { room: "Living Room", stars: 2 },
    { room: "Dining Room", stars: 2 },
    { room: "Feature Wall", stars: 1 },
  ],
  S: [
    { room: "Hallway", stars: 5 },
    { room: "Bedroom", stars: 5, note: "Anchors above a dresser or nightstand pair." },
    { room: "Reading Nook", stars: 5 },
    { room: "Office", stars: 5 },
    { room: "Powder Room", stars: 4 },
    { room: "Living Room", stars: 3 },
    { room: "Dining Room", stars: 3 },
    { room: "Feature Wall", stars: 1.5 },
  ],
  M: [
    { room: "Living Room", stars: 5, note: "Reads cleanly above a sofa or console." },
    { room: "Bedroom", stars: 5 },
    { room: "Dining Room", stars: 4.5 },
    { room: "Office", stars: 4.5 },
    { room: "Hallway", stars: 4 },
    { room: "Feature Wall", stars: 3 },
    { room: "Gallery Wall", stars: 4.5, note: "Strong anchor for a cluster." },
    { room: "Reading Nook", stars: 4 },
  ],
  L: [
    { room: "Living Room", stars: 5, note: "A presence piece above a long sofa." },
    { room: "Dining Room", stars: 5 },
    { room: "Feature Wall", stars: 5 },
    { room: "Staircase Landing", stars: 5 },
    { room: "Bedroom", stars: 4, note: "Best on walls 8 ft and wider." },
    { room: "Office", stars: 4 },
    { room: "Hallway", stars: 2.5, note: "Needs generous passage width." },
    { room: "Powder Room", stars: 1 },
  ],
  XL: [
    { room: "Feature Wall", stars: 5, note: "Designed to anchor a room from across it." },
    { room: "Staircase Wall", stars: 5 },
    { room: "Foyer / Entryway", stars: 5 },
    { room: "Open-Plan Lounge", stars: 5 },
    { room: "Dining Room", stars: 4.5 },
    { room: "Bedroom", stars: 3, note: "Demands a wide headboard wall." },
    { room: "Hallway", stars: 1 },
    { room: "Powder Room", stars: 0.5 },
  ],
};

// Interior preset IDs (must match catalogue IDs in the backend).
// Smaller artworks → intimate / studio rooms; larger artworks unlock
// the gallery / feature-wall presets.
const INTERIOR_PRESETS_BY_TIER: Record<SizeTier, string[]> = {
  XS: ["warm-console", "charcoal"],
  S: ["warm-console", "charcoal", "living-room"],
  M: ["living-room", "warm-console", "charcoal"],
  L: ["living-room", "charcoal"],
  XL: ["living-room"],
};

// ── Curator copy generators ────────────────────────────────────────
// Tone reference: an interior stylist writing notes for a client. Short
// sentences. No measurement language. No percentages.

function buildCuratorNotes(
  tier: SizeTier,
  orientation: "portrait" | "landscape" | "square",
): string[] {
  const base: Record<SizeTier, string[]> = {
    XS: [
      "An intimate piece — at its best where viewers can step in close.",
      "Sits naturally in passage spaces, reading corners, and bedside walls.",
      "May feel visually undersized on large uninterrupted walls.",
    ],
    S: [
      "Reads as a quiet, considered work — well suited to personal spaces.",
      "Anchors comfortably above a dresser, console, or desk.",
      "Gains presence when grouped with companion pieces.",
    ],
    M: [
      "A versatile, gallery-scale piece — confident on a living-room wall yet calm enough for a bedroom.",
      "Holds its own as a single statement or as the anchor of a curated cluster.",
    ],
    L: [
      "A statement work — designed to command attention from across the room.",
      "Best on uninterrupted walls where the eye can travel.",
      "Plays well above a long sofa, dining table, or fireplace mantel.",
    ],
    XL: [
      "An architectural piece — at this scale the work becomes part of the room itself.",
      "Demands a feature wall, staircase landing, or open-plan space to breathe.",
      "Avoid placement in passage spaces — the piece needs distance to be read.",
    ],
  };
  const notes = [...base[tier]];

  // Light orientation-aware seasoning.
  if (orientation === "portrait") {
    notes.push(
      "The portrait orientation lifts the eye — pair with a console table or low credenza for a balanced vertical rhythm.",
    );
  } else if (orientation === "landscape") {
    notes.push(
      "The landscape orientation widens the wall visually — strong above seating that mirrors its horizontal line.",
    );
  } else {
    notes.push(
      "The square format reads as graphic and contained — equally at home single or in pairs.",
    );
  }
  return notes;
}

function buildUpgradeSuggestions(tier: SizeTier): string[] {
  // Only surface upgrade copy for the small tiers — anything M+ already
  // has presence enough on its own. The list is opinionated, not
  // exhaustive — fewer, sharper suggestions read more like a stylist's
  // note than a checklist.
  if (tier === "M" || tier === "L" || tier === "XL") return [];

  const out: string[] = [];
  out.push(
    "A wider mat — three inches or more — would lend the piece additional formality and visual weight.",
  );
  out.push(
    "Pair with a companion work in a matching frame to claim a larger wall as a diptych.",
  );
  out.push(
    "A heavier moulding profile would amplify its presence without changing the artwork itself.",
  );
  return out;
}

// ── User wall input feedback ───────────────────────────────────────

function buildUserWallFeedback(
  wallIn: number,
  fit: { minIn: number; idealIn: number; maxIn: number },
  _tier: SizeTier,
): UserWallFeedback {
  // Verdict bands derived from the wall-fit envelope. Editorial copy
  // intentionally avoids any numbers — the UI surfaces inches /
  // feet separately if it wants to.
  if (wallIn < fit.minIn) {
    return {
      wallIn,
      verdict: "tight",
      copy: "Your wall reads tight for this piece — consider a smaller artwork, or look for a more generous wall in the room.",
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
    copy: "The wall is generous enough to absorb the piece visually. Consider layering with a companion work, a wider mat, or a heavier moulding.",
  };
}

// ── Helpers ────────────────────────────────────────────────────────

function round(n: number): number {
  return Math.round(n * 2) / 2; // round to nearest 0.5 in
}

// ── UI helpers (kept here so tier ordering stays canonical) ────────

export function tierIndex(tier: SizeTier): number {
  return TIER_ORDER.indexOf(tier);
}

/** Inches → "X ft Y in" string for editorial copy. Never returns
 *  decimals — rounds to the nearest half-foot to read like a stylist. */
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
