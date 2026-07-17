"""Phase 1 — Premium Mockup Studio (templated-canvas-v1)

Serves curated, high-resolution room mockup templates with pre-baked
frames and lighting. The frontend uses these manifests with Skia to
apply a 4-point perspective warp of the user's artwork into the
frame opening polygon.

Design notes:
  * Mongo collection: `mockup_templates`
  * Seeded on startup (idempotent upsert by id).
  * Manifest source of truth lives on disk under `templates/manifests/`
    — one JSON file per template. Adding a new template is a pure
    data operation; no Python edits required. See
    `/app/backend/templates/README.md` for the curator workflow.

This module is intentionally small and self-contained so the legacy
procedural surface (server.py) stays untouched.
"""
from __future__ import annotations

import json
import logging
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, HTTPException
from motor.motor_asyncio import AsyncIOMotorDatabase
from pydantic import BaseModel, Field, ValidationError

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api", tags=["templates"])

# Manifest tree location — all template JSONs live here; the seeder
# scans every *.json on boot. New templates → drop a file, restart,
# done.
MANIFEST_DIR = Path(__file__).parent / "templates" / "manifests"


# ─── Models ─────────────────────────────────────────────────────
class FrameOpening(BaseModel):
    topLeft: List[float] = Field(..., min_length=2, max_length=2)
    topRight: List[float] = Field(..., min_length=2, max_length=2)
    bottomRight: List[float] = Field(..., min_length=2, max_length=2)
    bottomLeft: List[float] = Field(..., min_length=2, max_length=2)


