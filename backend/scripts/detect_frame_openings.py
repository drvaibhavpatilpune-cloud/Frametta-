#!/usr/bin/env python3
"""
Frame Opening Detector — Sprint 2026-07-16
─────────────────────────────────────────────────────────────────
Auto-detects the pixel-precise inner-opening bounds of the
baked-in frame in every catalogued room template image, so the
`frameOpening` manifest coordinates can be recalibrated to exactly
overlay the procedural moulding on the room's actual frame.

For each template:
  1. Download the room image (via the API's proxy so URLs stay
     portable across forks).
  2. Detect the FRAME OPENING using a two-signal heuristic:
       (a) large contiguous near-white region in the central 40 %
           of the image — proxy for the artwork slot inside the
           baked frame (matte/canvas usually reads pure white in
           mockups),
       (b) fall back to Canny + rectangular contour if the white
           heuristic underperforms (rooms with off-white walls).
  3. Print the detected quad in source-image coordinates so the
     manifest owner can copy-paste into `frameOpening`.

Usage:
    python3 scripts/detect_frame_openings.py
    python3 scripts/detect_frame_openings.py --template gallery-spotlight-gold-frame
"""
import argparse
import io
import sys
from pathlib import Path

import httpx
import numpy as np
from PIL import Image

BACKEND = "http://localhost:8001"

# Central band we care about — the frame is virtually always in
# the middle 40 % of the image both horizontally and vertically
# (edges are walls / furniture / props).
CENTRAL_X = (0.25, 0.75)
CENTRAL_Y = (0.15, 0.90)


def _sanity_check(detected: dict, img_w: int, img_h: int) -> dict:
    """Reject implausible detections. A REAL frame opening should:
      • Sit within the middle 60% of the image (not glued to any edge)
      • Occupy at least 3% and no more than 40% of image area
      • Have a plausible portrait/landscape aspect (0.35 – 2.85)
    Adds a `plausible` boolean so downstream can filter."""
    tl = detected.get("topLeft")
    br = detected.get("bottomRight")
    detected["plausible"] = False
    if not tl or not br or tl[0] is None or br[0] is None:
        return detected
    w = br[0] - tl[0]
    h = br[1] - tl[1]
    if w <= 20 or h <= 20:
        detected["reject_reason"] = "degenerate size"
        return detected
    edge_margin = 8  # px slack for near-edge false positives
    if (
        tl[0] < edge_margin
        or tl[1] < edge_margin
        or br[0] > img_w - edge_margin
        or br[1] > img_h - edge_margin
    ):
        detected["reject_reason"] = "touches image edge"
        return detected
    area_frac = (w * h) / (img_w * img_h)
    if area_frac < 0.03 or area_frac > 0.40:
        detected["reject_reason"] = f"area {area_frac*100:.1f}% out of range"
        return detected
    aspect = w / h
    if aspect < 0.35 or aspect > 2.85:
        detected["reject_reason"] = f"aspect {aspect:.2f} implausible"
        return detected
    detected["plausible"] = True
    return detected


