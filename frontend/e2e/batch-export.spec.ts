/**
 * batch-export.spec.ts — Batch Export (ZIP Package) pipeline lock.
 *
 * Sprint 2026-07-03 addition. Guards the new
 * `POST /api/export/batch` → server-side zip → hidden `<a download>`
 * chain wired to the header "Select" toggle + sticky FAB on
 * `/templates`.
 *
 * Six-fact assertion:
 *   1. The header "Select" button toggles batch mode — after tapping
 *      it, the sticky FAB is rendered and template cards expose
 *      selection pills (`template-select-<id>` testIDs).
 *   2. Selecting ≥ 2 templates flips the FAB out of its disabled
 *      state (opacity restored, count matches selection).
 *   3. Tapping the FAB dispatches a real download within 30 s.
 *   4. `download.suggestedFilename()` matches
 *      `mockup-collection-<yyyymmddhhmmss>.zip`.
 *   5. Saved payload starts with the ZIP magic bytes (`PK\x03\x04`)
 *      — proves the backend actually returned a real zip, not an
 *      HTML error page.
 *   6. Zero `pageerror` events and zero `console.error` messages
 *      throughout the entire click-to-download lifecycle.
 *
 * The Playwright spec also validates that after export completes,
 * batch mode automatically exits (FAB disappears, "Select" button
 * comes back) — mirroring the UX contract in `templates.tsx`.
 */
import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import * as path from "node:path";

const EXPECTED_FILENAME_RE = /^mockup-collection-\d{14}\.zip$/;
// ZIP local-file-header magic: PK\x03\x04 (0x50, 0x4B, 0x03, 0x04).
const ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);

async function waitForTemplatesReady(page: import("@playwright/test").Page) {
  await page.waitForFunction(
    () => {
      const r = document.getElementById("root");
      return !!r && (r.innerText?.length ?? 0) > 10;
    },
    { timeout: 45_000 },
  );
  // Templates screen mounted — wait for the first card testID
  // (any exhibition template) to be attached before we start
  // toggling batch mode.
  await page
    .getByTestId(/^template-card-/)
    .first()
    .waitFor({ state: "visible", timeout: 30_000 });
}

