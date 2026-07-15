/**
 * useIsHydrated — SSR/CSR hydration gate for expo-router static output.
 * ─────────────────────────────────────────────────────────────────────
 * Sprint 2026-07-15 — introduced during the React #418 hydration
 * mismatch investigation.
 *
 * When `app.json` has `web.output = "static"`, expo-router does a full
 * static-site-generation pass: every route is rendered to HTML at
 * build time, then hydrated in the browser. Any conditional render
 * that relies on client-only sources (URL query params, window
 * dimensions, `typeof window`, AsyncStorage, feature detection) will
 * produce a DIFFERENT initial DOM on server vs. client — and React
 * will throw #418 during hydration.
 *
 * Standard React SSR pattern:
 *   1. Initial render on BOTH server and client produces an identical
 *      static shell (no client-only state peeking).
 *   2. After mount, `useIsHydrated()` flips to `true` and the
 *      component re-renders with client-derived state (URL params,
 *      window size, etc.).
 *
 * Usage:
 *   ```
 *   const hydrated = useIsHydrated();
 *   const [expanded, setExpanded] = useState(false);
 *   useEffect(() => {
 *     if (hydrated && params.photo) setExpanded(true);
 *   }, [hydrated, params.photo]);
 *   ```
 *
 * The initial `useState(false)` matches the static export payload;
 * once hydration completes, the effect runs and expands correctly.
 * No mismatch, no #418.
 */
import { useEffect, useState } from "react";

export function useIsHydrated(): boolean {
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => {
    setHydrated(true);
  }, []);
  return hydrated;
}
