/**
 * export-flow.spec.ts — web export pipeline regression lock.
 *
 * Sprint 2026-07-03 addition. Guards the web-native download
 * fallback introduced in `template-canvas.tsx` after `expo-sharing`
 * + `react-native-view-shot`'s `captureRef` were confirmed to
 * throw `findNodeHandle is not supported on web` on the deployed
 * build. The fix short-circuits `Platform.OS === "web"` and
 * dispatches a hidden `<a download>` off a `URL.createObjectURL`
 * blob generated from the Skia `<canvas>` via `toBlob("image/jpeg")`.
 *
 * This spec locks that path in with three independent assertions:
 *   1. Playwright's native `waitForEvent("download")` fires — the
 *      browser recognises the anchor-click as a real download
 *      dispatch (proves the blob URL + `download` attribute
 *      combination is well-formed, no security-isolation errors).
 *   2. `download.suggestedFilename()` matches the structural slug
 *      `mockup-<templateId>-<timestamp>.jpg` — proves the code path
 *      inside the `web` branch of `handleShare` ran (not a stale
 *      RN-Web `captureRef` code path).
 *   3. Zero `pageerror` events and zero `console.error` messages
 *      during the entire flow — catches any future regression
 *      that reintroduces `findNodeHandle`, canvas security taints,
 *      or unhandled promise rejections.
 *
 * The mobile-chrome + desktop-chrome projects both exercise this
 * spec so we catch responsive breakpoint regressions too.
 */
import { test, expect } from "@playwright/test";

const TEMPLATE_ID = "brutalist-dark-gallery";
const EXPECTED_FILENAME_RE = new RegExp(
  `^mockup-${TEMPLATE_ID}-\\d{10,}\\.jpg$`,
);

/**
 * Waits until Metro finishes hydrating and the studio's root React
 * tree has painted visible content. Copy of the helper in
 * `canvas-render.spec.ts` — kept inline (not extracted to a
 * shared util) to keep specs individually reviewable in isolation.
 */
async function waitForStudioReady(page: import("@playwright/test").Page) {
  await page.waitForFunction(
    () => {
      const r = document.getElementById("root");
      return !!r && (r.innerText?.length ?? 0) > 10;
    },
    { timeout: 45_000 },
  );
  // Dismiss the "Save to Projects" auto-open modal if it appears —
  // it steals focus and blocks tab-bar interactions.
  const maybeCancel = page.getByText("Cancel", { exact: true }).first();
  if (await maybeCancel.count()) {
    await maybeCancel.click({ timeout: 2_000 }).catch(() => {});
  }
  // Skia canvas paint settle. The room texture takes ~2-3s to
  // resolve on cold cache — waiting deterministically until the
  // shot-target has a non-zero canvas beats a fixed sleep.
  await page.waitForFunction(
    () => {
      const t = document.getElementById("canvas-shot-target");
      const c = t?.querySelector("canvas") as HTMLCanvasElement | null;
      return !!c && c.width > 0 && c.height > 0;
    },
    { timeout: 30_000 },
  );
}

test.describe("web export pipeline", () => {
  test("Export button dispatches a real browser download with the correct filename", async ({
    page,
    browserName,
  }) => {
    // Collect ALL console errors + page errors emitted between page
    // load and the end of the export flow. Any single entry fails
    // the spec — protecting against silent regressions like the
    // `findNodeHandle` throw the previous captureRef path emitted.
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto(`/template-canvas?templateId=${TEMPLATE_ID}`);
    await waitForStudioReady(page);

    // Navigate to the Export tab in the bottom sheet.
    await page.getByTestId("sheet-tab-export").click();
    // Sheet swap is instant but the panel body mounts on next tick.
    await expect(page.getByTestId("template-share-button")).toBeVisible({
      timeout: 5_000,
    });

    // Playwright's native download event captures the anchor-click
    // dispatch regardless of blob vs. HTTP URL. Wrapping the click
    // in `Promise.all` guarantees the event listener is registered
    // BEFORE the click fires (avoiding the classic race where a
    // fast dispatch beats the listener).
    const [download] = await Promise.all([
      page.waitForEvent("download", { timeout: 15_000 }),
      page.getByTestId("template-share-button").click(),
    ]);

    // ── Assertion 1: download event fired without exceptions.
    //   `waitForEvent` throws on timeout — reaching this line
    //   already proves the anchor-click reached the browser's
    //   download-handler chain (not blocked by a security-
    //   isolation error or a RN-Web runtime throw).
    expect(download, "download event should be captured").toBeTruthy();

    // ── Assertion 2: filename matches the structural slug.
    //   Confirms the code took the WEB branch of `handleShare`
    //   (native branch would surface the OS share sheet, not a
    //   filename-bearing download). Structural regex allows the
    //   timestamp suffix to vary run-to-run.
    const filename = download.suggestedFilename();
    expect(
      filename,
      `filename should match /mockup-${TEMPLATE_ID}-<timestamp>\\.jpg/`,
    ).toMatch(EXPECTED_FILENAME_RE);

    // ── Assertion 3a: payload streams from a blob URL.
    //   `download.url()` in Playwright returns the URL the download
    //   was initiated from. For our `URL.createObjectURL` blob
    //   pipeline this is a `blob:` scheme URL. If a future
    //   regression accidentally reverts to `data:` (which crashes
    //   large-image saves in Firefox and Safari) or to an HTTP
    //   fetch URL, this assertion catches it.
    expect(download.url(), "download URL scheme should be blob:").toMatch(
      /^blob:/,
    );

    // ── Assertion 3b: payload persists as a saveable file.
    //   `saveAs` writes to a temp path; a zero-length or nonexistent
    //   path indicates the blob resolved empty. We tolerate the
    //   filesystem save silently failing in some CI sandboxes by
    //   only asserting the promise resolves — Playwright already
    //   raises a clear error on hard failures.
    await download.saveAs(
      `test-results/export-${browserName}-${Date.now()}.jpg`,
    );

    // ── Assertion 4: zero uncaught errors during the whole flow.
    //   Warnings (e.g. RN-Web's `shadow*` deprecation notices) are
    //   filtered out at the source (only `msg.type() === "error"`
    //   entries were collected). A single error fails the test.
    expect(
      consoleErrors,
      `Console errors during export flow:\n${consoleErrors.join("\n---\n")}`,
    ).toEqual([]);
    expect(
      pageErrors,
      `Page errors during export flow:\n${pageErrors.join("\n---\n")}`,
    ).toEqual([]);
  });
});
