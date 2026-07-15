/**
 * Frame catalog hook + helpers.
 *
 * Sole consumer today is Mockup Studio (template-canvas.tsx) — the
 * frame chip tray reads the 43-frame catalog from /api/frames through
 * this hook. Custom Studio was deprecated 2026-07-09-h; the hook was
 * originally extracted from that route so Mockup Studio could share
 * the same shape-conversion logic without duplication.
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
  // ── Extended schema (sprint 2026-06-23-x):
  //    Surfacing the trim and ornamentation fields so the Before/
  //    After preview slider can mirror the actual moulding spec
  //    instead of guessing from the id string. All optional —
  //    consumers must default-fallback. ──
  linerColor?: string | null;
  linerWidth?: number;
  accentTone?: string | null;
  floatGap?: number;
  matColor?: string;
  matWidth?: number;
  profile?: string;
};

/** Schema-driven preview-style descriptor used by the Before/After
 *  slider. Derived from a CatalogFrame via {@link toPreviewFrameStyle}
 *  so call sites get a normalised, defaults-filled record that's
 *  trivially passable as a prop. */
export type PreviewFrameStyle = {
  id: string;
  name: string;
  /** Precise hex (#RRGGBB) the moulding paints as. */
  colorHex: string;
  /** Physical width in catalogue px. Used to scale stroke thickness
   *  relative to the catalogue baseline (14 px). */
  mouldingWidthPx: number;
  /** Inner liner trim color — `null` means "no liner". */
  linerColor: string | null;
  /** Inner liner stroke width in catalogue px. */
  linerWidth: number;
  /** Catch-light accent on the chamfer; falls back to a soft white. */
  accentTone: string;
  /** Surface finish — drives the strength of the drop shadow. */
  finish: "matte" | "satin" | "gloss";
  /** Float-frame air-gap; `> 0` triggers the visible breathing room
   *  between the moulding and the artwork. */
  floatGap: number;
  /** Mat board color — when the AI recommends a specific mat (or the
   *  catalogue exposes one), this hex is painted as the mat band
   *  around the artwork in the Before/After preview. Falls back to
   *  the gallery-cream default when absent. Sprint 2026-06-29 P2 —
   *  explicit so the runtime mat colour binding is one prop away. */
  matColor: string;
  /** Mat band width in catalogue px. Drives the visible mat
   *  thickness around the artwork in the Before/After preview when
   *  the AI / user picks a non-float frame. Sprint 2026-06-29 P2. */
  matWidth: number;
};

const CATALOG_BASELINE_PX = 14;

function _clampFinish(v: string | undefined): "matte" | "satin" | "gloss" {
  if (v === "satin" || v === "gloss") return v;
  return "matte";
}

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

/** Convert a backend catalog row → {@link PreviewFrameStyle} for the
 *  Before/After slider. Normalises every field to a non-nullable
 *  default so the slider can render without sprinkling defensive
 *  checks across its render tree. Returned objects are immutable
 *  in spirit — callers should treat them as plain DTOs. */
export function toPreviewFrameStyle(f: CatalogFrame): PreviewFrameStyle {
  return {
    id: f.id,
    name: f.name,
    colorHex: f.colorHex || f.color || "#1A1A1A",
    mouldingWidthPx: f.mouldingWidthPx ?? f.defaultWidth ?? CATALOG_BASELINE_PX,
    linerColor: f.linerColor ?? null,
    linerWidth: f.linerWidth ?? 0,
    accentTone: f.accentTone ?? "rgba(255,255,255,0.06)",
    finish: _clampFinish(f.finish),
    floatGap: f.floatGap ?? 0,
    // Sprint 2026-06-29 P2 — explicit mat color + width binding. Use
    // the catalogue's `matColor` if present, else fall back to the
    // gallery-cream cardstock default that ships with all premium
    // mounts. `matWidth` defaults to the baseline 28 catalog-px (the
    // visually-balanced mat band around a single piece).
    matColor: f.matColor || "#F5F2E9",
    matWidth: f.matWidth ?? 28,
  };
}

/** Look up a catalog row by id. Case-insensitive substring match
 *  fallback when no exact id matches, then a token-overlap fallback
 *  so AI-recommended ids that drift slightly from the canonical
 *  catalog still find their nearest neighbour (mirrors the backend
 *  coerce logic in ai_designer.py). Returns `null` only when no
 *  signal whatsoever can be extracted from the id. */
export function findFrameById(
  frames: CatalogFrame[],
  id: string | undefined | null,
): CatalogFrame | null {
  if (!id || !frames.length) return null;
  const needle = id.toLowerCase().trim();

  // 1. Exact id match.
  const exact = frames.find((f) => f.id.toLowerCase() === needle);
  if (exact) return exact;

  // 2. Substring match (either direction).
  const substring = frames.find(
    (f) =>
      f.id.toLowerCase().includes(needle) ||
      needle.includes(f.id.toLowerCase()),
  );
  if (substring) return substring;

  // 3. Token-overlap match — split both ids on `-` / `_` /
  //    whitespace, then find the catalog row with the highest
  //    overlapping-token count. Catches drift like
  //    "natural-oak" → "light-oak" (shared token "oak") and
  //    "warm-white" → "warm-white-shadowbox" (multiple shared tokens).
  const tokenize = (s: string): Set<string> =>
    new Set(
      s
        .toLowerCase()
        .split(/[-_\s]+/)
        .filter((t) => t.length >= 3),
    );
  const needleTokens = tokenize(needle);
  if (needleTokens.size === 0) return null;

  let bestRow: CatalogFrame | null = null;
  let bestScore = 0;
  for (const f of frames) {
    const candTokens = tokenize(f.id);
    let overlap = 0;
    needleTokens.forEach((t) => {
      if (candTokens.has(t)) overlap += 1;
    });
    if (overlap > bestScore) {
      bestScore = overlap;
      bestRow = f;
    }
  }
  return bestScore > 0 ? bestRow : null;
}

/** Baseline used by the slider to scale `mouldingWidthPx` (catalogue
 *  px) into preview-render stroke thickness. Exposed so the slider's
 *  scaling logic stays in lockstep with the catalogue's source-of-
 *  truth dimensions. */
export const CATALOG_BASELINE_MOULDING_PX = CATALOG_BASELINE_PX;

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
          // Sprint 2026-07-09-q — DEFAULT FRAME CHANGED to
          //   Gallery White for a cleaner, brighter first
          //   impression when the studio catalog loads. Falls
          //   back to the first catalog entry if the preferred
          //   id isn't present (safety net for backend swaps).
          const preferredDefaultId = "gallery-white";
          const preferred =
            items.find((f) => f.id === preferredDefaultId) ?? items[0];
          setSelectedFrame(toFrameSpec(preferred));
        }
      } catch (err) {
         
        console.warn("[framesApi] fetch failed — frame tray will be empty", err);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  return { frames, selectedFrame, setSelectedFrame };
}
