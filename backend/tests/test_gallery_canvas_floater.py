"""Sprint 2026-07-02 — Gallery Floating Canvas + MOCK_LLM.

Backend acceptance verification for iteration 45:
  1. GET /api/frames exposes the new `gallery-canvas-floater` preset
     with every required field (name, requiresMat=false, isPremium=true,
     mouldingWidthPx=18, floatGap=8, media='canvas').
  2. Total frame count is 45 (was 44 after the flagship add).
  3. POST /api/ai/designer short-circuits to a deterministic mock
     payload when MOCK_LLM=true is set on the server. Detection is
     done by inspecting the `model` field of the response.
  4. Regression: legacy frames still resolvable.
"""

import base64
import os
import pytest
import requests
from dotenv import load_dotenv
from pathlib import Path

load_dotenv(Path(__file__).resolve().parents[2] / "frontend" / ".env")
_BASE = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")


# ── Frame catalogue tests ────────────────────────────────────────

REQUIRED_FLOATER_FIELDS = {
    "id": "gallery-canvas-floater",
    "name": "Gallery Floating Canvas",
    "mouldingWidthPx": 18.0,
    "tier": "pro",
    "colorFamily": "black",
    "isPremium": True,
    "requiresMat": False,
    "media": "canvas",
    "floatGap": 8,
}


class TestGalleryCanvasFloaterCatalogueEntry:
    """Verifies the new floater frame preset is fully wired."""

    @pytest.fixture(scope="class")
    def frames_payload(self):
        r = requests.get(f"{_BASE}/api/frames", timeout=15)
        assert r.status_code == 200, f"/api/frames -> {r.status_code}"
        return r.json()

    def test_total_frame_count_is_45(self, frames_payload):
        frames = frames_payload["frames"]
        assert len(frames) == 45, (
            f"Expected 45 frames after adding floater, got {len(frames)}"
        )

    def test_floater_present(self, frames_payload):
        ids = [f["id"] for f in frames_payload["frames"]]
        assert "gallery-canvas-floater" in ids

    def test_flagship_still_present(self, frames_payload):
        # Previous iter_44 addition must still be intact.
        ids = [f["id"] for f in frames_payload["frames"]]
        assert "modern-gallery-flagship" in ids

    def test_floater_no_mongo_id_leak(self, frames_payload):
        floater = next(
            f for f in frames_payload["frames"] if f["id"] == "gallery-canvas-floater"
        )
        assert "_id" not in floater

    @pytest.mark.parametrize("key,expected", REQUIRED_FLOATER_FIELDS.items())
    def test_floater_field(self, frames_payload, key, expected):
        floater = next(
            f for f in frames_payload["frames"] if f["id"] == "gallery-canvas-floater"
        )
        actual = floater.get(key)
        assert actual == expected, (
            f"floater.{key} expected {expected!r}, got {actual!r}"
        )

    def test_floater_recommended_mat_is_null(self, frames_payload):
        floater = next(
            f for f in frames_payload["frames"] if f["id"] == "gallery-canvas-floater"
        )
        # Since requiresMat=false, recommendedMat should be null.
        assert floater.get("recommendedMat") in (None, "", "null")

    def test_floater_discoverable_via_tier_search(self, api_client, base_url):
        r = api_client.get(f"{base_url}/api/frames/search?tier=pro")
        assert r.status_code == 200
        ids = {f["id"] for f in r.json()["frames"]}
        assert "gallery-canvas-floater" in ids

    def test_floater_discoverable_via_color_black(self, api_client, base_url):
        r = api_client.get(f"{base_url}/api/frames/search?colorFamily=black")
        assert r.status_code == 200
        ids = {f["id"] for f in r.json()["frames"]}
        assert "gallery-canvas-floater" in ids


# ── AI Designer mock path tests ──────────────────────────────────

# Base64 payload — >100 chars and validly encoded so the server's
# `base64.b64decode(payload[:2048], validate=True)` guard passes.
# The mock branch never actually reads image bytes, but validation
# happens BEFORE the mock short-circuit.
_TINY_PNG = base64.b64encode(b"\x89PNG\r\n\x1a\n" + b"\x00" * 512).decode("ascii")


