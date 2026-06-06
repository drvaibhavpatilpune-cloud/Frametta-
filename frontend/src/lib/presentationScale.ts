/**
 * presentationScale — session-scoped scale store for the
 * Presentation Hub. Persists the user's pinch-to-scale value
 * across mode switches within a single presentation session.
 *
 * Reset semantics:
 *   • Resets to PRES_SCALE_DEFAULT when the Presentation Hub is
 *     EXITED (route blur), NOT on every mode switch.
 *   • Pure in-memory — survives mode switches, lost on app reload.
 *
 * Design rationale per user spec (2026-06):
 *   "Persist scale while user remains in the presentation session"
 *
 * Limits are also locked here so every renderer reads the same
 * bounds and the validation rule ("frame must not exceed viewport
 * bounds") has a single source of truth.
 */
import { useEffect, useState } from "react";

export const PRES_SCALE_MIN = 0.70;
export const PRES_SCALE_DEFAULT = 1.00;
export const PRES_SCALE_MAX = 1.40;

// Per-mode max scale override. Museum mode keeps the plaque INSIDE
// the stage by design (it's the museum-label aesthetic), so the
// frame cannot scale all the way to PRES_SCALE_MAX without
// colliding with the plaque. Validation: cap at 1.20 for museum.
// All other modes use PRES_SCALE_MAX.
export const PRES_SCALE_MAX_BY_MODE: Record<string, number> = {
  museum: 1.20,
};

export function clampScale(s: number, modeId?: string): number {
  const maxForMode = modeId
    ? PRES_SCALE_MAX_BY_MODE[modeId] ?? PRES_SCALE_MAX
    : PRES_SCALE_MAX;
  if (Number.isNaN(s) || !Number.isFinite(s)) return PRES_SCALE_DEFAULT;
  return Math.min(Math.max(s, PRES_SCALE_MIN), maxForMode);
}

// ── In-memory pub/sub store ──────────────────────────────────────
let _scale = PRES_SCALE_DEFAULT;
const _subs = new Set<(s: number) => void>();

export function getPresentationScale(): number {
  return _scale;
}

export function setPresentationScale(next: number, modeId?: string): number {
  const clamped = clampScale(next, modeId);
  if (clamped === _scale) return _scale;
  _scale = clamped;
  for (const fn of _subs) {
    try {
      fn(_scale);
    } catch {}
  }
  return _scale;
}

export function resetPresentationScale(): void {
  setPresentationScale(PRES_SCALE_DEFAULT);
}

/**
 * React hook — subscribes to scale changes so component re-renders
 * when another renderer (or pinch gesture) updates the shared
 * value.
 */
export function usePresentationScale(modeId?: string): number {
  const [s, setS] = useState<number>(_scale);
  useEffect(() => {
    const onChange = (next: number) => setS(next);
    _subs.add(onChange);
    return () => {
      _subs.delete(onChange);
    };
  }, []);
  // If the current scale exceeds this mode's max (mode switch),
  // clamp it down without firing extra renders.
  if (modeId) {
    const maxForMode =
      PRES_SCALE_MAX_BY_MODE[modeId] ?? PRES_SCALE_MAX;
    if (s > maxForMode) return maxForMode;
  }
  return s;
}
