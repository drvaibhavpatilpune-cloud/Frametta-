# Heritage Gold — Donor Acquisition Plan

> **Priority:** #1 (highest ROI — one donor unlocks 4 drafts)
> **Status:** Plan drafted 2026-06-07. Awaiting user-supplied donor PNG.
> **Drafts unlocked:** `heritage-gold`, `antique-gold`, `champagne-gold`, `luxury-heritage-gold`
> **Categories impacted:** Oil Painting (4 → 7 published), Luxury Collector (0 → 1 published)
> **Total catalog impact:** 41 → 45 published

---

## 1. Why this family first

| Factor | Heritage Gold | Next-best alternative |
|---|---|---|
| Drafts unlocked per donor | **4** (with HSL variants) | 1 (any other family) |
| Category impact | 2 categories grow | 1 category grows |
| Procedural baseline quality | Falls hardest (gilt cannot be procedural) | Bronze/Silver have flat-stepped fallbacks |
| User expectation match | Oil paintings without a gold frame option feel incomplete | Acceptable to wait on others |
| Sourcing difficulty | Moderate (gold frames are commercial commodities) | Burl Walnut harder (figure pattern rare) |

Conclusion: Heritage Gold has the largest immediate impact and a tractable
sourcing path.

---

## 2. Donor PNG hard specification

| Field | Requirement |
|---|---|
| File format | PNG-32 (RGBA), lossless |
| Center transparency | Aperture interior alpha = 0; one px outside the moulding's inner edge alpha = 255 |
| Resolution | Long edge **≥ 1600 px** (target 2000–2400 px) |
| Aspect ratio | 1:1 square donor preferred; 4:5 acceptable |
| Aperture/outer ratio | **0.45 – 0.65** (frame moulding occupies ~17–28% of one edge each side) |
| Colour space | sRGB, ICC profile embedded |
| Capture angle | Camera plane parallel to frame plane; vertical edges within ±1.5° of true vertical |
| Lighting | Single soft directional light, ~45° from upper-left. No hard hotspots, no harsh shadows that fall on background |
| Shadow falloff | Shadow falls inside the moulding's stepped profile, *not* projected onto a wall behind the frame |
| Background | Pure transparent — no wall texture, no glass reflection, no mat, no artwork |
| Corner symmetry | All four corners must show the same mitre / profile (ninePatch slicer assumes 4-fold symmetry) |
| Compression | Original PNG only — no JPEG re-encoding artefacts |
| Watermarks / SKU tags | Absent — auto-reject |

A single corner detail crop at ≥ 512 × 512 px is captured from the same
donor to validate corner geometry survives the ninePatch slice.

---

## 3. Visual target

The Heritage Gold family covers a 3-tone range (champagne → mid → aged
darker). One donor PNG + HSL adjustments produces all three:

| Frame ID | HSL shift from donor mid-tone | Approximate target hex |
|---|---|---|
| `champagne-gold` | L +6, S −4 | `#D8C29A` mid, `#EEDFBC` highlight |
| `heritage-gold` (canonical) | Donor as-shipped | `#C9A85E` mid, `#E2C885` highlight |
| `antique-gold` | L −4, S −2, slight green-shift in shadows | `#B89455` mid, `#D5B370` highlight |
| `luxury-heritage-gold` | HSL identical to `heritage-gold`, deeper moulding (width 24 vs 22) | `#C9A85E` mid, `#E2C885` highlight |

**Profile**: stepped classical with one fluted inner band. Width 22–28 mm
visual proportion. Carved decoration is *acceptable but not required* at
this tier — a clean stepped classical profile is sufficient. (Carved
ornate stays in `baroque-gold-ornate`, Family 5.)

**Surface finish**: aged gilt with visible patina / gentle wear pattern.
Surface micro-relief visible at 100% view. Tonal variation across the
moulding (not a single hex fill).

---

## 4. Reference screenshots already in our pool

