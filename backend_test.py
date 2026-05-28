"""
P3 — MongoDB Catalogue Migration Regression Test
Verifies frames/mats/sizes are now MongoDB-backed and that all curated
metadata enrichment fields are present + correctly classified.
"""
import os
import sys
import base64
import io
import hashlib
import subprocess
import time
from typing import Any, Dict, List

import requests
from PIL import Image
from pymongo import MongoClient

PUBLIC_BASE = "https://luxury-frame-2.preview.emergentagent.com"
LOCAL_BASE = "http://localhost:8001"


def pick_base() -> str:
    for base in (PUBLIC_BASE, LOCAL_BASE):
        try:
            r = requests.get(f"{base}/api/", timeout=5)
            if r.status_code == 200 and r.json().get("app") == "FrameCraft":
                return base
        except Exception:
            continue
    raise SystemExit("No reachable API endpoint")


BASE = pick_base()
print(f"[setup] Using API base: {BASE}")

results: List[Dict[str, Any]] = []


def record(name: str, passed: bool, detail: str = ""):
    results.append({"name": name, "passed": passed, "detail": detail})
    sym = "✅" if passed else "❌"
    print(f"{sym} {name}" + (f" — {detail}" if detail else ""))


def test_frames():
    r = requests.get(f"{BASE}/api/frames", timeout=10)
    if r.status_code != 200:
        record("frames: HTTP 200", False, f"status={r.status_code}")
        return
    record("frames: HTTP 200", True)
    data = r.json()
    record("frames: shape has frames/categories/collections",
           all(k in data for k in ("frames", "categories", "collections")),
           detail=f"keys={list(data.keys())}")

    frames = data.get("frames", [])
    record("frames: count==5", len(frames) == 5, f"got={len(frames)}")

    expected_order = [
        "gallery-minimal-aluminum",
        "scandinavian-oak",
        "scandinavian-ash",
        "editorial-walnut",
        "museum-heritage-bronze",
    ]
    actual_order = [f.get("id") for f in frames]
    record("frames: ordering by orderingWeight",
           actual_order == expected_order, f"actual={actual_order}")

    weights = [f.get("orderingWeight") for f in frames]
    record("frames: orderingWeight == [0,10,20,30,40]",
           weights == [0, 10, 20, 30, 40], f"weights={weights}")

    required_fields = [
        "id", "name", "archetype", "material", "category", "color",
        "defaultWidth", "finish", "matColor", "matWidth", "profile",
        "profileDepth", "orderingWeight", "activeFlag",
    ]
    missing = []
    for f in frames:
        for field in required_fields:
            if field not in f:
                missing.append(f"{f.get('id')}:{field}")
    record("frames: every frame has required fields incl. orderingWeight + activeFlag",
           not missing, f"missing={missing[:5]}")

    record("frames: all activeFlag=true",
           all(f.get("activeFlag") is True for f in frames),
           f"flags={[f.get('activeFlag') for f in frames]}")

    record("frames: categories exact",
           data.get("categories") == ["Modern", "Wood", "Heritage"],
           f"got={data.get('categories')}")

    record("frames: orderingWeight is int",
           all(isinstance(f.get("orderingWeight"), int) for f in frames))


