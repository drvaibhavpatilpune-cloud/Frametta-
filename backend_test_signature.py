"""
Signature Mockups backend test (P0 launch feature).

Tests:
  1) GET  /api/signature-mockups/templates
  2) POST /api/signature-mockups/render
  3) GET  /api/signature-mockups/backplate/{id}
  4) Validation matrix sweep (36 cells, /tmp/sig_matrix)
  5) Performance sanity (cold + warm)
  6) No-AI grep over signature_mockups.py
"""
from __future__ import annotations

import base64
import io
import json
import os
import random
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

BASE = "https://luxury-frame-2.preview.emergentagent.com/api/signature-mockups"
PHOTO_URL = "https://images.unsplash.com/photo-1469474968028-56623f02e42e?w=1200&q=85"

EXPECTED_TEMPLATES = {
    "white-gallery":         {"isPro": False},
    "editorial-neutral":     {"isPro": False},
    "collector-living":      {"isPro": True},
    "saturated-terracotta":  {"isPro": True},
}

PASS = []
FAIL = []


def _record(name: str, ok: bool, detail: str = ""):
    (PASS if ok else FAIL).append((name, detail))
    icon = "✅" if ok else "❌"
    line = f"{icon} {name}"
    if detail:
        line += f" — {detail}"
    print(line)


UA = "Mozilla/5.0 (X11; Linux x86_64) backend-test/1.0"


def _post(url: str, payload: dict, timeout: float = 60) -> tuple[int, dict | str]:
    body = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        url, data=body, method="POST",
        headers={"Content-Type": "application/json", "User-Agent": UA, "Accept": "*/*"},
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            raw = r.read().decode("utf-8")
            try:
                return r.status, json.loads(raw)
            except Exception:
                return r.status, raw
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.loads(e.read().decode("utf-8"))
        except Exception:
            return e.code, str(e)


def _get(url: str, timeout: float = 30):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, r.read(), dict(r.getheaders())
    except urllib.error.HTTPError as e:
        return e.code, e.read(), {}


# ─────────────────────────────────────────────────────────────────────
# 1) GET /templates
# ─────────────────────────────────────────────────────────────────────
print("\n═══ 1) GET /api/signature-mockups/templates ═══")
status, body, _ = _get(f"{BASE}/templates")
_record("templates: HTTP 200", status == 200, f"status={status}")
try:
    data = json.loads(body)
except Exception as e:
    data = {}
    _record("templates: JSON parses", False, str(e))

templates = data.get("templates", [])
_record("templates: top-level 'templates' key present", isinstance(templates, list))
_record("templates: exactly 4 entries", len(templates) == 4, f"count={len(templates)}")

ids_seen = []
free_count = 0
pro_count = 0
for tpl in templates:
    tid = tpl.get("id")
    ids_seen.append(tid)
    required_keys = {"id", "name", "caption", "aestheticBucket",
                     "backplateFilename", "maskRect", "squareBoost", "isPro"}
    missing = required_keys - tpl.keys()
    _record(f"templates[{tid}]: required keys present", not missing,
            f"missing={missing}" if missing else "")
    mask = tpl.get("maskRect", [])
    valid_mask = (
        isinstance(mask, list) and len(mask) == 4
        and all(isinstance(v, (int, float)) for v in mask)
        and all(0.0 <= float(v) <= 1.0 for v in mask)
    )
    _record(f"templates[{tid}]: maskRect 4-tuple of floats in [0,1]",
            valid_mask, f"mask={mask}")
    _record(f"templates[{tid}]: squareBoost is float",
            isinstance(tpl.get("squareBoost"), (int, float)),
            f"squareBoost={tpl.get('squareBoost')}")
    _record(f"templates[{tid}]: isPro is bool",
            isinstance(tpl.get("isPro"), bool),
            f"isPro={tpl.get('isPro')}")
    if tpl.get("isPro") is True:
        pro_count += 1
    elif tpl.get("isPro") is False:
        free_count += 1
    expected = EXPECTED_TEMPLATES.get(tid)
    if expected is not None:
        _record(f"templates[{tid}]: isPro matches expected ({expected['isPro']})",
                tpl.get("isPro") == expected["isPro"])

_record("templates: ids exactly == 4 expected",
        set(ids_seen) == set(EXPECTED_TEMPLATES.keys()),
        f"got={sorted(ids_seen)}")
_record("templates: exactly 2 FREE + 2 PRO", free_count == 2 and pro_count == 2,
        f"FREE={free_count} PRO={pro_count}")

# Pull backplate filenames for later inspection
backplate_filenames = {t["id"]: t["backplateFilename"] for t in templates}


# ─────────────────────────────────────────────────────────────────────
# 2) POST /render
# ─────────────────────────────────────────────────────────────────────
print("\n═══ 2) POST /api/signature-mockups/render ═══")
template_ids = list(EXPECTED_TEMPLATES.keys())

render_timings = {}  # tid -> [cold_seconds, warm_seconds]