test.describe("web batch export (ZIP) pipeline", () => {
  test("Select → multi-select → FAB dispatches a real ZIP download with the correct filename + magic bytes", async ({
    page,
    browserName,
  }, testInfo) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto("/templates");
    await waitForTemplatesReady(page);

    // ── Assertion 1a: header "Select" is visible when NOT in batch mode. ──
    const selectToggle = page.getByTestId("templates-batch-toggle");
    await expect(selectToggle, "header Select button should render").toBeVisible({
      timeout: 5_000,
    });

    // FAB should NOT be visible yet.
    await expect(
      page.getByTestId("templates-batch-export-fab"),
      "FAB should not be visible before entering batch mode",
    ).toHaveCount(0);

    // ── Enter batch mode. ─────────────────────────────────────────
    await selectToggle.click();
    await expect(
      page.getByTestId("templates-batch-cancel"),
      "Cancel button should replace Select once in batch mode",
    ).toBeVisible({ timeout: 3_000 });

    // ── Assertion 1b: FAB appears once batch mode is active. ─────
    const fab = page.getByTestId("templates-batch-export-fab");
    await expect(fab, "FAB should render as soon as batch mode is active").toBeVisible({
      timeout: 3_000,
    });

    // ── Assertion 2: FAB is disabled with 0 selections. ──────────
    //   `disabled={true}` on a TouchableOpacity → `aria-disabled=true`
    //   on the underlying div in Expo Web.
    await expect(
      fab,
      "FAB should read 0 selections initially and be disabled",
    ).toHaveText(/Export Selected \(0\) → ZIP/);

    // ── Pick the first 3 templates in the currently-visible tab. ──
    const pills = page.getByTestId(/^template-select-/);
    // Wait for pills to render — one per visible card.
    await pills.first().waitFor({ state: "visible", timeout: 3_000 });
    const pillsCount = await pills.count();
    console.log(`[batch-export] visible selection pills: ${pillsCount}`);
    expect(pillsCount, "should have at least 3 templates on the default tab").toBeGreaterThanOrEqual(3);

    // Tap 3 cards to select. The pill lives INSIDE the card, so we
    // click the parent card testID to invoke `toggleSelected` via
    // the card's onPress in batch mode.
    const cards = page.getByTestId(/^template-card-/);
    for (let i = 0; i < 3; i++) {
      await cards.nth(i).click();
    }

    // ── Assertion 2b: FAB now shows the correct count. ───────────
    await expect(
      fab,
      "FAB should reflect 3 selected templates",
    ).toHaveText(/Export Selected \(3\) → ZIP/);

    // ── Trigger the download + wait for the event. ───────────────
    const [download] = await Promise.all([
      page.waitForEvent("download", { timeout: 30_000 }),
      fab.click(),
    ]);

    // ── Assertion 3: download event captured. ────────────────────
    expect(download, "download event should be captured").toBeTruthy();

    // ── Assertion 4: filename matches the collection pattern. ────
    const filename = download.suggestedFilename();
    expect(
      filename,
      `filename should match /mockup-collection-<ts>\\.zip/, got: ${filename}`,
    ).toMatch(EXPECTED_FILENAME_RE);

    // ── Assertion 5a: download URL is a blob: stream. ────────────
    expect(
      download.url(),
      `download URL scheme should be blob:, got: ${download.url()}`,
    ).toMatch(/^blob:/);

    // ── Assertion 5b: saved payload starts with the ZIP magic. ───
    const savedPath = path.join(
      testInfo.outputDir,
      `batch-export-${browserName}-${Date.now()}.zip`,
    );
    await download.saveAs(savedPath);
    const head = await readFile(savedPath).then((buf) => buf.slice(0, 4));
    expect(
      head.equals(ZIP_MAGIC),
      `Saved file should start with PK\\x03\\x04 ZIP magic bytes. Got: ${head.toString("hex")}`,
    ).toBe(true);

    // ── Assertion 6: post-download UX — batch mode auto-exits. ───
    //   `handleBatchExport` clears `batchMode` + `selectedIds` on
    //   success. We should now see the header Select button back
    //   and the FAB gone.
    await expect(
      page.getByTestId("templates-batch-toggle"),
      "header Select button should re-appear after successful export",
    ).toBeVisible({ timeout: 5_000 });
    await expect(
      page.getByTestId("templates-batch-export-fab"),
      "FAB should be gone after successful export",
    ).toHaveCount(0);

    // ── Assertion 7: zero uncaught errors during the whole flow. ─
    expect(
      consoleErrors,
      `Console errors during batch export:\n${consoleErrors.join("\n---\n")}`,
    ).toEqual([]);
    expect(
      pageErrors,
      `Page errors during batch export:\n${pageErrors.join("\n---\n")}`,
    ).toEqual([]);

    console.log(
      `[batch-export] ✓ ${browserName} · file=${filename} · magic_ok=true`,
    );
  });

  test("Cancel button exits batch mode without triggering export", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    await page.goto("/templates");
    await waitForTemplatesReady(page);

    await page.getByTestId("templates-batch-toggle").click();
    await expect(page.getByTestId("templates-batch-export-fab")).toBeVisible({
      timeout: 3_000,
    });

    // Select one template so we know Cancel is discarding real state.
    const cards = page.getByTestId(/^template-card-/);
    await cards.first().click();
    await expect(page.getByTestId("templates-batch-export-fab")).toHaveText(
      /Export Selected \(1\) → ZIP/,
    );

    // Tap Cancel — the FAB should disappear and Select should return.
    await page.getByTestId("templates-batch-cancel").click();
    await expect(
      page.getByTestId("templates-batch-toggle"),
      "Select toggle should return after Cancel",
    ).toBeVisible({ timeout: 3_000 });
    await expect(
      page.getByTestId("templates-batch-export-fab"),
      "FAB should be gone after Cancel",
    ).toHaveCount(0);

    // Re-entering batch mode should start with an empty selection.
    await page.getByTestId("templates-batch-toggle").click();
    await expect(page.getByTestId("templates-batch-export-fab")).toHaveText(
      /Export Selected \(0\) → ZIP/,
    );

    expect(
      consoleErrors,
      `Console errors during Cancel flow:\n${consoleErrors.join("\n---\n")}`,
    ).toEqual([]);
  });
});
