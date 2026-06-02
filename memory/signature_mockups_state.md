# Signature Mockups — Archived State & Resumption Protocol

**Status:** Phase 2 SHIPPED at flat-rectangle quality. Frame-realism upgrade
PAUSED pending a clean donor PNG from the user. Resume only when that asset
arrives. **No further engineering on frame realism in the interim.**

Last updated: June 2025, after the V1 procedural / V2 wood-texture / A2
Creative Market donor failures (see "Failure ledger" below).

---

## 1. What is currently in production

**Served default:** `style="legacy"` — flat-rectangle compositor from Phase 1.
Validated 36/36 in the original matrix, 74/74 in `deep_testing_backend_v2`.
This is the version users see in the live app right now.

**End-to-end user flow (works today):**

```
Editor  →  Export Hub
                 ↓  (tap "SIGNATURE MOCKUPS" tile)
        /signature-mockups
                 ↓  (auto-renders first FREE template on mount)
        Composite preview
                 ↓  (tap "DOWNLOAD MOCKUP" / "SHARE MOCKUP")
        Native share sheet or download
```

**Free / Pro split:**

| Template ID            | Tier | Backplate                                        |
|------------------------|------|--------------------------------------------------|
| `white-gallery`        | FREE | Ladder + plant, warm white plaster               |
| `editorial-neutral`    | FREE | Wooden bench + plant, warm cream wall            |
| `collector-living`     | PRO  | Black sideboard + plants, taupe wall             |
| `saturated-terracotta` | PRO  | Iron bench + planters, deep terracotta wall      |

**Paywall:** Local entitlement via `useProStatus()` /
`useSyncExternalStore`. Tapping a Pro template opens `PaywallSheet`; tapping
"UNLOCK PRO" simulates a purchase and immediately renders the queued template.
The persisted boolean lives at `framecraft.pro` in AsyncStorage. **IAP/
RevenueCat wire-up is a Launch Readiness deliverable — the UX & gating are
production-grade today.**

---

## 2. Files involved (touch with care)

### Production path — `style="legacy"`
- `/app/backend/signature_mockups.py` — FastAPI router, catalogue, render.
  - `_composite(...)` dispatches on the `style` parameter.
  - Legacy path is the bottom block (after the early returns for `cm_photoreal`
    and `photoreal`). It renders a flat dark-fill rectangle + mat + artwork
    onto the backplate. Do not modify unless you're fixing a regression.
- `/app/backend/assets/signature_mockups/` — 4 wall backplates + `textures/`
  + `frames/` subdirs.
- `/app/frontend/app/signature-mockups.tsx` — picker + composite screen.
- `/app/frontend/src/components/paywall/PaywallSheet.tsx` — editorial paywall.
- `/app/frontend/src/lib/proEntitlement.ts` — `useProStatus()` hook (module-
  level store via `useSyncExternalStore`; dev affordance `__pro` exposed on
  `globalThis` for harness testing).
- `/app/frontend/src/lib/api.ts` — `getSignatureTemplates`,
  `renderSignatureMockup`, `backplateUrl` client helpers + types.
- `/app/frontend/app/export.tsx` — "SIGNATURE MOCKUPS" entry tile.

### Archived experimental code (DO NOT DELETE — preserved for resumption)
- `/app/backend/photoreal_frame.py` — V1 procedural multi-bevel compositor with
  V2 additions (real wood-texture modulation via numpy + 2× supersampling).
  Reachable via `style="photoreal"`. **Both V1 and V2 failed the artist
  eyeball test** (frame still reads as flat dark rectangle at thin moulding).
- `/app/backend/frame_sticker.py` — **9-slice compositor, fully functional**.
  Reachable via `style="cm_photoreal"`. Awaiting a clean donor PNG. The
  geometry constants at the top of the file (`DONOR_TOTAL_W/H`, `DONOR_PAD`,
  `DONOR_MOULDING_THICK`) must be updated to match the new donor when it
  arrives. **Pipeline mechanics are correct; only the input asset failed.**
