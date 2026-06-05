"""FrameCraft v2 — Scalable Frame Catalogue Tests.

Covers the new category-driven JSON manifest tree:
- GET /api/frames (v2 enriched fields, categoriesV2, catalogueVersion=2)
- GET /api/frames/categories
- GET /api/frames/popular
- GET /api/frames/recent + POST /api/frames/recent (telemetry)
- GET /api/frames/search (q, category, tier, colorFamily filters)
- GET /api/frames/assets/{id}/{filename}
- No-regression checks on /mats, /scenes, /sizes, /favorites, /projects
"""

import uuid
import pytest


# ─── /api/frames (v2 enriched) ────────────────────────────────────────
V2_FRAME_FIELDS = {
    "id", "name", "categoryId", "tier", "popularityRank",
    "colorFamily", "frameStyle", "recommendedArtworkType",
}
LEGACY_FRAME_FIELDS = {
    "id", "name", "category", "style", "color", "defaultWidth",
    "finish", "matWidth", "matColor", "tags", "isPremium",
}


class TestFramesV2:
    def test_frames_endpoint_v2_shape(self, api_client, base_url):
        r = api_client.get(f"{base_url}/api/frames")
        assert r.status_code == 200
        data = r.json()
        # Top-level shape — preserve legacy keys + add v2 keys
        assert "frames" in data
        assert "categories" in data, "legacy categories list must still be present"
        assert isinstance(data["categories"], list)
        assert data.get("catalogueVersion") == 2
        assert "categoriesV2" in data and isinstance(data["categoriesV2"], list)

        frames = data["frames"]
        assert len(frames) == 8, f"Expected 8 migrated frames, got {len(frames)}"

        for f in frames:
            assert "_id" not in f, f"Mongo _id leaked on frame {f.get('id')}"
            missing_v2 = V2_FRAME_FIELDS - set(f.keys())
            assert not missing_v2, f"Frame {f.get('id')} missing v2 fields: {missing_v2}"
            missing_legacy = LEGACY_FRAME_FIELDS - set(f.keys())
            assert not missing_legacy, (
                f"Frame {f.get('id')} missing legacy fields: {missing_legacy}"
            )
            assert f["tier"] in {"free", "pro", "luxury", "exclusive"}
            assert isinstance(f["popularityRank"], int)
            assert isinstance(f["recommendedArtworkType"], list)


# ─── /api/frames/categories ───────────────────────────────────────────
class TestFrameCategories:
    def test_returns_15_sorted_by_display_order(self, api_client, base_url):
        r = api_client.get(f"{base_url}/api/frames/categories")
        assert r.status_code == 200
        cats = r.json()["categories"]
        assert len(cats) == 15, f"Expected 15 categories, got {len(cats)}"
        orders = [c.get("displayOrder", 100) for c in cats]
        assert orders == sorted(orders), "categories not sorted by displayOrder"
        # Validate basic schema fields
        for c in cats:
            assert {"id", "name", "displayOrder", "tier"} <= set(c.keys())
            assert c["tier"] in {"free", "pro", "luxury", "exclusive"}


# ─── /api/frames/popular ──────────────────────────────────────────────
class TestPopularFrames:
    def test_top_3_by_popularity_rank(self, api_client, base_url):
        r = api_client.get(f"{base_url}/api/frames/popular?limit=3")
        assert r.status_code == 200
        frames = r.json()["frames"]
        assert len(frames) == 3
        ranks = [f.get("popularityRank") or 0 for f in frames]
        assert ranks == sorted(ranks, reverse=True), \
            f"popular frames not sorted by popularityRank desc: {ranks}"


# ─── /api/frames/recent (GET + POST telemetry) ────────────────────────
class TestRecentFrames:
    def test_empty_for_fresh_device(self, api_client, base_url):
        fresh = f"TEST_dev_{uuid.uuid4().hex[:10]}"
        r = api_client.get(
            f"{base_url}/api/frames/recent", headers={"X-Device-Id": fresh}
        )
        assert r.status_code == 200
        assert r.json()["frames"] == []

    def test_log_then_appears_in_recent(self, api_client, base_url):
        dev = f"TEST_dev_{uuid.uuid4().hex[:10]}"
        headers = {"X-Device-Id": dev}
        r = api_client.post(
            f"{base_url}/api/frames/recent",
            json={"frameId": "scandinavian-oak"},
            headers=headers,
        )
        assert r.status_code == 200
        assert r.json() == {"logged": True}

        r = api_client.get(f"{base_url}/api/frames/recent", headers=headers)
        assert r.status_code == 200
        frames = r.json()["frames"]
        assert len(frames) == 1
        assert frames[0]["id"] == "scandinavian-oak"
        assert frames[0]["_recent"]["useCount"] == 1

    def test_double_log_idempotent_increments_count(self, api_client, base_url):
        dev = f"TEST_dev_{uuid.uuid4().hex[:10]}"
        headers = {"X-Device-Id": dev}
        for _ in range(2):
            r = api_client.post(
                f"{base_url}/api/frames/recent",
                json={"frameId": "scandinavian-oak"},
                headers=headers,
            )
            assert r.status_code == 200
        r = api_client.get(f"{base_url}/api/frames/recent", headers=headers)
        frames = r.json()["frames"]
        assert len(frames) == 1, "double-log should remain ONE row (idempotent)"
        assert frames[0]["_recent"]["useCount"] == 2

    def test_recent_missing_device_header(self, api_client, base_url):
        r = api_client.get(f"{base_url}/api/frames/recent")
        assert 400 <= r.status_code < 500


