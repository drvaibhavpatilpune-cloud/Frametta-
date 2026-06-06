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

## 🧪 QUALITY GATE — 5 questions before any asset ships

Before accepting any frame, the curator MUST be able to answer **YES** to all:

1. Would this look believable in a **luxury art gallery**?
2. Would this look convincing **beside a $10,000 painting**?
3. Does this look like a **physical frame** rather than a digital border?
4. Does the frame have **real depth and construction**?
5. Would a user **instantly perceive it as premium**?

> Any NO → reject and regenerate. **No exceptions.**

---

## 🔧 Render-engine consequences (binding)

This ruleset materially changes the engine recommendation matrix. The
prior "procedural is fine for sub-families" guidance is **superseded**.

| Tier in catalogue          | Required engine                                |
|----------------------------|------------------------------------------------|
| `luxury` / `exclusive`     | **`ninePatch` from photographed source** OR `custom` photographed asset. Procedural NEVER permitted. |
| `pro`                      | **`ninePatch` strongly preferred.** Procedural permitted ONLY if the archetype is genuinely flat (Scandi minimal oak / matte aluminum hairline) AND it clears the 5-question gate. |
| `free` (starter set)       | Procedural permitted for restrained Nordic-modern / minimal-black / contemporary-metal where flatness IS the aesthetic. Anything ornate / gilded / carved must be `ninePatch`. |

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

The 8 production frames currently ship as `procedural`. Under this
ruleset, **most of them are at risk of failing the QUALITY GATE** when
audited at 300% zoom. They are tolerated as the launch starter set
because (a) the procedural pipeline is locked-in and bug-free, and
(b) they cover the minimal-modern aesthetic where flatness is honest.

Recommended upgrade path (separate from incoming references):
- `museum-heritage-bronze` → upgrade to `ninePatch` photographed donor (FAILS gate as procedural — heritage gold cannot be rendered procedurally).
- `mahogany-collector` → upgrade to `ninePatch` (collector-grade wood requires real grain photography).
- `traditional-cream-gallery` → upgrade to `ninePatch` (museum cream gesso depth not achievable procedurally).
- `editorial-walnut`, `walnut-gallery-matte` (draft) → upgrade to `ninePatch` (collector walnut requires real grain).
- `scandinavian-oak`, `scandinavian-ash`, `gallery-minimal-aluminum`, `deep-black-shadowbox` → procedural acceptable for the launch starter set (flatness is the aesthetic).

The upgrade is **scheduled** but **not blocking** — incoming
references are the priority; existing procedural frames stay live
until premium assets land.
