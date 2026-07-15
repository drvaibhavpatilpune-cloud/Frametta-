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


# ── AI Designer tests — REMOVED sprint 2026-07-09-i ──
# The AI Designer route (`POST /api/ai/designer` + `/health`) has
# been deprecated per the architectural consolidation directive.
# All associated test classes (`TestAiDesignerMockShortCircuit`,
# `_designer_payload`, `_TINY_PNG` fixture) have been removed from
# this file. Frame-catalogue tests above are unaffected.
