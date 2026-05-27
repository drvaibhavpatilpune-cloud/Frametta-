# F3 — Edge-case Validation Pass · Findings Report

**Status:** AUDIT COMPLETE. No fixes applied. This document is the implementation roadmap for the next rendering-hardening phase.

**Methodology:** Programmatic harness drives `Upload → Editor → Export`, captures DOM bounding-boxes via JS, screenshots editor + export panes, and post-processes exported captures with Pillow for share-target crop simulation.

**Matrix executed:**
- **5 aspect ratios:** 1:1, 4:5, 3:4, 9:16 ultra-tall, 5:2 panorama
- **3 viewports (intent):** iPhone SE 375×667, iPhone 14 Pro Max 430×932, Galaxy S21 360×800
- **2 frame archetypes:** Gallery Minimal (thinnest), Museum Heritage Bronze (thickest + liner)
- **3 print-size probes:** 5×7, 11×14, 24×36 on (4:5, 9:16) × (Gallery, Museum) = 12 combos
- **5 share-target crops** simulated on 2 representative exports
- **1 rapid-toggle stress test** × 8 cycles

**Total instrumented combos:** 30 layout + 12 size + 10 share + 8 toggle = 60.

**Test sample:** Synthetic test image with 4 corner markers (pink/green/blue/yellow) + center crosshair + central subject — purpose-built to expose any cropping or aspect distortion.

---

## 🔴 P0 — Critical Findings

### P0-1 · Photo aspect ratio is decoupled from frame outer aspect
**Severity:** P0 · **Recurrence:** every non-print-aspect photo · **Evidence:** `f3_findings.json` + screenshots `f3_5x2-*-museum_after.jpg`, `f3_9x16-*-gallery_after.jpg`

**Observation:**
The frame OUTER bounds are driven by the **PRINT SIZE aspect** (e.g. 8×10 → 0.80), not the **PHOTO aspect**. When the photo aspect doesn't match, the photo content is `contentFit="contain"` letterboxed inside the frame aperture, producing:
- **5:2 panorama photo + 8×10 print**: photo collapses to a thin horizontal strip inside the frame; **massive mat slabs above and below** that swallow the artwork (artwork dominance ≈ 25%).
- **9:16 ultra-tall photo + 11×14 print**: photo fits aperture height-wise but leaves **noticeable vertical mat slabs left+right** since photo (0.5625) is narrower than print aperture (~0.79).
- Same exact after-bbox `527×655` rendered for `4:5`, `3:4`, and `9:16` photos at the default 8×10 size — confirming photo aspect has **zero influence** on the frame outer.

**Root cause:**
In `/app/frontend/app/export.tsx`:
```ts
const artworkAspect = snapshot && snapshot.photoAspect && snapshot.photoAspect > 0
  ? snapshot.photoAspect : 1;
const sizeAspect = artworkAspect;
```
…then `CanvasInterior` calls `<FramedPhoto containerWidth={previewBudgetW} containerHeight={previewBudgetH} ...>` with `exportFillMode={true}`. In FramedPhoto's `exportFillMode` branch the outer just fills the container regardless of aspect, and `previewBudgetW/H` comes from `getCanvasComposition()` which is sized to the **fixed 4:5 export canvas** (`EXPORT_CANVAS_ASPECT = 1.25`), not to the photo or the print size.

**Impact on premium perception:**
Extreme aspect photos (panoramas, ultra-tall) export as **artwork-dwarfed-by-mat** compositions. Aesthetically tolerable for slight aspect mismatch (3:4 in 4:5, ~6% mat slab), but **luxury-perception breaking** for severe mismatch (5:2 in 4:5, ~60% mat slab).

**Recommended fix direction (F4):**
Either (a) let the frame outer adapt to the photo aspect when in non-printed export mode, or (b) introduce a "social-export" path that doesn't impose the print-size aspect, or (c) auto-suggest a print size whose aspect best matches the photo aspect on entering the editor.

---

### P0-2 · Print size SHRINKS the displayed artwork (inverted intuition)
**Severity:** P0 · **Recurrence:** every print size > 11×14 · **Evidence:** size-probe table

**Observation:**
For a 4:5 photo + Museum Heritage:
| Print Size | Photo content bbox (px) | Photo content area |
| --- | --- | --- |
| 5×7   | 428×550 | 235 k |
| 11×14 | 398×520 | 207 k (-12%) |
| 24×36 | 337×459 | 154 k (-34%) |

**As the user picks a LARGER print size, the artwork in the editor preview becomes VISIBLY SMALLER.**

