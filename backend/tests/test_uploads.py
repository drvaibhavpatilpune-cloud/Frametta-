"""Tests for /api/uploads/* — hosted content-addressable image upload.

Sprint 2026-06-29 (P1 follow-up). Validates:
  • POST happy path: tiny JPEG base64 → url, sha256, bytes.
  • GET happy path: round-trips identical bytes with image/jpeg MIME.
  • Validation guards: empty payload, unsupported ext, oversized payload.
  • Path-traversal guard on GET.
  • Idempotent dedupe (same bytes → same sha256 filename).
  • Designer-projects CRUD smoke (regression guard).
"""
import base64
import hashlib
import os
import uuid

import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "").rstrip("/")
if not BASE_URL:
    # Fallback to frontend env file directly.
    try:
        with open("/app/frontend/.env", "r", encoding="utf-8") as fh:
            for line in fh:
                if line.startswith("EXPO_PUBLIC_BACKEND_URL="):
                    BASE_URL = line.split("=", 1)[1].strip().strip('"').rstrip("/")
                    break
    except Exception:
        pass

assert BASE_URL, "EXPO_PUBLIC_BACKEND_URL not configured"


# A real (very tiny) JPEG so backend "decoded < 64 bytes" guard doesn't trip.
# 125-byte JFIF JPEG of a 1x1 pixel.
_TINY_JPEG_B64 = (
    "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0a"
    "HBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIy"
    "MjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIA"
    "AhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQA"
    "AAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3"
    "ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWm"
    "p6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/9oADAMB"
    "AAIRAxEAPwD3+iiigD//2Q=="
)
_TINY_JPEG_BYTES = base64.b64decode(_TINY_JPEG_B64)
_TINY_JPEG_SHA = hashlib.sha256(_TINY_JPEG_BYTES).hexdigest()


@pytest.fixture(scope="module")
def api():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


# ────────────────────────────────────────────────────────────────────
#   Happy path
# ────────────────────────────────────────────────────────────────────
class TestUploadHappyPath:
    def test_post_tiny_jpeg_returns_url_and_sha(self, api):
        r = api.post(
            f"{BASE_URL}/api/uploads/image",
            json={"base64": _TINY_JPEG_B64, "ext": "jpg"},
        )
        assert r.status_code == 200, r.text
        data = r.json()
        assert "url" in data and "sha256" in data and "bytes" in data
        assert data["url"] == f"/api/uploads/{_TINY_JPEG_SHA}.jpg"
        assert data["sha256"] == _TINY_JPEG_SHA
        assert data["bytes"] == len(_TINY_JPEG_BYTES)
        assert data["bytes"] > 0

    def test_get_uploaded_bytes_roundtrip(self, api):
        # Ensure the file exists by re-uploading (idempotent).
        api.post(
            f"{BASE_URL}/api/uploads/image",
            json={"base64": _TINY_JPEG_B64, "ext": "jpg"},
        )
        filename = f"{_TINY_JPEG_SHA}.jpg"
        r = requests.get(f"{BASE_URL}/api/uploads/{filename}")
        assert r.status_code == 200, r.text
        assert r.headers.get("content-type", "").startswith("image/jpeg")
        assert r.content == _TINY_JPEG_BYTES
        # sha256 of returned bytes matches.
        assert hashlib.sha256(r.content).hexdigest() == _TINY_JPEG_SHA

    def test_jpeg_alias_accepted(self, api):
        # ext="jpeg" should be normalized to "jpg".
        r = api.post(
            f"{BASE_URL}/api/uploads/image",
            json={"base64": _TINY_JPEG_B64, "ext": "jpeg"},
        )
        assert r.status_code == 200
        assert r.json()["url"].endswith(".jpg")

    def test_data_url_prefix_stripped(self, api):
        prefixed = "data:image/jpeg;base64," + _TINY_JPEG_B64
        r = api.post(
            f"{BASE_URL}/api/uploads/image",
            json={"base64": prefixed, "ext": "jpg"},
        )
        assert r.status_code == 200
        assert r.json()["sha256"] == _TINY_JPEG_SHA


