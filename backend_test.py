"""
Phase B Backend Test — POST /api/projects with exportPresetId + shareAspect + collectorCardEnabled
plus round-trip through GET and PATCH-non-clobber.

Run: python /app/backend_test.py
"""

import json
import os
import sys
from typing import Any, Dict, List, Optional

import requests

BASE = os.environ.get(
    "BACKEND_URL_OVERRIDE",
    "https://luxury-frame-2.preview.emergentagent.com",
).rstrip("/")
API = f"{BASE}/api"
DEVICE_ID = "test-device-phaseB"
HEADERS = {"X-Device-Id": DEVICE_ID, "Content-Type": "application/json"}

# tiny 1x1 transparent PNG (data already base64 encoded, no data: prefix)
TINY_PNG_B64 = (
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
)

PASSES: List[str] = []
FAILS: List[str] = []
CREATED_IDS: List[str] = []


def record(ok: bool, label: str, detail: str = "") -> None:
    marker = "PASS" if ok else "FAIL"
    line = f"[{marker}] {label}" + (f" — {detail}" if detail else "")
    print(line)
    (PASSES if ok else FAILS).append(line)


def base_payload(**overrides: Any) -> Dict[str, Any]:
    body: Dict[str, Any] = {
        "title": "Phase B Test",
        "photoBase64": TINY_PNG_B64,
        "photoAspect": 0.8,
        "frameId": "scandinavian-oak",
        "sizeId": "8x10",
        "matWidth": 22,
        "matColor": "#F2EAD6",
        "frameWidth": 14,
    }
    body.update(overrides)
    return body


def post_project(payload: Dict[str, Any]) -> requests.Response:
    return requests.post(f"{API}/projects", headers=HEADERS, data=json.dumps(payload), timeout=30)


def get_project(pid: str) -> requests.Response:
    return requests.get(f"{API}/projects/{pid}", headers=HEADERS, timeout=30)


def list_projects() -> requests.Response:
    return requests.get(f"{API}/projects", headers=HEADERS, timeout=30)


def patch_project(pid: str, body: Dict[str, Any]) -> requests.Response:
    return requests.patch(
        f"{API}/projects/{pid}",
        headers=HEADERS,
        data=json.dumps(body),
        timeout=30,
    )


def delete_project(pid: str) -> requests.Response:
    return requests.delete(f"{API}/projects/{pid}", headers=HEADERS, timeout=30)


# ─────────────────────────────────────────────────────────────────────────────
# 0. Pre-cleanup — nuke any stale projects on this device id
# ─────────────────────────────────────────────────────────────────────────────
def pre_cleanup() -> None:
    try:
        r = list_projects()
        if r.status_code == 200:
            for p in r.json().get("projects", []):
                delete_project(p["id"])
    except Exception as e:
        print(f"pre_cleanup failed (non-fatal): {e}")


# ─────────────────────────────────────────────────────────────────────────────
# 1. Full happy path
# ─────────────────────────────────────────────────────────────────────────────
def test_1_full_happy_path() -> Optional[str]:
    payload = base_payload(
        exportPresetId="warm-paper",
        shareAspect="square",
        collectorCardEnabled=True,
    )
    r = post_project(payload)
    if r.status_code != 200:
        record(False, "1. Full happy path POST", f"status={r.status_code} body={r.text[:300]}")
        return None
    body = r.json()
    pid = body.get("id")
    ok = (
        body.get("exportPresetId") == "warm-paper"
        and body.get("shareAspect") == "square"
        and body.get("collectorCardEnabled") is True
        and isinstance(pid, str)
        and len(pid) >= 8
        and body.get("createdAt")
        and body.get("deviceId") == DEVICE_ID
    )
    record(
        ok,
        "1. Full happy path POST echoes all 3 fields + id/createdAt/deviceId",
        json.dumps(
            {
                "id": pid,
                "exportPresetId": body.get("exportPresetId"),
                "shareAspect": body.get("shareAspect"),
                "collectorCardEnabled": body.get("collectorCardEnabled"),
            }
        ),
    )
    if pid:
        CREATED_IDS.append(pid)
    return pid


