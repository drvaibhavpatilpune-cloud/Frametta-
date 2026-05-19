"""
Backend smoke tests for FrameCraft API.
Targets internal backend at http://localhost:8001 per review request.
"""
import json
import sys
import requests

BASE = "http://localhost:8001/api"

REQUIRED_FRAME_FIELDS = [
    "id", "name", "category", "style", "color",
    "defaultWidth", "finish", "matWidth", "matColor",
    "collection", "profile",
]

EXPECTED_COLLECTIONS = {"watercolor", "oil-painting", "modern", "photography", "universal"}

results = []


def record(name, ok, detail=""):
    results.append({"name": name, "ok": ok, "detail": detail})
    status = "PASS" if ok else "FAIL"
    print(f"[{status}] {name}: {detail}")


def test_frames():
    try:
        r = requests.get(f"{BASE}/frames", timeout=10)
    except Exception as e:
        record("GET /api/frames reachable", False, f"Request failed: {e}")
        return

    if r.status_code != 200:
        record("GET /api/frames status 200", False, f"Got {r.status_code}: {r.text[:300]}")
        return
    record("GET /api/frames status 200", True, "200 OK")

    try:
        data = r.json()
    except Exception as e:
        record("GET /api/frames JSON parse", False, str(e))
        return

    if "frames" not in data or "categories" not in data:
        record("GET /api/frames shape", False, f"Missing keys; got keys={list(data.keys())}")
        return
    record("GET /api/frames shape", True, f"keys={list(data.keys())}")

    frames = data["frames"]
    if not isinstance(frames, list):
        record("frames is list", False, f"type={type(frames).__name__}")
        return

    if len(frames) == 48:
        record("frames length == 48", True, f"len={len(frames)}")
    else:
        record("frames length == 48", False, f"len={len(frames)} (expected 48)")

    cats = data["categories"]
    if isinstance(cats, list) and len(cats) > 0:
        record("categories is non-empty list", True, f"categories={cats}")
    else:
        record("categories is non-empty list", False, f"categories={cats}")

    # Validate required fields on every frame
    missing_report = []
    for f in frames:
        missing = [k for k in REQUIRED_FRAME_FIELDS if k not in f]
        if missing:
            missing_report.append((f.get("id", "?"), missing))

    if not missing_report:
        record("Every frame has required fields", True,
               f"All {len(frames)} frames contain {REQUIRED_FRAME_FIELDS}")
    else:
        record("Every frame has required fields", False,
               f"{len(missing_report)} frames missing fields: {missing_report[:5]}")

    # Validate specific frames with liner2Color/liner2Width
    by_id = {f["id"]: f for f in frames}
    targets = ["oil-traditional-ebony-gilt", "oil-ornate-royal-gold"]
    for tid in targets:
        f = by_id.get(tid)
        if not f:
            record(f"Frame '{tid}' present", False, "Frame not found in catalog")
            continue
        record(f"Frame '{tid}' present", True, f"name={f.get('name')}")
        l2c = f.get("liner2Color")
        l2w = f.get("liner2Width")
        if l2c and l2w:
            record(f"Frame '{tid}' has liner2Color/liner2Width", True,
                   f"liner2Color={l2c} liner2Width={l2w}")
        else:
            record(f"Frame '{tid}' has liner2Color/liner2Width", False,
                   f"liner2Color={l2c} liner2Width={l2w}")

    # Check that new profile values exist somewhere
    profiles = {f.get("profile") for f in frames}
    for p in ("scoop", "shadow-box"):
        if p in profiles:
            record(f"Profile '{p}' present in catalog", True, f"profiles={sorted(profiles)}")
        else:
            record(f"Profile '{p}' present in catalog", False, f"profiles={sorted(profiles)}")

    # Sanity: collection distribution
    from collections import Counter
    coll_counts = Counter(f.get("collection") for f in frames)
    print(f"  Collection distribution: {dict(coll_counts)}")


def test_sizes():
    r = requests.get(f"{BASE}/sizes", timeout=10)
    if r.status_code != 200:
        record("GET /api/sizes status 200", False, f"{r.status_code}: {r.text[:200]}")
        return
    record("GET /api/sizes status 200", True, "200 OK")
    data = r.json()
    sizes = data.get("sizes")
    if isinstance(sizes, list) and len(sizes) >= 8:
        record("sizes length >= 8", True, f"len={len(sizes)}")
    else:
        record("sizes length >= 8", False, f"sizes={sizes}")


def test_scenes():
    r = requests.get(f"{BASE}/scenes", timeout=10)
    if r.status_code != 200:
        record("GET /api/scenes status 200", False, f"{r.status_code}: {r.text[:200]}")
        return
    record("GET /api/scenes status 200", True, "200 OK")
    data = r.json()
    scenes = data.get("scenes")
    if isinstance(scenes, list) and len(scenes) >= 1:
        record("scenes array non-empty", True, f"len={len(scenes)}")
    else:
        record("scenes array non-empty", False, f"scenes={scenes}")


def test_collections():
    r = requests.get(f"{BASE}/collections", timeout=10)
    if r.status_code != 200:
        record("GET /api/collections status 200", False, f"{r.status_code}: {r.text[:200]}")
        return
    record("GET /api/collections status 200", True, "200 OK")
    data = r.json()
    colls = data.get("collections")
    if not isinstance(colls, list):
        record("collections is list", False, f"got {type(colls).__name__}")
        return
    if len(colls) == 5:
        record("collections count == 5", True, f"len={len(colls)}")
    else:
        record("collections count == 5", False, f"len={len(colls)}")
    ids = {c.get("id") for c in colls}
    if ids == EXPECTED_COLLECTIONS:
        record("collections ids match expected set", True, f"ids={sorted(ids)}")
    else:
        record("collections ids match expected set", False,
               f"got={sorted(ids)} expected={sorted(EXPECTED_COLLECTIONS)}")


def test_favorites():
    # Try without device id header first (should fail because Header(...) is required)
    r = requests.get(f"{BASE}/favorites", timeout=10)
    print(f"  /api/favorites without X-Device-Id -> {r.status_code}: {r.text[:200]}")

    r2 = requests.get(f"{BASE}/favorites",
                      headers={"X-Device-Id": "test-device-001"}, timeout=10)
    if r2.status_code != 200:
        record("GET /api/favorites with X-Device-Id status 200", False,
               f"{r2.status_code}: {r2.text[:200]}")
        return
    record("GET /api/favorites with X-Device-Id status 200", True, "200 OK")
    data = r2.json()
    favs = data.get("favorites")
    if isinstance(favs, list):
        record("favorites is array", True, f"len={len(favs)} favorites={favs}")
    else:
        record("favorites is array", False, f"favorites={favs}")


def main():
    print("=" * 70)
    print("FrameCraft backend smoke tests")
    print("=" * 70)
    test_frames()
    print()
    test_sizes()
    print()
    test_scenes()
    print()
    test_collections()
    print()
    test_favorites()
    print()
    print("=" * 70)
    passed = sum(1 for r in results if r["ok"])
    failed = [r for r in results if not r["ok"]]
    print(f"Result: {passed}/{len(results)} checks passed")
    if failed:
        print("FAILED CHECKS:")
        for f in failed:
            print(f"  - {f['name']}: {f['detail']}")
        sys.exit(1)
    print("All checks passed.")


if __name__ == "__main__":
    main()
