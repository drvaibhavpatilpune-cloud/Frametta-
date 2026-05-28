/**
 * framedPhotoMaterialTargets.ts — pure derivation of material-driven
 * target opacities used by the FramedPhoto animation system.
 *
 * Extracted from /app/frontend/src/components/FramedPhoto.tsx during
 * the FramedPhoto.tsx modular cleanup. Values are byte-identical to
 * the previous inline IIFE expressions.
 *
 * MICRO-LIGHTING REFINEMENT (preserved): walnut grain stays at 0.24 so
 * the dark wood absorbs light into tonal depth instead of reading as a
 * surface decal. Ash and oak are very restrained (already calm).
 *
 * Material overlays are RESTRAINED, artwork-first. Wood materials
 * produce a subtle grain modulation over the dominant frame colour;
 * metal materials produce a faint directional sheen (matte aluminum)
 * or brushed sheen + patina (antique bronze).
 */
import type { FrameMaterial } from "@/src/lib/frameProfile";

/** Wood-grain overlay target opacity. Returns 0 for non-wood materials
 *  so the cross-fade from wood → metal cleanly fades the grain out.
 *
 *  Phase H polish — walnut dropped 0.24 → 0.20 so the dark wood absorbs
 *  light into tonal depth rather than reading as a visible grain decal.
 *  Oak / ash unchanged (already calm). */
export function woodGrainTarget(material: FrameMaterial): number {
  if (material === "natural-oak") return 0.22;
  if (material === "dark-walnut") return 0.20; // refined absorption
  if (material === "white-ash") return 0.10;   // very subtle on pale wood
  return 0;
}

/** Matte-aluminum sheen target opacity (0 or 1 — fade-driven). */
export function aluminumSheenTarget(material: FrameMaterial): number {
  return material === "matte-aluminum" ? 1 : 0;
}

/** Antique-bronze brushed-sheen + patina target opacity (0 or 1). */
export function bronzeSheenTarget(material: FrameMaterial): number {
  return material === "antique-bronze" ? 1 : 0;
}

/**
 * Depth shadow intensity inside the mat — the frame's inner edge
 * casts a soft shadow onto the mat. The deeper the profile, the more
 * pronounced.
 *
 * Phase H polish — values restrained: gallery 1.0 → 0.85, medium
 * 0.65 → 0.55, slim 0.35 → 0.30. The mat now reads as quietly
 * receiving the moulding rather than visibly stepping under it.
 * Restraint over depth-theatre.
 */
export function depthShadowTarget(
  profileDepth: "slim" | "medium" | "gallery" | undefined,
  hasMat: boolean,
): number {
  if (!hasMat) return 0; // no mat = no inner-edge shadow surface
  if (profileDepth === "slim") return 0.30;
  if (profileDepth === "gallery") return 0.85;
  return 0.55; // medium
}
