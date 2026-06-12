"""Phase 1 — Premium Mockup Studio (templated-canvas-v1)

Serves curated, high-resolution room mockup templates with pre-baked
frames and lighting. The frontend uses these manifests with Skia to
apply a 4-point perspective warp of the user's artwork into the
frame opening polygon.

Design notes:
  * Mongo collection: `mockup_templates`
  * Seeded on startup (idempotent upsert by id).
  * Wire shape matches the JSON manifest the curator/annotator emits,
    so adding more templates is a pure-data operation.

This module is intentionally small and self-contained so the legacy
procedural surface (server.py) stays untouched.
"""
from __future__ import annotations

import logging
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, HTTPException
from motor.motor_asyncio import AsyncIOMotorDatabase
from pydantic import BaseModel, Field

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api", tags=["templates"])


# ─── Models ─────────────────────────────────────────────────────────
class FrameOpening(BaseModel):
    topLeft: List[float] = Field(..., min_length=2, max_length=2)
    topRight: List[float] = Field(..., min_length=2, max_length=2)
    bottomRight: List[float] = Field(..., min_length=2, max_length=2)
    bottomLeft: List[float] = Field(..., min_length=2, max_length=2)


class MockupTemplate(BaseModel):
    id: str
    name: str
    style: str = "modern"
    imageUrl: str
    imageWidth: int
    imageHeight: int
    frameOpening: FrameOpening
    matColorRecommended: Optional[str] = None
    matColorRecommendedName: Optional[str] = None
    # Curator-friendly extras (optional, future-proof):
    aspectHint: Optional[str] = None   # "portrait" | "landscape" | "square"
    thumbnailUrl: Optional[str] = None
    isFreemium: bool = True
    sortWeight: int = 100


# ─── Seed data ──────────────────────────────────────────────────────
# Phase 1 launch template per the user's validated annotator output
# (Message 530 / 536). The actual high-res JPG asset will be swapped
# in once the user uploads it; for now we point at a reliable hosted
# placeholder so the renderer pipeline can be exercised end-to-end.
DAMASK_WALLPAPER_TEMPLATE: Dict[str, Any] = {
    "id": "3d-interior-with-blank-picture-hanging-damask-wallpaper",
    "name": "Damask Wallpaper Interior",
    "style": "modern",
    # Placeholder: a known-reachable interior photo from Unsplash
    # (the same CDN used by the legacy SCENES catalogue, so it's
    # already cleared by the preview proxy). The annotator coordinates
    # are sized for 6000x5000; we render at-scale so the warp still
    # lands inside the placeholder's bounds. Will be swapped for the
    # real Damask asset once the user uploads it.
    "imageUrl": (
        "https://images.unsplash.com/photo-1616137466211-f939a420be84"
        "?w=2400&q=85&auto=format&fit=crop"
    ),
    "imageWidth": 6000,
    "imageHeight": 5000,
    "frameOpening": {
        "topLeft": [2009, 716],
        "topRight": [3900, 716],
        "bottomRight": [3995, 3410],
        "bottomLeft": [2045, 3447],
    },
    "matColorRecommended": "#F4EFE6",
    "matColorRecommendedName": "Warm Cream",
    "aspectHint": "portrait",
    "isFreemium": True,
    "sortWeight": 100,
}

SEED_TEMPLATES: List[Dict[str, Any]] = [DAMASK_WALLPAPER_TEMPLATE]


# ─── Seed routine ───────────────────────────────────────────────────
async def seed_templates(db: AsyncIOMotorDatabase) -> None:
    """Idempotent upsert of seed templates. Safe to call on every boot.

    Uses $setOnInsert for curator-tunable fields (sortWeight, isFreemium)
    so manual edits in Mongo survive subsequent boots, while frame
    geometry / image URL / mat recommendation are always rewritten so
    the canonical engineering values win.
    """
    coll = db["mockup_templates"]
    for tpl in SEED_TEMPLATES:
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
                },
                "$setOnInsert": {
                    "id": tpl["id"],
                    "isFreemium": tpl.get("isFreemium", True),
                    "sortWeight": tpl.get("sortWeight", 100),
                },
            },
            upsert=True,
        )
    logger.info("[templates] seeded %d template(s)", len(SEED_TEMPLATES))


# ─── Routes ─────────────────────────────────────────────────────────
def build_router(db: AsyncIOMotorDatabase) -> APIRouter:
    """Factory so we can bind the db handle without globals."""

    @router.get("/templates")
    async def list_templates() -> Dict[str, Any]:
        """Return the curated mockup template catalogue.

        Sorted by sortWeight asc, then id asc, so curator ranking is
        stable across page loads. Falls through to the in-memory seed
        if Mongo somehow returns nothing (graceful degradation).
        """
        cursor = db["mockup_templates"].find({}, {"_id": 0}).sort(
            [("sortWeight", 1), ("id", 1)]
        )
        items = await cursor.to_list(length=200)
        if not items:
            items = SEED_TEMPLATES[:]
        return {"templates": items, "total": len(items)}

    @router.get("/templates/{template_id}")
    async def get_template(template_id: str) -> Dict[str, Any]:
        doc = await db["mockup_templates"].find_one(
            {"id": template_id}, {"_id": 0}
        )
        if not doc:
            # Fallback to in-memory seed (lets the route work even if
            # the seed somehow hasn't run yet, e.g. test environments).
            doc = next(
                (t for t in SEED_TEMPLATES if t["id"] == template_id),
                None,
            )
        if not doc:
            raise HTTPException(404, f"template {template_id} not found")
        return doc

    return router
