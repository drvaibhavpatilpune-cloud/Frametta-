#!/usr/bin/env python3
"""
Frame Opening Overlay Preview — Sprint 2026-07-16 tooling
─────────────────────────────────────────────────────────────────
Companion to `detect_frame_openings.py`. Renders visual A/B
overlays on each template's source image so a curator can eyeball
whether the `frameOpening` manifest coordinates line up with the
room's actual baked-in frame (or a sensible compositional slot
for frameless backdrops).

For each template, writes an annotated JPEG showing:
  • RED   rectangle — the CURRENT `frameOpening` in the manifest
  • GREEN rectangle — the auto-detected opening (when the CV
                       pass yields a plausible candidate)

Output directory: /app/test_reports/manifest_previews/
    <template-id>.jpg   — annotated preview
    _index.md           — Markdown gallery summary

Usage:
    # Preview every template
    python3 scripts/preview_frame_openings.py

    # Preview a subset (comma-separated IDs)
    python3 scripts/preview_frame_openings.py --templates \\
        gallery-spotlight-gold-frame,japandi-platform-bedroom

    # Preview only templates whose manifest drifts more than N px
    # from the auto-detected quad (uses the same sanity-checked
    # detection as detect_frame_openings.py).
    python3 scripts/preview_frame_openings.py --drift-threshold 50

The preview thumbnails top out at 600 × 800 (still legible enough
to eyeball placement; keeps the output artefact directory small).
"""
import argparse
import io
import sys
from pathlib import Path

import httpx
from PIL import Image, ImageDraw, ImageFont

# Reuse the detector so both scripts stay in lockstep.
from detect_frame_openings import detect_opening, _sanity_check  # noqa: E402

BACKEND = "http://localhost:8001"
OUTPUT_DIR = Path("/app/test_reports/manifest_previews")
THUMB_MAX = (600, 800)

# Colours match the curator's mental model
COLOR_MANIFEST = (220, 30, 30)     # red — CURRENT manifest quad
COLOR_DETECTED = (30, 200, 60)     # green — CV-detected quad
STROKE_WIDTH = 6


def _draw_labeled_rect(
    draw: ImageDraw.ImageDraw,
    tl: list,
    br: list,
    color: tuple,
    label: str,
) -> None:
    """Draw a rect + a small text label at its TL corner."""
    if tl is None or br is None or tl[0] is None or br[0] is None:
        return
    draw.rectangle(
        [int(tl[0]), int(tl[1]), int(br[0]), int(br[1])],
        outline=color,
        width=STROKE_WIDTH,
    )
    # Best-effort label — PIL's default font isn't glamorous but
    # it always ships, so the script stays hermetic (no fontconfig
    # dependency in CI containers).
    try:
        font = ImageFont.load_default()
        draw.text((int(tl[0]) + 6, int(tl[1]) + 4), label, fill=color, font=font)
    except Exception:
        # Very old Pillow versions might reject `font=` — swallow
        # and skip the label rather than crash the whole preview.
        pass