Three reference images from the user-supplied batch most clearly anchor
the Heritage Gold visual target:

| Ref ID | Relevance | Use |
|---|---|---|
| `IMG_3494` | Strong gold ornate at the right tone range | Primary visual target for `heritage-gold` |
| `IMG_3537` | Heritage-bronze cousin, similar stepped profile | Secondary — profile reference for the stepped fluting |
| `IMG_3504` (if present in pool) | Lighter / champagne shift | Champagne variant tone guidance |

These are *visual targets* for sourcing — they are not extraction
sources (they are 1179 × 2556 iPhone screenshots, not clean donor PNGs).

---

## 5. Sourcing options (user-led)

> **Reminder:** agent does not autonomously source. The options below
> are a *menu*; the user picks one path and supplies the resulting PNG.

| Path | Effort | Cost | Quality ceiling | Notes |
|---|---|---|---|---|
| **A. Commission a photograph** of a real Heritage Gold moulding | Medium | $$ | Highest (real material) | Best path. Requires owning or renting one moulding sample. |
| **B. Licence a stock vendor** (e.g. Custom-frame supply houses, Larson-Juhl-style mouldings) | Low | $–$$ | High | Provenance check required (no SKU watermarks). |
| **C. Source from CC0 / public-domain museum photography** of gilt frames | Low | Free | Medium-High | Often the artwork is *inside* the frame — needs aperture masking. Cleanest source: museum acquisition photography of empty frames. |
| **D. Render in a 3D tool** (Blender / Cinema 4D) with PBR gold material | High | $ (tool time) | Medium | Risk of "CGI tell" — only use if PBR + ray-tracing budget is real. |
| **E. AI image generation** | Low | $ | **Reject** | Will produce sticker-tells. Violates `FRAME_QUALITY_RULESET.md`. |

Recommended: **Path A or B**. Path C as a fast fallback if museum
photography of an empty acceptable moulding is available with clean
provenance.

---

## 6. Capture protocol (if user goes Path A)

For commissioning a real photograph:

1. **Subject**: a single Heritage Gold frame moulding, square aperture,
   ideally 30 × 30 cm or larger sample (not a finished framed artwork)
2. **Background**: black velvet or matte black card — strong contrast
   to the gilt, easy to key out
3. **Lighting**: one large softbox at ~45° upper-left, ~3 stops above
   ambient. No fill (or weak fill at the opposite angle to lift shadows
   slightly). No specular pinhole reflections from naked bulbs
4. **Camera**: 50–85 mm equivalent, parallel to frame plane, perfectly
   square-on. Tripod. Manual focus on the moulding centre. ISO ≤ 200
5. **White balance**: shot RAW, set to daylight in post. Heritage gold
   reads warmest at ~5500 K
6. **Aperture**: f/8 – f/11 for full depth of field across the moulding
7. **Exposure**: protect highlights — gilt has specular highlights that
   blow out fast. Multiple bracketed shots, choose the one with
   recoverable detail in the brightest gilt zones
8. **Post**:
   - Key out background to alpha = 0
   - Key out aperture interior to alpha = 0
   - Verify all four corners are equivalent (the slicer assumes 4-fold
     symmetry; if the moulding has a directional grain, this is a hard
     fail)
   - Export PNG-32 sRGB at the resolution defined in §2

---

## 7. Acceptance gate (before extraction)

Before extraction, the donor PNG must pass these checks. Any single
failure ⇒ reject and re-shoot or re-source.

- [ ] PNG-32 with alpha; transparency in both background AND aperture
- [ ] Long edge ≥ 1600 px
- [ ] Aperture/outer ratio in [0.45, 0.65]
- [ ] Vertical edges within ±1.5° of true vertical (measured with grid overlay)
- [ ] Four corners visually identical (overlay test: rotate 90° four times, all states match the original within 5% pixel difference)
- [ ] No specular highlight clipping (top 1% of luminance histogram is not pure white)
- [ ] No JPEG-style block artefacts or chroma noise
- [ ] No watermarks, SKU tags, dust specks, or fingerprints
- [ ] Provenance documented (owned / licensed / CC0 with a verifiable reference)
- [ ] Reads as *real aged gilt* in side-by-side with `IMG_3494` — not yellow plastic, not metallic gradient, not glitter (subjective eye-test by user)

