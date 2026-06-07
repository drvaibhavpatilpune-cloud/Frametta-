# Donor-Scene Manifest Specification (Path A — Exploratory)

**Status:** DRAFT — specification only. No engineering or photography
investment authorized beyond this document.

**Owner:** FrameCraft / Presentation Hub
**Pipeline track:** Path A (donor-based placement). Coexists with Path B
(v1 procedural placement) until Path A demonstrates a clear visual win.
**Not a green-light for:** compositor rewrites, PoCs, frontend changes,
or autonomous donor sourcing.

---

## 0. Purpose

Define the *minimum production-quality bar* a donor scene must meet
before it can enter the FrameCraft catalog as a long-term asset.

A donor scene is a single, real (or photoreal CGI) interior photograph
plus a manifest describing exactly where, how, and under what lighting
a user's framed artwork can be placed into that scene with perfect
perspective and lighting integration.

Donor scenes are *long-term catalog assets*. The quality threshold is
intentionally high — every accepted donor scene must be defensible to
a luxury-art-collector audience for the lifetime of the app.

---

## 1. Donor scene — data model

A donor scene is identified by a stable `id` and is materialized on
disk as a **scene bundle**: a directory containing the assets listed
in §2 and a single `manifest.json` conforming to §3.

```
/app/backend/rooms/scenes/<scene-id>/
  manifest.json              # §3 — primary spec, source of truth
  donor.jpg                  # §2.1 — base interior photograph
  occlusion.png              # §2.2 — alpha stencil (optional but rec.)
  lighting.json              # §2.3 — light-probe sampling (optional)
  reference/                 # raw / unprocessed artefacts (never shipped)
    raw_donor.tiff
    capture_notes.md
    calibration.psd
```

Only `manifest.json`, `donor.jpg`, and `occlusion.png` are shipped to
the runtime compositor. Everything in `reference/` is for archival /
re-calibration only and is excluded from build outputs.

### 1.1 IDs and naming

- `id` — kebab-case, stable forever once published. Format:
  `<style>-<room>-<variant?>`. Examples:
  `editorial-neutral-a`, `collector-living-walnut`,
  `museum-exhibition-east-wing`.
- Renames are not permitted post-publish. Deprecation only.
- A scene `id` may not collide with any v1 template `id`.

### 1.2 Lifecycle states

| State        | Meaning                                                                 | Shippable |
|--------------|-------------------------------------------------------------------------|-----------|
| `candidate`  | Submitted by curator; awaiting validation                                | ❌ |
| `accepted`   | Passed validation checklist; ready to publish                            | ❌ |
| `published`  | Live in catalog; addressable from the runtime                            | ✅ |
| `paused`     | Temporarily disabled (e.g., user complaint, legal hold)                  | ❌ |
| `deprecated` | Permanently removed from new sessions; existing renders may still serve  | ❌ |

State transitions are recorded in `manifest.json` under `history[]`.

---

## 2. Required assets

### 2.1 `donor.jpg` — Base interior photograph

| Property | Requirement |
|---|---|
| Format | JPEG, sRGB color space, ICC profile embedded |
| Resolution | Long edge ≥ 2400 px; aspect ratio between 4:5 and 16:9 |
| Quality | JPEG q ≥ 92; no visible compression artefacts on the wall plane |
| Bit depth | 8-bit (24-bit RGB). 10/12-bit HDR sources must be tonemapped to sRGB before submission |
| Noise | ISO ≤ 400 equivalent; no luminance noise on the wall area |
| Sharpness | Wall and primary surfaces in focus; no motion blur |
| Cleanliness | No watermarks, logos, signage, brand-identifiable art, faces, identifiable hands, or personal objects (books with titles, screens with content) |
| Existing artwork | Must not contain any pre-existing framed artwork *on the target wall*. Off-wall references (catalogs, magazines) must be plain or removed |
| Perspective | Single-point or two-point perspective; wall plane must be largely planar (no extreme wide-angle distortion at the target zone) |
| Camera tilt | Vertical lines on the target wall within ±2° of true vertical (i.e., minimal keystone) |
| Lighting | One dominant light direction identifiable; no harsh hotspots crossing the target zone |
| Empty wall area | Target wall region must accommodate at least the largest published artwork size (see §4.3) without crossing furniture, windows, or moldings |

