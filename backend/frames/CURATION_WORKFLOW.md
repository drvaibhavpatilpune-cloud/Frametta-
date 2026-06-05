# FrameCraft — Frame Curation Workflow (Phase 1)

This document describes the **curation-first workflow** the team is using
to grow the frame catalogue from 8 frames to 100+ then 300+. Curation
happens BEFORE any production PNG assets are sourced.

---

## Goal

Convert a stream of visual references (Pinterest, Etsy, Creative Market,
brand sites, museum photos) into **structured manifest entries** so
that — by the time production assets are commissioned — every frame
already has:

- Final `id` (slug)
- Category + Collection assignment
- Render-engine recommendation
- Priority ranking
- Drafted name, colorFamily, mouldingWidth, tags, recommendedArtworkType

The manifest entries live in `frames/manifests/<category>.json` with
`status: "draft"` so they are visible to the curator but **never
surface in the runtime app** until they are promoted to `published`.

---

## The 6-step rubric per reference

For every reference I am sent, I produce:

| # | Output                  | Notes                                         |
|---|-------------------------|-----------------------------------------------|
| 1 | **Category assignment** | One of the 15 v2 categories                   |
| 2 | **Collection assignment** | One of the 12 collections (collections.json) |
| 3 | **Render engine**       | `procedural` / `ninePatch` / `custom`         |
| 4 | **Priority**            | `must-have` / `nice-to-have` / `future`       |
| 5 | **Duplicate flag**      | Near-duplicate of existing entry?             |
| 6 | **Draft manifest entry**| JSON object appended to `manifests/<cat>.json`|

### How I pick the render engine

| Engine     | When to recommend                                                           |
|------------|-----------------------------------------------------------------------------|
| `procedural` | Simple flat / stepped profile, single-color or single material tone        |
| `ninePatch`  | Detailed moulding ornament, carved profile, multi-material edge texture    |
| `custom`     | Hand-carved, gold-leafed, ornate baroque — requires photographed source    |

### How I pick the priority

| Priority      | Heuristic                                                              |
|---------------|------------------------------------------------------------------------|
| `must-have`   | Fills a current category gap OR an artist-survey-requested archetype   |
| `nice-to-have`| Aesthetic variation of an existing must-have (different wood, color)   |
| `future`      | Seasonal / experimental / outside the launch 12 collections            |

---

## 📌 Curation policy — variety-first (user directive)

Locked in 2026-06: bias the catalogue toward **artistic variety**, not
technical minimalism.

### Hard rules

1. **DO NOT merge frames just because they share a color family.**
   Walnut #3D2A1F and Walnut #4A3C31 are NOT duplicates — they serve
   different artist audiences (sharp editorial vs warmer traditional).
2. **Only merge** if an artist would reasonably consider two frames
   **interchangeable** in their workflow. When in doubt — keep both.
3. **Default to keeping** the new reference as a sibling entry. The
   draft mechanism makes promotion / demotion cheap.
4. **Five meaningful walnut families > one generic walnut frame.**
   Same applies to oak, gold, silver, white, black, etc.

### Buyer-psychology splits

| Category sibling pair           | Why they stay separate                              |
|---------------------------------|-----------------------------------------------------|
| `natural-wood` vs `mahogany-wood` | Pale/honest grain vs deep collector hardwood       |
| Editorial-sharp vs Gallery-soft | Sharp corners + dark stain vs softer corners + warmer brown |
| Antique-gilt vs Champagne       | Heritage warm gold vs modern cool gold              |
| Shadowbox vs Floating           | Recessed depth vs airy gap                          |

### Natural-wood vs Mahogany-wood — explicit charter

- **Natural Wood**: oak, ash, maple, birch, Scandinavian woods.
  Lighter / honest / Nordic-warm. Buyer = modern, watercolor, photo,
  landscape.
- **Mahogany Wood**: deeper red-brown hardwoods, collector-oriented.
  Buyer = traditional gallery, oil-painting, portrait, fine-art.

### When in doubt during curation

Ask: "Would an oil-portrait collector and a Scandinavian-photo
minimalist BOTH reach for the same frame?" If no → keep separate.

