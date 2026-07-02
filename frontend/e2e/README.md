# Web E2E Specs (Playwright)

Sprint 2026-07-02 addition — smoke + regression coverage for the
Mockup Studio deployed-web build.

## Layout

```
e2e/
├── smoke.spec.ts               ← Home → Templates → Canvas navigation smoke
├── canvas-render.spec.ts       ← Room-asset renders (not black), overlay hides
└── scale-slider.spec.ts        ← 65% min clamp + reset behaviour
```

## Running

```bash
# One-off local run (spins up a static web server on :3000)
yarn test:e2e-web

# Target a remote deploy (skip the built-in webServer)
E2E_BASE_URL=https://app.emergent.sh yarn test:e2e-web

# Debug a single spec headed
yarn playwright test e2e/scale-slider.spec.ts --headed
```

## CI

Runs in the `test-e2e-web` job of
`.github/workflows/frontend-ci.yml`. Reports + traces are uploaded
as the `e2e-test-results` artifact on every run.
