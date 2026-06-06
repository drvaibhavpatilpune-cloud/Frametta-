# FrameCraft — Frame Quality Ruleset (NON-NEGOTIABLE)

> **Status:** Locked 2026-06-06. This document supersedes any prior render-engine
> recommendation. Every frame asset that ships in production MUST clear this bar.
> The rule is **fewer frames, but every frame collector-grade.**

## Objective

Generate premium frame assets for FrameCraft that look like **real
manufactured frames photographed in a professional studio**. Users must
instantly perceive each frame as a physical object — collectible, expensive,
gallery-grade.

> **Do NOT repeat previously observed frame-generation mistakes.**

---

## 🚫 FORBIDDEN — auto-reject any candidate hitting any of these

### 1. NO STICKER FRAMES
- Frame must never look like a flat 2D border.
- Visible depth, thickness, bevels, edge transitions, realistic construction required.
- User must immediately perceive the frame as a physical object.

### 2. NO CLIPART LOOK
- No vector-art appearance.
- No synthetic decorative patterns.
- No cartoon carvings.
- No low-detail ornamentation.

### 3. NO FLOATING FRAME EFFECT *(rendering bug, not the category)*
- Frame must visually connect to the artwork.
- Artwork should appear mounted inside the frame.
- Never look like a border pasted on top of the image.

### 4. NO FAKE GOLD
- No bright yellow gold.
- No saturated orange gold.
- No plastic gold.
- No glitter gold.
- No metallic gradients that look computer-generated.

### 5. NO CHEAP DECOR STORE LOOK
- No budget furniture-store aesthetics.
- No mass-market poster-frame appearance.

### 6. NO THIN UNREALISTIC EDGES
- Frame profile must have believable thickness.
- Minimum visual depth must be clearly visible.

### 7. NO DUPLICATES
- Each frame must have a unique silhouette and personality.

---

## 🏛️ Premium Gold Frame Requirements

**Target inspiration:**
- Museum-quality European gallery frames
- Sotheby's auction presentation
- Christie's exhibition framing
- Fine-art restoration framing
- Classical oil painting presentation

**Approved gold finishes:**
- Antique gold
- Aged gold
- Champagne gold
- Burnished gold
- Gilded bronze-gold
- Patinated gold

**Required surface details:**
- Hand-carved appearance
- Fine ornamentation
- Crisp relief details
- Natural wear patterns
- Realistic metallic reflections

---

## ✅ REALISM CHECKLIST (every frame must satisfy ALL)

- [ ] Physical depth
- [ ] Inner bevel
- [ ] Outer bevel
- [ ] Realistic shadowing
- [ ] Dimensional corners
- [ ] Material texture
- [ ] Edge highlights
- [ ] Subtle imperfections

> **Test at 300% zoom — realism must hold.**

---

## 🎯 PRIORITY ACQUISITION ORDER (locked 2026-06-06)

Asset-procurement effort is sequenced in three tiers. **Tier 1 ships
first.** Each tier completes (or near-completes) before the next is
opened, so the catalogue grows in coherent waves rather than scattered
across families.

### Tier 1 — ship first

- **Gallery Black**
- **Gallery White**
- **Champagne Gold**
- **Museum Cream** *(already drafted — `museum-cream-bevel`)*

### Tier 2 — once Tier 1 is in donor pipeline

- **Heritage Silver** *(already drafted — `heritage-silver-baroque`, verification pending)*
- **Collector Walnut expansion** *(already drafted — `walnut-gallery-matte`)*
- **Forest Green Museum expansion** *(already drafted — `forest-green-museum`)*

### Tier 3 — last

- Additional Mahogany variants
- Additional Scandinavian variants

> **Philosophy:** "A rejected frame improves the catalogue if it
> protects overall quality." The catalogue should feel **intentionally
> curated**, not exhaustively populated. Maintain conservative
> acceptance — a high rejection rate is healthy.

---

## 🎯 PREMIUM FRAME CATEGORIES (target archetypes)

### A) Museum Gold
- Baroque
- Rococo
- Antique carved
- Exhibition gold

### B) Dark Walnut
- Museum walnut
- Mahogany
- Collector-grade wood

### C) Metal Gallery
- Bronze
- Gunmetal
- Champagne metal
- Brushed silver

### D) Scandinavian
- Oak
- Ash
- Minimal white oak

---

## 🧪 QUALITY GATE — 7 questions before any asset ships

Before accepting any frame, the curator MUST be able to answer **YES** to all:

1. Would this look believable in a **luxury art gallery**?
2. Would this look convincing **beside a $10,000 painting**?
3. Does this look like a **physical frame** rather than a digital border?
4. Does the frame have **real depth and construction**?
5. Would a user **instantly perceive it as premium**?
6. **Does the artwork remain the hero?** — if the viewer notices the
   frame BEFORE the artwork, reject or downgrade.
7. **Would a professional gallery realistically choose this pairing?**
   — evaluate the **Artwork + Mat + Frame** as a complete presentation
   system, not the frame in isolation.

> Any NO → reject and regenerate. **No exceptions.**

### Q7 — examples of valid vs invalid pairings

| ✅ Valid (gallery would choose)       | ❌ Invalid (gallery would never choose) |
|--------------------------------------|----------------------------------------|
| Museum cream + watercolor            | Heavy baroque silver + minimalist sketch |
| Collector walnut + landscape oil     | Ornate gold + modern poster art        |
| Gallery black + photography          | Decorative carving + delicate botanical study |

