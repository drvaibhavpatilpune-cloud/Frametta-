/**
 * multi-template-export.spec.ts — layout-matrix export sweep.
 *
 * Sprint 2026-07-03 addition. `export-flow.spec.ts` +
 * `pdf-export.spec.ts` each cover a single template
 * (`brutalist-dark-gallery`). This spec broadens the safety net
 * to a 2×2 matrix of representative templates × 2 export flows
 * so a per-template renderer or per-template layout regression
 * gets caught the first time it ships.
 *
 * The matrix is deliberately balanced across two structural axes:
 *
 *                       │ dynamic wallScale  │ baked-frame donor
 *                       │ (isFrameless=false)│ (isFrameless=true)
 *   ───────────────────┼────────────────────┼─────────────────────
 *   landscape wallzone │ brutalist-dark-    │ (n/a — no landscape
 *                      │  gallery           │  frameless template)
 *   landscape wallzone │ gallery-spotlight- │
 *                      │  hall              │
 *   portrait wallzone  │                    │ brutalist-pillar-hall
 *                      │                    │ japandi-platform-
 *                      │                    │  bedroom
 *
 * For each template we run:
 *   • JPEG share → assert filename matches `mockup-<slug>-<ts>.jpg`
 *     + `blob:` URL + zero console/page errors.
 *   • PDF spec sheet → assert filename matches `mockup-<slug>-spec.pdf`
 *     + first 5 bytes = `%PDF-` magic + zero console/page errors.
 *   • Frameless-specific gate: for `isFrameless === true` templates,
 *     additionally confirm the studio layout mounted without
 *     throwing an anchoring exception (`FramingOverflowError`,
 *     `TypeError: cannot read properties of null (reading 'x')`,
 *     etc.). Enforced via the zero-error stewardship check.
 *
 * Console output includes a compact per-template summary so a
 * failure is quickly attributable to the specific slug + flow
 * combination.
 */
import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import * as path from "node:path";

interface TemplateMatrixEntry {
  id: string;
  name: string;
  /** True for donor-baked templates where wallScale is a no-op. */
  isFrameless: boolean;
  /** Long-edge orientation of the wall zone. */
  orientation: "landscape" | "portrait";
}

const TEMPLATE_MATRIX: TemplateMatrixEntry[] = [
  {
    id: "brutalist-dark-gallery",
    name: "Brutalist Dark Gallery",
    isFrameless: false,
    orientation: "landscape",
  },
  {
    id: "gallery-spotlight-gold-frame",
    name: "Gallery Spotlight Hall",
    isFrameless: false,
    orientation: "landscape",
  },
  {
    id: "brutalist-pillar-hall",
    name: "Brutalist Pillar Hall",
    isFrameless: true,
    orientation: "portrait",
  },
  {
    id: "japandi-platform-bedroom",
    name: "Japandi Platform Bedroom",
    isFrameless: true,
    orientation: "portrait",
  },
];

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
  await page.waitForFunction(
    () => {
      const t = document.getElementById("canvas-shot-target");
      const c = t?.querySelector("canvas") as HTMLCanvasElement | null;
      return !!c && c.width > 0 && c.height > 0;
    },
    { timeout: 30_000 },
  );
}

