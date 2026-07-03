"""
batch_export.py — Mockup ZIP packaging endpoint.

Sprint 2026-07-03 feature. Exposes `POST /api/export/batch` which
accepts an array of per-template mockup images (base64 canvas
captures) and returns a single `application/zip` stream containing
one JPEG per template, ready for the client to save.

MVP contract: the client is responsible for rendering each mockup
locally (via Skia) and sending the captured JPEG bytes. The backend
does NOT re-render server-side; its role is strictly to package.

Layout of the returned archive:
    mockup-collection-<yyyymmdd-hhmmss>.zip
      ├── brutalist-dark-gallery.jpg
      ├── gallery-spotlight-gold-frame.jpg
      ├── japandi-platform-bedroom.jpg
      └── _manifest.json      ← human-readable index of what's inside

Design notes:
  • Stream through `BytesIO` — no disk touch, safe on read-only
    containers.
  • `zipfile.ZIP_DEFLATED` compression — modest CPU cost for
    30-60% payload reduction on JPEGs already compressed by the
    client (mostly EXIF + headers savings).
  • Per-item validation runs BEFORE we start writing the archive —
    a single malformed base64 short-circuits with 422 instead of
    delivering a half-written zip.
"""
from __future__ import annotations

import base64
import io
import json
import logging
import uuid
import zipfile
from datetime import datetime, timezone
from typing import List

from fastapi import APIRouter, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field

from pdf_export import _strip_data_url

router = APIRouter(prefix="/api/export", tags=["export"])
logger = logging.getLogger("batch_export")


class BatchMockupItem(BaseModel):
    """One entry in the batch export payload."""

    template_id: str = Field(..., min_length=1, max_length=120)
    template_name: str = Field(..., min_length=1, max_length=160)
    canvas_image_base64: str = Field(
        ...,
        min_length=64,
        description="Data URL or raw base64 of the captured mockup JPEG/PNG.",
    )


class BatchExportRequest(BaseModel):
    """Envelope wrapping the array of per-template mockups."""

    items: List[BatchMockupItem] = Field(
        ...,
        min_length=1,
        max_length=25,
        description="1–25 mockup captures. 25 mirrors the client-side batch cap.",
    )


def _safe_slug(s: str) -> str:
    """Filesystem-safe filename base — lowercase, alphanumerics + dash."""
    out = "".join(c if c.isalnum() or c in "-_" else "-" for c in s.lower()).strip("-")
    return out or "untitled"


@router.post("/batch")
async def export_batch(req: BatchExportRequest) -> Response:
    """Package the caller's per-template mockups into a single ZIP."""
    request_id = uuid.uuid4().hex[:12]
    logger.info(
        "[batch_export] %s — received (%d items)", request_id, len(req.items)
    )

    # Pre-validate every base64 payload BEFORE opening the zip stream
    # so a single bad item fails fast with 422 instead of a corrupted
    # partial archive delivered to the client.
    decoded: list[tuple[str, str, bytes]] = []  # (id, name, jpeg_bytes)
    for idx, item in enumerate(req.items):
        try:
            payload = base64.b64decode(_strip_data_url(item.canvas_image_base64), validate=True)
        except Exception as e:
            raise HTTPException(
                422,
                f"items[{idx}] ({item.template_id}) canvas_image_base64 decode failed: {e}",
            ) from e
        if len(payload) < 128:
            raise HTTPException(
                422,
                f"items[{idx}] ({item.template_id}) canvas_image_base64 too small ({len(payload)} bytes)",
            )
        decoded.append((item.template_id, item.template_name, payload))

    # Compose the archive in-memory.
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for template_id, template_name, jpeg in decoded:
            arcname = f"{_safe_slug(template_id)}.jpg"
            zf.writestr(arcname, jpeg)
        # Human-readable index — useful for framing shops handed the
        # archive so they can see which template is which without
        # opening each JPEG.
        manifest = {
            "request_id": request_id,
            "generated_at": datetime.now(timezone.utc).isoformat(),
            "item_count": len(decoded),
            "items": [
                {
                    "template_id": tid,
                    "template_name": tname,
                    "filename": f"{_safe_slug(tid)}.jpg",
                }
                for (tid, tname, _payload) in decoded
            ],
        }
        zf.writestr("_manifest.json", json.dumps(manifest, indent=2))

    payload = buffer.getvalue()
    buffer.close()
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    filename = f"mockup-collection-{stamp}.zip"

    logger.info(
        "[batch_export] %s — packaged %d items → %d bytes",
        request_id,
        len(decoded),
        len(payload),
    )
    return Response(
        content=payload,
        media_type="application/zip",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "X-Request-ID": request_id,
            "X-Item-Count": str(len(decoded)),
        },
    )
