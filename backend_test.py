"""
FrameCraft Backend Test Suite — AI Render Endpoints
Tests POST /api/spaces/render/key, POST /api/spaces/render,
GET /api/spaces/render/cache/{key}, plus regression on /api/scenes and /api/frames.
"""

import base64
import io
import random
import time
import requests
from PIL import Image, ImageDraw

BASE_URL = "http://localhost:8001/api"

# Real catalog ids
SCENE_ID = "modern-living-room"
FRAME_ID = "watercolor-museum-white"
ALT_SCENE_ID = "luxury-hotel"
ALT_FRAME_ID = "modern-matte-black"

results = []


def record(name, ok, detail=""):
    results.append((name, ok, detail))
    icon = "PASS" if ok else "FAIL"
    print(f"[{icon}] {name}  {detail if detail else ''}")


def make_framed_png(seed: int = 0) -> str:
    """Create a ~256x256 PNG with a simple frame-like rectangle pattern."""
    random.seed(seed)
    img = Image.new("RGB", (256, 256), (245, 240, 225))
    draw = ImageDraw.Draw(img)
    draw.rectangle([0, 0, 255, 255], outline=(60, 35, 20), width=14)
    draw.rectangle([20, 20, 235, 235], fill=(248, 244, 232), outline=(120, 100, 80), width=2)
    base_r = 80 + (seed * 37) % 120
    base_g = 90 + (seed * 53) % 100
    base_b = 110 + (seed * 71) % 110
    draw.rectangle([40, 40, 215, 215], fill=(base_r, base_g, base_b))
    for i in range(0, 175, 8):
        draw.line([(40 + i, 40), (40, 40 + i)], fill=(min(base_r + 30, 255), min(base_g + 30, 255), min(base_b + 30, 255)), width=1)
    draw.text((60, 110), "FrameCraft", fill=(250, 248, 235))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return base64.b64encode(buf.getvalue()).decode("utf-8")


def test_regression_scenes_and_frames():
    r = requests.get(f"{BASE_URL}/scenes", timeout=10)
    scenes = r.json().get("scenes", []) if r.status_code == 200 else []
    record(
        "Regression GET /api/scenes returns 10 scenes",
        r.status_code == 200 and len(scenes) == 10,
        f"status={r.status_code}, count={len(scenes)}",
    )

    r = requests.get(f"{BASE_URL}/frames", timeout=10)
    frames = r.json().get("frames", []) if r.status_code == 200 else []
    record(
        "Regression GET /api/frames returns 48 frames",
        r.status_code == 200 and len(frames) == 48,
        f"status={r.status_code}, count={len(frames)}",
    )


def test_render_key_stable():
    artwork = make_framed_png(seed=101)
    body = {"sceneId": SCENE_ID, "frameId": FRAME_ID, "artworkBase64": artwork, "lighting": "daylight"}
    r1 = requests.post(f"{BASE_URL}/spaces/render/key", json=body, timeout=15)
    r2 = requests.post(f"{BASE_URL}/spaces/render/key", json=body, timeout=15)
    if r1.status_code != 200 or r2.status_code != 200:
        record("/spaces/render/key returns 200", False, f"status1={r1.status_code} status2={r2.status_code}")
        return None, None
    j1, j2 = r1.json(), r2.json()
    record(
        "/spaces/render/key returns {key, cached}",
        "key" in j1 and "cached" in j1 and isinstance(j1["key"], str),
        f"key={j1.get('key')}, cached={j1.get('cached')}",
    )
    record(
        "/spaces/render/key stable: same inputs => same key",
        j1["key"] == j2["key"],
        f"k1={j1['key']} k2={j2['key']}",
    )
    return j1["key"], artwork


def test_render_key_changes_on_input_change(artwork):
    base = {"sceneId": SCENE_ID, "frameId": FRAME_ID, "artworkBase64": artwork, "lighting": "daylight"}
    base_key = requests.post(f"{BASE_URL}/spaces/render/key", json=base, timeout=15).json()["key"]
    variants = [
        ("different sceneId", {**base, "sceneId": ALT_SCENE_ID}),
        ("different frameId", {**base, "frameId": ALT_FRAME_ID}),
        ("different lighting", {**base, "lighting": "evening"}),
    ]
    for label, body in variants:
        r = requests.post(f"{BASE_URL}/spaces/render/key", json=body, timeout=15)
        k = r.json().get("key")
        record(
            f"/spaces/render/key — {label} produces different key",
            r.status_code == 200 and k != base_key and isinstance(k, str),
            f"base={base_key} new={k}",
        )


