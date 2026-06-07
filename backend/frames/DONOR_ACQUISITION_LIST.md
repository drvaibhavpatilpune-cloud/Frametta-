# Frame Donor Acquisition List — Ornate Families

> **Purpose**: Specifies the donor PNG assets required to unlock the
> ornate-family drafts in the FrameCraft catalog. These families
> cannot be authored procedurally without violating
> `FRAME_QUALITY_RULESET.md` (sticker / clipart / fake-gold failure
> modes). They remain `status: draft` until the donor specifications
> below are met.
>
> **Out of scope**: actual sourcing. The agent does NOT autonomously
> source donor assets. User supplies candidate PNGs; agent validates
> and extracts.
>
> **Status**: Drafted 2026-06-07 by main-agent. Locked once user
> reviews.

---

## Donor PNG specification (applies to every family below)

| Property | Requirement |
|---|---|
| Format | PNG-32 with **transparent center window** (alpha = 0 inside the artwork aperture, fully opaque on the frame itself) |
| Resolution | ≥ 1600 × 1600 px, frame fully within bounds (no cropping at edges) |
| Aspect ratio | Square 1:1 source preferred (the ninePatch slicer adapts to all output aspects from a square donor) |
| Center window | Rectangular, axis-aligned, centred. Aperture/outer ratio between 0.45 and 0.65 (i.e. frame moulding occupies ~17–28% of one edge on each side) |
| Lighting | Single dominant light source, soft (no harsh hotspot); shadow falls inside the moulding's stepped profile, not on the wall |
| Background | Pure transparent. No wall, glass, mat, or artwork visible inside the aperture |
| Colour space | sRGB, embedded ICC profile |
| Compression | Lossless PNG only — no JPEG re-encoding artefacts |
| Capture angle | Square-on (camera plane parallel to frame plane). Vertical lines within ±1.5° of true vertical |
| Provenance | Owned / commissioned / licensed (CC0 acceptable). No screenshots of vendor catalogues |
| Cleanliness | No watermarks, no SKU tags, no signage, no fingerprints, no visible dust |
| Corner symmetry | All four corners of the frame must show the same mitre / carving — the ninePatch slicer assumes 4-fold symmetry |

For each family the slicer also needs **one corner detail crop** (a
~512 × 512 square showing the top-left corner at high resolution) to
validate that the corner geometry survives the slice. This is captured
from the main donor PNG, not a separate file.

---

## Family 1 — Heritage Gold

**Current draft entries:** `heritage-gold`, `luxury-heritage-gold`,
`antique-gold`, `champagne-gold`

**Target moulding** *(visual target — not a hard spec)*:
- Width: 22–28 mm on a 60 cm artwork (≈ 7–9% of edge)
- Profile: stepped or compound classical with one fluted inner band
- Finish: aged gilt with visible patina / gentle wear pattern; NOT
  high-polish costume gold
- Tone family: warm gold (`#B89455` – `#D2B57A` mid-tones)
- Corner: 45° mitre with continuous moulding (carved decoration is
  acceptable but NOT required at this tier; a clean stepped classical
  profile is sufficient)

**Reference screenshots already in pool:** `IMG_3494`, `IMG_3537` (and
visually similar ornate-gold variants in the 3537–3550 range)

**Variants to extract from a single donor** *(if the donor permits)*:
- Light tone → `champagne-gold`
- Mid tone → `heritage-gold`
- Aged darker tone → `antique-gold`

A single high-quality donor with two HSL-shifted variants can unlock
three drafts.

**Acceptance bar** *(eye test, two reviewers)*:
- Reads as physically real gilt — *not* yellow plastic, *not* metallic
  gradient, *not* glitter
- Surface micro-relief visible at 100% view
- Patina shows tonal variation across the moulding, not a single hex
  fill

---

## Family 2 — Baroque Gold (Ornate)

**Current draft entries:** `baroque-gold-ornate`

**Target moulding**:
- Width: 28–40 mm on a 60 cm artwork (more dominant than Heritage)
- Profile: **carved** — leaf / acanthus / shell / floral relief along
  the moulding length
- Finish: gilded with relief shadow catching depth
- Tone: warmer gold than Heritage (`#C29850` – `#D9B96E`)
- Mitre / corner: ornate corner cartouche acceptable; carved scrollwork OK
- Glaze: gentle red-brown bole showing through the gilt highlights

**Acceptance bar**:
- Carved relief reads as *physical* carving (light + shadow on relief
  surfaces), not a printed pattern
- Each corner carving identical (4-fold symmetry — required by
  ninePatch)

**Risk note**: Baroque is the highest-difficulty family. If a
suitable donor is not available, `baroque-gold-ornate` should remain
draft indefinitely rather than ship a half-credible version.

---

## Family 3 — Ornate Silver / Heritage Silver

**Current draft entries:** `heritage-silver`

**Target moulding**:
- Width: 22–28 mm
- Profile: stepped classical, fluted or with a thin inner bead
- Finish: aged silver with cool patina (oxidised highlights, *not*
  bright chrome)
- Tone: `#B8B7B0` – `#D5D3CC` mid-tones with subtle cool darker
  shadows in the relief
- Corner: 45° mitre with continuous moulding

