/**
 * useCachedSkiaImage — module-scope LRU cache + resilient network
 * fallback in front of Skia's `useImage`.
 *
 * ┌─────────────────────────────────────────────────────────────────────┐
 * │ Why?                                                                │
 * │                                                                     │
 * │ 1) LRU caching — `@shopify/react-native-skia`'s vanilla `useImage`  │
 * │    re-fetches & re-decodes every time a URL is mounted or            │
 * │    re-mounted. Users flip between artworks constantly (A → B → A)   │
 * │    and each visit was paying for a full network fetch + JPEG/PNG    │
 * │    decode (~50–150 ms) → visible paint flicker.                     │
 * │                                                                     │
 * │ 2) Resilient network fallback (sprint 2026-07-08 hotfix) — on the   │
 * │    deployed web build (`app.emergent.sh`), CanvasKit's INTERNAL     │
 * │    image loader was silently returning null for cross-origin CDN    │
 * │    URLs even though the exact same URLs load fine via `fetch()` in  │
 * │    an ordinary browser request. Root cause is that CanvasKit's      │
 * │    fetch is emitted without the CORS-mode + credentials-omit combo  │
 * │    the browser needs for an untainted paint, so the result is a     │
 * │    tainted `HTMLImageElement` that CanvasKit refuses to blit and    │
 * │    the entire canvas paints as a solid black rectangle.             │
 * │                                                                     │
 * │    Fallback strategy: if `useImage(url)` hasn't returned an image   │
 * │    within `FALLBACK_MS`, we kick off our own `fetch()` in CORS mode │
 * │    with credentials omitted, then wrap the resulting bytes with     │
 * │    Skia's own `Skia.Data.fromBytes` + `Skia.Image.MakeImageFromEncoded`. │
 * │    The manually-decoded SkImage is stored in the same LRU so the    │
 * │    next visit is instant.                                            │
 * │                                                                     │
 * │ Peak memory ceiling ≈ 32 × ~2 MB decoded ≈ 64 MB on web — well     │
 * │ under any mobile browser texture budget.                            │
 * └─────────────────────────────────────────────────────────────────────┘
 */

import { useEffect, useState } from "react";
import { Platform } from "react-native";
import { Skia, useImage, type SkImage } from "@shopify/react-native-skia";

/** LRU capacity — see file header for rationale. */
const MAX_ENTRIES = 32;

/** How long we wait for Skia's own loader before firing the fallback. */
const FALLBACK_MS = 800;

/**
 * Insertion-ordered `Map` doubles as an O(1) LRU:
 *   • lookup: `cache.get(url)`
 *   • recency bump: `delete` then `set` (re-appends at tail)
 *   • eviction: `cache.keys().next().value` = oldest (head)
 */
const cache = new Map<string, SkImage>();

/** Deduplicated in-flight manual-fetch promises (keyed by URL). */
const inflight = new Map<string, Promise<SkImage | null>>();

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
 * web target `SkImage` is a wrapper around an `HTMLImageElement` /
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
 * Manually fetch a URL as bytes and construct an SkImage. Used as
 * the fallback when CanvasKit's own loader silently returns null
 * on the deployed web build (see file header §2).
 *
 * Native platforms don't need this — `useImage` works reliably there,
 * so we short-circuit to `null` and let the parent hook keep waiting
 * on Skia's own loader.
 */
async function fetchAndDecode(url: string): Promise<SkImage | null> {
  if (Platform.OS !== "web") return null;
  const existing = inflight.get(url);
  if (existing) return existing;

  const promise = (async () => {
    try {
      // Explicit CORS-mode + credentials-omit — matches what CanvasKit
      // *should* be doing but sometimes isn't on the prod bundle. The
      // customer-assets CDN returns `access-control-allow-origin: *`
      // when Origin is sent, so this succeeds; the returned bytes are
      // NOT tainted and Skia can paint them cleanly.
      const res = await fetch(url, {
        mode: "cors",
        credentials: "omit",
        cache: "force-cache",
      });
      if (!res.ok) {
        // eslint-disable-next-line no-console
        console.warn(
          "[useCachedSkiaImage] fetch fallback non-OK",
          { url, status: res.status },
        );
        return null;
      }
      const buf = await res.arrayBuffer();
      const data = Skia.Data.fromBytes(new Uint8Array(buf));
      const img = Skia.Image.MakeImageFromEncoded(data);
      if (!img) {
        console.warn(
          "[useCachedSkiaImage] MakeImageFromEncoded returned null",
          { url },
        );
        return null;
      }
      return img;
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn(
        "[useCachedSkiaImage] fetch fallback threw",
        { url, err },
      );
      return null;
    } finally {
      // Always clear inflight so a retry (e.g. offline → online) can
      // fire cleanly. Cache population is handled by the effect that
      // called us.
      inflight.delete(url);
    }
  })();

  inflight.set(url, promise);
  return promise;
}

