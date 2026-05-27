"""
F3a — FrameCraft Backend Export Pipeline Validation
READ-ONLY validation of the FastAPI backend used by the 4:5 portrait export composition.

Tests:
  - GET /api/frames     — shape { frames, categories, collections }; required fields incl. archetype + material
  - GET /api/sizes      — id, label, width, height
  - GET /api/mats       — id, name, color (with hex validation; pure white forbidden)
  - GET /api/projects   — projects list (requires X-Device-Id header)
  - GET /api/favorites  — 200 with X-Device-Id, 422 without
  - CORS preflight / Access-Control-Allow-Origin
  - No 500 errors across the surface
"""
import json
import os
import re
import sys
from pathlib import Path

import requests

# Resolve PUBLIC backend URL from frontend .env (EXPO_PUBLIC_BACKEND_URL),
# never hardcoded.
def _load_public_url() -> str:
    env_path = Path("/app/frontend/.env")
    for line in env_path.read_text().splitlines():
        if line.startswith("EXPO_PUBLIC_BACKEND_URL="):
            return line.split("=", 1)[1].strip().strip('"')
    raise RuntimeError("EXPO_PUBLIC_BACKEND_URL not found in /app/frontend/.env")


PUBLIC_URL = _load_public_url()
BASE = f"{PUBLIC_URL}/api"
DEVICE = "framecraft-f3a-test-7f31"

results = []


def record(name: str, ok: bool, detail: str = ""):
    results.append({"name": name, "pass": ok, "detail": detail})
    status = "PASS" if ok else "FAIL"
    print(f"[{status}] {name} — {detail}")


def is_valid_hex(s: str) -> bool:
    return isinstance(s, str) and bool(re.fullmatch(r"#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})", s))


# ────────────────────────────────────────────────────────────────────
def test_frames():
    try:
        r = requests.get(f"{BASE}/frames", timeout=20)
    except Exception as e:
        record("GET /api/frames reachable", False, f"exception: {e}")
        return
    record("GET /api/frames status=200", r.status_code == 200, f"status={r.status_code}")
    if r.status_code != 200:
        record("GET /api/frames body", False, f"body={r.text[:200]}")
        return
    try:
        data = r.json()
    except Exception as e:
        record("GET /api/frames JSON parse", False, f"err={e}")
        return

    # Shape: top-level keys
    has_frames = "frames" in data and isinstance(data["frames"], list)
    has_cats = "categories" in data and isinstance(data["categories"], list)
    has_colls = "collections" in data and isinstance(data["collections"], list)
    record(
        "GET /api/frames shape { frames, categories, collections }",
        has_frames and has_cats and has_colls,
        f"frames={has_frames} categories={has_cats} collections={has_colls}",
    )
    if not has_frames:
        return

    frames = data["frames"]
    record(
        "frames array is non-empty (check #3)",
        len(frames) > 0,
        f"count={len(frames)}",
    )

    # Required base fields used by F1A frame realism cue + inventory card
    required = ["id", "name", "archetype", "material", "category", "color"]
    bad = []
    for f in frames:
        for k in required:
            if k not in f:
                bad.append(f"{f.get('id','?')}.missing:{k}")
    record(
        "every frame has [id, name, archetype, material, category, color]",
        not bad,
        ("OK" if not bad else f"missing={bad[:8]}"),
    )

    # Check #1: archetype + material non-null and non-empty
    bad_arch_mat = []
    for f in frames:
        if not (isinstance(f.get("archetype"), str) and f["archetype"].strip()):
            bad_arch_mat.append(f"{f.get('id','?')}.archetype={f.get('archetype')!r}")
        if not (isinstance(f.get("material"), str) and f["material"].strip()):
            bad_arch_mat.append(f"{f.get('id','?')}.material={f.get('material')!r}")
    record(
        "check #1 — every frame has valid (non-null, non-empty) archetype + material",
        not bad_arch_mat,
        ("OK" if not bad_arch_mat else f"violations={bad_arch_mat}"),
    )

    # Check #2: non-null color (the moulding base color)
    bad_color = []
    for f in frames:
        c = f.get("color")
        if not (isinstance(c, str) and c.strip()):
            bad_color.append(f"{f.get('id','?')}.color={c!r}")
        elif not is_valid_hex(c):
            # Color is required to be valid; record as soft observation but treat as
            # critical for the export pipeline.
            bad_color.append(f"{f.get('id','?')}.color={c!r}(bad-hex)")
    record(
        "check #2 — every frame has non-null hex color",
        not bad_color,
        ("OK" if not bad_color else f"violations={bad_color}"),
    )

    # Profile metadata fields used by export composition
    profile_fields = ["profile", "linerColor", "linerWidth", "floatGap", "outerRadius",
                      "defaultWidth", "matColor", "matWidth"]
    missing_profile = []
    for f in frames:
        for k in profile_fields:
            if k not in f:
                missing_profile.append(f"{f.get('id','?')}.missing:{k}")
    record(
        "frames carry profile metadata (profile, linerColor, linerWidth, floatGap, outerRadius, defaultWidth, matColor, matWidth)",
        not missing_profile,
        ("OK" if not missing_profile else f"missing={missing_profile[:12]}"),
    )

    # Diagnostic dump (first 2 frames)
    sample = [{k: frames[i].get(k) for k in required + ["profile", "defaultWidth",
              "linerColor", "linerWidth", "floatGap"]} for i in range(min(2, len(frames)))]
    print(f"        sample={json.dumps(sample, indent=2)}")


