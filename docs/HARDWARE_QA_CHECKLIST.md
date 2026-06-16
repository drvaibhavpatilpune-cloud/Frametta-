# Premium Mockup Studio — Physical Device QA Checklist

**Sprint Layer:** Skia Mat Symmetry · Caption Engine · Premium Watermarking · Batch Export
**Owner:** Hardware QA tester (iOS + Android, one device of each preferred)
**Build:** Run from the latest `main`, build via Emergent Publish → iOS / Android binaries.

This is the **physical-device** validation pass. The headless web preview cannot exercise the native pixel buffers (`react-native-view-shot` Skia surface), the native share-sheet (`expo-sharing`), the native image picker (`expo-image-picker` with camera roll permission), or actual device memory pressure. Everything below requires a real phone in your hand.

Mark each item ☐ → ✅ / ❌ as you go. Capture the requested screenshots into a single folder named `qa-{YYYYMMDD}-{device}` so the dev team can diff them against the analytic baselines in this doc.

---

## 0 · Pre-flight (do this once per device)

| ☐ | Check |
|---|---|
| ☐ | Latest TestFlight / internal-distribution build installed. App opens to the home gallery within 3 s, no white-screen flash. |
| ☐ | Grant **Photo Library** permission when prompted (the in-app picker requires it). If it asks twice on the same session, flag a bug. |
| ☐ | Confirm device language is English. Mat-width chip labels read **`1"`**, **`2"`**, **`4"`** (not localized). |
| ☐ | Tap **MOCKUP STUDIO** from the home gallery. Confirm the studio screen opens on the **first** tap (regression check from the layout-shift fix landed earlier). If it requires a second tap, **stop and file a P0**. |

---

## 1 · Skia Mat Symmetry & Aspect Ratios

**Objective:** Verify that swapping `Thin (1") → Standard (2") → Museum (4")` adds the same pixel delta to all four mat sides on every aspect ratio.

**Setup (do once):**
1. Prepare three test images in your Photos library:
    - **Portrait** — any 3:4 image (e.g. 1080 × 1440)
    - **Landscape** — any 16:9 image (e.g. 1920 × 1080)
    - **Square** — any 1:1 image (e.g. 1024 × 1024)
2. Pick the curated template called **"Gallery Spotlight · Gold Frame"** (consistent baseline across all three tests).

### Test 1.1 — Portrait artwork

| ☐ | Step | Pass criteria |
|---|------|---------------|
| ☐ | Pick the portrait artwork via `CHOOSE ARTWORK`. | Artwork appears inside the painted frame opening, aspect-fitted (no stretching). |
| ☐ | Tap `1"` mat. Screenshot → save as `1-1-portrait-thin.png`. | Thin uniform mat band around all 4 sides of artwork. |
| ☐ | Tap `2"`. Screenshot → `1-1-portrait-standard.png`. | All 4 sides of the mat have grown by **the same pixel amount** vs. Thin. |
| ☐ | Tap `4"`. Screenshot → `1-1-portrait-museum.png`. | All 4 sides have grown by a further identical pixel amount. The artwork visibly shrinks but stays centred and the four mat bands remain equal in thickness. |

**Analytical baseline (from the dev-side math, in source-pixel space — relative ratios should match):**

