/**
 * useLastArtworkAspect — sprint 2026-07-16-g
 * ────────────────────────────────────────────────────────────────
 * Cross-screen persistence of the most-recently-uploaded artwork's
 * intrinsic aspect ratio. Used by the picker grid to prioritise
 * landscape-oriented templates when the user's uploaded artwork is
 * landscape (and vice-versa for portrait).
 *
 * Storage:
 *   • Key: `mockupStudio:lastArtworkAspect`
 *   • Value: a positive finite float (width / height)
 *   • Persistence: `AsyncStorage` on native, `AsyncStorage` shim on
 *     web (localStorage under the hood).
 *
 * The read hook returns `null` until the storage layer resolves,
 * so callers can treat "unknown yet" as "don't apply the guardrail
 * yet" — never race a false-negative filter into the first paint.
 */
import { useEffect, useState } from "react";

import { storage } from "@/src/utils/storage";

export const LAST_ARTWORK_ASPECT_KEY = "mockupStudio:lastArtworkAspect";

/** Read the last-seen artwork aspect. Returns null until resolved. */
export function useLastArtworkAspect(): number | null {
  const [aspect, setAspect] = useState<number | null>(null);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const raw = await storage.getItem<number>(
          LAST_ARTWORK_ASPECT_KEY,
          NaN,
        );
        if (cancelled) return;
        if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
          setAspect(raw);
        }
      } catch {
        // storage helpers already swallow — keep aspect null.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  return aspect;
}

/** Persist the aspect ratio produced by a fresh cropper commit. */
export async function persistLastArtworkAspect(aspect: number): Promise<void> {
  if (!Number.isFinite(aspect) || aspect <= 0) return;
  await storage.setItem(LAST_ARTWORK_ASPECT_KEY, aspect);
}

/**
 * Classify an aspect ratio into one of the three visual buckets.
 * The tolerances match the standard 5:4 / 4:5 print-industry
 * cutoffs — anything within ±15 % of square counts as square.
 */
export type AspectOrientation = "landscape" | "portrait" | "square";
export function classifyAspect(aspect: number | null | undefined): AspectOrientation | null {
  if (aspect == null || !Number.isFinite(aspect) || aspect <= 0) return null;
  if (aspect > 1.15) return "landscape";
  if (aspect < 0.87) return "portrait";
  return "square";
}
