from fastapi import FastAPI, APIRouter, Header, HTTPException
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os
import logging
import hashlib
import base64
import asyncio
from pathlib import Path
from pydantic import BaseModel, Field
from typing import List, Optional, Dict, Any
import uuid
from datetime import datetime, timezone
import httpx

import catalogue
import frame_catalogue_loader


ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# AI Render cache directory
RENDER_CACHE_DIR = ROOT_DIR / "render_cache"
RENDER_CACHE_DIR.mkdir(parents=True, exist_ok=True)

mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

app = FastAPI(title="FrameCraft API")
api_router = APIRouter(prefix="/api")


# ----- Models -----
class FrameOption(BaseModel):
    id: str
    name: str
    category: str
    style: str  # texture | procedural | metallic | canvas | glass
    color: str = "#000000"
    textureUrl: Optional[str] = None
    accentTone: Optional[str] = None  # for highlights (metallic)
    defaultWidth: float = 22  # in px proportional units
    finish: str = "matte"  # matte | gloss | satin | textured
    matWidth: float = 28
    matColor: str = "#F5F5F0"
    bevelColor: Optional[str] = None
    tags: List[str] = []
    isPremium: bool = False


class Scene(BaseModel):
    id: str
    name: str
    mood: str
    imageUrl: str
    # Frame placement on wall (percent based)
    frameCenterX: float = 0.5
    frameCenterY: float = 0.42
    frameMaxWidth: float = 0.42  # max width as fraction of scene width
    # NEW — wall color swatches for quick re-tinting (overlay-blend)
    wallColorPresets: List[str] = []
    # NEW — default lighting mood: daylight | evening | spotlight
    defaultLighting: str = "daylight"
    # NEW — frame collections/tags this scene flatters (for smart suggestions)
    recommendedFor: List[str] = []
    # NEW — short editorial tagline shown under the name
    tagline: Optional[str] = None
    # NEW — spatial placement context fed to the AI render prompt (server-side only)
    wallContext: Optional[str] = None


class SizePreset(BaseModel):
    id: str
    label: str
    width: float
    height: float
    unit: str  # in | cm | mm
    group: str  # standard | metric | square | panoramic


class ProjectCreate(BaseModel):
    title: Optional[str] = None
    photoBase64: str
    photoAspect: float
    frameId: str
    sizeId: str
    matWidth: float
    matColor: str
    frameWidth: float
    frameColorOverride: Optional[str] = None
    thumbnailBase64: Optional[str] = None
    # P2 RE-OPEN STATE — preserve the user's mat preset selection and
    # presentation format (single / diptych) so re-opening a saved
    # project from the gallery restores the full composition exactly
    # as it was saved. Both are Optional so the schema stays backward
    # compatible: existing projects (created before this change)
    # simply omit these fields and the client falls back to the
    # frame's default mat / "single" presentation format.
    matId: Optional[str] = None
    presentationFormat: Optional[str] = None  # "single" | "diptych"
    # PHASE B — EXPORT ENVIRONMENT SNAPSHOT. The presentation
    # environment chosen at save time (preset, share aspect, and
    # whether the collector card was enabled) so reopening a project
    # restores the complete export setup without forcing the user to
    # rebuild it. Follows the same archival-snapshot model as matId /
    # presentationFormat — captured at create-time, never auto-patched
    # by session changes. All three Optional so legacy projects load
    # gracefully (client falls back to defaults: gallery-white /
    # portrait / collector-card disabled).
    exportPresetId: Optional[str] = None        # "gallery-white" | "warm-paper" | "charcoal-studio" | "collector-neutral"
    shareAspect: Optional[str] = None           # "square" | "portrait" | "landscape"
    collectorCardEnabled: Optional[bool] = None
    # PHASE B (continued) — the room visualization preset the user
    # was reviewing when they saved. Re-opening a project restores
    # the In-Room modal to this preset so the user returns to the
    # exact presentation context they curated. Approved values are
    # the three frozen frame-replacement environments:
    #   "living-room-hero" | "warm-contemporary-console" | "charcoal-collector"
    # Optional / nullable so legacy projects load gracefully (client
    # falls back to DEFAULT_INTERIOR_ENVIRONMENT_ID). Stored verbatim;
    # validation is the client's responsibility — unknown values
    # simply fall back to the default at hydration time.
    activeInteriorId: Optional[str] = None
    # P1 Phase 2 — editorial metadata travels with the project. Free-form
    # dict so the placard can evolve without backend schema migrations.
    # Expected shape: PlacardMetadata (title, year, edition, collection,
    # artistName, exhibitionTitle, archivalReference) — every field
    # optional. Stored verbatim, normalized client-side on render.
    placardMetadata: Optional[Dict[str, Any]] = None
    # P1 Phase 3 — independent diptych metadata for the right piece.
    # When the project's presentationFormat is "diptych", this carries
    # the right piece's own PlacardMetadata so the pair reads as one
    # curated exhibition (shared artist/collection/exhibition) with
    # distinct per-piece title/year/edition. Null for single-piece
    # projects. The LEFT piece's metadata continues to live in
    # `placardMetadata` above (no schema migration for existing rows).
    rightPieceMetadata: Optional[Dict[str, Any]] = None


class Project(ProjectCreate):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    deviceId: str
    createdAt: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class ProjectMetadataUpdate(BaseModel):
    """Partial-update payload for the PATCH /api/projects/{id} endpoint.

    All fields are Optional and the endpoint uses Pydantic's
    `exclude_unset` semantics: only fields the client EXPLICITLY sent
    are applied to the document. This lets a client distinguish
    "send null to CLEAR" (e.g. clearing rightPieceMetadata when a
    diptych project becomes a single piece) from "omit to LEAVE the
    stored value alone" (e.g. patching just placardMetadata while
    leaving everything else intact).

    PHASE B / UPDATE PROJECT AFFORDANCE — the composition-snapshot
    fields (matId / presentationFormat / exportPresetId / shareAspect /
    collectorCardEnabled) are now mutable post-create so re-opening a
    saved project and tapping "Update Project" PATCHes the stored
    snapshot to reflect the current curatorial intent. The fields
    remain "archival snapshot" in spirit — only an explicit save action
    can update them; session edits are not auto-patched."""
    placardMetadata: Optional[Dict[str, Any]] = None
    rightPieceMetadata: Optional[Dict[str, Any]] = None
    # UPDATE PROJECT — newly mutable composition-snapshot fields.
    matId: Optional[str] = None
    presentationFormat: Optional[str] = None  # "single" | "diptych"
    exportPresetId: Optional[str] = None
    shareAspect: Optional[str] = None         # "square" | "portrait" | "landscape"
    collectorCardEnabled: Optional[bool] = None
    # PHASE B (continued) — mutable post-save mirror of activeInteriorId
    # so re-opening a saved project and tapping "Update Project"
    # PATCHes the room-preview preset to the user's latest curatorial
    # choice. Send null to clear / "" to revert to default at next
    # hydration. Approved IDs are the three frozen frame-replacement
    # environments; client-side validation handles unknown values.
    activeInteriorId: Optional[str] = None


class FavoriteToggle(BaseModel):
    frameId: str


# ════════════════════════════════════════════════════════════════════
#   DESIGNER PROJECTS — Sprint 2026-06-29 (P1)
#   Lightweight CRUD for "Designer Pro" workspaces saved from the
#   template-canvas screen. Intentionally a separate Mongo collection
#   (`designer_projects`) and a separate schema from the legacy
#   `Project` model so the two can evolve independently — the old
#   model carries diptych/placard archival metadata while this one
#   stores the AI Designer / Template Canvas workspace state.
#
#   Scoping:
#     • All operations gated by `X-Device-Id` header (matches the
#       existing favorites/projects pattern). Single-device for v1;
#       moving to account-bound storage later is additive.
#
#   Image strategy:
#     • `wallImageUri` stores a local-device file URI for fast
#       round-trip on the same install.
#     • `wallThumbB64` is an optional ~80x80 base64 JPEG thumbnail
#       so the Projects dashboard grid can render previews even if
#       the original file URI is purged (offline / reinstall).
# ════════════════════════════════════════════════════════════════════
class CanvasLayout(BaseModel):
    """Stored canvas geometry for a saved Designer project."""
    # Frame transform (translation in canvas-relative units; scale
    # multiplier driven by the Scale tab). All optional so legacy /
    # partial saves don't 422.
    offsetX: Optional[float] = 0.0
    offsetY: Optional[float] = 0.0
    scale: Optional[float] = 1.0
    rotation: Optional[float] = 0.0
    # Mat geometry override (px) — explicit so a load reproduces the
    # exact mat width the user dialled in (catalogue mat may have
    # been overridden via Mat tab).
    matWidth: Optional[float] = None
    # Caption / placard state that travels with the project.
    caption: Optional[str] = None


class DesignerProjectCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=80)
    templateId: Optional[str] = None
    # File URI on the originating device. Not authoritative across
    # devices but cheapest to render. Optional so projects can be
    # saved before an artwork is added.
    wallImageUri: Optional[str] = None
    artworkUri: Optional[str] = None
    # Tiny base64 JPEG (~80x80) used by the Projects grid to render
    # a thumbnail even when the original URI is unreachable. Capped
    # so we don't blow past Mongo's per-doc envelope.
    wallThumbB64: Optional[str] = None
    artworkThumbB64: Optional[str] = None
    # Real-world wall calibration (in inches) — drives the to-scale
    # ruler / size advisor. Optional because not every workspace
    # calibrates the wall.
    calibratedWallInches: Optional[float] = None
    # Active frame style id (from /api/frames catalogue) at save time.
    frameStyle: Optional[str] = None
    # Mat hex override the user dialled in (may differ from the
    # frame's default mat). Stored verbatim.
    matHex: Optional[str] = None
    # Canvas layout coordinate object — see `CanvasLayout` above.
    canvasLayout: Optional[CanvasLayout] = None


class DesignerProject(DesignerProjectCreate):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    deviceId: str
    createdAt: str = Field(
        default_factory=lambda: datetime.now(timezone.utc).isoformat()
    )
    updatedAt: str = Field(
        default_factory=lambda: datetime.now(timezone.utc).isoformat()
    )