# ─────────────────────────────────────────────────────────────────────────────
# 2. Backward compat — POST without the 3 new fields
# ─────────────────────────────────────────────────────────────────────────────
def test_2_backward_compat() -> Optional[str]:
    payload = base_payload()
    r = post_project(payload)
    if r.status_code != 200:
        record(False, "2. Backward compat POST", f"status={r.status_code} body={r.text[:300]}")
        return None
    body = r.json()
    pid = body.get("id")
    ok = (
        body.get("exportPresetId") is None
        and body.get("shareAspect") is None
        and body.get("collectorCardEnabled") is None
    )
    record(
        ok,
        "2. Backward compat — 3 new fields are null when omitted",
        json.dumps(
            {
                "exportPresetId": body.get("exportPresetId"),
                "shareAspect": body.get("shareAspect"),
                "collectorCardEnabled": body.get("collectorCardEnabled"),
            }
        ),
    )
    if pid:
        CREATED_IDS.append(pid)
    return pid


# ─────────────────────────────────────────────────────────────────────────────
# 3. Mixed payload variants
# ─────────────────────────────────────────────────────────────────────────────
def test_3_mixed_variants() -> None:
    # 3a — exportPresetId only
    r = post_project(base_payload(exportPresetId="charcoal-studio"))
    if r.status_code == 200:
        body = r.json()
        ok = (
            body.get("exportPresetId") == "charcoal-studio"
            and body.get("shareAspect") is None
            and body.get("collectorCardEnabled") is None
        )
        record(ok, "3a. POST with only exportPresetId", str({k: body.get(k) for k in ["exportPresetId", "shareAspect", "collectorCardEnabled"]}))
        CREATED_IDS.append(body["id"])
    else:
        record(False, "3a. POST with only exportPresetId", f"status={r.status_code}")

    # 3b — shareAspect only
    r = post_project(base_payload(shareAspect="portrait"))
    if r.status_code == 200:
        body = r.json()
        ok = (
            body.get("shareAspect") == "portrait"
            and body.get("exportPresetId") is None
            and body.get("collectorCardEnabled") is None
        )
        record(ok, "3b. POST with only shareAspect", str({k: body.get(k) for k in ["exportPresetId", "shareAspect", "collectorCardEnabled"]}))
        CREATED_IDS.append(body["id"])
    else:
        record(False, "3b. POST with only shareAspect", f"status={r.status_code}")

    # 3c — collectorCardEnabled=false only (must echo False, not null)
    r = post_project(base_payload(collectorCardEnabled=False))
    if r.status_code == 200:
        body = r.json()
        ok = (
            body.get("collectorCardEnabled") is False
            and body.get("exportPresetId") is None
            and body.get("shareAspect") is None
        )
        record(
            ok,
            "3c. POST with only collectorCardEnabled=false — distinct from null",
            str({k: body.get(k) for k in ["exportPresetId", "shareAspect", "collectorCardEnabled"]}),
        )
        CREATED_IDS.append(body["id"])
    else:
        record(False, "3c. POST with only collectorCardEnabled=false", f"status={r.status_code}")


# ─────────────────────────────────────────────────────────────────────────────
# 4. All 4 preset IDs accepted
# ─────────────────────────────────────────────────────────────────────────────
def test_4_all_preset_ids() -> None:
    for preset in ("gallery-white", "warm-paper", "charcoal-studio", "collector-neutral"):
        r = post_project(base_payload(exportPresetId=preset))
        if r.status_code == 200 and r.json().get("exportPresetId") == preset:
            record(True, f"4. preset '{preset}' accepted & echoed")
            CREATED_IDS.append(r.json()["id"])
        else:
            record(
                False,
                f"4. preset '{preset}' acceptance",
                f"status={r.status_code} body={r.text[:200]}",
            )


