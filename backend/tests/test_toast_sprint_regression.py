"""
Regression suite for the Sprint 2026-06-29 toast/unmount sprint.

Backend has no new endpoints in this sprint, but the request asks for
a smoke regression sweep across the surfaces the upload flow touches:
  • /api/uploads/image (POST + GET round-trip)
  • /api/designer-projects (CRUD)
  • /api/frames
  • /api/favorites
"""
import base64
import io
import os
import uuid

import pytest
import requests
from PIL import Image

BASE_URL = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")


def _tiny_jpeg_b64() -> str:
    buf = io.BytesIO()
    Image.new("RGB", (32, 32), (200, 120, 60)).save(buf, format="JPEG", quality=80)
    return base64.b64encode(buf.getvalue()).decode("ascii")


@pytest.fixture(scope="module")
def api():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


class TestUploads:
    def test_post_and_get_image(self, api):
        payload = {"base64": _tiny_jpeg_b64(), "ext": "jpg"}
        r = api.post(f"{BASE_URL}/api/uploads/image", json=payload)
        assert r.status_code == 200, r.text
        body = r.json()
        assert "url" in body
        url = body["url"] if body["url"].startswith("http") else f"{BASE_URL}{body['url']}"
        g = requests.get(url)
        assert g.status_code == 200
        assert int(g.headers.get("Content-Length", "0")) > 0


class TestFrames:
    def test_list(self, api):
        r = api.get(f"{BASE_URL}/api/frames")
        assert r.status_code == 200
        data = r.json()
        frames = data if isinstance(data, list) else data.get("frames", [])
        assert len(frames) >= 1


class TestFavorites:
    def test_list(self, api):
        r = api.get(f"{BASE_URL}/api/favorites")
        # Endpoint may require a query param/user, accept 200 or 422.
        assert r.status_code in (200, 422), r.text


class TestDesignerProjectsCRUD:
    """Create -> Get -> Patch -> Delete -> 404 round-trip."""

    def test_full_crud(self, api):
        device_id = f"TEST_device_{uuid.uuid4().hex[:8]}"
        headers = {"X-Device-Id": device_id}
        create_payload = {
            "name": f"TEST_toast_sprint_{uuid.uuid4().hex[:8]}",
            "wallImageUri": "https://example.com/wall.jpg",
            "artworkImageUri": "https://example.com/art.jpg",
            "frames": [],
            "mats": [],
            "layout": "single",
            "furniture_style": "modern",
            "summary": "test",
        }
        c = api.post(f"{BASE_URL}/api/designer-projects", json=create_payload, headers=headers)
        assert c.status_code in (200, 201), c.text
        proj = c.json()
        pid = proj.get("id") or proj.get("_id") or proj.get("project_id")
        assert pid, f"missing id in {proj}"

        g = api.get(f"{BASE_URL}/api/designer-projects/{pid}", headers=headers)
        assert g.status_code == 200
        assert g.json().get("name") == create_payload["name"]

        p = api.patch(
            f"{BASE_URL}/api/designer-projects/{pid}",
            json={"name": create_payload["name"] + "_upd"},
            headers=headers,
        )
        assert p.status_code in (200, 204)
        g2 = api.get(f"{BASE_URL}/api/designer-projects/{pid}", headers=headers)
        assert g2.json().get("name", "").endswith("_upd")

        d = api.delete(f"{BASE_URL}/api/designer-projects/{pid}", headers=headers)
        assert d.status_code in (200, 204)
        g3 = api.get(f"{BASE_URL}/api/designer-projects/{pid}", headers=headers)
        assert g3.status_code == 404
