/**
 * corsImage.ts — canvas-safe cross-origin image loader (web only).
 *
 * Sprint 2026-07-02 hotfix — deployed web build (app.emergent.sh)
 * rendered every mockup studio background as a solid black
 * container. Root cause: Skia's `useImage()` on web creates an
 * `<img>` without `crossOrigin="anonymous"`; when the source lives
 * on an external CDN (`customer-assets.emergentagent.com`) the WebGL
 * texture upload TAINTS the canvas → the whole frame surface paints
 * as an opaque black rectangle → downstream slider math sees a 0×0
 * layout and the scale slider "breaks".
 *
 * Strategy: on the web platform, resolve the source through
 * `fetch(url, { mode: 'cors' })` → `blob()` → `URL.createObjectURL()`
 * and hand back a `blob:` URL. The CDN already returns the correct
 * CORS headers (`access-control-allow-origin: https://app.emergent.sh`),
 * so the fetch resolves; the resulting blob URL is same-origin, so
 * Skia's WebGL upload succeeds untainted.
 *
 * Native platforms bypass this shim entirely — RN/Skia native
 * image loaders don't have the browser-canvas taint problem.
 *
 * Results are cached in-memory (LRU, capped at 24 entries) so
 * template swaps don't re-fetch and revisited templates repaint
 * instantly. Old blob URLs are revoked on eviction to keep the
 * browser's blob-store from unbounded growth.
 */
import { Platform } from "react-native";

const CACHE_MAX = 24;
const cache = new Map<string, string>();

function evictIfOverCap(): void {
  while (cache.size > CACHE_MAX) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey === undefined) break;
    const url = cache.get(oldestKey);
    cache.delete(oldestKey);
    if (url && url.startsWith("blob:")) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        /* revoke best-effort — swallow errors */
      }
    }
  }
}

function isSameOrigin(src: string): boolean {
  if (typeof window === "undefined" || !window.location) return false;
  try {
    const u = new URL(src, window.location.origin);
    return u.origin === window.location.origin;
  } catch {
    return false;
  }
}

/**
 * Returns a canvas-safe URL for `src`.
 * On native platforms this is a pass-through. On web, absolute
 * remote HTTP(S) URLs are re-hosted as `blob:` URLs so Skia can
 * texture-upload them without tainting the WebGL context.
 */
export async function toCanvasSafeUrl(src: string): Promise<string> {
  if (!src) return src;
  if (Platform.OS !== "web") return src;
  // Already same-origin, blob, data, or file — safe as-is.
  if (
    src.startsWith("blob:") ||
    src.startsWith("data:") ||
    src.startsWith("file:") ||
    isSameOrigin(src)
  ) {
    return src;
  }
  // Cache hit — LRU touch (delete + re-insert moves to end).
  const cached = cache.get(src);
  if (cached) {
    cache.delete(src);
    cache.set(src, cached);
    return cached;
  }
  const res = await fetch(src, { mode: "cors", credentials: "omit" });
  if (!res.ok) {
    throw new Error(
      `toCanvasSafeUrl: fetch failed (${res.status} ${res.statusText}) for ${src}`,
    );
  }
  const blob = await res.blob();
  const blobUrl = URL.createObjectURL(blob);
  cache.set(src, blobUrl);
  evictIfOverCap();
  return blobUrl;
}

/**
 * Testing / hot-reload helper — releases every cached blob URL.
 * Not exported through the barrel; call site imports it directly.
 */
export function _clearCanvasSafeCache(): void {
  for (const url of cache.values()) {
    if (url.startsWith("blob:")) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        /* swallow */
      }
    }
  }
  cache.clear();
}