# ─────────────────────────────────────────────────────────────────────────────
# 5. All 3 share aspects accepted
# ─────────────────────────────────────────────────────────────────────────────
def test_5_all_share_aspects() -> None:
    for aspect in ("square", "portrait", "landscape"):
        r = post_project(base_payload(shareAspect=aspect))
        if r.status_code == 200 and r.json().get("shareAspect") == aspect:
            record(True, f"5. shareAspect '{aspect}' accepted & echoed")
            CREATED_IDS.append(r.json()["id"])
        else:
            record(
                False,
                f"5. shareAspect '{aspect}' acceptance",
                f"status={r.status_code} body={r.text[:200]}",
            )


# ─────────────────────────────────────────────────────────────────────────────
# 6. Boolean handling — true & false round-trip
# ─────────────────────────────────────────────────────────────────────────────
def test_6_boolean_handling() -> None:
    for val in (True, False):
        r = post_project(base_payload(collectorCardEnabled=val))
        if r.status_code == 200 and r.json().get("collectorCardEnabled") is val:
            record(True, f"6. collectorCardEnabled={val} round-trips exactly")
            CREATED_IDS.append(r.json()["id"])
        else:
            record(
                False,
                f"6. collectorCardEnabled={val} round-trip",
                f"status={r.status_code} got={r.json().get('collectorCardEnabled') if r.status_code == 200 else 'N/A'}",
            )


# ─────────────────────────────────────────────────────────────────────────────
# 7. GET round-trip — confirm persistence of all three new fields
# ─────────────────────────────────────────────────────────────────────────────
def test_7_get_round_trip(pid_from_1: Optional[str]) -> None:
    if not pid_from_1:
        record(False, "7. GET round-trip — skipped (no id from test 1)")
        return
    r = get_project(pid_from_1)
    if r.status_code != 200:
        record(False, "7. GET round-trip", f"status={r.status_code}")
        return
    body = r.json()
    ok = (
        body.get("exportPresetId") == "warm-paper"
        and body.get("shareAspect") == "square"
        and body.get("collectorCardEnabled") is True
        and body.get("frameId") == "scandinavian-oak"
        and body.get("sizeId") == "8x10"
    )
    record(
        ok,
        "7. GET /api/projects/{id} round-trips all 3 new fields",
        json.dumps(
            {k: body.get(k) for k in ["exportPresetId", "shareAspect", "collectorCardEnabled"]}
        ),
    )


# ─────────────────────────────────────────────────────────────────────────────
# 8. GET list — all created projects surface with new fields populated correctly
# ─────────────────────────────────────────────────────────────────────────────
def test_8_get_list() -> None:
    r = list_projects()
    if r.status_code != 200:
        record(False, "8. GET /api/projects list", f"status={r.status_code}")
        return
    items = r.json().get("projects", [])
    ids_in_list = {p["id"] for p in items}
    missing = [pid for pid in CREATED_IDS if pid not in ids_in_list]
    # also verify every project carries the 3 new keys (value may be None)
    keys_ok = all(
        "exportPresetId" in p and "shareAspect" in p and "collectorCardEnabled" in p
        for p in items
    )
    record(
        not missing and keys_ok,
        f"8. GET list surfaces all created projects with new fields",
        f"count={len(items)} missing={missing[:5]} keys_ok={keys_ok}",
    )


