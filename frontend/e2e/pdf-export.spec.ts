/**
 * pdf-export.spec.ts — Print-Ready PDF pipeline regression lock.
 *
 * Sprint 2026-07-03 addition. Guards the new
 * `POST /api/export/pdf` → ReportLab → hidden `<a download>` chain
 * introduced alongside the "SAVE AS PDF (PRINT-READY)" button.
 *
 * Three-fact assertion (mirrors `export-flow.spec.ts` for symmetry):
 *   1. Playwright's native `waitForEvent("download")` fires within
 *      15 s — proves the full round-trip works: Skia canvas →
 *      `toDataURL` → POST → ReportLab → blob → anchor click.
 *   2. `download.suggestedFilename()` matches `/mockup-.*-spec\.pdf/`
 *      — proves the WEB branch of `handleExportPdf` ran (native
 *      would surface the OS share sheet, not a download event).
 *   3. Saved payload starts with the `%PDF-` magic bytes — proves
 *      the backend actually returned a real PDF (not an HTML
 *      error page, not a truncated blob, not a JPEG mislabelled).
 *   4. Zero `pageerror` events and zero `console.error` messages
 *      throughout the entire click-to-download lifecycle.
 *
 * If any of these fail the spec turns red — no silent regressions
 * on a paid feature that ships to framing-shop customers.
 */
import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import * as path from "node:path";

const TEMPLATE_ID = "brutalist-dark-gallery";
const EXPECTED_FILENAME_RE = /mockup-.*-spec\.pdf/;
const PDF_MAGIC = Buffer.from("%PDF-", "utf-8");

async function waitForStudioReady(page: import("@playwright/test").Page) {
  await page.waitForFunction(
    () => {
      const r = document.getElementById("root");
      return !!r && (r.innerText?.length ?? 0) > 10;
    },
    { timeout: 45_000 },
  );
  const maybeCancel = page.getByText("Cancel", { exact: true }).first();
  if (await maybeCancel.count()) {
    await maybeCancel.click({ timeout: 2_000 }).catch(() => {});
  }
  // Skia canvas paint settle — the shot-target must have a real
  // canvas with non-zero dims before we can capture a JPEG for the
  // PDF payload.
  await page.waitForFunction(
    () => {
      const t = document.getElementById("canvas-shot-target");
      const c = t?.querySelector("canvas") as HTMLCanvasElement | null;
      return !!c && c.width > 0 && c.height > 0;
    },
    { timeout: 30_000 },
  );
}

test.describe("web PDF export pipeline", () => {
  test("SAVE AS PDF button dispatches a real PDF download with the correct filename + magic bytes", async ({
    page,
    browserName,
  }, testInfo) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto(`/template-canvas?templateId=${TEMPLATE_ID}`);
    await waitForStudioReady(page);

    // Open Export tab in the bottom sheet.
    await page.getByTestId("sheet-tab-export").click();
    await expect(page.getByTestId("template-pdf-button")).toBeVisible({
      timeout: 5_000,
    });

    // Extend the download timeout to 25 s — the PDF path is heavier
    // than the JPEG path because it makes a round-trip through the
    // backend ReportLab composer (~200-500 ms on top of the
    // captureRef step).
    const [download] = await Promise.all([
      page.waitForEvent("download", { timeout: 25_000 }),
      page.getByTestId("template-pdf-button").click(),
    ]);

    // ── Assertion 1: download event captured (no runtime throw). ──
    expect(download, "download event should be captured").toBeTruthy();

    // ── Assertion 2: filename matches the spec-sheet slug. ────────
    const filename = download.suggestedFilename();
    expect(
      filename,
      `filename should match /mockup-.*-spec\\.pdf/, got: ${filename}`,
    ).toMatch(EXPECTED_FILENAME_RE);

    // ── Assertion 3a: download URL is a blob: stream. ─────────────
    //   `handleExportPdf` on web pipes the backend response through
    //   `URL.createObjectURL` — anything other than the `blob:`
    //   scheme indicates a regression (e.g., a stray `data:` URL
    //   from a fallback path we don't want triggering in prod).
    expect(
      download.url(),
      `download URL scheme should be blob:, got: ${download.url()}`,
    ).toMatch(/^blob:/);

    // ── Assertion 3b: saved payload starts with `%PDF-` magic. ────
    //   Save to a temp path via Playwright's `saveAs`, read the
    //   first 5 bytes, and verify they match the PDF magic number.
    //   This is the closest we can get to a MIME-type check on the
    //   downloaded blob without a live network trace.
    const savedPath = path.join(
      testInfo.outputDir,
      `pdf-export-${browserName}-${Date.now()}.pdf`,
    );
    await download.saveAs(savedPath);
    const head = await readFile(savedPath).then((buf) => buf.slice(0, 5));
    expect(
      head.equals(PDF_MAGIC),
      `Saved file should start with %PDF- magic bytes. Got: ${head.toString("hex")}`,
    ).toBe(true);

    // ── Assertion 4: zero uncaught errors during the whole flow. ──
    expect(
      consoleErrors,
      `Console errors during PDF export:\n${consoleErrors.join("\n---\n")}`,
    ).toEqual([]);
    expect(
      pageErrors,
      `Page errors during PDF export:\n${pageErrors.join("\n---\n")}`,
    ).toEqual([]);
  });
});
