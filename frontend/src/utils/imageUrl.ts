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

// ── Same-origin CDN proxy (sprint 2026-07-08) ────────────────────
//
// iOS Safari refuses to hand cross-origin image bytes to CanvasKit /
// expo-image even when the remote CDN sends `Access-Control-Allow-
// Origin: *` (Intelligent Tracking Prevention + CORS-mode cache
// partitioning). Our backend `/api/proxy-image?url=…` endpoint
// side-steps this by fetching the CDN bytes server-side and streaming
// them back same-origin — the browser then treats the response as
// unconditionally trustable.
//
// Hosts listed here MUST also appear in the backend's `_ALLOWED_HOSTS`
// allowlist (see `/app/backend/proxy_routes.py`) — the backend
// enforces the actual security boundary; the frontend list is just
// the routing hint.
const PROXY_HOSTS: readonly string[] = [
  "customer-assets.emergentagent.com",
  "images.unsplash.com",
];

function shouldProxy(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && PROXY_HOSTS.includes(u.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/**
 * Wrap a Skia/CanvasKit-hostile remote CDN URL in our same-origin
 * proxy so iOS Safari can render it without cross-origin friction.
 * Non-proxied URLs (already same-origin, or hosts outside the
 * allowlist) are returned unchanged.
 *
 * Preserves query strings via `encodeURIComponent` on the URL.
 * The result may be relative (e.g. `/api/proxy-image?url=…`) which
 * `resolveImageUrl`'s step 4/6 will further resolve against the
 * appropriate backend base if we're not in dev mode.
 */
function withProxy(url: string): string {
  if (!shouldProxy(url)) return url;
  return `/api/proxy-image?url=${encodeURIComponent(url)}`;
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

  // 2. Absolute HTTP(S) → route through same-origin proxy if the
  //    host is in our proxy allowlist (customer-assets CDN, Unsplash);
  //    otherwise passthrough. `withProxy` returns a relative
  //    `/api/proxy-image?url=…` URL which falls through to steps
  //    4/6 below for host resolution.
  if (isAbsoluteHttp(s)) {
    const proxied = withProxy(s);
    if (proxied === s) return s;
    // Continue processing the proxied relative URL through the
    // rest of the ladder so dev-mode + BACKEND resolution both apply.
    return resolveImageUrl(proxied);
  }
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
