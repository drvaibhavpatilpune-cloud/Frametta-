"""Direct-import tests for ai_designer._coerce_response.

Covers Sprint 2026-06-29 P2/P3 schema expansion: harmonyScore,
sizeAdvice, calibratedSpecs, galleryWall. All new fields are
optional — legacy clients and Gemini responses missing the fields
must continue to work.

These tests bypass the live LLM (Emergent key budget is out) and
exercise the coercion layer directly via Python import.
"""
import sys
from pathlib import Path

# Ensure /app/backend is importable
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pytest  # noqa: E402
from ai_designer import _coerce_response  # noqa: E402

KNOWN = [
    "gallery-black",
    "gallery-black-wide",
    "charcoal-black",
    "gallery-white",
    "warm-white",
    "natural-oak",
    "walnut-classic",
    "champagne-gold",
    "matte-silver",
    "floating-walnut",
]


# ── Legacy v1 payload (no new fields) ─────────────────────────────


class TestCoerceLegacyV1Payload:
    """Payload from v1 clients / pre-sprint Gemini — must still work."""

    def test_legacy_payload_returns_none_for_new_fields(self):
        parsed = {
            "frames": [
                {"id": "gallery-black", "name": "Gallery Black", "reason": "bold"},
                {"id": "natural-oak", "name": "Natural Oak", "reason": "warm"},
                {"id": "warm-white", "name": "Warm White", "reason": "airy"},
            ],
            "mats": [
                {"color_hex": "#FAF7F0", "name": "Bone", "reason": "soft"},
                {"color_hex": "#E8E2D3", "name": "Cream", "reason": "warm"},
                {"color_hex": "#1A1A1A", "name": "Charcoal", "reason": "bold"},
            ],
            "layout": "single",
            "furniture_style": "walnut mid-century console",
            "summary": "A single statement piece reads best on this wall.",
        }
        out = _coerce_response(parsed, KNOWN)

        # v1 fields preserved
        assert len(out["frames"]) == 3
        assert len(out["mats"]) == 3
        assert out["frames"][0]["id"] == "gallery-black"
        assert out["mats"][0]["color_hex"] == "#FAF7F0"
        assert out["layout"] == "single"
        assert out["furniture_style"] == "walnut mid-century console"
        assert out["summary"].startswith("A single statement")

        # All new fields should collapse to None when absent
        assert out["harmonyScore"] is None
        assert out["sizeAdvice"] is None
        assert out["calibratedSpecs"] is None
        assert out["galleryWall"] is None
        assert out["widthInches"] is None
        assert out["heightInches"] is None
        assert out["centerlineInches"] is None


# ── Full payload with all new fields populated ────────────────────


class TestCoerceFullPayload:
    """Payload that includes every new field — round-trip cleanly."""

    def test_full_payload_round_trips(self):
        siblings = [
            {"wInches": 20.0, "hInches": 30.0, "xInches": 5.0, "yInches": 10.0},
            {"wInches": 20.0, "hInches": 30.0, "xInches": 35.0, "yInches": 10.0},
            {"wInches": 20.0, "hInches": 30.0, "xInches": 65.0, "yInches": 10.0},
        ]
        parsed = {
            "frames": [
                {"id": "gallery-black", "name": "Gallery Black", "reason": "bold"},
                {"id": "natural-oak", "name": "Natural Oak", "reason": "warm"},
                {"id": "warm-white", "name": "Warm White", "reason": "airy"},
            ],
            "mats": [
                {"color_hex": "#FAF7F0", "name": "Bone", "reason": "soft"},
                {"color_hex": "#E8E2D3", "name": "Cream", "reason": "warm"},
                {"color_hex": "#1A1A1A", "name": "Charcoal", "reason": "bold"},
            ],
            "layout": "gallery-wall",
            "furniture_style": "walnut mid-century console",
            "summary": "Triptych grid balances the wide wall.",
            "harmonyScore": 87,
            "sizeAdvice": "Aim for 40x60 inches at 58.5\" centerline.",
            "calibratedSpecs": {
                "widthInches": 40.0,
                "heightInches": 60.0,
                "centerlineInches": 58.5,
            },
            "galleryWall": {
                "isLayoutRecommendation": True,
                "wallWidthInches": 96.0,
                "wallHeightInches": 108.0,
                "siblingCoordinates": siblings,
                "note": "Triptych spread across the 8' wall.",
            },
        }
        out = _coerce_response(parsed, KNOWN)

        # harmonyScore: int 1-100
        assert out["harmonyScore"] == 87
        assert isinstance(out["harmonyScore"], int)

        # sizeAdvice: trimmed string
        assert out["sizeAdvice"] == 'Aim for 40x60 inches at 58.5" centerline.'

        # calibratedSpecs: floats rounded
        assert out["calibratedSpecs"] is not None
        assert out["calibratedSpecs"]["widthInches"] == 40.0
        assert out["calibratedSpecs"]["heightInches"] == 60.0
        assert out["calibratedSpecs"]["centerlineInches"] == 58.5

        # Flat mirrors populated
        assert out["widthInches"] == 40.0
        assert out["heightInches"] == 60.0
        assert out["centerlineInches"] == 58.5

        # galleryWall: 3 siblings preserved
        assert out["galleryWall"] is not None
        gw = out["galleryWall"]
        assert gw["isLayoutRecommendation"] is True
        assert gw["wallWidthInches"] == 96.0
        assert gw["wallHeightInches"] == 108.0
        assert len(gw["siblingCoordinates"]) == 3
        assert gw["siblingCoordinates"][0]["wInches"] == 20.0
        assert gw["siblingCoordinates"][2]["xInches"] == 65.0
        assert gw["note"] == "Triptych spread across the 8' wall."

    def test_float_rounding_to_2dp(self):
        parsed = {
            "frames": [],
            "mats": [],
            "layout": "single",
            "furniture_style": "x",
            "summary": "",
            "calibratedSpecs": {
                "widthInches": 40.123456,
                "heightInches": 60.987654,
                "centerlineInches": 58.555,
            },
        }
        out = _coerce_response(parsed, KNOWN)
        assert out["calibratedSpecs"]["widthInches"] == 40.12
        assert out["calibratedSpecs"]["heightInches"] == 60.99

    def test_siblings_capped_at_12(self):
        many = [
            {"wInches": 10.0, "hInches": 10.0, "xInches": float(i), "yInches": 0.0}
            for i in range(20)
        ]
        parsed = {
            "frames": [],
            "mats": [],
            "layout": "gallery-wall",
            "furniture_style": "x",
            "summary": "",
            "galleryWall": {
                "isLayoutRecommendation": True,
                "wallWidthInches": 200.0,
                "wallHeightInches": 100.0,
                "siblingCoordinates": many,
            },
        }
        out = _coerce_response(parsed, KNOWN)
        assert out["galleryWall"] is not None
        assert len(out["galleryWall"]["siblingCoordinates"]) == 12