/**
 * Drop-in replacement for `useImage(url)`.
 *
 * Behaviour:
 *   • Cache HIT   → returns the previously-decoded `SkImage` **on the
 *                   first render** (no null flicker).
 *   • Cache MISS  → delegates to `useImage(url)`, populates the cache
 *                   once decode resolves.
 *   • FALLBACK    → if `useImage` hasn't produced an image within
 *                   `FALLBACK_MS` on web, we fetch the URL manually,
 *                   decode via `Skia.Image.MakeImageFromEncoded`, and
 *                   populate the cache. Handles the deployed-web
 *                   black-rectangle bug where CanvasKit's own loader
 *                   silently swallows cross-origin URLs.
 *   • `url` is `null`/`undefined`/empty → returns `null`, cache
 *                   untouched.
 *
 * Consumers can treat it as a strict superset of `useImage`.
 *
 * ## Supported URI schemes
 *
 *   `data:image/…;base64,…`   ✅ all platforms (preferred for local content)
 *   `http://` / `https://`    ✅ all platforms (falls back to manual fetch
 *                                 on web if CanvasKit's loader stalls)
 *   `file://`                 ✅ native only  (silently blank on web — must
 *                                              be converted to `data:` first
 *                                              via `toSkiaSafeUri`)
 *   `blob:`                   ⚠️  silently blank on web (CanvasKit rejects
 *                                 it) — the caller is expected to normalise
 *                                 via `toSkiaSafeUri` BEFORE handing off.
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

  // Fallback-produced image (populated by the manual-fetch path).
  // React state so a successful fallback re-renders the consuming
  // canvas — otherwise the SkImage would sit in the module cache
  // but the component would still see `null` until the next
  // unrelated re-render.
  const [fallbackImg, setFallbackImg] = useState<SkImage | null>(null);

  // Populate the cache once Skia's own loader resolves — no-op if
  // the same URL is already at the tail. Also clear any stale
  // fallback state when the URL flips so we don't accidentally
  // paint the previous fallback while the new URL is loading.
  useEffect(() => {
    if (loaded && url) put(url, loaded);
    // When URL changes, clear whatever fallback image was showing
    // for the previous URL. The effect below will schedule a new
    // fallback for the new URL if needed.
    setFallbackImg(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, url]);

  // Fallback loader — fires when Skia's own loader hasn't produced
  // an image after `FALLBACK_MS`. Guarded by URL so a URL flip
  // resets the timer. Guarded by platform: native's `useImage` is
  // reliable, only web needs the escape hatch.
  useEffect(() => {
    if (Platform.OS !== "web") return;
    if (!url) return;
    if (loaded) return; // Skia's own loader succeeded — no fallback needed.
    if (cache.has(url)) return; // Cache already has it from a prior fetch.

    let cancelled = false;
    const t = setTimeout(async () => {
      const img = await fetchAndDecode(url);
      if (cancelled) return;
      if (img) {
        put(url, img);
        setFallbackImg(img);
      }
    }, FALLBACK_MS);

    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [url, loaded]);

  // Cache-hit fast path: if we've decoded this URL previously, return
  // the stored image immediately. `touch()` also bumps LRU recency.
  if (url) {
    const hit = touch(url);
    if (hit) return hit;
  }

  // Prefer Skia's own loaded image; fall back to the manually-fetched
  // one if Skia hasn't produced anything yet.
  return loaded ?? fallbackImg ?? null;
}

/**
 * Test/debug affordance — exposed for the E2E suite (and future
 * DevTools panel) so we can assert cache behaviour without cracking
 * the module open.
 */
export const __cachedSkiaImageInternals__ = {
  cache,
  inflight,
  MAX_ENTRIES,
  FALLBACK_MS,
  reset() {
    cache.clear();
    inflight.clear();
  },
};
