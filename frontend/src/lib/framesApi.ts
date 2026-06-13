/**
 * Frame catalog hook + helpers.
 *
 * Shared between Custom Studio and Mockup Studio so both screens
 * consume the same 43-frame catalog from /api/frames with identical
 * shape conversion. Previously this logic was inlined in
 * custom-studio.tsx only; extracted here when the Mockup Studio
 * frame chip tray landed.
 */
import { useEffect, useState } from "react";
import type { FrameSpec } from "@/src/components/templated/SkiaTemplateCanvas";

export type CatalogFrame = {
  id: string;
  name: string;
  colorHex?: string;
  color?: string;
  mouldingWidthPx?: number;
  defaultWidth?: number;
  bevelColor?: string | null;
  material?: string;
  finish?: string;
};

/** Convert a backend catalog row into the minimal FrameSpec the Skia
 *  renderer needs. Fills in sensible defaults so a frame with
 *  missing optional fields still renders cleanly. */
export function toFrameSpec(f: CatalogFrame): FrameSpec {
  return {
    id: f.id,
    name: f.name,
    colorHex: f.colorHex || f.color || "#1a1a1a",
    mouldingWidthPx: f.mouldingWidthPx ?? f.defaultWidth ?? 12,
    bevelColor: f.bevelColor ?? "rgba(255,255,255,0.08)",
  };
}

/** Hook that fetches the full frame catalog on mount and tracks the
 *  user's current selection. Returns the list, the selected spec
 *  (auto-defaults to the first frame on first load), and a setter. */
export function useFrameCatalog() {
  const [frames, setFrames] = useState<CatalogFrame[]>([]);
  const [selectedFrame, setSelectedFrame] = useState<FrameSpec | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const base = process.env.EXPO_PUBLIC_BACKEND_URL;
        const res = await fetch(`${base}/api/frames`);
        if (!res.ok) return;
        const data = await res.json();
        const items: CatalogFrame[] = Array.isArray(data)
          ? data
          : (data?.frames ?? []);
        if (alive && items.length) {
          setFrames(items);
          setSelectedFrame(toFrameSpec(items[0]));
        }
      } catch (err) {
        // eslint-disable-next-line no-console
        console.warn("[framesApi] fetch failed — frame tray will be empty", err);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  return { frames, selectedFrame, setSelectedFrame };
}