# ── Garbage values must collapse to None without raising ─────────


class TestCoerceGarbageValues:
    def test_garbage_collapses_to_none(self):
        parsed = {
            "frames": [],
            "mats": [],
            "layout": "single",
            "furniture_style": "x",
            "summary": "",
            "harmonyScore": "high",
            "sizeAdvice": "",  # empty string -> None
            "calibratedSpecs": "nope",  # not a dict
            "galleryWall": {
                "isLayoutRecommendation": True,
                "wallWidthInches": "wide",
                "wallHeightInches": "tall",
                "siblingCoordinates": "bad string",
            },
        }
        out = _coerce_response(parsed, KNOWN)
        assert out["harmonyScore"] is None
        assert out["sizeAdvice"] is None
        assert out["calibratedSpecs"] is None
        assert out["galleryWall"] is None
        assert out["widthInches"] is None
        assert out["heightInches"] is None

    def test_bool_harmony_score_rejected(self):
        parsed = {
            "frames": [], "mats": [], "layout": "single",
            "furniture_style": "x", "summary": "",
            "harmonyScore": True,
        }
        out = _coerce_response(parsed, KNOWN)
        assert out["harmonyScore"] is None


# ── Boundary / out-of-range checks ───────────────────────────────


class TestCoerceBoundaries:
    def test_harmony_score_above_100_rejected(self):
        parsed = {
            "frames": [], "mats": [], "layout": "single",
            "furniture_style": "x", "summary": "",
            "harmonyScore": 150,
        }
        out = _coerce_response(parsed, KNOWN)
        assert out["harmonyScore"] is None

    def test_harmony_score_zero_rejected(self):
        # range is 1-100 inclusive
        parsed = {
            "frames": [], "mats": [], "layout": "single",
            "furniture_style": "x", "summary": "",
            "harmonyScore": 0,
        }
        out = _coerce_response(parsed, KNOWN)
        assert out["harmonyScore"] is None

    def test_harmony_score_boundary_100_accepted(self):
        parsed = {
            "frames": [], "mats": [], "layout": "single",
            "furniture_style": "x", "summary": "",
            "harmonyScore": 100,
        }
        out = _coerce_response(parsed, KNOWN)
        assert out["harmonyScore"] == 100

    def test_negative_sibling_x_filtered(self):
        parsed = {
            "frames": [], "mats": [], "layout": "gallery-wall",
            "furniture_style": "x", "summary": "",
            "galleryWall": {
                "isLayoutRecommendation": True,
                "wallWidthInches": 100.0,
                "wallHeightInches": 100.0,
                "siblingCoordinates": [
                    {"wInches": 20.0, "hInches": 20.0, "xInches": -5.0, "yInches": 10.0},  # negative x -> dropped
                    {"wInches": 20.0, "hInches": 20.0, "xInches": 5.0, "yInches": 10.0},   # ok
                ],
            },
        }
        out = _coerce_response(parsed, KNOWN)
        assert out["galleryWall"] is not None
        siblings = out["galleryWall"]["siblingCoordinates"]
        assert len(siblings) == 1
        assert siblings[0]["xInches"] == 5.0

    def test_gallery_wall_not_recommended_yields_none(self):
        parsed = {
            "frames": [], "mats": [], "layout": "single",
            "furniture_style": "x", "summary": "",
            "galleryWall": {
                "isLayoutRecommendation": False,
                "siblingCoordinates": [
                    {"wInches": 20.0, "hInches": 20.0, "xInches": 5.0, "yInches": 10.0},
                ],
            },
        }
        out = _coerce_response(parsed, KNOWN)
        assert out["galleryWall"] is None

    def test_flat_dimensions_when_nested_calib_absent(self):
        # Flat mirrors should be accepted when calibratedSpecs nested object is missing
        parsed = {
            "frames": [], "mats": [], "layout": "single",
            "furniture_style": "x", "summary": "",
            "widthInches": 24.0,
            "heightInches": 36.0,
            "centerlineInches": 58.0,
        }
        out = _coerce_response(parsed, KNOWN)
        assert out["calibratedSpecs"] is not None
        assert out["calibratedSpecs"]["widthInches"] == 24.0
        assert out["calibratedSpecs"]["heightInches"] == 36.0
        assert out["calibratedSpecs"]["centerlineInches"] == 58.0


if __name__ == "__main__":
    pytest.main([__file__, "-v"])