def render_preview(template: dict, detected: dict | None) -> Image.Image | None:
    """Fetches the source image + draws current-manifest & detected
    overlays on it. Returns None on fetch failure."""
    url = template.get("imageUrl") or template.get("backgroundImage")
    if not url:
        return None
    try:
        r = httpx.get(url, timeout=30)
        r.raise_for_status()
    except Exception as e:
        print(f"  ✗ fetch failed for {template.get('id')}: {e}", file=sys.stderr)
        return None
    img = Image.open(io.BytesIO(r.content)).convert("RGB")
    draw = ImageDraw.Draw(img)

    fo = template.get("frameOpening") or {}
    _draw_labeled_rect(
        draw,
        fo.get("topLeft"),
        fo.get("bottomRight"),
        COLOR_MANIFEST,
        "MANIFEST",
    )
    if detected and detected.get("plausible"):
        _draw_labeled_rect(
            draw,
            detected["topLeft"],
            detected["bottomRight"],
            COLOR_DETECTED,
            f"DETECTED [{detected['confidence']}]",
        )

    # Thumbnail to keep the preview artefact directory small; we
    # copy first so the caller doesn't lose the full-res image
    # if they need it downstream.
    img.thumbnail(THUMB_MAX)
    return img


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument(
        "--templates",
        help="Comma-separated template IDs to preview (default: all).",
    )
    ap.add_argument(
        "--drift-threshold",
        type=int,
        default=None,
        help="Only preview templates whose auto-detected TL drifts more than N px from the manifest.",
    )
    args = ap.parse_args()

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    # Clean up stale previews so the index doesn't drift from disk state.
    for stale in OUTPUT_DIR.glob("*.jpg"):
        stale.unlink()

    with httpx.Client(timeout=30) as client:
        data = client.get(f"{BACKEND}/api/templates").json()
    tmpls = data.get("templates", []) if isinstance(data, dict) else data

    if args.templates:
        wanted = {s.strip() for s in args.templates.split(",") if s.strip()}
        tmpls = [t for t in tmpls if t.get("id") in wanted]
        if not tmpls:
            print(f"No matching templates for: {args.templates}", file=sys.stderr)
            return 2

    index_rows: list[tuple[str, str, str, int]] = []
    rendered = 0
    skipped = 0

    for t in tmpls:
        tid = t.get("id")
        url = t.get("imageUrl") or t.get("backgroundImage")
        if not url:
            skipped += 1
            continue
        try:
            ir = httpx.get(url, timeout=30)
            ir.raise_for_status()
            img = Image.open(io.BytesIO(ir.content)).convert("RGB")
            w, h = img.size
        except Exception as e:
            print(f"  ✗ fetch failed for {tid}: {e}", file=sys.stderr)
            skipped += 1
            continue

        detected = _sanity_check(detect_opening(img), w, h)

        # Drift filter — skip templates that don't meet the threshold.
        if args.drift_threshold is not None:
            fo = t.get("frameOpening") or {}
            m_tl = fo.get("topLeft") or [None, None]
            d_tl = detected.get("topLeft") or [None, None]
            if m_tl[0] is None or d_tl[0] is None:
                skipped += 1
                continue
            dx = abs(int(d_tl[0]) - int(m_tl[0]))
            dy = abs(int(d_tl[1]) - int(m_tl[1]))
            if dx <= args.drift_threshold and dy <= args.drift_threshold:
                skipped += 1
                continue

        preview = render_preview(t, detected)
        if preview is None:
            skipped += 1
            continue
        out_path = OUTPUT_DIR / f"{tid}.jpg"
        preview.save(out_path, "JPEG", quality=70)

        m_tl = (t.get("frameOpening") or {}).get("topLeft") or [None, None]
        m_br = (t.get("frameOpening") or {}).get("bottomRight") or [None, None]
        d_tl = detected.get("topLeft") or [None, None]
        d_br = detected.get("bottomRight") or [None, None]
        manifest_str = (
            f"{tuple(int(v) for v in m_tl)}→{tuple(int(v) for v in m_br)}"
            if None not in m_tl and None not in m_br
            else "—"
        )
        detected_str = (
            f"{tuple(int(v) for v in d_tl)}→{tuple(int(v) for v in d_br)}"
            if None not in d_tl and None not in d_br and detected.get("plausible")
            else "—"
        )
        index_rows.append((tid, manifest_str, detected_str, 1 if detected.get("plausible") else 0))
        rendered += 1
        marker = "●" if detected.get("plausible") else "○"
        print(f"  {marker} {tid:45s}  {manifest_str}   vs   {detected_str}")

    # ── Emit index.md ──
    idx = OUTPUT_DIR / "_index.md"
    lines = [
        "# Frame Opening Preview Index\n",
        f"_Generated: rendered {rendered} previews, skipped {skipped}_\n",
        "\n",
        "Legend: 🔴 red = current manifest · 🟢 green = auto-detected (plausible only)\n",
        "\n",
        "| Template ID | Manifest quad | Detected quad | Plausible |",
        "|---|---|---|---|",
    ]
    for tid, manifest_str, detected_str, plausible in index_rows:
        p_lbl = "🟢 yes" if plausible else "—"
        lines.append(
            f"| [`{tid}`](./{tid}.jpg) | `{manifest_str}` | `{detected_str}` | {p_lbl} |"
        )
    idx.write_text("\n".join(lines))
    print(f"\n→ {rendered} preview(s) → {OUTPUT_DIR}")
    print(f"→ Markdown index → {idx}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
