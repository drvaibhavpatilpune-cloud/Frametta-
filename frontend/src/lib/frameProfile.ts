/**
 * frameProfile — single source of truth for the physical-profile depth cues
 * used to render a frame as a dimensional object across every surface of the
 * app (catalogue thumbnails, editor preview, export output).
 *
 * Phase F1A — Frame Bevel & Depth Realism System.
 *
 * Each material is now characterised by SEVEN restrained directional cues:
 *
 *   • topHighlight     — a directional key-light from above lands on the
 *                        top face of the moulding.
 *   • leftHighlight    — same key light grazes the left face (subtler).
 *   • sideWallShadow   — right & bottom faces fall into shadow, giving
 *                        the moulding visible thickness.
 *   • innerLipShadow   — the RECESS where the moulding steps down to the
 *                        mat. THE cue that makes a frame read as a real
 *                        physical object rather than a colored border.
 *   • mitreOpacity     — the 45° seam where two moulding sticks meet at
 *                        the corner. Almost subliminal — easy to miss
 *                        consciously, but hard to fake without it.
 *   • outerChamfer     — NEW (F1A). A whisper-thin highlight band on the
 *                        outer edge of the moulding catching grazing
 *                        light. Communicates that the frame has a real
 *                        cut edge (not a printed border).
 *   • cornerOcclusion  — NEW (F1A). Soft darkening where two moulding
 *                        sticks meet at the corner. Suggests physical
 *                        construction depth, ambient-occlusion-style.
 *
 * Lighting direction is FIXED across all frames (key light from top-left,
 * gentle, restrained). This is what creates catalogue coherence — every
 * frame is photographed under the same gallery light.
 *
 * Alphas are tuned to stay subtle. Above ~0.35 it tips from "premium
 * physical object" into "game-engine bevel". Below ~0.06 it disappears.
 */

export type FrameMaterial =
  | "matte-aluminum"
  | "natural-oak"
  | "white-ash"
  | "dark-walnut"
  | "antique-bronze"
  // Catalogue expansion — June 2025. Artist-survey-driven additions
  // covering traditional + watercolor + exhibition presentation styles
  // not represented by the original 5-material set.
  | "cream-gesso"            // Traditional Cream Gallery — wide warm-white moulding
  | "matte-black-shadowbox"  // Deep Black Shadowbox — thick exhibition profile
  | "mahogany"               // Warm reddish-brown wood — watercolor-friendly
  | null
  | undefined;

export type ProfileDepth = "slim" | "medium" | "gallery" | undefined;

export type ProfileCue = {
  /** Top-face directional light alpha (0..1). */
  topHighlight: number;
  /** Left-face directional light alpha (0..1). */
  leftHighlight: number;
  /** Right + bottom face shadow alpha (0..1) — depth cue. */
  sideWallShadow: number;
  /** Inner-edge recess shadow alpha (0..1) — moulding steps down to mat. */
  innerLipShadow: number;
  /** 45° mitre seam shadow alpha (0..1) — corner craftsmanship cue. */
  mitreOpacity: number;
  /** NEW (F1A) — outer-edge highlight alpha (0..1) — grazing light on
   *  the cut edge of the moulding. Read as a real physical edge.
   *  0 = no chamfer rendered. ≤0.12 keeps it whisper-soft. */
  outerChamfer: number;
  /** NEW (F1A) — corner-junction occlusion alpha (0..1) — soft AO
   *  where two moulding sticks meet at a corner. Suggests physical
   *  construction depth. ≤0.15 stays restrained. */
  cornerOcclusion: number;
};

/**
 * Per-material calibrated cue alphas. Each material is hand-tuned against
 * the catalogue under Soft Gallery Light so the SILHOUETTE of the moulding
 * is identifiable in <100ms at thumbnail scale, AND the new F1A depth cues
 * (chamfer + corner occlusion) add tactile realism without competing with
 * the artwork.
 */
