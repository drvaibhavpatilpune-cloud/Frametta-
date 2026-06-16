# 🗺️ Mockup Studio — Definitive Product Roadmap

**Locked-in:** 2026-06-15 (Session: 30-Room Catalog Lockdown)
**Status:** Authoritative. All Mockup Studio work moving forward must
adhere to this blueprint without deviation. Custom Studio (3D wall
camera path) is permanently FROZEN — do not invest dev cycles here.

## Session Status (2026-06-15) — Batch 5 Drop 2 COMPLETE → **30 rooms live**

### Category heatmap (30 / 30 cap)
| Category | Free starter (pinned) | Premium count | Total |
|---|---|---:|---:|
| exhibition-gallery | Gallery Spotlight Hall | 7 | **8** |
| residential-living | Grey Armchair Living Room | 7 | **8** |
| luxury-commercial | Pink Velvet Dining Room | 6 | **7** |
| textured-walls | Wooden Bench Foyer | 6 | **7** |

### Batch 5 Drop 2 — Final 5 rooms ingested
- **Charcoal Slat Executive Suite** — textured-walls — sw=105 (PREMIUM · NEW pill)
- **Venetian Plaster Nook** — textured-walls — sw=110 (PREMIUM · NEW pill)
- **Marble Fireplace Penthouse** — luxury-commercial — sw=85 (PREMIUM · NEW pill)
- **Boutique Fluted Lounge** — luxury-commercial — sw=90 (PREMIUM · NEW pill)
- **Brutalist Pillar Hall** — exhibition-gallery — sw=110 (PREMIUM · NEW pill)

### Previously-confirmed (carry-over)
- ✅ Freemium UI scaffolded: 4 frame tabs + lock badges + PaywallModal
- ✅ `/templates` browse screen: PREMIUM/FREE pills, paywall on locked tap
- ✅ 4-tab category filter w/ count badges + smooth LayoutAnimation
- ✅ Sales-sheet caption overlay (Title/Size/Price) on Skia exports
- ✅ Brand polish: gold/charcoal switch + gold NEW pills
- ✅ Backend `$set` authoritative for `sortWeight`, `isPremium`, `isFreemium`
- ✅ DEV_PREMIUM_BYPASS flag holding paywall off during catalog QA

## Next Session — Resume Plan
1. **🟢 Fine-Tune Canvas Placement ✅ COMPLETE (2026-06-15-b)**
   - New `FineTuneOverlay.tsx` wraps the Skia canvas with simultaneous
     Pan + Pinch gestures (react-native-gesture-handler + Reanimated).
   - `placementTransform = {tx, ty, scale}` is centroid-anchored and
     applied UNIFORMLY to the destQuad's 4 corners BEFORE the
     homography solve, so artwork + mat + frame moulding move as ONE
     unified group while the room photograph stays anchored.
   - Strict aspect-ratio lock: uniform centroid scale + uniform
     translation = zero skew. No distortion, ever.
   - Gold corner reticles, X/Y/Scale HUD, Reset/Done buttons, and a
     "drag/pinch" instruction strip live OUTSIDE the captureRef
     subtree so view-shot exports stay clean.
   - Transform persists across mode exit; toolbar shows a dirty dot +
     Reset button when the placement diverges from identity.
