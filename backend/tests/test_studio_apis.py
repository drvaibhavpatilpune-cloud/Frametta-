"""Premium Mockup Studio + Custom Studio backend API tests.

Verifies:
 - /api/templates returns the curated Damask template (1 entry minimum).
 - /api/frames returns 43 frames consumed by Custom Studio frame picker.
"""
import os
import pytest
import requests

BASE_URL = os.environ.get(
    "EXPO_PUBLIC_BACKEND_URL",
    "https://luxury-frame-2.preview.emergentagent.com",
).rstrip("/")


@pytest.fixture
def api_client():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


# ── Templates ────────────────────────────────────────────────────
class TestTemplates:
    def test_templates_endpoint_ok(self, api_client):
        r = api_client.get(f"{BASE_URL}/api/templates", timeout=20)
        assert r.status_code == 200

    def test_templates_payload_shape(self, api_client):
        r = api_client.get(f"{BASE_URL}/api/templates", timeout=20)
        data = r.json()
        assert "templates" in data
        assert "total" in data
        assert isinstance(data["templates"], list)
        assert data["total"] >= 1

    def test_damask_template_present(self, api_client):
        r = api_client.get(f"{BASE_URL}/api/templates", timeout=20)
        data = r.json()
        ids = [t["id"] for t in data["templates"]]
        assert "3d-interior-with-blank-picture-hanging-damask-wallpaper" in ids

    def test_template_geometry_fields(self, api_client):
        r = api_client.get(f"{BASE_URL}/api/templates", timeout=20)
        tpl = r.json()["templates"][0]
        for k in ("id", "name", "imageUrl", "imageWidth", "imageHeight", "frameOpening"):
            assert k in tpl, f"missing field {k}"
        fo = tpl["frameOpening"]
        for corner in ("topLeft", "topRight", "bottomRight", "bottomLeft"):
            assert corner in fo
            assert len(fo[corner]) == 2

    def test_template_no_mongo_id_leak(self, api_client):
        r = api_client.get(f"{BASE_URL}/api/templates", timeout=20)
        for tpl in r.json()["templates"]:
            assert "_id" not in tpl

    # Sprint 2026-06-22-i — single-template GET used by template-canvas screen
    def test_get_gallery_spotlight_gold_frame_template(self, api_client):
        r = api_client.get(
            f"{BASE_URL}/api/templates/gallery-spotlight-gold-frame", timeout=20
        )
        assert r.status_code == 200, f"got {r.status_code}: {r.text[:200]}"
        tpl = r.json()
        assert tpl["id"] == "gallery-spotlight-gold-frame"
        for k in ("name", "imageUrl", "imageWidth", "imageHeight", "frameOpening"):
            assert k in tpl, f"missing field {k}"
        assert "_id" not in tpl


# ── Frames (43-frame catalog used by Custom Studio) ───────────────
class TestFrames:
    def test_frames_endpoint_ok(self, api_client):
        r = api_client.get(f"{BASE_URL}/api/frames", timeout=20)
        assert r.status_code == 200

    def test_frames_count_is_43(self, api_client):
        r = api_client.get(f"{BASE_URL}/api/frames", timeout=20)
        data = r.json()
        items = data.get("frames") if isinstance(data, dict) else data
        assert isinstance(items, list)
        assert len(items) == 43, f"expected 43 frames, got {len(items)}"

    def test_frame_renderer_fields(self, api_client):
        """Custom Studio reads colorHex|color and mouldingWidthPx|defaultWidth."""
        r = api_client.get(f"{BASE_URL}/api/frames", timeout=20)
        items = r.json().get("frames", [])
        for f in items[:5]:
            assert "id" in f and "name" in f
            assert ("colorHex" in f) or ("color" in f)
            assert ("mouldingWidthPx" in f) or ("defaultWidth" in f)

    def test_frame_no_mongo_id_leak(self, api_client):
        r = api_client.get(f"{BASE_URL}/api/frames", timeout=20)
        for f in r.json().get("frames", []):
            assert "_id" not in f
