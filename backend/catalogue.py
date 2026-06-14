"""
catalogue.py — P3 MongoDB Migration

Curated-catalogue infrastructure for FRAMES / MATS / SIZES.

╔══════════════════════════════════════════════════════════════════╗
║  PRODUCT RULE — CURATED CATALOGUE PHILOSOPHY                     ║
║                                                                  ║
║  This module is INFRASTRUCTURE STABILIZATION, not a featurization║
║  pivot. The Python seed (in server.py) remains the canonical     ║
║  source of truth for what frames / mats / sizes exist. MongoDB   ║
║  becomes the runtime catalogue STORE so we can:                  ║
║                                                                  ║
║    • Deactivate / reorder items via DB without a code deploy     ║
║    • Persist curated metadata (orderingWeight, activeFlag, tone) ║
║    • Migrate toward a single shared inventory contract           ║
║                                                                  ║
║  This module MUST NOT enable:                                    ║
║    • Dynamic configurator chaos                                  ║
║    • Uncontrolled catalogue growth                               ║
║    • User-generated frames / mats / sizes                        ║
║    • Marketplace-style schema abstraction                        ║
║                                                                  ║
║  Stable rendering assumptions + deterministic export behaviour   ║
║  are the prime directives.                                       ║
╚══════════════════════════════════════════════════════════════════╝

Architecture: SEED-ON-STARTUP + IN-PROCESS CACHE.

  1. On FastAPI startup we upsert the Python seed into three
     collections: catalogue_frames, catalogue_mats, catalogue_sizes.
     Each document's `_id` equals its public `id` so re-runs are
     deterministic and idempotent.

  2. Any document in the DB whose `id` no longer appears in the seed
     is tombstoned (deleted). This keeps the DB in sync if the
     curated catalogue shrinks across deploys.

  3. After seeding we read the active docs back into the in-process
     `_cache` dict, sorted by orderingWeight then by index. Read
     endpoints serve from this cache — sub-millisecond latency, no
     per-request Mongo round trip.

  4. If Mongo is unreachable at startup we LOG the failure and serve
     directly from the Python seed (graceful degradation). The app
     never hard-fails — the catalogue is the most critical product
     surface and must always render.

Schema enrichment (additive, curated):
  • Frames: orderingWeight, activeFlag
    (archetype, material, finish, profileDepth already present)
  • Mats: tone, thicknessProfile, warmth, orderingWeight, activeFlag
  • Sizes: aspectRatio, exportScalingProfile, orderingWeight, activeFlag
"""
from __future__ import annotations

import logging
from typing import Any, Dict, List, Optional

from motor.motor_asyncio import AsyncIOMotorDatabase

logger = logging.getLogger(__name__)


# ─────────────────────────────────────────────────────────────────────
#  IN-PROCESS CACHE — single source of truth at request time.
#  Populated on startup; read endpoints serve from here.
# ─────────────────────────────────────────────────────────────────────
_cache: Dict[str, List[Dict[str, Any]]] = {
    "frames": [],
    "mats": [],
    "sizes": [],
}


# ─────────────────────────────────────────────────────────────────────
#  ENRICHMENT — adds the curated metadata fields (orderingWeight,
#  activeFlag, tone, thicknessProfile, aspectRatio, exportScalingProfile)
#  to each seed record. Idempotent; preserves any explicit values
#  already set in the source seed.
# ─────────────────────────────────────────────────────────────────────
def _classify_mat_tone(mat: Dict[str, Any]) -> str:
    """Classify a mat as warm / cool / neutral based on its hex color.

    Restrained heuristic — the curated mats are intentionally either
    warm-ivory or cream so this almost always returns 'warm'. 'none'
    has no color and returns 'neutral'.
    """
    color = mat.get("color")
    if not color:
        return "neutral"
    try:
        h = color.lstrip("#")
        r, g, b = int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)
        # Warm if red+green dominate blue by > 15
        if (r + g) / 2 - b > 15:
            return "warm"
        if b - (r + g) / 2 > 15:
            return "cool"
        return "neutral"
    except (ValueError, IndexError):
        return "neutral"


def _classify_mat_thickness(mat: Dict[str, Any]) -> str:
    """Classify thickness band — none / thin / medium / generous."""
    w = mat.get("width", 0) or 0
    if w == 0:
        return "none"
    if w <= 18:
        return "thin"
    if w <= 26:
        return "medium"
    return "generous"


def _classify_size_scaling(size: Dict[str, Any]) -> str:
    """Map a print's longest physical dimension to the export-scaling
    profile used by FramedPhoto's computeSizeScale. Determines whether
    the rendered moulding & mat read as small / medium / large.
    """
    w = size.get("width", 0) or 0
    h = size.get("height", 0) or 0
    unit = size.get("unit", "in")
    longest = max(w, h)
    # Normalise to inches for the comparison band
    if unit == "cm":
        longest = longest / 2.54
    elif unit == "mm":
        longest = longest / 25.4
    if longest <= 8:
        return "small"
    if longest <= 18:
        return "medium"
    return "large"