class DesignerProjectUpdate(BaseModel):
    """PATCH payload — partial-update with explicit-set semantics.

    Same pattern as `ProjectMetadataUpdate` — `exclude_unset` lets
    callers PATCH a single field (e.g. just a renamed `name`) without
    re-sending the entire workspace snapshot."""
    name: Optional[str] = None
    templateId: Optional[str] = None
    wallImageUri: Optional[str] = None
    artworkUri: Optional[str] = None
    wallThumbB64: Optional[str] = None
    artworkThumbB64: Optional[str] = None
    calibratedWallInches: Optional[float] = None
    frameStyle: Optional[str] = None
    matHex: Optional[str] = None
    canvasLayout: Optional[CanvasLayout] = None


def _strip_designer_doc(doc: dict) -> dict:
    doc.pop("_id", None)
    return doc


@api_router.post("/designer-projects", response_model=DesignerProject)
async def create_designer_project(
    payload: DesignerProjectCreate,
    x_device_id: str = Header(..., alias="X-Device-Id"),
):
    if not x_device_id:
        raise HTTPException(status_code=400, detail="Missing X-Device-Id")
    proj = DesignerProject(deviceId=x_device_id, **payload.model_dump())
    await db.designer_projects.insert_one(proj.model_dump())
    return proj


@api_router.get("/designer-projects")
async def list_designer_projects(
    x_device_id: str = Header(..., alias="X-Device-Id"),
):
    if not x_device_id:
        raise HTTPException(status_code=400, detail="Missing X-Device-Id")
    cursor = (
        db.designer_projects.find({"deviceId": x_device_id}, {"_id": 0})
        .sort("updatedAt", -1)
        .limit(200)
    )
    items = await cursor.to_list(length=200)
    return {"projects": items}


@api_router.get("/designer-projects/{project_id}")
async def get_designer_project(
    project_id: str,
    x_device_id: str = Header(..., alias="X-Device-Id"),
):
    doc = await db.designer_projects.find_one(
        {"id": project_id, "deviceId": x_device_id}, {"_id": 0}
    )
    if not doc:
        raise HTTPException(status_code=404, detail="Project not found")
    return doc


@api_router.patch("/designer-projects/{project_id}", response_model=DesignerProject)
async def patch_designer_project(
    project_id: str,
    payload: DesignerProjectUpdate,
    x_device_id: str = Header(..., alias="X-Device-Id"),
):
    if not x_device_id:
        raise HTTPException(status_code=400, detail="Missing X-Device-Id")
    updates: Dict[str, Any] = payload.model_dump(exclude_unset=True)
    if not updates:
        doc = await db.designer_projects.find_one(
            {"id": project_id, "deviceId": x_device_id}, {"_id": 0}
        )
        if not doc:
            raise HTTPException(status_code=404, detail="Project not found")
        return doc
    updates["updatedAt"] = datetime.now(timezone.utc).isoformat()
    res = await db.designer_projects.update_one(
        {"id": project_id, "deviceId": x_device_id},
        {"$set": updates},
    )
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Project not found")
    doc = await db.designer_projects.find_one(
        {"id": project_id, "deviceId": x_device_id}, {"_id": 0}
    )
    return doc


@api_router.delete("/designer-projects/{project_id}")
async def delete_designer_project(
    project_id: str,
    x_device_id: str = Header(..., alias="X-Device-Id"),
):
    res = await db.designer_projects.delete_one(
        {"id": project_id, "deviceId": x_device_id}
    )
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Project not found")
    return {"deleted": True}


# ════════════════════════════════════════════════════════════════════
#   HOSTED IMAGE UPLOAD — Sprint 2026-06-29 (P1 follow-up)
#   Receives a base64 JPEG/PNG from the mobile client, persists it
#   under `/app/backend/uploads/{sha256}.{ext}`, and returns a stable
#   `/api/uploads/{filename}` URL the client can store inside a
#   Designer Project (replaces the volatile local `file://` URI that
#   would be invalidated by an app reinstall or OS cache purge).
#
#   • Content-addressable filename (sha256) → automatic dedupe.
#   • Files served via `StaticFiles` mount declared at app startup.
#   • Payload size capped at ~12 MB raw base64 (≈9 MB binary) — well
#     above a high-res phone photo after the client's downscale, but
#     below FastAPI's default body limits.
# ════════════════════════════════════════════════════════════════════
UPLOAD_DIR = ROOT_DIR / "uploads"
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

_ALLOWED_EXTS = {"jpg", "jpeg", "png", "webp"}
_MAX_UPLOAD_B64_LEN = 12 * 1024 * 1024  # ~12 MB of base64 text


class ImageUploadRequest(BaseModel):
    base64: str
    ext: Optional[str] = "jpg"


class ImageUploadResponse(BaseModel):
    url: str           # Relative URL (e.g. "/api/uploads/abc.jpg")
    sha256: str
    bytes: int


@api_router.post("/uploads/image", response_model=ImageUploadResponse)
async def upload_image(payload: ImageUploadRequest):
    """Persist a base64 image to disk and return a permanent URL.

    Content-addressable storage — identical bytes from any device
    collapse onto the same filename, so re-uploading an already-known
    image is essentially free."""
    raw_b64 = payload.base64 or ""
    # Strip optional data-URL prefix.
    if raw_b64.startswith("data:"):
        comma = raw_b64.find(",")
        if comma > 0:
            raw_b64 = raw_b64[comma + 1 :]

    if not raw_b64:
        raise HTTPException(status_code=400, detail="Empty image payload")
    if len(raw_b64) > _MAX_UPLOAD_B64_LEN:
        raise HTTPException(status_code=413, detail="Image too large (>12 MB)")

    ext = (payload.ext or "jpg").lower().lstrip(".")
    if ext == "jpeg":
        ext = "jpg"
    if ext not in _ALLOWED_EXTS:
        raise HTTPException(status_code=400, detail=f"Unsupported ext: {ext}")

    try:
        binary = base64.b64decode(raw_b64, validate=False)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid base64")

    if len(binary) < 64:
        raise HTTPException(status_code=400, detail="Decoded image too small")

    sha = hashlib.sha256(binary).hexdigest()
    filename = f"{sha}.{ext}"
    out_path = UPLOAD_DIR / filename

    # Idempotent write — if the file already exists we keep the
    # existing bytes (content-addressable). Otherwise persist now.
    if not out_path.exists():
        out_path.write_bytes(binary)

    return ImageUploadResponse(
        url=f"/api/uploads/{filename}",
        sha256=sha,
        bytes=len(binary),
    )


@api_router.get("/uploads/{filename}")
async def serve_upload(filename: str):
    """Stream a previously-uploaded image back to clients. Strict
    path-traversal guard — the resolved path must remain inside
    `UPLOAD_DIR`."""
    # Reject anything containing slashes / path separators.
    if "/" in filename or "\\" in filename or ".." in filename:
        raise HTTPException(status_code=400, detail="Invalid filename")
    path = (UPLOAD_DIR / filename).resolve()
    if UPLOAD_DIR.resolve() not in path.parents and path != UPLOAD_DIR.resolve():
        raise HTTPException(status_code=400, detail="Invalid filename")
    if not path.is_file():
        raise HTTPException(status_code=404, detail="Upload not found")
    ext = path.suffix.lower().lstrip(".")
    media_type = {
        "jpg": "image/jpeg",
        "jpeg": "image/jpeg",
        "png": "image/png",
        "webp": "image/webp",
    }.get(ext, "application/octet-stream")
    from fastapi.responses import FileResponse as _FR
    # Content-addressable filenames (SHA-256) → bytes for a given
    # URL can NEVER change, so we tell the browser to cache them for
    # a year + mark immutable. Second and subsequent renders of the
    # same artwork hit the disk cache with zero revalidation
    # round-trips — critical for the fast A→B→A studio toggle.
    return _FR(
        str(path),
        media_type=media_type,
        headers={"Cache-Control": "public, max-age=31536000, immutable"},
    )


FRAME_TEXTURES = {
    "walnut": "https://static.prod-images.emergentagent.com/jobs/55c0d61d-c36c-423f-8634-94e04248b6b0/images/b680ff5ba3a2d2ef0a7c2414a75fe3bdbd597e63032d72d0879ef0627d9bacc0.png",
    "matte_black": "https://static.prod-images.emergentagent.com/jobs/55c0d61d-c36c-423f-8634-94e04248b6b0/images/8a0d9b4cfcd6378096bfedecadfacbbf0186f0e1428746cdca7be8140c30a234.png",
    "ornate_gold": "https://static.prod-images.emergentagent.com/jobs/55c0d61d-c36c-423f-8634-94e04248b6b0/images/5bc9d6481636c0031b7d30a53fc06ce33719e888c27488fe6506a8459ca5d948.png",
    "brushed_steel": "https://static.prod-images.emergentagent.com/jobs/55c0d61d-c36c-423f-8634-94e04248b6b0/images/692bdfd6738d26e5d2f3f419d57a035bbc29236defc35868cb9b048cf0d3ee6b.png",
}


