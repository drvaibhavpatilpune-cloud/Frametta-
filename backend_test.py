"""
Backend smoke + regression test for FrameCraft —
Focus: PATCH /api/projects/{id} (placardMetadata persistence)
+ regression on /api/frames, /api/mats, /api/sizes, /api/favorites.

Public preview URL is sourced from frontend/.env (EXPO_PUBLIC_BACKEND_URL).
"""
from __future__ import annotations

import json
import time
import uuid
import sys
from typing import Any, Dict, List

import requests

BASE = "https://luxury-frame-2.preview.emergentagent.com/api"
TIMEOUT = 30

results: List[Dict[str, Any]] = []
created_project_ids: List[tuple] = []  # (project_id, device_id) to clean up


def record(name: str, ok: bool, detail: str = ""):
    results.append({"name": name, "ok": ok, "detail": detail})
    sym = "PASS" if ok else "FAIL"
    print(f"[{sym}] {name}" + (f" -- {detail}" if detail else ""))


def must_ok(resp, name: str) -> bool:
    if resp.status_code >= 400:
        record(name, False, f"HTTP {resp.status_code} body={resp.text[:300]}")
        return False
    return True


# ---------- Fixtures ----------
TINY_PNG_B64 = (
    # 1x1 transparent PNG
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGBgAAAABQABh6FO1AAAAABJRU5ErkJggg=="
)


def make_payload(metadata: Dict[str, Any] | None = None) -> Dict[str, Any]:
    p = {
        "title": f"Carpathian Studies #{uuid.uuid4().hex[:6]}",
        "photoBase64": TINY_PNG_B64,
        "photoAspect": 0.8,
        "frameId": "editorial-walnut",
        "sizeId": "8x10",
        "matWidth": 24,
        "matColor": "#EDE3D0",
        "frameWidth": 19,
    }
    if metadata is not None:
        p["placardMetadata"] = metadata
    return p


# ---------- 1. POST /api/projects WITH placardMetadata ----------
def test_post_project_with_metadata():
    device = f"test-device-{int(time.time())}-{uuid.uuid4().hex[:6]}"
    payload = make_payload({"title": "Test Title", "year": "2024"})
    r = requests.post(
        f"{BASE}/projects",
        json=payload,
        headers={"X-Device-Id": device},
        timeout=TIMEOUT,
    )
    if not must_ok(r, "POST /projects WITH placardMetadata"):
        return None, None
    body = r.json()
    if body.get("placardMetadata") != {"title": "Test Title", "year": "2024"}:
        record(
            "POST /projects response placardMetadata exact match",
            False,
            f"got {body.get('placardMetadata')!r}",
        )
        return None, None
    record("POST /projects response placardMetadata exact match", True)
    if not body.get("id"):
        record("POST /projects response has id", False, json.dumps(body)[:200])
        return None, None
    record("POST /projects response has id", True, body["id"])
    created_project_ids.append((body["id"], device))
    return body["id"], device


# ---------- 2. POST /api/projects WITHOUT placardMetadata ----------
def test_post_project_without_metadata():
    device = f"test-device-{int(time.time())}-{uuid.uuid4().hex[:6]}"
    payload = make_payload(None)
    r = requests.post(
        f"{BASE}/projects",
        json=payload,
        headers={"X-Device-Id": device},
        timeout=TIMEOUT,
    )
    if not must_ok(r, "POST /projects WITHOUT placardMetadata (backward compat)"):
        return None, None
    body = r.json()
    # placardMetadata should be present but None
    if body.get("placardMetadata") not in (None, {}):
        record(
            "POST /projects response (no metadata) → placardMetadata null/absent",
            False,
            f"got {body.get('placardMetadata')!r}",
        )
    else:
        record("POST /projects response (no metadata) → placardMetadata null/absent", True)
    if not body.get("id"):
        record("POST /projects (no metadata) has id", False)
        return None, None
    record("POST /projects (no metadata) has id", True, body["id"])
    created_project_ids.append((body["id"], device))
    return body["id"], device


