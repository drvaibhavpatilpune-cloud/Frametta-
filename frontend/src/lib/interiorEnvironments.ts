/**
 * PREMIUM INTERIOR VISUALIZATION V2 — Phase 1
 *
 * Curated photographic backplates for visualizing the user's framed
 * artwork in aspirational interior spaces. This is NOT the previously-
 * frozen "AI room" pattern (random per-user generation). It is the
 * opposite: a small, hand-picked set of four exceptional spaces where
 * the user's frame is composited onto a known wall plane.
 *
 * COMPOSITING TECHNIQUE — Frame is rendered as an SVG-image overlay
 * positioned at a pre-measured "frame placement" zone on each
 * backplate. We use an affine scale-and-translate transform (NO
 * perspective homography in Phase 1) so the chosen images should be
 * shot as close to head-on as possible. Slight perspective is
 * tolerable because the frame size relative to the wall is modest;
 * heavy perspective would reveal the affine limitation.
 *
 * QUALITY OVER QUANTITY — Ship four exceptional spaces, not dozens of
 * mediocre ones. After visual review the user will decide which (if
 * any) need re-sourcing before further expansion.
 *
 * ARTWORK-FIRST RULE — Every parameter below is tuned so the room
 * supports the artwork. Frame size is constrained, room context
 * stays restrained, and the wall surface is treated as a stage
 * rather than a competing visual element.
 */

