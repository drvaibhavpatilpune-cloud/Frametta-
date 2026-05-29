#!/usr/bin/env python3
"""
P2 RE-OPEN STATE — backend regression test for the new optional
`matId` and `presentationFormat` fields on POST /api/projects.

Validates:
  1. POST /api/projects WITH matId + presentationFormat → 200, echo both
  2. POST /api/projects WITHOUT them → 200, both fields are null (backward compat)
  3. POST /api/projects with presentationFormat="diptych" + rightPieceMetadata → 200, all echo
  4. GET /api/projects/{id} round-trips both fields exactly
  5. GET /api/projects list surfaces both fields for the same device
  6. PATCH /api/projects/{id} with placardMetadata only does NOT clobber matId/presentationFormat
  7. DELETE cleanup for all created projects
  8. Regression sweep on /api/frames, /api/mats, /api/sizes, /api/projects shape

Run:
  python /app/backend_test.py
"""
import base64
import json
import os
import sys
import time
import uuid
from typing import Any, Dict, List, Optional

import requests

BACKEND_URL = "https://luxury-frame-2.preview.emergentagent.com"
API_BASE = f"{BACKEND_URL}/api"
DEVICE_ID = "test-device-p2-reopen"
HEADERS = {"X-Device-Id": DEVICE_ID, "Content-Type": "application/json"}

# A tiny but valid 1x1 PNG (transparent) — the brief permits any minimal valid placeholder.
TINY_PNG_BASE64 = (
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="
)

PASS = "[PASS]"
FAIL = "[FAIL]"
INFO = "[INFO]"

results: List[Dict[str, Any]] = []
created_project_ids: List[str] = []


def record(name: str, ok: bool, detail: str = "") -> bool:
    results.append({"name": name, "ok": ok, "detail": detail})
    tag = PASS if ok else FAIL
    print(f"{tag} {name}" + (f" — {detail}" if detail else ""))
    return ok


def make_project_payload(
    matId: Optional[str] = None,
    presentationFormat: Optional[str] = None,
    rightPieceMetadata: Optional[Dict[str, Any]] = None,
    title: Optional[str] = None,
) -> Dict[str, Any]:
    body: Dict[str, Any] = {
        "title": title or f"P2 Test Project {uuid.uuid4().hex[:6]}",
        "photoBase64": f"data:image/png;base64,{TINY_PNG_BASE64}",
        "photoAspect": 1.0,
        "frameId": "scandinavian-oak",
        "sizeId": "8x10",
        "matWidth": 22,
        "matColor": "#F2EAD6",
        "frameWidth": 14,
    }
    if matId is not None:
        body["matId"] = matId
    if presentationFormat is not None:
        body["presentationFormat"] = presentationFormat
    if rightPieceMetadata is not None:
        body["rightPieceMetadata"] = rightPieceMetadata
    return body


def cleanup():
    print(f"\n{INFO} Cleanup — deleting {len(created_project_ids)} project(s)…")
    for pid in created_project_ids:
        try:
            r = requests.delete(
                f"{API_BASE}/projects/{pid}",
                headers={"X-Device-Id": DEVICE_ID},
                timeout=20,
            )
            print(f"   DELETE /api/projects/{pid} → {r.status_code}")
        except Exception as exc:
            print(f"   DELETE /api/projects/{pid} EXC → {exc}")


# ──────────────────────────────────────────────────────────────────────────
# 1. POST /api/projects WITH new fields
# ──────────────────────────────────────────────────────────────────────────
def t1_post_with_new_fields() -> Optional[str]:
    print(f"\n{INFO} --- T1: POST /api/projects WITH matId + presentationFormat ---")
    body = make_project_payload(matId="ivory", presentationFormat="single")
    try:
        r = requests.post(f"{API_BASE}/projects", headers=HEADERS, data=json.dumps(body), timeout=30)
    except Exception as exc:
        record("T1.network", False, str(exc))
        return None
    if not record("T1.status==200", r.status_code == 200, f"got {r.status_code} body={r.text[:300]}"):
        return None
    try:
        data = r.json()
    except Exception as exc:
        record("T1.json_parse", False, str(exc))
        return None
    record("T1.has_id", isinstance(data.get("id"), str) and len(data["id"]) > 0, f"id={data.get('id')}")
    record("T1.has_createdAt", isinstance(data.get("createdAt"), str), f"createdAt={data.get('createdAt')}")
    record("T1.matId==ivory", data.get("matId") == "ivory", f"matId={data.get('matId')!r}")
    record(
        "T1.presentationFormat==single",
        data.get("presentationFormat") == "single",
        f"presentationFormat={data.get('presentationFormat')!r}",
    )
    record("T1.deviceId_set", data.get("deviceId") == DEVICE_ID, f"deviceId={data.get('deviceId')!r}")
    pid = data.get("id")
    if pid:
        created_project_ids.append(pid)
    return pid