1a. **🟢 Frameless-Donor Template Support ✅ COMPLETE (2026-06-15-d)**
   - `isFramelessTemplate: true` on `brutalist-pillar-hall.json` (only
     room so far with a baked-in physical frame).
   - Backend schema + frontend type + Skia renderer wired end-to-end.
   - Bug-fix pass in this session:
     · Fixed `TemplatedFramedPhoto.tsx` not passing `isFramelessTemplate`
       through to the Skia leaf (digital frame layers were still
       rendering on top of the donor's photographed frame).
     · Fixed Skia's `clip` rect being interpreted in post-matrix
       space — switched to a DISPLAY-space polygon Path clip wrapped
       AROUND the matrix Group so artwork pan/zoom now stays strictly
       confined to the donor frame's natural border (no overflow).
     · Frameless `destQuad` is locked to the donor opening — Fine-Tune
       (tx, ty, scale) is converted into source-space and applied to
       the artwork's `artRect` inside the matrix Group, so the
       artwork slides UNDER the fixed clip mask exactly as specced.
     · Tightened `brutalist-pillar-hall` `frameOpening` from a
       575×430 landscape bounding-box to the donor's TRUE 292×388
       portrait inner mat opening (272,173)→(564,561); `aspectHint`
       flipped to portrait.
2. **🟡 Paywall smoke test** — flip `DEV_PREMIUM_BYPASS = false`, confirm gold modal triggers on every locked tile + caption panel + Custom Studio entry
2a. **🟢 Custom Studio UNFROZEN ✅ COMPLETE (2026-06-15-e)**
   - Reversed the 2026-06-13-n freeze. Custom Studio is now a
     Premium-gated feature with a brand-new architecture:
     · OUT: 4-corner tap + Skia homography (too many edge-cases
       on real user walls — lighting, glare, perspective mismatch).
     · IN: Free-floating frame composite overlay on a static
       background photo. The user manually drags + pinches the
       frame package into place.
   - `react-native-gesture-handler` (`Gesture.Pan() + Gesture.Pinch()`,
     composed simultaneously) + `react-native-reanimated` shared
     values — architectural parity with `FineTuneOverlay.tsx`.
   - Translation clamped to ±60% canvas dims, scale clamped to
     [0.3, 3.0]. Centroid-anchored pinch so the artwork doesn't
     drift when zooming.
   - Premium gate honours both `DEV_PREMIUM_BYPASS` and
     `useProStatus().isPro`. Free users see a tasteful teaser
     screen with a single CTA into the existing `PaywallModal`.
   - Home screen CTA unfrozen — `cta-custom-studio` now routes
     to `/custom-studio` with a gold PREMIUM badge.
   - Export pipeline: `react-native-view-shot` `captureRef` on the
     canvas subtree, then `expo-sharing` for native share-sheet.
     HUD + toolbar live outside the capture ref so they never
     bake into the export.
3. **🟡 Roadmap P1**: Multi-artwork quick upload arrays (batch uploading)
3a. **🟢 P1 FOUNDATION ✅ COMPLETE (2026-06-15-f)**
   - `/app/frontend/src/lib/batchUpload.ts` — type system + worker-
     pool orchestrator (`uploadAssetPool`) with concurrency ceiling,
     onProgress streaming, atomic snapshots (no in-place mutation,
     React-state safe), failure isolation (one bad asset can't sink
     the rest), and `summariseBatch` aggregator. `MAX_BATCH = 25`.
   - `/app/frontend/src/lib/useBatchUpload.ts` — React hook owning
     the array. Wraps `expo-image-picker` with
     `allowsMultipleSelection: true` + dynamic `selectionLimit`
     computed at pick-time (race-safe). Dedupe on `localUri`.
     Exposes `pickArtworks / appendAssets / updateAsset / setAssets /
     removeAsset / clearAll` + derived `summary / isProcessing /
     isFull / remainingSlots`.
   - `/app/frontend/src/components/templated/BatchModeTray.tsx` —
     presentational shell: counter, remaining-slots pill, 3-up /
     5-up thumbnail grid with per-asset status overlays (idle /
     processing / success / failed), spinner + progress-bar
     overlays, ×-tap remove, action row (Add / Clear / Render &
     Export ZIP).
   - `/app/frontend/app/template-canvas.tsx` — wired the new
     mode-tabs row (SINGLE ARTWORK ↔ BATCH MODE) directly under
     the headline. Batch tab shows a live "{n}" badge whenever
     assets are staged. Render-loop hook is a stub Alert for now;
     the actual sequential Skia render-and-capture + JSZip
     compilation + system share-sheet pipeline lands in the next
     sprint slice (3b).
3b. **🟢 P1 RENDER PIPELINE ✅ COMPLETE (2026-06-15-g)**
   - `/app/frontend/src/lib/useBatchRenderPipeline.ts` — sequential
     render-and-capture orchestrator. For each staged asset:
     `updateAsset(status: "processing")` → `setArtworkUri(localUri)`
     + `setArtworkAspect(aspect)` → 320 ms breathing window for
     React commit + Skia paint + view-shot to settle → `captureRef`
     PNG tmpfile → `readAsStringAsync` base64 → `zip.file()` →
     `deleteAsync` tmpfile → `updateAsset(status: "success")`.
     Failure-isolated per asset (a single bad capture stamps
     `status: "failed"` and continues).
   - ZIP compilation: `zip.generateAsync({type:"base64"})` →
     `writeAsStringAsync` to `documentDirectory` →
     `Sharing.shareAsync` with `application/zip` mime + iOS UTI
     `com.pkware.zip-archive`.
   - Pre-batch artwork snapshot kept in two refs so the artist's
     original composition is restored after the run finishes (no
     "stuck on last batch artwork" UX dead-end).
   - Per-asset progress streamed into `useBatchUpload.updateAsset`
     so the `BatchModeTray` per-thumb veil + spinner + progress
     bar animates in real time.
   - Web fallback: surfaces a friendly Alert pointing to mobile
     (expo-file-system + expo-sharing semantics on web are too
     thin for a reliable ZIP+share-sheet experience).
   - Hardened `expo-file-system/legacy` import via a typed
     facade — SDK 53+ split the FS API and the subpath types
     aren't published.
4. **🟡 Roadmap P2**: Caption Engine (BL/BR/TL/TR positions +
   Minimal/Auction/Studio Sale presets)
4a. **🟢 MAT WIDTH PRESETS ✅ COMPLETE (2026-06-15-h)**
   - `/app/frontend/src/lib/matSizing.ts` — `MatSizePreset` type
     (`None | Thin | Standard | Museum`), `MAT_SIZE_LABELS`
     (`'Thin · 1"'`, `'Standard · 2"'`, `'Museum · 4"'`),
     `MAT_SIZE_INSET_FRACTION` (proportional for the curated
     canvas — Standard=0.06 matches the legacy
     `MIN_MAT_INSET_FRAC` so existing screenshots render
     identically), `MAT_SIZE_PX` (absolute display px for the
     Custom Studio overlay — 12/24/48), and
     `MAT_SIZE_PRESETS_VISIBLE` (Thin/Standard/Museum — `None`
     is orthogonal because the "No Mat" colour chip already
     produces edge-to-edge composites).
   - `TemplatedFramedPhoto.tsx` — `artworkInsetFraction` prop is
     no longer "legacy unused" but actively drives the
     centroid-anchored mat inset calculation.
   - `template-canvas.tsx` — added `matSize` state +
     `artworkInsetFraction` memo + the "WIDTH" chip row directly
     under the mat-COLOUR row (paired axes). Chip row disables
     when "No Mat" colour is active, with a "Edge-to-edge —
     width n/a" footnote so the affordance reads as intentional,
     not broken.
   - `custom-studio.tsx` — replaced the hardcoded
     `Math.max(14, baseFrameW * 0.08)` matPad with
     `MAT_SIZE_PX[matSize]`. Added its own "MAT WIDTH · {label}"
     selector row above the frame catalogue tray.
   - Visual verification (curated canvas): three screenshots
     across Thin / Standard / Museum show the artwork
     re-fitting inside an increasingly thick mat WITHOUT any
     distortion, aspect-ratio loss, or frame-bounding-box
     shift. Verification checklist item #3 (Layout Math) ✅.
4. **🟡 Roadmap P2 (a)**: Caption position chooser (BL / BR / TL / TR)
5. **🟡 Roadmap P2 (b)**: Caption presets dropdown (Minimal / Auction / Studio Sale)
6. **🟣 Roadmap P2**: Premium transparent watermarking on exports
7. **🔴 Roadmap P3 (frozen)**: iOS sRGB color-shift on native export (needs device)

---

## 1 · Asset Library Architecture (The Magic Numbers)

### Frames — Hard cap at **43**
Do NOT add new frames beyond the existing catalogue. The 43-frame
selector tray must surface as 4 categorised tabs in the UI:

| Tab # | Tab Label | Examples |
|---|---|---|
| 1 | **Modern Minimalist** | Black, White, Silver |
| 2 | **Classic Wooden** | Oak, Walnut, Ash, Mahogany |
| 3 | **Luxury Metal** | Rose Gold, Gunmetal, Brass, Champagne |
| 4 | **Ornate / Vintage** | Decorative carved, baroque, gilded |

### Interiors — Hard cap at **24 curated rooms**
Maximum 24 highly stylised rooms (currently we have 1 — Damask).
Future ingestion batches MUST slot into one of these 4 tabs:

| Tab # | Tab Label | Mood / Examples |
|---|---|---|
| 1 | **Exhibition & Gallery** | Minimalist museum walls, concrete studio tracks |
| 2 | **Residential Living** | Sofas, dining areas, bedroom headboards |
| 3 | **Luxury & Commercial** | Hotel lobbies, high-end cafés, corporate offices |
| 4 | **Textured Walls** | Damask (active), exposed brick, dark accent stone |

---

## 2 · Monetisation & Paywall Framework (Freemium Split)

### Free Tier — Open Access
- **3 standard rooms** (one from each of 3 different tabs, TBD curation choice)
- **4 basic frames:**
  - Standard Black
  - Standard White
  - Oak
  - Silver
- No paywall trigger when these are selected
- All other selections render a 🔒 lock badge over the chip / template card

### Premium Tier — Paywall Trigger
Tap on any of the following **must** trigger the subscription / unlock
modal wrapper (placeholder modal is fine until billing integration
lands):

- The active Damask Wallpaper room (premium-only)
- Any of the remaining 39 frame textures outside the 4 free frames
- Any future room added beyond the 3 free slots

The modal copy: clear, single CTA "Unlock Premium" (billing TBD).

---

## 3 · Core Principles for Future Incremental Features

### ❌ Do NOT build
- Custom canvas dragging
- 3D transformations of any kind
- Camera/library wall-photo input (Custom Studio remains frozen)

### ✅ Strict roadmap — high-value, marketing-focused
- **Multi-artwork quick upload arrays** for artists who want to mockup
  several works at once
- **Built-in text / label overlays** for artwork title, sizing, pricing
- **Premium transparent image watermarking** (toggleable; bound to
  the premium tier)

---

## 4 · Codebase Touchpoints (where these constraints land)

| Concern | File(s) |
|---|---|
| Frame catalogue (43 frames) | Backend seed at startup → `/api/frames`; consumed by `useFrameCatalog()` in `/app/frontend/src/lib/framesApi.ts` |
| Frame tab categorisation | TBD — add `category: "modern-minimalist" \| "classic-wooden" \| "luxury-metal" \| "ornate-vintage"` field on each frame manifest; group in `/app/frontend/app/template-canvas.tsx` chip tray |
| Template manifests (24 rooms) | `/app/backend/templates/manifests/*.json`; consumed by `/api/templates`; future templates dropped here |
| Template tab categorisation | TBD — add `category: "exhibition-gallery" \| "residential-living" \| "luxury-commercial" \| "textured-walls"` field on each template manifest |
| Free / Premium gating | TBD — add `isPremium: boolean` field on each frame + template manifest; gate UI in `template-canvas.tsx` chip tray + `/app/frontend/app/templates.tsx` template grid |
| Paywall modal | TBD — new `/app/frontend/src/components/PaywallModal.tsx` triggered by any locked tap |

---

## 5 · Frozen Items (do not touch)

- `app/custom-studio.tsx` route + entire WallCornerPicker pipeline
  (kept alive only for legacy import safety; home CTA disabled)
- `FramedPhoto.tsx` + `/editor` route — still powering legacy Saved
  / Hub / Certificate flows, do not remove
- iOS P3 → sRGB color shift on export — backlogged P3, defer

---

## 6 · Acknowledged & Live

This roadmap is the single source of truth for Mockup Studio.
Every future feature request must be benchmarked against it before
implementation. If a request contradicts these constraints, flag
back to the user before coding.
