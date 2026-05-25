"""
Smoke test for POST /api/photo/trim (content-aware artwork border removal).
Also regressions GET /api/frames, /api/mats, /api/sizes.

Writes a JSON report to /app/test_reports/iteration_5.json.
"""
import base64
import io
import json
import os
import sys
import time
from pathlib import Path

import requests
from PIL import Image

BASE_URL = "http://localhost:8001"
API = f"{BASE_URL}/api"

REPORT_DIR = Path("/app/test_reports")
REPORT_DIR.mkdir(parents=True, exist_ok=True)
REPORT_PATH = REPORT_DIR / "iteration_5.json"


def _pil_to_b64(img: Image.Image, fmt: str = "PNG") -> str:
    buf = io.BytesIO()
    img.save(buf, format=fmt)
    return base64.b64encode(buf.getvalue()).decode("ascii")


def _post_trim(payload: dict) -> tuple[int, dict]:
    r = requests.post(f"{API}/photo/trim", json=payload, timeout=60)
    try:
        body = r.json()
    except Exception:
        body = {"_raw": r.text}
    return r.status_code, body


def approx(actual: float, expected: float, tol: float) -> bool:
    return abs(actual - expected) <= tol


def make_bordered(w: int, h: int, border: tuple[int, int, int, int],
                  interior_rgb: tuple[int, int, int],
                  bg_rgb: tuple[int, int, int] = (255, 255, 255)) -> Image.Image:
    """border = (top, right, bottom, left)."""
    top, right, bottom, left = border
    img = Image.new("RGB", (w, h), bg_rgb)
    px = img.load()
    for y in range(top, h - bottom):
        for x in range(left, w - right):
            px[x, y] = interior_rgb
    return img


def make_rgba_transparent_ring(size: int, ring: int,
                               interior_rgba: tuple[int, int, int, int]) -> Image.Image:
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    px = img.load()
    for y in range(ring, size - ring):
        for x in range(ring, size - ring):
            px[x, y] = interior_rgba
    return img


