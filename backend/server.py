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


class Project(ProjectCreate):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    deviceId: str
    createdAt: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class FavoriteToggle(BaseModel):
    frameId: str


# ----- Frame Catalogue (offline-friendly seed) -----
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
    }
    base.update(kwargs)
    return base


# ============================================================
#  CURATED COLLECTIONS — distinct artistic identities, no recolors.
#  Each collection has its own silhouette / depth / bevel personality.
# ============================================================
FRAMES: List[Dict[str, Any]] = [
    # ─────────────── WATERCOLOR ───────────────
    # Soft, light, airy. Hairline rims, wide white mats, light wood, museum airiness.
    _frame(id="watercolor-museum-white", name="Museum White", category="Modern",
           collection="watercolor", profile="wide-mat",
           color="#F5F5F0", defaultWidth=8, finish="matte",
           matColor="#FFFFFF", matWidth=40, bevelColor="#CFCFC8",
           tags=["watercolor", "museum", "minimal"], isPremium=True,
           recommendedFor=["watercolor", "photo", "minimal"]),
    _frame(id="watercolor-natural-oak", name="Natural Oak", category="Wood",
           collection="watercolor", profile="flat",
           color="#C9A878", defaultWidth=16, finish="satin",
           matColor="#FFFFFF", matWidth=36, bevelColor="#7A5934",
           materialOverlay="wood",
           tags=["watercolor", "wood", "light"],
           recommendedFor=["watercolor", "scandinavian", "photo"]),
    _frame(id="watercolor-floating-museum", name="Floating Museum", category="Modern",
           collection="watercolor", profile="floating",
           color="#FAFAF5", defaultWidth=10, finish="matte",
           matColor="#FFFFFF", matWidth=0, bevelColor="#D5D5CE",
           linerColor="#E8E0D0", linerWidth=2,
           tags=["watercolor", "floating", "airy"], isPremium=True,
           recommendedFor=["watercolor", "minimal", "gallery"]),
    _frame(id="watercolor-walnut-rim", name="Walnut Rim", category="Wood",
           collection="watercolor", profile="hairline",
           color="#4A2E1C", defaultWidth=8, finish="satin",
           matColor="#F8F4E8", matWidth=40, bevelColor="#2B1A10",
           materialOverlay="wood",
           tags=["watercolor", "wood", "rim"],
           recommendedFor=["watercolor", "heritage"]),
    _frame(id="watercolor-pale-ash", name="Pale Ash", category="Wood",
           collection="watercolor", profile="tray-modern",
           color="#D8C9AD", defaultWidth=14, finish="matte",
           matColor="#FFFFFF", matWidth=34, bevelColor="#8A7C5E",
           materialOverlay="wood",
           tags=["watercolor", "light", "ash"],
           recommendedFor=["watercolor", "scandinavian"]),

    # ─────────────── OIL PAINTING ───────────────
    # Deep, opulent, traditional. Stepped profiles with inner liners, ornate gold, wide depth.
    # Refined "antique gilt" — procedural metallic (no fake bitmap), restrained satin tone.
    _frame(id="oil-ornate-royal-gold", name="Antique Heritage Gilt", category="Luxury",
           collection="oil-painting", profile="stepped", style="metallic",
           color="#7A6238", accentTone="#A88B5C",
           defaultWidth=28, finish="satin",
           matColor="#F2E5C2", matWidth=12,
           bevelColor="#3A2C18",
           linerColor="#1A0F06", linerWidth=3,
           liner2Color="#4A3922", liner2Width=2,
           tags=["oil", "antique", "heritage", "gilt"], isPremium=True,
           recommendedFor=["oil-painting", "heritage", "portrait"]),
    _frame(id="oil-deep-mahogany", name="Deep Mahogany", category="Wood",
           collection="oil-painting", profile="stepped",
           color="#4A2828", defaultWidth=34, finish="gloss",
           matColor="#EFE0C0", matWidth=8, bevelColor="#2A1414",
           linerColor="#C4A265", linerWidth=3,
           materialOverlay="wood",
           tags=["oil", "wood", "deep"], isPremium=True,
           recommendedFor=["oil-painting", "traditional"]),
    _frame(id="oil-antique-carved", name="Antique Carved Gold", category="Luxury",
           collection="oil-painting", profile="stepped", style="metallic",
           color="#8A6F3A", accentTone="#D8B970", defaultWidth=40, finish="textured",
           matColor="#F2EAD3", matWidth=8, bevelColor="#4E3E22",
           linerColor="#0A0A0A", linerWidth=3,
           tags=["oil", "antique", "carved"], isPremium=True,
           recommendedFor=["oil-painting", "vintage"]),
    _frame(id="oil-walnut-gilded", name="Walnut & Gilt", category="Wood",
           collection="oil-painting", profile="stepped", style="texture",
           textureUrl=FRAME_TEXTURES["walnut"], color="#3D2818",
           defaultWidth=32, finish="satin", matColor="#F2EAD3", matWidth=12,
           bevelColor="#1F140C",
           linerColor="#C4A265", linerWidth=2,
           tags=["oil", "wood", "gilded"], isPremium=True,
           recommendedFor=["oil-painting", "heritage"]),
    _frame(id="oil-classic-heritage", name="Classic Heritage", category="Traditional",
           collection="oil-painting", profile="stepped", style="texture",
           textureUrl=FRAME_TEXTURES["walnut"], color="#5C3D26",
           defaultWidth=30, finish="satin", matColor="#F2EAD3", matWidth=12,
           bevelColor="#321F12",
           linerColor="#8A6F3A", linerWidth=2,
           tags=["oil", "traditional", "heritage"],
           recommendedFor=["oil-painting", "traditional", "portrait"]),

    # ─────────────── ACRYLIC / MODERN ───────────────
    # Sharp, minimal, contemporary. Floating profiles, matte black, thin metal.
    _frame(id="modern-matte-black", name="Matte Black", category="Metal",
           collection="modern", profile="flat", style="texture",
           textureUrl=FRAME_TEXTURES["matte_black"], color="#0A0A0A",
           defaultWidth=10, finish="matte", matColor="#F5F5F0", matWidth=30,
           bevelColor="#000000",
           tags=["modern", "metal", "minimal"],
           recommendedFor=["modern", "photo", "minimal"]),
    _frame(id="modern-scandinavian-oak", name="Scandinavian Oak", category="Wood",
           collection="modern", profile="tray-modern",
           color="#E8D9B8", defaultWidth=12, finish="matte",
           matColor="#FFFFFF", matWidth=30, bevelColor="#A18A5E",
           materialOverlay="wood",
           tags=["modern", "scandinavian", "light"],
           recommendedFor=["modern", "scandinavian", "watercolor"]),
    _frame(id="modern-floating-edge", name="Floating Edge", category="Modern",
           collection="modern", profile="floating",
           color="#141414", defaultWidth=8, finish="matte",
           matColor="#0A0A0A", matWidth=0, bevelColor="#000000",
           linerColor="#F5F5F0", linerWidth=2,
           tags=["modern", "floating", "edge"], isPremium=True,
           recommendedFor=["modern", "abstract", "acrylic"]),
    _frame(id="modern-brushed-steel", name="Brushed Steel", category="Metal",
           collection="modern", profile="flat", style="texture",
           textureUrl=FRAME_TEXTURES["brushed_steel"], color="#9A9A9A",
           defaultWidth=12, finish="satin", matColor="#0F0F0F", matWidth=24,
           bevelColor="#4F4F4F",
           tags=["modern", "metal", "industrial"], isPremium=True,
           recommendedFor=["modern", "architectural", "photo"]),
    _frame(id="modern-charcoal-block", name="Charcoal Block", category="Modern",
           collection="modern", profile="tray-modern",
           color="#2A2A2A", defaultWidth=18, finish="matte",
           matColor="#F5F5F0", matWidth=28, bevelColor="#0A0A0A",
           tags=["modern", "dark", "block"],
           recommendedFor=["modern", "abstract"]),
    _frame(id="modern-canvas-wrap", name="Gallery Wrap", category="Canvas",
           collection="modern", profile="flat", style="canvas",
           color="#F5F1E4", defaultWidth=22, finish="textured",
           matColor="#F5F1E4", matWidth=0, bevelColor="#D5CFBC",
           tags=["modern", "canvas", "wrap"],
           recommendedFor=["acrylic", "modern", "abstract"]),

    # ─────────────── PHOTOGRAPHY ───────────────
    # Gallery-grade. Hairline rims, wide neutral mats, aluminum profiles.
    _frame(id="photo-hairline-black", name="Hairline Black", category="Modern",
           collection="photography", profile="hairline",
           color="#0A0A0A", defaultWidth=5, finish="matte",
           matColor="#F5F5F0", matWidth=32, bevelColor="#000000",
           tags=["photo", "minimal", "thin"], isPremium=True,
           recommendedFor=["photo", "modern", "minimal"]),
    _frame(id="photo-aluminum-thin", name="Aluminum Profile", category="Metal",
           collection="photography", profile="hairline", style="metallic",
           color="#9E9E9E", accentTone="#E8E8E8", defaultWidth=7, finish="satin",
           matColor="#F5F5F0", matWidth=32, bevelColor="#5B5B5B",
           tags=["photo", "metal", "aluminum"], isPremium=True,
           recommendedFor=["photo", "modern", "architectural"]),
    _frame(id="photo-gallery-mat-black", name="Gallery Mat Black", category="Luxury",
           collection="photography", profile="museum-recess",
           color="#0A0A0A", defaultWidth=14, finish="satin",
           matColor="#F8F8F4", matWidth=32, bevelColor="#000000",
           tags=["photo", "gallery", "museum"], isPremium=True,
           recommendedFor=["photo", "watercolor", "modern"]),
    _frame(id="photo-museum-white-rim", name="Museum White Rim", category="Traditional",
           collection="photography", profile="museum-recess",
           color="#FAFAF5", defaultWidth=10, finish="matte",
           matColor="#FFFFFF", matWidth=32, bevelColor="#CFCFC8",
           tags=["photo", "museum", "white"],
           recommendedFor=["photo", "watercolor", "minimal"]),
    _frame(id="photo-espresso-thin", name="Espresso Thin", category="Wood",
           collection="photography", profile="hairline",
           color="#2D1F14", defaultWidth=8, finish="matte",
           matColor="#F0EAD8", matWidth=32, bevelColor="#0F0A06",
           materialOverlay="wood",
           tags=["photo", "wood", "thin"],
           recommendedFor=["photo", "modern"]),

    # ─────────────── UNIVERSAL ESSENTIALS ───────────────
    # Always-useful classics that don't belong to a single collection.
    _frame(id="essential-premium-walnut", name="Premium Walnut", category="Wood",
           collection="universal", profile="flat", style="texture",
           textureUrl=FRAME_TEXTURES["walnut"], color="#4A2E1C",
           defaultWidth=24, finish="satin", matColor="#EFE9DA", matWidth=32,
           bevelColor="#2B1A10",
           tags=["wood", "universal", "warm"], isPremium=True,
           recommendedFor=["photo", "watercolor", "portrait"]),
    _frame(id="essential-polished-gold", name="Polished Gold", category="Metal",
           collection="universal", profile="flat", style="metallic",
           color="#C4A265", accentTone="#F5D98A", defaultWidth=14, finish="gloss",
           matColor="#F5F1E4", matWidth=28, bevelColor="#7A5E25",
           tags=["metal", "gold", "luxury"], isPremium=True,
           recommendedFor=["oil-painting", "portrait", "luxury"]),
    _frame(id="essential-museum-glass", name="Museum Glass", category="Glass",
           collection="universal", profile="hairline", style="glass",
           color="#D8D8D2", defaultWidth=5, finish="gloss",
           matColor="#FFFFFF", matWidth=32, bevelColor="#A8A8A2",
           tags=["glass", "museum", "preservation"], isPremium=True,
           recommendedFor=["photo", "watercolor", "documents"]),
    _frame(id="essential-linen-canvas", name="Linen Canvas", category="Canvas",
           collection="universal", profile="flat", style="canvas",
           color="#EFE5D2", defaultWidth=26, finish="textured",
           matColor="#EFE5D2", matWidth=0, bevelColor="#B5A78C",
           tags=["canvas", "artisan", "linen"],
           recommendedFor=["oil-painting", "artisan"]),

    # ═══════════════════════════════════════════════════════════
    #   EXPANSION — gallery-curated additions, distinct silhouettes
    # ═══════════════════════════════════════════════════════════

    # ─── WATERCOLOR (+5 → 10 total) ───
    _frame(id="watercolor-soft-linen", name="Soft Linen", category="Traditional",
           collection="watercolor", profile="museum-recess",
           color="#E0D4BC", defaultWidth=8, finish="matte",
           matColor="#F4EEDF", matWidth=40, bevelColor="#A89878",
           tags=["watercolor", "linen", "soft"],
           recommendedFor=["watercolor", "minimal"]),
    _frame(id="watercolor-thin-floating-gallery", name="Floating Gallery", category="Modern",
           collection="watercolor", profile="floating",
           color="#FFFFFF", defaultWidth=6, finish="matte",
           matColor="#FFFFFF", matWidth=0, bevelColor="#E0E0DC",
           linerColor="#F0EBDF", linerWidth=2,
           tags=["watercolor", "floating", "thin"], isPremium=True,
           recommendedFor=["watercolor", "minimal", "gallery"]),
    _frame(id="watercolor-light-driftwood", name="Light Driftwood", category="Wood",
           collection="watercolor", profile="flat",
           color="#D9CBB0", defaultWidth=18, finish="textured",
           matColor="#FAF6EC", matWidth=32, bevelColor="#8C7A5B",
           materialOverlay="wood",
           tags=["watercolor", "wood", "weathered"],
           recommendedFor=["watercolor", "scandinavian", "coastal"]),
    _frame(id="watercolor-platinum-rim", name="Platinum Rim", category="Luxury",
           collection="watercolor", profile="hairline", style="metallic",
           color="#C8C8CC", accentTone="#F0F0F2", defaultWidth=6, finish="satin",
           matColor="#FFFFFF", matWidth=40, bevelColor="#7A7A7E",
           tags=["watercolor", "luxury", "platinum"], isPremium=True,
           recommendedFor=["watercolor", "minimal", "gallery"]),
    _frame(id="watercolor-acrylic-display", name="Acrylic Float", category="Glass",
           collection="watercolor", profile="shadow-box", style="glass",
           color="#EEEEF0", defaultWidth=8, finish="gloss",
           matColor="#FFFFFF", matWidth=0, bevelColor="#B8B8BC",
           linerColor="#1A1A1C", linerWidth=2,
           tags=["watercolor", "acrylic", "glass"], isPremium=True,
           recommendedFor=["watercolor", "acrylic", "gallery"]),

    # ─── OIL PAINTING (+5 → 10 total) ───
    _frame(id="oil-museum-carved-burgundy", name="Museum Burgundy", category="Luxury",
           collection="oil-painting", profile="museum-recess",
           color="#3D1A1A", defaultWidth=38, finish="satin",
           matColor="#F0E0BC", matWidth=12, bevelColor="#1E0B0B",
           linerColor="#C4A265", linerWidth=4,
           tags=["oil", "carved", "burgundy"], isPremium=True,
           recommendedFor=["oil-painting", "portrait", "heritage"]),
    _frame(id="oil-dark-gallery-wood", name="Dark Gallery Wood", category="Wood",
           collection="oil-painting", profile="stepped", style="texture",
           textureUrl=FRAME_TEXTURES["walnut"], color="#1F1209",
           defaultWidth=34, finish="satin",
           matColor="#F2E8CE", matWidth=8, bevelColor="#0A0604",
           linerColor="#9F8245", linerWidth=3,
           materialOverlay="wood",
           tags=["oil", "wood", "dark"], isPremium=True,
           recommendedFor=["oil-painting", "traditional"]),
    _frame(id="oil-heritage-bronze", name="Heritage Bronze", category="Metal",
           collection="oil-painting", profile="stepped", style="metallic",
           color="#5C4023", accentTone="#A8825A", defaultWidth=32, finish="textured",
           matColor="#EFE3C6", matWidth=12, bevelColor="#2E1F11",
           linerColor="#0E0805", linerWidth=3,
           tags=["oil", "metal", "bronze"], isPremium=True,
           recommendedFor=["oil-painting", "heritage", "vintage"]),
    _frame(id="oil-traditional-ebony-gilt", name="Ebony & Gilt", category="Traditional",
           collection="oil-painting", profile="stepped",
           color="#0A0606", defaultWidth=30, finish="satin",
           matColor="#EFE3C6", matWidth=8, bevelColor="#000000",
           linerColor="#C4A265", linerWidth=4,
           liner2Color="#3D2E12", liner2Width=2,
           tags=["oil", "traditional", "ebony"], isPremium=True,
           recommendedFor=["oil-painting", "traditional", "portrait"]),
    _frame(id="oil-renaissance-gilt-scoop", name="Renaissance Scoop", category="Luxury",
           collection="oil-painting", profile="scoop", style="metallic",
           color="#9F7F3F", accentTone="#D8B96F", defaultWidth=38, finish="textured",
           matColor="#F2E8C8", matWidth=12, bevelColor="#4A3818",
           linerColor="#1A0F06", linerWidth=2,
           tags=["oil", "renaissance", "scoop"], isPremium=True,
           recommendedFor=["oil-painting", "portrait", "vintage"]),

    # ─── ACRYLIC / MODERN (+5 → 11 total) ───
    _frame(id="modern-floating-contemporary-white", name="Floating White", category="Modern",
           collection="modern", profile="floating",
           color="#F8F8F8", defaultWidth=6, finish="matte",
           matColor="#FFFFFF", matWidth=0, bevelColor="#DCDCDC",
           linerColor="#1A1A1A", linerWidth=2,
           tags=["modern", "floating", "white"], isPremium=True,
           recommendedFor=["modern", "acrylic", "gallery"]),
    _frame(id="modern-gunmetal-hairline", name="Gunmetal Hairline", category="Metal",
           collection="modern", profile="hairline", style="metallic",
           color="#3A3D42", accentTone="#6A6E72", defaultWidth=5, finish="satin",
           matColor="#F5F5F0", matWidth=30, bevelColor="#1F2125",
           tags=["modern", "metal", "gunmetal"], isPremium=True,
           recommendedFor=["modern", "photo", "architectural"]),
    _frame(id="modern-gallery-oak-wide", name="Gallery Oak", category="Wood",
           collection="modern", profile="tray-modern",
           color="#B89668", defaultWidth=12, finish="matte",
           matColor="#FFFFFF", matWidth=30, bevelColor="#6E5736",
           materialOverlay="wood",
           tags=["modern", "wood", "gallery"], isPremium=True,
           recommendedFor=["modern", "watercolor", "photo"]),
    _frame(id="modern-acrylic-shadow-box", name="Acrylic Shadow Box", category="Glass",
           collection="modern", profile="shadow-box", style="glass",
           color="#E8E8EC", defaultWidth=8, finish="gloss",
           matColor="#0F0F10", matWidth=0, bevelColor="#A0A0A4",
           linerColor="#FFFFFF", linerWidth=3,
           tags=["modern", "acrylic", "shadow"], isPremium=True,
           recommendedFor=["modern", "acrylic", "abstract"]),
    _frame(id="modern-champagne-platinum", name="Champagne Platinum", category="Luxury",
           collection="modern", profile="flat", style="metallic",
           color="#B8AA8C", accentTone="#E8DEB8", defaultWidth=10, finish="satin",
           matColor="#F8F4E8", matWidth=28, bevelColor="#65583E",
           tags=["modern", "metal", "champagne"], isPremium=True,
           recommendedFor=["modern", "watercolor", "luxury"]),

    # ─── PHOTOGRAPHY (+3 → 8 total) ───
    _frame(id="photo-platinum-thin", name="Platinum Thin", category="Metal",
           collection="photography", profile="hairline", style="metallic",
           color="#C2C2C8", accentTone="#EAEAEE", defaultWidth=6, finish="satin",
           matColor="#F5F5F0", matWidth=32, bevelColor="#7C7C82",
           tags=["photo", "metal", "platinum"], isPremium=True,
           recommendedFor=["photo", "modern", "minimal"]),
    _frame(id="photo-acrylic-display", name="Acrylic Display", category="Glass",
           collection="photography", profile="floating", style="glass",
           color="#F0F0F2", defaultWidth=4, finish="gloss",
           matColor="#FFFFFF", matWidth=0, bevelColor="#BCBCBE",
           tags=["photo", "acrylic", "glass"], isPremium=True,
           recommendedFor=["photo", "modern", "gallery"]),
    _frame(id="photo-deep-museum-white", name="Deep Museum White", category="Modern",
           collection="photography", profile="museum-recess",
           color="#FFFFFF", defaultWidth=10, finish="matte",
           matColor="#FFFFFF", matWidth=32, bevelColor="#D4D4CC",
           tags=["photo", "museum", "white"], isPremium=True,
           recommendedFor=["photo", "watercolor", "minimal"]),

    # ─── ESSENTIALS (+5 → 9 total) ───
    _frame(id="essential-minimal-black", name="Minimal Black", category="Modern",
           collection="universal", profile="flat",
           color="#0A0A0A", defaultWidth=10, finish="matte",
           matColor="#F5F5F0", matWidth=28, bevelColor="#000000",
           tags=["minimal", "black", "universal"],
           recommendedFor=["photo", "modern", "minimal"]),
    _frame(id="essential-walnut-gallery", name="Walnut Gallery", category="Wood",
           collection="universal", profile="wide-mat", style="texture",
           textureUrl=FRAME_TEXTURES["walnut"], color="#5C3D26",
           defaultWidth=14, finish="satin",
           matColor="#FFFFFF", matWidth=32, bevelColor="#311F12",
           tags=["wood", "gallery", "universal"], isPremium=True,
           recommendedFor=["photo", "watercolor", "modern"]),
    _frame(id="essential-thin-oak", name="Thin Oak", category="Wood",
           collection="universal", profile="tray-modern",
           color="#C9A878", defaultWidth=10, finish="matte",
           matColor="#FAF6EC", matWidth=32, bevelColor="#7A5934",
           materialOverlay="wood",
           tags=["wood", "thin", "oak"],
           recommendedFor=["watercolor", "photo", "modern"]),
    _frame(id="essential-floating-neutral", name="Floating Neutral", category="Modern",
           collection="universal", profile="floating",
           color="#EAE5D5", defaultWidth=8, finish="matte",
           matColor="#FAF6EC", matWidth=0, bevelColor="#B0A78C",
           linerColor="#3A3022", linerWidth=2,
           tags=["floating", "neutral", "universal"],
           recommendedFor=["photo", "watercolor", "modern"]),
    _frame(id="essential-contemporary-metal", name="Contemporary Metal", category="Metal",
           collection="universal", profile="flat", style="metallic",
           color="#6E7378", accentTone="#A8ADB2", defaultWidth=10, finish="satin",
           matColor="#F2F0EA", matWidth=26, bevelColor="#3A3D40",
           tags=["metal", "contemporary", "universal"], isPremium=True,
           recommendedFor=["photo", "modern", "architectural"]),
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
    return {
        "frames": FRAMES,
        "categories": ["Wood", "Metal", "Luxury", "Modern", "Traditional", "Glass", "Canvas"],
        "collections": COLLECTIONS,
    }


@api_router.get("/collections")
async def list_collections():
    return {"collections": COLLECTIONS}


@api_router.get("/scenes")
async def list_scenes():
    return {"scenes": SCENES}


@api_router.get("/sizes")
async def list_sizes():
    return {"sizes": SIZE_PRESETS}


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


@api_router.post("/spaces/render")
async def render_space(req: RenderRequest):
    """Generate a photorealistic composite of the framed artwork in the requested scene.
    Result is cached on disk by (scene + frame + artwork-hash + lighting)."""
    scene = next((s for s in SCENES if s["id"] == req.sceneId), None)
    if not scene:
        raise HTTPException(404, f"Scene {req.sceneId} not found")
    frame = next((f for f in FRAMES if f["id"] == req.frameId), None)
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
app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(name)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)


@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
