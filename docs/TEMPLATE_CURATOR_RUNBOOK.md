# Template Curator Runbook — Mockup Studio

**Audience:** Anyone adding, editing, or promoting a new background-room
template to the Mockup Studio production catalogue.

**Purpose:** This runbook codifies the **mandatory deployment gate** every
new template must clear before its manifest entry is merged and deployed.
The gate exists because a single wrong `frameOpening` quad causes visible
artwork mis-projection across every user session — and downstream visual
regression snapshots will lock in the drift as a "new baseline" unless we
catch it here first.

> **TL;DR — Do not merge a new template until you have run the
> `preview_frame_openings.py` overlay tool AND visually verified the RED
> quad frames the target wall opening.**

---

## 1. When this runbook applies

Trigger this workflow whenever you:

- Add a new template entry to the catalogue manifest.
- Change the `frameOpening` / `destQuad` coordinates of an existing template.
- Swap the background room image (`imageUri`) of an existing template.
- Reshoot / re-crop a room asset (even at same aspect ratio).

Skip this workflow **only** for pure cosmetic changes (label, category,
tags) that do not touch geometry or imagery.

---

## 2. The Mandatory Deployment Gate

### Step 1 — Run the overlay preview tool

From the backend scripts directory, run:

```bash
cd /app/backend/scripts
python3 preview_frame_openings.py --templates <new-template-id>
```

Multiple IDs may be comma-separated:

```bash
python3 preview_frame_openings.py \
    --templates gallery-spotlight-gold-frame,japandi-platform-bedroom
```

Or preview every template that drifts more than N pixels from the
CV-detected opening:

```bash
python3 preview_frame_openings.py --drift-threshold 50
```

Output artefacts land in:

```
/app/test_reports/manifest_previews/
    <template-id>.jpg   ← annotated preview
    _index.md           ← Markdown gallery summary
```

> These files are **gitignored on purpose** — they are ephemeral QA
> artefacts, not source of truth. Regenerate any time.

### Step 2 — Manually audit the RED overlay

Open `<template-id>.jpg` and confirm each of the following:

| Check | Pass criterion |
| --- | --- |
| **RED rectangle position** | Corners land exactly on the room's visible frame opening / wall slot. |
| **RED rectangle rotation** | Matches the perspective of the wall — no skew mismatch. |
| **RED vs GREEN alignment** | Where a GREEN (auto-detected) quad exists, the RED manifest quad should agree within a few pixels. Large divergence = re-check manifest math. |
| **Frameless backdrops** | The RED quad occupies a compositionally correct slot on the wall (no floating in mid-air, not intersecting furniture/props). |
| **Corner order** | Top-left → top-right → bottom-right → bottom-left, walking the visible frame. Off-by-one corner permutation is the #1 defect. |

If any check fails: **do not merge.** Adjust the manifest, rerun the
preview, and re-audit.

### Step 3 — Sign-off

Only after every check above passes may you:

1. Commit the manifest changes.
2. Push the branch.
3. Open the PR.

The curator's PR description must include the line:

```
Curator gate: preview_frame_openings.py audited for <template-id>. RED quad verified.
```

CI will subsequently re-run the automated visual regression sweep
(`.github/workflows/ci-visual.yml`). That sweep enforces byte-level
diffing against the locked baselines — it is **not** a substitute for
the curator's eye at Step 2, since the baselines can only lock in what
is already correct.

---

## 3. Related Tooling & References

- **Preview overlay tool:** `/app/backend/scripts/preview_frame_openings.py`
- **CV-based opening detector:** `/app/backend/scripts/detect_frame_openings.py`
- **Visual regression sweep:** `/app/frontend/scripts/visual_regression_sweep.py`
- **CI regression gate:** `/app/.github/workflows/ci-visual.yml`
- **Deploy pre-check:** `/app/frontend/scripts/ci-visual-regression.sh`
- **Baseline snapshot store (locked):** `/app/test_reports/baselines/visual_sweep/`

### Regenerating visual baselines

Only after an **intentional, curator-approved** geometry change should
you refresh baselines:

```bash
cd /app/frontend
python3 scripts/visual_regression_sweep.py --update-baselines
```

Commit the resulting baseline PNGs together with the manifest change so
CI has a coherent set to diff against.

---

## 4. Common Failure Modes

1. **Off-by-one corner order** — RED quad appears "twisted" (bowtie).
   Fix: cycle the four points until orientation matches.
2. **Aspect ratio mismatch after room re-crop** — RED quad extends past
   the visible frame edge. Fix: rescale the corners proportional to the
   new image dimensions, do not translate.
3. **Frameless room, RED quad drifts into furniture** — the compositional
   slot needs re-picking; consult the design brief for the room's
   intended focal wall.
4. **Missing manifest entry surfaces as CI regression** — remember to
   also add the template to the `templateCatalog` export used by the
   sweep, otherwise it will silently skip.

---

## 5. Ownership

- **Curator gate owner:** Mockup Studio content team.
- **Tooling owner:** Platform / render pipeline team.
- **Escalation:** If the preview tool crashes on a new template, file
  under the `render-pipeline` label with the template id and the
  offending manifest snippet.

_Last updated: sprint 2026-07-16._