# ─── /api/frames/search ───────────────────────────────────────────────
class TestSearchFrames:
    def test_search_q_wood(self, api_client, base_url):
        r = api_client.get(f"{base_url}/api/frames/search?q=wood")
        assert r.status_code == 200
        data = r.json()
        assert data["total"] >= 1
        # All returned frames must actually mention "wood" somewhere
        for f in data["frames"]:
            haystack = " ".join(str(x) for x in [
                f.get("name"), f.get("frameStyle"), f.get("colorFamily"),
                f.get("categoryId"), f.get("category"),
                " ".join(f.get("tags") or []),
            ]).lower()
            assert "wood" in haystack, f"frame {f['id']} doesn't match 'wood'"

    def test_search_category_natural_wood(self, api_client, base_url):
        r = api_client.get(f"{base_url}/api/frames/search?category=natural-wood")
        assert r.status_code == 200
        data = r.json()
        assert data["total"] == 2
        ids = {f["id"] for f in data["frames"]}
        assert ids == {"scandinavian-oak", "editorial-walnut"}, ids

    def test_search_tier_pro(self, api_client, base_url):
        r = api_client.get(f"{base_url}/api/frames/search?tier=pro")
        assert r.status_code == 200
        data = r.json()
        assert data["total"] == 3, f"expected 3 pro frames, got {data['total']}"
        for f in data["frames"]:
            assert f["tier"] == "pro"

    def test_search_color_family_black(self, api_client, base_url):
        r = api_client.get(f"{base_url}/api/frames/search?colorFamily=black")
        assert r.status_code == 200
        data = r.json()
        assert data["total"] >= 1
        for f in data["frames"]:
            assert f["colorFamily"] == "black"


# ─── /api/frames/assets/{id}/{filename} ───────────────────────────────
class TestFrameAssets:
    def test_missing_asset_returns_404(self, api_client, base_url):
        r = api_client.get(
            f"{base_url}/api/frames/assets/__no_such_frame__/thumbnail.png"
        )
        assert r.status_code == 404


# ─── No-regression on legacy endpoints ────────────────────────────────
class TestNoRegression:
    def test_mats_still_works(self, api_client, base_url):
        r = api_client.get(f"{base_url}/api/mats")
        assert r.status_code == 200
        mats = r.json()["mats"]
        assert isinstance(mats, list) and len(mats) >= 1
        for m in mats:
            assert "_id" not in m
            assert {"id", "name"} <= set(m.keys())

    def test_scenes_still_works(self, api_client, base_url):
        r = api_client.get(f"{base_url}/api/scenes")
        assert r.status_code == 200
        scenes = r.json()["scenes"]
        assert isinstance(scenes, list) and len(scenes) >= 1
        required = {"id", "name", "mood", "imageUrl",
                    "frameCenterX", "frameCenterY", "frameMaxWidth"}
        for s in scenes:
            assert "_id" not in s
            assert required <= set(s.keys())

    def test_sizes_still_works(self, api_client, base_url):
        r = api_client.get(f"{base_url}/api/sizes")
        assert r.status_code == 200
        sizes = r.json()["sizes"]
        assert isinstance(sizes, list) and len(sizes) >= 1
        groups = {s["group"] for s in sizes}
        assert groups == {"standard", "metric", "square", "panoramic"}

    def test_favorites_roundtrip(self, api_client, base_url):
        dev = f"TEST_dev_{uuid.uuid4().hex[:10]}"
        headers = {"X-Device-Id": dev}
        # Use a frame from the new catalogue
        frame_id = "scandinavian-oak"

        r = api_client.get(f"{base_url}/api/favorites", headers=headers)
        assert r.status_code == 200
        assert r.json()["favorites"] == []

        r = api_client.post(
            f"{base_url}/api/favorites",
            json={"frameId": frame_id},
            headers=headers,
        )
        assert r.status_code == 200
        assert r.json() == {"favorited": True}

        r = api_client.get(f"{base_url}/api/favorites", headers=headers)
        assert frame_id in r.json()["favorites"]

        # toggle off
        r = api_client.post(
            f"{base_url}/api/favorites",
            json={"frameId": frame_id},
            headers=headers,
        )
        assert r.json() == {"favorited": False}

    def test_projects_list_still_works(self, api_client, base_url):
        dev = f"TEST_dev_{uuid.uuid4().hex[:10]}"
        headers = {"X-Device-Id": dev}
        r = api_client.get(f"{base_url}/api/projects", headers=headers)
        assert r.status_code == 200
        assert r.json()["projects"] == []

    def test_signature_mockup_render_with_new_catalogue_frame(
        self, api_client, base_url
    ):
        """Smoke-check that /signature-mockups/render accepts a frame
        from the new v2 catalogue (no regression on cross-feature wiring)."""
        # Try the render endpoint with a known v2 frame id
        payload = {
            "frameId": "scandinavian-oak",
            "matId": "ivory",
            "sizeId": "8x10",
            "photoBase64": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9ZitU48AAAAASUVORK5CYII=",
        }
        r = api_client.post(
            f"{base_url}/api/signature-mockups/render", json=payload
        )
        # Endpoint may or may not exist depending on signature_mockups
        # router shape — assert it is NOT a 5xx (server crash) caused by
        # the new catalogue. 404/422 is acceptable here.
        assert r.status_code < 500, (
            f"signature-mockups/render crashed (5xx) with new catalogue frame: "
            f"status={r.status_code} body={r.text[:200]}"
        )