def _frame(**kwargs) -> Dict[str, Any]:
    base = {
        "style": "procedural",
        "color": "#1A1A1A",
        "textureUrl": None,
        "accentTone": None,
        "defaultWidth": 22,
        "finish": "matte",
        "matWidth": 28,
        "matColor": "#F5F5F0",
        "bevelColor": None,
        "tags": [],
        "isPremium": False,
        "materialOverlay": None,
        "recommendedFor": [],
        # Curated artistic collection — drives the "made for" filter in the catalog.
        "collection": "universal",
        # Silhouette profile — changes the actual shape of the frame, not just color:
        #   "flat"       — single border (default)
        #   "stepped"    — outer frame + inner liner (oil-painting / heritage)
        #   "floating"   — gap between frame and photo (acrylic / modern)
        #   "wide-mat"   — slim frame, dominant mat (museum / photography)
        #   "hairline"   — surgical 4–8px rim (gallery / minimal)
        "profile": "flat",
        # Optional inner-liner color (used by stepped profile)
        "linerColor": None,
        "linerWidth": 0,
        # ─── PHASE 2 — Material identity / depth / finish ──────────────
        # `material`   — drives material-specific overlays in FramedPhoto:
        #                 matte-aluminum | natural-oak | dark-walnut |
        #                 antique-bronze | white-ash | None
        # `archetype`  — lineage label shown alongside the material name
        #                 (hybrid catalogue display per Phase 2 brief)
        # `profileDepth` — visual depth of the moulding:
        #                 slim | medium | gallery
        # `materialTint` — soft colour cast applied over the wood-grain
        #                 texture so each wood reads as a distinct species
        #                 without needing 3 different texture assets.
        "material": None,
        "archetype": None,
        "profileDepth": "medium",
        "materialTint": None,
        # ─── Phase 2 refinement — silhouette geometry ──────────────────
        # outerRadius — softens the frame's outer corners (oak slightly,
        # ash barely, others razor-sharp). Aluminum/walnut/bronze stay
        # rectangular for instant geometric distinction.
        # floatGap   — thin "air" ring rendered between the frame interior
        # and the mat, used by Scandinavian Ash to read as a floater
        # frame (architectural / airy presentation).
        # linerWidth — when > 0, paints a thin coloured liner ring between
        # the frame and the mat (used by Museum Heritage bronze for the
        # collector-style stepped bevel inner shadow line).
        "outerRadius": 0,
        "floatGap": 0,
    }
    base.update(kwargs)
    return base


# ============================================================
#  CURATED COLLECTIONS — distinct artistic identities, no recolors.
#  Each collection has its own silhouette / depth / bevel personality.
# ============================================================
FRAMES: List[Dict[str, Any]] = frame_catalogue_loader.load_frames_for_seed()
# NOTE: The frame catalogue has been migrated to a category-driven JSON
# manifest tree under /app/backend/frames/. See frames/README.md.
# To add a new frame: drop assets into frames/assets/<id>/ and append
# the entry to the appropriate frames/manifests/<category>.json.
# NO CODE TOUCH REQUIRED.


# ─────────────────────────────────────────────────────────────────────
# MAT ARCHETYPES — 3 restrained presets. No pure bright white.
# ─────────────────────────────────────────────────────────────────────
MATS: List[Dict[str, Any]] = [
    {"id": "none",  "name": "No Mat",            "color": None,      "width": 0,
     "tagline": "Edge-to-edge artwork."},
    {"id": "ivory", "name": "Thin Warm Ivory",   "color": "#F2EAD6", "width": 22,
     "tagline": "Subtle breathing room."},
    {"id": "cream", "name": "Museum Cream",      "color": "#EFE6D2", "width": 34,
     "tagline": "Elegant gallery spacing."},
]


COLLECTIONS = [
    {
        "id": "watercolor",
        "name": "For Watercolors",
        "subtitle": "Soft natural wood, airy museum profiles",
        "tagline": "Light, breathable framing for delicate work.",
    },
    {
        "id": "oil-painting",
        "name": "For Oil Paintings",
        "subtitle": "Deep walnut, antique gold, gallery depth",
        "tagline": "Heritage-grade frames with inner gilded liners.",
    },
    {
        "id": "modern",
        "name": "For Modern & Acrylic",
        "subtitle": "Matte black, floating edges, brushed steel",
        "tagline": "Architectural silhouettes for contemporary work.",
    },
    {
        "id": "photography",
        "name": "For Photography",
        "subtitle": "Hairline rims, aluminum profiles, museum mats",
        "tagline": "Gallery presentation that lets the image speak.",
    },
    {
        "id": "universal",
        "name": "Essentials",
        "subtitle": "Timeless classics for any work",
        "tagline": "Always at hand.",
    },
]


SCENES: List[Dict[str, Any]] = [
    # 10 outstanding curated interiors — quality over quantity.
    {
        "id": "modern-living-room",
        "name": "Modern Living",
        "mood": "Refined",
        "tagline": "Neutral palette, calm composition.",
        "imageUrl": "https://images.unsplash.com/photo-1724582586529-62622e50c0b3?crop=entropy&cs=srgb&fm=jpg&ixid=M3w4NjA1NTJ8MHwxfHNlYXJjaHwzfHxtb2Rlcm4lMjBsaXZpbmclMjByb29tfGVufDB8fHx8MTc3OTI2NzkyNnww&ixlib=rb-4.1.0&q=85",
        "frameCenterX": 0.5, "frameCenterY": 0.30, "frameMaxWidth": 0.26,
        "wallColorPresets": ["#E8DFD3", "#D8CDBC", "#C6B8A2", "#F0E8D8"],
        "defaultLighting": "daylight",
        "recommendedFor": ["modern", "photography", "universal"],
        "wallContext": "On the back wall above the sofa, centred horizontally on the sofa, hanging at eye level with ≥25cm clearance from the sofa top. Artwork width should be ~50% of the sofa width.",
    },
    {
        "id": "scandinavian-minimal",
        "name": "Scandinavian Minimal",
        "mood": "Soft & calm",
        "tagline": "Light wood, white walls, airy quiet.",
        "imageUrl": "https://images.unsplash.com/photo-1723748972084-4124765e0a55?crop=entropy&cs=srgb&fm=jpg&ixid=M3w3NDk1ODF8MHwxfHNlYXJjaHwzfHxzY2FuZGluYXZpYW4lMjBpbnRlcmlvcnxlbnwwfHx8fDE3NzkyNjc5MjZ8MA&ixlib=rb-4.1.0&q=85",
        "frameCenterX": 0.5, "frameCenterY": 0.32, "frameMaxWidth": 0.24,
        "wallColorPresets": ["#F4F0E8", "#E8E0D0", "#D8D0BC", "#FFFFFF"],
        "defaultLighting": "daylight",
        "recommendedFor": ["watercolor", "modern", "photography"],
        "wallContext": 'On the bright white wall, centred in the visible negative space. Keep generous breathing room — the scandi aesthetic demands restraint. Artwork width should be modest, around 50-60cm.',
    },
    {
        "id": "luxury-hotel",
        "name": "Luxury Hotel",
        "mood": "Opulent",
        "tagline": "Brass accents, marble, sophistication.",
        "imageUrl": "https://images.unsplash.com/photo-1660557989695-14fac79c086d?crop=entropy&cs=srgb&fm=jpg&ixid=M3w4NTYxODl8MHwxfHNlYXJjaHwzfHxob3RlbCUyMGxvYmJ5fGVufDB8fHx8MTc3OTI2Nzk0NXww&ixlib=rb-4.1.0&q=85",
        "frameCenterX": 0.5, "frameCenterY": 0.30, "frameMaxWidth": 0.22,
        "wallColorPresets": ["#3A2E22", "#5A4634", "#7A6248", "#2A1E16"],
        "defaultLighting": "evening",
        "recommendedFor": ["oil-painting", "universal"],
        "wallContext": 'On the patterned back wall behind the marble reception counter, centred above the counter, slightly above eye level. Width about 55-65cm — feels collected, not oversized. Respect the existing wallpaper.',
    },
    {
        "id": "japandi",
        "name": "Japandi",
        "mood": "Quiet harmony",
        "tagline": "Earth tones, low furniture, restraint.",
        "imageUrl": "https://images.unsplash.com/photo-1512972972907-6d71529c5e92?crop=entropy&cs=srgb&fm=jpg&ixid=M3w3NDk1Nzl8MHwxfHNlYXJjaHwxfHxqYXBhbmRpJTIwaW50ZXJpb3J8ZW58MHx8fHwxNzc5MjY3OTI2fDA&ixlib=rb-4.1.0&q=85",
        "frameCenterX": 0.5, "frameCenterY": 0.30, "frameMaxWidth": 0.22,
        "wallColorPresets": ["#E8DDC8", "#D4C4A8", "#B8A887", "#F0E8D4"],
        "defaultLighting": "daylight",
        "recommendedFor": ["watercolor", "photography", "universal"],
        "wallContext": 'On the warm earthy wall above the low furniture. Keep restrained — Japandi rejects clutter. A single small-to-medium piece centred in the visible wall plane.',
    },
    {
        "id": "dark-moody",
        "name": "Dark Moody",
        "mood": "Dramatic",
        "tagline": "Deep walls, low-key lighting.",
        "imageUrl": "https://images.unsplash.com/photo-1657593088889-5105c637f2a8?crop=entropy&cs=srgb&fm=jpg&ixid=M3w4NjA1Mjh8MHwxfHNlYXJjaHwzfHxkYXJrJTIwbW9vZHklMjBpbnRlcmlvcnxlbnwwfHx8fDE3NzkyNjc5MjZ8MA&ixlib=rb-4.1.0&q=85",
        "frameCenterX": 0.5, "frameCenterY": 0.32, "frameMaxWidth": 0.24,
        "wallColorPresets": ["#1C1C1E", "#2A2628", "#3A2A28", "#0E0E10"],
        "defaultLighting": "spotlight",
        "recommendedFor": ["oil-painting", "modern", "photography"],
        "wallContext": 'On the textured dark wall in a gallery-style placement. Position so the spotlight catches the artwork. Width about 50-60cm. Frame edges should glow softly against the dark background.',
    },
    {
        "id": "contemporary-gallery",
        "name": "Contemporary Gallery",
        "mood": "Curated",
        "tagline": "Pure white walls, museum lighting.",
        "imageUrl": "https://images.unsplash.com/photo-1565876427310-0695a4ff03b7?crop=entropy&cs=srgb&fm=jpg&ixid=M3w4NjY2NzZ8MHwxfHNlYXJjaHw0fHxhcnQlMjBnYWxsZXJ5fGVufDB8fHx8MTc3OTI2NzkyNnww&ixlib=rb-4.1.0&q=85",
        "frameCenterX": 0.5, "frameCenterY": 0.36, "frameMaxWidth": 0.26,
        "wallColorPresets": ["#FFFFFF", "#F4F4F0", "#E8E4DC", "#FAFAF6"],
        "defaultLighting": "spotlight",
        "recommendedFor": ["photography", "modern", "watercolor"],
        "wallContext": 'On the museum-white gallery wall, centred and dignified. Standard museum eye-line — centre at 145cm from floor. Width 60-80cm. Treat as a single solo presentation piece.',
    },
    {
        "id": "cozy-bedroom",
        "name": "Cozy Bedroom",
        "mood": "Intimate",
        "tagline": "Soft warm tones, headboard wall.",
        "imageUrl": "https://images.pexels.com/photos/8089268/pexels-photo-8089268.jpeg?auto=compress&cs=tinysrgb&dpr=2&h=650&w=940",
        "frameCenterX": 0.5, "frameCenterY": 0.26, "frameMaxWidth": 0.22,
        "wallColorPresets": ["#7A5A4A", "#8E6B58", "#5C4438", "#A88770"],
        "defaultLighting": "evening",
        "recommendedFor": ["watercolor", "photography", "universal"],
        "wallContext": 'On the back wall directly above the headboard, centred with the bed. Position the artwork so it complements the bed without overlapping. Width about 50-60cm.',
    },
    {
        "id": "industrial-concrete",
        "name": "Industrial Concrete",
        "mood": "Urban",
        "tagline": "Raw concrete, loft minimalism.",
        "imageUrl": "https://images.unsplash.com/photo-1616577711667-3da65b20c36a?crop=entropy&cs=srgb&fm=jpg&ixid=M3w3NDk1NzZ8MHwxfHNlYXJjaHwzfHxjb25jcmV0ZSUyMHdhbGx8ZW58MHx8fHwxNzc5MjY3OTk3fDA&ixlib=rb-4.1.0&q=85",
        "frameCenterX": 0.5, "frameCenterY": 0.36, "frameMaxWidth": 0.24,
        "wallColorPresets": ["#9C9890", "#7E7B74", "#5E5C57", "#B8B4AC"],
        "defaultLighting": "daylight",
        "recommendedFor": ["modern", "photography", "oil-painting"],
        "wallContext": 'On the raw concrete wall, centred in a clean negative-space zone. The artwork should contrast the rough texture. Width around 60-70cm.',
    },
    {
        "id": "cafe-interior",
        "name": "Cafe Interior",
        "mood": "Warm",
        "tagline": "Arched light, warm ambience.",
        "imageUrl": "https://images.unsplash.com/photo-1567880905822-56f8e06fe630?crop=entropy&cs=srgb&fm=jpg&ixid=M3w3NTY2OTF8MHwxfHNlYXJjaHwyfHxjYWZlJTIwaW50ZXJpb3J8ZW58MHx8fHwxNzc5MjY3OTk3fDA&ixlib=rb-4.1.0&q=85",
        "frameCenterX": 0.5, "frameCenterY": 0.30, "frameMaxWidth": 0.20,
        "wallColorPresets": ["#E4D8C2", "#D0BFA0", "#B89E78", "#F4ECDC"],
        "defaultLighting": "evening",
        "recommendedFor": ["watercolor", "oil-painting", "universal"],
        "wallContext": 'On the warm cafe wall in a clear panel, away from windows or doors. Width about 45-55cm — feels collected and editorial.',
    },
    {
        "id": "vintage-classic",
        "name": "Vintage Classic",
        "mood": "Heritage",
        "tagline": "Tall windows, classic moldings.",
        "imageUrl": "https://images.unsplash.com/photo-1616164028710-707f3b0cc205?crop=entropy&cs=srgb&fm=jpg&ixid=M3w3NTY2OTF8MHwxfHNlYXJjaHwzfHx2aW50YWdlJTIwaW50ZXJpb3J8ZW58MHx8fHwxNzc5MjY3OTk3fDA&ixlib=rb-4.1.0&q=85",
        "frameCenterX": 0.5, "frameCenterY": 0.28, "frameMaxWidth": 0.22,
        "wallColorPresets": ["#E8DDC4", "#D4BFA0", "#3A2E22", "#F0E4CC"],
        "defaultLighting": "evening",
        "recommendedFor": ["oil-painting", "watercolor", "universal"],
        "wallContext": 'On the panelled wall between classic mouldings — respect the architectural rhythm. Width 50-65cm. Centre vertically within a panel.',
    },
]


