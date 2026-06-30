#!/usr/bin/env node
/**
 * verify-toast-contract.js — sprint 2026-06-29
 *
 * Lightweight static check that the upload-success toast remains
 * locked at the agreed 2000 ms window across every call site +
 * the shared hook's default. Runs as part of `yarn precheck` so a
 * future refactor that bumps the duration trips this in CI.
 *
 * Why a script and not jest?
 *   The repo does not ship a jest runner, and adding one for a
 *   single contract assertion would be heavier than the contract
 *   itself. This script greps the source and exits non-zero if
 *   the invariant is violated — same result, zero new deps.
 */
"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const REQUIRED_DURATION_MS = 2000;

const CHECKS = [
  {
    file: "src/hooks/useTransientToast.ts",
    pattern: /DEFAULT_DURATION_MS\s*=\s*2000\b/,
    name: "Hook default duration constant",
  },
  {
    file: "src/screens/AIDesigner.tsx",
    pattern: /uploadToast\.show\(\s*"Image uploaded successfully"\s*,\s*2000\s*\)/,
    name: "AI Designer upload toast call",
  },
  {
    file: "app/custom-studio.tsx",
    pattern: /uploadToast\.show\(\s*"Image uploaded successfully"\s*,\s*2000\s*\)/,
    name: "Custom Studio upload toast call (room + artwork)",
    requireOccurrences: 2,
  },
];

let failed = 0;
for (const check of CHECKS) {
  const filePath = path.join(ROOT, check.file);
  if (!fs.existsSync(filePath)) {
    console.error(`[toast-contract] MISSING FILE: ${check.file}`);
    failed += 1;
    continue;
  }
  const src = fs.readFileSync(filePath, "utf8");
  const required = check.requireOccurrences ?? 1;
  const globalPattern = new RegExp(check.pattern.source, "g");
  const matches = src.match(globalPattern) || [];
  if (matches.length < required) {
    console.error(
      `[toast-contract] FAIL: ${check.name} — expected >= ${required} ` +
        `match(es) of /${check.pattern.source}/ in ${check.file}; ` +
        `found ${matches.length}`,
    );
    failed += 1;
  } else {
    console.log(
      `[toast-contract] OK   ${check.name} (${matches.length} match(es))`,
    );
  }
}

if (failed > 0) {
  console.error(
    `\n[toast-contract] ${failed} assertion(s) failed — upload-success toast ` +
      `must remain locked at ${REQUIRED_DURATION_MS} ms across all surfaces.`,
  );
  process.exit(1);
}
console.log(
  `\n[toast-contract] ✅ Toast duration locked at ${REQUIRED_DURATION_MS} ms across all call sites.`,
);
process.exit(0);