class MockupTemplate(BaseModel):
    """
    Backend Pydantic model for a mockup room template.

    Sprint 2026-07-05-v — explicit 3-Layer Asset Stack:
      • Layer 1 (Base) — `imageUrl` is the photographic
        background (room/wall). Kept under the historical
        field name for backwards compatibility with the 30
        deployed manifests; the API also exposes a
        `backgroundImage` alias in the serialized response
        so newer clients can consume the semantic name.
      • Layer 2 (Middle) — the user's uploaded artwork,
        placed inside the `frameOpening` quad by the client.
      • Layer 3 (Top, optional) — `frameOverlayImage`, a
        transparent PNG featuring ONLY the photographic
        frame borders, bevel highlights, and glass glare
        reflections. Rendered by the client with default
        srcOver alpha compositing exactly over the artwork
        rect, replacing the procedural vector moulding.
    """

    id: str
    name: str
    style: str = "modern"
    imageUrl: str
    imageWidth: int
    imageHeight: int
    # Sprint 2026-07-05-v — Layer 3 asset URL (optional).
    # When present, the client draws this transparent PNG on
    # top of the artwork with `srcOver` alpha compositing.
    # `None` means no photographic overlay; the client falls
    # back to its procedural vector moulding.
    frameOverlayImage: Optional[str] = None
    frameOpening: FrameOpening
    matColorRecommended: Optional[str] = None
    matColorRecommendedName: Optional[str] = None
    # Curator-friendly extras (optional, future-proof):
    aspectHint: Optional[str] = None   # "portrait" | "landscape" | "square"
    thumbnailUrl: Optional[str] = None
    isFreemium: bool = True
    isPremium: bool = False
    # Roadmap §1 — Mockup Studio room categories:
    # "exhibition-gallery" | "residential-living" |
    # "luxury-commercial" | "textured-walls"
    category: Optional[str] = None
    sortWeight: int = 100
    # Authoritative — manifest curator controls frameless
    # behaviour explicitly; default false matches the
    # pre-flag rendering pipeline so untouched templates
    # don't change.
    isFramelessTemplate: bool = False
    # Sprint 2026-07-08 — UI-constraint flag.
    #
    # Set to `true` on any template whose ROOM image already
    # contains a photographed picture frame (wooden/metal/etc.)
    # baked into the pixels. Distinct from `isFramelessTemplate`
    # (which drives the *render pipeline* to composite artwork
    # into a locked donor opening); this flag drives *UI
    # constraints* in the studio:
    #
    #   • The Scale slider is hidden/disabled — you cannot
    #     independently shrink a pixel that lives inside the
    #     background bitmap.
    #   • The Frame Panel is locked to "No Frame" — overlaying
    #     a procedural moulding on top of a photographed one
    #     produces the double-frame visual split reported in
    #     `image_5.png` (sprint 2026-07-08).
    #
    # Frameless-donor templates SHOULD also set this flag, but
    # the studio derives the constraint as a boolean OR of the
    # two flags so legacy manifests keep working untouched.
    hasBakedFrame: bool = False
    # Sprint 2026-07-05 — per-template blend mode override.
    # Defaults to unset (None) → renderer applies its baseline
    # `BlendMode.Multiply` on the artwork Image so the donor
    # room's baked lighting + mat rebate shadows pass through
    # for photorealistic depth. Curator can set this to
    # 'srcOver' on templates whose donor asset already ships a
    # baked flat mat (multiply would double-darken and mute the
    # user's print). 'multiply' is accepted explicitly for
    # documentation clarity even though it matches the default.
    blendModeOverride: Optional[str] = Field(
        default=None,
        pattern="^(srcOver|multiply)$",
        description=(
            "Optional artwork blend mode override — `srcOver` disables "
            "the default multiply blend on assets where the donor image "
            "already bakes in flat mat lighting."
        ),
    )
    # Sprint 2026-07-16-c — LOCKED SAFE PADDING (per user
    # directive, replaces the dynamic aspect-fit engine).
    #
    # Curator-authored uniform mat-padding ratios per template,
    # expressed as fractions of `min(openingW, openingH)` on
    # each SIDE of the frame opening. CSS-style ordering:
    #
    #   [top, right, bottom, left]
    #
    # Default = [0.08, 0.08, 0.08, 0.08]  — matches the
    # historical `MAT_PADDING_FRAC = 0.08` constant so any
    # template that OMITS this field renders identically to the
    # pre-flag pipeline.
    #
    # Per-template overrides let the curator visually tune wide
    # / low-ceiling / gallery templates so that a landscape
    # artwork placed in a portrait opening still shows even mat
    # dimensions across all 4 sides without letterboxing.
    #
    # Validation: array of exactly 4 non-negative floats.
    paddingRatio: Optional[List[float]] = Field(
        default=None,
        min_length=4,
        max_length=4,
        description=(
            "Per-template locked mat padding as fractions of "
            "min(openingW, openingH). Format: [top, right, "
            "bottom, left]. Omit for the default 0.08 uniform "
            "padding."
        ),
    )
    # Sprint 2026-07-16-g — HARD MANIFEST OVERRIDE.
    #
    # When set, the frontend layout engine ABANDONS its dynamic
    # scaling pipeline (aspect-fit, max-mat cap) entirely for
    # this template and applies a rigid uniform mat padding on
    # all 4 sides equal to `overrideMatPadding × min(openingW,
    # openingH)`. Skia `fit="cover"` fills the resulting artRect
    # with the user's artwork, centre-cropping the mismatch
    # axis by the minimum symmetric amount.
    #
    # This is the escape hatch curators reach for when a
    # specific template's dynamic layout still drifts after
    # `paddingRatio` tuning. It's a "no math, just a number"
    # switch — expressed as a fraction (e.g. 0.12 = 12 % mat on
    # all four sides).
    #
    # Validation: single non-negative float (0 → 0.49 inclusive)
    # or None to fall through to the dynamic pipeline.
    overrideMatPadding: Optional[float] = Field(
        default=None,
        ge=0.0,
        le=0.49,
        description=(
            "Hard manifest override — a single fraction of "
            "min(openingW, openingH) applied uniformly on all "
            "4 mat sides. Bypasses the dynamic aspect-fit + "
            "max-mat-cap pipeline entirely. Omit to keep the "
            "dynamic layout engine active."
        ),
    )


