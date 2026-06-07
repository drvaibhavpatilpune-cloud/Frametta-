# Renderer Enhancement Proposal — Finish-Differentiation Layer

> **Status:** Scoping only. No implementation in this pass.
> **Approved by:** User directive 2026-06-07.
> **Goal:** Unlock visual distinction between *brushed*, *satin*, and *matte*
> metal finishes (and lay groundwork for *acrylic clear* and *polished*) at
> the same base colour, without donor assets.

---

## 1. Current state

`FramedPhoto.tsx` consumes a `RenderConfig` with these visually-relevant
fields:

```ts
{
  color: "#B5B5B3",
  accentTone: "#D6D5D2",
  bevelColor: "rgba(255,255,255,0.18)",
  finish: "brushed",        // ← currently informational only
  material: "matte-aluminum",
  materialOverlay: undefined,
  materialTint: "#B5B5B3",
  profile: "flat",
  // …
}
```

The `finish` field is read but only used as a string tag in some
material-overlay routing. **Two frames at the same `color` with different
`finish` values render almost identically** — proven by the audit:
*Satin Silver* (`#D0D2D5`, finish `satin`) and *Brushed Silver* (`#B5B5B3`,
finish `brushed`) have only colour-distance separation, not finish
separation. That's why Satin Silver landed as C-grade.

The same constraint blocks:
- Matte Champagne vs (hypothetical) Brushed Champagne
- Frameless Acrylic vs (hypothetical) Matte Acrylic
- Future Polished Brass vs Brushed Brass once donors arrive

---

## 2. Proposed enhancement: `FrameFinishLayer`

A new declarative overlay layer composed on top of the existing frame
moulding. Each `finish` value maps to a deterministic, parameter-driven
visual treatment.

### Finish vocabulary

| finish | Visual treatment | Renderer mechanic |
|---|---|---|
| **matte** | Even, no specular. Slight low-frequency tonal variation. | Static noise pattern at 6–8% opacity, no highlight band. |
| **satin** | Soft diffuse highlight band across moulding width. | Single linear-gradient band, 12–18% opacity, ~25% of moulding width, soft falloff. |
| **brushed** | Directional micro-streaks parallel to moulding length. | Repeating high-frequency striped gradient, 8–12% opacity, 1–2 px stripe pitch at render scale. |
| **polished** *(future)* | Sharp narrow specular highlight. | Single narrow gradient band, 25–35% opacity, ~8% of moulding width. |
| **acrylic-clear** *(future)* | Faint edge-light suggesting transparent acrylic. | Two-stop gradient on the inner moulding edge only, 20% opacity, near-white. |
| **lacquer** *(future)* | Deep mirror sheen for ebony/luxury. | Wide soft gradient band with cooler tone shift, 18–22% opacity. |

`finish` is *additive* to the base render — the existing colour, bevel,
material overlay, mat, and profile all remain. The finish layer only
modifies how the moulding's *surface* reads.

### Why this works in React Native

React Native's `View` + `LinearGradient` (from `expo-linear-gradient`,
already in the deps) is enough. Brushed streaks compile to a tiny
`LinearGradient` with many stops or a tileable pattern; satin to a single
gradient stop; matte to a low-opacity image asset (one shared 64×64 PNG).

No SVG required. No backend changes. No GL shaders.

---

## 3. Technical feasibility — **HIGH**

- Every primitive needed (`View` + `LinearGradient` + opacity) is already
  in use in `FramedPhoto.tsx`.
- The renderer is procedural — no donor-asset coupling.
- The change is **purely additive**: existing frames continue to render
  identically if their `finish` value isn't in the new vocabulary.
- Deterministic output — same `finish` value always produces the same
  layer. No randomness, no cache invalidation issues with the existing
  `roomCompositeCache`.

### Risks (all low)

- **R1**: Mat / liner edges interact with the finish layer at corners.
  Mitigation: clip the finish layer to the moulding's inset rect, not the
  full frame bounds.
- **R2**: Streaks on `brushed` could visually overlap with the existing
  `materialOverlay: brushed-silver` material hint.
  Mitigation: deprecate `material` brushed prefixes in favour of `finish`
  + plain material; document migration.
- **R3**: Performance on low-end Android with many frame thumbnails in
  the Library list.
  Mitigation: the layer is a single `View` per frame; FlashList already
  windows. Profile with 50+ frames on a target device — expected: < 1 ms
  add per thumbnail.

---

## 4. Implementation effort estimate

| Phase | Work | Effort |
|---|---|---|
| **Phase A** — Authoring | Define `FrameFinishLayer` component + 3 finish recipes (matte/satin/brushed) | **~3–4 hrs** |
| **Phase B** — Integration | Wire into `FramedPhoto.tsx`; pass `finish` from `renderConfig` | **~1–2 hrs** |
| **Phase C** — Catalog update | Set explicit `finish` values on the 7 metal/champagne frames; add unit-test recipes | **~1 hr** |
| **Phase D** — Validation | Visual diff on Library + Editor + thumbnails; 3-artwork test | **~1–2 hrs** |
| **Phase E** — Future hooks | Add `polished`, `acrylic-clear`, `lacquer` as drafts in the recipe table (no code, just docs) | **~30 min** |
| **TOTAL** | — | **~7–10 hours** of focused engineering |