# ──────────────────────────────────────────────────────────────────────────
# 2. POST /api/projects WITHOUT new fields  (backward compat)
# ──────────────────────────────────────────────────────────────────────────
def t2_post_without_new_fields() -> Optional[str]:
    print(f"\n{INFO} --- T2: POST /api/projects WITHOUT new fields (backward compat) ---")
    body = make_project_payload()  # no matId, no presentationFormat
    try:
        r = requests.post(f"{API_BASE}/projects", headers=HEADERS, data=json.dumps(body), timeout=30)
    except Exception as exc:
        record("T2.network", False, str(exc))
        return None
    if not record("T2.status==200", r.status_code == 200, f"got {r.status_code} body={r.text[:300]}"):
        return None
    data = r.json()
    record("T2.has_id", isinstance(data.get("id"), str), f"id={data.get('id')}")
    # Either None / missing acceptable
    matId_val = data.get("matId", None)
    pf_val = data.get("presentationFormat", None)
    record(
        "T2.matId is null/missing",
        matId_val is None,
        f"matId={matId_val!r} (None/missing is acceptable)",
    )
    record(
        "T2.presentationFormat is null/missing",
        pf_val is None,
        f"presentationFormat={pf_val!r} (None/missing is acceptable)",
    )
    pid = data.get("id")
    if pid:
        created_project_ids.append(pid)
    return pid


# ──────────────────────────────────────────────────────────────────────────
# 3. POST /api/projects with presentationFormat="diptych" + rightPieceMetadata
# ──────────────────────────────────────────────────────────────────────────
def t3_post_diptych() -> Optional[str]:
    print(f"\n{INFO} --- T3: POST /api/projects diptych + rightPieceMetadata ---")
    right_meta = {"title": "Right Piece", "artistName": "Test Artist"}
    body = make_project_payload(
        matId="cream",
        presentationFormat="diptych",
        rightPieceMetadata=right_meta,
    )
    try:
        r = requests.post(f"{API_BASE}/projects", headers=HEADERS, data=json.dumps(body), timeout=30)
    except Exception as exc:
        record("T3.network", False, str(exc))
        return None
    if not record("T3.status==200", r.status_code == 200, f"got {r.status_code} body={r.text[:300]}"):
        return None
    data = r.json()
    record("T3.matId==cream", data.get("matId") == "cream", f"matId={data.get('matId')!r}")
    record(
        "T3.presentationFormat==diptych",
        data.get("presentationFormat") == "diptych",
        f"presentationFormat={data.get('presentationFormat')!r}",
    )
    record(
        "T3.rightPieceMetadata_echo",
        data.get("rightPieceMetadata") == right_meta,
        f"rightPieceMetadata={data.get('rightPieceMetadata')!r}",
    )
    pid = data.get("id")
    if pid:
        created_project_ids.append(pid)
    return pid


# ──────────────────────────────────────────────────────────────────────────
# 4. GET /api/projects/{id} — round-trip both fields
# ──────────────────────────────────────────────────────────────────────────
def t4_get_roundtrip(t1_id: Optional[str], t2_id: Optional[str], t3_id: Optional[str]):
    print(f"\n{INFO} --- T4: GET /api/projects/{{id}} round-trip ---")
    cases = [
        (t1_id, "T1", {"matId": "ivory", "presentationFormat": "single"}),
        (t2_id, "T2", {"matId": None, "presentationFormat": None}),
        (
            t3_id,
            "T3",
            {
                "matId": "cream",
                "presentationFormat": "diptych",
                "rightPieceMetadata": {"title": "Right Piece", "artistName": "Test Artist"},
            },
        ),
    ]
    for pid, label, expected in cases:
        if not pid:
            record(f"T4.{label}.skipped", False, "no id from POST")
            continue
        try:
            r = requests.get(
                f"{API_BASE}/projects/{pid}", headers={"X-Device-Id": DEVICE_ID}, timeout=20
            )
        except Exception as exc:
            record(f"T4.{label}.network", False, str(exc))
            continue
        if not record(f"T4.{label}.status==200", r.status_code == 200, f"got {r.status_code}"):
            continue
        data = r.json()
        for key, exp in expected.items():
            actual = data.get(key, None)
            record(
                f"T4.{label}.{key}_roundtrip",
                actual == exp,
                f"expected={exp!r} actual={actual!r}",
            )