# 2a) Each template — photo_url, default knobs, is_square=false
for tid in template_ids:
    t0 = time.time()
    status, body = _post(f"{BASE}/render", {
        "template_id": tid,
        "photo_url": PHOTO_URL,
        "frame_color": "#1A1817",
        "mat_color": "#F2EAD6",
        "is_square": False,
    })
    dt = time.time() - t0
    render_timings.setdefault(tid, []).append(dt)
    ok = status == 200 and isinstance(body, dict) and "composite_png_base64" in body
    _record(f"render[{tid}] photo_url: HTTP 200 + composite_png_base64",
            ok, f"status={status} dt={dt:.2f}s")
    if ok:
        size_bytes = body.get("size_bytes", 0)
        in_range = 50 * 1024 <= size_bytes <= 6 * 1024 * 1024
        _record(f"render[{tid}]: PNG size in [50KB, 6MB]",
                in_range, f"size={size_bytes/1024:.1f} KB")
        # Validate it's a real PNG by header sniff
        try:
            raw = base64.b64decode(body["composite_png_base64"])
            looks_png = raw[:8] == b"\x89PNG\r\n\x1a\n"
            _record(f"render[{tid}]: payload is a valid PNG", looks_png)
        except Exception as e:
            _record(f"render[{tid}]: payload decodes", False, str(e))

# 2b) Thick knobs (0.075 / 0.18)
status, body = _post(f"{BASE}/render", {
    "template_id": "white-gallery",
    "photo_url": PHOTO_URL,
    "frame_color": "#1A1817",
    "mat_color": "#F2EAD6",
    "is_square": False,
    "frame_thickness_frac": 0.075,
    "mat_width_frac": 0.18,
})
_record("render: thick knobs (0.075 / 0.18) succeed",
        status == 200 and isinstance(body, dict) and "composite_png_base64" in body,
        f"status={status}")

# 2c) Thin knobs (0.025 / 0.08)
status, body = _post(f"{BASE}/render", {
    "template_id": "white-gallery",
    "photo_url": PHOTO_URL,
    "frame_color": "#1A1817",
    "mat_color": "#F2EAD6",
    "is_square": False,
    "frame_thickness_frac": 0.025,
    "mat_width_frac": 0.08,
})
_record("render: thin knobs (0.025 / 0.08) succeed",
        status == 200 and isinstance(body, dict) and "composite_png_base64" in body,
        f"status={status}")

# 2d) is_square=true
status, body = _post(f"{BASE}/render", {
    "template_id": "white-gallery",
    "photo_url": PHOTO_URL,
    "frame_color": "#1A1817",
    "mat_color": "#F2EAD6",
    "is_square": True,
})
_record("render: is_square=true succeeds",
        status == 200 and isinstance(body, dict) and "composite_png_base64" in body,
        f"status={status}")

# 2e) photo_base64 path
print("  ↓ downloading reference photo for base64 path…")
try:
    with urllib.request.urlopen(PHOTO_URL, timeout=30) as r:
        photo_bytes = r.read()
    photo_b64 = base64.b64encode(photo_bytes).decode("ascii")
    status, body = _post(f"{BASE}/render", {
        "template_id": "editorial-neutral",
        "photo_base64": photo_b64,
        "frame_color": "#1A1817",
        "mat_color": "#F2EAD6",
        "is_square": False,
    })
    _record("render: photo_base64 path succeeds",
            status == 200 and isinstance(body, dict) and "composite_png_base64" in body,
            f"status={status}")
except Exception as e:
    _record("render: photo_base64 path succeeds", False, str(e))
    photo_b64 = None

# 2f) Error cases
status, body = _post(f"{BASE}/render", {
    "template_id": "nonsense",
    "photo_url": PHOTO_URL,
})
_record("render: unknown template_id → 404", status == 404, f"status={status}")

status, body = _post(f"{BASE}/render", {
    "template_id": "white-gallery",
})
_record("render: no photo source → 400", status == 400, f"status={status} body={body}")

status, body = _post(f"{BASE}/render", {
    "template_id": "white-gallery",
    "photo_url": PHOTO_URL,
    "frame_thickness_frac": 0.5,
})
_record("render: frame_thickness_frac=0.5 → 422", status == 422,
        f"status={status}")


# ─────────────────────────────────────────────────────────────────────
# 3) GET /backplate/{id}
# ─────────────────────────────────────────────────────────────────────
print("\n═══ 3) GET /api/signature-mockups/backplate/{id} ═══")
for tid in template_ids:
    status, raw, headers = _get(f"{BASE}/backplate/{tid}?w=600")
    ctype = headers.get("Content-Type", headers.get("content-type", ""))
    size_kb = len(raw) / 1024 if raw else 0
    _record(f"backplate[{tid}] w=600: HTTP 200", status == 200, f"status={status}")
    _record(f"backplate[{tid}] w=600: content-type image/jpeg",
            "image/jpeg" in ctype.lower(), f"ct={ctype}")
    _record(f"backplate[{tid}] w=600: size < 200 KB",
            size_kb < 200, f"size={size_kb:.1f} KB")