If all checks pass, the PNG is staged at
`/app/backend/frames/assets/heritage-gold/frame.png` and the agent
runs the extraction pipeline (§8).

---

## 8. Extraction pipeline (agent-side, mechanical)

This is the work the agent performs once a passing donor PNG lands.
No code changes required.

1. **Stage donor** → `/app/backend/frames/assets/heritage-gold/frame.png`
2. **Run ninePatch slicer** (existing utility) to extract:
   - 4 corner tiles
   - 4 edge tiles (with tile-direction tag)
   - 1 centre tile (if needed for the renderer; typically transparent)
3. **Validate slice geometry**:
   - Corner tile widths match the aperture inset
   - Edge tiles are stretchable on the long axis only
   - No visible seam when corners + edges are stitched back together
4. **Generate the 3 HSL variants** (§3 table):
   - Source slices → `champagne-gold/` (L +6, S −4 applied to each slice)
   - Source slices → `antique-gold/` (L −4, S −2, slight green shadow shift)
   - Source slices → `luxury-heritage-gold/` (identical HSL, deeper width)
5. **Update manifests**: flip each entry's `renderEngine` from
   `procedural` → `ninePatch`, `status` from `draft` → `published`. The
   `renderConfig.assetPath` field is set to the variant directory.
6. **Restart backend** to seed.
7. **Smoke render** the 4 new frames with a sample artwork via
   `/api/signature-mockups/render`. Verify HTTP 200 + non-empty
   composite output.
8. **Visual QA** (user) — render each of the 4 frames with the canonical
   3-artwork validation set (portrait / landscape / square) and confirm
   no sticker tells, no specular pinholes, no corner mismatches.

Expected end-to-end time after donor lands: 30–60 minutes of agent
work + user QA review.

---

## 9. Risks & mitigations

| Risk | Mitigation |
|---|---|
| Donor PNG has directional grain (corners not 4-fold symmetric) | Reject at §7; the slicer's symmetry assumption is non-negotiable for this tier. Re-shoot. |
| HSL variants produce muddy / dead-tone secondary frames | Generate variants, render preview, demote variant to draft if the eye-test fails. Heritage Gold canonical still publishes alone. |
| Provenance unclear (stock vendor without licence reference) | Pause publication until licence reference is filed in `manifest.json.capture.licenseRef`. |
| Donor reads too "costume-jewellery" (high chroma yellow) | Reject. Aged gilt is *desaturated* — high-chroma yellow is the failure mode the ruleset forbids. |
| Donor reads too "shiny chrome" / cool tone | Reject — that's Heritage Silver, not Heritage Gold. |

---

## 10. Definition of done

Heritage Gold is "done" when:

- A valid donor PNG has passed §7
- `heritage-gold`, `antique-gold`, `champagne-gold`, `luxury-heritage-gold`
  all have `status: published` and `renderEngine: ninePatch`
- All 4 entries pass the 3-artwork validation render test
- Manifest `capture.licenseRef` is populated and verifiable
- Live catalogue serves 45 published frames (current 41 + 4)
- User has eye-test-approved each of the 4 variants against the canonical
  visual target

---

## 11. Hand-off to the user

Single ask: **supply one Heritage Gold donor PNG meeting §2 spec.**

That single deliverable is the entire unblock. Everything from §7
onward is mechanical agent work.

If the user prefers, they can supply the *raw photograph* (not yet
masked / cleaned up) and the agent will perform the masking and
provenance documentation as part of §8 — provided the raw photograph
itself meets the capture protocol of §6.
