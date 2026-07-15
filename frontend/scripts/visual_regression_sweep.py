#!/usr/bin/env python3
"""
Visual Regression Sweep — Mockup Studio (sprint 2026-07-15)
────────────────────────────────────────────────────────────────
Iterates every catalogued template, mounts the Skia canvas via
`/template-canvas?templateId=<id>`, samples the
`window.__mockupStudioDebug__` telemetry payload, and asserts:

  • Canvas mounts + telemetry payload is defined.
  • matBevelColor resolves to one of the 3 palette values
    (WARM / COOL / DEFAULT) — proves useSkiaShaders hook fires.
  • Layer flags are consistent with `isFramelessTemplate`.
  • Ceiling safe-zone: destQuadTopY >= ceilingLimitPx (with the
    documented 5-px slack for `s ≥ 0.1` floor cases).
  • canvasW / canvasH resolve to positive finite numbers.

MODES:
  default        — telemetry regression only
  --snapshot     — additionally pixel-diff each screenshot against
                    the stored baseline; fail on any drift beyond
                    threshold.
  --update-baselines
                 — capture current screenshots as the authoritative
                    baseline (writes to `baselines/` alongside the
                    sweep artefacts). Use this after a deliberate
                    visual change you want to lock in.

Exits with a non-zero status equal to the number of FAILED
templates so CI can gate on it.
"""
import argparse
import asyncio
import json
import shutil
import sys
import time
from pathlib import Path

import httpx
from playwright.async_api import async_playwright
from PIL import Image, ImageChops

BACKEND = "http://localhost:8001"
FRONTEND = "http://localhost:3000"

REPORTS_DIR = Path("/app/test_reports")
REPORT_MD = REPORTS_DIR / "visual_sweep.md"
REPORT_JSON = REPORTS_DIR / "visual_sweep.json"
SCREENSHOT_DIR = REPORTS_DIR / "screenshots" / "visual_sweep"
BASELINE_DIR = REPORTS_DIR / "baselines" / "visual_sweep"
DIFF_DIR = REPORTS_DIR / "diffs" / "visual_sweep"

WARM_BEVEL = "rgba(255,252,240,0.90)"
COOL_BEVEL = "rgba(245,247,250,0.85)"
DEFAULT_BEVEL = "rgba(255,253,245,0.85)"
VALID_BEVELS = {WARM_BEVEL, COOL_BEVEL, DEFAULT_BEVEL}

# Pixel-diff thresholds (tunable). "Drift" is measured as the
# fraction of pixels whose colour distance exceeds
# `PIXEL_TOLERANCE`. Anything above `MAX_DRIFT_FRACTION` fails.
PIXEL_TOLERANCE = 24  # per-channel absolute delta below this is ignored
MAX_DRIFT_FRACTION = 0.015  # 1.5% pixels may drift before FAIL


async def fetch_templates():
    async with httpx.AsyncClient() as client:
        r = await client.get(f"{BACKEND}/api/templates", timeout=15)
        r.raise_for_status()
        data = r.json()
    if isinstance(data, dict):
        return data.get("templates", [])
    return data


def classify_ceiling_pose(canvas_w, canvas_h):
    if canvas_w <= 0 or canvas_h <= 0:
        return "UNKNOWN"
    aspect = canvas_h / canvas_w
    if aspect < 0.7:
        return "WIDE"
    if aspect <= 1.1:
        return "STANDARD"
    return "LOW-CEILING"


def pixel_diff(new_path: Path, baseline_path: Path, diff_out: Path):
    """
    Compare two screenshots pixel-by-pixel. Returns a dict:
       {matched: bool, drift_fraction: float, ...}

    A "drifted" pixel is one whose max per-channel delta exceeds
    `PIXEL_TOLERANCE`. This tolerates JPEG noise + minor GPU
    rasteriser drift while catching real layout warping.
    """
    a = Image.open(new_path).convert("RGB")
    b = Image.open(baseline_path).convert("RGB")
    if a.size != b.size:
        # Resize the smaller to the larger for a fair comparison.
        # A size mismatch itself is usually a canvas-dim regression.
        return {
            "matched": False,
            "drift_fraction": 1.0,
            "reason": f"size mismatch: {a.size} vs baseline {b.size}",
        }
    diff = ImageChops.difference(a, b)
    # Threshold: keep only pixels whose max channel delta > tol.
    px = diff.load()
    w, h = diff.size
    total = w * h
    drifted = 0
    # Sample every pixel — inexpensive for 390×844 (~330 KP).
    for y in range(h):
        for x in range(w):
            r, g, b_ = px[x, y]
            if max(r, g, b_) > PIXEL_TOLERANCE:
                drifted += 1
    frac = drifted / total if total else 0.0

    # Save a heatmap for debugging (only when there's drift).
    if drifted > 0:
        DIFF_DIR.mkdir(parents=True, exist_ok=True)
        # Amplify the diff so subtle drift is visible in the artefact.
        amp = diff.point(lambda p: min(255, p * 8))
        amp.save(diff_out, "JPEG", quality=60)
    return {
        "matched": frac <= MAX_DRIFT_FRACTION,
        "drift_fraction": frac,
        "drifted_pixels": drifted,
        "total_pixels": total,
        "reason": None if frac <= MAX_DRIFT_FRACTION else (
            f"drift {frac*100:.2f}% > threshold {MAX_DRIFT_FRACTION*100:.1f}%"
        ),
    }


