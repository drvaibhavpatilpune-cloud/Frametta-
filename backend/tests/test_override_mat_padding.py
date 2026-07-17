"""Sprint 2026-07-16-g — HARD MANIFEST OVERRIDE backend contract tests.

Validates that:
  * GET /api/templates returns 30 items and EVERY item includes the
    `overrideMatPadding` field (defaults to null/None).
  * `gallery-spotlight-gold-frame` still exposes paddingRatio
    [0.08, 0.08, 0.10, 0.08] AND overrideMatPadding == null.
  * `japandi-platform-bedroom` still exposes paddingRatio
    [0.09, 0.06, 0.09, 0.06] AND overrideMatPadding == null.
  * Pydantic model MockupTemplate ACCEPTS a manifest with
    `overrideMatPadding: 0.12` (validates within 0..0.49).
  * Pydantic model REJECTS a manifest with `overrideMatPadding: 0.75`
    (out of range) — validation error, not a crash.
  * Pydantic model REJECTS a manifest with `overrideMatPadding: -0.05`
    (negative) — validation error, not a crash.
  * `overrideMatPadding: 0.0` and `overrideMatPadding: 0.49` (edge
    values) are accepted.
  * Backend template listing preserves sortWeight ordering and all
    previously-tested fields.
  * No 500s on /api/templates or /api/templates/{id} endpoints.
"""
from __future__ import annotations

import os
import sys
from pathlib import Path
from typing import Any, Dict, List

import pytest
import requests

# Provide backend package on path for direct Pydantic model imports.
_BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(_BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(_BACKEND_DIR))

from pydantic import ValidationError  # noqa: E402
from templates_routes import MockupTemplate  # noqa: E402


BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "").rstrip("/")
if not BASE_URL:
    BASE_URL = "https://luxury-frame-2.preview.emergentagent.com"

TEMPLATES_URL = f"{BASE_URL}/api/templates"


# ─── Shared helpers ─────────────────────────────────────────────
_FRAME_OPENING_STUB: Dict[str, List[float]] = {
    "topLeft":     [100.0, 100.0],
    "topRight":    [900.0, 100.0],
    "bottomRight": [900.0, 900.0],
    "bottomLeft":  [100.0, 900.0],
}


def _minimal_manifest(**overrides: Any) -> Dict[str, Any]:
    base = {
        "id": "TEST_override_mat_padding_tpl",
        "name": "TEST Override Mat Padding Template",
        "style": "modern",
        "imageUrl": "https://example.com/x.jpg",
        "imageWidth": 1000,
        "imageHeight": 1000,
        "frameOpening": _FRAME_OPENING_STUB,
    }
    base.update(overrides)
    return base


# ─── Fixtures ───────────────────────────────────────────────────
@pytest.fixture(scope="module")
def api_client() -> requests.Session:
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


@pytest.fixture(scope="module")
def templates_payload(api_client: requests.Session) -> Dict[str, Any]:
    r = api_client.get(TEMPLATES_URL, timeout=30)
    assert r.status_code == 200, (
        f"GET {TEMPLATES_URL} → {r.status_code}: {r.text[:400]}"
    )
    payload = r.json()
    assert isinstance(payload, dict)
    assert "templates" in payload and "total" in payload
    return payload


@pytest.fixture(scope="module")
def templates_list(
    templates_payload: Dict[str, Any],
) -> List[Dict[str, Any]]:
    return templates_payload["templates"]


# ─── Catalogue basics (regression sanity) ───────────────────────
class TestCatalogueBasics:
    def test_total_is_30(self, templates_payload):
        assert templates_payload["total"] == 30
        assert len(templates_payload["templates"]) == 30

    def test_no_mongo_object_id_leak(self, templates_list):
        for t in templates_list:
            assert "_id" not in t, f"MongoDB _id leaked on {t.get('id')}"

    def test_sort_weight_ascending(self, templates_list):
        weights = [t.get("sortWeight", 100) for t in templates_list]
        assert weights == sorted(weights), (
            f"sortWeight ordering broken: {weights}"
        )

    def test_required_legacy_fields_preserved(self, templates_list):
        required = [
            "id", "name", "style", "imageUrl", "imageWidth",
            "imageHeight", "frameOpening", "isFreemium", "isPremium",
            "category", "paddingRatio",
        ]
        for t in templates_list:
            missing = [f for f in required if f not in t]
            assert not missing, f"{t.get('id')} missing fields: {missing}"
            # matColorRecommended must be serialized (nullable ok)
            assert "matColorRecommended" in t


# ─── overrideMatPadding wire contract ───────────────────────────
class TestOverrideMatPaddingWire:
    def test_every_template_exposes_override_field(self, templates_list):
        """Field must serialize on every item (nullable is fine)."""
        for t in templates_list:
            assert "overrideMatPadding" in t, (
                f"overrideMatPadding key MISSING on template {t['id']}"
            )

    def test_default_is_null_on_untouched_manifests(self, templates_list):
        """None of the 30 seeded manifests set overrideMatPadding today
        (per user directive — dynamic engine is still active)."""
        set_ones = [
            (t["id"], t["overrideMatPadding"])
            for t in templates_list
            if t.get("overrideMatPadding") is not None
        ]
        assert not set_ones, (
            f"Unexpected non-null overrideMatPadding on: {set_ones}"
        )

    def test_override_field_type_when_set(self, templates_list):
        """Where non-null it must be a float in [0.0, 0.49]."""
        for t in templates_list:
            v = t.get("overrideMatPadding")
            if v is None:
                continue
            assert isinstance(v, (int, float)), (
                f"{t['id']}.overrideMatPadding not numeric: {v!r}"
            )
            assert 0.0 <= float(v) <= 0.49, (
                f"{t['id']}.overrideMatPadding out of range: {v}"
            )