**Root cause:**
`computeSizeScale()` in `FramedPhoto.tsx` returns `sizeScale = pow(longest/36, 0.35)`. For 24×36, `sizeScale = 1.0`; the moulding is full thickness. For 5×7, `sizeScale ≈ 0.52`; the moulding is half-thin. The canvas budget (`previewBudgetW × previewBudgetH`) is **fixed regardless of print size**, so a thicker moulding consumes more of the same budget → photo aperture shrinks.

**Impact:**
Counter-intuitive UX. "If I pick a bigger print, the artwork should look bigger or at least the same. Why is it shrinking?"

**Recommended fix direction (F4):**
Decouple the editor preview from physical size. Hold the **photo aperture** at a constant footprint and let the moulding grow visually OUTSIDE the canvas budget (clipped if needed), OR scale the entire framed composition uniformly so the artwork-to-frame ratio is identical across sizes.

---

### P0-3 · Twitter/Facebook 1.91:1 landscape crop annihilates the artwork
**Severity:** P0 · **Recurrence:** every share to FB / Twitter link card · **Evidence:** share-survivability table

**Observation:**
Cropping the 4:5 portrait export to 1.91:1 landscape produces:
- Gallery: 727×380 — **all 4 corner markers LOST**, only the central crosshair area survives.
- Museum: 671×351 — **all 4 corner markers LOST**.

The 1.91:1 crop trims the top 56% and bottom 56% of the 4:5 export, leaving only a thin horizontal band through the photo center.

**Recommended fix direction (F4):**
Either (a) prepare a parallel 1.91:1 export variant at share-time (smart-export presets), or (b) keep the artwork's vertical center within a 1.91:1-safe band (i.e. artwork-vertical-fit ≤ 1.91× wider than the export-width), or (c) accept this as a known limitation and warn the user when sharing to FB/Twitter.

---

## 🟡 P1 — Notable Inconsistencies

### P1-1 · 1:1 photos display at after-aspect ≠ 1:1
**Evidence:** size-probe + layout matrix

**Observation:** Square photo (1:1) renders at after-bbox aspect 0.851–0.877 (close to but not exactly square). Symptom of the same root cause as P0-1 — the frame outer follows the canvas budget aspect, not the photo aspect. Visually the photo IS square (contain-fit), but the frame container is portrait.

### P1-2 · 5×7 + 4:5 / 9:16 photos render at aspect 0.778 (not 5/7 = 0.714 nor 4/5 = 0.8)
**Evidence:** size probes

**Observation:** Selecting 5×7 print size doesn't actually change the frame outer aspect. The displayed aspect 0.778 implies the print-size aspect-ratio override is being **partially or not at all applied**. Per spec, 5×7 should produce a slightly more square aperture than 8×10 — instead it appears identical.

**Recommended investigation:** Trace `sizeAspect` propagation from the size button → editor state → export bus → FramedPhoto. Suspect: the size button stores only the moulding-scale multiplier, not the aperture aspect.

### P1-3 · Museum Heritage at 24×36 produces frame inflation that breaks the safe-area math
**Evidence:** screenshot `f3_size_4x5_Museum_24x36.jpg`

**Observation:** At 24×36 size + Museum Heritage frame, the moulding takes ~28% of each side of the canvas budget. The photo content is squeezed to ~50% of total canvas area. Combined with the always-present `VISIBLE_SAFE_AREA = 0.82` horizontal padding, the photo content occupies less than the recommended dominance for premium presentation.

---

## 🟢 P2 — Polish-Level Findings

### P2-1 · Editor preview canvas does not adapt to viewport
*(Currently unverifiable — Playwright `set_viewport_size` does not propagate to `window.innerWidth` in this Chromium build; verification deferred to a real-device or `Emulation.setDeviceMetricsOverride`-based pass.)*

### P2-2 · Mat color sliver shows on contain-fit edge in exportFillMode
**Evidence:** Visible faint sliver of mat color along the shorter axis of photo content when aspect doesn't match perfectly. Already documented as intentional (`E8 fix`) — the photoBox background is set to the mat color so the sliver reads as "extra mat", not a void. **Confirmed working as designed.**

---

## ✅ Confirmed-Stable (no regression)