FREE_FRAME_IDS = frozenset({
    "gallery-black",            # Standard Black
    "gallery-white",            # Standard White
    "scandinavian-oak",         # Oak
    "gallery-minimal-aluminum", # Silver
})

# Per roadmap §1 — 4 frame category tabs.
FRAME_CATEGORY = {
    # Modern Minimalist — black / white / slim modern profiles
    "gallery-black": "modern-minimalist",
    "gallery-white": "modern-minimalist",
    "gallery-black-wide": "modern-minimalist",
    "pure-white": "modern-minimalist",
    "lacquer-white": "modern-minimalist",
    "traditional-cream-gallery": "modern-minimalist",
    "charcoal-black": "modern-minimalist",
    "black-silver-liner": "modern-minimalist",
    "slim-black-photo": "modern-minimalist",
    "slim-white-photo": "modern-minimalist",
    "deep-black-shadowbox": "modern-minimalist",
    # Classic Wooden — oak / walnut / ash / birch / mahogany
    "scandinavian-oak": "classic-wooden",
    "scandinavian-ash": "classic-wooden",
    "light-oak": "classic-wooden",
    "floating-oak": "classic-wooden",
    "pale-birch": "classic-wooden",
    "editorial-walnut": "classic-wooden",
    "mahogany-collector": "classic-wooden",
    "dark-walnut": "classic-wooden",
    "espresso-walnut": "classic-wooden",
    "floating-walnut": "classic-wooden",
    "slim-walnut-photo": "classic-wooden",
    # Luxury Metal — silver / gunmetal / brass / champagne / graphite
    "gallery-minimal-aluminum": "luxury-metal",
    "gunmetal": "luxury-metal",
    "satin-silver": "luxury-metal",
    "graphite": "luxury-metal",
    "silver-black-liner": "luxury-metal",
    "matte-champagne": "luxury-metal",
    "slim-silver-photo": "luxury-metal",
    # Ornate / Vintage — painted, bronze, colored heritage
    "soft-blue": "ornate-vintage",
    "soft-pink": "ornate-vintage",
    "mint": "ornate-vintage",
    "lavender": "ornate-vintage",
    "sunny-yellow": "ornate-vintage",
    "museum-heritage-bronze": "ornate-vintage",
    "navy-blue": "ornate-vintage",
    "forest-green": "ornate-vintage",
    "burgundy": "ornate-vintage",
    "sage-green": "ornate-vintage",
    "slate-blue": "ornate-vintage",
    "dijon": "ornate-vintage",
    "plum": "ornate-vintage",
    "terracotta": "ornate-vintage",
}


def _enrich_frame(idx: int, frame: Dict[str, Any]) -> Dict[str, Any]:
    out = dict(frame)
    out.setdefault("orderingWeight", idx * 10)
    out.setdefault("activeFlag", True)
    # Make sure these curated identity fields are always serialised even
    # when the seed left them None — the frontend depends on their
    # presence in the JSON response.
    out.setdefault("archetype", None)
    out.setdefault("material", None)
    out.setdefault("profileDepth", "medium")
    out.setdefault("finish", "matte")
    # ── Mockup Studio roadmap §1 + §2 ──────────────────────────
    # Category tab (Modern Minimalist / Classic Wooden / Luxury
    # Metal / Ornate-Vintage) — drives the 4 sub-tabs in the
    # frame chip tray.
    frame_id = out.get("id", "")
    out["category"] = FRAME_CATEGORY.get(frame_id, "modern-minimalist")
    # Premium gating — only the 4 starter frames are free; all
    # others trigger the paywall modal on selection.
    out["isPremium"] = frame_id not in FREE_FRAME_IDS
    return out


def _enrich_mat(idx: int, mat: Dict[str, Any]) -> Dict[str, Any]:
    out = dict(mat)
    out.setdefault("orderingWeight", idx * 10)
    out.setdefault("activeFlag", True)
    out.setdefault("tone", _classify_mat_tone(mat))
    out.setdefault("thicknessProfile", _classify_mat_thickness(mat))
    # warmth = 0..1 scalar, restrained — used by the renderer for
    # subtle ambient warmth adjustments. ivory ≈ 0.55, cream ≈ 0.60.
    if "warmth" not in out:
        tone = out.get("tone", "neutral")
        if tone == "warm":
            out["warmth"] = 0.55 if (out.get("width", 0) or 0) <= 22 else 0.60
        else:
            out["warmth"] = 0.0
    return out