# ─── Targeted per-template contracts ────────────────────────────
class TestTargetedTemplates:
    @pytest.mark.parametrize(
        "template_id,expected_padding",
        [
            ("gallery-spotlight-gold-frame", [0.08, 0.08, 0.10, 0.08]),
            ("japandi-platform-bedroom",     [0.09, 0.06, 0.09, 0.06]),
        ],
    )
    def test_padding_and_override_null(
        self, api_client, template_id, expected_padding
    ):
        r = api_client.get(f"{TEMPLATES_URL}/{template_id}", timeout=30)
        assert r.status_code == 200, (
            f"GET {template_id} → {r.status_code}: {r.text[:300]}"
        )
        doc = r.json()
        assert doc["id"] == template_id

        # paddingRatio unchanged
        assert "paddingRatio" in doc
        actual = doc["paddingRatio"]
        assert actual is not None
        assert len(actual) == 4
        for i, (a, e) in enumerate(zip(actual, expected_padding)):
            assert abs(a - e) < 1e-6, (
                f"{template_id}.paddingRatio[{i}]={a}, want {e}"
            )

        # overrideMatPadding preserved as null (backwards compat)
        assert "overrideMatPadding" in doc, (
            f"overrideMatPadding key missing on {template_id}"
        )
        assert doc["overrideMatPadding"] is None, (
            f"{template_id}.overrideMatPadding expected null, "
            f"got {doc['overrideMatPadding']!r}"
        )

        # Legacy required fields preserved
        for f in (
            "id", "name", "style", "imageUrl", "imageWidth",
            "imageHeight", "frameOpening", "isFreemium", "isPremium",
            "category", "sortWeight",
        ):
            assert f in doc, f"{template_id} regression: missing '{f}'"


# ─── Pydantic validation of overrideMatPadding ──────────────────
class TestPydanticValidation:
    def test_accepts_in_range_0_12(self):
        tpl = MockupTemplate(**_minimal_manifest(overrideMatPadding=0.12))
        assert tpl.overrideMatPadding == pytest.approx(0.12)

    def test_accepts_edge_zero(self):
        tpl = MockupTemplate(**_minimal_manifest(overrideMatPadding=0.0))
        assert tpl.overrideMatPadding == 0.0

    def test_accepts_edge_upper_bound_0_49(self):
        tpl = MockupTemplate(**_minimal_manifest(overrideMatPadding=0.49))
        assert tpl.overrideMatPadding == pytest.approx(0.49)

    def test_omitted_defaults_to_none(self):
        tpl = MockupTemplate(**_minimal_manifest())
        assert tpl.overrideMatPadding is None

    def test_null_explicit_ok(self):
        tpl = MockupTemplate(**_minimal_manifest(overrideMatPadding=None))
        assert tpl.overrideMatPadding is None

    def test_rejects_out_of_range_high_0_75(self):
        with pytest.raises(ValidationError) as excinfo:
            MockupTemplate(**_minimal_manifest(overrideMatPadding=0.75))
        # Should mention the offending field
        assert "overrideMatPadding" in str(excinfo.value)

    def test_rejects_above_upper_bound_0_50(self):
        with pytest.raises(ValidationError):
            MockupTemplate(**_minimal_manifest(overrideMatPadding=0.50))

    def test_rejects_negative_minus_0_05(self):
        with pytest.raises(ValidationError) as excinfo:
            MockupTemplate(**_minimal_manifest(overrideMatPadding=-0.05))
        assert "overrideMatPadding" in str(excinfo.value)

    def test_rejects_extreme_negative(self):
        with pytest.raises(ValidationError):
            MockupTemplate(**_minimal_manifest(overrideMatPadding=-1.0))


# ─── Robustness / 500-safety ────────────────────────────────────
class TestRobustness:
    def test_list_endpoint_no_500(self, api_client):
        r = api_client.get(TEMPLATES_URL, timeout=30)
        assert r.status_code < 500, (
            f"5xx on /api/templates: {r.status_code}"
        )

    def test_missing_template_returns_404_not_500(self, api_client):
        r = api_client.get(
            f"{TEMPLATES_URL}/does-not-exist-override-xyz", timeout=30
        )
        assert r.status_code == 404, (
            f"Expected 404 on unknown id, got {r.status_code}: "
            f"{r.text[:200]}"
        )

    def test_all_30_ids_resolvable(self, api_client, templates_list):
        for t in templates_list:
            r = api_client.get(f"{TEMPLATES_URL}/{t['id']}", timeout=30)
            assert r.status_code == 200, (
                f"GET {t['id']} → {r.status_code}"
            )
            doc = r.json()
            assert "overrideMatPadding" in doc, (
                f"overrideMatPadding key missing on per-id GET for {t['id']}"
            )