def test_mats():
    r = requests.get(f"{BASE}/api/mats", timeout=10)
    record("mats: HTTP 200", r.status_code == 200, f"status={r.status_code}")
    data = r.json()
    record("mats: shape has 'mats' key", "mats" in data)
    mats = data.get("mats", [])
    record("mats: count==3", len(mats) == 3, f"got={len(mats)}")
    ids = [m.get("id") for m in mats]
    record("mats: order [none, ivory, cream]",
           ids == ["none", "ivory", "cream"], f"got={ids}")

    required = ["id", "name", "color", "width", "tagline",
                "tone", "thicknessProfile", "warmth",
                "orderingWeight", "activeFlag"]
    missing = []
    for m in mats:
        for f in required:
            if f not in m:
                missing.append(f"{m.get('id')}:{f}")
    record("mats: required fields present", not missing, f"missing={missing}")

    by_id = {m["id"]: m for m in mats}

    none = by_id.get("none", {})
    record("mats:none tone=neutral", none.get("tone") == "neutral", f"got={none.get('tone')}")
    record("mats:none thicknessProfile=none",
           none.get("thicknessProfile") == "none", f"got={none.get('thicknessProfile')}")
    record("mats:none warmth=0", (none.get("warmth") in (0, 0.0)),
           f"got={none.get('warmth')}")
    record("mats:none color is null", none.get("color") is None,
           f"got={none.get('color')!r}")

    ivory = by_id.get("ivory", {})
    record("mats:ivory tone=warm", ivory.get("tone") == "warm", f"got={ivory.get('tone')}")
    record("mats:ivory thicknessProfile=medium",
           ivory.get("thicknessProfile") == "medium", f"got={ivory.get('thicknessProfile')}")
    record("mats:ivory warmth≈0.55",
           abs((ivory.get("warmth") or 0) - 0.55) < 0.02,
           f"got={ivory.get('warmth')}")

    cream = by_id.get("cream", {})
    record("mats:cream tone=warm", cream.get("tone") == "warm", f"got={cream.get('tone')}")
    record("mats:cream thicknessProfile=generous",
           cream.get("thicknessProfile") == "generous",
           f"got={cream.get('thicknessProfile')}")
    record("mats:cream warmth≈0.60",
           abs((cream.get("warmth") or 0) - 0.60) < 0.02,
           f"got={cream.get('warmth')}")

    forbidden = {"#FFFFFF", "#FFF", "#ffffff", "#fff"}
    bad = [m["id"] for m in mats if m.get("color") in forbidden]
    record("mats: no pure white color", not bad, f"bad={bad}")


def test_sizes():
    r = requests.get(f"{BASE}/api/sizes", timeout=10)
    record("sizes: HTTP 200", r.status_code == 200, f"status={r.status_code}")
    data = r.json()
    record("sizes: shape has 'sizes' key", "sizes" in data)
    sizes = data.get("sizes", [])
    record("sizes: count==16", len(sizes) == 16, f"got={len(sizes)}")

    required = ["id", "label", "width", "height", "unit", "group",
                "aspectRatio", "exportScalingProfile",
                "orderingWeight", "activeFlag"]
    missing = []
    for s in sizes:
        for f in required:
            if f not in s:
                missing.append(f"{s.get('id')}:{f}")
    record("sizes: required fields present", not missing, f"missing={missing}")

    by_id = {s["id"]: s for s in sizes}

    spot_checks = [
        ("4x6", lambda s: abs(s["aspectRatio"] - 0.6667) < 0.001 and s["exportScalingProfile"] == "small"),
        ("8x10", lambda s: s["aspectRatio"] == 0.8 and s["exportScalingProfile"] == "medium"),
        ("11x14", lambda s: abs(s["aspectRatio"] - 0.7857) < 0.001 and s["exportScalingProfile"] == "medium"),
        ("16x20", lambda s: s["aspectRatio"] == 0.8 and s["exportScalingProfile"] == "medium"),
        ("24x36", lambda s: abs(s["aspectRatio"] - 0.6667) < 0.001 and s["exportScalingProfile"] == "large"),
        ("sq-8", lambda s: s["aspectRatio"] == 1.0),
        ("sq-12", lambda s: s["aspectRatio"] == 1.0),
        ("sq-16", lambda s: s["aspectRatio"] == 1.0),
        ("pano-12x36", lambda s: s["aspectRatio"] < 0.5),
        ("pano-20x40", lambda s: s["aspectRatio"] < 0.5),
        ("a4", lambda s: abs(s["aspectRatio"] - 0.7071) < 0.001 and s["exportScalingProfile"] == "medium"),
        ("a2", lambda s: s["exportScalingProfile"] == "large"),
    ]
    for sid, check in spot_checks:
        s = by_id.get(sid)
        if not s:
            record(f"sizes:{sid} present", False, "missing")
            continue
        try:
            ok = check(s)
            record(f"sizes:{sid} aspect+scaling", ok,
                   f"aspect={s.get('aspectRatio')} scaling={s.get('exportScalingProfile')}")
        except Exception as e:
            record(f"sizes:{sid} aspect+scaling", False, f"err={e}")


