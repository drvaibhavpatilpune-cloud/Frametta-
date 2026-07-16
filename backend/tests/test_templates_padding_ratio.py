"""Sprint 2026-07-16-c — LOCKED SAFE PADDING backend contract tests.

Validates that:
  * GET /api/templates returns 30 items.
  * Every item now includes a `paddingRatio` field (nullable array
    of 4 non-negative floats; None => default rendering).
  * Three targeted templates carry the curator-authored paddings
    from the sprint manifest updates.
  * Previously-tested fields (id, name, style, imageUrl,
    imageWidth, imageHeight, frameOpening, matColorRecommended,
    isFreemium, isPremium, category, sortWeight) are preserved.
  * sortWeight ordering is stable (ascending).
  * No 500s on list or per-id endpoints.
"""
from __future__ import annotations

import os
from typing import Any, Dict, List

import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "").rstrip("/")
if not BASE_URL:
    # Falls back to public preview host — required for /api/* routing.
    BASE_URL = "https://luxury-frame-2.preview.emergentagent.com"

TEMPLATES_URL = f"{BASE_URL}/api/templates"


# ─── Fixtures ───────────────────────────────────────────────────
@pytest.fixture(scope="module")
def api_client() -> requests.Session:
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


@pytest.fixture(scope="module")
def templates_payload(api_client: requests.Session) -> Dict[str, Any]:
    r = api_client.get(TEMPLATES_URL, timeout=30)
    assert r.status_code == 200, f"GET {TEMPLATES_URL} → {r.status_code}: {r.text[:400]}"
    payload = r.json()
    assert isinstance(payload, dict)
    assert "templates" in payload and "total" in payload
    return payload


@pytest.fixture(scope="module")
def templates_list(templates_payload: Dict[str, Any]) -> List[Dict[str, Any]]:
    return templates_payload["templates"]


# ─── Contract: catalogue basics ─────────────────────────────────
class TestCatalogue:
    def test_total_is_30(self, templates_payload):
        assert templates_payload["total"] == 30
        assert len(templates_payload["templates"]) == 30

    def test_no_mongo_object_id_leak(self, templates_list):
        for t in templates_list:
            assert "_id" not in t, f"MongoDB _id leaked on {t.get('id')}"

    def test_sort_weight_ascending(self, templates_list):
        weights = [t.get("sortWeight", 100) for t in templates_list]
        assert weights == sorted(weights), (
            "sortWeight ordering broken — expected ascending; got: "
            f"{weights}"
        )

    def test_required_fields_present(self, templates_list):
        required = [
            "id", "name", "style", "imageUrl", "imageWidth",
            "imageHeight", "frameOpening", "isFreemium", "isPremium",
        ]
        for t in templates_list:
            missing = [f for f in required if f not in t]
            assert not missing, f"{t.get('id')} missing fields: {missing}"

    def test_frame_opening_shape(self, templates_list):
        for t in templates_list:
            fo = t["frameOpening"]
            for corner in ("topLeft", "topRight", "bottomRight", "bottomLeft"):
                assert corner in fo, f"{t['id']} frameOpening missing {corner}"
                assert isinstance(fo[corner], list) and len(fo[corner]) == 2
                assert all(isinstance(v, (int, float)) for v in fo[corner])


# ─── Sprint 2026-07-16-c: paddingRatio contract ─────────────────
class TestPaddingRatio:
    def test_every_template_has_padding_ratio_key(self, templates_list):
        """The Pydantic model MUST serialize the field on every item —
        even if the manifest omits it (nullable None is acceptable)."""
        for t in templates_list:
            assert "paddingRatio" in t, (
                f"paddingRatio missing on template {t['id']}"
            )

    def test_padding_ratio_shape_when_present(self, templates_list):
        """Where present, it must be a 4-length array of non-negative floats."""
        for t in templates_list:
            pr = t.get("paddingRatio")
            if pr is None:
                continue
            assert isinstance(pr, list), (
                f"paddingRatio on {t['id']} is not a list: {type(pr)!r}"
            )
            assert len(pr) == 4, (
                f"paddingRatio on {t['id']} has {len(pr)} entries, want 4"
            )
            for v in pr:
                assert isinstance(v, (int, float)), (
                    f"paddingRatio on {t['id']} has non-numeric {v!r}"
                )
                assert v >= 0, (
                    f"paddingRatio on {t['id']} has negative {v}"
                )

    def test_all_30_have_non_null_padding_ratio(self, templates_list):
        """Sprint 2026-07-16-c states EVERY item now includes a
        `paddingRatio` value (not just the field key)."""
        missing = [t["id"] for t in templates_list if t.get("paddingRatio") is None]
        assert not missing, (
            f"{len(missing)} template(s) still have paddingRatio=None: "
            f"{missing}"
        )


# ─── Targeted per-template assertions ───────────────────────────
class TestTargetedTemplates:
    @pytest.mark.parametrize(
        "template_id,expected_padding",
        [
            ("gallery-spotlight-gold-frame", [0.08, 0.08, 0.10, 0.08]),
            ("japandi-platform-bedroom",     [0.09, 0.06, 0.09, 0.06]),
            ("aged-plaster-textured-wall",   [0.08, 0.08, 0.08, 0.08]),
        ],
    )
    def test_padding_ratio_matches_manifest(
        self, api_client, template_id, expected_padding
    ):
        r = api_client.get(f"{TEMPLATES_URL}/{template_id}", timeout=30)
        assert r.status_code == 200, (
            f"GET {template_id} → {r.status_code}: {r.text[:300]}"
        )
        doc = r.json()
        assert doc["id"] == template_id
        assert "paddingRatio" in doc, f"paddingRatio missing on {template_id}"
        actual = doc["paddingRatio"]
        assert actual is not None, (
            f"paddingRatio null on {template_id}, want {expected_padding}"
        )
        # Tolerate float representation of the JSON `0.1`.
        assert len(actual) == 4
        for i, (a, e) in enumerate(zip(actual, expected_padding)):
            assert abs(a - e) < 1e-6, (
                f"{template_id}.paddingRatio[{i}]={a}, want {e}"
            )

    @pytest.mark.parametrize(
        "template_id",
        [
            "gallery-spotlight-gold-frame",
            "japandi-platform-bedroom",
            "aged-plaster-textured-wall",
        ],
    )
    def test_previous_contract_fields_preserved(self, api_client, template_id):
        r = api_client.get(f"{TEMPLATES_URL}/{template_id}", timeout=30)
        assert r.status_code == 200
        doc = r.json()
        # Legacy tested fields the prior contract exposed.
        for f in (
            "id", "name", "style", "imageUrl", "imageWidth",
            "imageHeight", "frameOpening", "isFreemium", "isPremium",
            "category", "sortWeight",
        ):
            assert f in doc, f"{template_id} regression: missing '{f}'"
        # matColorRecommended is optional but MUST NOT be absent
        # from the response (it's a serialized None on unset).
        assert "matColorRecommended" in doc


# ─── Robustness / 500-safety ────────────────────────────────────
class TestRobustness:
    def test_list_endpoint_no_500(self, api_client):
        r = api_client.get(TEMPLATES_URL, timeout=30)
        assert r.status_code < 500, f"5xx on /api/templates: {r.status_code}"

    def test_missing_template_returns_404_not_500(self, api_client):
        r = api_client.get(f"{TEMPLATES_URL}/does-not-exist-xyz", timeout=30)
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
