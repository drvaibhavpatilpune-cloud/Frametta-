// ── ESLint flat config — Sprint 2026-06-29 ───────────────────────
// Inherits the Expo preset (handles React Native + JSX globals)
// and layers on the stricter "missing-import" gates the team
// agreed to harden after the AIDesigner `useRef` regression.
//
// Why a separate JS / TS block?
//   The bundled `expo` preset disables `no-undef` for `.ts` /
//   `.tsx` files because the TypeScript compiler already catches
//   undefined identifiers more precisely (and ESLint can't see
//   typed module re-exports). We follow the same pattern but
//   explicitly RE-ENABLE `no-undef` as an **error** for plain
//   `.js` / `.jsx` files where TypeScript isn't the safety net.
//   For `.ts` / `.tsx` we rely on the new `yarn typecheck`
//   (`tsc --noEmit`) pre-bundle gate documented in package.json.
//
// References:
//   https://typescript-eslint.io/troubleshooting/faqs/eslint/
//   https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*', 'node_modules/*', '.expo/*', 'e2e/*', 'playwright-report/*', 'test-results/*'],
  },
  // ── Strict no-undef for plain JS — catches missing imports. ──
  {
    files: ['**/*.js', '**/*.jsx', '**/*.mjs', '**/*.cjs'],
    rules: {
      // Promote `no-undef` from off/warn → ERROR for JS files so a
      // forgotten `import` (e.g. a hook used before its import line)
      // breaks the lint build and never ships to bundling.
      'no-undef': 'error',
    },
  },
  // ── TS/TSX safety net ────────────────────────────────────────
  // TypeScript already catches `no-undef`; we keep the rule OFF
  // here to avoid noisy false-positives on ambient module typings.
  // The `yarn typecheck` script is the authoritative gate for TS.
  {
    files: ['**/*.ts', '**/*.tsx'],
    rules: {
      'no-undef': 'off',
    },
  },
]);
