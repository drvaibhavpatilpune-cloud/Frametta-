"""
Phase 1A Foundation Reset — Backend smoke test.
Validates the new simplified FrameCraft backend at http://localhost:8001
"""
import json
import sys
import time
from pathlib import Path

import requests

BASE = "http://localhost:8001/api"
DEVICE = "test-device-001"

results = []


def record(name, ok, detail=""):
    results.append({"name": name, "pass": ok, "detail": detail})
    status = "PASS" if ok else "FAIL"
    print(f"[{status}] {name} — {detail}")


def test_frames():
    r = requests.get(f"{BASE}/frames", timeout=10)
    record("GET /api/frames status=200", r.status_code == 200, f"status={r.status_code}")
    if r.status_code != 200:
        return
    data = r.json()
    frames = data.get("frames", [])
    ids = [f["id"] for f in frames]
    expected = ["gallery-minimal", "scandinavian-oak", "museum-heritage"]
    record(
        "GET /api/frames returns EXACTLY 3 frames in expected order",
        ids == expected,
        f"got={ids}",
    )

    required = ["id", "name", "category", "style", "color", "defaultWidth", "finish", "matWidth", "matColor"]
    for f in frames:
        missing = [k for k in required if k not in f]
        record(
            f"Frame {f.get('id')} has all required fields",
            not missing,
            f"missing={missing}" if missing else "ok",
        )

    cats = data.get("categories")
    record(
        "categories array equals ['Modern','Wood','Heritage']",
        cats == ["Modern", "Wood", "Heritage"],
        f"got={cats}",
    )

    by_id = {f["id"]: f for f in frames}

    gm = by_id.get("gallery-minimal", {})
    record(
        "gallery-minimal: category=Modern, color=#0A0A0A, defaultWidth=4, matWidth=0",
        gm.get("category") == "Modern"
        and gm.get("color") == "#0A0A0A"
        and gm.get("defaultWidth") == 4
        and gm.get("matWidth") == 0,
        f"category={gm.get('category')} color={gm.get('color')} defaultWidth={gm.get('defaultWidth')} matWidth={gm.get('matWidth')}",
    )

    so = by_id.get("scandinavian-oak", {})
    record(
        "scandinavian-oak: category=Wood, color=#C5A074, materialOverlay='wood', matColor='#F2EAD6'",
        so.get("category") == "Wood"
        and so.get("color") == "#C5A074"
        and so.get("materialOverlay") == "wood"
        and so.get("matColor") == "#F2EAD6",
        f"category={so.get('category')} color={so.get('color')} materialOverlay={so.get('materialOverlay')} matColor={so.get('matColor')}",
    )

    mh = by_id.get("museum-heritage", {})
    color = mh.get("color", "")
    not_gold = color.upper() not in ("#FFD700", "#D4AF37", "#FFCC00", "#FFD200")
    record(
        "museum-heritage: category=Heritage, color=#8C6E42 (NOT pure gold), matColor=#EFE6D2",
        mh.get("category") == "Heritage"
        and color == "#8C6E42"
        and not_gold
        and mh.get("matColor") == "#EFE6D2",
        f"category={mh.get('category')} color={color} matColor={mh.get('matColor')}",
    )


def test_mats():
    r = requests.get(f"{BASE}/mats", timeout=10)
    record("GET /api/mats status=200", r.status_code == 200, f"status={r.status_code}")
    if r.status_code != 200:
        return
    mats = r.json().get("mats", [])
    ids = [m["id"] for m in mats]
    expected = ["none", "ivory", "cream"]
    record(
        "GET /api/mats returns EXACTLY 3 mats in expected order",
        ids == expected,
        f"got={ids}",
    )

    by_id = {m["id"]: m for m in mats}

    none_mat = by_id.get("none", {})
    record(
        "mat 'none' → color=null, width=0",
        none_mat.get("color") is None and none_mat.get("width") == 0,
        f"color={none_mat.get('color')} width={none_mat.get('width')}",
    )

    ivory = by_id.get("ivory", {})
    record(
        "mat 'ivory' → color=#F2EAD6, width=22",
        ivory.get("color") == "#F2EAD6" and ivory.get("width") == 22,
        f"color={ivory.get('color')} width={ivory.get('width')}",
    )

    cream = by_id.get("cream", {})
    record(
        "mat 'cream' → color=#EFE6D2, width=34",
        cream.get("color") == "#EFE6D2" and cream.get("width") == 34,
        f"color={cream.get('color')} width={cream.get('width')}",
    )

    all_taglines = all(isinstance(m.get("tagline"), str) and m.get("tagline").strip() for m in mats)
    record("All mats have a non-empty tagline", all_taglines, f"taglines={[m.get('tagline') for m in mats]}")

    bad_white = [m["id"] for m in mats if (m.get("color") or "").upper() in ("#FFFFFF", "#FFF")]
    record(
        "No mat color is pure white (#FFFFFF/#FFF)",
        not bad_white,
        f"bad_white={bad_white}" if bad_white else "ok",
    )