# ────────────────────────────────────────────────────────────────────
#   Validation guards
# ────────────────────────────────────────────────────────────────────
class TestUploadValidation:
    def test_empty_base64_returns_400(self, api):
        r = api.post(
            f"{BASE_URL}/api/uploads/image", json={"base64": "", "ext": "jpg"}
        )
        assert r.status_code == 400, r.text

    def test_unsupported_ext_bmp_returns_400(self, api):
        r = api.post(
            f"{BASE_URL}/api/uploads/image",
            json={"base64": _TINY_JPEG_B64, "ext": "bmp"},
        )
        assert r.status_code == 400, r.text
        assert "Unsupported" in r.text or "ext" in r.text.lower()

    def test_oversized_payload_returns_413(self, api):
        # 13 MB of base64 text — over the 12 MB cap.
        huge = "A" * (13 * 1024 * 1024)
        r = api.post(
            f"{BASE_URL}/api/uploads/image",
            json={"base64": huge, "ext": "jpg"},
        )
        assert r.status_code == 413, f"expected 413, got {r.status_code}: {r.text[:200]}"

    def test_tiny_decoded_returns_400(self, api):
        # Decoded < 64 bytes → 400.
        r = api.post(
            f"{BASE_URL}/api/uploads/image",
            json={"base64": base64.b64encode(b"hi").decode(), "ext": "jpg"},
        )
        assert r.status_code == 400


# ────────────────────────────────────────────────────────────────────
#   Path-traversal guard on GET
# ────────────────────────────────────────────────────────────────────
class TestUploadPathTraversal:
    def test_get_dotdot_returns_400_or_404(self):
        # Some servers normalize the URL before routing — accept either
        # 400 (explicit guard) or 404 (path didn't match the route).
        r = requests.get(f"{BASE_URL}/api/uploads/../etc/passwd")
        assert r.status_code in (400, 404), r.status_code

    def test_get_unknown_filename_returns_404(self):
        bogus = f"{uuid.uuid4().hex}.jpg"
        r = requests.get(f"{BASE_URL}/api/uploads/{bogus}")
        assert r.status_code == 404


# ────────────────────────────────────────────────────────────────────
#   Idempotent dedupe
# ────────────────────────────────────────────────────────────────────
class TestUploadDedupe:
    def test_same_bytes_same_sha(self, api):
        r1 = api.post(
            f"{BASE_URL}/api/uploads/image",
            json={"base64": _TINY_JPEG_B64, "ext": "jpg"},
        )
        r2 = api.post(
            f"{BASE_URL}/api/uploads/image",
            json={"base64": _TINY_JPEG_B64, "ext": "jpg"},
        )
        assert r1.status_code == 200 and r2.status_code == 200
        assert r1.json()["sha256"] == r2.json()["sha256"]
        assert r1.json()["url"] == r2.json()["url"]


# ────────────────────────────────────────────────────────────────────
#   Designer projects regression (CRUD still works)
# ────────────────────────────────────────────────────────────────────
class TestDesignerProjectsRegression:
    def test_designer_project_crud_smoke(self, api):
        device_id = f"TEST_iter32_{uuid.uuid4().hex[:8]}"
        headers = {"Content-Type": "application/json", "X-Device-Id": device_id}

        # List → empty.
        r = requests.get(f"{BASE_URL}/api/designer-projects", headers=headers)
        assert r.status_code == 200, r.text
        assert r.json().get("projects") == []

        # Create.
        payload = {"name": "TEST_iter32_upload_regression"}
        r = requests.post(
            f"{BASE_URL}/api/designer-projects", json=payload, headers=headers
        )
        assert r.status_code == 200, r.text
        proj = r.json()
        assert proj["name"] == payload["name"]
        assert proj["deviceId"] == device_id
        pid = proj["id"]

        # Get.
        r = requests.get(
            f"{BASE_URL}/api/designer-projects/{pid}", headers=headers
        )
        assert r.status_code == 200
        assert r.json()["id"] == pid

        # Patch.
        r = requests.patch(
            f"{BASE_URL}/api/designer-projects/{pid}",
            json={"name": "TEST_iter32_renamed"},
            headers=headers,
        )
        assert r.status_code == 200
        assert r.json()["name"] == "TEST_iter32_renamed"

        # Delete.
        r = requests.delete(
            f"{BASE_URL}/api/designer-projects/{pid}", headers=headers
        )
        assert r.status_code == 200
        assert r.json().get("deleted") is True

        # Verify gone.
        r = requests.get(
            f"{BASE_URL}/api/designer-projects/{pid}", headers=headers
        )
        assert r.status_code == 404