# ─── Manifest loader ────────────────────────────────────────────
# Curator-private fields (start with _) are stripped before
# validation so the JSON files can carry annotation notes / version
# stamps without polluting the public API surface.
_CURATOR_PRIVATE_PREFIX = "_"


def _strip_private(d: Dict[str, Any]) -> Dict[str, Any]:
    return {k: v for k, v in d.items() if not k.startswith(_CURATOR_PRIVATE_PREFIX)}


def load_manifests() -> List[Dict[str, Any]]:
    """Scan MANIFEST_DIR for *.json template files, validate each,
    and return the list of canonical dicts. Invalid manifests are
    logged + skipped so a bad file can never crash the API.

    The returned dicts are pydantic-validated → safe to upsert into
    Mongo or return verbatim to the wire.
    """
    if not MANIFEST_DIR.is_dir():
        logger.warning("[templates] manifest dir missing: %s", MANIFEST_DIR)
        return []
    out: List[Dict[str, Any]] = []
    for path in sorted(MANIFEST_DIR.glob("*.json")):
        try:
            raw = json.loads(path.read_text())
        except Exception as exc:
            logger.error("[templates] %s: invalid JSON — %s", path.name, exc)
            continue
        try:
            tpl = MockupTemplate(**_strip_private(raw))
        except ValidationError as exc:
            logger.error(
                "[templates] %s: schema validation failed — %s",
                path.name, exc.errors()[:3],
            )
            continue
        # Filename ↔ id sanity check — guards against renames that
        # would otherwise silently shadow an existing template.
        expected_id = path.stem
        if tpl.id != expected_id:
            logger.warning(
                "[templates] %s: filename id %r ≠ manifest id %r — using manifest id",
                path.name, expected_id, tpl.id,
            )
        out.append(tpl.model_dump())
    return out


# ─── Seed routine ───────────────────────────────────────────────
async def seed_templates(db: AsyncIOMotorDatabase) -> None:
    """Idempotent upsert of every manifest on disk. Safe to call on
    every boot.

    Uses `$set` for engineering-canonical fields (URL, geometry, mat
    recommendation) so the latest curated values always win on
    reload. Uses `$setOnInsert` for curator-tunable fields
    (sortWeight, isFreemium) so manual Mongo edits survive subsequent
    boots.
    """
    coll = db["mockup_templates"]
    manifests = load_manifests()
    if not manifests:
        logger.warning("[templates] no manifests found — collection left untouched")
        return
    for tpl in manifests:
        await coll.update_one(
            {"id": tpl["id"]},
            {
                "$set": {
                    "name": tpl["name"],
                    "style": tpl["style"],
                    "imageUrl": tpl["imageUrl"],
                    "imageWidth": tpl["imageWidth"],
                    "imageHeight": tpl["imageHeight"],
                    "frameOpening": tpl["frameOpening"],
                    "matColorRecommended": tpl.get("matColorRecommended"),
                    "matColorRecommendedName": tpl.get("matColorRecommendedName"),
                    "aspectHint": tpl.get("aspectHint"),
                    "thumbnailUrl": tpl.get("thumbnailUrl"),
                    "category": tpl.get("category"),
                    "isPremium": tpl.get("isPremium", False),
                    # Authoritative: manifest wins for isFreemium on every
                    # reboot so the curator can flip free↔premium by
                    # editing JSON. Moved out of $setOnInsert (was sticky).
                    "isFreemium": tpl.get("isFreemium", True),
                    # Authoritative ordering — manifest wins on every reboot.
                    "sortWeight": tpl.get("sortWeight", 100),
                    # Authoritative — manifest curator controls frameless
                    # behaviour explicitly; default false matches the
                    # pre-flag rendering pipeline so untouched templates
                    # don't change.
                    "isFramelessTemplate": tpl.get("isFramelessTemplate", False),
                    # Sprint 2026-07-08 — UI-constraint flag (see
                    # MockupTemplate docstring). Manifest wins on
                    # every reboot so curators can flip constraint
                    # state without re-deploying the frontend.
                    "hasBakedFrame": tpl.get("hasBakedFrame", False),
                    # Sprint 2026-07-05-v — Layer 3 asset URL for
                    # 3-Layer Asset Stack (see MockupTemplate
                    # docstring). Curator-authoritative — omitted
                    # or null on templates that still use the
                    # procedural vector moulding.
                    "frameOverlayImage": tpl.get("frameOverlayImage"),
                    # Sprint 2026-07-05 — authoritative per-template
                    # blend mode override. Manifest wins on every
                    # reboot so curators can flip the artwork
                    # compositing behaviour without re-deploying
                    # the frontend.
                    "blendModeOverride": tpl.get("blendModeOverride"),
                    # Sprint 2026-07-16-c — LOCKED SAFE PADDING.
                    # Per-template mat padding fractions
                    # [top, right, bottom, left] as fractions of
                    # min(openingW, openingH). Manifest wins so
                    # curators can tune templates individually.
                    "paddingRatio": tpl.get("paddingRatio"),
                    # Sprint 2026-07-16-g — HARD MANIFEST OVERRIDE.
                    # Single fraction that bypasses the dynamic
                    # aspect-fit + max-mat cap engine for
                    # templates where a static number just works
                    # better than the math.
                    "overrideMatPadding": tpl.get("overrideMatPadding"),
                },
                "$setOnInsert": {
                    "id": tpl["id"],
                },
            },
            upsert=True,
        )
    logger.info("[templates] seeded %d template(s)", len(manifests))


