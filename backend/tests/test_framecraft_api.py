"""FrameCraft Backend API Tests — LEGACY (pre-v2 catalogue migration).

NOTE (June 2025): This file predates the v2 Scalable Frame Catalogue
migration and asserts the OLD hardcoded counts (29 frames, 8 scenes,
chip categories ['Wood','Metal','Luxury',...]). It is kept only for
historical reference. The authoritative v2 coverage lives in
`test_frames_v2.py`.

Covers (historical):
- Health check
- Frame catalogue
- Scenes
- Sizes
- Projects CRUD (device-scoped)
- Favorites toggle
- Header validation
- MongoDB _id leakage check
"""

import pytest


# ---------- Health ----------
class TestHealth:
    def test_root_ok(self, api_client, base_url):
        r = api_client.get(f"{base_url}/api/")
        assert r.status_code == 200
        data = r.json()
        assert data == {"app": "FrameCraft", "status": "ok"}


# ---------- Frames ----------
EXPECTED_CATEGORIES = ["Wood", "Metal", "Luxury", "Modern", "Traditional", "Glass", "Canvas"]
REQUIRED_FRAME_FIELDS = {
    "id", "name", "category", "style", "color",
    "defaultWidth", "finish", "matWidth", "matColor",
    "tags", "isPremium",
}


class TestFrames:
    def test_frames_list(self, api_client, base_url):
        r = api_client.get(f"{base_url}/api/frames")
        assert r.status_code == 200
        data = r.json()
        assert "categories" in data
        assert "frames" in data
        assert data["categories"] == EXPECTED_CATEGORIES
        frames = data["frames"]
        assert len(frames) == 29, f"Expected 29 frames, got {len(frames)}"
        # No _id leakage
        for f in frames:
            assert "_id" not in f
            missing = REQUIRED_FRAME_FIELDS - set(f.keys())
            assert not missing, f"Frame {f.get('id')} missing fields: {missing}"
            assert f["category"] in EXPECTED_CATEGORIES
            assert isinstance(f["tags"], list)
            assert isinstance(f["isPremium"], bool)


# ---------- Scenes ----------
REQUIRED_SCENE_FIELDS = {"id", "name", "mood", "imageUrl",
                        "frameCenterX", "frameCenterY", "frameMaxWidth"}


class TestScenes:
    def test_scenes_list(self, api_client, base_url):
        r = api_client.get(f"{base_url}/api/scenes")
        assert r.status_code == 200
        scenes = r.json()["scenes"]
        assert len(scenes) == 8, f"Expected 8 scenes, got {len(scenes)}"
        for s in scenes:
            assert "_id" not in s
            missing = REQUIRED_SCENE_FIELDS - set(s.keys())
            assert not missing, f"Scene {s.get('id')} missing fields: {missing}"
            assert isinstance(s["frameCenterX"], (int, float))
            assert isinstance(s["frameCenterY"], (int, float))
            assert isinstance(s["frameMaxWidth"], (int, float))


# ---------- Sizes ----------
EXPECTED_SIZE_GROUPS = {"standard", "metric", "square", "panoramic"}


class TestSizes:
    def test_sizes_list(self, api_client, base_url):
        r = api_client.get(f"{base_url}/api/sizes")
        assert r.status_code == 200
        sizes = r.json()["sizes"]
        assert len(sizes) == 16, f"Expected 16 sizes, got {len(sizes)}"
        groups = {s["group"] for s in sizes}
        assert groups == EXPECTED_SIZE_GROUPS
        for s in sizes:
            assert "_id" not in s
            assert {"id", "label", "width", "height", "unit", "group"} <= set(s.keys())


# ---------- Projects ----------
def _project_payload():
    return {
        "title": "TEST_Project",
        "photoBase64": "data:image/png;base64,iVBORw0KGgo=",
        "photoAspect": 1.5,
        "frameId": "walnut-premium",
        "sizeId": "8x10",
        "matWidth": 28,
        "matColor": "#F5F5F0",
        "frameWidth": 26,
    }