# ---------- 3. GET /api/projects/{id} ----------
def test_get_project_returns_metadata(pid: str, device: str):
    r = requests.get(
        f"{BASE}/projects/{pid}",
        headers={"X-Device-Id": device},
        timeout=TIMEOUT,
    )
    if not must_ok(r, "GET /projects/{id} returns project"):
        return
    body = r.json()
    if "placardMetadata" not in body:
        record("GET /projects/{id} response contains placardMetadata key", False, json.dumps(body)[:300])
        return
    record("GET /projects/{id} response contains placardMetadata key", True)
    if body["placardMetadata"] != {"title": "Test Title", "year": "2024"}:
        record(
            "GET /projects/{id} placardMetadata exact match",
            False,
            f"got {body['placardMetadata']!r}",
        )
        return
    record("GET /projects/{id} placardMetadata exact match", True)


# ---------- 4. PATCH /api/projects/{id} update placardMetadata ----------
def test_patch_update_metadata(pid: str, device: str):
    new_md = {
        "title": "Updated",
        "year": "2025",
        "edition": "12 / 100",
        "collection": "Test Series",
    }
    r = requests.patch(
        f"{BASE}/projects/{pid}",
        json={"placardMetadata": new_md},
        headers={"X-Device-Id": device},
        timeout=TIMEOUT,
    )
    if not must_ok(r, "PATCH /projects/{id} update placardMetadata"):
        return
    body = r.json()
    if body.get("placardMetadata") != new_md:
        record(
            "PATCH /projects/{id} response reflects new metadata",
            False,
            f"got {body.get('placardMetadata')!r}",
        )
        return
    record("PATCH /projects/{id} response reflects new metadata", True)
    # Verify persisted via GET
    r2 = requests.get(
        f"{BASE}/projects/{pid}",
        headers={"X-Device-Id": device},
        timeout=TIMEOUT,
    )
    if not must_ok(r2, "GET /projects/{id} after PATCH"):
        return
    if r2.json().get("placardMetadata") != new_md:
        record(
            "PATCH persisted (GET after PATCH matches)",
            False,
            f"got {r2.json().get('placardMetadata')!r}",
        )
        return
    record("PATCH persisted (GET after PATCH matches)", True)


# ---------- 5. PATCH with empty body is no-op ----------
def test_patch_empty_body_noop(pid: str, device: str):
    # First fetch current state
    pre = requests.get(
        f"{BASE}/projects/{pid}",
        headers={"X-Device-Id": device},
        timeout=TIMEOUT,
    ).json()
    r = requests.patch(
        f"{BASE}/projects/{pid}",
        json={},
        headers={"X-Device-Id": device},
        timeout=TIMEOUT,
    )
    if not must_ok(r, "PATCH /projects/{id} empty body returns 2xx"):
        return
    body = r.json()
    if body.get("placardMetadata") != pre.get("placardMetadata"):
        record(
            "PATCH empty body is no-op (placardMetadata unchanged)",
            False,
            f"pre={pre.get('placardMetadata')!r} post={body.get('placardMetadata')!r}",
        )
        return
    if body.get("id") != pid:
        record("PATCH empty body returns same project id", False, body.get("id"))
        return
    record("PATCH empty body is no-op (placardMetadata unchanged)", True)


# ---------- 6. PATCH non-existent ID → 404 ----------
def test_patch_nonexistent_404(device: str):
    fake_id = str(uuid.uuid4())
    r = requests.patch(
        f"{BASE}/projects/{fake_id}",
        json={"placardMetadata": {"title": "Ghost"}},
        headers={"X-Device-Id": device},
        timeout=TIMEOUT,
    )
    if r.status_code != 404:
        record(
            "PATCH /projects/{nonexistent} returns 404",
            False,
            f"HTTP {r.status_code} body={r.text[:200]}",
        )
        return
    record("PATCH /projects/{nonexistent} returns 404", True)


# ---------- 7. PATCH from different device → 404 (ownership) ----------
def test_patch_wrong_device_404(pid: str):
    other_device = f"test-device-INTRUDER-{int(time.time())}-{uuid.uuid4().hex[:6]}"
    r = requests.patch(
        f"{BASE}/projects/{pid}",
        json={"placardMetadata": {"title": "Hijack"}},
        headers={"X-Device-Id": other_device},
        timeout=TIMEOUT,
    )
    if r.status_code != 404:
        record(
            "PATCH /projects/{id} from different device → 404 ownership",
            False,
            f"HTTP {r.status_code} body={r.text[:200]}",
        )
        return
    record("PATCH /projects/{id} from different device → 404 ownership", True)