### Q7 → General Collection vs Specialist Collection

If a frame only works with a NARROW artwork segment → **keep it**, but
classify as **Specialist Collection** (schema field
`collectionScope: "specialist"`). Specialist frames are NEVER surfaced
as defaults — they only appear when the artwork tags match. This
prevents visually dominant frames from being over-recommended.

The default scope for any new entry is `general`. Set
`collectionScope: "specialist"` only when the frame fails Q7 with most
artwork but passes Q7 with one narrow segment.

### Q7 → `recommendationWeight` — the tiebreaker

When multiple frames clear all 7 quality questions AND are scope-eligible
for the artwork, the system still needs a way to choose the **most
likely to satisfy the user**. That tiebreaker is
`recommendationWeight` (0.0 → 1.0), curator-assigned per entry.

**Default sort order for any recommendation surface:**
1. Quality-gate pass
2. `collectionScope` eligibility (artwork tags vs frame tags)
3. `recommendationWeight` DESC

**Calibration guide (curator judgement, not a hard constraint):**

| Frame quality                | Suggested weight |
|------------------------------|------------------|
| Best-universal default       | 0.95–1.00        |
| Strong everyday choice       | 0.85–0.95        |
| Solid sub-family alternative | 0.70–0.85        |
| Acceptable but situational   | 0.50–0.70        |
| Specialist (default cap)     | **≤ 0.50**       |
| Highly specialist            | 0.20–0.40        |

> **Goal:** prevent rare specialist frames from dominating suggestions
> even when technically eligible. *The best frame is not always the
> most interesting frame — it is the one most likely to help the
> artwork succeed.*

---

## 🔧 Render-engine consequences (binding)

This ruleset materially changes the engine recommendation matrix. The
prior "procedural is fine for sub-families" guidance is **superseded**.

### Tier hierarchy — authoritative (locked 2026-06-06)

| Tier        | Procedural? | ninePatch? | Notes |
|-------------|-------------|------------|-------|
| `free`      | ✅ ALLOWED  | ✅ Allowed | Minimal / Scandinavian / honest-flat / simple metal aesthetics only. |
| `pro`       | ⚠️ Only if intent is **genuinely flat/minimal** | ✅ Preferred | Any pro frame attempting to **simulate luxury materials** must be flagged and re-classified `luxury` + `ninePatch`. |
| `luxury`    | ❌ FORBIDDEN | ✅ REQUIRED | Real photographed donor assets preferred. No procedural luxury simulations. |
| `exclusive` | ❌ FORBIDDEN | ✅ MANDATORY | Real photographed donor MANDATORY. Must pass all 5 quality-gate questions. **Auto-reject** if it reads as a digital border, sticker, clipart, or synthetic luxury effect. |

### Tiebreaker rule (locked 2026-06-06)

> **When uncertain between procedural and ninePatch — choose ninePatch.**

A premium frame that looks slightly imperfect but **physically real**
is preferable to a mathematically perfect procedural frame that feels
artificial.

This rule applies at every classification decision — promotion to
must-have, sub-family expansion, render-engine assignment. The bias is
always toward physical realism.

**Concrete restrictions:**
- No gold frame ships as procedural. Period.
- No ornate / baroque / rococo / carved frame ships as procedural.
- No "premium walnut" (collector-grade) ships as procedural — `ninePatch` only.
- A staged draft entry with `tier ∈ {luxury, exclusive}` and `renderEngine: "procedural"` is automatically rejected at the QUALITY GATE.

---

## 🤝 Curation philosophy alignment

This ruleset reinforces — does NOT replace — the prior locked policies:

- **Variety-first** (2026-06): never merge frames just because they share
  a color family. *(Still in effect.)*
- **Distinctiveness-first** (2026-06): 50 truly distinct > 150 minor
  variations; classify every reference as `new-family` /
  `new-sub-family` / `variant`. *(Still in effect.)*
- **NEW — Realism-first** (this ruleset, 2026-06): collector-grade
  realism is the price of admission to the catalogue. Fewer frames,
  every one expensive-looking.

---

## Audit — existing live catalogue (8 procedural frames)

Locked 2026-06-06.

### ✅ Procedural-safe (passes the gate — flatness IS the aesthetic)

- `scandinavian-oak`
- `scandinavian-ash`
- `gallery-minimal-aluminum`
- `deep-black-shadowbox`

These four stay on the procedural pipeline indefinitely. They satisfy
all 5 quality-gate questions because their archetype is genuinely flat
/ minimal / honest.

### 🔄 Priority Upgrade Candidates — scheduled `ninePatch` upgrade

These four ship as procedural ONLY as the launch starter set. They
will be **upgraded to `ninePatch` as soon as donor assets arrive**.
Under the new tier hierarchy they read as collector-grade
presentations that procedural cannot honestly reproduce.

- `museum-heritage-bronze` — heritage gold cannot be rendered procedurally
- `mahogany-collector` — collector hardwood requires real grain photography
- `traditional-cream-gallery` — museum cream gesso depth not achievable procedurally
- `editorial-walnut` — collector walnut grain requires real photography

When the photographed donor for any of these arrives:
1. Drop `frame.png` into `assets/<id>/`
2. Flip `renderEngine` from `procedural` → `ninePatch` in the manifest
3. Set `renderConfig.borderInset`, `assetWidth`, `assetHeight`
4. Run the 5-question QUALITY GATE
5. Promote `status` to `published`
