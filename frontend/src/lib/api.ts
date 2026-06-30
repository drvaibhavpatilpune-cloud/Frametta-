import { storage } from "@/src/utils/storage";

const BASE = process.env.EXPO_PUBLIC_BACKEND_URL;

const DEVICE_ID_KEY = "framecraft.deviceId";

let cachedDeviceId: string | null = null;

function uuid(): string {
  // RFC4122-ish v4
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export async function getDeviceId(): Promise<string> {
  if (cachedDeviceId) return cachedDeviceId;
  const existing = await storage.getItem<string>(DEVICE_ID_KEY, "");
  if (existing && typeof existing === "string" && existing.length > 0) {
    cachedDeviceId = existing;
    return existing;
  }
  const id = uuid();
  await storage.setItem(DEVICE_ID_KEY, id);
  cachedDeviceId = id;
  return id;
}

async function authedHeaders(): Promise<Record<string, string>> {
  const id = await getDeviceId();
  return {
    "Content-Type": "application/json",
    "X-Device-Id": id,
  };
}

export type FrameMaterial =
  | "matte-aluminum"
  | "natural-oak"
  | "white-ash"
  | "dark-walnut"
  | "antique-bronze";

export type FrameProfileDepth = "slim" | "medium" | "gallery";

export type FrameTier = "free" | "pro" | "luxury" | "exclusive";
export type FrameThickness = "thin" | "medium" | "thick" | "gallery";
export type FrameRenderEngine = "procedural" | "ninePatch" | "asset";

export type FrameOption = {
  id: string;
  name: string;
  category: string;
  style: string;
  color: string;
  textureUrl: string | null;
  accentTone: string | null;
  defaultWidth: number;
  finish: string;
  matWidth: number;
  matColor: string;
  bevelColor: string | null;
  tags: string[];
  isPremium: boolean;
  materialOverlay?: "wood" | "metal" | "bronze" | null;
  recommendedFor?: string[];
  collection?: string;
  profile?: "flat" | "stepped" | "floating" | "wide-mat" | "hairline";
  linerColor?: string | null;
  linerWidth?: number;
  // ─── Phase 2 — material identity / depth ────────────────────────────
  material?: FrameMaterial | null;
  archetype?: string | null;
  profileDepth?: FrameProfileDepth;
  materialTint?: string | null;
  // ─── Phase 2 refinement — silhouette geometry ───────────────────────
  outerRadius?: number;
  floatGap?: number;
  // ─── Phase v2 — Scalable Catalogue metadata (all optional) ──────────
  categoryId?: string;
  tier?: FrameTier;
  frameStyle?: string | null;
  colorFamily?: string | null;
  colorHex?: string | null;
  mouldingWidth?: FrameThickness | null;
  mouldingWidthPx?: number | null;
  thickness?: FrameThickness | null;
  recommendedMat?: string | null;
  recommendedArtworkType?: string[];
  designerCollection?: string | null;
  releaseVersion?: string | null;
  featured?: boolean;
  popularityRank?: number;
  thumbnail?: string | null;
  renderEngine?: FrameRenderEngine;
  addedAt?: string | null;
  /** Recent-rail enrichment — present only when surfaced via /frames/recent. */
  _recent?: { lastUsedAt: string; useCount: number };
};

/** v2 — Scalable Catalogue category metadata. */
export type FrameCategory = {
  id: string;
  name: string;
  displayOrder: number;
  blurb?: string | null;
  icon?: string | null;
  tier: FrameTier;
  allowedArtworkTypes: string[];
  tags: string[];
  featured?: boolean;
};

export type Collection = {
  id: string;
  name: string;
  subtitle: string;
  tagline: string;
};

export type Scene = {
  id: string;
  name: string;
  mood: string;
  imageUrl: string;
  frameCenterX: number;
  frameCenterY: number;
  frameMaxWidth: number;
  wallColorPresets?: string[];
  defaultLighting?: "daylight" | "evening" | "spotlight";
  recommendedFor?: string[];
  tagline?: string | null;
};

export type SizePreset = {
  id: string;
  label: string;
  width: number;
  height: number;
  unit: "in" | "cm" | "mm";
  group: "standard" | "metric" | "square" | "panoramic";
};

export type Project = {
  id: string;
  deviceId: string;
  title?: string | null;
  photoBase64: string;
  photoAspect: number;
  frameId: string;
  sizeId: string;
  matWidth: number;
  matColor: string;
  frameWidth: number;
  frameColorOverride?: string | null;
  thumbnailBase64?: string | null;
  /** P1 Phase 2 — optional editorial placard metadata.
   *  Free-form dict so the placard can evolve without breaking the
   *  backend schema. Expected shape: PlacardMetadata. */
  placardMetadata?: Record<string, unknown> | null;
  /** P1 Phase 3 — right-piece metadata for diptych projects.
   *  When the presentationFormat is "diptych", this carries the
   *  right piece's PlacardMetadata; the LEFT piece continues to live
   *  in `placardMetadata`. Absent for single-piece projects. */
  rightPieceMetadata?: Record<string, unknown> | null;
  /** P2 RE-OPEN STATE — the user's mat preset selection at save time.
   *  Optional so existing projects (created before this field shipped)
   *  continue to load gracefully — the client falls back to the
   *  frame's default mat in that case. */
  matId?: string | null;
  /** P2 RE-OPEN STATE — the composition format ("single" | "diptych")
   *  the user saved with. Optional for backward compatibility; absent
   *  values resolve to "single". */
  presentationFormat?: "single" | "diptych" | null;
  /** PHASE B — EXPORT ENVIRONMENT SNAPSHOT. The presentation
   *  environment chosen at save time, captured so re-opening restores
   *  the complete export setup. All three Optional for backward
   *  compatibility — legacy projects fall back to defaults
   *  ("gallery-white" / "portrait" / false). */
  exportPresetId?: string | null;       // ExportPresetId
  shareAspect?: "square" | "portrait" | "landscape" | null;
  collectorCardEnabled?: boolean | null;
  /** PHASE B (continued) — the room visualization preset the user
   *  was reviewing when they saved. Re-opening a project restores
   *  the In-Room modal to this preset. Approved IDs are the three
   *  frozen frame-replacement environments:
   *    "living-room-hero" | "warm-contemporary-console" | "charcoal-collector"
   *  Optional / nullable for backward compatibility — legacy
   *  projects fall back to DEFAULT_INTERIOR_ENVIRONMENT_ID. Unknown
   *  values also fall back to default at hydration time. */
  activeInteriorId?: string | null;
  createdAt: string;
};

export type MatPreset = {
  id: string;
  name: string;
  color: string | null;
  width: number;
  tagline?: string;
};

export const api = {
  async getFrames(): Promise<{
    frames: FrameOption[];
    categories: string[];
    collections?: Collection[];
    categoriesV2?: FrameCategory[];
    catalogueVersion?: number;
  }> {
    const res = await fetch(`${BASE}/api/frames`);
    return res.json();
  },
  /** v2 — Curated category metadata for the Library tab strip. */
  async getFrameCategories(): Promise<{ categories: FrameCategory[] }> {
    const res = await fetch(`${BASE}/api/frames/categories`);
    return res.json();
  },
  /** v1 Recommendation Surface — anchor-first sorting with reasons. */
  async getRecommendedFrames(
    artworkType?: string,
    limit = 12,
  ): Promise<{ frames: (FrameOption & { recommendationReason: string })[]; total: number }> {
    const qs = new URLSearchParams();
    if (artworkType) qs.set("artworkType", artworkType);
    qs.set("limit", String(limit));
    const res = await fetch(`${BASE}/api/frames/recommended?${qs.toString()}`);
    return res.json();
  },
  /** v2 — Popular frames (curator-ranked initially). */
  async getPopularFrames(limit = 20): Promise<{ frames: FrameOption[] }> {
    const res = await fetch(`${BASE}/api/frames/popular?limit=${limit}`);
    return res.json();
  },
  /** v2 — Last-used frames for this device. */
  async getRecentFrames(limit = 20): Promise<{ frames: FrameOption[] }> {
    const res = await fetch(`${BASE}/api/frames/recent?limit=${limit}`, {
      headers: await authedHeaders(),
    });
    return res.json();
  },
  /** v2 — Log a frame use (idempotent upsert; powers the Recently-used rail). */
  async logFrameUse(frameId: string): Promise<{ logged: boolean }> {
    const res = await fetch(`${BASE}/api/frames/recent`, {
      method: "POST",
      headers: await authedHeaders(),
      body: JSON.stringify({ frameId }),
    });
    return res.json();
  },
  /** v2 — Server-side filter + search. */
  async searchFrames(params: {
    q?: string;
    category?: string;
    tier?: FrameTier;
    colorFamily?: string;
    artworkType?: string;
    featured?: boolean;
    limit?: number;
  }): Promise<{ frames: FrameOption[]; total: number }> {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== "") qs.set(k, String(v));
    });
    const res = await fetch(`${BASE}/api/frames/search?${qs.toString()}`);
    return res.json();
  },
  async getMats(): Promise<{ mats: MatPreset[] }> {
    const res = await fetch(`${BASE}/api/mats`);
    return res.json();
  },
  async trimPhotoBorders(input: {
    imageBase64: string;
    whiteTolerance?: number;
    rowPurityThreshold?: number;
    maxTrimFraction?: number;
  }): Promise<{
    trimmed: boolean;
    imageBase64: string;
    width: number;
    height: number;
    aspect: number;
    bbox: { x: number; y: number; w: number; h: number };
    originalSize?: { w: number; h: number };
    savedPixelsFraction?: number;
    reason?: string;
  }> {
    const res = await fetch(`${BASE}/api/photo/trim`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    if (!res.ok) throw new Error(`trim failed: ${res.status}`);
    return res.json();
  },
  async getScenes(): Promise<{ scenes: Scene[] }> {
    const res = await fetch(`${BASE}/api/scenes`);
    return res.json();
  },
  async getSizes(): Promise<{ sizes: SizePreset[] }> {
    const res = await fetch(`${BASE}/api/sizes`);
    return res.json();
  },
  async listProjects(): Promise<{ projects: Project[] }> {
    const res = await fetch(`${BASE}/api/projects`, { headers: await authedHeaders() });
    return res.json();
  },
  async createProject(payload: Omit<Project, "id" | "deviceId" | "createdAt">): Promise<Project> {
    const res = await fetch(`${BASE}/api/projects`, {
      method: "POST",
      headers: await authedHeaders(),
      body: JSON.stringify(payload),
    });
    return res.json();
  },
  /** P1 Phase 2 — fetch a single project (including placardMetadata) by id.
   *  Used by the export screen to hydrate metadata when reopening a saved
   *  project. Returns null on 404 so callers can branch cleanly. */
  async getProject(id: string): Promise<Project | null> {
    const res = await fetch(`${BASE}/api/projects/${id}`, {
      headers: await authedHeaders(),
    });
    if (res.status === 404) return null;
    return res.json();
  },
  /** P1 Phase 2 — partial update for a project. Now also supports the
   *  full UPDATE PROJECT payload (composition-snapshot fields like
   *  matId / presentationFormat / exportPresetId / shareAspect /
   *  collectorCardEnabled) so re-opening a saved project and tapping
   *  "Update Project" PATCHes the stored record to match the current
   *  curatorial intent. Backward compatible — only fields you pass
   *  are touched on the server. Pass `null` for a field to CLEAR it
   *  (e.g. rightPieceMetadata when switching diptych → single).
   *  Returns the updated Project on success, null on 404. */
  async updateProjectMetadata(
    id: string,
    patch: {
      placardMetadata?: Record<string, unknown> | null;
      rightPieceMetadata?: Record<string, unknown> | null;
      matId?: string | null;
      presentationFormat?: "single" | "diptych" | null;
      exportPresetId?: string | null;
      shareAspect?: "square" | "portrait" | "landscape" | null;
      collectorCardEnabled?: boolean | null;
      /** PHASE B — mutable mirror of the saved room-preview selection. */
      activeInteriorId?: string | null;
    },
  ): Promise<Project | null> {
    const res = await fetch(`${BASE}/api/projects/${id}`, {
      method: "PATCH",
      headers: await authedHeaders(),
      body: JSON.stringify(patch),
    });
    if (res.status === 404) return null;
    return res.json();
  },
  async deleteProject(id: string): Promise<{ deleted: boolean }> {
    const res = await fetch(`${BASE}/api/projects/${id}`, {
      method: "DELETE",
      headers: await authedHeaders(),
    });
    return res.json();
  },
  async getFavorites(): Promise<{ favorites: string[] }> {
    const res = await fetch(`${BASE}/api/favorites`, { headers: await authedHeaders() });
    return res.json();
  },
  async toggleFavorite(frameId: string): Promise<{ favorited: boolean }> {
    const res = await fetch(`${BASE}/api/favorites`, {
      method: "POST",
      headers: await authedHeaders(),
      body: JSON.stringify({ frameId }),
    });
    return res.json();
  },

  // ─── SIGNATURE MOCKUPS ────────────────────────────────────────
  /** P2 — fetch the curated 4-template catalogue. Server is source
   *  of truth for template ids, captions, FREE/PRO tier flags, and
   *  mask geometry. Frontend only renders what the server hands back
   *  so adding/removing templates never requires a client release. */
  async getSignatureTemplates(): Promise<{ templates: SignatureTemplate[] }> {
    const res = await fetch(`${BASE}/api/signature-mockups/templates`);
    return res.json();
  },
  /** P2 — render one signature mockup composite. Server returns
   *  base64 PNG bytes; the caller is responsible for any local
   *  caching (the picker holds composites in component state and
   *  drops them on unmount). 5-30s for cold-render, ~1-3s typical. */
  async renderSignatureMockup(req: SignatureRenderRequest): Promise<SignatureRenderResponse> {
    const res = await fetch(`${BASE}/api/signature-mockups/render`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(req),
    });
    if (!res.ok) {
      let detail = `${res.status}`;
      try { detail = (await res.json()).detail || detail; } catch {}
      throw new Error(`signature-mockup render failed: ${detail}`);
    }
    return res.json();
  },
  /** P2 — helper that resolves to the absolute URL for a template's
   *  raw backplate thumbnail, used by the picker as a wall preview
   *  card before the user has picked / composited anything. */
  backplateUrl(templateId: string, w: number = 800): string {
    return `${BASE}/api/signature-mockups/backplate/${templateId}?w=${w}`;
  },

  // ────────────────────────────────────────────────────────────────
  //  Designer Projects — Sprint 2026-06-29 (P1)
  //  Lightweight CRUD for the new "Designer Pro" workspaces saved
  //  from the template-canvas screen. Separate Mongo collection
  //  from the legacy `Project` model so the two schemas evolve
  //  independently.
  // ────────────────────────────────────────────────────────────────
  async listDesignerProjects(): Promise<{ projects: DesignerProject[] }> {
    const res = await fetch(`${BASE}/api/designer-projects`, {
      headers: await authedHeaders(),
    });
    return res.json();
  },
  async createDesignerProject(
    payload: DesignerProjectInput,
  ): Promise<DesignerProject> {
    const res = await fetch(`${BASE}/api/designer-projects`, {
      method: "POST",
      headers: await authedHeaders(),
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      let detail = `${res.status}`;
      try {
        detail = (await res.json()).detail || detail;
      } catch {
        /* noop */
      }
      throw new Error(`createDesignerProject failed: ${detail}`);
    }
    return res.json();
  },
  async getDesignerProject(id: string): Promise<DesignerProject | null> {
    const res = await fetch(`${BASE}/api/designer-projects/${id}`, {
      headers: await authedHeaders(),
    });
    if (res.status === 404) return null;
    return res.json();
  },
  async patchDesignerProject(
    id: string,
    patch: Partial<DesignerProjectInput>,
  ): Promise<DesignerProject | null> {
    const res = await fetch(`${BASE}/api/designer-projects/${id}`, {
      method: "PATCH",
      headers: await authedHeaders(),
      body: JSON.stringify(patch),
    });
    if (res.status === 404) return null;
    return res.json();
  },
  async deleteDesignerProject(id: string): Promise<boolean> {
    const res = await fetch(`${BASE}/api/designer-projects/${id}`, {
      method: "DELETE",
      headers: await authedHeaders(),
    });
    return res.ok;
  },

  // ────────────────────────────────────────────────────────────────
  //  Hosted image uploads — Sprint 2026-06-29 (P1 follow-up)
  //  Persists a local file URI to the backend's content-addressable
  //  store and returns an absolute HTTPS URL the client can save
  //  inside a Designer Project. Survives app reinstalls / OS
  //  cache purges because the bytes live server-side. Use
  //  `uploadImageBase64` if the caller already has the base64 in
  //  hand (no extra ImageManipulator round-trip).
  // ────────────────────────────────────────────────────────────────
  async uploadImageBase64(
    base64: string,
    ext: "jpg" | "png" | "webp" = "jpg",
  ): Promise<{ url: string; sha256: string; bytes: number }> {
    const res = await fetch(`${BASE}/api/uploads/image`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ base64, ext }),
    });
    if (!res.ok) {
      let detail = `${res.status}`;
      try {
        detail = (await res.json()).detail || detail;
      } catch {
        /* noop */
      }
      throw new Error(`image upload failed: ${detail}`);
    }
    const data = await res.json();
    // Stamp the absolute URL so callers can use it directly as an
    // image source URI on either platform without re-prepending the
    // backend base.
    return {
      url: `${BASE}${data.url}`,
      sha256: data.sha256,
      bytes: data.bytes,
    };
  },
};