# ────────────────────────────────────────────────────────────────────
def test_sizes():
    try:
        r = requests.get(f"{BASE}/sizes", timeout=20)
    except Exception as e:
        record("GET /api/sizes reachable", False, f"exception: {e}")
        return
    record("GET /api/sizes status=200", r.status_code == 200, f"status={r.status_code}")
    if r.status_code != 200:
        return
    data = r.json()
    sizes = data.get("sizes", [])
    record("GET /api/sizes returns 'sizes' array", isinstance(sizes, list), f"type={type(sizes).__name__}")

    required = ["id", "label", "width", "height"]
    bad = []
    for s in sizes:
        for k in required:
            if k not in s:
                bad.append(f"{s.get('id','?')}.missing:{k}")
    record(
        "every size has [id, label, width, height]",
        not bad,
        ("OK" if not bad else f"missing={bad[:8]}"),
    )

    # Check #4 — at least one entry with both width and height as positive numbers
    ok_positive = any(
        isinstance(s.get("width"), (int, float)) and s["width"] > 0
        and isinstance(s.get("height"), (int, float)) and s["height"] > 0
        for s in sizes
    )
    record(
        "check #4 — sizes contains at least one entry with positive width AND height",
        ok_positive,
        f"count={len(sizes)}",
    )


# ────────────────────────────────────────────────────────────────────
def test_mats():
    try:
        r = requests.get(f"{BASE}/mats", timeout=20)
    except Exception as e:
        record("GET /api/mats reachable", False, f"exception: {e}")
        return
    record("GET /api/mats status=200", r.status_code == 200, f"status={r.status_code}")
    if r.status_code != 200:
        return
    data = r.json()
    mats = data.get("mats", [])
    record("GET /api/mats returns 'mats' array", isinstance(mats, list), f"len={len(mats)}")

    # Check #5 — non-empty + every entry has valid id/name/color
    record(
        "check #5a — mats array non-empty",
        len(mats) > 0,
        f"count={len(mats)}",
    )

    required = ["id", "name", "color"]
    bad = []
    for m in mats:
        for k in required:
            if k not in m:
                bad.append(f"{m.get('id','?')}.missing:{k}")
    record(
        "every mat has [id, name, color]",
        not bad,
        ("OK" if not bad else f"missing={bad[:8]}"),
    )

    # Check #5b — each mat color is valid hex (special-case: 'none' entry has color=null
    # which is the explicit signal for "no mat"; this is allowed by the API contract).
    bad_color = []
    for m in mats:
        c = m.get("color")
        if c is None:
            # Allowed only for the explicit "no mat" preset (id=='none' typically).
            # We still record this for the report.
            print(f"        note: mat id={m.get('id')!r} has color=null (NO_MAT preset)")
            continue
        if not is_valid_hex(c):
            bad_color.append(f"{m.get('id','?')}.color={c!r}")
    record(
        "check #5b — every non-null mat color is valid hex",
        not bad_color,
        ("OK" if not bad_color else f"violations={bad_color}"),
    )

    # Also re-confirm "never pure bright white" rule (subset of the F3a brief).
    pure_white = [m.get("id") for m in mats
                  if isinstance(m.get("color"), str) and m["color"].upper() in ("#FFFFFF", "#FFF")]
    record(
        "check #5c — no mat color is pure bright white (#FFFFFF / #FFF)",
        not pure_white,
        ("OK" if not pure_white else f"violations={pure_white}"),
    )


# ────────────────────────────────────────────────────────────────────
def test_projects():
    # Without X-Device-Id → expect 422 (FastAPI Header(...) required validation)
    try:
        r0 = requests.get(f"{BASE}/projects", timeout=20)
    except Exception as e:
        record("GET /api/projects reachable", False, f"exception: {e}")
        return
    record(
        "GET /api/projects WITHOUT X-Device-Id → 422",
        r0.status_code == 422,
        f"status={r0.status_code}",
    )

    # With X-Device-Id → expect 200
    try:
        r1 = requests.get(f"{BASE}/projects", headers={"X-Device-Id": DEVICE}, timeout=20)
    except Exception as e:
        record("GET /api/projects WITH X-Device-Id reachable", False, f"exception: {e}")
        return
    record(
        "GET /api/projects WITH X-Device-Id → 200",
        r1.status_code == 200,
        f"status={r1.status_code}",
    )
    if r1.status_code == 200:
        try:
            data = r1.json()
        except Exception as e:
            record("GET /api/projects JSON parse", False, f"err={e}")
            return
        record(
            "GET /api/projects returns 'projects' list",
            isinstance(data.get("projects"), list),
            f"type={type(data.get('projects')).__name__}",
        )


