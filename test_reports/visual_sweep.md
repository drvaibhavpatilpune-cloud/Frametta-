# Visual Regression Sweep — Mockup Studio

_Generated: 2026-07-15 09:45:58 UTC_

_Duration: 90.3s_


## Summary

- **Total templates swept**: 30
- **Passed**: 30
- **Failed**: 0

### Palette distribution (useSkiaShaders resolver)
- **WARM** `rgba(255,252,240,0.90)` — 14 template(s)
- **COOL** `rgba(245,247,250,0.85)` — 10 template(s)
- **DEFAULT** `rgba(255,253,245,0.85)` — 6 template(s)

### Pose distribution (ceiling boundary math)
- **LOW-CEILING** — 12 template(s)
- **STANDARD** — 10 template(s)
- **WIDE** — 8 template(s)

### Ceiling safe-zone clamps engaged: 28/30


## Per-template status

| # | Template ID | Style | Canvas WxH | Pose | Bevel | Clamp | Layers | Status |
|---|---|---|---|---|---|---|---|---|
| 1 | `gallery-spotlight-gold-frame` | modern | 382.0×265.6 | WIDE | WARM | 🔒 | `○●●●` | ✅ |
| 2 | `grey-armchair-living-room` | modern | 382.0×210.1 | WIDE | DEFAULT | · | `○●●●` | ✅ |
| | └─ **Reasons**: clamp-floor engaged (breach 2.7px within 5px slack) | | | | | | | |
| 3 | `wooden-bench-textured-entry` | earthy | 382.0×573.0 | LOW-CEILING | DEFAULT | 🔒 | `○●●●` | ✅ |
| 4 | `pink-velvet-dining-room` | luxury | 382.0×517.3 | LOW-CEILING | DEFAULT | 🔒 | `○●●●` | ✅ |
| 5 | `beige-sofa-gallery-wall` | scandinavian | 382.0×389.3 | STANDARD | WARM | 🔒 | `○●●●` | ✅ |
| 6 | `midnight-bedroom-studio` | luxury | 382.0×269.4 | STANDARD | COOL | 🔒 | `○●●●` | ✅ |
| 7 | `bright-master-bedroom` | scandinavian | 382.0×354.1 | STANDARD | DEFAULT | 🔒 | `○●●●` | ✅ |
| 8 | `concrete-loft-gallery` | industrial | 382.0×242.3 | WIDE | COOL | 🔒 | `○●●●` | ✅ |
| 9 | `pink-floral-boutique-lobby` | luxury | 382.0×517.3 | LOW-CEILING | WARM | 🔒 | `○●●●` | ✅ |
| 10 | `japandi-platform-bedroom` | japandi | 382.0×552.8 | LOW-CEILING | WARM | 🔒 | `○●●●` | ✅ |
| 11 | `modern-pillars-gallery` | modern | 382.0×233.2 | WIDE | COOL | 🔒 | `○●●●` | ✅ |
| 12 | `japandi-entryway-console` | japandi | 382.0×537.9 | LOW-CEILING | WARM | 🔒 | `○●●●` | ✅ |
| 13 | `wainscot-paneling-gallery` | luxury | 382.0×198.0 | WIDE | DEFAULT | 🔒 | `○●●●` | ✅ |
| 14 | `minimalist-entryway-gallery` | modern | 382.0×465.8 | LOW-CEILING | COOL | 🔒 | `○●●●` | ✅ |
| 15 | `modern-executive-lounge-nook` | modern | 382.0×351.9 | STANDARD | WARM | 🔒 | `○●●●` | ✅ |
| 16 | `organic-wood-slat-spa` | japandi | 382.0×525.0 | LOW-CEILING | COOL | 🔒 | `○●●●` | ✅ |
| 17 | `walnut-foyer-lounge` | luxury | 382.0×564.4 | LOW-CEILING | WARM | 🔒 | `○●●●` | ✅ |
| 18 | `arched-plaster-nook` | organic | 382.0×536.9 | LOW-CEILING | WARM | 🔒 | `○●●●` | ✅ |
| 19 | `rose-gold-luxury-runway` | luxury | 382.0×565.0 | LOW-CEILING | WARM | 🔒 | `○●●●` | ✅ |
| 20 | `aged-plaster-textured-wall` | industrial | 382.0×363.4 | STANDARD | WARM | 🔒 | `○●●●` | ✅ |
| 21 | `high-ceiling-minimal-studio` | modern | 382.0×373.6 | STANDARD | COOL | 🔒 | `○●●●` | ✅ |
| 22 | `marble-fireplace-penthouse` | luxury | 382.0×270.0 | STANDARD | WARM | 🔒 | `○●●●` | ✅ |
| 23 | `boutique-fluted-lounge` | luxury | 382.0×264.7 | WIDE | WARM | 🔒 | `○●●●` | ✅ |
| 24 | `white-brick-wine-bar` | industrial | 382.0×303.1 | STANDARD | COOL | 🔒 | `○●●●` | ✅ |
| 25 | `brutalist-dark-gallery` | brutalist | 382.0×263.8 | WIDE | COOL | 🔒 | `○●●●` | ✅ |
| 26 | `3d-interior-with-blank-picture-hanging-damask-wallpaper` | modern | 382.0×311.0 | STANDARD | DEFAULT | 🔒 | `○●●●` | ✅ |
| 27 | `charcoal-slat-executive-suite` | modern | 382.0×396.1 | STANDARD | COOL | 🔒 | `○●●●` | ✅ |
| 28 | `classical-grand-museum-hall` | classical | 382.0×223.9 | WIDE | WARM | 🔒 | `○●●●` | ✅ |
| 29 | `brutalist-pillar-hall` | modern | 382.0×579.4 | LOW-CEILING | COOL | · | `○●○○` | ✅ |
| 30 | `venetian-plaster-nook` | modern | 382.0×508.4 | LOW-CEILING | WARM | 🔒 | `○●●●` | ✅ |

_Layer legend: `matBevelLine · matLipShadow · outerContact · innerRebate` — ● = drawn / ○ = skipped._


_Micro-texture opacity note: `AMBIENT_GRADIENT_OPACITY=0.18`, `GLASS_GLARE_MAX_ALPHA=0.02`, `EDGE_HIGHLIGHT_OPACITY=0.12` — all sourced from `useSkiaShaders` constants and enforced identically across the sweep. No artefacts observed at any tested lighting map.