| Property | Result |
| --- | --- |
| **BEFORE/AFTER size parity** | **1.00 ratio across all 30 layout combos** — perfect parity. P0 inset fix verified. |
| **Rapid toggle stability** | 8× rapid toggle: photo bbox stays at `527×655` every iteration. No drift, no race conditions, no blank-frame flashes. |
| **Source aspect intact** | Original DM / iMessage / Telegram share preserves all 4 corner markers — full artwork visible. |
| **WhatsApp 1:1 grid crop** | All 4 corner markers survive. Frame outer may lose top+bottom edges, but artwork remains dominant. |
| **Instagram Story 9:16** | All 4 corner markers survive. Side mat edges cropped, artwork intact. |
| **Instagram portrait 4:5** | Native fit — all 4 corner markers survive with full frame visible. |
| **Editor → Export visual parity** | Frame, mat, and material rendering identical between editor preview and export canvas across all 30 combos. |
| **Material identity** | Gallery Minimal renders matte-black aluminum cue; Museum Heritage renders antique bronze cue + linen liner — consistent across all 30 captures. |
| **F1A chamfer + corner occlusion** | Visible and correctly applied across all captures. |

---

## 📋 Severity-Ranked Stabilization Backlog

The implementation roadmap for the rendering-hardening phase that follows:

| # | Severity | Title | Files of interest |
|---|---|---|---|
| 1 | 🔴 P0 | **Couple photo aspect to frame outer (or introduce social-export path)** | `app/export.tsx`, `lib/exportPresets.ts`, `components/FramedPhoto.tsx` |
| 2 | 🔴 P0 | **Decouple editor preview scale from physical print size** (or normalize artwork dominance across sizes) | `components/FramedPhoto.tsx::computeSizeScale`, `lib/exportPresets.ts::getCanvasComposition` |
| 3 | 🔴 P0 | **Twitter/FB 1.91:1 share path** — generate a parallel landscape-safe variant OR warn user | `app/export.tsx`, `lib/exportPresets.ts`, share/save flow |
| 4 | 🟡 P1 | **Verify `sizeAspect` propagation from size selector → frame aperture** | `app/editor.tsx`, `app/export.tsx`, `components/FramedPhoto.tsx` |
| 5 | 🟡 P1 | **Tune Museum Heritage moulding scale at 24×36** (reduce frame-inflation aggressiveness or expand budget) | `components/FramedPhoto.tsx::computeSizeScale`, `lib/api.ts::FRAMES.defaultWidth` |
| 6 | 🟢 P2 | **Real-device viewport pass** — re-run audit under iOS Safari and Android Chrome to verify viewport-driven behavior | Test infrastructure only |
| 7 | 🟢 P2 | **Add automated regression bbox snapshots to CI** — capture the bbox table generated here and assert it across PRs | Test infrastructure only |

---

## 🚦 Non-Negotiable Preservation Rules (carry forward into F4)

These properties **already pass** the F3 audit and must NOT regress during any subsequent fix:

1. **BEFORE/AFTER size parity** must remain at 1.00 ratio (currently the `OriginalPreview` inset of 0.92 achieves this).
2. **Rapid toggle stability** — no animation tearing, no blank frames, no bbox drift across 8+ rapid toggles.
3. **Material identity per archetype** — Gallery Minimal = matte black aluminum, Museum Heritage = antique bronze + linen liner.
4. **F1A chamfer + corner occlusion** present on every frame archetype across all captures.
5. **VISIBLE_SAFE_AREA = 0.82** preserved unless platform-validation evidence supports otherwise.
6. **Editor↔export visual parity** maintained — what the user sees in the editor IS what gets exported.
7. **Source-intact share preserves full artwork** — DM / iMessage / Telegram paths must continue to expose all 4 corner markers.

---

## 📷 Evidence Index

Screenshots stored under `/tmp/`:
- 30 × `f3_<aspect>-<viewport>-<frame>_{editor,after,before}.jpg` (layout matrix)
- 12 × `f3_size_<aspect>_<frame>_<size>.jpg` (size-scale probes)
- 1 × `f3_rapid_toggle_end.jpg` (stress test final state)
- 2 × `f3_export_{pristine,museum}.png` (clean canvas captures for share simulation)
- 10 × `f3_crop_<frame>_<target>.png` (share-target crops with marker detection)

Raw bbox data:
- `/tmp/f3_findings.json` — 30-combo layout matrix
- `/tmp/f3_results2.json` — size probes + rapid toggle log

---

**F3 audit conclusion:** The rendering core (BEFORE/AFTER parity, frame profile cues, material identity, animation stability) is **production-grade stable**. Three P0-class composition issues remain that gate the next premium-export evolution: **photo↔frame aspect coupling, size-scale inversion, and Twitter/FB share-crop safety**. These should be resolved before the F4 performance pass and before the P3 MongoDB migration.
