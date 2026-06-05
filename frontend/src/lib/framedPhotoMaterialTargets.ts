/**
 * framedPhotoMaterialTargets.ts — pure derivation of material-driven
 * target opacities used by the FramedPhoto animation system.
 *
 * Extracted from /app/frontend/src/components/FramedPhoto.tsx during
 * the FramedPhoto.tsx modular cleanup.
 *
 * MICRO-REFINEMENT PASS — values dialled down one more notch so the
 * frame reads as quietly collected (archival) rather than freshly cut.
 * Wood grain absorbs into the wood, doesn't sit on top of it. Mat depth
 * shadow whispers rather than announces the moulding's step.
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
 *  Micro-Refinement Pass — overall ~15% reduction across the three woods.
 *  Oak 0.22 → 0.19. Walnut 0.20 → 0.17 (the previous 0.20 still read as
 *  a decal on dark wood under bright canvas modes). Ash 0.10 → 0.08
 *  (ash is so pale that even a faint grain registers — pull it lower).
 *  The wood now reads as "wood material" rather than "wood texture
 *  overlay". */
export function woodGrainTarget(material: FrameMaterial): number {
  if (material === "natural-oak") return 0.19;
  if (material === "dark-walnut") return 0.17;
  if (material === "white-ash") return 0.08;
  // Mahogany — warmer than walnut, slightly more grain visible because
  // mahogany has tighter, more directional grain than the diffuse
  // walnut surface. Tuned so the reddish-brown reads as wood rather
  // than as a flat brown colour.
  if (material === "mahogany") return 0.18;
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
 * 0.65 → 0.55, slim 0.35 → 0.30.
 *
 * Micro-Refinement Pass — restraint dialled one more notch so the mat
 * looks like archival board quietly receiving the moulding rather than
 * a slot the moulding presses into.
 *   • gallery 0.85 → 0.70
 *   • medium  0.55 → 0.45
 *   • slim    0.30 → 0.24
 * The depth is still readable but now communicates physical surface
 * relationship instead of dramatic step.
 */
export function depthShadowTarget(
  profileDepth: "slim" | "medium" | "gallery" | undefined,
  hasMat: boolean,
): number {
  if (!hasMat) return 0; // no mat = no inner-edge shadow surface
  if (profileDepth === "slim") return 0.24;
  if (profileDepth === "gallery") return 0.70;
  return 0.45; // medium
}
