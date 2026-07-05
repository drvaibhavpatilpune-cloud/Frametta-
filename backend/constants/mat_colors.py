"""mat_colors.py — Backend mirror of the frontend UI mat palette.

Sprint 2026-07-08: kept perfectly in lockstep with
`/app/frontend/src/constants/theme.ts` so AI Designer recommendations
return colour hexes that map one-to-one to the swatches the user can
actually pick in MatPanel. If you change one file, change the other.

Any backend module that hard-codes a mat colour hex is a bug — always
import from here.
"""

from __future__ import annotations

MAT_COLORS: dict[str, str] = {
    "BRIGHT_WHITE": "#FFFFFF",
    # Visually distinct, premium gallery cream — must not read as white.
    "WARM_CREAM": "#F5EFDC",
    "GALLERY_GRAY": "#EAE8E4",
}

__all__ = ["MAT_COLORS"]