def _make_test_png_b64() -> str:
    img = Image.new("RGB", (64, 80), (180, 140, 90))
    for x in range(20, 44):
        for y in range(30, 50):
            img.putpixel((x, y), (40, 40, 40))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return base64.b64encode(buf.getvalue()).decode()


def test_render_lookup():
    png_b64 = _make_test_png_b64()

    payload_valid = {
        "sceneId": "luxury-hotel",
        "frameId": "scandinavian-oak",
        "artworkBase64": png_b64,
    }
    r = requests.post(f"{BASE}/api/spaces/render/key", json=payload_valid, timeout=15)
    record("spaces/render/key valid → 200",
           r.status_code == 200, f"status={r.status_code}")
    if r.status_code == 200:
        body = r.json()
        record("spaces/render/key returns key+cached",
               "key" in body and "cached" in body, f"keys={list(body.keys())}")

    payload_bad = {**payload_valid, "frameId": "nope-frame-zzz"}
    r = requests.post(f"{BASE}/api/spaces/render/key", json=payload_bad, timeout=15)
    record("spaces/render/key with bogus frameId → 200 (just hashes)",
           r.status_code == 200, f"status={r.status_code}")

    r = requests.post(f"{BASE}/api/spaces/render", json=payload_bad, timeout=20)
    detail_ok = False
    try:
        detail_ok = "not found" in r.json().get("detail", "").lower()
    except Exception:
        pass
    record("spaces/render bogus frameId → 404 with 'not found'",
           r.status_code == 404 and detail_ok,
           f"status={r.status_code} body={r.text[:120]}")


def test_mongo_sanity():
    mongo_url = os.environ.get("MONGO_URL", "mongodb://localhost:27017")
    db_name = os.environ.get("DB_NAME", "test_database")
    try:
        client = MongoClient(mongo_url, serverSelectionTimeoutMS=3000)
        db = client[db_name]
        frame_count = db.catalogue_frames.count_documents({})
        mat_count = db.catalogue_mats.count_documents({})
        size_count = db.catalogue_sizes.count_documents({})
        record("mongo: catalogue_frames count==5", frame_count == 5, f"got={frame_count}")
        record("mongo: catalogue_mats count==3", mat_count == 3, f"got={mat_count}")
        record("mongo: catalogue_sizes count==16", size_count == 16, f"got={size_count}")

        sample_frame = db.catalogue_frames.find_one({})
        record("mongo: frame doc has both _id and id",
               sample_frame is not None and "_id" in sample_frame and "id" in sample_frame,
               f"sample_keys={list(sample_frame.keys())[:6] if sample_frame else None}")

        return (frame_count, mat_count, size_count)
    except Exception as e:
        record("mongo: connect", False, f"err={e}")
        return None


def test_idempotency(pre_counts):
    if not pre_counts:
        record("idempotency: restart skipped (no mongo conn)", False)
        return
    try:
        subprocess.run(["sudo", "supervisorctl", "restart", "backend"],
                       check=True, capture_output=True, timeout=30)
    except Exception as e:
        record("idempotency: restart backend", False, f"err={e}")
        return
    for _ in range(30):
        time.sleep(1)
        try:
            r = requests.get(f"{BASE}/api/", timeout=3)
            if r.status_code == 200:
                break
        except Exception:
            continue
    # Give startup hook a moment after API responds
    time.sleep(2)
    mongo_url = os.environ.get("MONGO_URL", "mongodb://localhost:27017")
    db_name = os.environ.get("DB_NAME", "test_database")
    try:
        client = MongoClient(mongo_url, serverSelectionTimeoutMS=3000)
        db = client[db_name]
        f2 = db.catalogue_frames.count_documents({})
        m2 = db.catalogue_mats.count_documents({})
        s2 = db.catalogue_sizes.count_documents({})
        record("idempotency: counts unchanged after restart",
               (f2, m2, s2) == pre_counts,
               f"pre={pre_counts} post=({f2},{m2},{s2})")
    except Exception as e:
        record("idempotency: post-restart count", False, f"err={e}")


