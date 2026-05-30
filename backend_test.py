"""
Backend test suite — PATCH /api/projects/{id} UPDATE PROJECT affordance.

Validates the extended PATCH endpoint with the 5 newly-mutable
composition-snapshot fields and the new `exclude_unset` semantics:
  • Field present + null  → CLEAR the field
  • Field omitted         → leave stored value alone

Test plan derived from the 11+1 scenarios in the review request.
"""
import os
import sys
import base64
import json
from typing import Any, Dict, Optional

import requests

BASE = os.environ.get("BACKEND_BASE_URL", "https://luxury-frame-2.preview.emergentagent.com").rstrip("/") + "/api"
DEVICE = "test-device-update-affordance"
OTHER_DEVICE = "test-device-other"

# 1x1 transparent PNG (smallest valid PNG)
TINY_PNG_B64 = (
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="
)


PASSED = 0
FAILED = 0
FAILURES = []


def _check(label: str, condition: bool, details: str = "") -> None:
    global PASSED, FAILED
    if condition:
        PASSED += 1
        print(f"  ✅ {label}")
    else:
        FAILED += 1
        FAILURES.append(f"{label} :: {details}")
        print(f"  ❌ {label} :: {details}")


def _headers(device: str = DEVICE) -> Dict[str, str]:
    return {"X-Device-Id": device, "Content-Type": "application/json"}


def _create_project(payload_extra: Dict[str, Any], device: str = DEVICE) -> Dict[str, Any]:
    body: Dict[str, Any] = {
        "photoBase64": f"data:image/png;base64,{TINY_PNG_B64}",
        "photoAspect": 0.8,
        "frameId": "scandinavian-oak",
        "sizeId": "8x10",
        "matWidth": 28,
        "matColor": "#F5F5F0",
        "frameWidth": 12,
    }
    body.update(payload_extra)
    r = requests.post(f"{BASE}/projects", headers=_headers(device), json=body, timeout=30)
    r.raise_for_status()
    return r.json()


def _get_project(pid: str, device: str = DEVICE) -> Optional[Dict[str, Any]]:
    r = requests.get(f"{BASE}/projects/{pid}", headers=_headers(device), timeout=30)
    if r.status_code == 404:
        return None
    r.raise_for_status()
    return r.json()


def _patch_project(pid: str, body: Dict[str, Any], device: str = DEVICE) -> requests.Response:
    return requests.patch(
        f"{BASE}/projects/{pid}",
        headers=_headers(device),
        data=json.dumps(body),  # use raw data to preserve explicit nulls
        timeout=30,
    )


def _delete_project(pid: str, device: str = DEVICE) -> int:
    r = requests.delete(f"{BASE}/projects/{pid}", headers=_headers(device), timeout=30)
    return r.status_code