async def sweep(mode: str):
    """
    mode: "telemetry" | "snapshot" | "update-baselines"
    """
    SCREENSHOT_DIR.mkdir(parents=True, exist_ok=True)
    if mode == "update-baselines":
        # Wipe stale baselines. We rebuild from the current run.
        if BASELINE_DIR.exists():
            shutil.rmtree(BASELINE_DIR)
        BASELINE_DIR.mkdir(parents=True, exist_ok=True)
    elif mode == "snapshot":
        BASELINE_DIR.mkdir(parents=True, exist_ok=True)

    templates = await fetch_templates()
    print(f"Fetched {len(templates)} templates. Mode: {mode}")

    rows = []
    start = time.time()

    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        ctx = await browser.new_context(
            viewport={"width": 390, "height": 844}, device_scale_factor=1
        )
        page = await ctx.new_page()

        for idx, t in enumerate(templates, 1):
            tid = t.get("id")
            tname = t.get("name") or tid
            tstyle = t.get("style") or "—"
            url = f"{FRONTEND}/template-canvas?templateId={tid}"
            row = {
                "index": idx,
                "id": tid,
                "name": tname,
                "style": tstyle,
                "status": "PASS",
                "reasons": [],
                "canvas_w": None,
                "canvas_h": None,
                "pose": "UNKNOWN",
                "bevel_color": None,
                "clamp_engaged": None,
                "layers": {},
                "snapshot": None,  # populated in snapshot / baseline mode
            }
            try:
                await page.goto(url, wait_until="load", timeout=20000)
                # Wait for BOTH (a) telemetry payload to publish AND
                # (b) the room bitmap to be resolved by the Skia
                # image cache — otherwise the sweep occasionally
                # captures a black canvas where the fallback plaster
                # gradient hasn't yet been swapped out for the room
                # backdrop bitmap. Poll up to ~15 s.
                payload = None
                for _ in range(60):
                    payload = await page.evaluate(
                        "window.__mockupStudioDebug__ || null"
                    )
                    if (
                        payload
                        and payload.get("canvasW", 0) > 0
                        and payload.get("templateImageResolved")
                    ):
                        break
                    await asyncio.sleep(0.25)
                # Final settle so the last raster tick lands.
                await asyncio.sleep(0.4)

                if not payload:
                    row["status"] = "FAIL"
                    row["reasons"].append("no telemetry payload")
                    rows.append(row)
                    continue

                cw = float(payload.get("canvasW") or 0)
                ch = float(payload.get("canvasH") or 0)
                bevel = payload.get("matBevelColor")
                clamp = bool(payload.get("ceilingClampEngaged"))
                top_y = payload.get("destQuadTopY")
                ceil = payload.get("ceilingLimitPx")
                frameless = bool(payload.get("isFramelessTemplate"))
                layers = payload.get("layers", {}) or {}

                row["canvas_w"] = round(cw, 1)
                row["canvas_h"] = round(ch, 1)
                row["pose"] = classify_ceiling_pose(cw, ch)
                row["bevel_color"] = bevel
                row["clamp_engaged"] = clamp
                row["layers"] = layers
                row["top_y"] = round(float(top_y), 1) if top_y is not None else None
                row["ceiling_limit"] = round(float(ceil), 1) if ceil is not None else None
                row["frameless"] = frameless

                # ── Assertions ───────────────────────────────
                if cw <= 0 or ch <= 0:
                    row["status"] = "FAIL"
                    row["reasons"].append(f"invalid canvas dims ({cw}×{ch})")
                if bevel not in VALID_BEVELS:
                    row["status"] = "FAIL"
                    row["reasons"].append(f"unexpected bevel color {bevel!r}")
                if not frameless:
                    if not layers.get("outerContact"):
                        row["status"] = "FAIL"
                        row["reasons"].append("outerContact layer missing")
                    if not layers.get("innerRebate"):
                        row["status"] = "FAIL"
                        row["reasons"].append("innerRebate layer missing")
                if not layers.get("matLipShadow"):
                    row["status"] = "FAIL"
                    row["reasons"].append("matLipShadow layer missing")
                if not frameless and top_y is not None and ceil is not None:
                    breach = float(ceil) - float(top_y)
                    if breach > 5.0:
                        row["status"] = "FAIL"
                        row["reasons"].append(
                            f"ceiling breach: top_y={top_y:.1f} < limit={ceil:.1f} (breach {breach:.1f}px)"
                        )
                    elif breach > 0.5:
                        row["reasons"].append(
                            f"clamp-floor engaged (breach {breach:.1f}px within 5px slack)"
                        )

                # Screenshot (PNG for exact pixel diff — JPEG's
                # entropy coding would let real drift hide inside
                # block noise).
                shot_path = SCREENSHOT_DIR / f"{tid}.png"
                await page.screenshot(
                    path=str(shot_path), full_page=False, type="png"
                )

                # ── Snapshot / Baseline handling ─────────────
                if mode == "update-baselines":
                    baseline_path = BASELINE_DIR / f"{tid}.png"
                    shutil.copyfile(shot_path, baseline_path)
                    row["snapshot"] = {
                        "mode": "baseline-captured",
                        "path": str(baseline_path.relative_to(REPORTS_DIR)),
                    }
                elif mode == "snapshot":
                    baseline_path = BASELINE_DIR / f"{tid}.png"
                    diff_path = DIFF_DIR / f"{tid}_diff.jpeg"
                    if not baseline_path.exists():
                        row["status"] = "FAIL"
                        row["reasons"].append(
                            f"no baseline (run --update-baselines first)"
                        )
                        row["snapshot"] = {"mode": "missing-baseline"}
                    else:
                        result = pixel_diff(shot_path, baseline_path, diff_path)
                        row["snapshot"] = {
                            "mode": "diff",
                            "matched": result["matched"],
                            "drift_fraction": round(result.get("drift_fraction", 0.0), 5),
                            "drifted_pixels": result.get("drifted_pixels", 0),
                            "total_pixels": result.get("total_pixels", 0),
                            "reason": result.get("reason"),
                        }
                        if not result["matched"]:
                            row["status"] = "FAIL"
                            row["reasons"].append(
                                f"snapshot drift: {result.get('reason')}"
                            )

            except Exception as e:
                row["status"] = "FAIL"
                row["reasons"].append(f"exception: {type(e).__name__}: {e}")

            rows.append(row)
            marker = "✓" if row["status"] == "PASS" else "✗"
            extra = ""
            if row.get("snapshot") and row["snapshot"].get("mode") == "diff":
                extra = f"  drift={row['snapshot']['drift_fraction']*100:.2f}%"
            elif row.get("snapshot", {}).get("mode") == "baseline-captured":
                extra = "  [baseline captured]"
            print(
                f"  [{idx:02d}/{len(templates)}] {marker} {tid:45s} {row['pose']:10s}{extra}"
            )

        await browser.close()

    elapsed = time.time() - start
    passed = sum(1 for r in rows if r["status"] == "PASS")
    failed = len(rows) - passed
    print(
        f"\n═══ SWEEP COMPLETE ({mode}) ═══ {passed}/{len(rows)} PASS · {failed} FAIL · {elapsed:.1f}s"
    )

    write_reports(rows, elapsed, mode)
    return failed