| Preset | borderPx (per side) | Δ vs previous |
|--------|---------------------|----------------|
| Thin (1") | 22.5 | — |
| Standard (2") | 45 | **+22.5 on all 4** |
| Museum (4") | 90 | **+45 on all 4** |

To measure on-device: open each screenshot in iOS Markup, drop a line ruler across the top mat band, then across the left mat band. They should read within ±2 px of each other for an aspect-matched artwork.

### Test 1.2 — Landscape artwork

| ☐ | Step | Pass criteria |
|---|------|---------------|
| ☐ | Re-pick artwork → landscape image. | Artwork letterboxes into the portrait opening; mat fills top/bottom bands. |
| ☐ | Cycle `1"` → `2"` → `4"`. Screenshot each. | The **delta** added by each preset bump is identical on top/bottom and left/right (e.g. if `2"→4"` adds 16 px to the top mat band, it must also add 16 px to the side mat band). |
| ☐ | Edge clipping check | At Museum, the artwork must still be fully visible — no clipping at the moulding edge. |

> **Why the four sides won't be equal in absolute thickness here:** the artwork doesn't match the opening aspect, so the centred letterbox creates wider top/bottom mat baseline. That's correct gallery behavior. The **delta** must still match across sides.

### Test 1.3 — Square artwork

| ☐ | Step | Pass criteria |
|---|------|---------------|
| ☐ | Re-pick → 1:1 artwork. | Square sits centred. |
| ☐ | Cycle 1″ → 2″ → 4″. | Visual remains a perfect square. The four mat bands at each preset are visually identical thickness, growing in lock-step. |

### Test 1.4 — Mat width × Mat color cross-product

| ☐ | Mat color × width interaction | Pass criteria |
|---|-------------------------------|---------------|
| ☐ | At Museum 4", cycle the mat **color** chips. | Mat background colour swaps instantly. Border thickness unchanged. |
| ☐ | Switch to **No Mat**. Cycle the width chips. | Width selector should be visually disabled OR have no effect (no-mat = edge-to-edge, mat width is irrelevant). Confirm no error and the artwork still renders edge-to-edge. |

### Test 1.5 — Artwork Size Scale slider (sprint 2026-06-16-ii)

**Setup:** Same gold-frame template + portrait artwork from Test 1.1. Mat = Standard (2"). The slider lives directly under the WIDTH chip row and is **only visible when an artwork is loaded**. Default value reads `100%` in subtle grey; non-default reads in **gold**. Tapping the percentage indicator snaps the slider back to `1.00×`.

| ☐ | Step | Pass criteria |
|---|------|---------------|
| ☐ | Confirm the slider row is hidden BEFORE picking an artwork. | No "ARTWORK SIZE" label / no slider control rendered. |
| ☐ | Pick the portrait artwork. | Slider row appears under WIDTH chips, value reads `100%` in grey, thumb is at the centre. |
| ☐ | Drag thumb fully LEFT (`0.50×` → indicator reads `50%` in gold). | Artwork visibly shrinks toward the centre of the opening. The four mat bands **grow uniformly** (delta equal on all 4 sides — verify with iOS Markup ruler if doubtful). No console error, no Skia crash. |
| ☐ | Drag to `0.75×` (indicator `75%`). | Smooth interpolation; no flicker / no layout snap. |
| ☐ | Tap the `75%` indicator. | Slider snaps to `100%`, indicator returns to grey, artwork returns to aspect-fit baseline (the verified-symmetric Test-1.1 state). |
| ☐ | Drag thumb fully RIGHT (`1.50×` → indicator reads `150%`). | Artwork enlarges past the mat baseline. **Crucially: the overshoot must crop CLEANLY at the inner edge of the painted frame opening — NOT spill onto or over the frame moulding.** Source-space Skia clip group is doing its job. |
| ☐ | At `1.50×`, cycle Mat WIDTH `1"` → `2"` → `4"`. | Slider + width interact gracefully: the artwork keeps its 1.5× scale relative to the (now thinner / thicker) mat baseline. No glitches, no double-applied transforms. |
| ☐ | At `1.50×`, toggle to **No Mat**. | Artwork fills the opening edge-to-edge (no mat to crop against). Slider can still be dragged but the visible effect is minimal because the baseline already fills the opening. |
| ☐ | Switch artwork to landscape, then square. Re-test extreme scales (0.5× and 1.5×). | Symmetry preserved across all aspect ratios — the mat-band delta from scale changes is identical on all four sides. No squish, no stretch. |
| ☐ | Open Mockup Studio cold, pick artwork, drag slider rapidly back & forth 20×. | Studio remains responsive. No memory pressure indicator, no Skia surface flicker, no white-frame flash. Caption overlay (if active) re-anchors cleanly each frame. |
| ☐ | Export via batch mode at `0.75×` scale. | Exported PNG contains the artwork at 75% scale with the mat-thickness expansion baked in — the slider's effect is captured by the view-shot pipeline, not just a UI overlay. |

**Why symmetry is guaranteed at every scale:** the slider applies a uniform scale-from-centre to the artRect AFTER the previously-verified symmetric centring math runs. Algebraically: `Δmat_top = Δmat_bottom = Δmat_left = Δmat_right = (1 − scale) × baseDim / 2` on each side. No axis-coupled stretching is possible.

---

## 2 · Caption Engine Overlay Positioning

**Objective:** Validate placard rendering across the 4 corner positions × 3 editorial presets, on the real device viewport with safe-area / notch.

**Setup:** Same gold-frame template + the portrait artwork. Open `SALES SHEET CAPTION` tray and toggle the visibility switch **ON**.

### Test 2.1 — 4 anchor corners (using Studio Sale preset)

Fill in: `TITLE = "Untitled, No. 7"`, `SIZE = 24" × 36"`, `MEDIUM = Oil on linen`, `PRICE = $2,400`.

| ☐ | Position chip | Pass criteria |
|---|---------------|---------------|
| ☐ | Tap `BL` | Placard sits flush to bottom-left, 18 pt from each edge. |
| ☐ | Tap `BR` | Placard re-anchors to bottom-right, gold rule still flush with text edge. |
| ☐ | Tap `TL` | Placard moves up to top-left. No overlap with frame moulding visual. |
| ☐ | Tap `TR` | Top-right. The text never crosses the iPhone Dynamic Island region (the placard is INSIDE the canvas, well below the status bar — but worth eyeballing). |

### Test 2.2 — Minimal preset

| ☐ | Step | Pass criteria |
|---|------|---------------|
| ☐ | Switch preset → Minimal. | Only `TITLE` and `YEAR` input fields remain visible in the tray. |
| ☐ | Set TITLE = "Sea Foam", YEAR = "2026". | Overlay reads `*Sea Foam*, 2026` — italic title, non-italic year, low-key hairline border. |
| ☐ | Try cycling all 4 positions with Minimal. | Placard re-anchors cleanly; single line never wraps. |

### Test 2.3 — Auction preset (THE OVERFLOW STRESS TEST)

| ☐ | Step | Pass criteria |
|---|------|---------------|
| ☐ | Switch preset → Auction. | TITLE + ARTIST + LOT# + SIZE + MEDIUM + YEAR fields appear. |
| ☐ | Fill an intentionally long string into TITLE: `Untitled Landscape Reflections in Cold Light at Dawn` | The placard wraps onto 2–3 lines inside `maxWidth = 62%`. Text must **never** bleed past the canvas edge. |
| ☐ | Try position TR (worst case — short distance to right edge). | Auction strip flushes to the right edge, body wraps left. |
| ☐ | Try position TL with the same long title. | Wraps to the right. |

### Test 2.4 — Visibility OFF means no overlay

| ☐ | Toggle visibility switch OFF. | Placard disappears immediately, no console errors, no faint shadow leftover. |

---

## 3 · End-to-End Batch Export & Compression Pipeline

**Objective:** Confirm the native bridge (captureRef → JSZip → expo-sharing) does NOT crash under realistic memory pressure, and that the exported PNGs carry the watermark.

### Test 3.1 — Batch queue at the 25-artwork ceiling

| ☐ | Step | Pass criteria |
|---|------|---------------|
| ☐ | Switch mode tab → **BATCH**. | Mode tabs flip; canvas hides; batch tray appears. |
| ☐ | Tap "Add Artwork" 15 times (or more, up to the 25 ceiling). Pick a real 1080p–4K image each time. | Thumbnails accumulate without lag. App memory does not balloon (check Settings → Battery → App Usage if you can). |
| ☐ | At 25, attempt to add a 26th. | Add button greys out OR shows a "max reached" affordance. No crash. |
| ☐ | Tap **EXPORT ALL** (or equivalent). | Progress indicator appears, progresses 0 → 100 %. App stays foregrounded. **No crash to home screen.** |

### Test 3.2 — Native share-sheet integration

| ☐ | When the export completes, system share sheet pops up. | Confirm: a single file named `Batch_Exhibition_Mockups_{timestamp}.zip` (or similar) is offered. iOS: the AirDrop / Save to Files options appear. Android: the Save / Share via Drive options appear. |
| ☐ | Tap **Save to Files** (iOS) / **Save to Downloads** (Android). | File lands in the device filesystem with the correct .zip extension. |

### Test 3.3 — ZIP integrity & watermark visibility (FREE TIER)

> Requires testing as a **non-premium** user. If `DEV_PREMIUM_BYPASS = true` in the build, the watermark won't fire — flip the bypass to `false` in `src/lib/devFlags.ts` before building this test binary, OR use the dev preview toggle in the Studio toolbar (`WATERMARK PREVIEW` pill) to force it on for QA.

| ☐ | Open the saved ZIP, extract all PNGs (iOS Files supports this natively; Android: use Files by Google). | All 15-25 PNGs land in the extract folder, sized roughly 700–2000 KB each. |
| ☐ | Open each PNG in the Photos app. | Verify: the curated **room background** is present, the **frame moulding** is rendered, the **caption** (if active) is baked in, and the **diagonal watermark grid** is visible across the canvas at a clean -30° slant in low-alpha cream/white text reading "FRAMELAB · PREVIEW". |
| ☐ | Zoom in 200%. | Watermark text is anti-aliased and crisp, not pixelated. No banding artifacts. |

### Test 3.4 — Premium tier exports (no watermark)

| ☐ | Re-build with `DEV_PREMIUM_BYPASS = true`. Repeat the batch export. | The exported PNGs in the ZIP must have **NO watermark** baked in. |

---

## 4 · Regression sanity (15-minute existing-feature loop)

| ☐ | Feature | Pass criteria |
|---|---------|---------------|
| ☐ | Frameless-donor template | Renders artwork inside the photographed real-world frame, no double-frame artifact. |
| ☐ | Fine-Tune Canvas Placement mode | Pinch / pan / rotate the artwork inside the frame opening; commit; result persists on canvas. |
| ☐ | Custom Studio (manual workspace) | User uploads room photo, frame overlay is draggable / pinchable / rotatable. |
| ☐ | Paywall modal (when DEV_PREMIUM_BYPASS = false) | Triggers on tapping a Premium template / frame / Custom Studio entry; copy and asset alignment correct. |

---

## 5 · Performance logs to report back

After completing the above, attach the following to the QA ticket so the dev team can lock down the sprint:

- ☐ Battery / RAM usage delta during batch export (iOS: Settings → Battery → Last 10 mins; Android: `adb shell dumpsys meminfo`).
- ☐ Time-to-completion for the 15-image batch export (start the stopwatch on tap → stop when share-sheet appears).
- ☐ Time-to-first-frame on cold app launch (tap icon → home gallery hero visible).
- ☐ Any console / Crashlytics / sentry errors captured during the run.
- ☐ Folder of all screenshots, named per the spec above.

---

## ⛔ Guardrails — do NOT touch during this run

These are explicitly **PARKED** by the product owner. Do not file bugs or implement fixes:

- iOS sRGB color shift on export — parked for a later optimization pass.
- Legacy `FramedPhoto.tsx` and `editor.tsx` — must remain untouched (regression prevention).
- `app/(tabs)/_layout.tsx`, `app/presentation-kit.tsx`, `src/components/presentation/FramedCanvasRenderer.tsx` — pre-existing TS errors outside this sprint's scope.

---

## Sign-off

Once every box above is checked or has a logged ticket, the sprint layer is officially locked. Hand the completed checklist + screenshot folder + perf logs back to the dev team for the sign-off PR.