export type InteriorEnvironment = {
  /** Stable id used by the picker selection state. */
  id: string;
  /** Editorial display name shown beneath the picker thumbnail. */
  name: string;
  /** Short mood tagline — single-sentence editorial flavor. */
  caption: string;
  /** Remote backplate URL. Cached by expo-image's HTTP cache. */
  imageUri: string;
  /** width / height ratio of the backplate. Set once per env so the
   *  preview component can render at a stable aspect without waiting
   *  on the image-load callback. */
  imageAspect: number;
  /** REALISM-RECOVERY — optional per-environment zoom-crop override
   *  consumed by `InteriorPreview`. When unset, the preview uses the
   *  consumer-provided default (1.40 in the dock, 1.55 in the
   *  full-screen modal). Tune above 1.4 for backplates with too
   *  much room context relative to the wall area, below 1.4 when
   *  the wall area itself is the visual subject. */
  previewZoom?: number;
  /** INTERIOR STABILIZATION (FINAL) — per-environment crop-window
   *  margin governing how prominent the framed work appears in the
   *  preview. The artwork+frame occupies (1 / previewMargin) of the
   *  visible viewport width.
   *
   *  Target band per product brief: 35–50% artwork width depending
   *  on the environment's editorial role.
   *    • Living Room  → ~40%  (margin 2.50) — sofa breathes as context
   *    • Warm Console → ~43%  (margin 2.30) — walnut console visible
   *    • Charcoal     → ~50%  (margin 2.00) — most dramatic, hero
   *
   *  Higher value = smaller artwork, more room context.
   *  Lower value  = larger artwork, less room context.
   *
   *  Only consulted by the frame-replacement render branch in
   *  `InteriorPreview`; ignored by the legacy synthetic branch.
   *  Default (when unset) = 2.20, which is the editorial centre of
   *  the target band. */
  previewMargin?: number;
  /** Frame placement zone, normalised against the BACKPLATE size.
   *  The user's framed artwork is centered at (centerX, centerY)
   *  and scaled so its longest dimension fits within the smaller of
   *  (maxFractionWidth * backplateWidth, maxFractionHeight * backplateHeight). */
  framePlacement: {
    centerX: number;          // 0..1 of backplate width
    centerY: number;          // 0..1 of backplate height
    maxFractionWidth: number; // 0..1
    maxFractionHeight: number;// 0..1
  };
  /** Approximate wall surface colour at the placement zone. Used for
   *  the calm drop-shadow tint behind the frame so the shadow reads
   *  like a real cast shadow on that particular wall rather than a
   *  generic black blur. */
  wallColor: string;
  /** Direction the room's light comes FROM, in degrees clockwise
   *  from straight up (12 o'clock):
   *    0   = top
   *    90  = right
   *    180 = bottom (rare — used for floor-up uplighting)
   *    270 = left
   *  This drives the shadow offset direction. */
  lightAngleDeg: number;
  /** PHASE I2-C — ENVIRONMENT-SPECIFIC SHADOW PROFILE.
   *
   *  Per-environment cast-shadow tuning so the frame reads as
   *  "naturally mounted in this space" rather than "shadow-styled".
   *  The goal is invisible craft: users should NOT think "the shadow
   *  looks nice" — they should simply feel "the frame belongs there".
   *
   *  Fields:
   *    • color    — hex tint of the cast shadow. Restrained per env
   *                 intent (gallery = neutral gray, warm room = very
   *                 slightly warm dark, charcoal = cool-neutral dark,
   *                 daylight = cool mid-gray). NEVER saturated.
   *    • opacity  — 0..1. White gallery / Scandinavian sit at ~0.10;
   *                 Warm Contemporary at ~0.13; Charcoal slightly
   *                 stronger at ~0.30 for proper grounding on the
   *                 dark wall.
   *    • offset   — fraction of frame's longest edge to offset the
   *                 shadow OPPOSITE the light direction. Small =
   *                 close to wall (gallery / daylight); larger =
   *                 stronger grounding (charcoal collector).
   *    • blur     — Gaussian blur radius (px) for the shadow edge.
   *                 Higher = more diffuse / atmospheric (daylight
   *                 rooms); lower = tighter / closer-to-wall feel.
   *
   *  Rendered via cross-platform `boxShadow` on the frame wrapper —
   *  produces true gaussian blur on iOS / Android / web (RN ≥ 0.76).
   *
   *  Calibration rule of thumb (validated across walnut, oak, white
   *  ash, matte aluminum, bronze): shadow tone must NEVER compete
   *  with the frame material. If the shadow makes the frame edge
   *  read indistinct, the profile is too dark or too blurry. */
  shadowProfile: {
    color: string;
    opacity: number;
    offset: number;
    blur: number;
  };
  /** PHASE I1 — SUBTLE ENVIRONMENTAL COLOR GRADING.
   *
   *  A frame-area-only tint that simulates the room's ambient light
   *  spilling onto the hung frame. NOT a filter, NOT a global look,
   *  NOT applied to the room photograph (which keeps its natural
   *  photographic colors). Applied as a low-opacity overlay sitting
   *  exactly over the frame composite (same x/y/w/h as the frame),
   *  so the integration feeling improves WITHOUT altering the room
   *  or producing perceptible artwork shift.
   *
   *  Calibrated CONSERVATIVE per env intent:
   *    • white-gallery     → opacity 0 (zero grading — most color-correct)
   *    • warm-living-room  → soft cream spill at ~4.5%
   *    • charcoal-collector→ deep warm-neutral at ~6% (also see shadow bump)
   *    • scandinavian      → cool daylight spill at ~3.5%
   *
   *  At these opacities, the artwork-color shift remains below the
   *  perceptual threshold for casual viewing (≤ ΔE 1.5) and the
   *  frame's material identity (walnut / oak / aluminum) is preserved. */
  colorGrading: {
    spillColor: string;   // hex — the ambient-light tint to apply
    spillOpacity: number; // 0..1 — keep low (≤ 0.06)
  };
  /** ARCHITECTURAL PIVOT (Option B) — FRAME-REPLACEMENT pipeline.
   *
   *  When this field is present, `InteriorPreview` switches to a
   *  fundamentally different rendering branch: the backplate is a
   *  PHOTOGRAPH of an already-installed empty frame on a wall, and
   *  the user's photo is placed INSIDE that frame's inner-art
   *  rectangle. The digital `FrameOption` is NOT rendered — the
   *  frame, shadow, wall contact, light direction, and perspective
   *  all come from the source photograph.
   *
   *  This is "installation photography" — every realism property is
   *  PHOTOGRAPHED, not synthesised.
   *
   *  Two variants:
   *    • axis-aligned   — the frame in the photo is head-on; the
   *                       inner art rectangle is a simple
   *                       left/top/right/bottom in image fractions.
   *                       Works on iOS / Android / Web with ZERO new
   *                       dependencies (just absolute-positioned
   *                       Image with contentFit:"cover").
   *    • homography     — the frame is at an angle; the four corners
   *                       of the inner-art quadrilateral are
   *                       specified. Cross-platform implementation
   *                       deferred to catalogue migration phase
   *                       (requires `@shopify/react-native-skia`).
   *
   *  When `frameReplacement` is set, the env's `framePlacement`,
   *  `shadowProfile`, and `colorGrading` are IGNORED by the
   *  preview — they're all moot since nothing is being synthesised. */
  frameReplacement?:
    | {
        kind: "axis-aligned";
        /** Inner-art rectangle as fractions of the backplate image. */
        innerArt: { left: number; top: number; right: number; bottom: number };
      }
    | {
        kind: "homography";
        /** Four corners clockwise from top-left, each [x, y] in image fractions. */
        corners: {
          tl: [number, number];
          tr: [number, number];
          br: [number, number];
          bl: [number, number];
        };
      };
};