// ── Signature Mockup types ──────────────────────────────────────
export type SignatureTemplate = {
  id: string;
  name: string;
  caption: string;
  aestheticBucket: "neutral" | "collector" | "saturated";
  backplateFilename: string;
  maskRect: [number, number, number, number];
  squareBoost: number;
  isPro: boolean;
};

export type SignatureRenderRequest = {
  template_id: string;
  project_id?: string;
  photo_base64?: string;
  photo_url?: string;
  frame_color?: string;
  mat_color?: string;
  is_square?: boolean;
  frame_thickness_frac?: number;
  mat_width_frac?: number;
};

export type SignatureRenderResponse = {
  template_id: string;
  composite_png_base64: string;
  size_bytes: number;
};

// ── Designer Project types — Sprint 2026-06-29 (P1) ───────────────
export type DesignerCanvasLayout = {
  offsetX?: number;
  offsetY?: number;
  scale?: number;
  rotation?: number;
  matWidth?: number | null;
  caption?: string | null;
};

export type DesignerProjectInput = {
  name: string;
  templateId?: string | null;
  wallImageUri?: string | null;
  artworkUri?: string | null;
  /** Tiny (~80x80) base64 JPEG used by the dashboard grid as a
   *  reliable thumbnail even when the original file URI was purged
   *  by the OS (offline / reinstall). */
  wallThumbB64?: string | null;
  artworkThumbB64?: string | null;
  calibratedWallInches?: number | null;
  frameStyle?: string | null;
  matHex?: string | null;
  canvasLayout?: DesignerCanvasLayout | null;
};

export type DesignerProject = DesignerProjectInput & {
  id: string;
  deviceId: string;
  createdAt: string;
  updatedAt: string;
};