export function getProfileCue(material: FrameMaterial): ProfileCue {
  switch (material) {
    case "matte-aluminum":
      // Machined precision — restrained edge highlight, no specular,
      // no inner lip (single-piece extrusion meets the mat flush).
      // F1A: thin outer chamfer (0.08) catches the metal cut edge —
      // a defining characteristic of brushed aluminum mouldings. No
      // corner occlusion (machined corners are crisp, not joined).
      // Phase H polish — topHighlight 0.13 → 0.11 to reduce specular
      // intensity; aluminum should read as precision, not gloss.
      //
      // Micro-Refinement Pass — pulled one more notch quieter so the
      // aluminum reads as matte machined, not jewellery-shiny.
      // topHighlight 0.11 → 0.09, leftHighlight 0.07 → 0.05,
      // sideWallShadow 0.10 → 0.08, outerChamfer 0.08 → 0.06.
      return {
        topHighlight: 0.09,
        leftHighlight: 0.05,
        sideWallShadow: 0.08,
        innerLipShadow: 0,
        mitreOpacity: 0,
        outerChamfer: 0.06,
        cornerOcclusion: 0.03,
      };
    case "natural-oak":
      // Soft Nordic warmth — diffuse, not directional. Inner-lip
      // readable for the carved-step feel.
      // F1A: medium outer chamfer (0.07) reads as a softly-planed wood
      // edge; corner occlusion (0.09) shows the constructed mitre joint
      // where two oak sticks meet.
      //
      // Micro-Refinement Pass — pulled into archival quietness. The oak
      // now reads as catalogued (calm, holding the photo) rather than
      // freshly milled (assertive, demonstrating its profile).
      // sideWallShadow 0.14 → 0.12, innerLipShadow 0.16 → 0.14,
      // cornerOcclusion 0.09 → 0.07.
      return {
        topHighlight: 0.08,
        leftHighlight: 0.05,
        sideWallShadow: 0.12,
        innerLipShadow: 0.14,
        mitreOpacity: 0.07,
        outerChamfer: 0.06,
        cornerOcclusion: 0.07,
      };
    case "white-ash":
      // Airier architectural floater — matte-absorbent pale wood.
      // No inner lip — the float gap handles the recess role.
      // F1A: subtle chamfer (0.05) — ash is so pale that aggressive
      // chamfering would read as a chalky edge. Corner occlusion (0.06)
      // is gentle so the frame keeps its bright, floating feel.
      //
      // Micro-Refinement Pass — ash was already calm; only the outer
      // chamfer pulled to 0.04 so the planed edge truly whispers
      // against the pale wood surface.
      return {
        topHighlight: 0.07,
        leftHighlight: 0.04,
        sideWallShadow: 0.07,
        innerLipShadow: 0,
        mitreOpacity: 0.04,
        outerChamfer: 0.04,
        cornerOcclusion: 0.05,
      };
    case "dark-walnut":
      // Collector-grade absorption — dark wood absorbs light softly.
      // Reads as quiet luxury, not heavy cinematic.
      // F1A: pronounced chamfer (0.10) — walnut's polished edge catches
      // grazing light strongly. Corner occlusion (0.13) is the strongest
      // of any wood, communicating thick carved mitres.
      // Phase H polish — dialled back from "pronounced moulding" to
      // "quiet absorbent moulding". sideWall 0.22 → 0.18, innerLip
      // 0.24 → 0.20, cornerOcclusion 0.13 → 0.10. The frame still
      // reads as a thick walnut profile, but now communicates restraint
      // rather than cinematic depth.
      //
      // Micro-Refinement Pass — one more notch quieter. Walnut should
      // read as ABSORBENT (dark wood swallows light) not as DENSE
      // (dark wood announces its mass). sideWall 0.18 → 0.15,
      // innerLip 0.20 → 0.17, outerChamfer 0.10 → 0.08,
      // cornerOcclusion 0.10 → 0.08.
      return {
        topHighlight: 0.06,
        leftHighlight: 0.04,
        sideWallShadow: 0.15,
        innerLipShadow: 0.17,
        mitreOpacity: 0.10,
        outerChamfer: 0.08,
        cornerOcclusion: 0.08,
      };
    case "antique-bronze":
      // Museum heritage — aged matte metal, not casino-gold or chrome.
      // F1A: subtle bronze edge chamfer (0.09) catches a warm grazing
      // highlight; gentle corner occlusion (0.08) — bronze frames have
      // soft-cast corners, not hard-jointed ones.
      // Phase H polish — sideWall 0.16 → 0.13, innerLip 0.18 → 0.15.
      // Museum-restrained, never assertive. The patina overlay carries
      // most of bronze's identity; profile cues now sit underneath
      // rather than competing with it.
      //
      // Micro-Refinement Pass — bronze should suggest aged museum metal,
      // not a polished brass cast. Top/left highlights pulled down so
      // it doesn't catch the eye as "gold". sideWall 0.13 → 0.11,
      // innerLip 0.15 → 0.13, outerChamfer 0.09 → 0.07,
      // cornerOcclusion 0.08 → 0.06.
      return {
        topHighlight: 0.09,
        leftHighlight: 0.05,
        sideWallShadow: 0.11,
        innerLipShadow: 0.13,
        mitreOpacity: 0.08,
        outerChamfer: 0.07,
        cornerOcclusion: 0.06,
      };
    case "cream-gesso":
      // Traditional Cream Gallery — wide warm-white moulding with a
      // gentle museum bevel. Reads as restrained, archival, the natural
      // companion for watercolour and traditional painting. We keep the
      // highlights low so the cream surface doesn't blow out and lose
      // its warmth; innerLip is moderate-high to signal the deep recess
      // typical of wider museum mouldings; outer chamfer is soft so
      // the planed edge whispers rather than shines.
      return {
        topHighlight: 0.07,
        leftHighlight: 0.04,
        sideWallShadow: 0.10,
        innerLipShadow: 0.18,
        mitreOpacity: 0.05,
        outerChamfer: 0.05,
        cornerOcclusion: 0.06,
      };
    case "matte-black-shadowbox":
      // Deep Black Shadowbox — thick exhibition profile, artwork
      // recessed inside a meaningful well. Top/left highlights kept
      // extremely low (matte black absorbs almost all directional
      // light); side wall + inner lip are the strongest in the
      // catalogue because the depth IS the identity. Corner occlusion
      // pulled up so the thick joinery reads as exhibition-grade.
      return {
        topHighlight: 0.05,
        leftHighlight: 0.03,
        sideWallShadow: 0.22,
        innerLipShadow: 0.26,
        mitreOpacity: 0.06,
        outerChamfer: 0.05,
        cornerOcclusion: 0.12,
      };
    case "mahogany":
      // Warm reddish-brown wood — watercolour-friendly traditional
      // moulding. Sits between oak (lighter) and walnut (darker) in
      // tonal weight. Inner lip slightly more pronounced than oak
      // because mahogany mouldings traditionally step deeper to the
      // mat. Corner occlusion mid-strength — mahogany frames have
      // visible carved mitres but not as deep as walnut.
      return {
        topHighlight: 0.07,
        leftHighlight: 0.04,
        sideWallShadow: 0.13,
        innerLipShadow: 0.16,
        mitreOpacity: 0.08,
        outerChamfer: 0.07,
        cornerOcclusion: 0.08,
      };
    default:
      // Generic conservative fallback (used for any frame without an
      // assigned material — keeps the silhouette readable + adds a
      // modest amount of F1A depth so the frame never reads as a flat
      // colored border).
      return {
        topHighlight: 0.10,
        leftHighlight: 0.06,
        sideWallShadow: 0.16,
        innerLipShadow: 0.16,
        mitreOpacity: 0.08,
        outerChamfer: 0.07,
        cornerOcclusion: 0.08,
      };
  }
}