Single sprint scope. No new dependencies.

---

## 5. Performance impact — **NEGLIGIBLE**

| Vector | Current | After |
|---|---|---|
| Views per frame thumbnail | ~5 (frame, mat, photo, bevel, accent) | ~6 (+ finish layer) |
| Layout work | unchanged | +1 absolutely-positioned child per frame |
| Render cost | ~0.4 ms (estimated, low-end Android) | ~0.5 ms |
| Bundle size impact | — | + ~2 KB (recipe table + component) |
| Memory | — | + 1 shared 64×64 noise PNG (~4 KB) loaded once |
| Cache invalidation | — | None — `roomCompositeCache` keys include `finish` already, so cached entries remain valid |

Conclusion: invisible to the user on any device class FrameCraft targets.

---

## 6. Expected frame families unlocked

### Immediate unlocks (already published, currently C/B grade)

| Frame | Today's grade | Expected after | Why |
|---|:-:|:-:|---|
| Satin Silver | **C** | **A-** | Visible finish difference from Brushed Silver — distinct sheen band. |
| Brushed Silver | **A** | **A** *(reinforced)* | More authentically "brushed" — micro-streaks render. |
| Matte Champagne | **B** | **B+** | Matte vs default solid colour reads truthfully. |
| Graphite | **B+** | **A-** | Brushed graphite is the defining commercial finish for this colour. |
| Gunmetal | **B+** | **A-** | Same reason — gunmetal in real life is always brushed. |

**Net A/A- count: 17 → 21** (10 → 14 frames at A) on the metal axis alone.

### New publishable families this unlocks (currently draft or absent)

| Family | Today | Unlock mechanism | Renderer-credible? |
|---|---|---|---|
| Polished Silver | not authored | finish: `polished` | ✅ Yes — high-amplitude specular band |
| Polished Brass / Champagne | not authored | finish: `polished` + warmer base | ✅ Yes |
| Matte Champagne *variants* | 1 published, 0 variants | finish: `matte` vs `satin` vs `brushed` | ✅ Yes |
| **Acrylic Float** | draft | finish: `acrylic-clear` | ⚠️ Partial — the edge-light cue helps; full transparency still needs more work |
| **Museum Acrylic** | draft | finish: `acrylic-clear` + wide mat | ⚠️ Partial |
| **Minimal Acrylic** | draft | finish: `acrylic-clear` + ultra-thin | ⚠️ Partial |
| Ebony Lacquer *(Luxury Collector)* | draft | finish: `lacquer` | ✅ Yes — solves the lacquer-sheen requirement without a donor |
| Lacquer Black *(new — could publish)* | — | finish: `lacquer` on black flat | ✅ Yes — distinct from Gallery Black + Charcoal Black via finish |
| Lacquer White *(new — could publish)* | — | finish: `lacquer` on white flat | ✅ Yes |

**Conservative estimate of new publishable frames after this enhancement:**
- 0 immediately from acrylic (still needs more work — partial unlock only)
- +1 if you publish Ebony Lacquer from the draft track
- +2-3 new lacquer-finish frames in Gallery / Luxury that the renderer can now do credibly

Plus the existing 5 frames listed above all upgrade in grade.

### Frame families this does NOT unlock

To be honest about limits:
- **Heritage Gold / Antique Gold / Champagne Gold / Baroque Gold** — still need donor relief geometry (gilt patina is not a finish overlay, it's a 3D-relief artefact)
- **Burl Walnut** — still needs donor (burl is a *figure* pattern in the wood, not a surface finish)
- **Carved profiles** — out of scope for finish layer entirely

So this enhancement is **complementary to** the donor pipeline, not a substitute for it.

---

## 7. Recommended sequencing

If approved, suggested order:

1. **Phase A + B** — build the finish layer + integrate. Ship behind a feature flag.
2. **Phase C** — flip the 7 affected metal/champagne frames; visually validate.
3. **Phase D** — unflag, ship to all users.
4. **Phase E** — author 2-3 new lacquer-finish frames (Lacquer Black, Lacquer White, Ebony Lacquer) using the new capability. Publish them.

After this sequence:
- Catalog stays at ~42-45 published *with materially better quality* — every visible frame becomes a believable physical object.
- 4-5 C-grade frames upgrade to A-/B+ without any catalog churn.
- The acrylic-draft category gets a partial unlock (Acrylic Float becomes plausible) — full acrylic transparency is a separate larger enhancement.

---

## 8. Decision needed

Approve / defer / modify any of:

- [ ] Phase A — build `FrameFinishLayer` component (3 finishes: matte, satin, brushed)
- [ ] Phase B — wire into `FramedPhoto.tsx`
- [ ] Phase C — apply `finish` values to existing 7 metal/champagne frames
- [ ] Phase D — visual validation pass
- [ ] Phase E — author new lacquer frames using the unlocked capability

No code changes have been made for the renderer enhancement.

---

## Files of record

- `/app/backend/frames/manifests/kids-collection.json` — Lavender hex updated (#D6CFE2 → #C8BEDB) as approved action #1
- This document — proposal for approved action #2 (scope only)
