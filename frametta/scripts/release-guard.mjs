#!/usr/bin/env node
// Pre-flight guard for `npm run release:production`.
//
// The single most catastrophic thing that can happen with an OTA update
// is publishing a bundle that references a native capability (plugin /
// permission / usage-description / native code) that old store binaries
// don't have. The rollback safety net does NOT catch that — see
// README-BUILD.md's "Failure mode if you forget to bump runtimeVersion"
// section for the full breakdown.
//
// The only reliable prevention is discipline: before every prod OTA,
// answer honestly whether the diff since the last STORE build touches
// any native surface. This script forces you to answer that question
// out loud (typing YES) before the upload proceeds.
//
// Runs BEFORE the build + upload chain, so a NO exits cleanly with no
// side effects. Skips itself entirely on staging (staging is where you
// experiment, not where you gate).
//
// Bypass for automation (e.g. CI):
//   RELEASE_GUARD_BYPASS=1 npm run release:production
//   (Only use this if the calling script has already verified the diff.)

import { readFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");

// ---------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------
const c = {
  reset: "\x1b[0m",
  dim: "\x1b[2m",
  bold: "\x1b[1m",
  red: "\x1b[31m",
  yellow: "\x1b[33m",
  green: "\x1b[32m",
  cyan: "\x1b[36m",
};

function bail(msg, code = 1) {
  console.error(`${c.red}✖${c.reset} ${msg}`);
  process.exit(code);
}

function ok(msg) {
  console.log(`${c.green}✔${c.reset} ${msg}`);
}

function warn(msg) {
  console.log(`${c.yellow}⚠${c.reset} ${msg}`);
}

/**
 * Attempt to detect native-surface changes automatically from git.
 * If the repo isn't a git repo, or git isn't installed, we still gate
 * on the interactive prompt — this is a hint, not a source of truth.
 */
async function detectNativeSurfaceHeuristic() {
  return new Promise((resolve) => {
    const git = spawn("git", ["diff", "--name-only", "HEAD~1..HEAD", "--", "."], {
      cwd: ROOT,
      stdio: ["ignore", "pipe", "ignore"],
    });
    let out = "";
    git.stdout.on("data", (d) => (out += d.toString()));
    git.on("error", () => resolve(null));
    git.on("exit", (code) => {
      if (code !== 0) return resolve(null);
      const files = out.split("\n").filter(Boolean);
      const nativeHits = files.filter((f) => {
        return (
          f === "capacitor.config.json" ||
          f === "package.json" ||
          f.startsWith("android/") ||
          f.startsWith("ios/")
        );
      });
      resolve(nativeHits);
    });
  });
}

// ---------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------
async function main() {
  if (process.env.RELEASE_GUARD_BYPASS === "1") {
    warn("RELEASE_GUARD_BYPASS=1 — skipping pre-release confirmation.");
    return runReleaseChain();
  }

  console.log("");
  console.log(`${c.cyan}${c.bold}▶ Pre-release check — production channel${c.reset}`);
  console.log(c.dim + "─".repeat(60) + c.reset);

  // Read current runtimeVersion for context.
  let runtimeVersion = "unknown";
  try {
    const cfg = JSON.parse(await readFile(join(ROOT, "capacitor.config.json"), "utf8"));
    runtimeVersion = cfg?.plugins?.OtaKit?.runtimeVersion ?? "unset";
  } catch {
    warn("Could not read capacitor.config.json — proceeding without runtimeVersion context.");
  }
  console.log(`  Current OtaKit runtimeVersion: ${c.bold}${runtimeVersion}${c.reset}`);

  // Heuristic: has anything native-looking changed in the last commit?
  const heuristic = await detectNativeSurfaceHeuristic();
  if (heuristic === null) {
    console.log(c.dim + "  (git not available for auto-hint; interactive prompt only)" + c.reset);
  } else if (heuristic.length > 0) {
    console.log("");
    warn("Since the last commit, these NATIVE-adjacent files changed:");
    for (const f of heuristic) console.log(`    ${c.yellow}·${c.reset} ${f}`);
    warn(
      "This is a hint, not a source of truth — but if any of these represent " +
        "a new plugin / permission / usage-description / native code change, " +
        "you MUST bump runtimeVersion and ship a new store build FIRST.",
    );
  } else {
    console.log(c.dim + "  (no native-surface files touched in HEAD; still confirming manually)" + c.reset);
  }

  console.log("");
  console.log(
    `${c.bold}Since your last STORE build (App Store / Play Store submission),` +
      ` have you added any of the following?${c.reset}`,
  );
  console.log("");
  console.log(`  ${c.dim}·${c.reset} A new Capacitor plugin (e.g. @capacitor/haptics)`);
  console.log(`  ${c.dim}·${c.reset} A new Android permission (<uses-permission> in AndroidManifest.xml)`);
  console.log(`  ${c.dim}·${c.reset} A new iOS usage-description string (NS*UsageDescription in Info.plist)`);
  console.log(`  ${c.dim}·${c.reset} Native code changes in android/ or ios/`);
  console.log(`  ${c.dim}·${c.reset} A min-SDK bump (iOS or Android)`);
  console.log(`  ${c.dim}·${c.reset} A Capacitor major-version upgrade`);
  console.log(`  ${c.dim}·${c.reset} Any icon / splash / bundle-ID change`);
  console.log("");

  const rl = createInterface({ input, output });
  const answer = (await rl.question(
    `Type ${c.bold}YES${c.reset} if NONE of the above apply and this is truly a web-only change,\n` +
      `or ${c.bold}anything else${c.reset} to abort: `,
  )).trim();
  rl.close();

  if (answer !== "YES") {
    console.log("");
    bail(
      `Release aborted (you did not type YES).\n\n` +
        `  If any native surface changed, you MUST:\n` +
        `    1. Bump runtimeVersion in capacitor.config.json (e.g. "1" → "2")\n` +
        `    2. Rebuild native (npm run sync:production && open Xcode / Android Studio)\n` +
        `    3. Submit a new store build\n` +
        `    4. Only then run npm run release:production for the new bundle`,
      2,
    );
  }

  ok(`Confirmed. Proceeding with build + upload to production...\n`);
  return runReleaseChain();
}

function runReleaseChain() {
  // Delegate to: npm run build && otakit upload dist --release production
  const build = spawn("npm", ["run", "build"], { cwd: ROOT, stdio: "inherit" });
  build.on("exit", (buildCode) => {
    if (buildCode !== 0) process.exit(buildCode ?? 1);
    const upload = spawn(
      "npx",
      ["otakit", "upload", "dist", "--release", "production"],
      { cwd: ROOT, stdio: "inherit" },
    );
    upload.on("exit", (code) => process.exit(code ?? 0));
  });
}

main().catch((err) => bail(String(err && err.stack ? err.stack : err)));
