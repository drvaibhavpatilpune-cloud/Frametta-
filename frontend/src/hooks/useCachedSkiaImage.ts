/**
 * useCachedSkiaImage — module-scope LRU cache in front of Skia's `useImage`.
 *
 * ┌─────────────────────────────────────────────────────────────────────┐
 * │ Why?                                                                │
 * │                                                                     │
 * │ `@shopify/react-native-skia`'s `useImage` re-fetches & re-decodes   │
 * │ every time a URL is mounted (or re-mounted). In the Mockup Studio  │
 * │ users flip between recently-viewed artworks constantly — Artwork A │
 * │ → B → A. Without caching, the second visit to A pays for another   │
 * │ full network fetch + JPEG/PNG decode (~50–150 ms each) → visible   │
 * │ paint flicker.                                                     │
 * │                                                                     │
 * │ This hook keeps a bounded (32-entry) LRU of resolved `SkImage`     │
 * │ handles keyed by URL. Cache hits return the decoded image          │
 * │ **synchronously** on the very first render pass, so the canvas    │
 * │ repaints in the same frame the user tapped the swatch.            │
 * │                                                                     │
 * │ Peak memory ceiling ≈ 32 × ~2 MB decoded ≈ 64 MB on web — well    │
 * │ under any mobile browser texture budget.                          │
 * └─────────────────────────────────────────────────────────────────────┘
 */

import { useEffect } from "react";
import { useImage, type SkImage } from "@shopify/react-native-skia";

/** LRU capacity — see file header for rationale. */
const MAX_ENTRIES = 32;

/**
 * Insertion-ordered `Map` doubles as an O(1) LRU:
 *   • lookup: `cache.get(url)`
 *   • recency bump: `delete` then `set` (re-appends at tail)
 *   • eviction: `cache.keys().next().value` = oldest (head)
 */
const cache = new Map<string, SkImage>();

/** Move `url` to the "most recently used" position (map tail). */
function touch(url: string): SkImage | null {
  const img = cache.get(url);
  if (!img) return null;
  cache.delete(url);
  cache.set(url, img);
  return img;
}

/**
 * Insert `img` and evict the oldest entry if we're at capacity.
 *
 * Note: we do NOT call `.dispose()` on evicted SkImages because on the
 * web target `SkImage` is a wrapper around an `HTMLImageElement`/
 * ImageBitmap that the GC can reclaim on its own. On native (Reanimated
 * runtime) Skia's own image cache handles GPU-texture lifetimes.
 */
function put(url: string, img: SkImage) {
  if (cache.has(url)) cache.delete(url);
  cache.set(url, img);
  while (cache.size > MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

/**
 * Drop-in replacement for `useImage(url)`.
 *
 * Behaviour:
 *   • Cache HIT   → returns the previously-decoded `SkImage` **on the
 *                   first render** (no null flicker).
 *   • Cache MISS  → delegates to `useImage(url)`, populates the cache
 *                   once decode resolves, and returns `null` until then
 *                   (same as vanilla `useImage`).
 *   • `url` is `null`/`undefined`/empty → returns `null`, cache
 *                   untouched.
 *
 * Consumers can treat it as a strict superset of `useImage`.
 *
 * ## Supported URI schemes
 *
 *   `data:image/…;base64,…`   ✅ all platforms (preferred for local content)
 *   `http://` / `https://`    ✅ all platforms (must be CORS-friendly on web)
 *   `file://`                 ✅ native only  (silently blank on web — must
 *                                              be converted to `data:` first
 *                                              via `toSkiaSafeUri`)
 *   `blob:`                   ⚠️  silently blank on web (CanvasKit rejects
 *                                 it) — the caller is expected to normalise
 *                                 via `toSkiaSafeUri` BEFORE handing off.
 *                                 The cache still keys by the raw string so
 *                                 a subsequent swap to the hosted SHA-256
 *                                 URL populates a distinct cache entry
 *                                 without disturbing the earlier (broken)
 *                                 one — the moment the parent state flips
 *                                 to the hosted URL, `useImage` re-runs
 *                                 with a valid source and paints correctly.
 *
 * The LRU key IS the raw URL string, so the seamless "local URI →
 * hosted URL" swap that `handleCropConfirm` does after upload works
 * naturally: both entries can coexist in cache, and the LRU eviction
 * only trims the oldest when we exceed capacity.
 */
export function useCachedSkiaImage(
  url: string | null | undefined,
): SkImage | null {
  // Delegate to Skia's own loader for the actual fetch + decode work.
  // Passing `undefined` (rather than an empty string) matches the
  // convention used at the current call-site in `SkiaTemplateCanvas`.
  const loaded = useImage(url || undefined);

  // Populate the cache once Skia resolves the URL — no-op if the same
  // URL is already at the tail.
  useEffect(() => {
    if (loaded && url) put(url, loaded);
  }, [loaded, url]);

  // Cache-hit fast path: if we've decoded this URL previously, return
  // the stored image immediately. `touch()` also bumps LRU recency.
  if (url) {
    const hit = touch(url);
    if (hit) return hit;
  }

  return loaded ?? null;
}

/**
 * Test/debug affordance — exposed for the E2E suite (and future
 * DevTools panel) so we can assert cache behaviour without cracking
 * the module open.
 */
export const __cachedSkiaImageInternals__ = {
  cache,
  MAX_ENTRIES,
  reset() {
    cache.clear();
  },
};
