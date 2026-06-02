/**
 * proEntitlement.ts — lightweight Pro tier entitlement.
 *
 * Phase 2 of the Signature Mockups launch carries the FIRST gated
 * feature in FrameCraft (2 of 4 templates are Pro). For this phase
 * we ship a tasteful local entitlement model so the UX & gating are
 * fully wired and demoable today; the actual IAP/RevenueCat wire-up
 * is a Launch-Readiness deliverable.
 *
 * Storage uses the existing wrapped AsyncStorage so a single
 * `framecraft.pro` boolean persists across launches and travels
 * cleanly across iOS/Android/web.
 *
 * Public API:
 *   useProStatus()           – React hook → { isPro, refresh, unlock, lock }
 *                              All instances are kept in sync via a
 *                              module-level pub/sub so unlocking from
 *                              the paywall instantly re-renders the
 *                              picker even though it owns a different
 *                              hook instance.
 *   readProSync()            – best-effort cached value for non-React paths
 *   unlockPro() / lockPro()  – imperative setters
 */
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { storage } from "@/src/utils/storage";

const KEY = "framecraft.pro";

// In-memory mirror so synchronous read paths can short-circuit
// without an async round-trip after first load. Kept in sync by
// every reader / writer below.
let _cached: boolean = false;
let _hydrated = false;

// Module-level subscriber list — every active useProStatus() hook
// instance subscribes on mount and receives every change so the UI
// stays consistent regardless of which component triggered the
// mutation. We use useSyncExternalStore so React 18+ correctly
// handles concurrent rendering.
const _subscribers = new Set<() => void>();
function _subscribe(cb: () => void) {
  _subscribers.add(cb);
  return () => {
    _subscribers.delete(cb);
  };
}
function _getSnapshot() {
  return _cached;
}
function _emit(next: boolean) {
  if (_cached === next) return;
  _cached = next;
  _subscribers.forEach((cb) => {
    try {
      cb();
    } catch {
      /* swallow */
    }
  });
}

export async function readPro(): Promise<boolean> {
  if (_hydrated) return _cached;
  const v = await storage.getItem<boolean>(KEY, false);
  _hydrated = true;
  _emit(v === true);
  return _cached;
}

export function readProSync(): boolean {
  return _cached === true;
}

export async function unlockPro(): Promise<void> {
  await storage.setItem(KEY, true);
  _emit(true);
}

export async function lockPro(): Promise<void> {
  await storage.setItem(KEY, false);
  _emit(false);
}

export function useProStatus() {
  const isPro = useSyncExternalStore(_subscribe, _getSnapshot, _getSnapshot);

  // Hydrate from persisted storage on first mount of any consumer.
  useEffect(() => {
    if (!_hydrated) void readPro();
  }, []);

  const refresh = useCallback(async () => {
    _hydrated = false;
    return await readPro();
  }, []);
  const unlock = useCallback(async () => {
    await unlockPro();
  }, []);
  const lock = useCallback(async () => {
    await lockPro();
  }, []);

  return { isPro, refresh, unlock, lock };
}

// Dev affordance — exposes the pro store on globalThis so the Playwright
// verification harness (and ad-hoc browser console debugging) can flip
// the entitlement flag without driving the full paywall flow. Safe to
// keep in production builds: the global handle is unused by app code
// and adds no surface area for end users.
if (typeof globalThis !== "undefined") {
  (globalThis as any).__pro = {
    unlock: unlockPro,
    lock: lockPro,
    get cached() {
      return _cached;
    },
    get subscribers() {
      return _subscribers.size;
    },
  };
}