def test_render_uncached_then_cached():
    seed = int(time.time()) % 999999
    artwork = make_framed_png(seed=seed)
    body = {"sceneId": SCENE_ID, "frameId": FRAME_ID, "artworkBase64": artwork, "lighting": "daylight"}

    pre = requests.post(f"{BASE_URL}/spaces/render/key", json=body, timeout=15).json()
    record(
        "Pre-render: /spaces/render/key reports cached=false for fresh artwork",
        pre.get("cached") is False,
        f"pre={pre}",
    )
    expected_key = pre.get("key")

    t0 = time.time()
    r1 = requests.post(f"{BASE_URL}/spaces/render", json=body, timeout=120)
    elapsed1 = time.time() - t0
    if r1.status_code != 200:
        record(
            "POST /spaces/render first call returns 200",
            False,
            f"status={r1.status_code}, body={r1.text[:300]}, elapsed={elapsed1:.1f}s",
        )
        return None
    j1 = r1.json()
    img_b64 = j1.get("image", "")
    record(
        "POST /spaces/render first call returns 200 with image",
        isinstance(img_b64, str) and len(img_b64) > 0,
        f"elapsed={elapsed1:.1f}s, key={j1.get('key')}, cached={j1.get('cached')}, b64_len={len(img_b64)}",
    )
    record("First render image base64 > 50KB", len(img_b64) > 50_000, f"b64_len={len(img_b64)} bytes")
    record("First render returns cached=false", j1.get("cached") is False, f"cached={j1.get('cached')}")
    record(
        "First render key matches /key prediction",
        j1.get("key") == expected_key,
        f"render_key={j1.get('key')} predicted={expected_key}",
    )
    try:
        decoded = base64.b64decode(img_b64)
        img = Image.open(io.BytesIO(decoded))
        record(
            "First render image is a valid decodable image",
            True,
            f"format={img.format}, size={img.size}, decoded_bytes={len(decoded)}",
        )
    except Exception as e:
        record("First render image is a valid decodable image", False, f"err={e}")

    t0 = time.time()
    r2 = requests.post(f"{BASE_URL}/spaces/render", json=body, timeout=30)
    elapsed2 = time.time() - t0
    j2 = r2.json() if r2.status_code == 200 else {}
    record(
        "POST /spaces/render second call returns 200 cached",
        r2.status_code == 200 and j2.get("cached") is True and j2.get("key") == j1.get("key"),
        f"elapsed={elapsed2:.2f}s, cached={j2.get('cached')}, key={j2.get('key')}",
    )
    record("Second render is fast (<5s)", elapsed2 < 5.0, f"elapsed={elapsed2:.2f}s")
    return j1.get("key")


def test_render_cache_get(key):
    if not key:
        record("GET /spaces/render/cache/{key} existing key returns 200", False, "no key from earlier render")
        return
    r = requests.get(f"{BASE_URL}/spaces/render/cache/{key}", timeout=15)
    j = r.json() if r.status_code == 200 else {}
    record(
        "GET /spaces/render/cache/{key} existing key returns 200 with image",
        r.status_code == 200 and isinstance(j.get("image"), str) and len(j["image"]) > 50_000 and j.get("key") == key,
        f"status={r.status_code}, b64_len={len(j.get('image','')) if r.status_code == 200 else 0}",
    )
    bogus = "deadbeef" * 3
    r = requests.get(f"{BASE_URL}/spaces/render/cache/{bogus}", timeout=15)
    record(
        "GET /spaces/render/cache/{key} non-existent returns 404",
        r.status_code == 404,
        f"status={r.status_code}",
    )


def test_error_handling():
    artwork = make_framed_png(seed=7)
    r = requests.post(
        f"{BASE_URL}/spaces/render",
        json={"sceneId": "nope-scene-xyz", "frameId": FRAME_ID, "artworkBase64": artwork},
        timeout=30,
    )
    record(
        "POST /spaces/render invalid sceneId returns 404",
        r.status_code == 404,
        f"status={r.status_code}, body={r.text[:160]}",
    )

    r = requests.post(
        f"{BASE_URL}/spaces/render",
        json={"sceneId": SCENE_ID, "frameId": "nope-frame-xyz", "artworkBase64": artwork},
        timeout=30,
    )
    record(
        "POST /spaces/render invalid frameId returns 404",
        r.status_code == 404,
        f"status={r.status_code}, body={r.text[:160]}",
    )

    r = requests.post(
        f"{BASE_URL}/spaces/render",
        json={"sceneId": SCENE_ID, "frameId": FRAME_ID},
        timeout=30,
    )
    record(
        "POST /spaces/render missing artworkBase64 returns 422",
        r.status_code == 422,
        f"status={r.status_code}",
    )


def main():
    print("=" * 70)
    print("FrameCraft AI Render Endpoint Tests")
    print("=" * 70)
    test_regression_scenes_and_frames()
    _k, artwork = test_render_key_stable()
    if artwork:
        test_render_key_changes_on_input_change(artwork)
    rendered_key = test_render_uncached_then_cached()
    test_render_cache_get(rendered_key)
    test_error_handling()

    print("\n" + "=" * 70)
    passed = sum(1 for _, ok, _ in results if ok)
    failed = [n for n, ok, _ in results if not ok]
    print(f"RESULTS: {passed}/{len(results)} passed")
    if failed:
        print("FAILED:")
        for n in failed:
            print(f"  - {n}")
    print("=" * 70)
    return 0 if not failed else 1


if __name__ == "__main__":
    exit(main())