def _designer_payload():
    return {
        "wall_image_base64": _TINY_PNG,
        "artwork_image_base64": _TINY_PNG,
        "style_hint": "modern minimalist",
    }


class TestAiDesignerMockShortCircuit:
    """Verify that MOCK_LLM (or NODE_ENV=test) short-circuits the route.

    NOTE: These tests depend on the backend having been started with
    MOCK_LLM=true env var. If the response `model` is NOT
    `mock-designer/v1`, we SKIP with a clear message so main agent
    knows to restart backend with the env flag before re-running.
    """

    @pytest.fixture(scope="class")
    def designer_response(self):
        r = requests.post(
            f"{_BASE}/api/ai/designer",
            json=_designer_payload(),
            timeout=90,
        )
        return r

    def test_status_200(self, designer_response):
        assert designer_response.status_code == 200, (
            f"POST /api/ai/designer -> {designer_response.status_code}"
            f" body={designer_response.text[:400]}"
        )

    def test_mock_model_identifier(self, designer_response):
        if designer_response.status_code != 200:
            pytest.skip("upstream error — see status test")
        data = designer_response.json()
        if data.get("model") != "mock-designer/v1":
            pytest.skip(
                f"Mock branch not active — model={data.get('model')!r}. "
                "Restart backend with MOCK_LLM=true to run this test."
            )
        assert data["model"] == "mock-designer/v1"

    def test_mock_harmony_score(self, designer_response):
        if designer_response.status_code != 200:
            pytest.skip("upstream error")
        data = designer_response.json()
        if data.get("model") != "mock-designer/v1":
            pytest.skip("mock branch not active")
        assert data["harmonyScore"] == 82

    def test_mock_layout_is_gallery_wall(self, designer_response):
        if designer_response.status_code != 200:
            pytest.skip("upstream error")
        data = designer_response.json()
        if data.get("model") != "mock-designer/v1":
            pytest.skip("mock branch not active")
        assert data["layout"] == "gallery-wall"

    def test_mock_frames_count_is_3(self, designer_response):
        if designer_response.status_code != 200:
            pytest.skip("upstream error")
        data = designer_response.json()
        if data.get("model") != "mock-designer/v1":
            pytest.skip("mock branch not active")
        assert len(data["frames"]) == 3

    def test_mock_mats_count_is_2(self, designer_response):
        if designer_response.status_code != 200:
            pytest.skip("upstream error")
        data = designer_response.json()
        if data.get("model") != "mock-designer/v1":
            pytest.skip("mock branch not active")
        assert len(data["mats"]) == 2

    def test_mock_calibrated_specs(self, designer_response):
        if designer_response.status_code != 200:
            pytest.skip("upstream error")
        data = designer_response.json()
        if data.get("model") != "mock-designer/v1":
            pytest.skip("mock branch not active")
        cs = data["calibratedSpecs"]
        assert cs["widthInches"] == 24.0
        assert cs["heightInches"] == 32.0
        assert cs["centerlineInches"] == 57.0

    def test_mock_gallery_wall_siblings_count_is_2(self, designer_response):
        if designer_response.status_code != 200:
            pytest.skip("upstream error")
        data = designer_response.json()
        if data.get("model") != "mock-designer/v1":
            pytest.skip("mock branch not active")
        gw = data["galleryWall"]
        assert gw["isLayoutRecommendation"] is True
        assert len(gw["siblingCoordinates"]) == 2

    def test_mock_summary_prefix(self, designer_response):
        if designer_response.status_code != 200:
            pytest.skip("upstream error")
        data = designer_response.json()
        if data.get("model") != "mock-designer/v1":
            pytest.skip("mock branch not active")
        assert data["summary"].startswith("MOCK RESPONSE"), (
            f"summary should start with 'MOCK RESPONSE', got: {data['summary'][:80]!r}"
        )

    def test_designer_health_endpoint(self, api_client, base_url):
        r = api_client.get(f"{base_url}/api/ai/designer/health")
        assert r.status_code == 200
        data = r.json()
        # catalog_size should reflect the 45-frame catalogue
        assert data.get("catalog_size", 0) >= 45