- `/app/backend/extract_cm_frame.py` — one-time extraction script that
  perspective-corrects + alpha-masks a donor PNG. Was tuned to the failed
  Creative Market layout. Needs new `OUTER_QUAD` pixel coordinates plus
  possibly an updated `BG_TOLERANCE` for any future donor — both are
  trivially re-derivable via a single vision-analyser pass.
- `/app/backend/assets/signature_mockups/textures/wood_dark_collector.jpg`
  — real wood-grain sample used by V2. Keep.
- `/app/backend/assets/signature_mockups/frames/cm_donor_raw.png` —
  the failed CM donor (marketing layout, NOT a clean isolated frame). Kept
  as a counter-example so future agents recognise the same failure pattern.
- `/app/backend/assets/signature_mockups/frames/cm_frame_v1.png` —
  the contaminated extracted asset. Kept as failure evidence.

### Evidence galleries (temporary mounts, safe to keep)
- `GET /api/sig-evidence/index.html` — serves `/tmp/sig_matrix.html` (the
  most recently generated comparison gallery; currently the A2/CM failure
  evidence).
- `GET /api/sig-evidence/files/*` — serves `/tmp/sig_matrix/` directly.

---

## 3. Failure ledger (so we don't repeat experiments)

| Attempt | Approach                                       | Result                                    | Cause                                              |
|---------|------------------------------------------------|-------------------------------------------|----------------------------------------------------|
| **V1**  | PIL multi-bevel + glass overlay + lip shadow   | Imperceptible at thin moulding             | 30-40 px black band has too few pixels for optical bevel |
| **V2**  | + real wood texture from existing backplate + 2× SS | Minor improvement, still reads flat        | Dark wood (avg brightness 35) normalised to 128 produced perceptually invisible variation |
| **A2**  | 9-slice from Creative Market donor PNG         | Worse — context bleed (text, sofa, "BEFORE/AFTER") | Donor was a marketing layout, not a clean isolated frame |

**Do not retry any of the above.** The 9-slice pipeline mechanics in
`frame_sticker.py` are validated and correct — the only missing piece is a
clean donor PNG.

---

## 4. Resumption protocol — when the user provides a clean donor PNG

The user committed to the following final-validation sequence in their
message dated June 2025. Execute it **exactly as specified — no detours.**

### Step 1 — Verify the donor (single vision pass, fail-fast)

Required properties:
1. Frame only — no surrounding room, no marketing text, no comparison labels
2. Transparent everywhere outside the moulding (`alpha == 0`)
3. Transparent inner aperture (`alpha == 0`)
4. Head-on perspective (< 2° tilt)
5. Uniform moulding thickness on all four sides (within ~5%)
6. ≥ 1500 px on the long edge

If any property fails → **report back to the user, do not substitute or
attempt to fix the asset.**

### Step 2 — Configure the 9-slice geometry

Update the constants at the top of `/app/backend/frame_sticker.py`:

```python
FRAME_ASSET = os.path.join(ASSETS_DIR, "frames", "<new_donor_filename>.png")
DONOR_TOTAL_W, DONOR_TOTAL_H = <new_w>, <new_h>
DONOR_PAD = <shadow_halo_padding_px>      # space outside moulding for shadow
DONOR_MOULDING_W = <moulding_outer_w_px>
DONOR_MOULDING_H = <moulding_outer_h_px>
DONOR_MOULDING_THICK = <moulding_width_px>
```

Reset `_frame_cache = None` (already module-level — restart backend to clear).

If the new donor is already cleanly alpha-cut, **skip `extract_cm_frame.py`
entirely** — that script was needed only to clean up the Creative Market
marketing layout. A user-provided clean PNG should be usable directly.

### Step 3 — Re-render all 4 templates

