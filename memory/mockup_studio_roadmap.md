# 🗺️ Mockup Studio — Definitive Product Roadmap

**Locked-in:** 2026-06-14-f (Session paused for weekend)
**Status:** Authoritative. All Mockup Studio work moving forward must
adhere to this blueprint without deviation. Custom Studio (3D wall
camera path) is permanently FROZEN — do not invest dev cycles here.

## Session Status (2026-06-14)
- ✅ Freemium UI scaffolded: 4 frame tabs + lock badges + PaywallModal
- ✅ `/templates` browse screen: PREMIUM/FREE pills, paywall on locked tap
- ✅ Batch 1 ingested (3 of 24 targeted templates):
  - Gallery Spotlight Hall (Exhibition · FREE)
  - Grey Armchair Living Room (Residential · FREE)
  - Wooden Bench Foyer (Textured · PREMIUM)
  - Damask Wallpaper Interior (Textured · PREMIUM, legacy)
- ✅ `/templates` 4-tab filter (Exhibition / Residential / Luxury / Textured)
  with count badges + "Coming Soon" empty state for Luxury
- ✅ Backend seed logic now treats `isFreemium` + `category` as
  authoritative via `$set` (was sticky on `$setOnInsert`)

## Next Session — Resume Plan
1. **Ingest Luxury & Commercial starter assets** (user will drop)
2. **Bulk Batch 2** to fill remaining 20+ rooms toward the 24 cap
3. **Roadmap P1**: Multi-artwork quick upload arrays
4. **Roadmap P2**: Title/size/price text overlay on exported mockup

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
