from fastapi import FastAPI, APIRouter, Header, HTTPException
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os
import logging
from pathlib import Path
from pydantic import BaseModel, Field
from typing import List, Optional, Dict, Any
import uuid
from datetime import datetime, timezone


ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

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
        # Material overlay — applied at low opacity for grain/brushing realism.
        # "wood" overlays walnut texture; "metal" overlays brushed steel; null = none.
        "materialOverlay": None,
        # Recommendation hints — artwork type this frame suits best.
        "recommendedFor": [],
    }
    base.update(kwargs)
    return base


FRAMES: List[Dict[str, Any]] = [
    # ============ WOOD — natural, warm, for photos & watercolors ============
    _frame(id="walnut-premium", name="Premium Walnut", category="Wood", style="texture",
           textureUrl=FRAME_TEXTURES["walnut"], color="#4A2E1C", defaultWidth=28,
           finish="satin", matColor="#EFE9DA", matWidth=34, bevelColor="#2B1A10",
           materialOverlay=None,
           tags=["wood", "warm", "luxury"], isPremium=True,
           recommendedFor=["watercolor", "photo", "portrait"]),
    _frame(id="oak-classic", name="Natural Oak", category="Wood",
           color="#B68A5A", defaultWidth=20, finish="satin",
           matColor="#F4EFE1", matWidth=30, bevelColor="#7A5934",
           materialOverlay="wood",
           tags=["wood", "warm", "light"],
           recommendedFor=["watercolor", "scandinavian", "photo"]),
    _frame(id="teak-dark", name="Dark Teak", category="Wood",
           color="#5B3A24", defaultWidth=26, finish="satin",
           matColor="#EFE9DA", matWidth=32, bevelColor="#321F12",
           materialOverlay="wood",
           tags=["wood", "dark", "rich"],
           recommendedFor=["oil-painting", "traditional"]),
    _frame(id="mahogany-heritage", name="Mahogany Heritage", category="Wood",
           color="#4A2828", defaultWidth=32, finish="gloss",
           matColor="#EFE5D2", matWidth=36, bevelColor="#2A1414",
           materialOverlay="wood",
           tags=["wood", "rich", "gloss"], isPremium=True,
           recommendedFor=["oil-painting", "heritage"]),
    _frame(id="espresso-matte", name="Espresso Matte", category="Wood",
           color="#2D1F14", defaultWidth=18, finish="matte",
           matColor="#F0EAD8", matWidth=30, bevelColor="#0F0A06",
           materialOverlay="wood",
           tags=["wood", "modern", "matte"],
           recommendedFor=["photo", "modern"]),
    # ============ METAL — precise, contemporary ============
    _frame(id="brushed-steel", name="Brushed Steel", category="Metal", style="texture",
           textureUrl=FRAME_TEXTURES["brushed_steel"], color="#9A9A9A",
           defaultWidth=14, finish="satin", matColor="#0F0F0F", matWidth=24,
           bevelColor="#4F4F4F",
           tags=["metal", "modern", "industrial"], isPremium=True,
           recommendedFor=["photo", "modern", "architectural"]),
    _frame(id="matte-black-metal", name="Matte Black Aluminum", category="Metal", style="texture",
           textureUrl=FRAME_TEXTURES["matte_black"], color="#0A0A0A",
           defaultWidth=10, finish="matte", matColor="#F5F5F0", matWidth=30,
           bevelColor="#000000",
           tags=["metal", "minimal", "gallery"],
           recommendedFor=["photo", "modern", "minimal"]),
    _frame(id="polished-gold", name="Polished Gold", category="Metal", style="metallic",
           color="#C4A265", accentTone="#F5D98A", defaultWidth=16, finish="gloss",
           matColor="#F5F1E4", matWidth=28, bevelColor="#7A5E25",
           tags=["metal", "gold", "luxury"], isPremium=True,
           recommendedFor=["oil-painting", "luxury", "portrait"]),
    _frame(id="antique-bronze", name="Antique Bronze", category="Metal", style="metallic",
           color="#8C6A4F", accentTone="#C29A75", defaultWidth=18, finish="satin",
           matColor="#EFE7D4", matWidth=28, bevelColor="#4A3624",
           tags=["metal", "bronze", "warm"], isPremium=True,
           recommendedFor=["vintage", "traditional"]),
    _frame(id="industrial-iron", name="Industrial Iron", category="Metal",
           color="#2B2B2B", defaultWidth=18, finish="textured",
           matColor="#0F0F0F", matWidth=22, bevelColor="#0A0A0A",
           materialOverlay="metal",
           tags=["metal", "dark", "industrial"],
           recommendedFor=["modern", "architectural"]),
    # ============ LUXURY — museum & gallery grade ============
    _frame(id="ornate-royal-gold", name="Ornate Royal Gold", category="Luxury", style="texture",
           textureUrl=FRAME_TEXTURES["ornate_gold"], color="#C4A265",
           defaultWidth=48, finish="gloss", matColor="#F5F1E4", matWidth=32,
           bevelColor="#7A5E25",
           tags=["luxury", "ornate", "royal"], isPremium=True,
           recommendedFor=["oil-painting", "heritage", "portrait"]),
    _frame(id="antique-carved-gold", name="Antique Carved Gold", category="Luxury", style="metallic",
           color="#8A6F3A", accentTone="#D8B970", defaultWidth=40, finish="textured",
           matColor="#F2EAD3", matWidth=30, bevelColor="#4E3E22",
           tags=["luxury", "antique", "carved"], isPremium=True,
           recommendedFor=["oil-painting", "vintage"]),
    _frame(id="heritage-museum-black", name="Heritage Museum Black", category="Luxury",
           color="#0A0A0A", defaultWidth=26, finish="satin",
           matColor="#F5F5F0", matWidth=52, bevelColor="#000000",
           tags=["luxury", "museum", "gallery"], isPremium=True,
           recommendedFor=["photo", "watercolor", "modern"]),
    _frame(id="gallery-walnut-grand", name="Gallery Walnut Grand", category="Luxury", style="texture",
           textureUrl=FRAME_TEXTURES["walnut"], color="#3D2818",
           defaultWidth=34, finish="satin", matColor="#F2EAD3", matWidth=44,
           bevelColor="#1F140C",
           tags=["luxury", "gallery", "wood"], isPremium=True,
           recommendedFor=["oil-painting", "watercolor", "heritage"]),
    # ============ MODERN — minimal & contemporary ============
    _frame(id="minimal-white", name="Minimal White", category="Modern",
           color="#F5F5F0", defaultWidth=10, finish="matte",
           matColor="#FFFFFF", matWidth=28, bevelColor="#D5D5CE",
           tags=["modern", "minimal", "white"],
           recommendedFor=["photo", "modern", "scandinavian"]),
    _frame(id="thin-black", name="Hairline Black", category="Modern",
           color="#0A0A0A", defaultWidth=6, finish="matte",
           matColor="#F5F5F0", matWidth=28, bevelColor="#000000",
           tags=["modern", "minimal", "thin"],
           recommendedFor=["photo", "modern", "minimal"]),
    _frame(id="scandinavian", name="Scandinavian Oak", category="Modern",
           color="#E8D9B8", defaultWidth=12, finish="matte",
           matColor="#FFFFFF", matWidth=30, bevelColor="#A18A5E",
           materialOverlay="wood",
           tags=["modern", "scandinavian", "light"],
           recommendedFor=["watercolor", "scandinavian", "photo"]),
    _frame(id="floating-edge", name="Floating Edge Black", category="Modern",
           color="#141414", defaultWidth=5, finish="matte",
           matColor="#0A0A0A", matWidth=8, bevelColor="#000000",
           tags=["modern", "floating", "edge"],
           recommendedFor=["modern", "abstract", "acrylic"]),
    _frame(id="contemporary-charcoal", name="Charcoal Contemporary", category="Modern",
           color="#2A2A2A", defaultWidth=14, finish="matte",
           matColor="#F5F5F0", matWidth=30, bevelColor="#0A0A0A",
           tags=["modern", "dark", "neutral"],
           recommendedFor=["modern", "photo", "abstract"]),
    # ============ TRADITIONAL — heritage ============
    _frame(id="classic-heritage", name="Classic Heritage", category="Traditional", style="texture",
           textureUrl=FRAME_TEXTURES["walnut"], color="#5C3D26",
           defaultWidth=30, finish="satin", matColor="#F2EAD3", matWidth=38,
           bevelColor="#321F12",
           tags=["traditional", "heritage", "wood"],
           recommendedFor=["oil-painting", "traditional", "portrait"]),
    _frame(id="museum-white-wide-mat", name="Museum White", category="Traditional",
           color="#F5F5F0", defaultWidth=12, finish="matte",
           matColor="#FFFFFF", matWidth=52, bevelColor="#CFCFC8",
           tags=["traditional", "museum", "white"], isPremium=True,
           recommendedFor=["photo", "watercolor", "minimal"]),
    _frame(id="decorative-bronze", name="Decorative Bronze", category="Traditional", style="metallic",
           color="#7A5A3A", accentTone="#B58B5F", defaultWidth=26, finish="satin",
           matColor="#EFE3CC", matWidth=30, bevelColor="#3F2E1C",
           tags=["traditional", "warm", "decorative"],
           recommendedFor=["vintage", "traditional"]),
    # ============ GLASS / ACRYLIC ============
    _frame(id="clear-acrylic", name="Clear Acrylic", category="Glass", style="glass",
           color="#E8E8E0", defaultWidth=8, finish="gloss",
           matColor="#FFFFFF", matWidth=24, bevelColor="#BFBFB8",
           tags=["glass", "modern", "clean"],
           recommendedFor=["modern", "photo"]),
    _frame(id="museum-glass", name="Museum Glass", category="Glass", style="glass",
           color="#D8D8D2", defaultWidth=6, finish="gloss",
           matColor="#FFFFFF", matWidth=32, bevelColor="#A8A8A2",
           tags=["glass", "museum", "preservation"], isPremium=True,
           recommendedFor=["photo", "watercolor", "documents"]),
    # ============ CANVAS ============
    _frame(id="gallery-wrap", name="Gallery Wrap Canvas", category="Canvas", style="canvas",
           color="#F5F1E4", defaultWidth=20, finish="textured",
           matColor="#F5F1E4", matWidth=0, bevelColor="#D5CFBC",
           tags=["canvas", "modern", "wrap"],
           recommendedFor=["acrylic", "modern", "abstract"]),
    _frame(id="stretched-canvas-linen", name="Linen Canvas", category="Canvas", style="canvas",
           color="#EFE5D2", defaultWidth=24, finish="textured",
           matColor="#EFE5D2", matWidth=0, bevelColor="#B5A78C",
           tags=["canvas", "artisan", "linen"],
           recommendedFor=["oil-painting", "artisan"]),
]