**Reference screenshots already in pool:** `IMG_3495`, `IMG_3516`,
`IMG_3547` (and visually similar `IMG_3503` / `IMG_3508`-style if
they exist)

**Acceptance bar**:
- Reads as *aged silver leaf*, not brushed-aluminium
- Cool oxidised highlights, *not* warm gold-cast
- No high-polish chrome look (rejected immediately)

---

## Family 4 — Museum Bronze Premium

**Current draft entries:** `museum-bronze-premium`

> Note: the flat-stepped procedural `museum-heritage-bronze` is
> already published. This donor family is for the *premium* aged-bronze
> variant with visible aged-bronze patina and deeper relief.

**Target moulding**:
- Width: 22–28 mm
- Profile: stepped with a thin inner liner channel
- Finish: aged bronze (warm dark with gold highlights at the relief
  peaks)
- Tone: `#6E5635` – `#967A52` mid-tones; deeper shadows in the relief
- Liner: thin inner dark channel (3–5 mm visible)

**Reference screenshots already in pool:** `IMG_3537`, `IMG_3538`

**Acceptance bar**:
- Reads as *real* aged bronze — warm patina, slightly green-tinged
  highlights in the deepest relief shadow
- Procedural Museum Bronze stays published; donor variant becomes the
  premium pro option

---

## Family 5 — Burl Walnut (Collector)

**Current draft entries:** `burl-walnut`

**Target moulding**:
- Width: 22–28 mm
- Profile: flat or shallow stepped
- **Finish**: burl figure (irregular swirling grain pattern, NOT
  straight-grain) — this is the entire point of the family
- Tone: `#3D2A1F` – `#7A4C2E` warm walnut range with the burl
  contrast clearly visible
- Mitre: 45° with grain continuing across the corner

**Reference screenshots already in pool:** `IMG_3550`

**Acceptance bar**:
- Burl figure is unmistakable at 100% view — irregular swirls / eyes /
  feather-grain
- Not a straight-grain walnut with noise (auto-reject — that's just
  Walnut Gallery with extra steps)
- High-resolution required so the burl pattern doesn't degrade when
  tiled

**Risk note**: Burl is the lowest-effort to validate visually — the
swirls are either there or they aren't. Easiest of the seven families
to evaluate.

---

## Family 6 — Luxury Collector (catch-all)

**Current draft entries:** `ebony-black`, plus the Heritage Silver /
Heritage Gold / Museum Bronze Premium / Burl Walnut entries above

> **`ebony-black`** specifically is a flat ebony lacquer — procedurally
> close to credible, but the user-supplied direction keeps the entire
> Luxury Collector category as draft to maintain category-level
> coherence. Procedural ebony will be reconsidered for promotion ONLY
> if no donor is forthcoming AND the entire category stays at 0
> published.

**`ebony-black` donor spec** *(if ever sourced)*:
- Width: 22 mm
- Profile: stepped, with thin inner liner
- Finish: high-gloss ebony lacquer — the micro-sheen across the moulding
  is the whole sell
- Tone: `#0A0A0B` – `#1F1F22`

---

## Family 7 — Champagne Gold (variant of Heritage Gold)

Covered under Family 1.

---

## Procurement priorities (recommended order)

If donor budget is limited, acquire in this order — highest user value
first:

| Priority | Family | Why first |
|---|---|---|
| **1** | Heritage Gold (Family 1) | Unlocks 3 drafts (heritage / antique / champagne) from a single donor + HSL variants. Highest ROI. Oil Painting category gets +3 published. |
| 2 | Ornate Silver (Family 3) | Unlocks the only Heritage Silver draft; Luxury Collector category begins to populate. |
| 3 | Museum Bronze Premium (Family 4) | One donor, one draft. Smaller unlock but procedural Museum Bronze sets the right colour memory in users' heads. |
| 4 | Burl Walnut (Family 5) | One donor, one draft. Easiest to validate. |
| 5 | Baroque Gold (Family 2) | Highest difficulty bar; defer until donor pipeline is proven on Families 1–4. |
| 6 | Ebony Black | Lowest priority — procedural is *close* to credible if all else fails. |

---

## What ships after each donor lands

| Donor delivered | Drafts that flip to published |
|---|---|
| Heritage Gold donor (+ HSL variants) | `heritage-gold`, `antique-gold`, `champagne-gold`, `luxury-heritage-gold` |
| Ornate Silver donor | `heritage-silver` |
| Museum Bronze Premium donor | `museum-bronze-premium` |
| Burl Walnut donor | `burl-walnut` |
| Baroque Gold donor | `baroque-gold-ornate` |
| Ebony Black donor (or decision) | `ebony-black` |

Total unlocks: **9 drafts** → moves the catalog from 42 to **51
published** when all donors land. The Oil Painting and Luxury
Collector categories transform from "thin" to "premium-anchored."

---

## Workflow after a donor lands

1. Drop the donor PNG into `/app/backend/frames/assets/<frame-id>/frame.png`
2. Run the existing ninePatch slicer to extract corner / edge / centre slices
3. Flip the corresponding manifest entry's `renderEngine` from `procedural` → `ninePatch` and `status` from `draft` → `published`
4. Restart backend; the frame appears in the live Library

No code changes required — the loader already supports ninePatch
engines (the contract is in `frame_catalogue_loader.py`).