### 2.2 `occlusion.png` — Foreground alpha stencil (recommended)

A PNG matching `donor.jpg` exactly in pixel dimensions, encoding
which pixels are *in front of* the wall plane and must occlude the
artwork (plants, chairs, lamps, ladders, sculptural objects).

| Property | Requirement |
|---|---|
| Format | PNG-8 indexed *or* PNG-32 with alpha channel only |
| Dimensions | Identical to `donor.jpg` (pixel-exact) |
| Encoding | RGBA with alpha = 255 for occluders, alpha = 0 for background. RGB channels ignored by runtime |
| Anti-aliasing | Soft edges (1–2 px feather) on organic objects (plants); hard edges on architectural objects |
| Coverage | Must mask every object whose silhouette could ever cross the artwork quad at any user-selectable scale (§3.4) |

When `occlusion.png` is absent, the compositor falls back to drawing
the artwork *under* the photo edges only — no in-room occlusion. This
is acceptable for "clear wall" scenes where no foreground object can
ever cross the artwork zone (e.g., a Museum Exhibition wall shot).

### 2.3 `lighting.json` — Light-probe samples (optional, Phase A.2)

Out of scope for the initial spec. Reserved for a later revision when
runtime ambient-tint sampling proves insufficient.

---

## 3. `manifest.json` — Calibration metadata

The manifest is the authoritative source of truth for every donor
scene. Versioned via `specVersion` (semver, starts at `1.0.0`).

### 3.1 Top-level shape

```jsonc
{
  "specVersion": "1.0.0",
  "id": "editorial-neutral-a",
  "name": "Editorial Neutral",
  "tier": "free",                 // "free" | "pro"
  "family": "editorial",          // matches SignatureTemplate.family
  "state": "candidate",           // §1.2

  "asset": {
    "donor": "donor.jpg",
    "occlusion": "occlusion.png", // null if absent
    "donorChecksumSHA256": "…",   // §6.2 — locks asset identity
    "occlusionChecksumSHA256": "…"
  },

  "capture": {                    // §3.2
    "source": "photograph",       // "photograph" | "cgi" | "license"
    "license": "owned",           // "owned" | "cc0" | "licensed:<vendor>"
    "licenseRef": null,           // contract / receipt id when licensed
    "capturedAt": "2026-05-…",
    "photographer": "…",
    "consentOnFile": true
  },

  "scene": {                      // §3.3
    "canvasSize": [width_px, height_px],
    "wallPlane": {
      "quad": [[x0,y0],[x1,y1],[x2,y2],[x3,y3]],
      "winding": "tl-tr-br-bl"
    },
    "horizonY": 0.58,
    "vanishingPoints": [[x,y], …],
    "wallNormalAngleDeg": 4.2,
    "wallColorSample": "#E8E2D6",
    "wallLuminance": 0.74,
    "dominantLightDirDeg": 132,
    "dominantLightIntensity": 0.85,
    "ambientTint": "#FAF4E6"
  },

  "placement": {                  // §3.4
    "artworkQuad": [[x0,y0],[x1,y1],[x2,y2],[x3,y3]],
    "anchorPoint": [cx, cy],
    "referenceAspect": 0.75,
    "referenceCoveragePct": 24.0,
    "userScaleRange": [0.85, 1.15],
    "minArtworkLongEdgeMm": 300,
    "maxArtworkLongEdgeMm": 1500,
    "perspectiveTransform": "homography-from-quad"
  },

  "occlusion": {                  // §3.5
    "hasStencil": true,
    "occluderZones": [
      { "label": "chair-rear", "bbox": [x,y,w,h], "alphaCoverage": 0.18 }
    ]
  },

  "shadow": {                     // §3.6
    "contactDirectionDeg": 132,
    "contactOffsetPx": [6, 4],
    "contactOpacity": 0.55,
    "castOffsetPx": [22, 18],
    "castBlurPx": 18,
    "castOpacity": 0.32,
    "wallDarkeningOpacity": 0.10
  },

  "reflection": {                 // §3.7 — glass micro-reflection
    "glareDirectionDeg": 132,
    "glareIntensity": 0.06,
    "glareSoftness": 0.85
  },

  "qa": {                         // §3.8 — validation outputs
    "passes": [],
    "warnings": [],
    "rejections": [],
    "lastValidatedAt": null,
    "validator": null
  },

  "history": [                    // §1.2 — append-only audit log
    { "at": "2026-06-…", "by": "curator-id", "from": null, "to": "candidate", "note": "initial submission" }
  ]
}
```

