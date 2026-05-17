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
    }
    base.update(kwargs)
    return base


FRAMES: List[Dict[str, Any]] = [
    # ----- Wood -----
    _frame(id="walnut-premium", name="Premium Walnut", category="Wood", style="texture",
           textureUrl=FRAME_TEXTURES["walnut"], color="#4A2E1C", defaultWidth=26,
           finish="satin", matColor="#EFE9DA", bevelColor="#2B1A10",
           tags=["wood", "warm", "luxury"], isPremium=True),
    _frame(id="oak-classic", name="Classic Oak", category="Wood",
           color="#B68A5A", defaultWidth=22, finish="satin",
           matColor="#F2ECDB", bevelColor="#7A5934", tags=["wood", "warm"]),
    _frame(id="teak-dark", name="Dark Teak", category="Wood",
           color="#5B3A24", defaultWidth=24, finish="satin",
           matColor="#EFE9DA", bevelColor="#321F12", tags=["wood", "dark"]),
    _frame(id="mahogany-heritage", name="Mahogany Heritage", category="Wood",
           color="#4A2828", defaultWidth=28, finish="gloss",
           matColor="#EFE5D2", bevelColor="#2A1414", tags=["wood", "rich"], isPremium=True),
    _frame(id="pine-rustic", name="Rustic Pine", category="Wood",
           color="#C9A47A", defaultWidth=22, finish="textured",
           matColor="#F4EEDB", bevelColor="#8A6E4A", tags=["wood", "rustic"]),
    _frame(id="matte-wood", name="Matte Espresso", category="Wood",
           color="#3D2B1F", defaultWidth=20, finish="matte",
           matColor="#EFE9DA", bevelColor="#1F140C", tags=["wood", "modern"]),
    # ----- Metal -----
    _frame(id="brushed-steel", name="Brushed Steel", category="Metal", style="texture",
           textureUrl=FRAME_TEXTURES["brushed_steel"], color="#9A9A9A",
           defaultWidth=16, finish="satin", matColor="#0F0F0F", matWidth=20,
           bevelColor="#5B5B5B", tags=["metal", "modern"], isPremium=True),
    _frame(id="matte-black-metal", name="Matte Black Metal", category="Metal", style="texture",
           textureUrl=FRAME_TEXTURES["matte_black"], color="#0A0A0A",
           defaultWidth=14, finish="matte", matColor="#F5F5F0",
           bevelColor="#000000", tags=["metal", "minimal"]),
    _frame(id="gold-thin", name="Gold Thin", category="Metal", style="metallic",
           color="#C4A265", accentTone="#F5D98A", defaultWidth=12, finish="gloss",
           matColor="#F5F1E4", bevelColor="#7A5E25",
           tags=["metal", "gold", "minimal"], isPremium=True),
    _frame(id="silver-modern", name="Polished Silver", category="Metal", style="metallic",
           color="#BDBDBD", accentTone="#F4F4F4", defaultWidth=14, finish="gloss",
           matColor="#EFEFEA", bevelColor="#6E6E6E", tags=["metal", "silver"]),
    _frame(id="copper-warm", name="Warm Copper", category="Metal", style="metallic",
           color="#B87333", accentTone="#E0A468", defaultWidth=14, finish="satin",
           matColor="#F0E6D2", bevelColor="#6E441E", tags=["metal", "copper"], isPremium=True),
    _frame(id="bronze-artisan", name="Artisan Bronze", category="Metal", style="metallic",
           color="#8C6A4F", accentTone="#C29A75", defaultWidth=16, finish="satin",
           matColor="#EFE7D4", bevelColor="#4A3624", tags=["metal", "bronze"]),
    _frame(id="industrial-iron", name="Industrial Iron", category="Metal",
           color="#2B2B2B", defaultWidth=16, finish="textured",
           matColor="#0F0F0F", matWidth=22, bevelColor="#0A0A0A",
           tags=["metal", "dark"]),
    # ----- Luxury / Ornate -----
    _frame(id="ornate-gold", name="Ornate Gold", category="Luxury", style="texture",
           textureUrl=FRAME_TEXTURES["ornate_gold"], color="#C4A265",
           defaultWidth=42, finish="gloss", matColor="#F5F1E4", matWidth=30,
           bevelColor="#7A5E25", tags=["luxury", "ornate", "vintage"], isPremium=True),
    _frame(id="royal-vintage", name="Royal Vintage", category="Luxury", style="texture",
           textureUrl=FRAME_TEXTURES["ornate_gold"], color="#A8884F",
           defaultWidth=48, finish="gloss", matColor="#EFE5D2", matWidth=32,
           bevelColor="#6A4E1F", tags=["luxury", "royal"], isPremium=True),
    _frame(id="antique-carved", name="Antique Carved", category="Luxury", style="metallic",
           color="#8A6F3A", accentTone="#D8B970", defaultWidth=36, finish="textured",
           matColor="#F2EAD3", matWidth=28, bevelColor="#4E3E22",
           tags=["luxury", "antique"], isPremium=True),
    _frame(id="gallery-premium", name="Premium Gallery", category="Luxury",
           color="#0A0A0A", defaultWidth=30, finish="satin",
           matColor="#F5F5F0", matWidth=40, bevelColor="#000000",
           tags=["luxury", "gallery"], isPremium=True),
    # ----- Modern / Minimal -----
    _frame(id="minimal-white", name="Minimal White", category="Modern",
           color="#F5F5F0", defaultWidth=12, finish="matte",
           matColor="#FFFFFF", matWidth=24, bevelColor="#D5D5CE",
           tags=["modern", "minimal"]),
    _frame(id="thin-black", name="Thin Black", category="Modern",
           color="#0A0A0A", defaultWidth=8, finish="matte",
           matColor="#F5F5F0", matWidth=24, bevelColor="#000000",
           tags=["modern", "minimal"]),
    _frame(id="scandinavian", name="Scandinavian Oak", category="Modern",
           color="#E8D9B8", defaultWidth=14, finish="matte",
           matColor="#FFFFFF", matWidth=26, bevelColor="#A18A5E",
           tags=["modern", "scandinavian"]),
    _frame(id="floating-edge", name="Floating Edge", category="Modern",
           color="#141414", defaultWidth=6, finish="matte",
           matColor="#0A0A0A", matWidth=10, bevelColor="#000000",
           tags=["modern", "floating"]),
    _frame(id="contemporary-charcoal", name="Charcoal Contemporary", category="Modern",
           color="#2A2A2A", defaultWidth=14, finish="matte",
           matColor="#F5F5F0", matWidth=28, bevelColor="#0A0A0A",
           tags=["modern", "dark"]),
    # ----- Traditional -----
    _frame(id="classic-heritage", name="Classic Heritage", category="Traditional", style="texture",
           textureUrl=FRAME_TEXTURES["walnut"], color="#5C3D26",
           defaultWidth=30, finish="satin", matColor="#F2EAD3", matWidth=36,
           bevelColor="#321F12", tags=["traditional", "heritage"]),
    _frame(id="museum-black", name="Museum Black", category="Traditional",
           color="#0A0A0A", defaultWidth=22, finish="satin",
           matColor="#F5F1E4", matWidth=44, bevelColor="#000000",
           tags=["traditional", "museum"], isPremium=True),
    _frame(id="decorative-walnut", name="Decorative Walnut", category="Traditional", style="texture",
           textureUrl=FRAME_TEXTURES["walnut"], color="#3D2818",
           defaultWidth=28, finish="gloss", matColor="#EFE5D2", matWidth=32,
           bevelColor="#1F140C", tags=["traditional", "decorative"]),
    # ----- Glass / Acrylic -----
    _frame(id="clear-acrylic", name="Clear Acrylic", category="Glass", style="glass",
           color="#E8E8E0", defaultWidth=10, finish="gloss",
           matColor="#FFFFFF", matWidth=22, bevelColor="#BFBFB8",
           tags=["glass", "modern"]),
    _frame(id="museum-glass", name="Museum Glass", category="Glass", style="glass",
           color="#D8D8D2", defaultWidth=8, finish="gloss",
           matColor="#FFFFFF", matWidth=22, bevelColor="#A8A8A2",
           tags=["glass", "museum"], isPremium=True),
    # ----- Canvas -----
    _frame(id="gallery-wrap", name="Gallery Wrap Canvas", category="Canvas", style="canvas",
           color="#F5F1E4", defaultWidth=18, finish="textured",
           matColor="#F5F1E4", matWidth=0, bevelColor="#D5CFBC",
           tags=["canvas", "modern"]),
    _frame(id="stretched-canvas", name="Stretched Canvas", category="Canvas", style="canvas",
           color="#EFE5D2", defaultWidth=22, finish="textured",
           matColor="#EFE5D2", matWidth=0, bevelColor="#B5A78C",
           tags=["canvas", "artisan"]),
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
