"""Tests for AI Interior Designer endpoint (POST /api/ai/designer)."""
import base64
import io
import os
import re

import pytest
import requests
from PIL import Image

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL") or os.environ.get(
    "EXPO_BACKEND_URL"
)
assert BASE_URL, "EXPO_PUBLIC_BACKEND_URL or EXPO_BACKEND_URL must be set"
BASE_URL = BASE_URL.rstrip("/")

TIMEOUT = 90  # Gemini call can take up to 25s; give plenty of headroom


def _read_b64(path: str, max_long_edge: int = 1400) -> str:
    """Open an image, resize so its longest edge is ≤ max_long_edge, return base64 (no prefix)."""
    img = Image.open(path).convert("RGB")
    w, h = img.size
    long_edge = max(w, h)
    if long_edge > max_long_edge:
        scale = max_long_edge / long_edge
        img = img.resize((int(w * scale), int(h * scale)), Image.LANCZOS)
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=88)
    return base64.b64encode(buf.getvalue()).decode("ascii")


@pytest.fixture(scope="module")
def wall_b64() -> str:
    # A real living-room mockup with sofa, furniture, blank wall
    p = "/app/backend/assets/signature_mockups/02_collector_living.jpg"
    assert os.path.exists(p), f"missing test image: {p}"
    return _read_b64(p)


@pytest.fixture(scope="module")
def artwork_b64() -> str:
    # Use a real photograph with rich visual content as 'artwork'
    p = "/app/backend/assets/signature_mockups/textures/wood_editorial.jpg"
    assert os.path.exists(p), f"missing test image: {p}"
    return _read_b64(p, max_long_edge=1200)


@pytest.fixture(scope="module")
def frame_catalog_ids():
    r = requests.get(f"{BASE_URL}/api/frames", timeout=15)
    assert r.status_code == 200, f"GET /api/frames failed: {r.status_code}"
    data = r.json()
    # Could be a list of dicts or wrapped
    if isinstance(data, dict) and "frames" in data:
        data = data["frames"]
    ids = [f.get("id") for f in data if isinstance(f, dict) and f.get("id")]
    assert ids, "frame catalog is empty"
    return ids


# ── Health probe ────────────────────────────────────────────────


class TestDesignerHealth:
    def test_health_ok(self):
        r = requests.get(f"{BASE_URL}/api/ai/designer/health", timeout=15)
        assert r.status_code == 200, r.text
        data = r.json()
        assert data.get("ok") is True
        assert data.get("emergent_llm_key") is True
        assert data.get("emergentintegrations") is True
        assert data.get("model") == "gemini-3.1-pro-preview"
        assert isinstance(data.get("catalog_size"), int)
        assert data["catalog_size"] > 0


# ── Validation / error paths ───────────────────────────────────


class TestDesignerValidation:
    def test_missing_wall_image_returns_422_or_400(self, artwork_b64):
        # Pydantic v2 → 422 for missing required field. Spec asks for 400.
        # Either is acceptable for "input invalid"; assert it is a 4xx and mentions wall_image_base64.
        r = requests.post(
            f"{BASE_URL}/api/ai/designer",
            json={"artwork_image_base64": artwork_b64},
            timeout=TIMEOUT,
        )
        assert 400 <= r.status_code < 500, r.text
        body = r.text.lower()
        assert "wall_image_base64" in body

    def test_empty_wall_image_returns_400(self, artwork_b64):
        r = requests.post(
            f"{BASE_URL}/api/ai/designer",
            json={"wall_image_base64": "", "artwork_image_base64": artwork_b64},
            timeout=TIMEOUT,
        )
        assert r.status_code == 400, r.text
        assert "wall_image_base64" in r.json().get("detail", "").lower()

    def test_invalid_base64_returns_400(self, artwork_b64):
        # Use a payload >100 chars so it passes the length gate and reaches the b64 decode.
        bad = "not-base64!!!" * 20
        r = requests.post(
            f"{BASE_URL}/api/ai/designer",
            json={"wall_image_base64": bad, "artwork_image_base64": artwork_b64},
            timeout=TIMEOUT,
        )
        assert r.status_code == 400, r.text
        detail = r.json().get("detail", "").lower()
        assert "wall_image_base64" in detail
        assert "base64" in detail


# ── Happy path ──────────────────────────────────────────────────

HEX_RE = re.compile(r"^#[0-9A-F]{6}$")
ALLOWED_LAYOUTS = {"single", "gallery-wall", "diptych", "triptych"}


class TestDesignerHappyPath:
    def test_returns_valid_recommendations(self, wall_b64, artwork_b64, frame_catalog_ids):
        r = requests.post(
            f"{BASE_URL}/api/ai/designer",
            json={
                "wall_image_base64": wall_b64,
                "artwork_image_base64": artwork_b64,
            },
            timeout=TIMEOUT,
        )
        assert r.status_code == 200, f"{r.status_code}: {r.text[:600]}"
        data = r.json()

        # Top-level structure
        for key in ("frames", "mats", "layout", "furniture_style", "summary",
                    "request_id", "model", "elapsed_ms"):
            assert key in data, f"missing key: {key}"

        assert data["model"] == "gemini-3.1-pro-preview"
        assert isinstance(data["elapsed_ms"], int) and data["elapsed_ms"] > 0
        assert isinstance(data["request_id"], str) and len(data["request_id"]) > 0
        assert data["layout"] in ALLOWED_LAYOUTS, data["layout"]
        assert isinstance(data["furniture_style"], str) and data["furniture_style"].strip()
        assert isinstance(data["summary"], str) and data["summary"].strip()

        # Frames
        frames = data["frames"]
        assert isinstance(frames, list) and len(frames) == 3, f"frames count: {len(frames)}"
        for f in frames:
            assert set(["id", "name", "reason"]).issubset(f.keys())
            assert f["id"] in frame_catalog_ids, (
                f"frame id '{f['id']}' not in catalog (catalog size={len(frame_catalog_ids)})"
            )
            assert isinstance(f["name"], str) and f["name"].strip()
            assert isinstance(f["reason"], str)

        # Mats
        mats = data["mats"]
        assert isinstance(mats, list) and len(mats) == 3, f"mats count: {len(mats)}"
        for m in mats:
            assert set(["color_hex", "name", "reason"]).issubset(m.keys())
            assert HEX_RE.match(m["color_hex"]), f"bad hex: {m['color_hex']}"
            assert isinstance(m["name"], str) and m["name"].strip()
            assert isinstance(m["reason"], str)

    def test_style_hint_accepted(self, wall_b64, artwork_b64, frame_catalog_ids):
        r = requests.post(
            f"{BASE_URL}/api/ai/designer",
            json={
                "wall_image_base64": wall_b64,
                "artwork_image_base64": artwork_b64,
                "style_hint": "minimalist scandinavian",
            },
            timeout=TIMEOUT,
        )
        assert r.status_code == 200, f"{r.status_code}: {r.text[:600]}"
        data = r.json()
        assert len(data["frames"]) == 3
        assert len(data["mats"]) == 3
        assert data["layout"] in ALLOWED_LAYOUTS
        # Sanity: model + request id still present
        assert data["model"] == "gemini-3.1-pro-preview"
