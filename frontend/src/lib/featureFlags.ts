/**
 * Feature flags for FrameLab.
 *
 * Phase 1 (templated-canvas-v1) — gates the new Skia-based Premium
 * Mockup Studio pipeline. Off by default in production, on in dev so
 * internal testing can validate the warp + auto-matting flow without
 * affecting paying users.
 *
 * Flags are intentionally synchronous + module-scoped so any screen
 * can short-circuit gracefully (`if (!isMockupStudioEnabled()) return
 * null;`). When we promote the flag to remote-config later, the
 * functional API will remain the same — only the resolver inside
 * `flagValue()` changes.
 */

export type FeatureFlag =
  | "templated-canvas-v1";

// ─── Defaults ───────────────────────────────────────────────────────
// Beta channel: on in __DEV__, off in production. The catalog and
// canvas screens are still reachable directly via deep link for QA
// (the route files exist regardless of the flag) — the flag only
// gates the discovery entry point on the Home screen.
const FLAG_DEFAULTS: Record<FeatureFlag, boolean> = {
  "templated-canvas-v1": __DEV__,
};

// ─── Public API ─────────────────────────────────────────────────────
export function isFlagEnabled(flag: FeatureFlag): boolean {
  return FLAG_DEFAULTS[flag] === true;
}

export function isMockupStudioEnabled(): boolean {
  return isFlagEnabled("templated-canvas-v1");
}
