/**
 * Playwright configuration — Sprint 2026-07-02.
 *
 * Runs the deployed-web SPA against a headless Chromium at mobile
 * (iPhone 12) and desktop viewports so the same specs guard both
 * the primary mobile deploy target and the desktop preview.
 *
 * Local dev:
 *   $ yarn build:web            # generates ./dist static bundle
 *   $ yarn test:e2e-web         # launches the config's webServer
 *
 * CI (see `.github/workflows/frontend-ci.yml`):
 *   The `test-e2e-web` job runs the same commands on ubuntu-latest.
 *   The webServer command is invoked automatically by Playwright.
 *
 * Failure mode: any spec failing exits non-zero and the CI job
 * turns red. Traces + screenshots are captured on failure and
 * uploaded via the workflow's `actions/upload-artifact` step.
 */
import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3000);
const BASE_URL = process.env.E2E_BASE_URL ?? `http://localhost:${PORT}`;

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false, // Metro/Expo web bundling is CPU-heavy — serialise.
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  reporter: process.env.CI
    ? [["github"], ["html", { open: "never", outputFolder: "playwright-report" }]]
    : [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]],
  use: {
    baseURL: BASE_URL,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },
  projects: [
    {
      name: "mobile-chrome",
      use: {
        ...devices["iPhone 12"],
        // Force landscape-friendly desktop hit for the same specs so we
        // catch responsive breakpoints; overridden per-spec via
        // `page.setViewportSize` when a specific device layout matters.
      },
    },
    {
      name: "desktop-chrome",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } },
    },
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined // targeting a remote deploy → don't spawn a local server
    : {
        command: "yarn serve:web",
        port: PORT,
        timeout: 180_000,
        reuseExistingServer: !process.env.CI,
        stdout: "pipe",
        stderr: "pipe",
      },
});
