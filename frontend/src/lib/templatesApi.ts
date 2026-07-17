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
   * Sprint 2026-07-16-c — LOCKED SAFE PADDING.
   * Curator-authored per-template mat padding, expressed as
   * fractions of `min(openingW, openingH)`, in CSS-style
   * ordering: `[top, right, bottom, left]`.
   *
   * Replaces the previous dynamic aspect-fit engine that
   * produced extreme letterboxing on aspect-mismatched art.
   * Under this model artwork is drawn with Skia `fit="cover"`
   * so wide artwork receives a subtle, elegant landscape-
   * specific centre-crop while all four visible mat bands
   * remain at their curator-tuned dimensions.
   *
   * Omit / `undefined` → renderer applies the default
   * `[0.08, 0.08, 0.08, 0.08]` uniform padding.
   */
  paddingRatio?: [number, number, number, number] | number[] | null;
  /**
   * Sprint 2026-07-16-g — HARD MANIFEST OVERRIDE.
   * When set, `TemplatedFramedPhoto.artworkLayout` ABANDONS the
   * dynamic aspect-fit + max-mat-cap pipeline entirely for this
   * template and applies a uniform mat padding on all 4 sides
   * equal to `overrideMatPadding × min(openingW, openingH)`.
   * Skia `fit="cover"` fills the resulting artRect with the
   * artwork, centre-cropping the mismatch axis symmetrically.
   *
   * Expressed as a fraction (e.g. 0.12 = 12 % mat on every
   * side). Omit / null → dynamic engine remains active.
   */
  overrideMatPadding?: number | null;
  /**
   * When true, the template's source image already contains a
   * photographed/physical frame around the opening. The renderer
   * suppresses its own digital moulding, mat, edge highlight, and
   * outer drop shadow, and clips the artwork to the donor opening
   * polygon so it can't leak past the room's natural border.
   */
  isFramelessTemplate?: boolean;
  /**
   * Sprint 2026-07-08 — UI-constraint flag. `true` when the
   * template's room bitmap contains a photographed picture
   * frame baked into the pixels. Distinct from
   * `isFramelessTemplate` (which switches the *render*
   * pipeline into donor-composite mode); this flag drives
   * *UI constraints* only:
   *   • Scale slider disabled — cannot scale a pixel
   *   • Frame panel locked to "No Frame" — no procedural
   *     moulding over a photographic one
   * Studio derives the effective constraint as
   * `hasBakedFrame || isFramelessTemplate` so legacy
   * frameless manifests inherit the new UX for free.
   */
  hasBakedFrame?: boolean;
  /**
   * Sprint 2026-07-05-v — 3-Layer Asset Stack, Layer 3.
   *
   * Optional URL of a transparent PNG featuring ONLY the
   * photographic frame borders + bevel highlights + glass glare
   * reflections. When present, the renderer draws it as Layer 3
   * over the artwork with default srcOver alpha compositing,
   * replacing the procedural vector moulding for premium
   * photorealistic templates.
   *
   * `null` / `undefined` → renderer keeps its procedural
   * moulding (all deployed templates default to this).
   */
  frameOverlayImage?: string | null;
  /**
   * Sprint 2026-07-05-v — semantic alias for `imageUrl`.
   * The API also exposes this so newer clients can consume the
   * 3-Layer Asset Stack contract explicitly. Same value as
   * `imageUrl`. Optional for backwards-compat.
   */
  backgroundImage?: string | null;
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
