"""Backend tests for the DesignerProject CRUD added in Sprint 2026-06-29 (P1).

Covers /api/designer-projects {POST, GET list, GET by id, PATCH, DELETE}
with X-Device-Id scoping and 404/422 edge cases.
"""
import os
import uuid
import pytest
import requests
from dotenv import load_dotenv
from pathlib import Path

load_dotenv(Path(__file__).resolve().parents[2] / "frontend" / ".env")
BASE_URL = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
DP_URL = f"{BASE_URL}/api/designer-projects"


@pytest.fixture()
def device_id() -> str:
    return f"TEST_iter31_{uuid.uuid4().hex[:8]}"


@pytest.fixture()
def other_device_id() -> str:
    return f"TEST_iter31_other_{uuid.uuid4().hex[:8]}"


def _headers(device_id: str) -> dict:
    return {"Content-Type": "application/json", "X-Device-Id": device_id}


# ─── 1. empty list ────────────────────────────────────────────────
def test_list_empty_for_new_device(device_id):
    r = requests.get(DP_URL, headers=_headers(device_id), timeout=15)
    assert r.status_code == 200, r.text
    body = r.json()
    assert "projects" in body
    assert body["projects"] == []


# ─── 2. POST + full create round-trip ─────────────────────────────
def test_create_designer_project(device_id):
    payload = {
        "name": "Test",
        "templateId": "gallery-spotlight-gold-frame",
        "frameStyle": "walnut-flat",
        "matHex": "#F5F2E9",
        "canvasLayout": {"scale": 1.0, "caption": None},
    }
    r = requests.post(DP_URL, json=payload, headers=_headers(device_id), timeout=15)
    assert r.status_code == 200, r.text
    doc = r.json()
    assert doc["id"]
    assert doc["deviceId"] == device_id
    assert doc["name"] == "Test"
    assert doc["templateId"] == "gallery-spotlight-gold-frame"
    assert doc["frameStyle"] == "walnut-flat"
    assert doc["matHex"] == "#F5F2E9"
    assert doc["canvasLayout"]["scale"] == 1.0
    assert doc["createdAt"]
    assert doc["updatedAt"]
    # cleanup
    requests.delete(f"{DP_URL}/{doc['id']}", headers=_headers(device_id), timeout=15)


# ─── 3. GET by id — same device 200, other device 404 ────────────
def test_get_by_id_scoping(device_id, other_device_id):
    r = requests.post(
        DP_URL,
        json={"name": "ScopedProj", "matHex": "#EEE"},
        headers=_headers(device_id),
        timeout=15,
    )
    assert r.status_code == 200
    pid = r.json()["id"]

    # same device → 200
    r1 = requests.get(f"{DP_URL}/{pid}", headers=_headers(device_id), timeout=15)
    assert r1.status_code == 200
    assert r1.json()["id"] == pid

    # other device → 404
    r2 = requests.get(f"{DP_URL}/{pid}", headers=_headers(other_device_id), timeout=15)
    assert r2.status_code == 404

    # cleanup
    requests.delete(f"{DP_URL}/{pid}", headers=_headers(device_id), timeout=15)


# ─── 4. PATCH — update name, bump updatedAt ──────────────────────
def test_patch_renames_and_bumps_updated_at(device_id):
    r = requests.post(
        DP_URL,
        json={"name": "Before", "matHex": "#AAA"},
        headers=_headers(device_id),
        timeout=15,
    )
    assert r.status_code == 200
    doc = r.json()
    pid = doc["id"]
    created_at = doc["createdAt"]
    original_updated = doc["updatedAt"]

    # Sleep a beat so timestamp delta is detectable
    import time
    time.sleep(1.05)

    r2 = requests.patch(
        f"{DP_URL}/{pid}",
        json={"name": "Renamed"},
        headers=_headers(device_id),
        timeout=15,
    )
    assert r2.status_code == 200, r2.text
    updated = r2.json()
    assert updated["name"] == "Renamed"
    assert updated["matHex"] == "#AAA"  # untouched
    assert updated["createdAt"] == created_at
    assert updated["updatedAt"] != original_updated

    # GET to verify persistence
    r3 = requests.get(f"{DP_URL}/{pid}", headers=_headers(device_id), timeout=15)
    assert r3.status_code == 200
    assert r3.json()["name"] == "Renamed"

    # cleanup
    requests.delete(f"{DP_URL}/{pid}", headers=_headers(device_id), timeout=15)


# ─── 5. DELETE returns {deleted:true} + subsequent GET 404 ───────
def test_delete_designer_project(device_id):
    r = requests.post(
        DP_URL,
        json={"name": "ToDelete"},
        headers=_headers(device_id),
        timeout=15,
    )
    assert r.status_code == 200
    pid = r.json()["id"]

    rd = requests.delete(f"{DP_URL}/{pid}", headers=_headers(device_id), timeout=15)
    assert rd.status_code == 200
    assert rd.json() == {"deleted": True}

    rg = requests.get(f"{DP_URL}/{pid}", headers=_headers(device_id), timeout=15)
    assert rg.status_code == 404


# ─── 6. Missing X-Device-Id → 4xx on every endpoint ──────────────
def test_missing_device_id_header():
    # POST without header
    r = requests.post(DP_URL, json={"name": "X"}, timeout=15)
    assert 400 <= r.status_code < 500
    # GET list without header
    r = requests.get(DP_URL, timeout=15)
    assert 400 <= r.status_code < 500
    # GET by id without header
    r = requests.get(f"{DP_URL}/anything", timeout=15)
    assert 400 <= r.status_code < 500
    # PATCH without header
    r = requests.patch(f"{DP_URL}/anything", json={"name": "x"}, timeout=15)
    assert 400 <= r.status_code < 500
    # DELETE without header
    r = requests.delete(f"{DP_URL}/anything", timeout=15)
    assert 400 <= r.status_code < 500


# ─── 7. Listing shows newly created project ──────────────────────
def test_list_includes_created_project(device_id):
    r = requests.post(
        DP_URL,
        json={"name": "ListMe", "frameStyle": "walnut-flat", "matHex": "#F0F"},
        headers=_headers(device_id),
        timeout=15,
    )
    assert r.status_code == 200
    pid = r.json()["id"]

    rl = requests.get(DP_URL, headers=_headers(device_id), timeout=15)
    assert rl.status_code == 200
    body = rl.json()
    ids = [p["id"] for p in body.get("projects", [])]
    assert pid in ids

    # cleanup
    requests.delete(f"{DP_URL}/{pid}", headers=_headers(device_id), timeout=15)