# ─────────────────────────────────────────────────────────────────────────────
# 9. PATCH non-clobber — placardMetadata update must NOT wipe the 3 new fields
# ─────────────────────────────────────────────────────────────────────────────
def test_9_patch_non_clobber() -> Optional[str]:
    # Create a brand new project with all three fields populated
    payload = base_payload(
        exportPresetId="collector-neutral",
        shareAspect="landscape",
        collectorCardEnabled=True,
        placardMetadata={"title": "Original"},
    )
    r = post_project(payload)
    if r.status_code != 200:
        record(False, "9. PATCH non-clobber setup POST", f"status={r.status_code}")
        return None
    pid = r.json()["id"]
    CREATED_IDS.append(pid)

    # PATCH with only placardMetadata
    r2 = patch_project(pid, {"placardMetadata": {"title": "Updated"}})
    if r2.status_code != 200:
        record(False, "9. PATCH /api/projects/{id}", f"status={r2.status_code} body={r2.text[:200]}")
        return pid
    body = r2.json()
    placard_ok = (body.get("placardMetadata") or {}).get("title") == "Updated"
    preserved = (
        body.get("exportPresetId") == "collector-neutral"
        and body.get("shareAspect") == "landscape"
        and body.get("collectorCardEnabled") is True
    )
    record(
        placard_ok and preserved,
        "9. PATCH applies placardMetadata WITHOUT clobbering the 3 new fields",
        json.dumps(
            {
                "placard.title": (body.get("placardMetadata") or {}).get("title"),
                "exportPresetId": body.get("exportPresetId"),
                "shareAspect": body.get("shareAspect"),
                "collectorCardEnabled": body.get("collectorCardEnabled"),
            }
        ),
    )

    # Re-fetch via GET to confirm DB persistence
    r3 = get_project(pid)
    if r3.status_code != 200:
        record(False, "9. PATCH non-clobber GET refetch", f"status={r3.status_code}")
        return pid
    body3 = r3.json()
    db_ok = (
        (body3.get("placardMetadata") or {}).get("title") == "Updated"
        and body3.get("exportPresetId") == "collector-neutral"
        and body3.get("shareAspect") == "landscape"
        and body3.get("collectorCardEnabled") is True
    )
    record(
        db_ok,
        "9. GET re-fetch confirms DB persistence after PATCH (no clobber)",
        json.dumps(
            {
                "placard.title": (body3.get("placardMetadata") or {}).get("title"),
                "exportPresetId": body3.get("exportPresetId"),
                "shareAspect": body3.get("shareAspect"),
                "collectorCardEnabled": body3.get("collectorCardEnabled"),
            }
        ),
    )
    return pid


# ─────────────────────────────────────────────────────────────────────────────
# 10. Combined snapshot — every persistence field together
# ─────────────────────────────────────────────────────────────────────────────
def test_10_combined_snapshot() -> None:
    payload = base_payload(
        matId="ivory",
        presentationFormat="diptych",
        placardMetadata={
            "title": "Eastern Slopes I",
            "artistName": "Liam Kolodny",
            "year": "2024",
            "edition": "AP / I",
            "collection": "Carpathian Studies",
            "exhibitionTitle": "Spring Selections, 2024",
            "archivalReference": "KOL-2024-014",
        },
        rightPieceMetadata={
            "title": "Eastern Slopes II",
            "artistName": "Liam Kolodny",
            "year": "2024",
            "edition": "AP / II",
        },
        exportPresetId="warm-paper",
        shareAspect="square",
        collectorCardEnabled=True,
    )
    r = post_project(payload)
    if r.status_code != 200:
        record(False, "10. Combined snapshot POST", f"status={r.status_code} body={r.text[:300]}")
        return
    body = r.json()
    pid = body["id"]
    CREATED_IDS.append(pid)
    post_ok = (
        body.get("matId") == "ivory"
        and body.get("presentationFormat") == "diptych"
        and (body.get("placardMetadata") or {}).get("title") == "Eastern Slopes I"
        and (body.get("rightPieceMetadata") or {}).get("title") == "Eastern Slopes II"
        and body.get("exportPresetId") == "warm-paper"
        and body.get("shareAspect") == "square"
        and body.get("collectorCardEnabled") is True
    )
    record(post_ok, "10a. Combined snapshot POST — every field echoed")

    # GET round-trip
    r2 = get_project(pid)
    if r2.status_code != 200:
        record(False, "10b. Combined snapshot GET", f"status={r2.status_code}")
        return
    g = r2.json()
    get_ok = (
        g.get("matId") == "ivory"
        and g.get("presentationFormat") == "diptych"
        and (g.get("placardMetadata") or {}).get("title") == "Eastern Slopes I"
        and (g.get("placardMetadata") or {}).get("archivalReference") == "KOL-2024-014"
        and (g.get("rightPieceMetadata") or {}).get("title") == "Eastern Slopes II"
        and g.get("exportPresetId") == "warm-paper"
        and g.get("shareAspect") == "square"
        and g.get("collectorCardEnabled") is True
    )
    record(get_ok, "10b. Combined snapshot GET round-trip persists every field")