def _project_layer_stack(doc: Dict[str, Any]) -> Dict[str, Any]:
    """Sprint 2026-07-05-v — expose the 3-Layer Asset Stack semantics.

    Adds a `backgroundImage` alias field mirroring the historical
    `imageUrl` so newer clients can consume the explicit
    3-layer contract without a breaking rename. `imageUrl` is
    still present for backwards compatibility with all deployed
    clients + the 30 seeded manifests.
    """
    if doc is None:
        return doc
    if "imageUrl" in doc and "backgroundImage" not in doc:
        doc["backgroundImage"] = doc["imageUrl"]
    if "frameOverlayImage" not in doc:
        doc["frameOverlayImage"] = None
    return doc


# ─── Routes ─────────────────────────────────────────────────────
def build_router(db: AsyncIOMotorDatabase) -> APIRouter:
    """Factory so we can bind the db handle without globals."""

    @router.get("/templates")
    async def list_templates() -> Dict[str, Any]:
        """Return the curated mockup template catalogue.

        Sorted by sortWeight asc, then id asc, so curator ranking is
        stable across page loads. Falls through to a fresh disk-scan
        if Mongo somehow returns nothing (graceful degradation in
        misconfigured test environments).
        """
        cursor = db["mockup_templates"].find({}, {"_id": 0}).sort(
            [("sortWeight", 1), ("id", 1)]
        )
        items = await cursor.to_list(length=200)
        if not items:
            items = load_manifests()
        items = [_project_layer_stack(t) for t in items]
        return {"templates": items, "total": len(items)}

    @router.get("/templates/{template_id}")
    async def get_template(template_id: str) -> Dict[str, Any]:
        doc = await db["mockup_templates"].find_one(
            {"id": template_id}, {"_id": 0}
        )
        if not doc:
            # Fallback to disk scan (lets the route work even if the
            # seed somehow hasn't run yet, e.g. test environments).
            doc = next(
                (t for t in load_manifests() if t["id"] == template_id),
                None,
            )
        if not doc:
            raise HTTPException(404, f"template {template_id} not found")
        return _project_layer_stack(doc)

    return router
