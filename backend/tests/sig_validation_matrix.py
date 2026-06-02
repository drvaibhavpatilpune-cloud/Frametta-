"""
Signature Mockups — Phase 1 Validation Matrix.

Runs the PRODUCTION /api/signature-mockups/render endpoint against every
template × artwork-aspect × frame-thickness combination and writes:
    /tmp/sig_matrix/<template>_<aspect>_<thick>.png  (composite output)
    /tmp/sig_matrix.html                              (review gallery)

This is the deterministic foundation evidence requested before any
frontend integration work begins. No AI is involved.

Usage (from container):
    python /app/backend/tests/sig_validation_matrix.py
"""
from __future__ import annotations

import base64
import io
import json
import os
import time
import urllib.request

OUT_DIR = "/tmp/sig_matrix"
BASE = "http://127.0.0.1:8001/api/signature-mockups"

ARTWORKS = {
    "landscape": "https://images.unsplash.com/photo-1469474968028-56623f02e42e?w=1800&q=85",
    "portrait":  "https://images.unsplash.com/photo-1502209524164-acea936639a2?w=1800&q=85",
    "square":    "https://images.unsplash.com/photo-1500382017468-9049fed747ef?w=1800&q=85",
}

# Three frame-weight variants matching the framecraft frame catalogue
# (thin = floater 14mm, medium = museum 24mm, thick = gallery 40mm-ish)
THICKNESSES = {
    "thin":   {"frame_thickness_frac": 0.025, "mat_width_frac": 0.10},
    "medium": {"frame_thickness_frac": 0.045, "mat_width_frac": 0.13},
    "thick":  {"frame_thickness_frac": 0.075, "mat_width_frac": 0.16},
}

FRAME_COLOR = "#1A1817"
MAT_COLOR = "#F2EAD6"


def _http_get(url: str) -> bytes:
    with urllib.request.urlopen(url, timeout=20) as r:
        return r.read()