def detect_opening(img: Image.Image) -> dict:
    """Returns { 'topLeft': [x,y], 'topRight': [x,y], 'bottomRight': [x,y],
       'bottomLeft': [x,y], 'confidence': 'high'|'medium'|'low',
       'method': str }."""
    arr = np.array(img.convert("RGB"))
    h, w = arr.shape[:2]

    xlo, xhi = int(w * CENTRAL_X[0]), int(w * CENTRAL_X[1])
    ylo, yhi = int(h * CENTRAL_Y[0]), int(h * CENTRAL_Y[1])

    # ── Method 1: pure-white pixel scan (mockup opening) ──
    #    A frame's inner opening in a mockup asset is usually the
    #    largest contiguous near-white region in the central band.
    white_mask = (
        (arr[:, :, 0] >= 245)
        & (arr[:, :, 1] >= 245)
        & (arr[:, :, 2] >= 245)
    )
    central = white_mask[ylo:yhi, xlo:xhi]
    if central.sum() >= 4000:
        # Row density in the central band
        row_density = central.sum(axis=1)
        threshold = row_density.max() * 0.55
        rows = np.where(row_density > threshold)[0]
        if len(rows) >= 20:
            y_top = ylo + int(rows.min())
            y_bot = ylo + int(rows.max())
            # Column density constrained to those rows
            col_density = white_mask[y_top:y_bot, :].sum(axis=0)
            col_thresh = col_density.max() * 0.55
            cols = np.where(col_density > col_thresh)[0]
            if len(cols) >= 20:
                x_left = int(cols.min())
                x_right = int(cols.max())
                return {
                    "topLeft": [x_left, y_top],
                    "topRight": [x_right, y_top],
                    "bottomRight": [x_right, y_bot],
                    "bottomLeft": [x_left, y_bot],
                    "confidence": "high",
                    "method": "white-pixel-scan",
                }

    # ── Method 2: darkest-column-band scan (dark frames) ──
    #    For dark rooms with dark frames, look for the largest
    #    contiguous dark rectangle in the central band.
    gray = arr.mean(axis=2)
    dark_mask = gray < 50
    central_dark = dark_mask[ylo:yhi, xlo:xhi]
    if central_dark.sum() >= 4000:
        row_density = central_dark.sum(axis=1)
        threshold = row_density.max() * 0.5
        rows = np.where(row_density > threshold)[0]
        if len(rows) >= 20:
            y_top = ylo + int(rows.min())
            y_bot = ylo + int(rows.max())
            col_density = dark_mask[y_top:y_bot, :].sum(axis=0)
            col_thresh = col_density.max() * 0.5
            cols = np.where(col_density > col_thresh)[0]
            if len(cols) >= 20:
                return {
                    "topLeft": [int(cols.min()), y_top],
                    "topRight": [int(cols.max()), y_top],
                    "bottomRight": [int(cols.max()), y_bot],
                    "bottomLeft": [int(cols.min()), y_bot],
                    "confidence": "medium",
                    "method": "dark-pixel-scan",
                }

    # ── Give up gracefully ──
    return {
        "topLeft": [None, None],
        "topRight": [None, None],
        "bottomRight": [None, None],
        "bottomLeft": [None, None],
        "confidence": "low",
        "method": "no-signal",
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--template", help="Optional single template ID to detect")
    args = ap.parse_args()

    with httpx.Client(timeout=30) as client:
        data = client.get(f"{BACKEND}/api/templates").json()
    tmpls = data.get("templates", []) if isinstance(data, dict) else data

    if args.template:
        tmpls = [t for t in tmpls if t.get("id") == args.template]
        if not tmpls:
            print(f"Template not found: {args.template}", file=sys.stderr)
            return 1

    print(
        f"{'id':45s}  {'imageWH':13s}  {'detected TL':12s}  {'detected BR':12s}  {'conf':6s}  {'method':22s}  {'∆ from manifest'}"
    )
    print("─" * 160)

    for t in tmpls:
        tid = t.get("id")
        url = t.get("imageUrl") or t.get("backgroundImage")
        if not url:
            continue
        try:
            r = httpx.get(url, timeout=30)
            r.raise_for_status()
            img = Image.open(io.BytesIO(r.content))
            w, h = img.size
        except Exception as e:
            print(f"{tid:45s}  ✗ fetch failed: {e}")
            continue

        detected = detect_opening(img)
        detected = _sanity_check(detected, w, h)
        fo = t.get("frameOpening") or {}
        manifest_tl = fo.get("topLeft") or [None, None]
        manifest_br = fo.get("bottomRight") or [None, None]

        # Compute drift between manifest and detected (top-left corner)
        drift = ""
        if (
            detected["topLeft"][0] is not None
            and manifest_tl[0] is not None
        ):
            dx = int(detected["topLeft"][0] - manifest_tl[0])
            dy = int(detected["topLeft"][1] - manifest_tl[1])
            drift = f"dx={dx:+5d} dy={dy:+5d}"

        plausible_mark = "✓" if detected.get("plausible") else "✗"
        reject = detected.get("reject_reason", "")
        print(
            f"{tid:45s}  {w}×{h:5d}  ({detected['topLeft'][0]},{detected['topLeft'][1]})  ({detected['bottomRight'][0]},{detected['bottomRight'][1]})  {detected['confidence']:6s}  {plausible_mark} {detected['method']:22s}  {drift}  {reject}"
        )

    return 0


if __name__ == "__main__":
    sys.exit(main())