# ──────────────────────────────────────────────────────────────────────────
# 5. GET /api/projects list — surfaces both fields per item
# ──────────────────────────────────────────────────────────────────────────
def t5_list_projects(expected_ids: List[str]):
    print(f"\n{INFO} --- T5: GET /api/projects (list) ---")
    try:
        r = requests.get(
            f"{API_BASE}/projects", headers={"X-Device-Id": DEVICE_ID}, timeout=20
        )
    except Exception as exc:
        record("T5.network", False, str(exc))
        return
    if not record("T5.status==200", r.status_code == 200, f"got {r.status_code}"):
        return
    payload = r.json()
    record(
        "T5.shape_has_projects",
        isinstance(payload, dict) and isinstance(payload.get("projects"), list),
        f"keys={list(payload.keys()) if isinstance(payload, dict) else type(payload)}",
    )
    by_id = {p.get("id"): p for p in payload.get("projects", []) if isinstance(p, dict)}
    record(
        "T5.expected_ids_present",
        all(pid in by_id for pid in expected_ids if pid),
        f"expected={expected_ids} found_in_list={[pid for pid in expected_ids if pid in by_id]}",
    )
    expectations = {
        expected_ids[0] if len(expected_ids) > 0 else None: ("ivory", "single"),
        expected_ids[1] if len(expected_ids) > 1 else None: (None, None),
        expected_ids[2] if len(expected_ids) > 2 else None: ("cream", "diptych"),
    }
    for pid, (exp_mat, exp_pf) in expectations.items():
        if not pid or pid not in by_id:
            continue
        item = by_id[pid]
        record(
            f"T5.list[{pid[:8]}].matId",
            item.get("matId") == exp_mat,
            f"expected={exp_mat!r} actual={item.get('matId')!r}",
        )
        record(
            f"T5.list[{pid[:8]}].presentationFormat",
            item.get("presentationFormat") == exp_pf,
            f"expected={exp_pf!r} actual={item.get('presentationFormat')!r}",
        )


# ──────────────────────────────────────────────────────────────────────────
# 6. PATCH /api/projects/{id} placardMetadata does NOT clobber new fields
# ──────────────────────────────────────────────────────────────────────────
def t6_patch_does_not_clobber(pid: Optional[str], expected_mat: Optional[str], expected_pf: Optional[str]):
    print(f"\n{INFO} --- T6: PATCH placardMetadata preserves matId/presentationFormat ---")
    if not pid:
        record("T6.skipped", False, "no project id")
        return
    body = {"placardMetadata": {"title": "Updated"}}
    try:
        r = requests.patch(
            f"{API_BASE}/projects/{pid}",
            headers=HEADERS,
            data=json.dumps(body),
            timeout=20,
        )
    except Exception as exc:
        record("T6.network", False, str(exc))
        return
    if not record("T6.status==200", r.status_code == 200, f"got {r.status_code} body={r.text[:300]}"):
        return
    data = r.json()
    record(
        "T6.placardMetadata.title=='Updated'",
        isinstance(data.get("placardMetadata"), dict)
        and data["placardMetadata"].get("title") == "Updated",
        f"placardMetadata={data.get('placardMetadata')!r}",
    )
    record(
        "T6.matId_preserved",
        data.get("matId") == expected_mat,
        f"expected={expected_mat!r} actual={data.get('matId')!r}",
    )
    record(
        "T6.presentationFormat_preserved",
        data.get("presentationFormat") == expected_pf,
        f"expected={expected_pf!r} actual={data.get('presentationFormat')!r}",
    )
    # Re-fetch via GET to confirm DB persistence (not just response echo).
    try:
        r2 = requests.get(
            f"{API_BASE}/projects/{pid}", headers={"X-Device-Id": DEVICE_ID}, timeout=20
        )
        if r2.status_code == 200:
            d2 = r2.json()
            record(
                "T6.refetch.matId_preserved",
                d2.get("matId") == expected_mat,
                f"expected={expected_mat!r} actual={d2.get('matId')!r}",
            )
            record(
                "T6.refetch.presentationFormat_preserved",
                d2.get("presentationFormat") == expected_pf,
                f"expected={expected_pf!r} actual={d2.get('presentationFormat')!r}",
            )
            record(
                "T6.refetch.placardMetadata.title=='Updated'",
                isinstance(d2.get("placardMetadata"), dict)
                and d2["placardMetadata"].get("title") == "Updated",
                f"placardMetadata={d2.get('placardMetadata')!r}",
            )
    except Exception as exc:
        record("T6.refetch.network", False, str(exc))


