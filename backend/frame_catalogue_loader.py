"""
frame_catalogue_loader.py — Scalable Frame Catalogue v2
========================================================

Loads the curated frame catalogue from a category-driven JSON manifest tree.

╔══════════════════════════════════════════════════════════════════╗
║  PRODUCT RULE — SCALABLE FRAME CATALOGUE                         ║
║                                                                  ║
║  This loader is built to support 100+ frames now and 300+ later, ║
║  spread across many curated CATEGORIES, without code changes.    ║
║                                                                  ║
║  Adding a new frame  → drop assets + edit a JSON manifest.       ║
║  Adding a new category → drop a JSON file + edit categories.json.║
║  NO CODE TOUCH REQUIRED.                                         ║
║                                                                  ║
║  Existing 9 procedural frames continue to render byte-identically║
║  because their full renderConfig is preserved verbatim in JSON.  ║
╚══════════════════════════════════════════════════════════════════╝

Directory layout (source of truth):
  /app/backend/frames/
    ├── categories.json
    ├── manifests/
    │   ├── modern-gallery.json
    │   ├── traditional-gallery.json
    │   ├── ...
    └── assets/
        └── <frame-id>/
            ├── frame.png        (9-slice frame asset, transparent inner window)
            ├── thumbnail.png    (256×256 preview)
            └── corner.png       (optional 90° corner preview)

Frame schema (per entry):
  id                  — globally unique string slug
  name                — human display name
  tier                — free | pro | luxury | exclusive
  frameStyle          — archetype / style label
  colorFamily         — black | white | wood-warm | wood-dark | wood-pale | gold |
                        silver | bronze | champagne | cream | …
  colorHex            — primary hex
  mouldingWidth       — thin | medium | thick | gallery
  mouldingWidthPx     — numeric reference width
  thickness           — duplicate of mouldingWidth for UI semantics
  recommendedMat      — id of preferred mat preset
  recommendedArtworkType — list of suggested artwork types
  designerCollection  — designer / collection id (cross-cuts categories)
  releaseVersion      — semantic version string
  tags                — list of free-form tags (searchable)
  featured            — bool — promotes into the "Featured" rail
  popularityRank      — int, higher = more popular (curated initially,
                        telemetry-driven later)
  thumbnail           — relative asset path or external URL (null OK)
  renderEngine        — procedural | ninePatch | asset
  renderConfig        — engine-specific payload (legacy procedural fields
                        live in here for backward compatibility)
  addedAt             — ISO date (curatorial timeline)

The loader FLATTENS each entry into a legacy-compatible dict that the
existing `catalogue.seed_and_load(...)` Mongo seeder + the existing
`FramedPhoto` renderer can consume without changes.

Telemetry hook reserved (not enforced yet):
  popularityRank is curator-provided today. A future telemetry pass can
  re-rank by reading frame_recent.useCount aggregations.
"""
from __future__ import annotations

import json
import logging
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from pydantic import BaseModel, Field, ValidationError, field_validator

logger = logging.getLogger(__name__)


# ─────────────────────────────────────────────────────────────────────
#  PATHS
# ─────────────────────────────────────────────────────────────────────
FRAMES_ROOT: Path = Path(__file__).parent / "frames"
CATEGORIES_FILE: Path = FRAMES_ROOT / "categories.json"
MANIFESTS_DIR: Path = FRAMES_ROOT / "manifests"
ASSETS_DIR: Path = FRAMES_ROOT / "assets"


# ─────────────────────────────────────────────────────────────────────
#  PYDANTIC SCHEMA — guards every manifest edit
# ─────────────────────────────────────────────────────────────────────
ALLOWED_TIERS = {"free", "pro", "luxury", "exclusive"}
ALLOWED_THICKNESS = {"thin", "medium", "thick", "gallery"}
ALLOWED_ENGINES = {"procedural", "ninePatch", "asset"}
ALLOWED_STATUS = {"draft", "preview", "published"}
ALLOWED_PRIORITY = {"must-have", "nice-to-have", "future"}
ALLOWED_CLASSIFICATION = {"new-family", "new-sub-family", "variant"}
# Q7 / 2026-06-06 — frames are classified by the BREADTH of artwork they
# pair with. Specialist frames only fit a narrow artwork segment (e.g.
# heavy baroque silver → only classical oil portraits) and must NOT be
# recommended by default. General frames are the broadly-applicable
# defaults the editor surfaces first.
ALLOWED_SCOPE = {"general", "specialist"}


