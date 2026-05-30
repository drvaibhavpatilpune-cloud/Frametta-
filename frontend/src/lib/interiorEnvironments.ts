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
  /** Shadow intensity 0..1. Lower for soft diffused rooms; higher
   *  for moody collector walls with directional spots. */
  shadowIntensity: number;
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
      centerX: 0.45, // slightly left of center to avoid window/chair
      centerY: 0.46, // gallery-hang height — slightly above centre
      maxFractionWidth: 0.42,
      maxFractionHeight: 0.55,
    },
    wallColor: "#F4F2EE",
    lightAngleDeg: 135, // light from upper right (window on right)
    shadowIntensity: 0.18,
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
      // Sits on the calm taupe wall between archway (left) and fireplace (right).
      centerX: 0.40,
      centerY: 0.42,
      maxFractionWidth: 0.30,
      maxFractionHeight: 0.42,
    },
    wallColor: "#EDE5D7",
    lightAngleDeg: 110, // soft diffused, slight right-side bias
    shadowIntensity: 0.16,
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
      // Mounted above the headboard, shifted slightly right so the
      // wall-lamp on the upper left becomes contextual light source
      // rather than competing with the artwork.
      centerX: 0.52,
      centerY: 0.30,
      maxFractionWidth: 0.42,
      maxFractionHeight: 0.40,
    },
    wallColor: "#1F1C18",
    // Wall lamp on upper-left throws a long shadow down-right.
    lightAngleDeg: 145,
    // PHASE I1 — slight bump from 0.32 → 0.40 so the cast shadow
    // gives clearer frame/background separation on the dark wall
    // (per spec). Still calm, never theatrical.
    shadowIntensity: 0.40,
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
      // KNOWN LIMITATION FOR REVIEW: this backplate already contains
      // two framed pieces above the sofa. The user's frame is
      // positioned to COVER the left existing piece (so it visually
      // reads as "the user's art replacing the framed piece on the
      // wall"). The second existing frame on the right becomes
      // pleasant supporting context. If this reads as compromised on
      // visual review, the entry should be re-sourced with a clean
      // empty Scandinavian wall.
      centerX: 0.38,
      centerY: 0.40,
      maxFractionWidth: 0.22,
      maxFractionHeight: 0.36,
    },
    wallColor: "#E7EBEC",
    lightAngleDeg: 250, // light from left (window off-frame left)
    shadowIntensity: 0.14,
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
];

/**
 * Default environment shown when the user first toggles VIEW IN SPACES.
 * White Gallery is the safest entry point — neutral, clean, and the
 * frame reads the same way it does in the in-app preset preview.
 */
export const DEFAULT_INTERIOR_ENVIRONMENT_ID = "white-gallery";

/** Look-up helper used by the picker and preview consumers. */
export function findInteriorEnvironment(
  id: string | null | undefined,
): InteriorEnvironment | null {
  if (!id) return null;
  return INTERIOR_ENVIRONMENTS.find((e) => e.id === id) ?? null;
}
