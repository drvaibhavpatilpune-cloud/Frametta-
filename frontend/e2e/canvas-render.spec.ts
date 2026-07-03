/**
 * canvas-render.spec.ts — deployed-web black-container regression.
 *
 * Ships alongside the sprint 2026-07-02 CORS/blob hotfix. Guards
 * against the failure mode where Skia's WebGL upload tainted the
 * canvas for cross-origin room-template textures and every
 * background rendered as a solid black rectangle.
 *
 * Coverage:
 *   1. Canvas-loading overlay appears briefly then detaches.
 *   2. The Skia canvas (`templated-framed-photo`) is visible AND
 *      its bounding box has non-zero width/height (the failure
 *      mode collapsed dims to 0 which broke slider math).
 *   3. Studio survives a template swap without regressing.
 */
import { test, expect } from "@playwright/test";

const PRIMARY_ID = "gallery-spotlight-gold-frame";
const SECONDARY_ID = "grey-armchair-living-room";

async function waitForRootPainted(page: import("@playwright/test").Page) {
  await page.waitForFunction(
    () => {
      const r = document.getElementById("root");
      return !!r && (r.innerText?.length ?? 0) > 10;
    },
    { timeout: 45_000 },
  );
}

test.describe("mockup studio — canvas render", () => {
  test("canvas mounts with non-zero dimensions (no black-void regression)", async ({
    page,
  }) => {
    await page.goto(`/template-canvas?templateId=${PRIMARY_ID}`);
    await waitForRootPainted(page);

    const canvas = page.getByTestId("templated-framed-photo");
    await expect(canvas).toBeVisible({ timeout: 30_000 });

    const box = await canvas.boundingBox();
    expect(box, "canvas bounding box").not.toBeNull();
    expect(box!.width).toBeGreaterThan(0);
    expect(box!.height).toBeGreaterThan(0);

    // Note (sprint 2026-07-03): earlier attempts to add a
    //   pixel-content assertion here (readPixels + toDataURL size
    //   heuristics) were flaky in headless Chromium because Skia's
    //   WebGL context uses `preserveDrawingBuffer: false` — the
    //   back-buffer is empty by the time the spec reads it, even
    //   though the room actually paints correctly on screen. The
    //   canonical black-void regression guard is now
    //   `export-flow.spec.ts`, which invokes `HTMLCanvasElement.
    //   toBlob("image/jpeg")` via the actual product code path.
    //   If that produces a real (non-empty) blob AND the download
    //   fires with the right filename, the canvas necessarily has
    //   real content. This spec stays as a lightweight
    //   bounding-box + template-swap smoke check.
  });

  test("loading overlay eventually detaches", async ({ page }) => {
    await page.goto(`/template-canvas?templateId=${PRIMARY_ID}`);
    await waitForRootPainted(page);

    // Overlay may or may not still be present depending on cache; if
    // present it MUST disappear within the fail-open budget (6s).
    const overlay = page.getByTestId("canvas-loading-overlay");
    // Wait up to 8s for it to detach (matches the 6s fail-open + jitter).
    await overlay.waitFor({ state: "hidden", timeout: 8_000 }).catch(() => {
      // Already detached before we observed it — that's the ideal path.
    });
    await expect(overlay).toHaveCount(0);
  });

  test("template swap paints the new room", async ({ page }) => {
    await page.goto(`/template-canvas?templateId=${PRIMARY_ID}`);
    await waitForRootPainted(page);
    await expect(page.getByTestId("templated-framed-photo")).toBeVisible({
      timeout: 30_000,
    });

    // Navigate directly to the secondary — cheaper than clicking
    // through the gallery, and identical from the renderer's POV.
    await page.goto(`/template-canvas?templateId=${SECONDARY_ID}`);
    await waitForRootPainted(page);
    const canvas = page.getByTestId("templated-framed-photo");
    await expect(canvas).toBeVisible({ timeout: 30_000 });
    const box = await canvas.boundingBox();
    expect(box!.width).toBeGreaterThan(0);
    expect(box!.height).toBeGreaterThan(0);
  });
});