class CategoryEntry(BaseModel):
    id: str
    name: str
    displayOrder: int = 100
    blurb: Optional[str] = None
    icon: Optional[str] = None
    tier: str = "free"
    allowedArtworkTypes: List[str] = Field(default_factory=list)
    tags: List[str] = Field(default_factory=list)
    featured: bool = False

    @field_validator("tier")
    @classmethod
    def _tier_ok(cls, v: str) -> str:
        if v not in ALLOWED_TIERS:
            raise ValueError(f"tier '{v}' must be one of {sorted(ALLOWED_TIERS)}")
        return v


class CategoriesFile(BaseModel):
    version: int = 1
    categories: List[CategoryEntry]


class CollectionEntry(BaseModel):
    """A curatorial collection — cross-cuts categories. A frame's
    `collection` field references one CollectionEntry by id. Future
    additions (seasonal, artist-signature) drop in here without
    schema changes.
    """
    id: str
    name: str
    displayOrder: int = 100
    tagline: Optional[str] = None
    blurb: Optional[str] = None
    tier: str = "free"
    tags: List[str] = Field(default_factory=list)

    @field_validator("tier")
    @classmethod
    def _tier_ok(cls, v: str) -> str:
        if v not in ALLOWED_TIERS:
            raise ValueError(f"tier '{v}' must be one of {sorted(ALLOWED_TIERS)}")
        return v


class CollectionsFile(BaseModel):
    version: int = 1
    collections: List[CollectionEntry]


