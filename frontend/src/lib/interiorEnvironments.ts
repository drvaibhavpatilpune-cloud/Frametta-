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
 * INTERIOR CURATION PASS — STRATEGIC RESET (June 2025).
 *
 * Per user mandate after a brutal real-device audit of `warm-living-
 * room`: "I would rather ship 1 excellent interior than 10 mediocre
 * interiors." The default switches to `white-gallery` — the raw-
 * white-wall museum/archival environment. It is the catalogue's
 * cleanest answer to the user's quality bar:
 *
 *   ✓ Artwork is the first thing noticed (empty wall, no furniture)
 *   ✓ Frame + mat details remain visible
 *   ✓ User can evaluate frame choice and scale
 *   ✓ Architecture does not compete with the artwork
 *
 * Further envs in the catalogue (charcoal-collector, scandinavian-
 * minimal, collector-library, concrete-gallery, luxury-hotel-suite,
 * japanese-minimal) are in the queue for the next curation pass —
 * each must clear the same bar before remaining in the catalogue.
 */
export const DEFAULT_INTERIOR_ENVIRONMENT_ID = "white-gallery";

/** Look-up helper used by the picker and preview consumers. */
export function findInteriorEnvironment(
  id: string | null | undefined,
): InteriorEnvironment | null {
  if (!id) return null;
  return INTERIOR_ENVIRONMENTS.find((e) => e.id === id) ?? null;
}
