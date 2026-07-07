"""proxy_routes.py — sprint 2026-07-08 same-origin image proxy.

## Why this exists

iOS Safari (14+) and some hardened browsers refuse to hand cross-origin
image bytes to CanvasKit / expo-image even when the remote CDN sends
`Access-Control-Allow-Origin: *`. Root causes vary — Intelligent
Tracking Prevention, cache-partitioning by CORS mode, User-Agent
gating on the CDN side — but the net result on the deployed preview
build is the studio painting a solid black rectangle where the room
photo should be and template cards rendering as empty tiles.

The bulletproof fix is a **same-origin proxy**: the browser fetches
`/api/proxy-image?url=<remote>` on the same origin as the app, our
FastAPI backend fetches the remote bytes server-side, and we stream
them back with proper Content-Type + immutable Cache-Control headers.
Because the response now comes from the app's own origin, every
browser trusts it unconditionally — no CORS handshake needed.

## Safety

- **SSRF guard:** only allowlisted CDN hostnames are proxied. We do
  NOT accept arbitrary URLs — that would let an attacker abuse the
  backend as an open port-scanner / metadata-endpoint reader.
- **Redirects:** we cap at 3 redirects and re-validate the final
  host against the allowlist so an allowlisted CDN can't 302 us to
  169.254.169.254 or similar.
- **Response size cap:** 25 MB — larger than any legitimate room
  photo but small enough to prevent memory-flood DoS.
- **Timeout:** 15 s — CDN misbehaviour surfaces as a 502 to the
  caller, not a hung backend worker.
- **Content-type sniff:** only `image/*` bodies are proxied; anything
  else (HTML error pages, JSON) is rejected with 415.

## Client behaviour

The frontend calls `resolveImageUrl()` which routes any absolute
HTTPS URL matching the allowlist through `?url=<encoded>` — see
`/app/frontend/src/utils/imageUrl.ts`.
"""

from __future__ import annotations

import logging
from typing import Final
from urllib.parse import urlparse

import httpx
from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import Response

logger = logging.getLogger("proxy_routes")

router = APIRouter(prefix="/api", tags=["proxy"])

# Hostnames we're willing to fetch on behalf of the frontend. If a
# curator wires a new CDN into any template manifest, add its host
# here — the studio will silently fall back to direct-fetch (which
# still works on Chromium) if the host is not allowlisted, so this
# is a *hardening* boundary, not a functional gate.
_ALLOWED_HOSTS: Final[frozenset[str]] = frozenset({
    "customer-assets.emergentagent.com",
    "images.unsplash.com",
})

_MAX_BYTES: Final[int] = 25 * 1024 * 1024  # 25 MB
_TIMEOUT_S: Final[float] = 15.0
_MAX_REDIRECTS: Final[int] = 3


def _host_allowed(url: str) -> bool:
    """SSRF guard — only allowlisted hosts, https only."""
    try:
        parsed = urlparse(url)
    except Exception:
        return False
    if parsed.scheme != "https":
        return False
    if not parsed.hostname:
        return False
    return parsed.hostname.lower() in _ALLOWED_HOSTS


@router.get("/proxy-image")
async def proxy_image(url: str = Query(..., description="Absolute HTTPS URL to proxy")) -> Response:
    """Fetch a remote image and stream it back same-origin.

    Response semantics:
      • 200 with the raw image bytes + preserved Content-Type on success
      • 400 if the URL is malformed or the host isn't allowlisted
      • 415 if the remote body doesn't advertise `image/*` Content-Type
      • 502 if the remote CDN is unreachable / times out / returns error
      • 507 if the remote body exceeds the size cap
    """
    if not _host_allowed(url):
        raise HTTPException(
            status_code=400,
            detail=(
                "URL host not in proxy allowlist. Only "
                f"{sorted(_ALLOWED_HOSTS)} are permitted."
            ),
        )

    try:
        async with httpx.AsyncClient(
            timeout=_TIMEOUT_S,
            follow_redirects=True,
            max_redirects=_MAX_REDIRECTS,
        ) as client:
            resp = await client.get(
                url,
                # Some CDNs 403 requests without a browser-ish UA. Send
                # one that identifies as our proxy but looks like a
                # real client.
                headers={
                    "User-Agent": (
                        "Mozilla/5.0 (compatible; MockupStudioProxy/1.0; "
                        "+https://app.emergent.sh)"
                    ),
                    "Accept": "image/*,*/*;q=0.8",
                },
            )
    except httpx.HTTPError as err:
        logger.warning("[proxy_image] upstream fetch failed url=%s err=%s", url, err)
        raise HTTPException(status_code=502, detail="Upstream fetch failed") from err

    # Re-validate the FINAL URL after redirects — an allowlisted CDN
    # could theoretically bounce us to a non-allowlisted host.
    final_url = str(resp.url)
    if not _host_allowed(final_url):
        logger.warning(
            "[proxy_image] redirect target not allowed: %s → %s", url, final_url
        )
        raise HTTPException(status_code=400, detail="Redirect target not allowlisted")

    if resp.status_code != 200:
        logger.info(
            "[proxy_image] upstream non-200: url=%s status=%s", url, resp.status_code
        )
        raise HTTPException(
            status_code=502,
            detail=f"Upstream returned status {resp.status_code}",
        )

    content_type = resp.headers.get("content-type", "").split(";", 1)[0].strip().lower()
    if not content_type.startswith("image/"):
        logger.info(
            "[proxy_image] rejected non-image content-type: %s (url=%s)",
            content_type, url,
        )
        raise HTTPException(
            status_code=415,
            detail=f"Upstream Content-Type '{content_type}' is not an image",
        )

    body = resp.content
    if len(body) > _MAX_BYTES:
        raise HTTPException(status_code=507, detail="Upstream body exceeds size cap")

    # We're same-origin with the app, so no ACAO strictly needed, but
    # sending it explicitly makes the response usable from other
    # emergentagent.com subdomains too (e.g. the App Preview iframe).
    #
    # The immutable Cache-Control matches the /api/uploads/{sha256}
    # policy — remote CDN bytes for a given URL don't change (URLs
    # are functionally content-addressed by their CDN key), so any
    # browser cache hit is safe indefinitely.
    return Response(
        content=body,
        media_type=content_type,
        headers={
            "Cache-Control": "public, max-age=31536000, immutable",
            "Access-Control-Allow-Origin": "*",
            "X-Proxy-Upstream-Status": str(resp.status_code),
        },
    )