class FrameEntry(BaseModel):
    id: str
    name: str
    tier: str = "free"
    frameStyle: Optional[str] = None
    colorFamily: Optional[str] = None
    colorHex: Optional[str] = None
    mouldingWidth: Optional[str] = None
    mouldingWidthPx: Optional[float] = None
    thickness: Optional[str] = None
    recommendedMat: Optional[str] = None
    recommendedArtworkType: List[str] = Field(default_factory=list)
    designerCollection: Optional[str] = None
    releaseVersion: Optional[str] = "1.0"
    tags: List[str] = Field(default_factory=list)
    featured: bool = False
    popularityRank: int = 50
    thumbnail: Optional[str] = None
    renderEngine: str = "procedural"
    renderConfig: Dict[str, Any] = Field(default_factory=dict)
    addedAt: Optional[str] = None
    # ─── CURATION FIELDS (v2.1 — for the curation-first workflow) ─────
    # `status` controls visibility — only "published" frames surface in
    # the runtime API responses. "draft" / "preview" entries stay in
    # manifests as the curator's working set without polluting the
    # end-user Library. This lets us accept 50+ reference-only entries
    # today and progressively promote them to "published" as assets
    # land.
    status: str = "published"
    # Visual reference (Pinterest / Etsy / Creative Market / brand site)
    # captured during curation. Internal use only — never surfaced.
    referenceUrl: Optional[str] = None
    # Curation priority — drives the asset-procurement order.
    priority: Optional[str] = None
    # Single primary collection (most common). Cross-references
    # collections.json.
    collection: Optional[str] = None
    # Reserved for future N:M membership (seasonal × designer × theme).
    collectionsExtended: List[str] = Field(default_factory=list)
    # Curator's free-form notes — never surfaced. Helpful for
    # "near-duplicate of X" / "vendor: ABC frames" annotations.
    curatorNotes: Optional[str] = None
    # Q7 / 2026-06-06 — frame breadth classification. "general" frames
    # are surfaced as defaults; "specialist" frames are surfaced ONLY
    # for their compatible artwork segment (preventing visually
    # dominant frames from being over-recommended).
    collectionScope: Optional[str] = "general"
    # CATALOG GOVERNANCE / 2026-06-06 — when multiple frames pass all
    # quality gates and are scope-eligible, the recommender breaks ties
    # by `recommendationWeight` (0.0 → 1.0). Curator-assigned.
    #
    # Rule of thumb (NOT enforced — curator judgement):
    #   • General frames    : any weight 0.0–1.0
    #   • Specialist frames : usually below 0.50
    #
    # Default sort order:
    #   1. quality-gate pass
    #   2. collectionScope eligibility (artwork tags vs frame tags)
    #   3. recommendationWeight DESC
    #
    # Goal: prevent rare specialist frames from dominating suggestions
    # even when technically eligible. The best frame is the one most
    # likely to help the artwork succeed.
    recommendationWeight: float = 0.5
    # ─── DISTINCTIVENESS RUBRIC (v2.2 — variety-first directive) ──────
    # `frameFamily` groups frames across categories by their VISUAL
    # archetype (e.g. "walnut", "scandinavian-oak", "ornate-gilt"). A
    # family typically contains 1–5 distinct sub-families. Used by the
    # curator console to surface "too-similar" candidates and enforce
    # the distinctiveness threshold.
    frameFamily: Optional[str] = None
    # `classification` records the curator's verdict on the
    # distinctiveness of this entry relative to the existing catalogue:
    #   • new-family       — first entry of its archetype
    #   • new-sub-family   — meaningful expansion of an existing family
    #                        (different size / mat / corner geometry /
    #                        finish that materially changes the artist's
    #                        presentation choice)
    #   • variant          — minor cosmetic shift — DO NOT promote unless
    #                        artist-survey demand is documented
    # The rule "50 truly distinct > 150 minor variations" is enforced
    # by reviewing this field at promotion time.
    classification: Optional[str] = None

    @field_validator("classification")
    @classmethod
    def _classification_ok(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return v
        if v not in ALLOWED_CLASSIFICATION:
            raise ValueError(
                f"classification '{v}' must be one of {sorted(ALLOWED_CLASSIFICATION)}"
            )
        return v

    @field_validator("collectionScope")
    @classmethod
    def _scope_ok(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return v
        if v not in ALLOWED_SCOPE:
            raise ValueError(
                f"collectionScope '{v}' must be one of {sorted(ALLOWED_SCOPE)}"
            )
        return v

    @field_validator("recommendationWeight")
    @classmethod
    def _weight_ok(cls, v: float) -> float:
        # Permissive bounds — clamp at the edges. A manifest authoring
        # error (e.g. 1.5 or -0.2) should not crash the loader.
        if v < 0.0:
            return 0.0
        if v > 1.0:
            return 1.0
        return float(v)

    @field_validator("tier")
    @classmethod
    def _tier_ok(cls, v: str) -> str:
        if v not in ALLOWED_TIERS:
            raise ValueError(f"tier '{v}' must be one of {sorted(ALLOWED_TIERS)}")
        return v

    @field_validator("thickness", "mouldingWidth")
    @classmethod
    def _thickness_ok(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return v
        if v not in ALLOWED_THICKNESS:
            raise ValueError(
                f"thickness '{v}' must be one of {sorted(ALLOWED_THICKNESS)}"
            )
        return v

    @field_validator("renderEngine")
    @classmethod
    def _engine_ok(cls, v: str) -> str:
        if v not in ALLOWED_ENGINES:
            raise ValueError(
                f"renderEngine '{v}' must be one of {sorted(ALLOWED_ENGINES)}"
            )
        return v

    @field_validator("status")
    @classmethod
    def _status_ok(cls, v: str) -> str:
        if v not in ALLOWED_STATUS:
            raise ValueError(
                f"status '{v}' must be one of {sorted(ALLOWED_STATUS)}"
            )
        return v

    @field_validator("priority")
    @classmethod
    def _priority_ok(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return v
        if v not in ALLOWED_PRIORITY:
            raise ValueError(
                f"priority '{v}' must be one of {sorted(ALLOWED_PRIORITY)}"
            )
        return v


class ManifestFile(BaseModel):
    version: int = 1
    category: str
    frames: List[FrameEntry] = Field(default_factory=list)


# ─────────────────────────────────────────────────────────────────────
#  LEGACY FLATTENING
#
#  The existing FramedPhoto renderer and Mongo seed both expect a flat
#  dict shape (the original FRAMES dict). We preserve byte-identical
#  output by inlining renderConfig onto the top level and adding the
#  new metadata fields alongside.
#
#  isPremium is derived from tier: any non-"free" frame is premium.
# ─────────────────────────────────────────────────────────────────────
_LEGACY_DEFAULTS: Dict[str, Any] = {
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
    "collection": "universal",
    "profile": "flat",
    "linerColor": None,
    "linerWidth": 0,
    "material": None,
    "archetype": None,
    "profileDepth": "medium",
    "materialTint": None,
    "outerRadius": 0,
    "floatGap": 0,
}


def _flatten(entry: FrameEntry, category_id: str) -> Dict[str, Any]:
    """Flatten a manifest entry into the legacy FRAMES dict shape used
    by the Mongo seed + the existing renderer. Adds the new v2 metadata
    fields at the top level so the frontend / search endpoints can read
    them without poking into renderConfig.
    """
    flat: Dict[str, Any] = dict(_LEGACY_DEFAULTS)

    # 1) Pull all renderConfig keys to the top — preserves legacy shape.
    flat.update(entry.renderConfig or {})

    # 2) Override category + identity + tags from the entry / category.
    #    Legacy `category` is the FRONTEND chip label ("Modern" / "Wood"
    #    / "Heritage"). It's preserved verbatim if present in
    #    renderConfig; otherwise we derive a sensible fallback from the
    #    new categoryId.
    flat.setdefault("category", flat.get("category") or _legacy_category_label(category_id))
    flat["id"] = entry.id
    flat["name"] = entry.name
    flat["tags"] = list(set(list(flat.get("tags") or []) + list(entry.tags or [])))
    flat["isPremium"] = entry.tier != "free"

    # 3) New v2 metadata — additive, optional on the frontend.
    flat["categoryId"] = category_id
    flat["tier"] = entry.tier
    flat["frameStyle"] = entry.frameStyle
    flat["colorFamily"] = entry.colorFamily
    flat["colorHex"] = entry.colorHex
    flat["mouldingWidth"] = entry.mouldingWidth
    flat["mouldingWidthPx"] = entry.mouldingWidthPx
    flat["thickness"] = entry.thickness or entry.mouldingWidth
    flat["recommendedMat"] = entry.recommendedMat
    flat["recommendedArtworkType"] = entry.recommendedArtworkType
    flat["designerCollection"] = entry.designerCollection
    flat["releaseVersion"] = entry.releaseVersion
    flat["featured"] = entry.featured
    flat["popularityRank"] = entry.popularityRank
    flat["thumbnail"] = entry.thumbnail
    flat["renderEngine"] = entry.renderEngine
    flat["addedAt"] = entry.addedAt
    # Curation fields propagated for admin tooling. The runtime
    # filter in `load_frame_entries` keeps draft/preview out of the
    # public API; published entries carry their status="published"
    # forward verbatim for completeness.
    flat["status"] = entry.status
    flat["referenceUrl"] = entry.referenceUrl
    flat["priority"] = entry.priority
    flat["collection"] = entry.collection
    flat["collectionsExtended"] = entry.collectionsExtended
    flat["curatorNotes"] = entry.curatorNotes
    flat["frameFamily"] = entry.frameFamily
    flat["classification"] = entry.classification
    flat["collectionScope"] = entry.collectionScope or "general"
    flat["recommendationWeight"] = entry.recommendationWeight

    return flat


def _legacy_category_label(category_id: str) -> str:
    """Map a v2 category slug to the legacy chip label so FramedPhoto's
    renderer + the existing catalogue endpoint stay backward compatible.
    """
    mapping = {
        # v4 — Frame Catalog Expansion (2026-06-07).
        # 8 active categories + luxury-collector draft track.
        "gallery-collection": "Modern",
        "scandinavian-collection": "Wood",
        "walnut-collection": "Wood",
        "metal-collection": "Modern",
        "photo-collection": "Modern",
        "kids-collection": "Modern",
        "acrylic-modern": "Modern",
        "color-collection": "Modern",
        # v3 — Frame Catalog Reset (2026-06-07).
        # Maps each v3 category slug to a legacy chip label so that
        # existing FramedPhoto rendering and any older clients still
        # consume a sensible string. Legacy labels intentionally stay
        # restricted to the historic vocabulary (Modern / Wood /
        # Heritage) — the new category metadata flows through
        # `categoryId` instead.
        "popular-gallery": "Modern",
        "oil-painting": "Heritage",
        "watercolor": "Heritage",
        "photography": "Modern",
        "scandinavian": "Wood",
        "modern-minimal": "Modern",
        "metal-collection": "Modern",
        "kids-nursery": "Modern",
        "creative-contemporary": "Modern",
        "luxury-collector": "Heritage",
        # v2 legacy categories kept for any orphan manifests still in
        # the working tree until they are fully migrated.
        "modern-gallery": "Modern",
        "minimal-black": "Modern",
        "contemporary-metal": "Modern",
        "shadowbox": "Modern",
        "floating-frame": "Modern",
        "natural-wood": "Wood",
        "mahogany-wood": "Wood",
        "traditional-gallery": "Heritage",
        "museum": "Heritage",
        "ornate-classical": "Heritage",
        "collector-gold": "Heritage",
        "silver-champagne": "Heritage",
        "watercolor-society": "Heritage",
        "exhibition-frames": "Heritage",
        "luxury-frames": "Heritage",
    }
    return mapping.get(category_id, "Modern")


# ─────────────────────────────────────────────────────────────────────
#  LOAD
# ─────────────────────────────────────────────────────────────────────
def _safe_read_json(path: Path) -> Optional[dict]:
    try:
        with path.open("r", encoding="utf-8") as fh:
            return json.load(fh)
    except FileNotFoundError:
        logger.warning("[frames] manifest missing: %s", path)
        return None
    except json.JSONDecodeError as exc:
        logger.error("[frames] manifest invalid JSON %s: %s", path, exc)
        return None


def load_categories() -> List[Dict[str, Any]]:
    """Load and validate the categories file. Returns a list of plain
    dicts sorted by displayOrder. Returns [] (and logs) on failure —
    the app stays alive with whatever frames load.
    """
    raw = _safe_read_json(CATEGORIES_FILE)
    if raw is None:
        return []
    try:
        model = CategoriesFile.model_validate(raw)
    except ValidationError as exc:
        logger.error("[frames] categories.json validation failed: %s", exc)
        return []
    cats = [c.model_dump() for c in model.categories]
    cats.sort(key=lambda c: (c.get("displayOrder", 100), c.get("id", "")))
    return cats


# Path to the collections registry. Collections are CROSS-CUTTING groups
# (curatorial / marketing / seasonal) and live alongside categories.
COLLECTIONS_FILE: Path = FRAMES_ROOT / "collections.json"


def load_collections() -> List[Dict[str, Any]]:
    """Load and validate collections.json. Same graceful-fallback
    semantics as load_categories(). Returns plain dicts sorted by
    displayOrder.
    """
    raw = _safe_read_json(COLLECTIONS_FILE)
    if raw is None:
        return []
    try:
        model = CollectionsFile.model_validate(raw)
    except ValidationError as exc:
        logger.error("[frames] collections.json validation failed: %s", exc)
        return []
    cols = [c.model_dump() for c in model.collections]
    cols.sort(key=lambda c: (c.get("displayOrder", 100), c.get("id", "")))
    return cols


def load_frame_entries(include_drafts: bool = False) -> Tuple[List[Dict[str, Any]], List[str]]:
    """Walk every manifest in `MANIFESTS_DIR`, validate, deduplicate
    by `id`, and return (flat_legacy_frames_list, list_of_warning_lines).

    The order is stable across runs:
      1) Sort manifests by category displayOrder then file name
      2) Inside each manifest, sort by popularityRank desc then id

    Duplicates (same id in two different manifests) trigger a warning
    and the LATER occurrence is skipped — first-write-wins.
    """
    warnings: List[str] = []
    categories = load_categories()
    category_order = {c["id"]: c.get("displayOrder", 100) for c in categories}

    if not MANIFESTS_DIR.is_dir():
        warnings.append(f"manifests dir missing: {MANIFESTS_DIR}")
        return [], warnings

    manifest_files = sorted(
        MANIFESTS_DIR.glob("*.json"),
        key=lambda p: (
            category_order.get(p.stem, 9_999),
            p.stem,
        ),
    )

    seen_ids: set[str] = set()
    flat_frames: List[Dict[str, Any]] = []

    for path in manifest_files:
        raw = _safe_read_json(path)
        if raw is None:
            continue
        try:
            manifest = ManifestFile.model_validate(raw)
        except ValidationError as exc:
            warnings.append(f"manifest validation failed for {path.name}: {exc}")
            logger.error("[frames] manifest validation failed for %s: %s", path.name, exc)
            continue

        # Entries inside one manifest sorted by popularityRank desc,
        # so the more popular frames surface first per category.
        entries = sorted(
            manifest.frames,
            key=lambda e: (-e.popularityRank, e.id),
        )

        for entry in entries:
            if entry.id in seen_ids:
                warnings.append(
                    f"duplicate frame id '{entry.id}' in {path.name} — skipped"
                )
                logger.warning(
                    "[frames] duplicate id '%s' in %s — skipped", entry.id, path.name,
                )
                continue
            # ── DRAFT FILTER ──────────────────────────────────────
            # Only published entries reach the runtime catalogue. The
            # curation workflow records draft / preview entries in the
            # manifests for the curator's working set but they must
            # NOT surface in the Library, search, popular, or recent
            # endpoints. include_drafts=True exposes everything for
            # curation tooling.
            if not include_drafts and entry.status != "published":
                continue
            seen_ids.add(entry.id)
            flat_frames.append(_flatten(entry, manifest.category))

    return flat_frames, warnings


def load_frames_for_seed() -> List[Dict[str, Any]]:
    """Public entry point invoked from server.py at startup. Returns
    the FRAMES seed list in legacy-compatible shape so `catalogue.py`
    can plug it into the existing Mongo seed pipeline without changes.
    Filters out draft / preview entries.
    """
    frames, warnings = load_frame_entries(include_drafts=False)
    for w in warnings:
        logger.warning("[frames] %s", w)
    logger.info(
        "[frames] catalogue loaded — %d frames across %d manifests",
        len(frames),
        len(list(MANIFESTS_DIR.glob("*.json"))) if MANIFESTS_DIR.is_dir() else 0,
    )
    return frames


def load_curation_entries() -> List[Dict[str, Any]]:
    """Curator-facing read of the manifest tree — INCLUDES drafts and
    previews. Used by the curation admin endpoints so the curator can
    inspect the working set, draft assignments, and priority rankings.
    Never surfaced to end users.
    """
    frames, _ = load_frame_entries(include_drafts=True)
    return frames


# ─────────────────────────────────────────────────────────────────────
#  ASSET RESOLUTION
# ─────────────────────────────────────────────────────────────────────
def resolve_asset_path(frame_id: str, filename: str) -> Optional[Path]:
    """Return the on-disk path for a frame asset file. Returns None if
    the path resolves outside the assets directory (path-traversal
    guard) or the file does not exist.
    """
    if "/" in filename or "\\" in filename or ".." in filename:
        return None
    target = (ASSETS_DIR / frame_id / filename).resolve()
    if not str(target).startswith(str(ASSETS_DIR.resolve())):
        return None
    if not target.is_file():
        return None
    return target