SCENES: List[Dict[str, Any]] = [
    {
        "id": "scandinavian-living",
        "name": "Scandinavian Living",
        "mood": "Soft & calm",
        "imageUrl": "https://static.prod-images.emergentagent.com/jobs/55c0d61d-c36c-423f-8634-94e04248b6b0/images/7b2c354f19eded8db49b8c3b27d6774050a25537ff7b0b29b93c3a462b239af3.png",
        "frameCenterX": 0.5, "frameCenterY": 0.36, "frameMaxWidth": 0.4,
    },
    {
        "id": "dark-office",
        "name": "Dark Aesthetic Office",
        "mood": "Moody",
        "imageUrl": "https://static.prod-images.emergentagent.com/jobs/55c0d61d-c36c-423f-8634-94e04248b6b0/images/46e7fa82ee73b2d9a6e64b0f40e4ff5ffdbd11e88cd4b5c21d321d3aad3d7237.png",
        "frameCenterX": 0.5, "frameCenterY": 0.38, "frameMaxWidth": 0.38,
    },
    {
        "id": "hotel-lobby",
        "name": "Luxury Hotel Lobby",
        "mood": "Opulent",
        "imageUrl": "https://static.prod-images.emergentagent.com/jobs/55c0d61d-c36c-423f-8634-94e04248b6b0/images/80b0328b75e299e46d04f3fc47c6b5c7fd8cee902b0ef87e6bd1f054d91bf7b0.png",
        "frameCenterX": 0.5, "frameCenterY": 0.4, "frameMaxWidth": 0.34,
    },
    {
        "id": "artisan-cafe",
        "name": "Artisan Cafe",
        "mood": "Warm",
        "imageUrl": "https://static.prod-images.emergentagent.com/jobs/55c0d61d-c36c-423f-8634-94e04248b6b0/images/312290e69a0b1f94c2b19209c0e3056cce8afbd2dca0af7a496cdaee73c55c4d.png",
        "frameCenterX": 0.5, "frameCenterY": 0.4, "frameMaxWidth": 0.34,
    },
    {
        "id": "minimal-bedroom",
        "name": "Minimal Bedroom",
        "mood": "Quiet",
        "imageUrl": "https://images.unsplash.com/photo-1616594039964-ae9021a400a0?auto=format&fit=crop&w=1600&q=80",
        "frameCenterX": 0.5, "frameCenterY": 0.34, "frameMaxWidth": 0.36,
    },
    {
        "id": "modern-loft",
        "name": "Modern Loft",
        "mood": "Architectural",
        "imageUrl": "https://images.unsplash.com/photo-1618221195710-dd6b41faaea6?auto=format&fit=crop&w=1600&q=80",
        "frameCenterX": 0.5, "frameCenterY": 0.4, "frameMaxWidth": 0.38,
    },
    {
        "id": "gallery-wall",
        "name": "Gallery Wall",
        "mood": "Curated",
        "imageUrl": "https://images.unsplash.com/photo-1554995207-c18c203602cb?auto=format&fit=crop&w=1600&q=80",
        "frameCenterX": 0.5, "frameCenterY": 0.42, "frameMaxWidth": 0.34,
    },
    {
        "id": "warm-study",
        "name": "Warm Study",
        "mood": "Intimate",
        "imageUrl": "https://images.unsplash.com/photo-1567538096630-e0c55bd6374c?auto=format&fit=crop&w=1600&q=80",
        "frameCenterX": 0.5, "frameCenterY": 0.4, "frameMaxWidth": 0.36,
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
    return {"frames": FRAMES, "categories": ["Wood", "Metal", "Luxury", "Modern", "Traditional", "Glass", "Canvas"]}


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
