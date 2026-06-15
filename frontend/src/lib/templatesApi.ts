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
