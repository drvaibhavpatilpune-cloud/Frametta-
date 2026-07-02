"""Sprint 2026-07-02 — Modern Gallery Black flagship preset.

Verifies that the new `modern-gallery-flagship` frame is present in the
public `/api/frames` catalogue with every required attribute exposed to
the mobile client (matWidth 40, matColor #fbfbfa, colorHex #15151a,
tier=pro, featured=true, premium* flags, mouldingWidthPx=12).
"""

import os
import pytest
import requests
from dotenv import load_dotenv
from pathlib import Path

load_dotenv(Path(__file__).resolve().parents[2] / "frontend" / ".env")
_BASE = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")


REQUIRED_TOP_LEVEL = {
    "id": "modern-gallery-flagship",
    "name": "Modern Gallery Black",
    "colorHex": "#15151a",
    "matColor": "#fbfbfa",
    "matWidth": 40,
    "mouldingWidthPx": 12.0,
    "tier": "pro",
    "featured": True,
    "colorFamily": "black",
}

REQUIRED_FLAGSHIP_FLAGS = {
    "premiumShadowStack": True,
    "premiumBevelCutout": True,
    "requiresMat": True,
    "isPremium": True,
}


class TestModernGalleryFlagshipCatalogueEntry:
    """/api/frames must include the new flagship with all fields."""

    @pytest.fixture(scope="class")
    def frames_payload(self):
        r = requests.get(f"{_BASE}/api/frames", timeout=15)
        assert r.status_code == 200, f"/api/frames -> {r.status_code}"
        return r.json()

    def test_total_frame_count_is_at_least_44(self, frames_payload):
        frames = frames_payload["frames"]
        # After iteration 45 the catalogue holds 45 frames; keep this
        # forward-compatible so future additive sprints don't break.
        assert len(frames) >= 44, (
            f"Expected >=44 frames after adding flagship, got {len(frames)}"
        )

    def test_flagship_frame_present(self, frames_payload):
        ids = [f["id"] for f in frames_payload["frames"]]
        assert "modern-gallery-flagship" in ids, (
            "modern-gallery-flagship missing from /api/frames catalogue"
        )

    def test_flagship_no_mongo_id_leak(self, frames_payload):
        flag = next(
            f for f in frames_payload["frames"]
            if f["id"] == "modern-gallery-flagship"
        )
        assert "_id" not in flag, "Mongo _id leaked into API response"

    @pytest.mark.parametrize("key,expected", REQUIRED_TOP_LEVEL.items())
    def test_flagship_top_level_field(self, frames_payload, key, expected):
        flag = next(
            f for f in frames_payload["frames"]
            if f["id"] == "modern-gallery-flagship"
        )
        actual = flag.get(key)
        assert actual == expected, (
            f"flagship.{key} expected {expected!r}, got {actual!r}"
        )

    @pytest.mark.parametrize("flag_key,expected", REQUIRED_FLAGSHIP_FLAGS.items())
    def test_flagship_render_flags_exposed(
        self, frames_payload, flag_key, expected
    ):
        """The four premium render flags must be readable by the client.

        The backend flattens `renderConfig.*` onto the top-level frame
        object, so `premiumShadowStack`, `premiumBevelCutout`,
        `requiresMat`, `isPremium` are exposed at the top level."""
        flag = next(
            f for f in frames_payload["frames"]
            if f["id"] == "modern-gallery-flagship"
        )
        actual = flag.get(flag_key)
        assert actual == expected, (
            f"flagship flag {flag_key!r} expected {expected!r}, got {actual!r}"
        )


class TestNoRegressionOtherFrames:
    """The additive change must not break existing frames."""

    def test_gallery_black_still_present(self, api_client, base_url):
        r = api_client.get(f"{base_url}/api/frames")
        assert r.status_code == 200
        ids = {f["id"] for f in r.json()["frames"]}
        # Spot-check a handful of critical legacy ids that the app
        # explicitly branches on in SkiaTemplateCanvas.tsx and elsewhere.
        for expected in [
            "gallery-black",
            "gallery-black-wide",
            "gallery-white",
            "scandinavian-oak",
            "charcoal-black",
        ]:
            assert expected in ids, f"regression: {expected} missing"

    def test_popular_endpoint_still_works(self, api_client, base_url):
        r = api_client.get(f"{base_url}/api/frames/popular?limit=5")
        assert r.status_code == 200
        assert len(r.json()["frames"]) == 5

    def test_search_pro_tier_includes_flagship(self, api_client, base_url):
        r = api_client.get(f"{base_url}/api/frames/search?tier=pro")
        assert r.status_code == 200
        ids = {f["id"] for f in r.json()["frames"]}
        assert "modern-gallery-flagship" in ids, (
            "flagship should be discoverable via tier=pro search"
        )

    def test_search_color_black_includes_flagship(self, api_client, base_url):
        r = api_client.get(f"{base_url}/api/frames/search?colorFamily=black")
        assert r.status_code == 200
        ids = {f["id"] for f in r.json()["frames"]}
        assert "modern-gallery-flagship" in ids, (
            "flagship should be discoverable via colorFamily=black search"
        )