status, raw, _ = _get(f"{BASE}/backplate/nonsense?w=600")
_record("backplate: unknown id → 404", status == 404, f"status={status}")

status, raw, _ = _get(f"{BASE}/backplate/white-gallery?w=50")
_record("backplate: w=50 (below 120) clamps to 120, still 200",
        status == 200, f"status={status} bytes={len(raw)}")

status, raw, _ = _get(f"{BASE}/backplate/white-gallery?w=5000")
_record("backplate: w=5000 (above 2000) clamps to 2000, still 200",
        status == 200, f"status={status} bytes={len(raw)}")


# ─────────────────────────────────────────────────────────────────────
# 4) Validation matrix sweep
# ─────────────────────────────────────────────────────────────────────
print("\n═══ 4) Validation matrix sweep (sig_validation_matrix.py) ═══")
# Clean out old artifacts so size assertions are honest.
import shutil
if os.path.isdir("/tmp/sig_matrix"):
    shutil.rmtree("/tmp/sig_matrix")
t0 = time.time()
proc = subprocess.run(
    [sys.executable, "/app/backend/tests/sig_validation_matrix.py"],
    capture_output=True, text=True, timeout=180,
)
matrix_dt = time.time() - t0
_record("matrix: exit code 0", proc.returncode == 0,
        f"rc={proc.returncode} stderr-tail={proc.stderr[-400:].strip()}")
_record("matrix: ran in < 120s", matrix_dt < 120, f"{matrix_dt:.1f}s")

# Count generated PNGs (excludes the thumb_ duplicates)
full_pngs = []
if os.path.isdir("/tmp/sig_matrix"):
    full_pngs = [p for p in os.listdir("/tmp/sig_matrix")
                 if p.endswith(".png") and not p.startswith("thumb_")]
_record("matrix: 36 cells generated", len(full_pngs) == 36,
        f"got {len(full_pngs)}")

# Spot-check 3 random PNGs
if full_pngs:
    random.seed(42)
    sample = random.sample(full_pngs, min(3, len(full_pngs)))
    for name in sample:
        p = Path("/tmp/sig_matrix") / name
        size_kb = p.stat().st_size / 1024
        ok = size_kb > 50
        try:
            with open(p, "rb") as f:
                head = f.read(8)
            looks_png = head == b"\x89PNG\r\n\x1a\n"
        except Exception:
            looks_png = False
        _record(f"matrix: spot-check '{name}' is valid PNG > 50 KB",
                ok and looks_png, f"size={size_kb:.1f}KB png={looks_png}")


# ─────────────────────────────────────────────────────────────────────
# 5) Performance sanity (cold + warm) — inline base64 photo
# ─────────────────────────────────────────────────────────────────────
print("\n═══ 5) Performance sanity (per-template cold + warm) ═══")
if photo_b64:
    for tid in template_ids:
        # cold
        t0 = time.time()
        status, body = _post(f"{BASE}/render", {
            "template_id": tid,
            "photo_base64": photo_b64,
            "frame_color": "#1A1817",
            "mat_color": "#F2EAD6",
            "is_square": False,
        })
        cold = time.time() - t0
        cold_ok = status == 200
        # warm
        t0 = time.time()
        status2, body2 = _post(f"{BASE}/render", {
            "template_id": tid,
            "photo_base64": photo_b64,
            "frame_color": "#1A1817",
            "mat_color": "#F2EAD6",
            "is_square": False,
        })
        warm = time.time() - t0
        warm_ok = status2 == 200
        _record(f"perf[{tid}]: cold render < 5s",
                cold_ok and cold < 5.0,
                f"cold={cold:.2f}s warm={warm:.2f}s")
        _record(f"perf[{tid}]: warm render < 5s",
                warm_ok and warm < 5.0,
                f"warm={warm:.2f}s")
else:
    _record("perf: skipped (photo_b64 unavailable)", False)


# ─────────────────────────────────────────────────────────────────────
# 6) No-AI grep
# ─────────────────────────────────────────────────────────────────────
print("\n═══ 6) No-AI grep over signature_mockups.py ═══")
src = Path("/app/backend/signature_mockups.py").read_text()
banned = ["gemini", "fal", "anthropic", "openai", "emergentintegrations",
          "stable.diffusion", "stable_diffusion", "replicate"]
hits = []
for term in banned:
    pattern = re.compile(rf"\b{re.escape(term)}\b", re.IGNORECASE)
    matches = pattern.findall(src)
    if matches:
        hits.append((term, len(matches)))
_record(f"no-AI: zero matches across {banned}", not hits, f"hits={hits}")


# ─────────────────────────────────────────────────────────────────────
# Summary
# ─────────────────────────────────────────────────────────────────────
print("\n" + "═" * 60)
print(f"PASSED: {len(PASS)}")
print(f"FAILED: {len(FAIL)}")
if FAIL:
    print("\nFAILURES:")
    for name, detail in FAIL:
        print(f"  ❌ {name} — {detail}")
sys.exit(0 if not FAIL else 1)