### 3.2 `capture` — Provenance

- `source` MUST be one of `photograph`, `cgi`, `license`. CGI sources
  must pass the same realism bar; the field is informational, not a
  quality dispensation.
- `license` MUST be one of `owned`, `cc0`, or `licensed:<vendor>`.
  Stock scenes require `licenseRef` pointing to an internally
  retrievable contract or invoice ID. Public-domain scenes still
  require the URL or archival reference.
- `consentOnFile` MUST be `true` for any donor that depicts an
  identifiable interior owned by a third party (vacation rental,
  designer home, etc.). The signed consent lives outside this repo.

### 3.3 `scene` — Geometry & lighting calibration

- `canvasSize` is the pixel size of `donor.jpg`. Runtime renders are
  emitted at this size (downscaled to the standard long-edge cap).
- `wallPlane.quad` is a 4-point polygon, **clockwise from top-left**,
  delimiting the largest planar wall region usable for placement.
  Coordinates are absolute pixels. Used by the compositor to derive
  the homography that warps the artwork into perspective.
- `horizonY` is a 0–1 normalized vertical coordinate of the perceived
  horizon (informs ambient-tint blending and museum framing).
- `vanishingPoints` — 0, 1, or 2 entries. Empty list = orthographic /
  flat wall. One entry = single-point. Two entries = two-point.
- `wallNormalAngleDeg` is the angle of the wall normal projected onto
  the image plane, used by the shadow direction inference.
- `wallColorSample` is a single hex sampled from a clean swatch of the
  target wall, used for `wallDarkening` shadow blending.
- `wallLuminance` ∈ [0, 1] — the perceptual luminance of the wall
  swatch, used to bias contact-shadow opacity (darker walls = lighter
  shadows).
- `dominantLightDirDeg` is the angle of the principal scene light in
  image coordinates (0° = right, 90° = up).
- `dominantLightIntensity` ∈ [0, 1] — a relative intensity used to
  scale highlight bleed and cast-shadow opacity.
- `ambientTint` is the average tint of mid-luminance wall pixels,
  used as the warm-bleed overlay on the artwork edges.

### 3.4 `placement` — The artwork quad

- `artworkQuad` — 4-point polygon in `donor.jpg` pixel space defining
  where the **reference artwork** sits at scale 1.0. Same winding as
  `wallPlane.quad`. Compositor derives the homography from
  `wallPlane.quad → artworkQuad` and applies the resulting matrix to
  the user's artwork.
- `anchorPoint` is the visual center used as the pivot when the user
  pinch-zooms (Presentation Hub interaction).
- `referenceAspect` is the W/H aspect of the `artworkQuad`. Used to
  warn curators if the donor scene only flatters one orientation
  (portrait vs landscape).
- `referenceCoveragePct` is the rendered artwork's percent coverage
  of the donor canvas at scale 1.0. This is informational only — it
  is *derived* from `artworkQuad` and `canvasSize`. It supersedes the
  v1 `targetArtworkCoverage` knob; in donor scenes the truth lives in
  the quad geometry, not a percentage target.
- `userScaleRange` is the multiplier window allowed for pinch-zoom.
  Compositor must reject scale values outside this range.
- `minArtworkLongEdgeMm` / `maxArtworkLongEdgeMm` define the physical
  artwork sizes for which this donor scene reads realistically. A
  ceiling-tall mural and a 5×7 print should not share the same scene.
- `perspectiveTransform` — for v1 of the spec, only
  `homography-from-quad` is supported. Reserved for future variants.

### 3.5 `occlusion` — Foreground masking

- `hasStencil` MUST mirror the presence of `occlusion.png`.
- `occluderZones[]` is human-readable metadata — each entry describes
  one occluder for review purposes. Not consumed by the compositor;
  consumed by the validation report and reviewer UI.

### 3.6 `shadow` — Pre-calibrated shadow parameters

Donor scenes ship with *baked-in* shadow parameters derived from the
scene's actual lighting. The compositor does not re-derive shadows
procedurally for donor scenes — it applies these values directly.
This is the central reason donor placement reads as real.