def test_sizes():
    r = requests.get(f"{BASE}/sizes", timeout=10)
    record("GET /api/sizes status=200", r.status_code == 200, f"status={r.status_code}")
    if r.status_code != 200:
        return
    sizes = r.json().get("sizes", [])
    record("GET /api/sizes returns 16 size presets", len(sizes) == 16, f"count={len(sizes)}")
    ids = {s["id"] for s in sizes}
    expected_subset = {"8x10", "11x14", "16x20", "sq-8", "pano-12x36"}
    missing = expected_subset - ids
    record(
        "GET /api/sizes contains 8x10,11x14,16x20,sq-8,pano-12x36",
        not missing,
        f"missing={missing}" if missing else "ok",
    )


def test_regression():
    r = requests.get(f"{BASE}/scenes", timeout=10)
    record("GET /api/scenes status=200", r.status_code == 200, f"status={r.status_code}")
    if r.status_code == 200:
        scenes = r.json().get("scenes", [])
        record("GET /api/scenes returns exactly 10 scenes", len(scenes) == 10, f"count={len(scenes)}")

    r = requests.get(f"{BASE}/collections", timeout=10)
    record("GET /api/collections status=200", r.status_code == 200, f"status={r.status_code}")

    r = requests.get(f"{BASE}/favorites", headers={"X-Device-Id": DEVICE}, timeout=10)
    record(
        "GET /api/favorites with X-Device-Id status=200",
        r.status_code == 200,
        f"status={r.status_code}",
    )
    if r.status_code == 200:
        body = r.json()
        record(
            "GET /api/favorites returns {favorites: [...]}",
            isinstance(body.get("favorites"), list),
            f"body_keys={list(body.keys())}",
        )

    r = requests.post(
        f"{BASE}/favorites",
        headers={"X-Device-Id": DEVICE, "Content-Type": "application/json"},
        json={"frameId": "gallery-minimal"},
        timeout=10,
    )
    record(
        "POST /api/favorites {frameId:'gallery-minimal'} status=200",
        r.status_code == 200,
        f"status={r.status_code} body={r.text[:120]}",
    )


def test_render_cache_404():
    r = requests.get(f"{BASE}/spaces/render/cache/deadbeef", timeout=10)
    record(
        "GET /api/spaces/render/cache/deadbeef returns 404",
        r.status_code == 404,
        f"status={r.status_code}",
    )


def main():
    print(f"Base URL: {BASE}\n")
    test_frames()
    print()
    test_mats()
    print()
    test_sizes()
    print()
    test_regression()
    print()
    test_render_cache_404()

    passed = sum(1 for r in results if r["pass"])
    failed = sum(1 for r in results if not r["pass"])
    print(f"\n=== {passed}/{passed + failed} passed, {failed} failed ===")

    report_dir = Path("/app/test_reports")
    report_dir.mkdir(parents=True, exist_ok=True)
    report_file = report_dir / "iteration_4.json"
    report = {
        "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "base_url": BASE,
        "summary": {"passed": passed, "failed": failed, "total": passed + failed},
        "results": results,
    }
    report_file.write_text(json.dumps(report, indent=2))
    print(f"Report saved → {report_file}")

    sys.exit(0 if failed == 0 else 1)


if __name__ == "__main__":
    main()
