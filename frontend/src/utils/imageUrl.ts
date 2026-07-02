/**
 * imageUrl.ts — environment-aware image URL resolver.
 *
 * Sprint 2026-07-02 hotfix (deployed-web black-container bug),
 * hardened with explicit `__DEV__` / production branching.
 *
 * Mockup Studio background assets travel through two ingress paths:
 *   • Emergent customer-assets CDN — absolute `https://customer-assets.emergentagent.com/…`
 *   • FastAPI backend uploads     — relative `/api/uploads/…`
 *
 * On the deployed web build at `https://app.emergent.sh`, RELATIVE
 * URLs were resolving against `window.location.origin` (the FRONTEND
 * host) instead of the backend, so images 404'd and Skia painted
 * their containers as solid black rectangles. This helper is the
 * single source of truth for normalising any inbound URL.
 *
 * Resolution ladder (first match wins):
 *   1. null / empty / whitespace-only         → null (loading skeleton)
 *   2. `http(s)://…` absolute URL             → returned unchanged
 *   3. `blob:` / `data:` / `file:` URIs       → returned unchanged
 *   4. `__DEV__ === true` AND leading-slash   → returned unchanged
 *        (Metro dev server proxies /api/… straight to FastAPI)
 *   5. `EXPO_PUBLIC_ASSET_CDN` env var set    → prepended with the CDN base
 *        (production/prod-preview override — e.g. GCS bucket URL)
 *   6. `EXPO_PUBLIC_BACKEND_URL` env var set  → prepended (default prod path)
 *   7. Everything else                        → returned unchanged
 *        (fallback: at least don't dead-lock a broken deploy)
 *
 * Note on the crossOrigin story: `resolveImageUrl` only fixes the
 * URL. Actually loading the resulting URL into an untainted WebGL
 * texture on web is `toCanvasSafeUrl`'s job — see `corsImage.ts`.
 * Both helpers compose: `toCanvasSafeUrl(resolveImageUrl(raw))`.
 */

// Trim any trailing slash so we don't emit `//api/uploads/foo.jpg`.
const stripTrailingSlash = (s: string) => s.replace(/\/+$/, "");

const ASSET_CDN = stripTrailingSlash(
  process.env.EXPO_PUBLIC_ASSET_CDN || "",
);
const BACKEND = stripTrailingSlash(
  process.env.EXPO_PUBLIC_BACKEND_URL || "",
);

// `__DEV__` is injected as a global by Metro; TypeScript needs a
// safety guard for tooling that doesn't (test harnesses, tsc without
// react-native.d.ts). `typeof` guard keeps the module portable.
declare const __DEV__: boolean | undefined;
function isDevMode(): boolean {
  try {
    return typeof __DEV__ !== "undefined" && __DEV__ === true;
  } catch {
    return false;
  }
}

/** True if `s` is an absolute HTTP(S) URL. */
function isAbsoluteHttp(s: string): boolean {
  return /^https?:\/\//i.test(s);
}

/** True if `s` uses a scheme that's already fully-qualified. */
function isSchemeQualified(s: string): boolean {
  return /^(blob:|data:|file:|content:|asset:)/i.test(s);
}

/**
 * Normalises an image URL so it always resolves against the correct
 * host regardless of where the frontend is served from.
 */
export function resolveImageUrl(
  raw: string | null | undefined,
): string | null {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim();
  if (!s) return null;

  // 2. Absolute HTTP(S) → passthrough.
  if (isAbsoluteHttp(s)) return s;
  // 3. Blob / data / file / content / asset scheme → passthrough.
  if (isSchemeQualified(s)) return s;

  // 4. Dev-mode leading-slash → passthrough so Metro's dev-server
  //    proxy handles `/api/…` routing to FastAPI.
  if (isDevMode() && s.startsWith("/")) return s;

  // 5. Production CDN override (opt-in via EXPO_PUBLIC_ASSET_CDN).
  //    Useful when static uploads are re-hosted on a CDN or GCS
  //    bucket separate from the FastAPI backend.
  if (ASSET_CDN) {
    return s.startsWith("/") ? `${ASSET_CDN}${s}` : `${ASSET_CDN}/${s}`;
  }
  // 6. Default: prepend the backend URL.
  if (BACKEND) {
    return s.startsWith("/") ? `${BACKEND}${s}` : `${BACKEND}/${s}`;
  }
  // 7. No base URL configured — return original and let the caller
  //    surface the resulting load failure. This matches the "fail
  //    open" posture of the canvas load-gate.
  return s;
}

/**
 * Convenience: prefer `thumbnailUrl`, fall back to `imageUrl`. Both
 * are routed through `resolveImageUrl`. Used by gallery grids.
 */
export function resolveThumbUrl(
  thumbnailUrl: string | null | undefined,
  fallback: string | null | undefined,
): string | null {
  return resolveImageUrl(thumbnailUrl) ?? resolveImageUrl(fallback);
}