/**
 * Depth-multiplier helpers. The moulding's "thickness" cue (how far the
 * side-wall shadow extends, how tall the inner-lip recess is) tracks the
 * physical-depth class of the frame, not just its visible thickness.
 *
 * slim     — minimal depth (aluminum, ash)
 * medium   — standard moulding depth (oak, walnut)
 * gallery  — pronounced collector depth (bronze)
 */
export function getSideWallDepthFactor(depth: ProfileDepth): number {
  if (depth === "slim") return 0.40;
  if (depth === "gallery") return 0.55;
  return 0.48; // medium (default)
}

export function getInnerLipDepthFactor(depth: ProfileDepth): number {
  if (depth === "slim") return 0.14;
  if (depth === "gallery") return 0.22;
  return 0.18; // medium (default)
}

/**
 * NEW (F1A) — outer-chamfer extent factor. The chamfer highlight band
 * width is `fw * chamferFactor`. Slim mouldings get a thinner chamfer;
 * gallery mouldings get a slightly broader one (more cut surface
 * catching light).
 */
export function getOuterChamferFactor(depth: ProfileDepth): number {
  if (depth === "slim") return 0.06;
  if (depth === "gallery") return 0.10;
  return 0.08; // medium (default)
}

/**
 * NEW (F1A) — corner-occlusion extent factor. The corner-AO square
 * side length is `fw * cornerFactor`. Larger on collector-grade
 * mouldings where the corner joint is visually pronounced.
 */
export function getCornerOcclusionFactor(depth: ProfileDepth): number {
  if (depth === "slim") return 0.55;
  if (depth === "gallery") return 0.85;
  return 0.70; // medium (default)
}