class TestProjects:
    def test_create_list_get_delete(self, api_client, base_url, device_id):
        headers = {"X-Device-Id": device_id}

        # Create
        r = api_client.post(f"{base_url}/api/projects", json=_project_payload(), headers=headers)
        assert r.status_code == 200, r.text
        proj = r.json()
        assert "_id" not in proj
        assert proj["deviceId"] == device_id
        assert proj["title"] == "TEST_Project"
        assert "id" in proj and proj["id"]
        assert "createdAt" in proj and proj["createdAt"]
        pid = proj["id"]

        # List (only this device)
        r = api_client.get(f"{base_url}/api/projects", headers=headers)
        assert r.status_code == 200
        items = r.json()["projects"]
        ids = [p["id"] for p in items]
        assert pid in ids
        for p in items:
            assert p["deviceId"] == device_id
            assert "_id" not in p

        # Isolation: another device shouldn't see it
        other_headers = {"X-Device-Id": f"TEST_other_{device_id}"}
        r = api_client.get(f"{base_url}/api/projects", headers=other_headers)
        assert r.status_code == 200
        other_ids = [p["id"] for p in r.json()["projects"]]
        assert pid not in other_ids

        # Get by id (correct device)
        r = api_client.get(f"{base_url}/api/projects/{pid}", headers=headers)
        assert r.status_code == 200
        got = r.json()
        assert got["id"] == pid
        assert "_id" not in got

        # Get by id with wrong device -> 404
        r = api_client.get(f"{base_url}/api/projects/{pid}", headers=other_headers)
        assert r.status_code == 404

        # Delete with wrong device -> 404
        r = api_client.delete(f"{base_url}/api/projects/{pid}", headers=other_headers)
        assert r.status_code == 404

        # Delete with correct device -> ok
        r = api_client.delete(f"{base_url}/api/projects/{pid}", headers=headers)
        assert r.status_code == 200
        assert r.json().get("deleted") is True

        # Verify gone
        r = api_client.get(f"{base_url}/api/projects/{pid}", headers=headers)
        assert r.status_code == 404

    def test_projects_missing_device_header(self, api_client, base_url):
        # POST with no header
        r = api_client.post(f"{base_url}/api/projects", json=_project_payload())
        assert 400 <= r.status_code < 500, f"Expected 4xx, got {r.status_code}"

        # GET list with no header
        r = api_client.get(f"{base_url}/api/projects")
        assert 400 <= r.status_code < 500


# ---------- Favorites ----------
class TestFavorites:
    def test_toggle_and_list(self, api_client, base_url, device_id):
        headers = {"X-Device-Id": device_id}
        frame_id = "gold-thin"

        # Initially empty
        r = api_client.get(f"{base_url}/api/favorites", headers=headers)
        assert r.status_code == 200
        assert r.json()["favorites"] == []

        # First toggle -> favorited true
        r = api_client.post(f"{base_url}/api/favorites", json={"frameId": frame_id}, headers=headers)
        assert r.status_code == 200
        assert r.json() == {"favorited": True}

        # List includes it
        r = api_client.get(f"{base_url}/api/favorites", headers=headers)
        assert r.status_code == 200
        favs = r.json()["favorites"]
        assert frame_id in favs

        # Second toggle -> favorited false
        r = api_client.post(f"{base_url}/api/favorites", json={"frameId": frame_id}, headers=headers)
        assert r.status_code == 200
        assert r.json() == {"favorited": False}

        # List no longer includes it
        r = api_client.get(f"{base_url}/api/favorites", headers=headers)
        assert r.status_code == 200
        assert frame_id not in r.json()["favorites"]

    def test_favorites_missing_device_header(self, api_client, base_url):
        r = api_client.get(f"{base_url}/api/favorites")
        assert 400 <= r.status_code < 500
        r = api_client.post(f"{base_url}/api/favorites", json={"frameId": "gold-thin"})
        assert 400 <= r.status_code < 500