# ─────────────────────────────────────────────────────────────────────────────
# 11. Cleanup — DELETE every created project
# ─────────────────────────────────────────────────────────────────────────────
def test_11_cleanup() -> None:
    deleted = 0
    failed = []
    for pid in list(CREATED_IDS):
        r = delete_project(pid)
        if r.status_code == 200 and r.json().get("deleted") is True:
            deleted += 1
        else:
            failed.append((pid, r.status_code))
    record(
        not failed,
        f"11. DELETE all created projects ({deleted}/{len(CREATED_IDS)} OK)",
        f"failed={failed[:5]}" if failed else "",
    )

    # Confirm gallery is clean for this device
    r = list_projects()
    if r.status_code == 200:
        remaining = r.json().get("projects", [])
        record(
            len(remaining) == 0,
            "11b. Device gallery empty after cleanup",
            f"remaining={len(remaining)}",
        )


# ─────────────────────────────────────────────────────────────────────────────
# 12. Regression sweep — frames/mats/sizes/projects-list shape OK
# ─────────────────────────────────────────────────────────────────────────────
def test_12_regression_sweep() -> None:
    r = requests.get(f"{API}/frames", timeout=30)
    ok = r.status_code == 200 and len(r.json().get("frames", [])) == 5
    record(ok, "12a. GET /api/frames returns 5 frames", f"status={r.status_code} count={len(r.json().get('frames', []))}" if r.status_code == 200 else f"status={r.status_code}")

    r = requests.get(f"{API}/mats", timeout=30)
    ok = r.status_code == 200 and len(r.json().get("mats", [])) == 3
    record(ok, "12b. GET /api/mats returns 3 mats", f"status={r.status_code} count={len(r.json().get('mats', []))}" if r.status_code == 200 else f"status={r.status_code}")

    r = requests.get(f"{API}/sizes", timeout=30)
    ok = r.status_code == 200 and len(r.json().get("sizes", [])) == 16
    record(ok, "12c. GET /api/sizes returns 16 sizes", f"status={r.status_code} count={len(r.json().get('sizes', []))}" if r.status_code == 200 else f"status={r.status_code}")

    r = list_projects()
    ok = r.status_code == 200 and "projects" in r.json()
    record(ok, "12d. GET /api/projects shape OK with X-Device-Id", f"status={r.status_code}")


# ─────────────────────────────────────────────────────────────────────────────
# main
# ─────────────────────────────────────────────────────────────────────────────
def main() -> int:
    print(f"=== Phase B Backend Test ===")
    print(f"BASE = {BASE}")
    print(f"DEVICE_ID = {DEVICE_ID}")
    print()

    pre_cleanup()

    pid1 = test_1_full_happy_path()
    test_2_backward_compat()
    test_3_mixed_variants()
    test_4_all_preset_ids()
    test_5_all_share_aspects()
    test_6_boolean_handling()
    test_7_get_round_trip(pid1)
    test_8_get_list()
    test_9_patch_non_clobber()
    test_10_combined_snapshot()
    test_12_regression_sweep()  # run regression before cleanup so list shows projects
    test_11_cleanup()

    print()
    print("=" * 60)
    print(f"PASSED: {len(PASSES)}")
    print(f"FAILED: {len(FAILS)}")
    if FAILS:
        print()
        print("FAILURES:")
        for f in FAILS:
            print(f"  {f}")
    return 0 if not FAILS else 1


if __name__ == "__main__":
    sys.exit(main())
