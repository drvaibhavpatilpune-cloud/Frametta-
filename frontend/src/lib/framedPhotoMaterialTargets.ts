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
 *  so the cross-fade from wood → metal cleanly fades the grain out. */
export function woodGrainTarget(material: FrameMaterial): number {
  if (material === "natural-oak") return 0.22;
  if (material === "dark-walnut") return 0.24; // softer absorption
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
 */
export function depthShadowTarget(
  profileDepth: "slim" | "medium" | "gallery" | undefined,
  hasMat: boolean,
): number {
  if (!hasMat) return 0; // no mat = no inner-edge shadow surface
  if (profileDepth === "slim") return 0.35;
  if (profileDepth === "gallery") return 1.0;
  return 0.65; // medium
}