# ────────────────────────────────────────────────────────────────────
def test_favorites():
    # Without header → 422
    try:
        r0 = requests.get(f"{BASE}/favorites", timeout=20)
    except Exception as e:
        record("GET /api/favorites reachable", False, f"exception: {e}")
        return
    record(
        "GET /api/favorites WITHOUT X-Device-Id → 422",
        r0.status_code == 422,
        f"status={r0.status_code}",
    )

    # With header → 200
    try:
        r1 = requests.get(f"{BASE}/favorites", headers={"X-Device-Id": DEVICE}, timeout=20)
    except Exception as e:
        record("GET /api/favorites WITH X-Device-Id reachable", False, f"exception: {e}")
        return
    record(
        "GET /api/favorites WITH X-Device-Id → 200",
        r1.status_code == 200,
        f"status={r1.status_code}",
    )
    if r1.status_code == 200:
        try:
            data = r1.json()
            record(
                "GET /api/favorites returns 'favorites' list",
                isinstance(data.get("favorites"), list),
                f"favorites_type={type(data.get('favorites')).__name__}",
            )
        except Exception as e:
            record("GET /api/favorites JSON parse", False, f"err={e}")


# ────────────────────────────────────────────────────────────────────
def test_cors():
    # Check CORS by sending Origin header on a GET (simple request)
    try:
        r = requests.get(
            f"{BASE}/frames",
            headers={"Origin": "https://luxury-frame-2.preview.emergentagent.com"},
            timeout=20,
        )
    except Exception as e:
        record("CORS — frames request with Origin reachable", False, f"exception: {e}")
        return
    aco = r.headers.get("access-control-allow-origin")
    record(
        "check #7 — CORS Access-Control-Allow-Origin header present on GET /api/frames",
        aco is not None and aco != "",
        f"Access-Control-Allow-Origin={aco!r}",
    )

    # Preflight OPTIONS
    try:
        rp = requests.options(
            f"{BASE}/frames",
            headers={
                "Origin": "https://luxury-frame-2.preview.emergentagent.com",
                "Access-Control-Request-Method": "GET",
                "Access-Control-Request-Headers": "x-device-id, content-type",
            },
            timeout=20,
        )
    except Exception as e:
        record("CORS preflight reachable", False, f"exception: {e}")
        return
    pre_aco = rp.headers.get("access-control-allow-origin")
    pre_acm = rp.headers.get("access-control-allow-methods")
    record(
        "CORS preflight OPTIONS /api/frames returns 200/204 with ACAO",
        rp.status_code in (200, 204) and pre_aco not in (None, ""),
        f"status={rp.status_code} ACAO={pre_aco!r} methods={pre_acm!r}",
    )


# ────────────────────────────────────────────────────────────────────
def test_no_500s():
    # Hit every endpoint in scope and confirm no 5xx came back.
    sweeps = [
        ("GET", f"{BASE}/frames",    {}),
        ("GET", f"{BASE}/sizes",     {}),
        ("GET", f"{BASE}/mats",      {}),
        ("GET", f"{BASE}/projects",  {"X-Device-Id": DEVICE}),
        ("GET", f"{BASE}/favorites", {"X-Device-Id": DEVICE}),
        ("GET", f"{BASE}/scenes",    {}),
        ("GET", f"{BASE}/collections", {}),
    ]
    bad = []
    for method, url, hdr in sweeps:
        try:
            rs = requests.request(method, url, headers=hdr, timeout=20)
        except Exception as e:
            bad.append(f"{method} {url} → exc {e}")
            continue
        if rs.status_code >= 500:
            bad.append(f"{method} {url} → {rs.status_code}")
    record(
        "check #6 — NO 5xx errors across the F3a surface",
        not bad,
        ("OK" if not bad else f"violations={bad}"),
    )


# ────────────────────────────────────────────────────────────────────
def main():
    print(f"BASE = {BASE}")
    print(f"DEVICE = {DEVICE}")
    print("=" * 72)
    test_frames()
    print("-" * 72)
    test_sizes()
    print("-" * 72)
    test_mats()
    print("-" * 72)
    test_projects()
    print("-" * 72)
    test_favorites()
    print("-" * 72)
    test_cors()
    print("-" * 72)
    test_no_500s()
    print("=" * 72)
    passed = sum(1 for r in results if r["pass"])
    total = len(results)
    print(f"F3a SUMMARY: {passed}/{total} PASS")
    failed = [r for r in results if not r["pass"]]
    if failed:
        print("FAILURES:")
        for r in failed:
            print(f"  - {r['name']} :: {r['detail']}")
        sys.exit(1)
    sys.exit(0)


if __name__ == "__main__":
    main()