test.describe("multi-template export matrix", () => {
  for (const entry of TEMPLATE_MATRIX) {
    // Test 1 — JPEG share flow per template.
    test(`${entry.id} — JPEG share (${entry.orientation}, ${entry.isFrameless ? "baked-frame" : "dynamic-scale"})`, async ({
      page,
      browserName,
    }, testInfo) => {
      const consoleErrors: string[] = [];
      const pageErrors: string[] = [];
      page.on("console", (msg) => {
        if (msg.type() === "error") consoleErrors.push(msg.text());
      });
      page.on("pageerror", (err) => pageErrors.push(err.message));

      const startedAt = Date.now();
      await page.goto(`/template-canvas?templateId=${entry.id}`);
      await waitForStudioReady(page);

      // ── Layout-context init gate — the shot-target has a
      //   non-zero canvas (already asserted inside
      //   `waitForStudioReady`). Baked-frame templates also
      //   need to survive the mount without throwing anchoring
      //   errors — covered by the zero-error assertions below.
      await page.getByTestId("sheet-tab-export").click();
      await expect(page.getByTestId("template-share-button")).toBeVisible({
        timeout: 5_000,
      });

      const [download] = await Promise.all([
        page.waitForEvent("download", { timeout: 15_000 }),
        page.getByTestId("template-share-button").click(),
      ]);

      const filename = download.suggestedFilename();
      const expectedJpgRe = new RegExp(`^mockup-${entry.id}-\\d{10,}\\.jpg$`);
      expect(
        filename,
        `[${entry.id}] JPEG filename should match /mockup-${entry.id}-<ts>\\.jpg/, got: ${filename}`,
      ).toMatch(expectedJpgRe);
      expect(download.url(), `[${entry.id}] should be blob URL`).toMatch(
        /^blob:/,
      );
      expect(consoleErrors, `[${entry.id}] console.error(s):\n${consoleErrors.join("\n")}`).toEqual([]);
      expect(pageErrors, `[${entry.id}] pageerror(s):\n${pageErrors.join("\n")}`).toEqual([]);

      const elapsed = Date.now() - startedAt;
      // eslint-disable-next-line no-console
      console.log(
        `[matrix] ${entry.id} · JPEG · ${entry.orientation} · ${entry.isFrameless ? "frameless" : "dynamic"} · ${browserName} · ${elapsed}ms · ✓ filename=${filename}`,
      );
      testInfo.attachments.push({
        name: `${entry.id}-jpg-metrics`,
        contentType: "text/plain",
        body: Buffer.from(
          `template=${entry.id}\norientation=${entry.orientation}\nisFrameless=${entry.isFrameless}\nfilename=${filename}\nelapsed_ms=${elapsed}\n`,
        ),
      });
    });

    // Test 2 — PDF spec-sheet flow per template.
    test(`${entry.id} — PDF spec sheet (${entry.orientation}, ${entry.isFrameless ? "baked-frame" : "dynamic-scale"})`, async ({
      page,
      browserName,
    }, testInfo) => {
      const consoleErrors: string[] = [];
      const pageErrors: string[] = [];
      page.on("console", (msg) => {
        if (msg.type() === "error") consoleErrors.push(msg.text());
      });
      page.on("pageerror", (err) => pageErrors.push(err.message));

      const startedAt = Date.now();
      await page.goto(`/template-canvas?templateId=${entry.id}`);
      await waitForStudioReady(page);

      await page.getByTestId("sheet-tab-export").click();
      await expect(page.getByTestId("template-pdf-button")).toBeVisible({
        timeout: 5_000,
      });

      const [download] = await Promise.all([
        page.waitForEvent("download", { timeout: 25_000 }),
        page.getByTestId("template-pdf-button").click(),
      ]);

      const filename = download.suggestedFilename();
      const expectedPdfRe = new RegExp(`^mockup-${entry.id}.*-spec\\.pdf$`);
      expect(
        filename,
        `[${entry.id}] PDF filename should match /mockup-${entry.id}.*-spec\\.pdf/, got: ${filename}`,
      ).toMatch(expectedPdfRe);
      expect(download.url(), `[${entry.id}] should be blob URL`).toMatch(
        /^blob:/,
      );

      // Save + verify %PDF- magic bytes.
      const savedPath = path.join(
        testInfo.outputDir,
        `matrix-${entry.id}-${browserName}-${Date.now()}.pdf`,
      );
      await download.saveAs(savedPath);
      const head = await readFile(savedPath).then((buf) => buf.slice(0, 5));
      expect(
        head.equals(PDF_MAGIC),
        `[${entry.id}] PDF file should start with %PDF- magic. Got: ${head.toString("hex")}`,
      ).toBe(true);

      expect(consoleErrors, `[${entry.id}] console.error(s):\n${consoleErrors.join("\n")}`).toEqual([]);
      expect(pageErrors, `[${entry.id}] pageerror(s):\n${pageErrors.join("\n")}`).toEqual([]);

      const elapsed = Date.now() - startedAt;
      // eslint-disable-next-line no-console
      console.log(
        `[matrix] ${entry.id} · PDF  · ${entry.orientation} · ${entry.isFrameless ? "frameless" : "dynamic"} · ${browserName} · ${elapsed}ms · ✓ filename=${filename}`,
      );
      testInfo.attachments.push({
        name: `${entry.id}-pdf-metrics`,
        contentType: "text/plain",
        body: Buffer.from(
          `template=${entry.id}\norientation=${entry.orientation}\nisFrameless=${entry.isFrameless}\nfilename=${filename}\nelapsed_ms=${elapsed}\nmagic_bytes_ok=true\n`,
        ),
      });
    });
  }
});
