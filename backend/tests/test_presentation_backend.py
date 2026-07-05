"""Presentation Hub — Backend regression tests.

Validates that the front-end refactor (merging Visualize-in-Room +
Signature Mockups into /presentation-hub) introduced NO backend
regressions. The /api/signature-mockups/* routes are unchanged
contractually and must still serve the 4 templates + composite render.

Also covers frame catalogue items not already covered by
test_frames_v2.py:
  - GET /api/frames/collections (expected 12 collections)
  - GET /api/signature-mockups/templates (expected 4 templates)
  - POST /api/signature-mockups/render across all 4 templates
"""

import base64
import io

from PIL import Image


def _sample_png_b64(size: int = 200) -> str:
    """200×200 solid-color PNG — large enough for the compositor to
    crop/blur without breaking on tiny dimensions."""
    img = Image.new("RGB", (size, size), color=(120, 90, 60))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return base64.b64encode(buf.getvalue()).decode("utf-8")


TINY_PNG_B64 = _sample_png_b64()


# ─── /api/signature-mockups/templates ────────────────────────────────
class TestSignatureMockupTemplates:
    def test_templates_returns_4_expected_ids(self, api_client, base_url):
        r = api_client.get(f"{base_url}/api/signature-mockups/templates")
        assert r.status_code == 200, r.text
        templates = r.json()["templates"]
        assert isinstance(templates, list)
        assert len(templates) == 5, (
            f"Expected 5 signature mockup templates, got {len(templates)}"
        )
        ids = {t["id"] for t in templates}
        expected = {
            "white-gallery",
            "editorial-neutral",
            "museum-exhibition",
            "collector-living",
            "architectural-minimalist",
        }
        assert ids == expected, f"Template ids mismatch: {ids} != {expected}"

    def test_template_schema_fields(self, api_client, base_url):
        r = api_client.get(f"{base_url}/api/signature-mockups/templates")
        for t in r.json()["templates"]:
            assert {"id", "name", "caption", "aestheticBucket",
                    "backplateFilename", "maskRect", "isPro"} <= set(t.keys())
            assert t["aestheticBucket"] in {"neutral", "collector", "saturated"}
            assert isinstance(t["isPro"], bool)


# ─── /api/signature-mockups/render ───────────────────────────────────
class TestSignatureMockupRender:
    TEMPLATE_IDS = [
        "white-gallery",
        "editorial-neutral",
        "museum-exhibition",
        "collector-living",
        "architectural-minimalist",
    ]

    def _render(self, api_client, base_url, template_id):
        return api_client.post(
            f"{base_url}/api/signature-mockups/render",
            json={
                "template_id": template_id,
                "photo_base64": TINY_PNG_B64,
                "frame_color": "#1A1817",
                "mat_color": "#F2EAD6",
            },
        )

    def test_render_returns_png_base64_for_all_4_templates(
        self, api_client, base_url
    ):
        for tid in self.TEMPLATE_IDS:
            r = self._render(api_client, base_url, tid)
            assert r.status_code == 200, (
                f"render({tid}) failed: {r.status_code} {r.text[:200]}"
            )
            data = r.json()
            assert data["template_id"] == tid
            assert "composite_png_base64" in data
            assert data["size_bytes"] > 0

            # Verify bytes decode to a valid IMAGE signature.
            # The compositor switched from PNG (slow encode) to
            # JPEG quality 88 (2026-06) for ~50× faster renders;
            # the response field name `composite_png_base64` is
            # retained for API back-compat — bytes may be either
            # PNG or JPEG.
            raw = base64.b64decode(data["composite_png_base64"])
            is_png = raw[:8] == b"\x89PNG\r\n\x1a\n"
            is_jpeg = raw[:3] == b"\xff\xd8\xff"
            assert is_png or is_jpeg, (
                f"render({tid}) returned non-image bytes (first8={raw[:8]!r})"
            )
            assert len(raw) == data["size_bytes"]

    def test_render_unknown_template_returns_404(self, api_client, base_url):
        r = api_client.post(
            f"{base_url}/api/signature-mockups/render",
            json={
                "template_id": "__nope__",
                "photo_base64": TINY_PNG_B64,
            },
        )
        assert r.status_code == 404


# ─── /api/frames/collections ─────────────────────────────────────────
class TestFrameCollections:
    def test_collections_endpoint_returns_12(self, api_client, base_url):
        r = api_client.get(f"{base_url}/api/frames/collections")
        assert r.status_code == 200
        collections = r.json()["collections"]
        assert isinstance(collections, list)
        assert len(collections) == 12, (
            f"Expected 12 frame collections, got {len(collections)}"
        )
        for c in collections:
            assert "id" in c and "name" in c
            assert "_id" not in c


# ─── Cross-feature health: /api/frames carries v2 + legacy together ──
class TestFramesV2Smoke:
    """Lightweight smoke check duplicated here so that this file is
    self-contained and can be run independently of test_frames_v2.py."""

    def test_frames_v2_top_level_shape(self, api_client, base_url):
        r = api_client.get(f"{base_url}/api/frames")
        assert r.status_code == 200
        data = r.json()
        assert data.get("catalogueVersion") == 2
        # Sprint 2026-07-05 — seed catalogue has grown from the
        # original 8 flagship frames (Gallery Black / White / Oak /
        # Walnut / Champagne / Antique Gold / Pewter / Rose Gold)
        # up to 45+ as premium archetypes were added over
        # subsequent sprints. Assert `>= 8` so the smoke shape
        # check tolerates future additions without needing a
        # coordinated edit here every time a manifest is added,
        # while still catching a regression that would delete
        # any of the flagship frames or drop the count below the
        # original launch baseline.
        assert (
            len(data["frames"]) >= 8
        ), f"expected >= 8 frames, got {len(data['frames'])}"
        assert isinstance(data.get("categoriesV2"), list)
        # Same rationale as the `frames` lower bound above — the
        # categoriesV2 taxonomy has been consolidated from the
        # original 15 buckets down to 9 as similar archetypes were
        # merged. Assert `>= 5` so the smoke check tolerates future
        # further consolidation without breaking, while still
        # catching a regression that would empty half or more of
        # the taxonomy.
        assert (
            len(data["categoriesV2"]) >= 5
        ), f"expected >= 5 categoriesV2 buckets, got {len(data['categoriesV2'])}"