def test_regressions():
    r = requests.get(f"{BASE}/api/scenes", timeout=10)
    record("regression: /api/scenes 200 + non-empty",
           r.status_code == 200 and len(r.json().get("scenes", [])) > 0,
           f"status={r.status_code}")

    r = requests.get(f"{BASE}/api/collections", timeout=10)
    record("regression: /api/collections 200 + 5 entries",
           r.status_code == 200 and len(r.json().get("collections", [])) == 5,
           f"status={r.status_code}")

    device_id = "p3-regression-" + hashlib.md5(b"p3-test").hexdigest()[:8]

    r = requests.get(f"{BASE}/api/favorites",
                     headers={"X-Device-Id": device_id}, timeout=10)
    record("regression: GET /api/favorites with X-Device-Id → 200",
           r.status_code == 200 and "favorites" in r.json(),
           f"status={r.status_code}")

    r = requests.post(f"{BASE}/api/favorites",
                      headers={"X-Device-Id": device_id},
                      json={"frameId": "scandinavian-oak"}, timeout=10)
    on_ok = r.status_code == 200 and r.json().get("favorited") is True
    r2 = requests.post(f"{BASE}/api/favorites",
                       headers={"X-Device-Id": device_id},
                       json={"frameId": "scandinavian-oak"}, timeout=10)
    off_ok = r2.status_code == 200 and r2.json().get("favorited") is False
    record("regression: POST /api/favorites toggles favorited",
           on_ok and off_ok, f"on={on_ok} off={off_ok}")

    r = requests.get(f"{BASE}/api/projects",
                     headers={"X-Device-Id": device_id}, timeout=10)
    record("regression: GET /api/projects with X-Device-Id → 200",
           r.status_code == 200 and "projects" in r.json(),
           f"status={r.status_code}")

    img = Image.new("RGB", (200, 200), (255, 255, 255))
    for x in range(50, 150):
        for y in range(50, 150):
            img.putpixel((x, y), (90, 50, 40))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    b64img = base64.b64encode(buf.getvalue()).decode()
    r = requests.post(f"{BASE}/api/photo/trim",
                      json={"imageBase64": b64img}, timeout=15)
    ok = r.status_code == 200 and "bbox" in r.json() and r.json().get("trimmed") is True
    record("regression: POST /api/photo/trim returns bbox",
           ok, f"status={r.status_code}")


if __name__ == "__main__":
    print("\n========== /api/frames ==========")
    test_frames()
    print("\n========== /api/mats ==========")
    test_mats()
    print("\n========== /api/sizes ==========")
    test_sizes()
    print("\n========== Mongo sanity ==========")
    pre_counts = test_mongo_sanity()
    print("\n========== /api/spaces/render ==========")
    test_render_lookup()
    print("\n========== Idempotency (restart) ==========")
    test_idempotency(pre_counts)
    print("\n========== Regression endpoints ==========")
    test_regressions()

    print("\n========== SUMMARY ==========")
    passed = sum(1 for r in results if r["passed"])
    total = len(results)
    print(f"\n{passed}/{total} checks passed.\n")
    failed = [r for r in results if not r["passed"]]
    if failed:
        print("FAILED:")
        for f in failed:
            print(f"  ❌ {f['name']} — {f['detail']}")
    sys.exit(0 if passed == total else 1)