SIZE_PRESETS: List[Dict[str, Any]] = [
    # standard inches
    {"id": "4x6", "label": "4 × 6 in", "width": 4, "height": 6, "unit": "in", "group": "standard"},
    {"id": "5x7", "label": "5 × 7 in", "width": 5, "height": 7, "unit": "in", "group": "standard"},
    {"id": "8x10", "label": "8 × 10 in", "width": 8, "height": 10, "unit": "in", "group": "standard"},
    {"id": "11x14", "label": "11 × 14 in", "width": 11, "height": 14, "unit": "in", "group": "standard"},
    {"id": "12x16", "label": "12 × 16 in", "width": 12, "height": 16, "unit": "in", "group": "standard"},
    {"id": "16x20", "label": "16 × 20 in", "width": 16, "height": 20, "unit": "in", "group": "standard"},
    {"id": "18x24", "label": "18 × 24 in", "width": 18, "height": 24, "unit": "in", "group": "standard"},
    {"id": "24x36", "label": "24 × 36 in", "width": 24, "height": 36, "unit": "in", "group": "standard"},
    # metric
    {"id": "a4", "label": "A4", "width": 21.0, "height": 29.7, "unit": "cm", "group": "metric"},
    {"id": "a3", "label": "A3", "width": 29.7, "height": 42.0, "unit": "cm", "group": "metric"},
    {"id": "a2", "label": "A2", "width": 42.0, "height": 59.4, "unit": "cm", "group": "metric"},
    # square
    {"id": "sq-8", "label": "8 × 8 in", "width": 8, "height": 8, "unit": "in", "group": "square"},
    {"id": "sq-12", "label": "12 × 12 in", "width": 12, "height": 12, "unit": "in", "group": "square"},
    {"id": "sq-16", "label": "16 × 16 in", "width": 16, "height": 16, "unit": "in", "group": "square"},
    # panoramic
    {"id": "pano-12x36", "label": "12 × 36 in", "width": 12, "height": 36, "unit": "in", "group": "panoramic"},
    {"id": "pano-20x40", "label": "20 × 40 in", "width": 20, "height": 40, "unit": "in", "group": "panoramic"},
]


# ----- Routes -----
@api_router.get("/")
async def root():
    return {"app": "FrameCraft", "status": "ok"}


@api_router.get("/frames")
async def list_frames():
    # P3 — read from MongoDB-backed catalogue cache (seeded on startup
    # from the Python FRAMES constant). Wire shape preserved so the
    # frontend needs zero changes. Adds curated metadata fields:
    # orderingWeight, activeFlag — used for ordering and runtime
    # deactivation without a code deploy.
    #
    # v2 SCALABLE CATALOGUE — also returns the new category metadata
    # (15 categories at launch, extensible to 300+ frames) and a flat
    # list of v2 category slugs ("categorySlugs"). The legacy
    # `categories` list of human chip labels remains for backward
    # compatibility with older clients.
    return {
        "frames": catalogue.get_frames(),
        "categories": ["Modern", "Wood", "Heritage"],
        "collections": COLLECTIONS,
        # v2 additions — non-breaking. Older clients can ignore them.
        "categoriesV2": frame_catalogue_loader.load_categories(),
        "catalogueVersion": 2,
    }


@api_router.get("/frames/categories")
async def list_frame_categories():
    """v2 — Returns the curated category list with display order, tier,
    blurb, icon, and allowedArtworkTypes. Source of truth for the
    Library tab strip and any future category-aware features.
    """
    return {"categories": frame_catalogue_loader.load_categories()}


@api_router.get("/frames/collections")
async def list_frame_collections():
    """v2.1 — Returns the cross-cutting collections registry. Each
    frame may reference one (via `collection`) or many (via
    `collectionsExtended`). Categories describe a frame's visual
    archetype; collections describe its curatorial story.
    """
    return {"collections": frame_catalogue_loader.load_collections()}


@api_router.get("/frames/curation")
async def list_frame_curation_entries(x_curator_token: Optional[str] = Header(None)):
    """v2.1 — Curator-only endpoint that returns ALL manifest entries
    including drafts and previews, enriched with curation metadata
    (status, priority, referenceUrl, collection, curatorNotes).

    Gated by a simple `X-Curator-Token` header — keep this off the
    public wire. The token must equal CURATOR_TOKEN from .env. If the
    env var is unset, the endpoint is disabled (404).
    """
    expected = os.environ.get("CURATOR_TOKEN")
    if not expected or x_curator_token != expected:
        raise HTTPException(status_code=404, detail="not found")
    entries = frame_catalogue_loader.load_curation_entries()
    # Group by status + priority for quick curator review.
    buckets: Dict[str, List[Dict[str, Any]]] = {
        "draft": [],
        "preview": [],
        "published": [],
    }
    for e in entries:
        buckets.setdefault(e.get("status", "published"), []).append(e)
    return {
        "total": len(entries),
        "byStatus": buckets,
        "categories": frame_catalogue_loader.load_categories(),
        "collections": frame_catalogue_loader.load_collections(),
    }


@api_router.get("/frames/popular")
async def list_popular_frames(limit: int = 20):
    """v2 — Curator-ranked popular frames. Sorted by `popularityRank`
    descending. Telemetry-driven re-ranking is a future addition;
    `frame_recent` aggregations are reserved for that pass.
    """
    frames = sorted(
        catalogue.get_frames(),
        key=lambda f: (-(f.get("popularityRank") or 0), f.get("id", "")),
    )
    return {"frames": frames[: max(1, min(limit, 100))]}


@api_router.get("/frames/recent")
async def list_recent_frames(x_device_id: str = Header(...), limit: int = 20):
    """v2 — Last-used frames for this deviceId. Returns the full frame
    dicts in last-used order. DeviceId-scoped today; schema includes a
    `userId` placeholder so this can migrate to account-scoped storage
    when auth lands, without a data migration.
    """
    if not x_device_id:
        raise HTTPException(status_code=400, detail="Missing X-Device-Id")
    capped = max(1, min(limit, 50))
    cursor = (
        db.frame_recent.find({"deviceId": x_device_id}, {"_id": 0})
        .sort("lastUsedAt", -1)
        .limit(capped)
    )
    items = await cursor.to_list(length=capped)
    by_id = {f["id"]: f for f in catalogue.get_frames()}
    out = []
    for it in items:
        frame = by_id.get(it.get("frameId"))
        if frame:
            out.append({**frame, "_recent": {
                "lastUsedAt": it.get("lastUsedAt"),
                "useCount": it.get("useCount", 1),
            }})
    return {"frames": out}


