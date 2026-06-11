/**
 * rendererMode — developer toggle between "legacy" and "enhanced"
 * frame rendering. Persisted to AsyncStorage so the choice survives
 * app reloads. Removable after Pass 1–3 review.
 *
 * The whole point of this store is so we can A/B compare the two
 * renderers on the same artwork + frame + wall without rebuilding
 * the app. FramedPhoto consumes this via `useRendererMode()`.
 *
 * NOTE — kept deliberately tiny. A 50-line singleton + 1 hook is
 * less risk than pulling Zustand in just for this evaluation phase.
 */
import { useEffect, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";

export type RendererMode = "legacy" | "enhanced";

const STORAGE_KEY = "framelab:rendererMode";
const DEFAULT_MODE: RendererMode = "enhanced";

type Listener = (m: RendererMode) => void;

// In-memory authoritative value (sync). AsyncStorage hydrates this on
// app start. Until hydrated the default is "enhanced" so first-launch
// users see the upgraded renderer.
let current: RendererMode = DEFAULT_MODE;
let hydrated = false;
const listeners = new Set<Listener>();

export async function hydrateRendererMode(): Promise<void> {
  if (hydrated) return;
  try {
    const v = await AsyncStorage.getItem(STORAGE_KEY);
    if (v === "legacy" || v === "enhanced") {
      current = v;
      listeners.forEach((l) => l(current));
    }
  } catch {
    /* swallow — default mode is fine if storage is unavailable */
  } finally {
    hydrated = true;
  }
}

export function getRendererMode(): RendererMode {
  return current;
}

export async function setRendererMode(m: RendererMode): Promise<void> {
  if (current === m) return;
  current = m;
  listeners.forEach((l) => l(current));
  try {
    await AsyncStorage.setItem(STORAGE_KEY, m);
  } catch {
    /* swallow */
  }
}

export function subscribeRendererMode(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** React hook — re-renders the caller whenever the mode flips. */
export function useRendererMode(): RendererMode {
  const [mode, setMode] = useState<RendererMode>(current);
  useEffect(() => {
    // Sync to the latest value in case it changed between caller
    // creation and effect subscription (hydration race).
    setMode(current);
    const off = subscribeRendererMode(setMode);
    return () => {
      off();
    };
  }, []);
  return mode;
}
