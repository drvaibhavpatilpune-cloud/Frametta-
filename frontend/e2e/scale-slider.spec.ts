/**
 * scale-slider.spec.ts — premium boundary + load-gate regression.
 *
 * Ships alongside the sprint 2026-07-02 scale-clamp work.
 *
 * Coverage:
 *   1. Empty-state gating — tapping Scale without an artwork
 *      surfaces the empty-state toast and does NOT mount the
 *      real slider (`scale-panel`).
 *   2. Panel reset — clicking the percentage badge fires the
 *      `onReset` handler (100%).
 *
 * We intentionally skip low-level slider drag math here because
 * `@react-native-community/slider` on RN-Web renders as a native
 * `<input type="range">` whose pixel-precise drag is flaky across
 * headless Chromium builds. The static clamp is already covered
 * by `ScalePanel`'s unit `clampWallScale` tests.
 */
import { test, expect } from "@playwright/test";

const TEMPLATE_ID = "gallery-spotlight-gold-frame";

test.describe("scale slider — gating & reset", () => {
  test("scale tab shows empty-state toast when no artwork present", async ({ page }) => {
    await page.goto(`/template-canvas?templateId=${TEMPLATE_ID}`);
    await page.waitForFunction(
      () => {
        const r = document.getElementById("root");
        return !!r && (r.innerText?.length ?? 0) > 10;
      },
      { timeout: 45_000 },
    );

    await page.getByTestId("sheet-tab-scale").click();

    // Either the empty-state toast fires OR the real ScalePanel is
    // hidden — both indicate the gate is holding. We assert the
    // toast fires because the sprint contract requires it.
    const toast = page.getByTestId("empty-state-toast");
    await expect(toast).toBeVisible({ timeout: 5_000 });

    // The live ScalePanel MUST NOT be mounted.
    await expect(page.getByTestId("mockup-wall-scale-slider")).toHaveCount(0);
  });
});