def main() -> int:
    print(f"\nBACKEND: {BASE}")
    print(f"DEVICE: {DEVICE}\n")

    # ─────────────────────────────────────────────────────────────────
    # SETUP — seed Projects A, B, C
    # ─────────────────────────────────────────────────────────────────
    print("SETUP — seed 3 projects")
    A = _create_project({
        "matId": "ivory",
        "presentationFormat": "single",
        "placardMetadata": {"title": "Project A"},
        "rightPieceMetadata": None,
        "exportPresetId": "gallery-white",
        "shareAspect": "portrait",
        "collectorCardEnabled": False,
    })
    B = _create_project({
        "matId": "cream",
        "presentationFormat": "diptych",
        "placardMetadata": {"title": "Left B"},
        "rightPieceMetadata": {"title": "Right B"},
        "exportPresetId": "warm-paper",
        "shareAspect": "square",
        "collectorCardEnabled": True,
    })
    C = _create_project({})  # legacy / minimal

    pid_a, pid_b, pid_c = A["id"], B["id"], C["id"]
    print(f"  A={pid_a}  B={pid_b}  C={pid_c}")
    _check("Setup: A has all expected initial fields",
           A.get("matId") == "ivory" and A.get("presentationFormat") == "single"
           and A.get("exportPresetId") == "gallery-white" and A.get("shareAspect") == "portrait"
           and A.get("collectorCardEnabled") is False,
           details=str(A))
    _check("Setup: B has all expected initial fields",
           B.get("matId") == "cream" and B.get("presentationFormat") == "diptych"
           and B.get("exportPresetId") == "warm-paper" and B.get("shareAspect") == "square"
           and B.get("collectorCardEnabled") is True
           and B.get("rightPieceMetadata") == {"title": "Right B"},
           details=str(B))
    _check("Setup: C is legacy (Phase B fields null)",
           C.get("matId") is None and C.get("presentationFormat") is None
           and C.get("exportPresetId") is None and C.get("shareAspect") is None
           and C.get("collectorCardEnabled") is None,
           details=str(C))

    created_ids = [pid_a, pid_b, pid_c]

    # ─────────────────────────────────────────────────────────────────
    # SCENARIO 1 — Full UPDATE PROJECT payload (all 7 mutable fields)
    # ─────────────────────────────────────────────────────────────────
    print("\nSCENARIO 1 — Full UPDATE payload on Project A (all 7 mutable fields)")
    s1_body = {
        "placardMetadata": {"title": "A-updated", "artistName": "New Artist"},
        "rightPieceMetadata": None,  # explicit null — should remain null/cleared
        "matId": "cream",
        "presentationFormat": "diptych",
        "exportPresetId": "charcoal-studio",
        "shareAspect": "landscape",
        "collectorCardEnabled": True,
    }
    r1 = _patch_project(pid_a, s1_body)
    _check("S1: PATCH returns 200", r1.status_code == 200, f"status={r1.status_code} body={r1.text[:200]}")
    if r1.status_code == 200:
        j = r1.json()
        _check("S1: placardMetadata echoes new value",
               j.get("placardMetadata") == {"title": "A-updated", "artistName": "New Artist"},
               details=str(j.get("placardMetadata")))
        _check("S1: rightPieceMetadata is null (cleared)",
               j.get("rightPieceMetadata") is None, details=str(j.get("rightPieceMetadata")))
        _check("S1: matId='cream'", j.get("matId") == "cream", details=str(j.get("matId")))
        _check("S1: presentationFormat='diptych'", j.get("presentationFormat") == "diptych")
        _check("S1: exportPresetId='charcoal-studio'", j.get("exportPresetId") == "charcoal-studio")
        _check("S1: shareAspect='landscape'", j.get("shareAspect") == "landscape")
        _check("S1: collectorCardEnabled=True", j.get("collectorCardEnabled") is True)

        # Re-fetch via GET
        g = _get_project(pid_a)
        _check("S1 GET: placardMetadata persisted", g.get("placardMetadata") == {"title": "A-updated", "artistName": "New Artist"})
        _check("S1 GET: rightPieceMetadata persisted as null", g.get("rightPieceMetadata") is None)
        _check("S1 GET: matId persisted", g.get("matId") == "cream")
        _check("S1 GET: presentationFormat persisted", g.get("presentationFormat") == "diptych")
        _check("S1 GET: exportPresetId persisted", g.get("exportPresetId") == "charcoal-studio")
        _check("S1 GET: shareAspect persisted", g.get("shareAspect") == "landscape")
        _check("S1 GET: collectorCardEnabled persisted", g.get("collectorCardEnabled") is True)

    # ─────────────────────────────────────────────────────────────────
    # SCENARIO 2 — Single-field PATCH (legacy auto-save path)
    # ─────────────────────────────────────────────────────────────────
    print("\nSCENARIO 2 — Single-field PATCH on Project B (only placardMetadata)")
    r2 = _patch_project(pid_b, {"placardMetadata": {"title": "Updated B"}})
    _check("S2: PATCH returns 200", r2.status_code == 200)
    if r2.status_code == 200:
        j = r2.json()
        _check("S2: placardMetadata updated", j.get("placardMetadata") == {"title": "Updated B"})
        _check("S2: rightPieceMetadata UNCHANGED",
               j.get("rightPieceMetadata") == {"title": "Right B"}, details=str(j.get("rightPieceMetadata")))
        _check("S2: matId UNCHANGED ('cream')", j.get("matId") == "cream", details=str(j.get("matId")))
        _check("S2: presentationFormat UNCHANGED ('diptych')", j.get("presentationFormat") == "diptych")
        _check("S2: exportPresetId UNCHANGED ('warm-paper')", j.get("exportPresetId") == "warm-paper")
        _check("S2: shareAspect UNCHANGED ('square')", j.get("shareAspect") == "square")
        _check("S2: collectorCardEnabled UNCHANGED (True)", j.get("collectorCardEnabled") is True)

        g = _get_project(pid_b)
        _check("S2 GET: confirms all other fields preserved",
               g.get("matId") == "cream"
               and g.get("presentationFormat") == "diptych"
               and g.get("exportPresetId") == "warm-paper"
               and g.get("shareAspect") == "square"
               and g.get("collectorCardEnabled") is True
               and g.get("rightPieceMetadata") == {"title": "Right B"}
               and g.get("placardMetadata") == {"title": "Updated B"},
               details=str(g))

    # ─────────────────────────────────────────────────────────────────
    # SCENARIO 3 — CLEAR rightPieceMetadata via explicit null
    # ─────────────────────────────────────────────────────────────────
    print("\nSCENARIO 3 — CLEAR rightPieceMetadata + flip to single (Project B)")
    r3 = _patch_project(pid_b, {"rightPieceMetadata": None, "presentationFormat": "single"})
    _check("S3: PATCH returns 200", r3.status_code == 200)
    if r3.status_code == 200:
        j = r3.json()
        _check("S3: rightPieceMetadata is null (cleared)", j.get("rightPieceMetadata") is None, details=str(j.get("rightPieceMetadata")))
        _check("S3: presentationFormat='single'", j.get("presentationFormat") == "single")
        # other fields untouched
        _check("S3: matId UNCHANGED ('cream')", j.get("matId") == "cream")
        _check("S3: placardMetadata UNCHANGED", j.get("placardMetadata") == {"title": "Updated B"})

        g = _get_project(pid_b)
        _check("S3 GET: rightPieceMetadata is null in DB", g.get("rightPieceMetadata") is None)
        _check("S3 GET: presentationFormat is 'single' in DB", g.get("presentationFormat") == "single")

    # ─────────────────────────────────────────────────────────────────
    # SCENARIO 4 — OMIT rightPieceMetadata → leave alone (fresh Project D)
    # ─────────────────────────────────────────────────────────────────
    print("\nSCENARIO 4 — OMIT rightPieceMetadata → leave alone (Project D)")
    D = _create_project({
        "matId": "cream",
        "presentationFormat": "diptych",
        "placardMetadata": {"title": "Left D"},
        "rightPieceMetadata": {"title": "D-right"},
        "exportPresetId": "warm-paper",
        "shareAspect": "portrait",
        "collectorCardEnabled": True,
    })
    pid_d = D["id"]
    created_ids.append(pid_d)
    _check("S4 setup: D has rightPieceMetadata={'title':'D-right'}",
           D.get("rightPieceMetadata") == {"title": "D-right"})

    # OMIT rightPieceMetadata key entirely
    r4 = _patch_project(pid_d, {"placardMetadata": {"title": "D-updated"}})
    _check("S4: PATCH returns 200", r4.status_code == 200)
    if r4.status_code == 200:
        j = r4.json()
        _check("S4: placardMetadata updated", j.get("placardMetadata") == {"title": "D-updated"})
        _check("S4: rightPieceMetadata UNCHANGED ({'title':'D-right'})",
               j.get("rightPieceMetadata") == {"title": "D-right"}, details=str(j.get("rightPieceMetadata")))

        g = _get_project(pid_d)
        _check("S4 GET: rightPieceMetadata preserved in DB",
               g.get("rightPieceMetadata") == {"title": "D-right"})
        _check("S4 GET: placardMetadata updated in DB",
               g.get("placardMetadata") == {"title": "D-updated"})

    # ─────────────────────────────────────────────────────────────────
    # SCENARIO 5 — Mixed valid + null fields
    # ─────────────────────────────────────────────────────────────────
    print("\nSCENARIO 5 — Mixed valid + null (Project A)")
    r5 = _patch_project(pid_a, {
        "matId": "ivory",
        "presentationFormat": None,
        "exportPresetId": "gallery-white",
    })
    _check("S5: PATCH returns 200", r5.status_code == 200)
    if r5.status_code == 200:
        j = r5.json()
        _check("S5: matId='ivory'", j.get("matId") == "ivory")
        _check("S5: presentationFormat is null (cleared)", j.get("presentationFormat") is None, details=str(j.get("presentationFormat")))
        _check("S5: exportPresetId='gallery-white'", j.get("exportPresetId") == "gallery-white")
        # Other fields should be untouched from scenario 1
        _check("S5: shareAspect UNCHANGED ('landscape')", j.get("shareAspect") == "landscape")
        _check("S5: collectorCardEnabled UNCHANGED (True)", j.get("collectorCardEnabled") is True)

    # ─────────────────────────────────────────────────────────────────
    # SCENARIO 6 — Empty PATCH
    # ─────────────────────────────────────────────────────────────────
    print("\nSCENARIO 6 — Empty PATCH on Project A")
    a_before = _get_project(pid_a)
    r6 = _patch_project(pid_a, {})
    _check("S6: PATCH returns 200", r6.status_code == 200)
    if r6.status_code == 200:
        j = r6.json()
        _check("S6: response equals existing doc (no-op)",
               j.get("matId") == a_before.get("matId")
               and j.get("presentationFormat") == a_before.get("presentationFormat")
               and j.get("exportPresetId") == a_before.get("exportPresetId")
               and j.get("shareAspect") == a_before.get("shareAspect")
               and j.get("collectorCardEnabled") == a_before.get("collectorCardEnabled")
               and j.get("placardMetadata") == a_before.get("placardMetadata")
               and j.get("rightPieceMetadata") == a_before.get("rightPieceMetadata"),
               details=f"before={a_before} after={j}")

    # ─────────────────────────────────────────────────────────────────
    # SCENARIO 7 — Sequential PATCHes (idempotent re-tap)
    # ─────────────────────────────────────────────────────────────────
    print("\nSCENARIO 7 — Sequential identical PATCHes on Project C")
    payload_7 = {"exportPresetId": "warm-paper", "shareAspect": "landscape", "collectorCardEnabled": False}
    r7a = _patch_project(pid_c, payload_7)
    r7b = _patch_project(pid_c, payload_7)
    _check("S7: first PATCH returns 200", r7a.status_code == 200)
    _check("S7: second PATCH returns 200", r7b.status_code == 200)
    if r7a.status_code == 200 and r7b.status_code == 200:
        ja, jb = r7a.json(), r7b.json()
        _check("S7: both PATCHes return same shape",
               ja.get("exportPresetId") == jb.get("exportPresetId") == "warm-paper"
               and ja.get("shareAspect") == jb.get("shareAspect") == "landscape"
               and ja.get("collectorCardEnabled") is False and jb.get("collectorCardEnabled") is False,
               details=f"first={ja} second={jb}")
        g = _get_project(pid_c)
        _check("S7 GET: values persist after second PATCH",
               g.get("exportPresetId") == "warm-paper"
               and g.get("shareAspect") == "landscape"
               and g.get("collectorCardEnabled") is False)

    # ─────────────────────────────────────────────────────────────────
    # SCENARIO 8 — Ownership enforcement
    # ─────────────────────────────────────────────────────────────────
    print("\nSCENARIO 8 — Wrong X-Device-Id → 404")
    a_before = _get_project(pid_a)
    r8 = _patch_project(pid_a, {"placardMetadata": {"title": "HIJACKED"}}, device=OTHER_DEVICE)
    _check("S8: returns 404 for wrong device", r8.status_code == 404, f"status={r8.status_code}")
    a_after = _get_project(pid_a)
    _check("S8: Project A document UNCHANGED",
           a_before == a_after, details=f"before={a_before} after={a_after}")

    # ─────────────────────────────────────────────────────────────────
    # SCENARIO 9 — Non-existent project
    # ─────────────────────────────────────────────────────────────────
    print("\nSCENARIO 9 — PATCH non-existent project → 404")
    r9 = _patch_project("nonexistent-uuid-zzz", {"placardMetadata": {"title": "X"}})
    _check("S9: returns 404", r9.status_code == 404, f"status={r9.status_code}")

    # ─────────────────────────────────────────────────────────────────
    # SCENARIO 10 — Boolean false distinct from null
    # ─────────────────────────────────────────────────────────────────
    print("\nSCENARIO 10 — collectorCardEnabled=False distinct from null")
    # After S1, Project A had collectorCardEnabled=True; S5/S6 didn't change it.
    a_before = _get_project(pid_a)
    _check("S10 pre: collectorCardEnabled is True", a_before.get("collectorCardEnabled") is True, details=str(a_before.get("collectorCardEnabled")))
    r10 = _patch_project(pid_a, {"collectorCardEnabled": False})
    _check("S10: PATCH returns 200", r10.status_code == 200)
    if r10.status_code == 200:
        j = r10.json()
        _check("S10: collectorCardEnabled is False (NOT null)",
               j.get("collectorCardEnabled") is False, details=str(j.get("collectorCardEnabled")))
        g = _get_project(pid_a)
        _check("S10 GET: collectorCardEnabled is False in DB",
               g.get("collectorCardEnabled") is False, details=str(g.get("collectorCardEnabled")))

    # ─────────────────────────────────────────────────────────────────
    # SCENARIO 12 — Regression sweep
    # ─────────────────────────────────────────────────────────────────
    print("\nSCENARIO 12 — Regression sweep")
    # GET /api/projects shape
    rgp = requests.get(f"{BASE}/projects", headers=_headers(), timeout=30)
    _check("Reg: GET /api/projects returns 200", rgp.status_code == 200)
    if rgp.status_code == 200:
        body = rgp.json()
        _check("Reg: /api/projects has 'projects' key list", isinstance(body.get("projects"), list))

    # Frames
    rf = requests.get(f"{BASE}/frames", timeout=30)
    _check("Reg: GET /api/frames 200", rf.status_code == 200)
    if rf.status_code == 200:
        frames = rf.json().get("frames", [])
        _check("Reg: /api/frames count=5", len(frames) == 5, details=f"count={len(frames)}")

    # Mats
    rm = requests.get(f"{BASE}/mats", timeout=30)
    _check("Reg: GET /api/mats 200", rm.status_code == 200)
    if rm.status_code == 200:
        mats = rm.json().get("mats", [])
        _check("Reg: /api/mats count=3", len(mats) == 3, details=f"count={len(mats)}")

    # Sizes
    rs = requests.get(f"{BASE}/sizes", timeout=30)
    _check("Reg: GET /api/sizes 200", rs.status_code == 200)
    if rs.status_code == 200:
        sizes = rs.json().get("sizes", [])
        _check("Reg: /api/sizes count=16", len(sizes) == 16, details=f"count={len(sizes)}")

    # ─────────────────────────────────────────────────────────────────
    # SCENARIO 11 — Cleanup
    # ─────────────────────────────────────────────────────────────────
    print("\nSCENARIO 11 — Cleanup (DELETE all created projects)")
    for pid in created_ids:
        sc = _delete_project(pid)
        _check(f"Cleanup: DELETE {pid[:8]}… returns 200", sc == 200, details=f"status={sc}")

    # ─────────────────────────────────────────────────────────────────
    # Summary
    # ─────────────────────────────────────────────────────────────────
    print(f"\n{'=' * 60}")
    print(f"SUMMARY: {PASSED} PASSED, {FAILED} FAILED")
    if FAILURES:
        print("\nFAILURES:")
        for f in FAILURES:
            print(f"  • {f}")
    print(f"{'=' * 60}\n")
    return 0 if FAILED == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