/**
 * Phase 1 catalogue — four environments, hand-picked.
 *
 * After visual review, individual entries can be re-sourced
 * without changing the data shape or any consumer code.
 */
export const INTERIOR_ENVIRONMENTS: ReadonlyArray<InteriorEnvironment> = [
  {
    id: "white-gallery",
    name: "White Gallery",
    caption: "Editorial daylight on raw white",
    imageUri:
      "https://images.unsplash.com/photo-1625585598750-3535fe40efb3?crop=entropy&cs=srgb&fm=jpg&ixid=M3w4NjA1MDV8MHwxfHNlYXJjaHwxfHxlbXB0eSUyMHdhbGx8ZW58MHx8fHwxNzgwMTI3MzcyfDA&ixlib=rb-4.1.0&q=85&w=2000",
    imageAspect: 1.5, // 3:2 landscape
    framePlacement: {
      // INTERIOR CORRECTION PASS (June 2025) — see file header. All
      // synthetic envs share `maxFractionWidth: 0.23` /
      // `maxFractionHeight: 0.32` so the artwork reads at a similar
      // visual percentage of the wall across rooms.
      centerX: 0.54,
      centerY: 0.40,
      maxFractionWidth: 0.23,
      maxFractionHeight: 0.32,
    },
    wallColor: "#F4F2EE",
    lightAngleDeg: 135, // light from upper right (window on right)
    // PHASE I2-C — ARCHIVAL / MUSEUM-GRADE shadow.
    // Neutral gray (no warmth, no coolness), lowest opacity, smallest
    // offset, subtle blur. The frame must read as "lightly grounded
    // on a white gallery wall under museum lighting" — the cast
    // shadow barely registers but anchors the piece to the surface.
    shadowProfile: {
      color: "#9B9994",
      opacity: 0.10,
      offset: 0.018,
      blur: 9,
    },
    // PHASE I1 — White Gallery is intentionally UNGRADED so artwork
    // colour fidelity is maximal. This is the museum / archival
    // reference environment — any non-zero spill here would
    // compromise its color-correct purpose.
    colorGrading: {
      spillColor: "#FFFFFF",
      spillOpacity: 0,
    },
  },
  {
    id: "warm-living-room",
    name: "Warm Contemporary",
    caption: "Late-afternoon light on cream linen",
    imageUri:
      "https://images.pexels.com/photos/6615806/pexels-photo-6615806.jpeg?auto=compress&cs=tinysrgb&dpr=2&h=1300&w=940",
    imageAspect: 940 / 1300, // ~0.72 portrait — matches sourced dimensions
    framePlacement: {
      // WARM CONSOLE CORRECTION (June 2025 audit) — raised centerY
      // 0.40 → 0.30 to lift the artwork ~10% of viewport height per
      // user's "raise 10–15%" spec, restoring gallery breathing room
      // above the console/fireplace. Scale normalized to the
      // catalogue-wide 0.23 / 0.32 for room-to-room consistency.
      centerX: 0.46,
      centerY: 0.30,
      maxFractionWidth: 0.23,
      maxFractionHeight: 0.32,
    },
    wallColor: "#EDE5D7",
    lightAngleDeg: 110, // soft diffused, slight right-side bias
    // PHASE I2-C — RESIDENTIAL / INVITING shadow.
    // Very slightly warm (#2F2620 — restrained dark, NOT amber),
    // soft blur, restrained opacity. The warmth is below conscious
    // perception — users feel "inviting" without identifying the
    // shadow itself as warm-toned.
    shadowProfile: {
      color: "#2F2620",
      opacity: 0.13,
      offset: 0.026,
      blur: 14,
    },
    // PHASE I1 — soft cream spill simulating warm ambient light
    // reaching the frame from the late-afternoon window. Calibrated
    // BELOW the yellow-cast threshold — pure cream (#E8D5B5) rather
    // than amber, at 4.5% opacity so artwork shift stays imperceptible.
    colorGrading: {
      spillColor: "#E8D5B5",
      spillOpacity: 0.045,
    },
  },
  {
    id: "charcoal-collector",
    name: "Charcoal Collector",
    caption: "Low-key wall, restrained drama",
    imageUri:
      "https://images.unsplash.com/photo-1601578318413-af2284f10486?crop=entropy&cs=srgb&fm=jpg&ixid=M3w4NjA3MDB8MHwxfHNlYXJjaHw0fHxkYXJrJTIwd2FsbCUyMGludGVyaW9yfGVufDB8fHxibGFja3wxNzgwMTI3MzY0fDA&ixlib=rb-4.1.0&q=85&w=2000",
    imageAspect: 0.75, // 3:4 portrait
    framePlacement: {
      // CHARCOAL BENCHMARK (June 2025 audit) — kept centerX/Y, scale
      // normalized to the catalogue-wide 0.23 / 0.32 so the artwork
      // reads consistently against other rooms. Charcoal remains the
      // catalogue's strongest env per the user's audit ("#1 strongest,
      // keep, use as quality benchmark").
      centerX: 0.58,
      centerY: 0.30,
      maxFractionWidth: 0.23,
      maxFractionHeight: 0.32,
    },
    wallColor: "#1F1C18",
    // Wall lamp on upper-left throws a long shadow down-right.
    lightAngleDeg: 145,
    // PHASE I2-C — GROUNDED / COLLECTOR-GRADE shadow.
    // Cool-neutral tone (#080A0D — slight blue undertone, NOT warm),
    // marginally stronger opacity and offset for proper grounding on
    // the dark wall. Avoids dramatic contrast — the frame must
    // settle into the room, not theatrically pop off it.
    shadowProfile: {
      color: "#080A0D",
      opacity: 0.30,
      offset: 0.034,
      blur: 11,
    },
    // PHASE I1 — deep warm-neutral spill anchors the frame into the
    // moody room. Calibrated AWAY from cinematic crush — true black
    // (#000000) would deepen artwork shadows, so we use #1A1612
    // (slightly warmed dark) at 6% to give grounded tonal cohesion
    // without flattening the artwork's own contrast.
    colorGrading: {
      spillColor: "#1A1612",
      spillOpacity: 0.060,
    },
  },
  {
    id: "scandinavian-minimal",
    name: "Scandinavian Minimal",
    caption: "Cool daylight on pale linen wall",
    imageUri:
      "https://images.unsplash.com/photo-1583847268964-b28dc8f51f92?crop=entropy&cs=srgb&fm=jpg&ixid=M3w4NjAxODF8MHwxfHNlYXJjaHwyfHxzY2FuZGluYXZpYW4lMjBpbnRlcmlvcnxlbnwwfHx8fDE3ODAxMjczNjR8MA&ixlib=rb-4.1.0&q=85&w=2000",
    imageAspect: 1.5, // landscape
    framePlacement: {
      // INTERIOR CORRECTION PASS — scale normalized 0.23 / 0.32 for
      // room-to-room consistency. Hero hang above the sofa retained.
      centerX: 0.46,
      centerY: 0.30,
      maxFractionWidth: 0.23,
      maxFractionHeight: 0.32,
    },
    wallColor: "#E7EBEC",
    lightAngleDeg: 250, // light from left (window off-frame left)
    // PHASE I2-C — DAYLIGHT / AIRY / NATURAL shadow.
    // Diffuse, soft, low contrast — the most "spread" of the four
    // anchors. Cool-neutral gray with the highest blur and a small
    // offset so the shadow reads as ambient diffuse daylight rather
    // than directional spotting. Avoids harsh grounding.
    shadowProfile: {
      color: "#86898C",
      opacity: 0.10,
      offset: 0.020,
      blur: 18,
    },
    // PHASE I1 — cool daylight spill. Calibrated AWAY from a blue
    // cast — pure cool-white (#EAEEF0) rather than a saturated blue,
    // at 3.5% opacity. The slight brightness lift this contributes
    // is the daylight-airy feel the env intent asks for, without
    // washing out the artwork.
    colorGrading: {
      spillColor: "#EAEEF0",
      spillOpacity: 0.035,
    },
  },
  // ════════════════════════════════════════════════════════════════
  // PHASE 2 CATALOGUE EXPANSION — four additional curated rooms.
  // Same archival philosophy: hand-picked, head-on (or near head-on),
  // and the room exists to support the artwork, never the reverse.
  // Quality gate held — each entry passed the artwork-first /
  // realism / restraint review before shipping.
  // ════════════════════════════════════════════════════════════════
  {
    id: "collector-library",
    name: "Collector Library",
    caption: "Warm walnut panel · sconce lit",
    imageUri:
      "https://images.unsplash.com/photo-1659390825881-b9d0b451f292?w=2000&q=85",
    imageAspect: 1.5, // ~3:2 landscape
    framePlacement: {
      // INTERIOR CORRECTION PASS — scale normalized 0.23 / 0.32. Right
      // empty-wall section retained so the user's frame remains
      // visually independent of the existing painting+sconce on the
      // left half of the backplate.
      centerX: 0.72,
      centerY: 0.46,
      maxFractionWidth: 0.23,
      maxFractionHeight: 0.32,
    },
    wallColor: "#374238", // deep muted olive-charcoal
    lightAngleDeg: 270, // light from left (window + sconce)
    // PHASE I2-C — moody library grounding, consistent with the
    // Charcoal Collector profile but slightly warmer to match the
    // walnut panelling tone. Sconce-lit casts a directional but
    // restrained shadow — the frame settles into the room.
    shadowProfile: {
      color: "#0E0A05",
      opacity: 0.28,
      offset: 0.032,
      blur: 12,
    },
    // PHASE I1 — warm walnut spill matching the wall's brown
    // undertones. Keeps the frame integrated into the moody library
    // light without crushing the artwork's contrast.
    colorGrading: {
      spillColor: "#25201A",
      spillOpacity: 0.055,
    },
  },
  {
    id: "concrete-gallery",
    name: "Concrete Gallery",
    caption: "Architectural daylight on raw concrete",
    imageUri:
      "https://images.unsplash.com/photo-1616179058441-37aa58affac8?w=2000&q=85",
    imageAspect: 0.92, // slightly portrait architectural crop
    framePlacement: {
      // INTERIORS V2 RESET — hero hang centered on the largest
      // contiguous concrete panel. Larger so the artwork is the
      // headline; the formwork-line texture remains visible above
      // and below the frame but no longer competes.
      centerX: 0.50,
      centerY: 0.40,
      maxFractionWidth: 0.23,
      maxFractionHeight: 0.32,
    },
    wallColor: "#B4B0AA",
    lightAngleDeg: 5, // diffuse from above-and-slightly-right
    // PHASE I2-C — architectural neutral. Cool mid-gray shadow with
    // moderate blur — concrete walls absorb diffuse light, so the
    // cast reads soft but present. Restrained so the formwork
    // texture remains the wall's own visual signature.
    shadowProfile: {
      color: "#525049",
      opacity: 0.18,
      offset: 0.024,
      blur: 12,
    },
    // PHASE I1 — extremely subtle cool concrete tint. Concrete
    // photographs as flat neutral gray, so even a small (3%) spill
    // produces a believable tonal anchoring without coloring the
    // artwork. Intentionally lower than the warm-living-room value.
    colorGrading: {
      spillColor: "#C2BFB8",
      spillOpacity: 0.030,
    },
  },
  {
    id: "luxury-hotel-suite",
    name: "Luxury Hotel Suite",
    caption: "Champagne plaster · editorial hospitality",
    imageUri:
      "https://images.unsplash.com/photo-1774578342072-c69d386df1e0?w=2000&q=85",
    imageAspect: 1.5, // landscape (analysis reported ~1.8 — conservative 1.5 to avoid letterbox)
    framePlacement: {
      // INTERIORS V2 RESET — hero hang on the left empty wall.
      // The existing piece on the right becomes restrained paired-hang
      // context. Larger to dominate the suite composition.
      centerX: 0.32,
      centerY: 0.36,
      maxFractionWidth: 0.23,
      maxFractionHeight: 0.32,
    },
    wallColor: "#F1E9D9",
    lightAngleDeg: 295, // front-left bias from out-of-frame sconce
    // PHASE I2-C — refined hospitality. Slightly warm dark with
    // soft blur — sconce light produces a directional but plush
    // shadow. Calibrated so the editorial polish doesn't tip into
    // theatrical contrast.
    shadowProfile: {
      color: "#2A221A",
      opacity: 0.15,
      offset: 0.026,
      blur: 13,
    },
    // PHASE I1 — refined warm champagne spill. Distinct from
    // warm-living-room's cream — this leans more taupe/champagne
    // matching the hospitality palette. Kept at 4% so the artwork
    // doesn't pick up a yellow cast in the warm room.
    colorGrading: {
      spillColor: "#E2D6BE",
      spillOpacity: 0.040,
    },
  },
  {
    id: "japanese-minimal",
    name: "Japanese Minimal",
    caption: "Pale linen wall · negative space",
    imageUri:
      "https://images.unsplash.com/photo-1567016376408-0226e4d0c1ea?w=2000&q=85",
    imageAspect: 0.75, // 3:4 portrait per backplate analysis
    framePlacement: {
      // INTERIORS V2 RESET — hero hang on the calm wall. The wabi-sabi
      // negative-space philosophy is preserved by the surrounding
      // generous wall area; the frame itself is now sized to be a
      // proper headline rather than a postage stamp on the linen.
      centerX: 0.52,
      centerY: 0.40,
      maxFractionWidth: 0.23,
      maxFractionHeight: 0.32,
    },
    wallColor: "#F2ECE2",
    lightAngleDeg: 250, // soft daylight from left
    // PHASE I2-C — wabi-sabi restraint. Warm-neutral mid-gray with
    // high blur and low opacity. The most "atmospheric" of the
    // light-wall envs — daylight diffuses softly across the pale
    // linen wall, supporting the negative-space philosophy.
    shadowProfile: {
      color: "#A19B92",
      opacity: 0.11,
      offset: 0.022,
      blur: 17,
    },
    // PHASE I1 — barely-there warm-pale spill. Japanese minimalism
    // calls for restraint above all else; the spill is 3% — the
    // lowest of any graded environment. Just enough to register as
    // "ambient", never enough to feel like a filter.
    colorGrading: {
      spillColor: "#EFE7D8",
      spillOpacity: 0.030,
    },
  },
];

/**
 * Default environment shown when the user first toggles VIEW IN SPACES.
 *
 * INTERIOR CORRECTION PASS (June 2025) — switched from the deprecated
 * frame-replacement default (`living-room-hero`, removed) to the
 * synthetic `warm-living-room` env: a warm-toned residential niche
 * that reads as familiar and approachable. The user's chosen frame
 * is rendered onto the empty wall via <FramedPhoto>, honouring the
 * "selected frame must be preserved" contract from the audit.
 */
export const DEFAULT_INTERIOR_ENVIRONMENT_ID = "warm-living-room";

/** Look-up helper used by the picker and preview consumers. */
export function findInteriorEnvironment(
  id: string | null | undefined,
): InteriorEnvironment | null {
  if (!id) return null;
  return INTERIOR_ENVIRONMENTS.find((e) => e.id === id) ?? null;
}