class FrameRecentLog(BaseModel):
    frameId: str


@api_router.post("/frames/recent")
async def log_frame_use(
    payload: FrameRecentLog,
    x_device_id: str = Header(...),
):
    """v2 — Log a frame use (deviceId + frameId) and bump useCount.
    Idempotent: re-logging the same frame increments useCount and
    refreshes lastUsedAt. The record is the foundation for both the
    "Recently used" rail and future telemetry-driven auto-ranking.
    """
    if not x_device_id:
        raise HTTPException(status_code=400, detail="Missing X-Device-Id")
    now = datetime.now(timezone.utc).isoformat()
    await db.frame_recent.update_one(
        {"deviceId": x_device_id, "frameId": payload.frameId},
        {
            "$set": {"lastUsedAt": now, "deviceId": x_device_id,
                     "frameId": payload.frameId, "userId": None},
            "$inc": {"useCount": 1},
            "$setOnInsert": {"firstUsedAt": now,
                             "id": str(uuid.uuid4())},
        },
        upsert=True,
    )
    return {"logged": True}


@api_router.get("/frames/search")
async def search_frames(
    q: Optional[str] = None,
    category: Optional[str] = None,
    tier: Optional[str] = None,
    colorFamily: Optional[str] = None,
    artworkType: Optional[str] = None,
    featured: Optional[bool] = None,
    limit: int = 200,
):
    """v2 — Server-side search & filter. Lightweight implementation
    that scans the in-process catalogue cache (sub-ms for 100s of
    frames). Filters are AND-combined; missing filters are no-ops.

    Sort order: popularityRank desc, then id asc — same as the rails.
    """
    frames = catalogue.get_frames()
    needle = (q or "").strip().lower()

    def matches(f: Dict[str, Any]) -> bool:
        if category and f.get("categoryId") != category:
            return False
        if tier and f.get("tier") != tier:
            return False
        if colorFamily and f.get("colorFamily") != colorFamily:
            return False
        if featured is not None and bool(f.get("featured")) is not bool(featured):
            return False
        if artworkType:
            recs = f.get("recommendedArtworkType") or f.get("recommendedFor") or []
            if artworkType not in recs:
                return False
        if needle:
            haystack = " ".join(str(x) for x in [
                f.get("name"), f.get("frameStyle"), f.get("colorFamily"),
                f.get("designerCollection"), " ".join(f.get("tags") or []),
                f.get("categoryId"), f.get("category"),
            ]).lower()
            if needle not in haystack:
                return False
        return True

    filtered = [f for f in frames if matches(f)]
    filtered.sort(key=lambda f: (-(f.get("popularityRank") or 0), f.get("id", "")))
    capped = max(1, min(limit, 500))
    return {"frames": filtered[:capped], "total": len(filtered)}


# ─────────────────────────────────────────────────────────────────────
#  RECOMMENDATION SURFACE v1
#
#  Sort order (locked by user 2026-06-06):
#    1. Quality-gate pass (only frames in the curation pool clear this)
#    2. collectionScope eligibility (specialist frames blocked from
#       first positions unless artwork tags explicitly match)
#    3. recommendationWeight DESC
#
#  Anchors (gallery-black 1.00 / gallery-white 0.95 / champagne-gold
#  0.93) dominate the top positions when artwork metadata is absent.
#  Approved drafts ARE included so the new anchors influence
#  recommendations immediately — donor PNG acquisition is a parallel
#  track, not a launch blocker.
# ─────────────────────────────────────────────────────────────────────

_RECO_REASON_BY_FAMILY = {
    "gallery-black": "Works with virtually every artwork",
    "gallery-white": "Museum-grade neutral presentation",
    "champagne-gold": "Collector-grade gold — gallery standard",
    "walnut": "Warm, gallery-credible — pairs widely",
    "mahogany": "Traditional collector aesthetic",
    "museum-cream": "Best for watercolor and fine art",
    "silver-contemporary": "Cool editorial pairing",
    "silver-metal": "Modern monochrome and photography",
    "heritage-silver-baroque": "For classical oils and formal portraits",
    "forest-green-museum": "Botanical and landscape — gallery favourite",
}
_RECO_REASON_BY_CATEGORY = {
    "minimal-black": "Works with virtually every artwork",
    "museum": "Museum-inspired display",
    "shadowbox": "Exhibition modern presentation",
    "natural-wood": "Warm, gallery-credible — pairs widely",
    "mahogany-wood": "Traditional collector aesthetic",
    "contemporary-metal": "Architectural modern presentation",
    "floating-frame": "Airy contemporary presentation",
    "traditional-gallery": "Heritage gallery presentation",
    "collector-gold": "Collector favourite",
    "silver-champagne": "Cool editorial pairing",
    "ornate-classical": "For classical oils and formal portraits",
}


def _reason_for(f: Dict[str, Any]) -> str:
    fam = (f.get("frameFamily") or "").strip()
    if fam and fam in _RECO_REASON_BY_FAMILY:
        return _RECO_REASON_BY_FAMILY[fam]
    cat = (f.get("categoryId") or "").strip()
    if cat and cat in _RECO_REASON_BY_CATEGORY:
        return _RECO_REASON_BY_CATEGORY[cat]
    return "Gallery-standard presentation"


@api_router.get("/frames/recommended")
async def list_recommended_frames(
    artworkType: Optional[str] = None,
    limit: int = 12,
):
    """v1 — primary recommendation surface. Returns top frames sorted by
    `recommendationWeight` DESC after applying scope-eligibility filters.

    Specialist frames are suppressed from the top 5 unless
    `artworkType` is supplied AND the frame's recommendedArtworkType
    list contains it. This honours the locked rule that visually
    dominant frames must not over-recommend.

    Each frame carries a `recommendationReason` short string for the
    UI to render beneath the card.
    """
    pool = frame_catalogue_loader.load_curation_entries()
    # Only frames that cleared the gate (we treat status ∈ {draft,
    # published} as "approved candidate"; drop preview entries).
    pool = [f for f in pool if f.get("status") in (None, "draft", "published")]

    def scope_ok(f: Dict[str, Any]) -> bool:
        scope = f.get("collectionScope") or "general"
        if scope == "general":
            return True
        # Specialist: only eligible if the artworkType matches one of
        # the frame's recommendedArtworkType entries.
        recs = f.get("recommendedArtworkType") or []
        return bool(artworkType) and artworkType in recs

    eligible = [f for f in pool if scope_ok(f)]
    eligible.sort(
        key=lambda f: (
            -(float(f.get("recommendationWeight") or 0.5)),
            -(f.get("popularityRank") or 0),
            f.get("id", ""),
        ),
    )

    # Belt-and-suspenders: even when a specialist is technically
    # eligible (matched artworkType), never let it occupy positions
    # 1-3 — the user-locked rule is anchors dominate first positions.
    head: List[Dict[str, Any]] = []
    tail: List[Dict[str, Any]] = []
    for f in eligible:
        bucket = head if (f.get("collectionScope") or "general") == "general" else tail
        bucket.append(f)
    ordered = head + tail

    capped = max(1, min(limit, 50))
    out = []
    for f in ordered[:capped]:
        out.append({**f, "recommendationReason": _reason_for(f)})
    return {"frames": out, "total": len(ordered)}


@api_router.get("/frames/assets/{frame_id}/{filename}")


@api_router.get("/frames/assets/{frame_id}/{filename}")
async def get_frame_asset(frame_id: str, filename: str):
    """Serve a frame's static asset (thumbnail.png / frame.png /
    corner.png) directly from disk. Path-traversal-guarded by the
    loader's resolver. 404 if the asset isn't present yet — the
    frontend gracefully falls back to procedural rendering.
    """
    path = frame_catalogue_loader.resolve_asset_path(frame_id, filename)
    if path is None:
        raise HTTPException(status_code=404, detail="asset not found")
    return FileResponse(str(path))


@api_router.get("/mats")
async def list_mats():
    # P3 — Mongo-backed. Adds curated metadata: tone, thicknessProfile,
    # warmth, orderingWeight, activeFlag. Wire shape preserved.
    return {"mats": catalogue.get_mats()}


@api_router.get("/collections")
async def list_collections():
    return {"collections": COLLECTIONS}


@api_router.get("/scenes")
async def list_scenes():
    return {"scenes": SCENES}


@api_router.get("/sizes")
async def list_sizes():
    # P3 — Mongo-backed. Adds curated metadata: aspectRatio,
    # exportScalingProfile, orderingWeight, activeFlag. Wire shape
    # preserved.
    return {"sizes": catalogue.get_sizes()}


def _proj_doc_to_response(doc: dict) -> dict:
    doc.pop("_id", None)
    return doc


@api_router.post("/projects", response_model=Project)
async def create_project(payload: ProjectCreate, x_device_id: str = Header(...)):
    if not x_device_id:
        raise HTTPException(status_code=400, detail="Missing X-Device-Id")
    proj = Project(deviceId=x_device_id, **payload.dict())
    await db.projects.insert_one(proj.dict())
    return proj


@api_router.get("/projects")
async def list_projects(x_device_id: str = Header(...)):
    if not x_device_id:
        raise HTTPException(status_code=400, detail="Missing X-Device-Id")
    cursor = db.projects.find({"deviceId": x_device_id}, {"_id": 0}).sort("createdAt", -1).limit(100)
    items = await cursor.to_list(length=100)
    return {"projects": items}


