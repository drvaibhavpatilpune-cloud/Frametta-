/**
 * Material display helpers — keeps the UI's hybrid label ("Archetype ·
 * Material") consistent across catalogue, FrameCard, editor header, etc.
 */
import type { FrameMaterial, FrameOption } from "./api";

const MATERIAL_NAMES: Record<FrameMaterial, string> = {
  "matte-aluminum": "Matte Black Aluminum",
  "natural-oak": "Natural Oak",
  "white-ash": "White Ash",
  "dark-walnut": "Dark Walnut",
  "antique-bronze": "Antique Bronze",
};

export function materialDisplayName(
  material: FrameMaterial | string | null | undefined,
): string | null {
  if (!material) return null;
  return MATERIAL_NAMES[material as FrameMaterial] ?? null;
}

/**
 * Composite "Archetype · Material" string used in headers / list rows.
 * Falls back to plain frame.name if archetype / material aren't present.
 */
export function frameHybridLabel(frame: FrameOption): string {
  const arch = (frame as any).archetype as string | undefined;
  const material = materialDisplayName((frame as any).material);
  if (arch && material) return `${arch} · ${material}`;
  if (material) return material;
  return frame.name;
}
