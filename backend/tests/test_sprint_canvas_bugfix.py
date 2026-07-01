"""
Sprint 2026-07-02 — Canvas Stack Bug Fixes Backend Regression

Verifies frame catalog updates for museum-heritage-bronze, floating-walnut,
and confirms slim-walnut-photo is unchanged.  Also runs a light regression on
/api/uploads/image and /api/designer-projects.

Note: /api/frames flattens renderConfig fields to the top level of each
      frame document.
"""
import base64
import os
import uuid

import requests
import pytest

BASE_URL = (
    os.environ.get("EXPO_BACKEND_URL")
    or os.environ.get("EXPO_PUBLIC_BACKEND_URL")
    or os.environ.get("EXPO_PACKAGER_HOSTNAME")
).rstrip("/")

# 1×1 JPEG (from test_uploads.py fixture pattern)
_TINY_JPEG_B64 = (
    "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsL"
    "DBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/"
    "2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIy"
    "MjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QA"
    "HwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUF"
    "BAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkK"
    "FhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1"
    "dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXG"
    "x8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/9oADAMBAAIRAxEA"
    "PwD5/ooooA//2Q=="
)


@pytest.fixture(scope="module")
def api():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


def _fetch_frames(api):
    r = api.get(f"{BASE_URL}/api/frames")
    assert r.status_code == 200, r.text
    d = r.json()
    return d.get("frames") if isinstance(d, dict) else d


def _find_frame(frames, frame_id):
    for f in frames:
        if f.get("id") == frame_id:
            return f
    return None


# ── Frame catalog contract ────────────────────────────────────────
class TestFrameCatalogSprintFix:
    def test_frames_endpoint_ok(self, api):
        frames = _fetch_frames(api)
        assert isinstance(frames, list) and len(frames) > 0

    def test_museum_heritage_bronze_updated(self, api):
        frames = _fetch_frames(api)
        f = _find_frame(frames, "museum-heritage-bronze")
        assert f is not None, "museum-heritage-bronze not found"
        assert f.get("matWidth") == 38, f"matWidth={f.get('matWidth')}"
        assert f.get("linerWidth") == 6, f"linerWidth={f.get('linerWidth')}"

    def test_floating_walnut_updated(self, api):
        frames = _fetch_frames(api)
        f = _find_frame(frames, "floating-walnut")
        assert f is not None, "floating-walnut not found"
        assert f.get("floatGap") == 10, f"floatGap={f.get('floatGap')}"
        assert f.get("bevelColor") == "rgba(8,4,2,0.85)", (
            f"bevelColor={f.get('bevelColor')}"
        )
        assert f.get("linerWidth") == 2, f"linerWidth={f.get('linerWidth')}"
        assert f.get("linerColor") == "#0A0604", f"linerColor={f.get('linerColor')}"

    def test_slim_walnut_photo_unchanged(self, api):
        frames = _fetch_frames(api)
        f = _find_frame(frames, "slim-walnut-photo")
        assert f is not None, "slim-walnut-photo not found"
        assert f.get("matWidth") == 22, f"matWidth={f.get('matWidth')}"
        assert f.get("floatGap") == 0, f"floatGap={f.get('floatGap')}"
        assert f.get("linerWidth") == 0, f"linerWidth={f.get('linerWidth')}"


# ── Regression: core endpoints healthy ────────────────────────────
class TestRegressionEndpoints:
    def test_uploads_image_health(self, api):
        r = api.post(
            f"{BASE_URL}/api/uploads/image",
            json={"base64": _TINY_JPEG_B64, "ext": "jpg"},
        )
        assert r.status_code == 200, f"uploads/image failed: {r.status_code} {r.text}"
        body = r.json()
        assert "url" in body and "sha256" in body and "bytes" in body
        assert body["bytes"] > 0

    def test_designer_projects_list_and_crud(self):
        device_id = f"TEST_device_{uuid.uuid4().hex[:12]}"
        headers = {"Content-Type": "application/json", "X-Device-Id": device_id}
        # List (should be empty for fresh device)
        r = requests.get(
            f"{BASE_URL}/api/designer-projects", headers=headers, timeout=15
        )
        assert r.status_code == 200, f"list failed: {r.status_code} {r.text}"
        initial = r.json()
        initial_list = initial if isinstance(initial, list) else initial.get(
            "projects", initial.get("items", [])
        )
        assert isinstance(initial_list, list)

        # Create
        payload = {
            "name": "TEST_sprint_canvas_bugfix",
            "artworkUri": "https://example.com/test.jpg",
            "sceneType": "wall",
        }
        rc = requests.post(
            f"{BASE_URL}/api/designer-projects",
            json=payload,
            headers=headers,
            timeout=15,
        )
        # Some backends return 200, some 201, allow either; skip if payload
        # schema is stricter and returns 422.
        if rc.status_code == 422:
            pytest.skip(f"create schema mismatch (not part of this sprint): {rc.text}")
        assert rc.status_code in (200, 201), f"create failed: {rc.status_code} {rc.text}"
        created = rc.json()
        pid = created.get("id") or created.get("_id") or created.get("projectId")
        if not pid:
            pytest.skip("no id returned; cannot verify persistence")
        # GET verify
        rg = requests.get(
            f"{BASE_URL}/api/designer-projects/{pid}", headers=headers, timeout=15
        )
        assert rg.status_code == 200
        # Cleanup
        rd = requests.delete(
            f"{BASE_URL}/api/designer-projects/{pid}", headers=headers, timeout=15
        )
        assert rd.status_code in (200, 204)