# ---------- 8. Regression: foundation routes still work ----------
def test_regression_endpoints():
    # GET /frames
    r = requests.get(f"{BASE}/frames", timeout=TIMEOUT)
    if must_ok(r, "GET /api/frames"):
        body = r.json()
        if isinstance(body, dict) and isinstance(body.get("frames"), list) and len(body["frames"]) >= 1:
            record("GET /api/frames returns frames list", True, f"count={len(body['frames'])}")
        else:
            record("GET /api/frames returns frames list", False, json.dumps(body)[:200])

    # GET /sizes
    r = requests.get(f"{BASE}/sizes", timeout=TIMEOUT)
    if must_ok(r, "GET /api/sizes"):
        body = r.json()
        if isinstance(body.get("sizes"), list) and len(body["sizes"]) >= 1:
            record("GET /api/sizes returns sizes list", True, f"count={len(body['sizes'])}")
        else:
            record("GET /api/sizes returns sizes list", False, json.dumps(body)[:200])

    # GET /mats
    r = requests.get(f"{BASE}/mats", timeout=TIMEOUT)
    if must_ok(r, "GET /api/mats"):
        body = r.json()
        if isinstance(body.get("mats"), list) and len(body["mats"]) >= 1:
            record("GET /api/mats returns mats list", True, f"count={len(body['mats'])}")
        else:
            record("GET /api/mats returns mats list", False, json.dumps(body)[:200])

    # GET /favorites + POST /favorites toggle
    device = f"test-device-fav-{int(time.time())}-{uuid.uuid4().hex[:6]}"
    r = requests.get(
        f"{BASE}/favorites", headers={"X-Device-Id": device}, timeout=TIMEOUT
    )
    if must_ok(r, "GET /api/favorites (empty initially)"):
        body = r.json()
        if isinstance(body.get("favorites"), list) and body["favorites"] == []:
            record("GET /api/favorites initial empty", True)
        else:
            record("GET /api/favorites initial empty", False, json.dumps(body)[:200])

    r = requests.post(
        f"{BASE}/favorites",
        json={"frameId": "scandinavian-oak"},
        headers={"X-Device-Id": device},
        timeout=TIMEOUT,
    )
    if must_ok(r, "POST /api/favorites (toggle on)"):
        body = r.json()
        if body.get("favorited") is True:
            record("POST /api/favorites toggle on → favorited:true", True)
        else:
            record("POST /api/favorites toggle on → favorited:true", False, json.dumps(body)[:200])

    r = requests.get(
        f"{BASE}/favorites", headers={"X-Device-Id": device}, timeout=TIMEOUT
    )
    if must_ok(r, "GET /api/favorites after toggle on"):
        body = r.json()
        if "scandinavian-oak" in body.get("favorites", []):
            record("GET /api/favorites contains toggled frame", True)
        else:
            record("GET /api/favorites contains toggled frame", False, json.dumps(body)[:200])

    # Toggle off to clean up
    requests.post(
        f"{BASE}/favorites",
        json={"frameId": "scandinavian-oak"},
        headers={"X-Device-Id": device},
        timeout=TIMEOUT,
    )


# ---------- Cleanup ----------
def cleanup():
    for pid, device in created_project_ids:
        try:
            requests.delete(
                f"{BASE}/projects/{pid}",
                headers={"X-Device-Id": device},
                timeout=TIMEOUT,
            )
        except Exception:
            pass


def main():
    print(f"=== FrameCraft backend test — base={BASE} ===")
    # 1
    pid_with, dev_with = test_post_project_with_metadata()
    # 2
    pid_no, dev_no = test_post_project_without_metadata()
    # 3
    if pid_with and dev_with:
        test_get_project_returns_metadata(pid_with, dev_with)
    # 4
    if pid_with and dev_with:
        test_patch_update_metadata(pid_with, dev_with)
    # 5
    if pid_with and dev_with:
        test_patch_empty_body_noop(pid_with, dev_with)
    # 6
    if dev_with:
        test_patch_nonexistent_404(dev_with)
    # 7
    if pid_with:
        test_patch_wrong_device_404(pid_with)
    # 8
    test_regression_endpoints()

    cleanup()

    # Summary
    print("\n=== SUMMARY ===")
    passed = sum(1 for r in results if r["ok"])
    failed = sum(1 for r in results if not r["ok"])
    print(f"Total: {len(results)} | Passed: {passed} | Failed: {failed}")
    if failed:
        print("\n--- FAILURES ---")
        for r in results:
            if not r["ok"]:
                print(f"  ❌ {r['name']} :: {r['detail']}")
    sys.exit(0 if failed == 0 else 1)


if __name__ == "__main__":
    main()