def _http_post(url: str, payload: dict) -> dict:
    body = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(url, data=body, method="POST",
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read().decode("utf-8"))


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    print("→ Fetching template catalogue from production endpoint…")
    cat = json.loads(_http_get(f"{BASE}/templates").decode("utf-8"))
    templates = cat["templates"]
    print(f"  catalogue: {[t['id'] for t in templates]}")

    print("→ Pre-loading 3 reference artworks (Unsplash)…")
    art_bytes = {k: _http_get(u) for k, u in ARTWORKS.items()}
    # Square artwork must be pre-cropped to 1:1 since the endpoint
    # only does centre-crop; landscape/portrait stay native aspect.
    from PIL import Image
    sq_im = Image.open(io.BytesIO(art_bytes["square"])).convert("RGB")
    side = min(sq_im.size)
    sq_im = sq_im.crop(((sq_im.width - side) // 2, (sq_im.height - side) // 2,
                        (sq_im.width - side) // 2 + side, (sq_im.height - side) // 2 + side))
    buf = io.BytesIO(); sq_im.save(buf, format="JPEG", quality=88)
    art_bytes["square"] = buf.getvalue()

    art_b64 = {k: base64.b64encode(v).decode("ascii") for k, v in art_bytes.items()}

    cells = []
    t_start = time.time()
    for tpl in templates:
        for aspect in ("landscape", "portrait", "square"):
            for thick_key, thick_params in THICKNESSES.items():
                payload = {
                    "template_id": tpl["id"],
                    "photo_base64": art_b64[aspect],
                    "frame_color": FRAME_COLOR,
                    "mat_color": MAT_COLOR,
                    "is_square": aspect == "square",
                    **thick_params,
                }
                t0 = time.time()
                res = _http_post(f"{BASE}/render", payload)
                dt = time.time() - t0
                png = base64.b64decode(res["composite_png_base64"])
                fname = f"{tpl['id']}_{aspect}_{thick_key}.png"
                fpath = os.path.join(OUT_DIR, fname)
                with open(fpath, "wb") as f:
                    f.write(png)
                # Mobile-sized preview for the gallery (keep PNGs small)
                from PIL import Image
                im = Image.open(io.BytesIO(png))
                im.thumbnail((900, 1200))
                thumb_path = os.path.join(OUT_DIR, f"thumb_{fname}")
                im.save(thumb_path, "PNG", optimize=True)
                cells.append({
                    "tpl_id": tpl["id"],
                    "tpl_name": tpl["name"],
                    "isPro": tpl["isPro"],
                    "aspect": aspect,
                    "thick": thick_key,
                    "full": fname,
                    "thumb": f"thumb_{fname}",
                    "size_kb": res["size_bytes"] // 1024,
                    "ms": int(dt * 1000),
                })
                print(f"  ✓ {tpl['id']:<22} {aspect:<9} {thick_key:<6} "
                      f"{res['size_bytes']//1024:>5} kB  {int(dt*1000):>4} ms")

    total = time.time() - t_start
    print(f"\n✓ {len(cells)} composites generated in {total:.1f}s")
    print(f"  output dir: {OUT_DIR}")

    # Render the review gallery
    html_path = "/tmp/sig_matrix.html"
    with open(html_path, "w") as f:
        f.write(_render_html(cells))
    print(f"  gallery:    {html_path}")
    return cells


def _render_html(cells):
    by_tpl = {}
    for c in cells:
        by_tpl.setdefault((c["tpl_id"], c["tpl_name"], c["isPro"]), []).append(c)

    sections = []
    for (tpl_id, tpl_name, is_pro), items in by_tpl.items():
        tier_badge = ('<span style="background:#1a1817;color:#f5efe2;padding:3px 8px;'
                      'border-radius:3px;font-size:11px;letter-spacing:0.1em;">PRO</span>'
                      if is_pro else
                      '<span style="background:#e8e2d0;color:#1a1817;padding:3px 8px;'
                      'border-radius:3px;font-size:11px;letter-spacing:0.1em;">FREE</span>')
        rows = {}
        for it in items:
            rows.setdefault(it["aspect"], {})[it["thick"]] = it

        rows_html = ""
        for aspect in ("landscape", "portrait", "square"):
            row = rows.get(aspect, {})
            cells_html = ""
            for thick in ("thin", "medium", "thick"):
                it = row.get(thick)
                if not it:
                    cells_html += '<td></td>'
                    continue
                cells_html += (
                    f'<td style="padding:8px;text-align:center;vertical-align:top;">'
                    f'<img src="sig_matrix/{it["thumb"]}" '
                    f'style="max-width:280px;max-height:360px;display:block;margin:0 auto;'
                    f'box-shadow:0 6px 24px rgba(0,0,0,0.18);border-radius:2px;" />'
                    f'<div style="font:10px/1.5 ui-monospace,monospace;color:#5a5550;'
                    f'margin-top:8px;letter-spacing:0.08em;">{it["size_kb"]} kB · {it["ms"]} ms · '
                    f'<a href="sig_matrix/{it["full"]}" style="color:#5a5550;text-decoration:underline;">full</a></div>'
                    f'</td>'
                )
            rows_html += (
                f'<tr><th style="text-align:left;padding:8px;font:12px/1.4 system-ui;'
                f'color:#5a5550;letter-spacing:0.14em;text-transform:uppercase;">{aspect}</th>'
                f'{cells_html}</tr>'
            )

        sections.append(f"""
        <section style="margin-bottom:80px;">
          <header style="display:flex;align-items:baseline;gap:14px;border-bottom:1px solid #d9d2c2;
                         padding-bottom:14px;margin-bottom:24px;">
            <h2 style="font:300 28px/1 'Cormorant Garamond',serif;color:#1a1817;margin:0;">{tpl_name}</h2>
            {tier_badge}
            <code style="font:11px/1 ui-monospace,monospace;color:#8a857d;">{tpl_id}</code>
          </header>
          <table style="border-collapse:collapse;width:100%;">
            <thead>
              <tr>
                <th></th>
                <th style="font:12px/1.4 system-ui;color:#5a5550;letter-spacing:0.14em;
                          text-transform:uppercase;text-align:center;padding:8px;">Thin frame · 2.5%</th>
                <th style="font:12px/1.4 system-ui;color:#5a5550;letter-spacing:0.14em;
                          text-transform:uppercase;text-align:center;padding:8px;">Medium · 4.5%</th>
                <th style="font:12px/1.4 system-ui;color:#5a5550;letter-spacing:0.14em;
                          text-transform:uppercase;text-align:center;padding:8px;">Thick · 7.5%</th>
              </tr>
            </thead>
            <tbody>{rows_html}</tbody>
          </table>
        </section>
        """)

    return f"""<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Signature Mockups · Validation Matrix</title>
<link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@300&display=swap" rel="stylesheet">
<style>body{{margin:0;padding:48px 40px;background:#faf7f1;font-family:system-ui;color:#1a1817;}}</style>
</head><body>
<header style="margin-bottom:48px;">
  <h1 style="font:300 44px/1 'Cormorant Garamond',serif;margin:0 0 8px;">Signature Mockups</h1>
  <p style="font:12px/1.6 system-ui;color:#5a5550;letter-spacing:0.14em;text-transform:uppercase;margin:0;">
    Phase 1 validation · 4 templates × 3 artwork aspects × 3 frame thicknesses = {len(cells)} composites
  </p>
  <p style="font:13px/1.6 system-ui;color:#5a5550;max-width:60ch;margin:24px 0 0;">
    Every composite was rendered through the live <code>/api/signature-mockups/render</code> endpoint
    in the running FastAPI process — these are exactly what the production frontend will receive.
    No generative AI is involved at any stage. Click any composite for full resolution.
  </p>
</header>
{''.join(sections)}
</body></html>"""


if __name__ == "__main__":
    main()