def make_near_white_with_center_dot(size: int) -> Image.Image:
    """200x200 image: 100% near-white EXCEPT one pixel in the center (pure black)."""
    # Near-white: choose 250,250,250 so it's within tolerance of 14 from 255.
    img = Image.new("RGB", (size, size), (250, 250, 250))
    img.putpixel((size // 2, size // 2), (0, 0, 0))
    return img


results = {
    "base_url": BASE_URL,
    "endpoint": f"{API}/photo/trim",
    "tests": {},
    "summary": {"passed": 0, "failed": 0, "total": 0},
    "started_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
}


def record(name: str, passed: bool, observed: dict, errors: list[str]):
    results["tests"][name] = {
        "status": "PASS" if passed else "FAIL",
        "observed": observed,
        "errors": errors,
    }
    results["summary"]["total"] += 1
    if passed:
        results["summary"]["passed"] += 1
    else:
        results["summary"]["failed"] += 1


# ───────────────────────────────────────────────────────────────────────
# TEST 1 — uniform white border
# 300x200 with 25-px pure-white border + interior (80,110,150)
# ───────────────────────────────────────────────────────────────────────
def test_1_uniform_white_border():
    name = "TEST 1 — uniform white border"
    errs: list[str] = []
    img = make_bordered(300, 200, (25, 25, 25, 25), (80, 110, 150),
                        bg_rgb=(255, 255, 255))
    status, body = _post_trim({
        "imageBase64": _pil_to_b64(img, "PNG"),
    })
    obs = {"status": status, "body_keys": list(body.keys()) if isinstance(body, dict) else None}
    if status != 200:
        errs.append(f"HTTP {status} (expected 200) body={body}")
        record(name, False, obs, errs); return

    obs["trimmed"] = body.get("trimmed")
    obs["bbox"] = body.get("bbox")
    obs["width"] = body.get("width")
    obs["height"] = body.get("height")
    obs["aspect"] = body.get("aspect")
    obs["savedPixelsFraction"] = body.get("savedPixelsFraction")
    obs["reason"] = body.get("reason")

    if body.get("trimmed") is not True:
        errs.append(f"trimmed != true (got {body.get('trimmed')}, reason={body.get('reason')})")

    bbox = body.get("bbox") or {}
    if not (approx(bbox.get("x", -999), 25, 2) and approx(bbox.get("y", -999), 25, 2)
            and approx(bbox.get("w", -999), 250, 2) and approx(bbox.get("h", -999), 150, 2)):
        errs.append(f"bbox mismatch: got {bbox} (expected ~x=25 y=25 w=250 h=150 ±2)")

    if not approx(body.get("width", 0), 250, 2):
        errs.append(f"width={body.get('width')} expected ~250")
    if not approx(body.get("height", 0), 150, 2):
        errs.append(f"height={body.get('height')} expected ~150")
    if not approx(body.get("aspect", 0), 250 / 150, 0.02):
        errs.append(f"aspect={body.get('aspect')} expected ~{250/150:.4f}")

    saved = body.get("savedPixelsFraction")
    if saved is None or not (0.35 <= saved <= 0.45):
        errs.append(f"savedPixelsFraction={saved} expected in [0.35, 0.45]")

    record(name, not errs, obs, errs)


# ───────────────────────────────────────────────────────────────────────
# TEST 2 — no border (full-bleed)
# 200x200 solid color
# ───────────────────────────────────────────────────────────────────────
def test_2_no_border():
    name = "TEST 2 — no border (full-bleed)"
    errs: list[str] = []
    img = Image.new("RGB", (200, 200), (120, 60, 200))
    original_b64 = _pil_to_b64(img, "PNG")
    status, body = _post_trim({"imageBase64": original_b64})
    obs = {"status": status, "trimmed": body.get("trimmed"),
           "reason": body.get("reason"),
           "imageBase64_equal_original": body.get("imageBase64") == original_b64
           or body.get("imageBase64", "").endswith(original_b64)}

    if status != 200:
        errs.append(f"HTTP {status} (expected 200)")
    if body.get("trimmed") is not False:
        errs.append(f"trimmed should be false (got {body.get('trimmed')})")
    if body.get("reason") not in ("no-borders-detected", "image-is-blank"):
        errs.append(f"reason field missing/invalid: {body.get('reason')}")
    if not body.get("imageBase64"):
        errs.append("imageBase64 missing in response")
    else:
        if body["imageBase64"] != original_b64:
            errs.append("imageBase64 returned was modified (should be unchanged)")

    record(name, not errs, obs, errs)


# ───────────────────────────────────────────────────────────────────────
# TEST 3 — asymmetric border
# 400x300; top=50, bottom=0, left=20, right=80; interior solid green
# ───────────────────────────────────────────────────────────────────────
def test_3_asymmetric():
    name = "TEST 3 — asymmetric border"
    errs: list[str] = []
    # border tuple = (top, right, bottom, left)
    img = make_bordered(400, 300, (50, 80, 0, 20), (40, 180, 80),
                        bg_rgb=(255, 255, 255))
    status, body = _post_trim({"imageBase64": _pil_to_b64(img, "PNG")})
    obs = {"status": status, "trimmed": body.get("trimmed"),
           "bbox": body.get("bbox"), "width": body.get("width"),
           "height": body.get("height"), "reason": body.get("reason")}
    if status != 200:
        errs.append(f"HTTP {status} (expected 200)")
    if body.get("trimmed") is not True:
        errs.append(f"trimmed should be true (got {body.get('trimmed')}, reason={body.get('reason')})")
    bbox = body.get("bbox") or {}
    expected = {"x": 20, "y": 50, "w": 300, "h": 250}
    for k, v in expected.items():
        if not approx(bbox.get(k, -999), v, 2):
            errs.append(f"bbox.{k}={bbox.get(k)} expected ~{v} (±2)")

    record(name, not errs, obs, errs)


# ───────────────────────────────────────────────────────────────────────
# TEST 4 — transparent RGBA border
# 200x200 RGBA, outer 30-px ring fully transparent, inner solid blue
# ───────────────────────────────────────────────────────────────────────
def test_4_rgba_transparent_border():
    name = "TEST 4 — transparent RGBA border"
    errs: list[str] = []
    img = make_rgba_transparent_ring(200, 30, (40, 80, 220, 255))
    status, body = _post_trim({"imageBase64": _pil_to_b64(img, "PNG")})
    obs = {"status": status, "trimmed": body.get("trimmed"),
           "bbox": body.get("bbox"), "width": body.get("width"),
           "height": body.get("height"),
           "imageBase64_prefix": (body.get("imageBase64") or "")[:30]}
    if status != 200:
        errs.append(f"HTTP {status} (expected 200)")
    if body.get("trimmed") is not True:
        errs.append(f"trimmed should be true (got {body.get('trimmed')}, reason={body.get('reason')})")
    bbox = body.get("bbox") or {}
    if not approx(bbox.get("w", -999), 140, 2):
        errs.append(f"bbox.w={bbox.get('w')} expected ~140 (±2)")
    if not approx(bbox.get("h", -999), 140, 2):
        errs.append(f"bbox.h={bbox.get('h')} expected ~140 (±2)")
    img_b64 = body.get("imageBase64") or ""
    if not img_b64.startswith("data:image/png;base64,"):
        errs.append(f"imageBase64 should start with 'data:image/png;base64,' (got prefix '{img_b64[:40]}')")

    record(name, not errs, obs, errs)


# ───────────────────────────────────────────────────────────────────────
# TEST 5 — safety cap (maxTrimFraction=0.10)
# 200x200 near-white with one black pixel center → cap must yield ≥160×160
# ───────────────────────────────────────────────────────────────────────
def test_5_safety_cap():
    name = "TEST 5 — safety cap (maxTrimFraction)"
    errs: list[str] = []
    img = make_near_white_with_center_dot(200)
    status, body = _post_trim({
        "imageBase64": _pil_to_b64(img, "PNG"),
        "maxTrimFraction": 0.10,
    })
    obs = {"status": status, "trimmed": body.get("trimmed"),
           "bbox": body.get("bbox"), "width": body.get("width"),
           "height": body.get("height"), "reason": body.get("reason")}
    if status != 200:
        errs.append(f"HTTP {status} (expected 200)")
    width = body.get("width")
    height = body.get("height")
    # If trimmed=False reason path, the original 200x200 is returned — also satisfies cap.
    if width is None or height is None:
        errs.append("width/height missing")
    else:
        if width < 160:
            errs.append(f"width={width} < 160 (safety cap exceeded)")
        if height < 160:
            errs.append(f"height={height} < 160 (safety cap exceeded)")

    record(name, not errs, obs, errs)


# ───────────────────────────────────────────────────────────────────────
# TEST 6 — regression sanity
# ───────────────────────────────────────────────────────────────────────
def test_6_regression():
    name = "TEST 6 — regression sanity (/api/frames, /api/mats, /api/sizes)"
    errs: list[str] = []
    obs = {}

    # frames
    r = requests.get(f"{API}/frames", timeout=15)
    obs["frames_status"] = r.status_code
    if r.status_code != 200:
        errs.append(f"/api/frames returned {r.status_code}")
    else:
        body = r.json()
        frames = body.get("frames", body) if isinstance(body, dict) else body
        ids = [f.get("id") for f in frames]
        obs["frame_ids"] = ids
        obs["frame_count"] = len(frames)
        if len(frames) != 3:
            errs.append(f"/api/frames count={len(frames)} expected 3")
        expected_ids = {"gallery-minimal", "scandinavian-oak", "museum-heritage"}
        if set(ids) != expected_ids:
            errs.append(f"/api/frames ids={ids} expected {expected_ids}")

    # mats
    r = requests.get(f"{API}/mats", timeout=15)
    obs["mats_status"] = r.status_code
    if r.status_code != 200:
        errs.append(f"/api/mats returned {r.status_code}")
    else:
        body = r.json()
        mats = body.get("mats", body) if isinstance(body, dict) else body
        ids = [m.get("id") for m in mats]
        obs["mat_ids"] = ids
        obs["mat_count"] = len(mats)
        if len(mats) != 3:
            errs.append(f"/api/mats count={len(mats)} expected 3")
        expected_ids = {"none", "ivory", "cream"}
        if set(ids) != expected_ids:
            errs.append(f"/api/mats ids={ids} expected {expected_ids}")

    # sizes
    r = requests.get(f"{API}/sizes", timeout=15)
    obs["sizes_status"] = r.status_code
    if r.status_code != 200:
        errs.append(f"/api/sizes returned {r.status_code}")
    else:
        body = r.json()
        sizes = body.get("sizes", body) if isinstance(body, dict) else body
        ids = [s.get("id") for s in sizes]
        obs["size_count"] = len(sizes)
        obs["size_ids"] = ids
        if len(sizes) != 16:
            errs.append(f"/api/sizes count={len(sizes)} expected 16")
        # check a few ids present
        for must in ("8x10", "11x14", "16x20", "sq-8"):
            if must not in ids:
                errs.append(f"/api/sizes missing id '{must}'")

    record(name, not errs, obs, errs)


def main():
    tests = [
        test_1_uniform_white_border,
        test_2_no_border,
        test_3_asymmetric,
        test_4_rgba_transparent_border,
        test_5_safety_cap,
        test_6_regression,
    ]
    for t in tests:
        try:
            t()
        except Exception as e:
            results["tests"][t.__name__] = {
                "status": "FAIL",
                "observed": {},
                "errors": [f"unhandled exception: {type(e).__name__}: {e}"],
            }
            results["summary"]["total"] += 1
            results["summary"]["failed"] += 1

    results["finished_at"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    REPORT_PATH.write_text(json.dumps(results, indent=2))

    print(json.dumps(results, indent=2))
    print(f"\nReport written to {REPORT_PATH}")
    print(f"PASSED={results['summary']['passed']}  FAILED={results['summary']['failed']}  TOTAL={results['summary']['total']}")
    if results["summary"]["failed"]:
        sys.exit(1)


if __name__ == "__main__":
    main()