def _enrich_size(idx: int, size: Dict[str, Any]) -> Dict[str, Any]:
    out = dict(size)
    out.setdefault("orderingWeight", idx * 10)
    out.setdefault("activeFlag", True)
    w = size.get("width", 0) or 0
    h = size.get("height", 0) or 0
    if h:
        out.setdefault("aspectRatio", round(w / h, 4))
    out.setdefault("exportScalingProfile", _classify_size_scaling(size))
    return out


# ─────────────────────────────────────────────────────────────────────
#  UPSERT + TOMBSTONE — per-collection sync routine.
# ─────────────────────────────────────────────────────────────────────
async def _sync_collection(
    db: AsyncIOMotorDatabase,
    collection_name: str,
    seed_docs: List[Dict[str, Any]],
) -> List[Dict[str, Any]]:
    """Upsert the seed into the collection, tombstone stale docs, and
    return the active sorted catalogue. Raises only if the read-back
    fails — upsert + delete errors are logged and absorbed.
    """
    coll = db[collection_name]
    seed_ids = {d["id"] for d in seed_docs}

    # 1) Upsert each seed doc. Idempotent: docs are keyed on `id`.
    for doc in seed_docs:
        try:
            await coll.update_one(
                {"id": doc["id"]},
                {"$set": doc},
                upsert=True,
            )
        except Exception as exc:  # noqa: BLE001
            logger.warning(
                "[catalogue] upsert failed for %s/%s: %s",
                collection_name, doc.get("id"), exc,
            )

    # 2) Tombstone any DB doc whose id is no longer in the seed.
    try:
        stale = await coll.delete_many({"id": {"$nin": list(seed_ids)}})
        if stale.deleted_count:
            logger.info(
                "[catalogue] %s: tombstoned %d stale docs",
                collection_name, stale.deleted_count,
            )
    except Exception as exc:  # noqa: BLE001
        logger.warning(
            "[catalogue] tombstone failed for %s: %s",
            collection_name, exc,
        )

    # 3) Read back active docs sorted by orderingWeight.
    cursor = (
        coll.find({"activeFlag": {"$ne": False}}, {"_id": 0})
        .sort([("orderingWeight", 1), ("id", 1)])
    )
    docs = await cursor.to_list(length=500)
    return docs


# ─────────────────────────────────────────────────────────────────────
#  PUBLIC API
# ─────────────────────────────────────────────────────────────────────
async def seed_and_load(
    db: AsyncIOMotorDatabase,
    frames_seed: List[Dict[str, Any]],
    mats_seed: List[Dict[str, Any]],
    sizes_seed: List[Dict[str, Any]],
) -> None:
    """Run on FastAPI startup. Seeds Mongo from the Python catalogue
    and populates the in-process cache. Safe to call repeatedly.
    """
    enriched_frames = [_enrich_frame(i, f) for i, f in enumerate(frames_seed)]
    enriched_mats = [_enrich_mat(i, m) for i, m in enumerate(mats_seed)]
    enriched_sizes = [_enrich_size(i, s) for i, s in enumerate(sizes_seed)]

    try:
        _cache["frames"] = await _sync_collection(db, "catalogue_frames", enriched_frames)
        _cache["mats"] = await _sync_collection(db, "catalogue_mats", enriched_mats)
        _cache["sizes"] = await _sync_collection(db, "catalogue_sizes", enriched_sizes)
        logger.info(
            "[catalogue] seed-and-load complete — frames=%d mats=%d sizes=%d",
            len(_cache["frames"]), len(_cache["mats"]), len(_cache["sizes"]),
        )
    except Exception as exc:  # noqa: BLE001
        # Graceful fallback: serve the Python seed directly so the
        # catalogue is never down for users. Logs the failure so the
        # team can investigate Mongo health out-of-band.
        logger.error(
            "[catalogue] seed-and-load FAILED — serving in-memory seed only: %s",
            exc,
        )
        _cache["frames"] = enriched_frames
        _cache["mats"] = enriched_mats
        _cache["sizes"] = enriched_sizes


def get_frames() -> List[Dict[str, Any]]:
    """Cached active frames, sorted by orderingWeight."""
    return _cache["frames"]


def get_mats() -> List[Dict[str, Any]]:
    """Cached active mats, sorted by orderingWeight."""
    return _cache["mats"]


def get_sizes() -> List[Dict[str, Any]]:
    """Cached active sizes, sorted by orderingWeight."""
    return _cache["sizes"]


def find_frame(frame_id: str) -> Optional[Dict[str, Any]]:
    """Look up a single frame by id from the cache. None if missing."""
    return next((f for f in _cache["frames"] if f.get("id") == frame_id), None)


def find_mat(mat_id: str) -> Optional[Dict[str, Any]]:
    return next((m for m in _cache["mats"] if m.get("id") == mat_id), None)


def find_size(size_id: str) -> Optional[Dict[str, Any]]:
    return next((s for s in _cache["sizes"] if s.get("id") == size_id), None)
