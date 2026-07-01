# Frontend CI + Deploy Gate

Sprint 2026-06-29 (final) — this document captures the static-analysis
gates that guard every deploy of the FrameLab Expo app.

## The gate chain

Two npm scripts share the same underlying assertions:

| Script | When it runs | What it checks |
| ------ | ------------ | -------------- |
| `yarn prebuild` | Locally, before `expo prebuild` / native codegen | `tsc --noEmit` → verify:toast → lint |
| `yarn deploy:check` | CI (GitHub Actions) and Emergent publish | Same three checks, deploy-labelled |
| `yarn predeploy` | Runs automatically before any `yarn deploy` alias | delegates to `deploy:check` |

Each script exits non-zero on the FIRST failing gate — subsequent gates
never run, so a TS compile error short-circuits before the linter or
toast verifier even start.

## The three assertions

1. **`yarn typecheck`** — `tsc --noEmit` across the entire workspace.
   Fails on any TypeScript error, including missing imports (the
   original AIDesigner `useRef` regression that motivated this sprint).
2. **`yarn verify:toast`** — static grep-based check that the upload
   success toast is locked at exactly **2000 ms** in the hook default
   and both call sites (AI Designer + Custom Studio). See
   `scripts/verify-toast-contract.js`.
3. **`yarn lint`** — ESLint with `no-undef: 'error'` promoted for
   plain JavaScript files (TS files rely on the typecheck gate).

## CI wiring

`.github/workflows/frontend-ci.yml` runs the exact same three gates on
every push to `main` and every PR into it. Emergent's Publish flow
integrates with the linked GitHub repo, so a PR that fails the
workflow cannot be merged when branch protection is enabled — giving
us a two-layer defence:

- **Developer machine** — `yarn prebuild` catches drift before commit.
- **CI (GitHub Actions)** — final backstop before deploy image builds.

## Mutation-tested guarantees

Sprint 2026-06-29 iteration 36 verified all three gates fail correctly
when tampered with:

- `const _check: number = 'string';` injected → `TS2322`, exit 2.
- Toast duration `2000 → 1500` → verify:toast reports the FAILing file
  and expected pattern, exit 1.
- `Ionicons name="not-a-real-icon"` → typed name union rejects, exit 2.

All mutations were reverted cleanly with zero git diff.

## When adding new checks

Extend `deploy:check` in `package.json` (not the shorter `precheck`,
which is scoped to the local dev loop). Update
`.github/workflows/frontend-ci.yml` to add the same step so CI and
local stay in sync.