@api_router.get("/projects/{project_id}")
async def get_project(project_id: str, x_device_id: str = Header(...)):
    doc = await db.projects.find_one({"id": project_id, "deviceId": x_device_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Project not found")
    return doc


@api_router.delete("/projects/{project_id}")
async def delete_project(project_id: str, x_device_id: str = Header(...)):
    res = await db.projects.delete_one({"id": project_id, "deviceId": x_device_id})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Project not found")
    return {"deleted": True}


@api_router.patch("/projects/{project_id}", response_model=Project)
async def patch_project(
    project_id: str,
    payload: ProjectMetadataUpdate,
    x_device_id: str = Header(...),
):
    """Partial-update endpoint with explicit-set semantics.

    UPDATE PROJECT — Uses Pydantic's `exclude_unset` so the request
    body distinguishes:
      • Field present + null  → CLEAR the field (e.g. dropping
        rightPieceMetadata when a diptych project becomes single).
      • Field omitted         → leave the stored value alone.

    Backward compatible — the existing single-field callers (auto-save
    of placardMetadata, etc.) continue to work identically.

    Ownership enforced by `deviceId` — a project can only be mutated
    by the device that created it (matches delete-project security)."""
    if not x_device_id:
        raise HTTPException(status_code=400, detail="Missing X-Device-Id")

    # exclude_unset → only fields the client EXPLICITLY sent are in
    # the dict (including those set to null — which clear the field).
    updates: Dict[str, Any] = payload.model_dump(exclude_unset=True)

    if not updates:
        # No-op patch — return the existing document so the client can
        # still rely on a successful response shape.
        doc = await db.projects.find_one(
            {"id": project_id, "deviceId": x_device_id}, {"_id": 0}
        )
        if not doc:
            raise HTTPException(status_code=404, detail="Project not found")
        return doc

    res = await db.projects.update_one(
        {"id": project_id, "deviceId": x_device_id},
        {"$set": updates},
    )
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Project not found")
    doc = await db.projects.find_one(
        {"id": project_id, "deviceId": x_device_id}, {"_id": 0}
    )
    return doc


@api_router.get("/favorites")
async def list_favorites(x_device_id: str = Header(...)):
    cursor = db.favorites.find({"deviceId": x_device_id}, {"_id": 0})
    items = await cursor.to_list(length=500)
    return {"favorites": [i["frameId"] for i in items]}


@api_router.post("/favorites")
async def toggle_favorite(payload: FavoriteToggle, x_device_id: str = Header(...)):
    existing = await db.favorites.find_one({"deviceId": x_device_id, "frameId": payload.frameId})
    if existing:
        await db.favorites.delete_one({"deviceId": x_device_id, "frameId": payload.frameId})
        return {"favorited": False}
    await db.favorites.insert_one({
        "id": str(uuid.uuid4()),
        "deviceId": x_device_id,
        "frameId": payload.frameId,
        "createdAt": datetime.now(timezone.utc).isoformat(),
    })
    return {"favorited": True}


# ════════════════════════════════════════════════════════════════════
#   AI PHOTOREALISTIC RENDER — "View in Spaces" Premium compositing
#   Uses Gemini Nano Banana (gemini-3.1-flash-image-preview) to
#   composite the user's framed artwork into the room photo with
#   correct perspective, lighting, contact shadows, and material response.
# ════════════════════════════════════════════════════════════════════

class RenderRequest(BaseModel):
    sceneId: str
    frameId: str
    artworkBase64: str  # PNG bytes of the framed artwork composition (with frame + mat + photo)
    # Optional rendering hints
    lighting: Optional[str] = None  # daylight | evening | spotlight


def _render_cache_key(scene_id: str, frame_id: str, artwork_b64: str, lighting: Optional[str]) -> str:
    """Stable cache key from inputs. Hash a sample of the artwork to avoid huge keys."""
    h = hashlib.sha256()
    # Prompt version — bump this when the prompt logic changes so cached renders
    # from older prompts are invalidated cleanly.
    h.update(b"prompt-v4|")
    h.update(scene_id.encode())
    h.update(b"|")
    h.update(frame_id.encode())
    h.update(b"|")
    h.update((lighting or "").encode())
    h.update(b"|")
    # Sample first + last chunks of artwork for stable identity without full hashing.
    sample = (artwork_b64[:4096] + artwork_b64[-2048:]).encode()
    h.update(sample)
    return h.hexdigest()[:24]


async def _fetch_image_as_b64(url: str) -> str:
    """Download a public image URL and return base64 string."""
    async with httpx.AsyncClient(timeout=30.0, follow_redirects=True) as client_http:
        resp = await client_http.get(url)
        resp.raise_for_status()
        return base64.b64encode(resp.content).decode("utf-8")


def _preprocess_artwork_alpha(b64: str) -> str:
    """Convert the captured framed-artwork PNG into a true alpha cutout.

    The off-screen ViewShot may bake a near-uniform dark/black background around
    the frame (esp. on Web/iOS PNG without explicit alpha). When Nano Banana
    receives a rectangular block of pixels with a hard outer edge, it tends to
    composite it as a "card" floating on the wall — the very sticker look we are
    trying to eliminate.

    This preprocessor:
    1. Decodes the PNG.
    2. If the image already has a meaningful alpha channel (mixed transparency),
       just feathers the outermost ring slightly.
    3. Otherwise, samples the 4 outermost corner pixels — if they're uniform
       (likely the ViewShot background), it removes them with a fuzzy chroma key.
    4. Applies a 2px gaussian feather to the alpha edges so the AI sees a
       soft physical object instead of a hard-cut rectangle.
    """
    try:
        from PIL import Image, ImageFilter
        import io

        raw = base64.b64decode(b64)
        img = Image.open(io.BytesIO(raw)).convert("RGBA")
        w, h = img.size
        r, g, b, a = img.split()
        amin, amax = a.getextrema()
        has_real_alpha = amax > amin + 8 and amin < 240

        if not has_real_alpha:
            # Sample 4 outer corners + 4 edge midpoints to detect a uniform BG.
            samples = [
                img.getpixel((0, 0)),
                img.getpixel((w - 1, 0)),
                img.getpixel((0, h - 1)),
                img.getpixel((w - 1, h - 1)),
                img.getpixel((w // 2, 0)),
                img.getpixel((w // 2, h - 1)),
                img.getpixel((0, h // 2)),
                img.getpixel((w - 1, h // 2)),
            ]
            # If corners are uniform-ish, treat that as the background.
            avg = tuple(sum(c[i] for c in samples) // len(samples) for i in range(3))
            max_dev = max(
                abs(c[i] - avg[i]) for c in samples for i in range(3)
            )
            if max_dev <= 16:
                # Uniform background → chroma-key remove with tolerance.
                tol = 28
                px = img.load()
                for yy in range(h):
                    for xx in range(w):
                        cr, cg, cb, ca = px[xx, yy]
                        if (
                            abs(cr - avg[0]) <= tol
                            and abs(cg - avg[1]) <= tol
                            and abs(cb - avg[2]) <= tol
                        ):
                            px[xx, yy] = (cr, cg, cb, 0)
                # Recompose alpha for further processing
                r, g, b, a = img.split()

        # Apply a soft alpha feather (2px Gaussian) so edges read as physical.
        a = a.filter(ImageFilter.GaussianBlur(radius=1.4))
        img = Image.merge("RGBA", (r, g, b, a))

        # Tightly crop to the bounding box of the visible (non-transparent) area
        # so the AI gets a tight object, not a padded card.
        bbox = img.getbbox()
        if bbox:
            img = img.crop(bbox)

        out = io.BytesIO()
        img.save(out, format="PNG", optimize=True)
        return base64.b64encode(out.getvalue()).decode("utf-8")
    except Exception:
        # Preprocessing must never break rendering; fall back to original bytes.
        return b64


def _build_render_prompt(scene: Dict[str, Any], frame: Dict[str, Any], lighting: Optional[str]) -> str:
    """Craft the architectural-visualization prompt for Nano Banana — strict physical placement."""
    mood = scene.get("mood", "")
    light = lighting or scene.get("defaultLighting", "daylight")
    light_desc = {
        "daylight": "soft natural daylight from a side window. Light direction: gentle warm fill from one side, soft cool shadow on the opposite side. Avoid overexposure",
        "evening": "warm directional evening light, amber/honey tones. Long soft shadows, dramatic but restrained. Avoid orange saturation",
        "spotlight": "museum-grade gallery spotlight focused softly on the artwork — calm rim lighting elsewhere. Specular highlight on top edge of frame only",
    }.get(light, "soft natural daylight")
    frame_material = frame.get("category", "Wood")
    frame_finish = frame.get("finish", "matte")
    # Per-scene spatial context — tells the model WHERE on the wall to anchor.
    wall_context = scene.get("wallContext") or (
        "On the visible back/central wall of the room, near eye level, "
        "compositionally balanced against the dominant furniture below it."
    )
    return (
        "ROLE: You are an elite architectural visualization compositor producing an editorial photograph "
        "for an Architectural Digest spread. Your job is to physically install a real framed artwork onto a "
        "real wall — not to overlay an image.\n\n"
        "INPUTS:\n"
        "- IMAGE 1: a luxury interior photograph (the room).\n"
        "- IMAGE 2: a framed artwork rendered as an ALPHA CUTOUT on a transparent background. "
        "The rectangular silhouette IS the actual physical frame — there is NO card, NO border, NO background "
        "around it. The outermost pixels of IMAGE 2 are the frame's outer edge meeting the air. Treat IMAGE 2 "
        "as a free-standing object you are about to hang on the wall in IMAGE 1.\n\n"
        "OUTPUT: a single photorealistic, editorial-grade composite that looks like a professional "
        "architectural photographer captured this room with the artwork already hanging on the wall.\n\n"
        "═══ STRICT PHYSICAL RULES (non-negotiable) ═══\n\n"
        "[1] WALL ANCHORING — the artwork MUST be physically mounted to the wall.\n"
        f"    • Placement zone: {wall_context}\n"
        "    • Anchor near neutral standing eye level (centre of frame ~145-160cm from the floor).\n"
        "    • NEVER place on the ceiling, in a corner, behind tall furniture, or floating in mid-air.\n"
        "    • If a sofa, bed, console, or counter is below, centre the artwork over it.\n"
        "    • Maintain natural breathing space (≥20cm) from any furniture top and ceiling.\n\n"
        "[2] SCALE — human-realistic.\n"
        "    • A typical wall picture is 50-90cm wide. Calibrate against nearby furniture.\n"
        "    • If sofa is visible: artwork width ≈ 40-60% of sofa width.\n"
        "    • If counter / bedhead is visible: artwork width ≈ 50-70% of that feature.\n"
        "    • NEVER tiny floating, NEVER oversized to the ceiling, NEVER stretched.\n\n"
        "[3] PERSPECTIVE — match the wall plane exactly.\n"
        "    • Apply micro-perspective so the artwork sits ON the wall's plane, including the camera's "
        "vanishing direction. Even a flat wall has subtle lens warp — respect it.\n"
        "    • The artwork must not look perfectly front-facing if the wall is angled.\n\n"
        "[4] LIGHTING — match the room's existing light.\n"
        f"    • Scene lighting: {light_desc}.\n"
        "    • Brighten the side of the frame facing the dominant light source, darken the opposite side.\n"
        "    • Pick up the room's colour temperature on the frame surface (warm rooms tint the wood/metal "
        "warmer; cool rooms tint it cooler).\n"
        "    • Glass reflection (if any): a whisper, not a glare. Match window placement if visible.\n\n"
        "[5] PHYSICAL GROUNDING — contact + ambient shadows.\n"
        "    • A soft directional contact shadow sits below + slightly to the side of the frame, opacity "
        "10-18%, soft blurred edges with diffuse falloff. The shadow MUST gradually fade, not have a "
        "uniform sharp silhouette outline. The artwork must look attached, not pasted.\n"
        "    • Subtle ambient occlusion line where the frame edge meets the wall — a 1-2 pixel darker "
        "crease that reads as physical contact.\n"
        "    • Micro-soften the outermost edge of the frame (a single pixel of gentle blur) so it shares "
        "the room photograph's optical sharpness rather than reading as a hard cut-out.\n"
        "    • NO heavy artificial drop shadow, NO sticker outline, NO sharp silhouette darkness.\n\n"
        "[6] ENVIRONMENTAL INTEGRATION.\n"
        "    • Match the photograph's grain / noise level so the artwork shares the same texture density.\n"
        "    • Soften the frame edges minutely so they read as part of the photo, not a sharper paste.\n"
        "    • Pick up any colour cast (warm wood walls bleed warmth onto the frame; concrete bleeds cool).\n\n"
        "[7] FRAME FIDELITY.\n"
        "    • Keep the frame style and the artwork inside it identical to IMAGE 2 — do not redesign them.\n"
        "    • Respect the frame's material — wood grain stays wood, brushed metal stays metal, gilt stays "
        "antique. Add believable carved depth, never look flat.\n\n"
        f"SCENE: {scene.get('name', '')} — {scene.get('tagline', '')}. Mood: {mood}.\n"
        f"FRAME: {frame.get('name', '')} ({frame_material}, {frame_finish}).\n\n"
        "═══ NEGATIVE CONSTRAINTS ═══\n"
        "• Do NOT keep any dark/translucent card or rectangular background behind the artwork.\n"
        "• Do NOT produce a UI-card / sticker / AR-overlay aesthetic.\n"
        "• Do NOT add new picture frames, change existing furniture, or invent extra art on the wall.\n"
        "• Do NOT make the artwork glow, hover, or have a perfectly flat overlay appearance.\n"
        "• Do NOT crop the frame awkwardly or place it over a window / lamp / clock / mirror.\n"
        "• Do NOT make the frame oversize (touching the ceiling) or tiny.\n\n"
        "The final output must look like an editorial interior photograph — calm, luxurious, magazine-grade, "
        "the artwork genuinely living in the space."
    )


# ───────────────────────────────────────────────────────────────────────
# Content-aware artwork trim
#
# Removes uniform near-white / transparent borders from an uploaded photo
# (scans, watercolours with paper margins, screenshots with chrome,
# letterboxed exports …). The crop is conservative and content-preserving:
# we only chop rows / columns that are >= 98% near-white OR transparent,
# stopping the moment we hit a row containing real artwork pixels.
# Returns the trimmed image + bbox + new aspect.
# ───────────────────────────────────────────────────────────────────────

class TrimRequest(BaseModel):
    imageBase64: str
    # tolerance threshold for "near-white" (0..255 distance to white).
    # Higher = more aggressive trim. Defaults are conservative & safe.
    whiteTolerance: int = 14
    # min fraction of a row/col that must be non-content to trim it.
    rowPurityThreshold: float = 0.98
    # never trim more than this fraction of any side — safety net.
    maxTrimFraction: float = 0.20


@api_router.post("/photo/trim")
async def trim_photo_borders(req: TrimRequest):
    try:
        from PIL import Image
        import io
        import base64 as b64
        import numpy as np

        raw = req.imageBase64
        if raw.startswith("data:"):
            raw = raw.split(",", 1)[1]
        data = b64.b64decode(raw)
        img = Image.open(io.BytesIO(data))
        had_alpha = img.mode in ("RGBA", "LA") or (img.mode == "P" and "transparency" in img.info)
        rgba = img.convert("RGBA")
        arr = np.array(rgba)                # (H, W, 4)
        h, w = arr.shape[0], arr.shape[1]
        rgb = arr[:, :, :3].astype(np.int16)
        alpha = arr[:, :, 3]

        # A pixel is "blank" if it's near-white OR fully transparent.
        diff = np.abs(255 - rgb).max(axis=2)
        near_white = diff <= req.whiteTolerance
        transparent = alpha <= 8
        blank = near_white | transparent     # (H, W) bool — True = ignorable

        # Per-axis content masks: a row is content if a sufficient fraction
        # of its pixels are NON-blank (i.e., real artwork pixels).
        non_blank = ~blank
        row_content_frac = non_blank.mean(axis=1)
        col_content_frac = non_blank.mean(axis=0)
        row_keep = row_content_frac >= (1.0 - req.rowPurityThreshold)
        col_keep = col_content_frac >= (1.0 - req.rowPurityThreshold)

        if not row_keep.any() or not col_keep.any():
            # Entire image is blank — bail out, return original.
            return {
                "trimmed": False,
                "reason": "image-is-blank",
                "imageBase64": req.imageBase64,
                "width": w,
                "height": h,
                "aspect": w / h if h else 1,
                "bbox": {"x": 0, "y": 0, "w": w, "h": h},
            }

        top = int(np.argmax(row_keep))
        bottom = h - int(np.argmax(row_keep[::-1]))
        left = int(np.argmax(col_keep))
        right = w - int(np.argmax(col_keep[::-1]))

        # Safety: never trim more than maxTrimFraction of any side.
        cap_h = int(h * req.maxTrimFraction)
        cap_w = int(w * req.maxTrimFraction)
        top = min(top, cap_h)
        bottom = max(bottom, h - cap_h)
        left = min(left, cap_w)
        right = max(right, w - cap_w)

        if top == 0 and bottom == h and left == 0 and right == w:
            return {
                "trimmed": False,
                "reason": "no-borders-detected",
                "imageBase64": req.imageBase64,
                "width": w,
                "height": h,
                "aspect": w / h if h else 1,
                "bbox": {"x": 0, "y": 0, "w": w, "h": h},
            }

        cropped = rgba.crop((left, top, right, bottom))
        out_w, out_h = cropped.size
        # Encode JPEG when source had no alpha (smaller), PNG otherwise.
        out_format = "PNG" if had_alpha else "JPEG"
        if out_format == "JPEG":
            cropped = cropped.convert("RGB")
        buf = io.BytesIO()
        cropped.save(buf, format=out_format, quality=92 if out_format == "JPEG" else None)
        out_b64 = b64.b64encode(buf.getvalue()).decode("ascii")
        mime = "image/png" if out_format == "PNG" else "image/jpeg"
        return {
            "trimmed": True,
            "imageBase64": f"data:{mime};base64,{out_b64}",
            "width": out_w,
            "height": out_h,
            "aspect": out_w / out_h if out_h else 1,
            "bbox": {"x": left, "y": top, "w": out_w, "h": out_h},
            "originalSize": {"w": w, "h": h},
            "savedPixelsFraction": 1.0 - (out_w * out_h) / (w * h),
        }
    except Exception as e:
        raise HTTPException(500, f"trim failed: {e}")




@api_router.post("/spaces/render")
async def render_space(req: RenderRequest):
    """Generate a photorealistic composite of the framed artwork in the requested scene.
    Result is cached on disk by (scene + frame + artwork-hash + lighting)."""
    scene = next((s for s in SCENES if s["id"] == req.sceneId), None)
    if not scene:
        raise HTTPException(404, f"Scene {req.sceneId} not found")
    # P3 — frame lookup now goes through the catalogue cache so
    # render shares the same activeFlag / orderingWeight rules as the
    # public /api/frames endpoint. Falls through to the in-memory
    # FRAMES seed when the cache is somehow empty (graceful fallback
    # — should only happen on a degraded Mongo connection).
    frame = catalogue.find_frame(req.frameId) or next(
        (f for f in FRAMES if f["id"] == req.frameId), None
    )
    if not frame:
        raise HTTPException(404, f"Frame {req.frameId} not found")

    key = _render_cache_key(req.sceneId, req.frameId, req.artworkBase64, req.lighting)
    cached_path = RENDER_CACHE_DIR / f"{key}.png"
    if cached_path.exists():
        return {
            "key": key,
            "cached": True,
            "image": base64.b64encode(cached_path.read_bytes()).decode("utf-8"),
        }

    api_key = os.getenv("EMERGENT_LLM_KEY")
    if not api_key:
        raise HTTPException(500, "EMERGENT_LLM_KEY not configured")

    # Lazy import so backend still boots if the lib changes.
    try:
        from emergentintegrations.llm.chat import LlmChat, UserMessage, ImageContent
    except Exception as e:
        raise HTTPException(500, f"emergentintegrations not available: {e}")

    # Fetch the room image as base64.
    try:
        room_b64 = await _fetch_image_as_b64(scene["imageUrl"])
    except Exception as e:
        raise HTTPException(502, f"Failed to fetch scene image: {e}")

    # Pre-process the framed-artwork image into a tight alpha cutout so the AI
    # model never sees a rectangular "card" around the frame. This is the
    # single biggest lever for killing the "floating sticker" look.
    artwork_b64 = _preprocess_artwork_alpha(req.artworkBase64)

    prompt = _build_render_prompt(scene, frame, req.lighting)

    chat = LlmChat(
        api_key=api_key,
        session_id=f"render-{key}",
        system_message="You are an elite architectural visualization compositor.",
    )
    chat.with_model("gemini", "gemini-3.1-flash-image-preview").with_params(modalities=["image", "text"])

    msg = UserMessage(
        text=prompt,
        file_contents=[ImageContent(room_b64), ImageContent(artwork_b64)],
    )

    try:
        # Nano Banana renders are typically 8-15s; allow up to 90s.
        _text, images = await asyncio.wait_for(
            chat.send_message_multimodal_response(msg),
            timeout=90.0,
        )
    except asyncio.TimeoutError:
        raise HTTPException(504, "Render timed out — please try again")
    except Exception as e:
        raise HTTPException(502, f"Render service error: {e}")

    if not images:
        raise HTTPException(502, "Render returned no image")

    img_b64 = images[0]["data"]
    try:
        cached_path.write_bytes(base64.b64decode(img_b64))
    except Exception:
        # Cache write failure is non-fatal — still return the image.
        pass

    return {"key": key, "cached": False, "image": img_b64}


@api_router.get("/spaces/render/cache/{key}")
async def get_cached_render(key: str):
    """Look up a previously rendered space by cache key. 404 if not present."""
    cached_path = RENDER_CACHE_DIR / f"{key}.png"
    if not cached_path.exists():
        raise HTTPException(404, "Not cached")
    return {
        "key": key,
        "cached": True,
        "image": base64.b64encode(cached_path.read_bytes()).decode("utf-8"),
    }


@api_router.post("/spaces/render/key")
async def get_render_key(req: RenderRequest):
    """Return only the cache key + whether it's already cached (without rendering).
    Lets the client check the cache before the user taps Render."""
    key = _render_cache_key(req.sceneId, req.frameId, req.artworkBase64, req.lighting)
    cached_path = RENDER_CACHE_DIR / f"{key}.png"
    return {"key": key, "cached": cached_path.exists()}


app.include_router(api_router)

# AI Interior POC — controlled experiment, deliberately minimal.
# Mounted as a separate router so the existing /api surface remains
# untouched. Remove this import + include line to delete the POC.
# ── AI Interior POC — REMOVED sprint 2026-07-09-i.
#   The archived experimental route (`POST /api/ai/interior-poc`)
#   and its module `ai_interior_poc.py` have been deleted along with
#   the AI Designer as part of the architectural consolidation to a
#   dedicated Mockup Studio product. The frontend POC routes at
#   `/ai-poc` and `/ai-poc-benchmark` were also removed.
from signature_mockups import router as signature_mockups_router  # noqa: E402
app.include_router(signature_mockups_router)

# ── AI Interior Designer — REMOVED sprint 2026-07-09-i.
#   The AI Designer route (POST /api/ai/designer) was deprecated per
#   the architectural consolidation directive: the app is now a
#   dedicated Mockup Studio product. Backend module `ai_designer.py`
#   and its Gemini 3.1 Pro integration have been deleted; the router
#   include is intentionally not present here. EMERGENT_LLM_KEY is no
#   longer read by the server.

# ── Sprint 2026-07-03 — Print-ready PDF export route.
# `POST /api/export/pdf` accepts the current studio state and returns
# a letter-sized, 300-DPI PDF spec sheet suitable for a professional
# framing shop. See `pdf_export.py` for the composition layout.
from pdf_export import router as pdf_export_router  # noqa: E402
app.include_router(pdf_export_router)

# Sprint 2026-07-03 — batch ZIP endpoint (own router under
# `/api/export/batch`). See `batch_export.py`.
from batch_export import router as batch_export_router  # noqa: E402
from proxy_routes import router as proxy_router  # noqa: E402
app.include_router(batch_export_router)
# Sprint 2026-07-08 — same-origin image proxy so iOS Safari can
# render remote CDN assets without hitting cache-partitioning or
# ITP restrictions on cross-origin image loads.
app.include_router(proxy_router)

# ── PHASE 1 — Premium Mockup Studio (templated-canvas-v1) ───────
# New Skia-based templated rendering surface. Lives behind the
# `templated-canvas-v1` feature flag on the client. Backend just
# serves the curated template manifests; the warp + composition all
# happens in Skia on-device for crisp, GPU-accelerated rendering.
from templates_routes import build_router as build_templates_router, seed_templates  # noqa: E402
app.include_router(build_templates_router(db))

# ── PATH A POC — PAUSED 2026-06 ──────────────────────────────────
# The Phase 1 proof-of-concept for photographed-frame compositing
# (Path A) failed its human visual-validation bar. The endpoints
# below remain mounted for historical review of the comparison
# image only; no further investment in this architecture is
# authorized. If revived, see /app/backend/poc_v2_white_gallery.py
# and the prior post-mortem on record.
from fastapi.responses import FileResponse, HTMLResponse  # noqa: E402
import os as _poc_os  # noqa: E402
_POC_DIR = _poc_os.path.join(_poc_os.path.dirname(__file__), "assets", "poc_outputs")

@app.get("/api/poc/path-a/index.html", response_class=HTMLResponse)
async def _poc_path_a_index():
    """Single-page viewer for the Phase 1 POC comparison."""
    return f"""<!doctype html>
<html><head><meta charset="utf-8"><title>Path A POC — v1 vs v2</title>
<style>
body{{margin:0;background:#1a1a1c;color:#f2ead6;font-family:-apple-system,BlinkMacSystemFont,sans-serif;padding:24px}}
h1{{margin:0 0 4px 0;font-size:22px}}
p{{margin:4px 0 16px 0;color:#aaa;font-size:14px}}
img{{width:100%;max-width:1400px;display:block;margin:0 auto;border:1px solid #333}}
.donor{{margin-top:32px;display:flex;gap:12px;flex-wrap:wrap}}
.donor div{{flex:1;min-width:280px;background:#222;padding:12px;border:1px solid #333}}
.donor img{{background:#111}}
.donor h3{{margin:0 0 8px 0;font-size:13px;color:#f2c896;text-transform:uppercase;letter-spacing:1px}}
.donor p{{font-size:12px;margin:8px 0 0 0}}
</style></head><body>
<h1>Path A POC — White Gallery</h1>
<p>v1 (current production) on top · v2 (Path A, POC-grade synthetic donor) on bottom.</p>
<img src="/api/poc/path-a/comparison.jpg" alt="v1 vs v2 side-by-side">

<div class="donor">
  <div><h3>Synthesized donor frame</h3>
    <img src="/api/poc/path-a/donor.png" alt="donor frame">
    <p>RGBA, real wall-color sampled, 3-layer shadow baked in.</p></div>
  <div><h3>Mat mask</h3>
    <img src="/api/poc/path-a/mat-mask.png" alt="mat mask">
    <p>Where the user-selected mat color is painted.</p></div>
  <div><h3>Glass mask</h3>
    <img src="/api/poc/path-a/glass-mask.png" alt="glass mask">
    <p>Where the faint wall-patch reflection lands on the artwork.</p></div>
</div>
</body></html>"""

@app.get("/api/poc/path-a/comparison.jpg")
async def _poc_path_a_jpg():
    return FileResponse(_os.path.join(_POC_DIR, "v1_vs_v2_white-gallery.jpg"),
                        media_type="image/jpeg")

@app.get("/api/poc/path-a/donor.png")
async def _poc_donor():
    return FileResponse(_os.path.join(_POC_DIR, "white-gallery-v2", "donor_frame.png"),
                        media_type="image/png")

@app.get("/api/poc/path-a/mat-mask.png")
async def _poc_mat_mask():
    return FileResponse(_os.path.join(_POC_DIR, "white-gallery-v2", "mat_mask.png"),
                        media_type="image/png")

@app.get("/api/poc/path-a/glass-mask.png")
async def _poc_glass_mask():
    return FileResponse(_os.path.join(_POC_DIR, "white-gallery-v2", "glass_mask.png"),
                        media_type="image/png")


# Phase-1 evidence: expose /tmp/sig_matrix at /api/sig-evidence so the
# 36-cell validation matrix HTML + PNGs are reviewable from the public
# preview URL. Remove this mount once the feature ships.
import os as _os  # noqa: E402
from fastapi.staticfiles import StaticFiles  # noqa: E402
from fastapi.responses import FileResponse  # noqa: E402
_SIG_EVIDENCE_DIR = "/tmp/sig_matrix"
if _os.path.isdir(_SIG_EVIDENCE_DIR):
    app.mount(
        "/api/sig-evidence/files",
        StaticFiles(directory=_SIG_EVIDENCE_DIR),
        name="sig_evidence_files",
    )

@app.get("/api/sig-evidence/index.html")
async def sig_evidence_index():
    """Serve the validation matrix gallery."""
    p = "/tmp/sig_matrix.html"
    if not _os.path.isfile(p):
        from fastapi import HTTPException as _HE
        raise _HE(404, "Validation matrix not yet generated. Run python backend/tests/sig_validation_matrix.py")
    # Rewrite relative image paths to the mounted location so the
    # gallery works when served from /api/sig-evidence/index.html.
    with open(p) as f:
        html = f.read()
    html = html.replace('src="sig_matrix/', 'src="/api/sig-evidence/files/')
    html = html.replace('href="sig_matrix/', 'href="/api/sig-evidence/files/')
    from fastapi.responses import HTMLResponse as _HR
    return _HR(html)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(name)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)


@app.on_event("startup")
async def seed_catalogue_on_startup():
    """P3 — Seed the curated catalogue collections from the Python
    constants and warm the in-process read cache. Runs ONCE per
    process. Falls back gracefully to in-memory seed if Mongo is
    unreachable so the catalogue endpoints never serve empty arrays.
    """
    try:
        await catalogue.seed_and_load(
            db,
            frames_seed=FRAMES,
            mats_seed=MATS,
            sizes_seed=SIZE_PRESETS,
        )
    except Exception as exc:  # noqa: BLE001
        # Hard-fail isolation — even an unhandled error inside seed
        # cannot take down the app. catalogue.seed_and_load already
        # handles its own internal fallback; this is a final guard.
        logger.error("[startup] catalogue seed failed: %s", exc)

    # PHASE 1 — Premium Mockup Studio seed. Idempotent upsert.
    try:
        await seed_templates(db)
    except Exception as exc:  # noqa: BLE001
        logger.error("[startup] templates seed failed: %s", exc)


@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