---

## Submission format for visual references

When sending references, please use any of these formats — I will
parse them either way:

### Format A — text only
```
1. https://www.pinterest.com/pin/xxx — "ornate gold museum"
2. https://www.etsy.com/listing/yyy — "deep walnut floater"
…
```

### Format B — attached images
Drop the images and (optionally) a one-line description for each.
I'll OCR / vision-parse and apply the rubric.

### Format C — verbal description
Just describe the frame ("oak floater with 18mm rim, raw grain, mat
inset 22mm cream") and I'll draft the manifest entry.

For each I'll respond with the 6 outputs above plus an updated
`manifests/<category>.json` diff.

---

## Curation status lifecycle

```
draft   ──promote──▶  preview  ──ship──▶  published
   │                                          ▲
   └──────────reject──▶ archive ◀─────────────┘
```

- **draft** — reference captured, manifest entry sketched. Never in app.
- **preview** — assets in hand (proof-of-concept render), QA pending.
  Visible to internal preview builds only.
- **published** — live in the Library.

The Pydantic loader enforces this — entries with `status: "draft"` or
`"preview"` are skipped at runtime and only visible via the curator
endpoint `GET /api/frames/curation` (gated by `X-Curator-Token`).

---

## Manifest entry template (draft mode)

```jsonc
{
  "id": "ornate-gilt-baroque-museum",          // slug
  "name": "Ornate Gilt Baroque",                // display name
  "status": "draft",                            // ← hidden from app
  "priority": "must-have",                      // or "nice-to-have" / "future"
  "tier": "luxury",                             // free | pro | luxury | exclusive
  "frameStyle": "Baroque Gilt",                 // archetype
  "colorFamily": "gold",                        // search/filter key
  "colorHex": "#B89F5D",                        // primary hex
  "mouldingWidth": "gallery",                   // thin | medium | thick | gallery
  "mouldingWidthPx": 38,
  "thickness": "gallery",
  "recommendedMat": "cream",
  "recommendedArtworkType": ["oil-painting", "portrait", "fine-art"],
  "designerCollection": "museum-heritage",
  "releaseVersion": "1.0",
  "tags": ["ornate", "baroque", "gilt", "carved", "palace"],
  "featured": false,
  "popularityRank": 50,
  "renderEngine": "ninePatch",                  // ← curator's recommendation
  "renderConfig": {
    "assetWidth": 1024,
    "assetHeight": 1024,
    "borderInset": 110                          // estimate — refined when asset lands
  },
  "collection": "ornate-classical",             // ← cross-cutting collection
  "collectionsExtended": [],
  "referenceUrl": "https://example.com/source-image.jpg",
  "curatorNotes": "Near-duplicate of museum-heritage-bronze but ornate; promote if user requests baroque finish."
}
```

When the PNG asset lands later, the only edits needed are:
1. Drop `frame.png` into `assets/<id>/`
2. Refine `borderInset` to the actual transparent-window pixels
3. Flip `status` from `"draft"` to `"published"`

That's it. No code touch.

---

## Cross-cutting collections vs categories

- **Category** — one per frame. Drives the Library tab strip
  (visual archetype: Mahogany Wood, Shadowbox, Museum, …).
- **Collection** — curatorial / marketing grouping. Cross-cuts
  categories. A frame can belong to ONE primary collection
  (`collection`) and optionally MORE through `collectionsExtended`.

Example: a particular oak floater could be in `category: "floating-frame"`
and `collection: "watercolor-society"` so it appears in both the
Floating Frame tab AND the Watercolor Society marketing carousel.

---

## API surface (already shipped)

- `GET /api/frames/categories` — 15 categories
- `GET /api/frames/collections` — **NEW** — 12 collections
- `GET /api/frames/popular` — popular frames (published only)
- `GET /api/frames/recent` — recently used (published only)
- `GET /api/frames/search?category=&tier=&colorFamily=&artworkType=` — search
- `GET /api/frames/curation` — **CURATOR ONLY** — full draft / preview / published set
  (gated by `X-Curator-Token` env)
