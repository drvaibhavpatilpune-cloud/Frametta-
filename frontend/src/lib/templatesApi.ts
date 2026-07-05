/**
 * Phase 1 — Premium Mockup Studio API client.
 *
 * Lightweight, dependency-free wrapper around the new
 * `GET /api/templates` endpoint. Intentionally separate from
 * `src/lib/api.ts` (the legacy procedural surface) so the v1 surface
 * can be deprecated cleanly later without churning all callers.
 */

const BASE = process.env.EXPO_PUBLIC_BACKEND_URL;

export type FrameOpeningPoint = readonly [number, number];

export type FrameOpening = {
  topLeft: FrameOpeningPoint;
  topRight: FrameOpeningPoint;
  bottomRight: FrameOpeningPoint;
  bottomLeft: FrameOpeningPoint;
};

export type MockupTemplate = {
  id: string;
  name: string;
  style: string;
  imageUrl: string;
  imageWidth: number;
  imageHeight: number;
  frameOpening: FrameOpening;
  matColorRecommended?: string | null;
  matColorRecommendedName?: string | null;
  aspectHint?: string | null;
  thumbnailUrl?: string | null;
  isFreemium?: boolean;
  isPremium?: boolean;
  category?: string | null;
  sortWeight?: number;
  /**
   * When true, the template's source image already contains a
   * photographed/physical frame around the opening. The renderer
   * suppresses its own digital moulding, mat, edge highlight, and
   * outer drop shadow, and clips the artwork to the donor opening
   * polygon so it can't leak past the room's natural border.
   */
  isFramelessTemplate?: boolean;
  /**
   * Sprint 2026-07-05-ii — opt-in photorealistic glass frame overlay.
   *
   * When `true`, the renderer bypasses the procedural vector
   * moulding and stamps a transparent PNG (with baked-in
   * diagonal glass glares + physical frame borders) on top of
   * the artwork layer instead. The transparent asset is sourced
   * from a hard-coded `GLASS_OVERLAY_URL` inside
   * `SkiaTemplateCanvas.tsx`; the sub-frame whose aspect best
   * matches the artwork's aspect is cropped at runtime and
   * scaled/aligned to the artRect.
   */
  useGlassOverlay?: boolean;
  /**
   * Sprint 2026-07-05 — per-template artwork blend mode override.
   *
   *  • unset / `null`   → renderer defaults to `BlendMode.Multiply`
   *    so the donor room's baked mat + inner-lip shadows pass
   *    through the printed artwork, giving photorealistic depth.
   *  • `'multiply'`     → identical to the default; accepted here
   *    so curators can pin the intent explicitly in a manifest.
   *  • `'srcOver'`      → disables the multiply blend and falls
   *    back to native Skia `BlendMode.SrcOver`. Use on donor assets
   *    that already ship a baked flat mat (multiply would double-
   *    darken the artwork and mute the user's print).
   *
   * Threaded end-to-end: FastAPI Pydantic → JSON API → this type
   * → `TemplatedFramedPhoto` → `SkiaTemplateCanvas` → the artwork
   * `<Image blendMode>` prop on both the framed + frameless
   * render sites.
   */
  blendModeOverride?: "srcOver" | "multiply" | null;
};

export type TemplateListResponse = {
  templates: MockupTemplate[];
  total: number;
};

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(`${BASE}${path}`);
  if (!res.ok) {
    let detail = `${res.status}`;
    try {
      const j = await res.json();
      detail = j?.detail || detail;
    } catch {
      /* swallow */
    }
    throw new Error(`templates api failed: ${detail}`);
  }
  return (await res.json()) as T;
}

export const templatesApi = {
  list: () => getJson<TemplateListResponse>(`/api/templates`),
  get: (id: string) => getJson<MockupTemplate>(`/api/templates/${id}`),
};

/** Default auto-matting fallback when the template manifest doesn't
 *  carry a `matColorRecommended` value. Engineering directive from
 *  the user (Message 536, updated 2026-06-13-c): strict clean off-white
 *  museum-board tone. Used as the letterbox bands surrounding aspect-
 *  fit artwork inside the painted frame opening. */
export const DEFAULT_AUTO_MAT_COLOR = "#FFFDF9";

export function resolveMatColor(t: MockupTemplate | null | undefined): string {
  const raw = (t?.matColorRecommended || "").trim();
  if (!raw) return DEFAULT_AUTO_MAT_COLOR;
  // Loose sanity check — must look like a hex string. Anything else
  // falls back to the neutral default so a bad manifest can never
  // crash the renderer.
  if (/^#?[0-9a-fA-F]{3,8}$/.test(raw)) {
    return raw.startsWith("#") ? raw : `#${raw}`;
  }
  return DEFAULT_AUTO_MAT_COLOR;
}