### 3.7 `reflection` — Glass micro-reflection

Optional. When present, the compositor overlays a soft directional
gradient on the artwork surface to simulate gallery-glass sheen
aligned with the scene's dominant light.

### 3.8 `qa` — Validation log

Populated by the validator (§5). Read-only post-write.

---

## 4. Hard constraints (no exceptions)

### 4.1 Geometry

- `wallPlane.quad` and `artworkQuad` MUST be convex.
- `artworkQuad` MUST lie *fully* inside `wallPlane.quad` (Jordan
  containment test, polygon-in-polygon).
- Edge length ratio between `artworkQuad`'s longest and shortest side
  MUST be ≤ 4.0 (rejects extreme keystoning).
- The angle between any two adjacent edges of `artworkQuad` MUST be
  between 60° and 120° (rejects degenerate quads).

### 4.2 Asset integrity

- `donor.jpg` and `occlusion.png` (when present) MUST share identical
  pixel dimensions.
- SHA-256 checksums in `manifest.json` MUST match the asset files at
  every read. Mismatch ⇒ scene is unloaded with a runtime warning.

### 4.3 Coverage bounds

- Reference coverage MUST fall within `[10%, 45%]` of canvas area.
  Outside this range the scene reads as "tiny postage stamp" or
  "wallpaper takeover."
- `userScaleRange[0]` MUST be ≥ 0.70, `userScaleRange[1]` MUST be
  ≤ 1.40. Anything wider breaks realism.

### 4.4 Licensing

- A scene without verifiable licensing MUST NOT enter `accepted`
  state, regardless of visual quality.

---

## 5. Validation checklist

Every candidate scene MUST be evaluated against the following gates,
in order. Failing any gate moves the scene back to `candidate` (or to
`deprecated` if irrecoverable). The validator records pass/warning/
rejection codes in `manifest.json.qa`.

### Gate 1 — Asset hygiene (mechanical, automatable)

- [ ] `donor.jpg` opens as valid JPEG with sRGB ICC profile embedded
- [ ] Long edge ≥ 2400 px
- [ ] Aspect ratio ∈ [4:5, 16:9]
- [ ] No EXIF identifying GPS, owner name, or device serial
- [ ] If `occlusion.png` present, dimensions match donor exactly
- [ ] Both checksums recorded in manifest
- [ ] `manifest.json` validates against the JSON Schema (§7)

### Gate 2 — Cleanliness (manual review)

- [ ] No identifiable faces or hands
- [ ] No third-party artwork on the target wall
- [ ] No brand logos, signage, or copyrighted product packaging
- [ ] No personally identifying objects (named books, screens)
- [ ] No watermarks
- [ ] No exposed cables, dust, scuffs on the target wall

### Gate 3 — Geometry (semi-automatable)

- [ ] `wallPlane.quad` is convex
- [ ] `artworkQuad` is convex and fully contained in `wallPlane.quad`
- [ ] Edge ratio ≤ 4.0 on `artworkQuad`
- [ ] Adjacent-edge angles ∈ [60°, 120°]
- [ ] Vertical lines on target wall within ±2° of true vertical
- [ ] Anchor point lies inside `artworkQuad`

### Gate 4 — Lighting (manual review)

- [ ] One dominant light direction is unambiguously identifiable
- [ ] No specular hotspot crosses `artworkQuad`
- [ ] No deep shadow patch crosses `artworkQuad`
- [ ] `wallColorSample` matches the visual mid-tone of the target wall (eyedropper verification)
- [ ] `dominantLightDirDeg` agrees with cast shadows of foreground objects (±10°)

### Gate 5 — Realism eye-test (manual, two reviewers)

Render the scene with three reference artworks (portrait 4:5,
landscape 3:2, square 1:1) at scale 1.0. For each render, two
independent reviewers MUST agree:

- [ ] Artwork sits *on* the wall, not floating in front of it
- [ ] Shadow direction matches scene shadows
- [ ] Wall color bleeds into the frame edges
- [ ] No silhouette clipping where occluders should override the artwork
- [ ] Scale reads as plausibly physical (e.g., a "40×60 cm" artwork is not the size of a sofa)
- [ ] No "Photoshop layer" tell at 100% view

### Gate 6 — Stress test