```bash
sleep 2 && cd /app/backend && python3 << 'EOF'
import json, base64, urllib.request, time
BASE = "http://127.0.0.1:8001/api/signature-mockups"
PHOTO = "https://images.unsplash.com/photo-1469474968028-56623f02e42e?w=1800&q=85"
TPLS = ["white-gallery", "editorial-neutral", "collector-living", "saturated-terracotta"]
for tpl in TPLS:
    payload = {"template_id": tpl, "photo_url": PHOTO, "frame_color": "#1A1817",
               "mat_color": "#F2EAD6", "is_square": False, "style": "cm_photoreal"}
    body = json.dumps(payload).encode()
    req = urllib.request.Request(f"{BASE}/render", data=body, method="POST",
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=120) as r:
        data = json.loads(r.read())
        png = base64.b64decode(data["composite_png_base64"])
        open(f"/tmp/sig_matrix/FINAL_{tpl}.png", "wb").write(png)
        print(f"✓ {tpl}: {len(png)//1024} kB")
EOF
```

### Step 4 — Build the comparison gallery

Mirror the structure of the gallery writer used in the A2 round (the user
has seen and confirmed this layout works). The two columns per template:

- Left: `AB_{tid}_legacy.png` (current shipped flat rectangle — DO NOT
  regenerate, just reuse from `/tmp/sig_matrix/`)
- Right: `FINAL_{tid}.png` (new photographed-frame render)

Include both a full export and a zoomed frame-corner crop per template.

### Step 5 — Hand back to the user with the gallery URL

`https://luxury-frame-2.preview.emergentagent.com/api/sig-evidence/index.html`

Single evaluation question to surface:

> *"Would an artist who previously dismissed the app now see obvious
> premium value?"*

### Step 6 — If the answer is not clearly YES

Per the user's explicit instruction, **stop investing in Signature Mockups
and reassess the product direction.** No further visual-quality experiments.

### Step 7 — If the answer is YES

Switch the production default in `/app/backend/signature_mockups.py`:

```python
style: str = Field("cm_photoreal", ...)
```

…and re-run the existing `deep_testing_backend_v2` suite to confirm no
regression in `/render` performance / size envelopes / error codes.

---

## 5. What MUST NOT be touched until resumption

These are tripwires. If a future agent (or main agent) violates them, they
are reverting clearly considered work that the user has explicitly approved.

- ❌ **Do not search for or download additional frame asset candidates.**
  The user owns asset procurement from here.
- ❌ **Do not run further texture / supersampling / procedural experiments.**
  All three are documented failures.
- ❌ **Do not change the served default `style`.** It is `"legacy"` and must
  stay there until Step 7 above.
- ❌ **Do not delete `/app/backend/photoreal_frame.py`,
  `frame_sticker.py`, `extract_cm_frame.py`, or the asset files under
  `/app/backend/assets/signature_mockups/{frames,textures}/`.** They are the
  preserved resumption surface.
- ❌ **Do not touch the catalogue.** 4 templates, 2 FREE / 2 PRO, mask
  coordinates frozen. The user signed off on this set after the original
  Phase 1 validation matrix.
- ❌ **Do not invoke `expo_frontend_testing_agent` for Signature Mockups
  changes** without explicit user approval.

---

## 6. Suggested next product moves (orthogonal to Signature Mockups)

These were already on the user's roadmap before this thread; surface them
when the user signals "what's next" rather than auto-starting:

- **P1: Phase F — Launch Readiness** (icons, splash, store metadata,
  permission strings, screenshots, subscription copy).
- **P2: Phase T4 — Exhibition Planning** in Display Advisor (Single,
  Diptych, Triptych, Gallery Wall, Salon).
- **P3: Reanimated square-frame interpolation bug** (maintenance).
- **P4: Physical-device export reliability** (iOS P3 sRGB, WhatsApp
  legibility).

None of these depend on Signature Mockups frame realism. They can proceed
independently while the donor PNG is in procurement.

---

## 7. One-paragraph summary for future-me

Signature Mockups feature works end-to-end at flat-rectangle quality and
ships today. Three rounds of frame-realism upgrades (procedural multi-bevel,
real wood texture modulation, Creative Market 9-slice) all failed the
"would an artist post this" eyeball test. The 9-slice pipeline mechanics
in `/app/backend/frame_sticker.py` are correct — only the input donor PNG
was contaminated. User is procuring a clean donor and will hand it over for
a final, single-shot validation. Until that asset arrives, no further
frame-rendering work happens.
