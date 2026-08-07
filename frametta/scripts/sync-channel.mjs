#!/usr/bin/env node
// Sync helper that patches OtaKit.channel in capacitor.config.json before
// running `npx cap sync`, so the same source tree can build either
// a staging or a production binary without hand-editing config.
//
// Usage:
//   OTAKIT_CHANNEL=staging    node scripts/sync-channel.mjs
//   OTAKIT_CHANNEL=production node scripts/sync-channel.mjs        (default)
//
// npm shortcuts (see package.json):
//   npm run sync:staging
//   npm run sync:production
//
// Behaviour:
//   1. Reads capacitor.config.json.
//   2. Rewrites plugins.OtaKit.channel to OTAKIT_CHANNEL (default: production).
//   3. Runs `npx cap sync`.
//   4. Leaves the config file with the channel it just synced — this is
//      intentional: the channel that's on disk reflects the last binary
//      you built. Do a subsequent `npm run sync:production` to flip back
//      before archiving a store build.
//
// We patch on disk (not in memory) because Capacitor CLI can't consume an
// ESM export from a JS/TS file in this project (package.json is
// "type": "module" and the CLI's require() doesn't unwrap __esModule
// defaults). JSON is the only config format Capacitor CLI reads reliably
// under this configuration.

import { readFile, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const CONFIG = join(__dirname, "..", "capacitor.config.json");

const requestedChannel = (process.env.OTAKIT_CHANNEL || "production").trim();
const VALID_CHANNELS = new Set(["staging", "production"]);
if (!VALID_CHANNELS.has(requestedChannel)) {
  console.error(
    `[sync-channel] OTAKIT_CHANNEL="${requestedChannel}" is not one of: ${[
      ...VALID_CHANNELS,
    ].join(", ")}`,
  );
  process.exit(2);
}

const raw = await readFile(CONFIG, "utf8");
const cfg = JSON.parse(raw);

if (!cfg.plugins || !cfg.plugins.OtaKit) {
  console.error(
    "[sync-channel] capacitor.config.json has no plugins.OtaKit section — is the plugin installed?",
  );
  process.exit(3);
}

const previousChannel = cfg.plugins.OtaKit.channel;
cfg.plugins.OtaKit.channel = requestedChannel;

await writeFile(CONFIG, JSON.stringify(cfg, null, 2) + "\n", "utf8");
console.log(
  `[sync-channel] Patched OtaKit.channel: ${previousChannel} → ${requestedChannel}`,
);

// Delegate to Capacitor CLI.
const child = spawn("npx", ["cap", "sync"], {
  stdio: "inherit",
  cwd: join(__dirname, ".."),
});
child.on("exit", (code) => process.exit(code ?? 0));
