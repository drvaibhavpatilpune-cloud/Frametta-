# Premium Frame Catalog v2 — Roadmap Item

**Status:** Roadmap / future phase. Not in current release cycle.
**Created:** 2026-06-07
**Trigger condition:** Launch readiness, publishing, interiors, and growth tracks complete; user revisits visual quality of thumbnails.

---

## Goal

Achieve the visual quality shown in the reference image attached to the
2026-06-07 brief:
- Photoreal frame corner thumbnails
- Visible 3D bevel relief
- Real wood grain (Light Oak / Natural Oak / Walnut / Nordic Ash distinctly recognizable)
- Soft contact shadows
- Glass-cushion highlight at the inner rebate
- Identical camera angle and rig across all 43+ frames
- Apple-product-gallery / museum-framing-catalog quality

The current procedural renderer (with Phase A+B+C + depth layer) cannot
deliver this. It can deliver "best-in-class procedural" only.

---

## Why this is a separate phase

Procedural rendering using React Native primitives + LinearGradient has
a ceiling. The depth layer added 2026-06-07 (top-left highlight,
bottom-right contact shadow, finish recipes for matte/satin/brushed/
lacquer) is near that ceiling. Further procedural pushes will not
produce visible wood grain or true bevel relief; they will produce
gradient-stacked approximations that risk the sticker-look the
ruleset forbids.

To clear the next visible-quality bar, the assets themselves must
change from procedural-only to either:

1. **Real product photography** — commissioned corner photographs of
   each frame moulding under consistent rig
2. **Commissioned PBR 3D rendering** — Blender / Cinema 4D rendered
   corners with real PBR materials, single rig produces all variants

---

## Path 1 — Commissioned product photography

- Photographer + studio + moulding samples
- ~$400–1,500 per frame × ~50 frames = **$20–75k total**
- 1–3 days studio per batch of 10
- Each PNG also serves as the ninePatch donor — kills two birds
- Highest realism, narrowest workflow (each frame requires the moulding sample on-hand)

## Path 2 — Commissioned PBR 3D render

- Senior 3D artist (Blender / C4D), single rig, PBR materials
- ~$2,000–6,000 one-time setup
- ~20–60 hours total work
- **Best long-term economics** — same rig produces every future frame at near-zero marginal cost
- Apple-product-gallery quality is achievable here when artist is skilled in PBR gilt / wood / metal

Recommendation: **Path 2** is the strongest investment unless donor
PNGs are needed for ninePatch elsewhere (in which case Path 1 doubles).

---

## Scope when activated

1. Spec the rig:
   - Camera angle (top-left frame corner, 15° from frame plane normal)
   - Lighting (single softbox upper-left at 45°, weak fill opposite, no specular pinholes)
   - Background (#F5F1EA neutral warm gallery)
   - Output size (1024×1024 square PNG-32 with transparent aperture)
   - Frame occupies 80% of thumbnail
2. Per-frame brief — 43 manifest entries already specify colour, profile, width, finish, recommended use. Hand to artist/photographer.
3. Acceptance gate (reuses `HERITAGE_GOLD_DONOR_PLAN.md` §7 + extends with thumbnail-specific checks: corner symmetry, lighting consistency, scale parity, background match)
4. Replace `FramedPhoto.tsx` Library-thumbnail render path with a simple `<Image>` of the licensed asset. Procedural renderer remains for the Editor/Preview paths where it currently does the job.
5. Result: Library thumbnails go photoreal; rest of app unchanged.

---

## Estimated cost / timeline

| Path | Cost | Timeline | Reusable for new frames |
|---|---|---|---|
| Path 1 — Photography | $20–75k | 2–6 weeks | No — each new frame needs new shoot |
| Path 2 — PBR 3D | $2–6k | 2–4 weeks | Yes — re-render from manifest |

---

## What blocks activation

Nothing technical — the manifest schema, FrameCard component, and Library
screen all support arbitrary thumbnail assets today. The block is
strategic: the user has prioritized launch readiness, publishing,
interiors, and growth ahead of this. Activate when those clear and
the visible-thumbnail-quality bar becomes the user's top priority.

---

## What is NOT in this roadmap

- AI image generation — explicitly forbidden by `FRAME_QUALITY_RULESET.md`
- Autonomous donor sourcing by the agent — user policy unchanged
- Pretending procedural output is photoreal — honesty contract maintained
- Replacing the procedural renderer entirely — Editor/Preview paths still need procedural for live frame switching

---

## Definition of done

Premium Frame Catalog v2 is complete when:
- All 43+ published frames have a licensed photoreal or commissioned 3D thumbnail asset
- Library screen renders those assets (not procedural) at thumbnail scale
- A non-technical user comparing the FrameCraft Library to Apple product pages cannot tell them apart on visual quality grounds
- Per-frame asset cost amortization is documented in the launch budget