# ──────────────────────────────────────────────────────────────────────────
# 8. Regression sweep
# ──────────────────────────────────────────────────────────────────────────
def t8_regression_sweep():
    print(f"\n{INFO} --- T8: Regression sweep (/api/frames, /api/mats, /api/sizes, /api/projects) ---")
    # /api/frames
    try:
        r = requests.get(f"{API_BASE}/frames", timeout=20)
        record("T8.frames.status==200", r.status_code == 200, f"got {r.status_code}")
        if r.status_code == 200:
            data = r.json()
            frames = data.get("frames", []) if isinstance(data, dict) else []
            record("T8.frames.count==5", len(frames) == 5, f"count={len(frames)}")
    except Exception as exc:
        record("T8.frames.network", False, str(exc))
    # /api/mats
    try:
        r = requests.get(f"{API_BASE}/mats", timeout=20)
        record("T8.mats.status==200", r.status_code == 200, f"got {r.status_code}")
        if r.status_code == 200:
            data = r.json()
            mats = data.get("mats", []) if isinstance(data, dict) else []
            record("T8.mats.count==3", len(mats) == 3, f"count={len(mats)}")
    except Exception as exc:
        record("T8.mats.network", False, str(exc))
    # /api/sizes
    try:
        r = requests.get(f"{API_BASE}/sizes", timeout=20)
        record("T8.sizes.status==200", r.status_code == 200, f"got {r.status_code}")
        if r.status_code == 200:
            data = r.json()
            sizes = data.get("sizes", []) if isinstance(data, dict) else []
            record("T8.sizes.count==16", len(sizes) == 16, f"count={len(sizes)}")
    except Exception as exc:
        record("T8.sizes.network", False, str(exc))
    # /api/projects with X-Device-Id (shape)
    try:
        r = requests.get(
            f"{API_BASE}/projects", headers={"X-Device-Id": DEVICE_ID}, timeout=20
        )
        record("T8.projects.status==200", r.status_code == 200, f"got {r.status_code}")
        if r.status_code == 200:
            payload = r.json()
            record(
                "T8.projects.shape",
                isinstance(payload, dict) and isinstance(payload.get("projects"), list),
                f"keys={list(payload.keys()) if isinstance(payload, dict) else type(payload)}",
            )
    except Exception as exc:
        record("T8.projects.network", False, str(exc))


def main():
    print(f"{INFO} Backend base URL: {API_BASE}")
    print(f"{INFO} Device-Id: {DEVICE_ID}")

    t1_id = t1_post_with_new_fields()
    t2_id = t2_post_without_new_fields()
    t3_id = t3_post_diptych()

    t4_get_roundtrip(t1_id, t2_id, t3_id)
    t5_list_projects([t1_id, t2_id, t3_id])

    # T6 — patch T1 (matId=ivory / presentationFormat=single) and assert preservation
    t6_patch_does_not_clobber(t1_id, expected_mat="ivory", expected_pf="single")

    t8_regression_sweep()

    cleanup()

    # Final summary
    total = len(results)
    passed = sum(1 for r in results if r["ok"])
    failed = total - passed
    print(f"\n{'='*70}")
    print(f"SUMMARY — passed {passed}/{total}  (failed={failed})")
    print(f"{'='*70}")
    if failed:
        print("FAILED CHECKS:")
        for r in results:
            if not r["ok"]:
                print(f"  - {r['name']} — {r['detail']}")
    sys.exit(0 if failed == 0 else 1)


if __name__ == "__main__":
    main()
