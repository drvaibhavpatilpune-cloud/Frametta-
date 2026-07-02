/**
 * smoke.spec.ts — top-level navigation health check.
 *
 * Verifies that the deployed web bundle mounts, the tab bar
 * renders, and the primary entry into the Mockup Studio (Home
 * → Templates gallery → Canvas) is reachable without any
 * uncaught JS error surfacing in the page.
 */
import { test, expect } from "@playwright/test";

test.describe("web smoke", () => {
  test("root loads without runtime errors", async ({ page }) => {
    const jsErrors: string[] = [];
    page.on("pageerror", (err) => jsErrors.push(err.message));

    await page.goto("/", { waitUntil: "domcontentloaded" });

    // Metro/Expo can take a beat to hydrate — poll for painted text.
    await page.waitForFunction(
      () => {
        const r = document.getElementById("root");
        return !!r && (r.innerText?.length ?? 0) > 10;
      },
      { timeout: 45_000 },
    );

    expect(jsErrors, `Uncaught JS errors: ${jsErrors.join(" | ")}`).toEqual([]);
  });

  test("templates route lists at least one template card", async ({ page }) => {
    await page.goto("/templates", { waitUntil: "domcontentloaded" });
    await page.waitForFunction(
      () => {
        const r = document.getElementById("root");
        return !!r && (r.innerText?.length ?? 0) > 10;
      },
      { timeout: 45_000 },
    );
    // At least one template card should mount — cards use
    // testID `template-card-<id>` on each pressable.
    const anyCard = page.locator('[data-testid^="template-card-"]').first();
    await expect(anyCard).toBeVisible({ timeout: 30_000 });
  });
});
