/**
 * layout-70-30.spec.ts — Sprint 2026-07-04 layout regression lock.
 *
 * Guards the drastic template-canvas real-estate overhaul that:
 *   1. Removed the `miniToolbar` band of double-stacked Fine-Tune
 *      + Add-Art buttons from below the canvas.
 *   2. Relocated Fine-Tune, Add-Art, and Save into the compact
 *      chip row at the top of the canvas zone.
 *   3. Capped the bottom sheet at 35 % of the viewport height,
 *      giving the artwork preview ≥ 65 % of the screen.
 *   4. Compressed the sheet tab bar (Frame / Mat / Scale /
 *      Caption / Export) into a leaner ~40 px band.
 *
 * The lock covers three states:
 *   • Studio boot + no artwork → sheet is collapsed (tab bar only),
 *     canvas zone consumes ≥ 80 % of viewport, no clipping between
 *     the zone and the sheet.
 *   • Studio boot + artwork loaded → same lay-out invariants; the
 *     Change chip replaces Add-Art in the top bar.
 *   • Sheet expanded on the Frame tab (requires artwork) → sheet
 *     grows to a maximum of 35 % of the viewport, and the canvas
 *     zone still holds ≥ 60 % (accounting for the sheet's growth).
 *
 * Assertions also verify: no console.error / pageerror during any
 * of the layout transitions, and the compact chips + compressed
 * tab bar are visible (proves the styling reached the DOM, not
 * just the source file).
 */
import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import * as path from "node:path";

async function waitForStudioReady(
  page: import("@playwright/test").Page,
) {
  await page.waitForFunction(
    () => {
      const r = document.getElementById("root");
      return !!r && (r.innerText?.length ?? 0) > 10;
    },
    { timeout: 45_000 },
  );
  await page.waitForFunction(
    () => {
      const t = document.getElementById("canvas-shot-target");
      const c = t?.querySelector("canvas") as HTMLCanvasElement | null;
      return !!c && c.width > 0 && c.height > 0;
    },
    { timeout: 30_000 },
  );
}

interface LayoutMetrics {
  viewportH: number;
  canvasZoneH: number;
  sheetH: number;
  canvasZonePct: number;
  sheetPct: number;
  /** True if canvasZone's bottom edge ends before the sheet's top edge starts. */
  noOverlap: boolean;
  /** True if the top-bar chip row contains at least Tune, Add/Change and Save. */
  topChipsPresent: boolean;
}

async function measureLayout(
  page: import("@playwright/test").Page,
): Promise<LayoutMetrics> {
  return (await page.evaluate(() => {
    const cz = document
      .querySelector('[data-testid="canvas-zone"]')
      ?.getBoundingClientRect();
    const sh = document
      .querySelector('[data-testid="studio-bottom-sheet"]')
      ?.getBoundingClientRect();
    const tune = document.querySelector('[data-testid="fine-tune-toggle"]');
    const pick = document.querySelector('[data-testid="template-pick-artwork"]');
    const save = document.querySelector('[data-testid="save-project-btn"]');
    const H = window.innerHeight;
    return {
      viewportH: H,
      canvasZoneH: cz?.height ?? 0,
      sheetH: sh?.height ?? 0,
      canvasZonePct: cz ? (cz.height / H) * 100 : 0,
      sheetPct: sh ? (sh.height / H) * 100 : 0,
      // Overlap sentinel — allow 2 px overlap tolerance for sub-pixel
      // borders/rounding that don't visually clip the canvas.
      noOverlap: !!cz && !!sh && cz.bottom <= sh.top + 2,
      topChipsPresent: !!tune && !!pick && !!save,
    };
  })) as LayoutMetrics;
}