- [ ] Render at `userScaleRange[0]` and `userScaleRange[1]` — quad still inside `wallPlane.quad`
- [ ] Render with extreme-aspect artwork (panoramic 3:1, tall 1:3) — no clipping into furniture or windows
- [ ] Render with very dark and very light artworks — contact shadow and ambient tint stay readable

A scene reaches `accepted` only after **every** box in Gates 1–6 is
checked.

---

## 6. Acceptance criteria (decision rule)

A donor scene is **accepted** when:

1. **All six validation gates pass.** No exceptions, no waivers.
2. **Two reviewer signatures** are recorded in `qa.passes[]` with
   reviewer IDs and timestamps. One reviewer MUST be a curator with
   art-direction authority.
3. **A side-by-side comparison render** vs. the closest v1 template
   shows an unambiguous visual win on at least 3 of these axes:
   - Edge integration (frame meets wall convincingly)
   - Shadow plausibility
   - Perspective correctness
   - Lighting integration
   - Foreground occlusion (if applicable)
   *Tie or marginal win ⇒ reject.* Donor scenes are a long-term
   investment; we only ship when they clearly beat the baseline.
4. **Provenance is clean.** Owned, CC0, or licensed with a verifiable
   reference. No "I think it's fine."
5. **Bundle is reproducible.** Re-running validation from the scene
   bundle yields identical `qa` output.

When all five hold, the scene moves to `accepted`. Move to `published`
happens on a separate release toggle, not on acceptance.

### 6.1 Rejection rule

Any single rejection in Gates 1–6 ⇒ the scene returns to `candidate`
with the rejection code recorded. Three rejections on the same scene
across resubmissions ⇒ scene moves to `deprecated`; no further
resubmissions accepted.

### 6.2 Asset immutability

Once a scene is `published`, `donor.jpg` and `occlusion.png` are
**immutable**. Any change — even a one-pixel re-export — requires a
new scene `id` and full re-validation. The checksum fields in
`manifest.json` enforce this.

---

## 7. JSON Schema (informative companion)

A formal JSON Schema for `manifest.json` will live at
`/app/backend/rooms/donor_scene.schema.json` and is **out of scope
for this draft**. The shape in §3 is the source of truth until the
schema is written. The schema is the next document to draft only if
the team green-lights moving Path A from exploratory to scaffolded.

---

## 8. Open questions (decisions deferred)

These are **not blockers** for accepting this spec — they are flagged
for the team to settle before authorizing Phase 2 work.

- **Donor-on-donor catalog mixing.** When the user has both v1 and
  donor scenes available, what is the ordering rule on the chip strip?
  (Recommendation: donor scenes group first under a "Premium" header,
  v1 below. Defer.)
- **Cache key for donor renders.** Donor renders are deterministic per
  `(artwork, scene, scale)`. Reuse `roomCompositeCache` or partition?
  (Recommendation: reuse with scene id as part of the cache key.
  Defer until PoC.)
- **Failure-mode UX.** If a donor scene fails to load (asset checksum
  mismatch in production), do we fall back to v1 or show an error?
  (Recommendation: silent fallback to v1 for the same `family`.)
- **CGI parity.** Should CGI-sourced donor scenes carry a visible tag
  to the end user? (Recommendation: no — they ship as-is or not at
  all. Internal `capture.source` field is sufficient.)
- **Reference artwork set.** Which three artworks become the canonical
  validation set for Gate 5? (Recommendation: curate a fixed set of 3
  in `/app/backend/rooms/reference-artworks/` once Path A is funded.)

---

## 9. What this document does NOT authorize

To make the boundary explicit:

- ❌ Writing the JSON Schema file (§7)
- ❌ Writing any compositor code (donor warp, homography, occlusion blend)
- ❌ Sourcing or capturing donor scenes (policy unchanged: user supplies)
- ❌ Building a curator/reviewer UI
- ❌ Adding `donorScene` fields to any existing manifest or model
- ❌ Frontend changes of any kind

The next authorized step is a team decision, not an engineering one:
*review this spec, refine §3 and §5, and either fund Phase 2 or shelve
Path A.*

---

## 10. Revision log

| Version | Date       | Author      | Change                |
|---------|------------|-------------|-----------------------|
| 0.1.0   | 2026-06-07 | main-agent  | Initial draft         |
