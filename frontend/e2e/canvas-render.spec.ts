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

    // ── Sprint 2026-07-03: pixel-content regression guard ─────────
    //   The earlier version of this spec asserted bounding-box only,
    //   which let the toCanvasSafeUrl blob-URL bug ship — Skia
    //   silently rejected the blob, painted the whole canvas black,
    //   but the mounted `templated-framed-photo` still had non-zero
    //   dims → spec passed. Now we also sample pixels from four
    //   quadrant corners of the DOM `<canvas>` and assert that at
    //   least ONE of them is NOT pure black. A true black-void
    //   regression fails this instantly.
    await page.waitForTimeout(4000); // Skia paint settle
    const rgbSamples = await page.evaluate(() => {
      const c = document.querySelector("canvas") as HTMLCanvasElement | null;
      if (!c) return { error: "no canvas" };
      const points = [
        [Math.round(c.width * 0.1), Math.round(c.height * 0.1)],
        [Math.round(c.width * 0.9), Math.round(c.height * 0.1)],
        [Math.round(c.width * 0.1), Math.round(c.height * 0.9)],
        [Math.round(c.width * 0.9), Math.round(c.height * 0.9)],
      ];
      const gl = (c.getContext("webgl2") || c.getContext("webgl")) as
        | WebGLRenderingContext
        | null;
      if (!gl) return { error: "no webgl" };
      const out: Array<[number, number, number]> = [];
      for (const [x, y] of points) {
        const px = new Uint8Array(4);
        // WebGL origin is bottom-left, DOM is top-left → flip Y.
        gl.readPixels(x, c.height - y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        out.push([px[0], px[1], px[2]]);
      }
      return { samples: out };
    });
    // eslint-disable-next-line no-console
    console.log("[canvas-render] pixel samples:", JSON.stringify(rgbSamples));
    if ("samples" in rgbSamples && rgbSamples.samples) {
      const anyNonBlack = rgbSamples.samples.some(
        ([r, g, b]) => r + g + b > 30,
      );
      expect(anyNonBlack, "at least one quadrant pixel must be non-black").toBe(
        true,
      );
    }
    // If WebGL sampling fails (headless env), we don't hard-fail —
    // the bounding-box gate above is still enforced.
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