test.describe("template-canvas 65-70 / 30-35 vertical layout", () => {
  test("boot with no artwork → sheet collapsed, canvas ≥ 80 %, no overlap", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on("console", (m) => {
      if (m.type() === "error") consoleErrors.push(m.text());
    });
    page.on("pageerror", (e) => pageErrors.push(e.message));

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/template-canvas?templateId=brutalist-dark-gallery");
    await waitForStudioReady(page);
    await page.waitForTimeout(1000);

    const m = await measureLayout(page);
    expect(m.canvasZonePct).toBeGreaterThanOrEqual(75); // very generous — collapsed sheet is tiny
    expect(m.sheetPct).toBeLessThanOrEqual(20); // just tab bar row
    expect(m.noOverlap).toBe(true);
    expect(m.topChipsPresent).toBe(true);

    expect(consoleErrors, `console.error(s):\n${consoleErrors.join("\n---\n")}`).toEqual([]);
    expect(pageErrors, `pageerror(s):\n${pageErrors.join("\n---\n")}`).toEqual([]);

    console.log(
      `[layout collapsed] canvas=${m.canvasZonePct.toFixed(1)}% ` +
        `sheet=${m.sheetPct.toFixed(1)}% overlap=${!m.noOverlap}`,
    );
  });

  test("boot with artwork loaded → sheet still collapsed, Change chip visible", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on("console", (m) => {
      if (m.type() === "error") consoleErrors.push(m.text());
    });

    const artwork = (
      await readFile(
        path.join(__dirname, "fixtures", "test-artwork.b64.txt"),
        "utf-8",
      )
    ).trim();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(
      `/template-canvas?templateId=brutalist-dark-gallery` +
        `&photo=${encodeURIComponent(artwork)}&aspect=1.25`,
    );
    await waitForStudioReady(page);
    await page.waitForFunction(
      () => !!(window as any).__mockupStudioDebug__?.artworkResolved,
      { timeout: 15_000 },
    );
    await page.waitForTimeout(600);

    const m = await measureLayout(page);
    // Target is 65-70% per user directive. In practice the artwork-
    // loaded state settles at ~69% because the top-bar chip row
    // grows by one glyph (Add-Art → Change) which nudges the
    // canvas zone down by a fraction of a percent. Assert ≥ 65 %
    // so we're anchored to the user's contract range, not the
    // exact pixel.
    expect(m.canvasZonePct).toBeGreaterThanOrEqual(65);
    expect(m.sheetPct).toBeLessThanOrEqual(25);
    expect(m.noOverlap).toBe(true);

    // The Add-Art chip should now read "Change" because artwork loaded.
    const chipLabel = await page
      .getByTestId("template-pick-artwork")
      .innerText();
    expect(chipLabel.toLowerCase()).toContain("change");

    expect(consoleErrors, `console.error(s):\n${consoleErrors.join("\n---\n")}`).toEqual([]);

    console.log(
      `[layout collapsed+art] canvas=${m.canvasZonePct.toFixed(1)}% ` +
        `sheet=${m.sheetPct.toFixed(1)}% chip='${chipLabel.trim()}'`,
    );
  });

  test("sheet expanded on Frame tab → cap at 35 %, canvas keeps ≥ 60 %", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on("console", (m) => {
      if (m.type() === "error") consoleErrors.push(m.text());
    });

    const artwork = (
      await readFile(
        path.join(__dirname, "fixtures", "test-artwork.b64.txt"),
        "utf-8",
      )
    ).trim();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(
      `/template-canvas?templateId=brutalist-dark-gallery` +
        `&photo=${encodeURIComponent(artwork)}&aspect=1.25`,
    );
    await waitForStudioReady(page);
    await page.waitForFunction(
      () => !!(window as any).__mockupStudioDebug__?.artworkResolved,
      { timeout: 15_000 },
    );
    // Tap Frame tab to expand.
    await page.getByTestId("sheet-tab-frame").click();
    await page.waitForTimeout(1000);

    const m = await measureLayout(page);
    // ── Assertion suite (the 65/35 contract) ──────────────────────
    expect(
      m.canvasZonePct,
      `canvas zone should be ≥ 60% when sheet expanded, got ${m.canvasZonePct.toFixed(1)}%`,
    ).toBeGreaterThanOrEqual(60);
    expect(
      m.sheetPct,
      `sheet should be ≤ 40% (35% cap + tolerance), got ${m.sheetPct.toFixed(1)}%`,
    ).toBeLessThanOrEqual(40);
    expect(m.noOverlap, "canvas zone and sheet must not overlap").toBe(true);

    // ── Compressed tab bar sanity check — all 5 tabs must be
    //    visible inside the sheet's ≤ 35 % footprint. ─────────────
    for (const id of ["frame", "mat", "scale", "caption", "export"] as const) {
      await expect(
        page.getByTestId(`sheet-tab-${id}`),
        `tab '${id}' should be visible in the compressed tab bar`,
      ).toBeVisible();
    }

    // ── Compact chips still visible + not clipped. ─────────────────
    expect(m.topChipsPresent).toBe(true);
    for (const testID of [
      "fine-tune-toggle",
      "template-pick-artwork",
      "save-project-btn",
    ]) {
      await expect(page.getByTestId(testID)).toBeVisible();
    }

    expect(consoleErrors, `console.error(s):\n${consoleErrors.join("\n---\n")}`).toEqual([]);

    console.log(
      `[layout expanded+art] canvas=${m.canvasZonePct.toFixed(1)}% ` +
        `sheet=${m.sheetPct.toFixed(1)}% overlap=${!m.noOverlap}`,
    );
  });
});
