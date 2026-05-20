"""
Focused smoke test for FrameCraft /api/scenes after the 14-curated-interiors
expansion (+ Scene model new fields), and /api/frames regression check.
"""
import re
import sys
import requests

BASE = "http://localhost:8001/api"

EXPECTED_SCENE_IDS = [
    "modern-living-room",
    "scandinavian-minimal",
    "luxury-hotel",
    "japandi",
    "dark-moody",
    "contemporary-gallery",
    "creative-studio",
    "office-workspace",
    "cozy-bedroom",
    "industrial-concrete",
    "warm-wooden",
    "cafe-interior",
    "neutral-beige",
    "vintage-classic",
]

REQUIRED_SCENE_FIELDS = [
    "id", "name", "mood", "imageUrl",
    "frameCenterX", "frameCenterY", "frameMaxWidth",
    "wallColorPresets", "defaultLighting", "recommendedFor", "tagline",
]

ALLOWED_LIGHTING = {"daylight", "evening", "spotlight"}
HEX_RE = re.compile(r"^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$")

results = []


def record(name, ok, detail=""):
    results.append({"name": name, "ok": ok, "detail": detail})
    status = "PASS" if ok else "FAIL"
    print(f"[{status}] {name}: {detail}")


def test_scenes():
    try:
        r = requests.get(f"{BASE}/scenes", timeout=10)
    except Exception as e:
        record("GET /api/scenes connectivity", False, f"Request failed: {e}")
        return

    record("GET /api/scenes returns 200", r.status_code == 200,
           f"status={r.status_code}")
    if r.status_code != 200:
        return

    try:
        data = r.json()
    except Exception as e:
        record("GET /api/scenes JSON parse", False, str(e))
        return

    scenes = data.get("scenes")
    record("Response has 'scenes' array", isinstance(scenes, list),
           f"type={type(scenes).__name__}")
    if not isinstance(scenes, list):
        return

    record("EXACTLY 14 scenes returned", len(scenes) == 14,
           f"count={len(scenes)}")

    # IDs match exactly (set + order-agnostic equality on multiset)
    actual_ids = [s.get("id") for s in scenes]
    record(
        "Scene IDs match expected 14 (set equality)",
        set(actual_ids) == set(EXPECTED_SCENE_IDS) and len(actual_ids) == len(EXPECTED_SCENE_IDS),
        f"missing={set(EXPECTED_SCENE_IDS) - set(actual_ids)} extra={set(actual_ids) - set(EXPECTED_SCENE_IDS)}",
    )

    # Per-scene field + value validation
    lighting_counts = {"daylight": 0, "evening": 0, "spotlight": 0}
    for s in scenes:
        sid = s.get("id", "<no-id>")

        # Required fields present
        missing = [f for f in REQUIRED_SCENE_FIELDS if f not in s]
        record(f"[{sid}] required fields present", not missing,
               f"missing={missing}" if missing else "ok")

        # wallColorPresets array with ≥3 hex entries
        presets = s.get("wallColorPresets")
        if not isinstance(presets, list):
            record(f"[{sid}] wallColorPresets is array", False,
                   f"got={type(presets).__name__}")
        else:
            ok_len = len(presets) >= 3
            bad_hex = [p for p in presets if not (isinstance(p, str) and HEX_RE.match(p))]
            record(f"[{sid}] wallColorPresets ≥3 hex strings",
                   ok_len and not bad_hex,
                   f"len={len(presets)} bad={bad_hex}")

        # defaultLighting in allowed set
        lighting = s.get("defaultLighting")
        ok_l = lighting in ALLOWED_LIGHTING
        record(f"[{sid}] defaultLighting valid", ok_l,
               f"value={lighting!r}")
        if ok_l:
            lighting_counts[lighting] += 1

        # recommendedFor is list of strings
        rec = s.get("recommendedFor")
        rec_ok = isinstance(rec, list) and all(isinstance(x, str) for x in rec)
        record(f"[{sid}] recommendedFor is array<string>", rec_ok,
               f"value={rec!r}")

        # tagline is string (or None per model — but review request says string)
        tag = s.get("tagline")
        record(f"[{sid}] tagline is non-empty string",
               isinstance(tag, str) and len(tag.strip()) > 0,
               f"value={tag!r}")

        # Existing numeric fields sanity
        for nf in ("frameCenterX", "frameCenterY", "frameMaxWidth"):
            v = s.get(nf)
            record(f"[{sid}] {nf} numeric in (0,1]",
                   isinstance(v, (int, float)) and 0 < v <= 1,
                   f"value={v!r}")

        # imageUrl looks like URL
        iu = s.get("imageUrl")
        record(f"[{sid}] imageUrl looks like http(s) URL",
               isinstance(iu, str) and iu.startswith(("http://", "https://")),
               f"value={iu!r}")

    # Lighting distribution: at least one of each
    record("Lighting distribution covers daylight/evening/spotlight",
           all(lighting_counts[k] >= 1 for k in ALLOWED_LIGHTING),
           f"counts={lighting_counts}")


def test_frames_regression():
    try:
        r = requests.get(f"{BASE}/frames", timeout=10)
    except Exception as e:
        record("GET /api/frames connectivity", False, f"Request failed: {e}")
        return
    record("GET /api/frames returns 200", r.status_code == 200,
           f"status={r.status_code}")
    if r.status_code != 200:
        return
    data = r.json()
    frames = data.get("frames")
    record("GET /api/frames returns 48 frames",
           isinstance(frames, list) and len(frames) == 48,
           f"count={len(frames) if isinstance(frames, list) else 'N/A'}")


def main():
    print(f"Testing backend at {BASE}\n" + "=" * 60)
    test_scenes()
    print("-" * 60)
    test_frames_regression()
    print("=" * 60)
    passed = sum(1 for r in results if r["ok"])
    failed = sum(1 for r in results if not r["ok"])
    print(f"\nSUMMARY: {passed} passed, {failed} failed (total {len(results)})")
    if failed:
        print("\nFAILED CHECKS:")
        for r in results:
            if not r["ok"]:
                print(f"  - {r['name']}: {r['detail']}")
        sys.exit(1)
    sys.exit(0)


if __name__ == "__main__":
    main()
