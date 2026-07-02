/**
 * imageUrl.ts — environment-aware image URL resolver.
 *
 * Sprint 2026-07-02 hotfix (deployed-web black-container bug).
 *
 * Mockup Studio background assets travel through two ingress paths:
 *   • Emergent customer-assets CDN — absolute `https://customer-assets.emergentagent.com/…`
 *   • FastAPI backend uploads     — relative `/api/uploads/…`
 *
 * On the deployed web build at `https://app.emergent.sh`, RELATIVE
 * URLs were resolving against `window.location.origin` (the FRONTEND
 * host), which 404'd — Skia then painted the container as a solid
 * black rectangle and downstream slider maths saw a 0×0 canvas.
 *
 * `resolveImageUrl()` normalises every inbound URL so the SPA always
 * hits the backend regardless of the deploy topology:
 *   - null / empty / whitespace-only     → null (caller shows skeleton)
 *   - `http(s)://…` absolute URL         → returned unchanged
 *   - `blob:` / `data:` / `file:` URL    → returned unchanged
 *   - `/api/…` or any leading-slash path → prepends `EXPO_PUBLIC_BACKEND_URL`
 *   - anything else                      → prepends `EXPO_PUBLIC_BACKEND_URL/`
 *
 * The helper is pure and side-effect free; tests live in
 * `__tests__/imageUrl.test.ts`.
 */

const BACKEND = (process.env.EXPO_PUBLIC_BACKEND_URL || "").replace(/\/+$/, "");

/**
 * Normalises an image URL so it always resolves against the backend
 * host regardless of where the frontend is served from.
 */
export function resolveImageUrl(
  raw: string | null | undefined,
): string | null {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim();
  if (!s) return null;
  // Absolute URLs pass through untouched.
  if (/^https?:\/\//i.test(s)) return s;
  // Blob / data / file URIs are already fully-qualified.
  if (/^(blob:|data:|file:)/i.test(s)) return s;
  // Missing backend base — return original so caller has a sane fallback.
  if (!BACKEND) return s;
  // Relative path with leading slash (`/api/uploads/foo.jpg`).
  if (s.startsWith("/")) return `${BACKEND}${s}`;
  // Bare filename or path — treat as backend-hosted.
  return `${BACKEND}/${s}`;
}

/**
 * Convenience: safely resolve an `imageUrl`/`thumbnailUrl` pair with
 * thumbnail preference. Used by gallery grids.
 */
export function resolveThumbUrl(
  thumbnailUrl: string | null | undefined,
  fallback: string | null | undefined,
): string | null {
  return resolveImageUrl(thumbnailUrl) ?? resolveImageUrl(fallback);
}
