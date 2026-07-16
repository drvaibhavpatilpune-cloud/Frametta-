# Mockup Studio

An Expo (web + native) application for generating photorealistic room-based
artwork mockups, powered by `@shopify/react-native-skia` and a locked,
pixel-verified template catalogue.

## Repo layout

- `frontend/` — Expo app (Metro dev server, file-based routing under `app/`)
- `backend/` — FastAPI service + curator/diagnostic scripts
- `docs/` — Operational runbooks and QA references
- `test_reports/` — Ephemeral QA output (gitignored)

## Operational Runbooks

Before touching template geometry, imagery, or the render path, read:

- **[Template Curator Runbook](docs/TEMPLATE_CURATOR_RUNBOOK.md)** —
  **mandatory deployment gate** for any new / edited room template.
  Run `python3 preview_frame_openings.py --templates <id>` and manually
  audit the RED overlay before signing off on a deploy.
- **[Hardware QA Checklist](docs/HARDWARE_QA_CHECKLIST.md)**
- **[Skia Shader Visual Diff Baseline](docs/SKIA_SHADER_VISUAL_DIFF_BASELINE.md)**
- **[Deploy Gate](docs/deploy-gate.md)**

## Visual Regression Gate

Every deploy must pass the automated Playwright sweep:

```bash
cd frontend
yarn ci:visual                           # run against locked baselines
python3 scripts/visual_regression_sweep.py --update-baselines  # only after curator sign-off
```

CI enforcement lives at `.github/workflows/ci-visual.yml`.