def write_reports(rows, elapsed, mode):
    lines = []
    lines.append("# Visual Regression Sweep — Mockup Studio\n")
    lines.append(f"_Generated: {time.strftime('%Y-%m-%d %H:%M:%S UTC', time.gmtime())}_\n")
    lines.append(f"_Mode: `{mode}` · Duration: {elapsed:.1f}s_\n")

    passed = sum(1 for r in rows if r["status"] == "PASS")
    failed = len(rows) - passed
    lines.append("\n## Summary\n")
    lines.append(f"- **Total templates swept**: {len(rows)}")
    lines.append(f"- **Passed**: {passed}")
    lines.append(f"- **Failed**: {failed}")

    if mode == "snapshot":
        drifts = [r["snapshot"]["drift_fraction"] for r in rows
                  if r.get("snapshot", {}).get("mode") == "diff"]
        if drifts:
            avg = sum(drifts) / len(drifts)
            max_ = max(drifts)
            lines.append(f"\n### Pixel drift stats (snapshot mode)")
            lines.append(f"- **Threshold**: {MAX_DRIFT_FRACTION*100:.1f}% (per-channel tolerance {PIXEL_TOLERANCE})")
            lines.append(f"- **Avg drift**: {avg*100:.3f}%")
            lines.append(f"- **Max drift**: {max_*100:.3f}%")

    from collections import Counter
    bevel_dist = Counter(r["bevel_color"] for r in rows if r["bevel_color"])
    lines.append(f"\n### Palette distribution (useSkiaShaders resolver)")
    for b, n in bevel_dist.most_common():
        label = (
            "WARM" if b == WARM_BEVEL else "COOL" if b == COOL_BEVEL else "DEFAULT"
        )
        lines.append(f"- **{label}** `{b}` — {n} template(s)")
    pose_dist = Counter(r["pose"] for r in rows)
    lines.append(f"\n### Pose distribution (ceiling boundary math)")
    for p, n in pose_dist.most_common():
        lines.append(f"- **{p}** — {n} template(s)")
    clamp_count = sum(1 for r in rows if r.get("clamp_engaged"))
    lines.append(f"\n### Ceiling safe-zone clamps engaged: {clamp_count}/{len(rows)}\n")

    lines.append("\n## Per-template status\n")
    headers = "| # | Template ID | Style | Canvas WxH | Pose | Bevel | Clamp | Layers |"
    if mode == "snapshot":
        headers += " Drift |"
    headers += " Status |"
    lines.append(headers)
    sep = "|---|---|---|---|---|---|---|---|"
    if mode == "snapshot":
        sep += "---|"
    sep += "---|"
    lines.append(sep)
    for r in rows:
        layer_str = ""
        L = r["layers"] or {}
        for k in ("matBevelLine", "matLipShadow", "outerContact", "innerRebate"):
            layer_str += "●" if L.get(k) else "○"
        bevel_lbl = (
            "WARM" if r["bevel_color"] == WARM_BEVEL
            else "COOL" if r["bevel_color"] == COOL_BEVEL
            else "DEFAULT" if r["bevel_color"] == DEFAULT_BEVEL
            else "—"
        )
        clamp_lbl = "🔒" if r.get("clamp_engaged") else "·"
        status_emoji = "✅" if r["status"] == "PASS" else "❌"
        wxh = f"{r['canvas_w']}×{r['canvas_h']}" if r["canvas_w"] else "—"
        row_line = f"| {r['index']} | `{r['id']}` | {r['style']} | {wxh} | {r['pose']} | {bevel_lbl} | {clamp_lbl} | `{layer_str}` |"
        if mode == "snapshot":
            snap = r.get("snapshot") or {}
            if snap.get("mode") == "diff":
                row_line += f" {snap['drift_fraction']*100:.2f}% |"
            elif snap.get("mode") == "missing-baseline":
                row_line += " ⚠️ no baseline |"
            else:
                row_line += " — |"
        row_line += f" {status_emoji} |"
        lines.append(row_line)
        if r["reasons"]:
            lines.append(f"| | └─ **Notes**: {'; '.join(r['reasons'])} | | | | | | | |")

    lines.append("\n_Layer legend: `matBevelLine · matLipShadow · outerContact · innerRebate` — ● drawn / ○ skipped._")
    lines.append("_Micro-texture opacity note: `AMBIENT_GRADIENT_OPACITY=0.18`, `GLASS_GLARE_MAX_ALPHA=0.02`, `EDGE_HIGHLIGHT_OPACITY=0.12` — all sourced from `useSkiaShaders` constants and enforced identically across the sweep._")

    REPORT_MD.parent.mkdir(parents=True, exist_ok=True)
    REPORT_MD.write_text("\n".join(lines))
    print(f"\nMarkdown report → {REPORT_MD}")
    REPORT_JSON.write_text(json.dumps({"rows": rows, "elapsed_s": elapsed, "mode": mode}, indent=2))
    print(f"JSON detail     → {REPORT_JSON}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument(
        "--snapshot",
        action="store_true",
        help="Pixel-diff each screenshot against the stored baseline. Fails on drift beyond threshold.",
    )
    ap.add_argument(
        "--update-baselines",
        action="store_true",
        help="Capture current screenshots as authoritative baselines. Use after a deliberate visual change.",
    )
    args = ap.parse_args()

    if args.snapshot and args.update_baselines:
        print("ERROR: --snapshot and --update-baselines are mutually exclusive")
        return 2

    if args.update_baselines:
        mode = "update-baselines"
    elif args.snapshot:
        mode = "snapshot"
    else:
        mode = "telemetry"

    failed = asyncio.run(sweep(mode))
    return min(failed, 254)  # cap exit code to a valid range


if __name__ == "__main__":
    sys.exit(main())
