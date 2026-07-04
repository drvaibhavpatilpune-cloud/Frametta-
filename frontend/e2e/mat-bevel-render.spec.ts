/**
 * mat-bevel-render.spec.ts — Sprint 2026-07-04 depth-lock regression.
 *
 * Guards the palette-aware Mat Bevel + directional Mat-Lip Shadow
 * layers introduced alongside the multi-tier 3D shadow rewrite.
 *
 * Full user-workflow simulated per template:
 *   1. Navigate to `/template-canvas?templateId=X&photo=<realistic
 *      JPEG base64>` — this is the same URL-param path that
 *      `TemplatesScreen` builds from a real user's "Add Art"
 *      picker on web, so we're exercising the production wiring.
 *   2. Wait for the Skia canvas to mount with non-zero dimensions
 *      (`canvas.width > 0`) — proves the studio booted without
 *      throwing a homography / layout computation exception.
 *   3. Poll `window.__mockupStudioDebug__` (a debug hook the
 *      canvas mounts on web only) and assert the introspection
 *      payload confirms:
 *        · `hasArtwork === true` (URL-param photo threaded through
 *          `template-canvas.tsx` → `TemplatedFramedPhoto` →
 *          SkiaTemplateCanvas)
 *        · `artworkResolved === true` (Skia's `useImage` actually
 *          resolved the base64 to a texture, i.e. the artwork is
 *          registered on the canvas, not stuck in loading state)
 *        · `layers.matBevelLine === true` (the mat-bevel stroke
 *          reached the render tree — not just the shell)
 *        · `layers.matLipShadow === true` (directional inner
 *          shadow is drawing over the composition)
 *        · `matBevelColor` matches the expected warm-ivory /
 *          cool-clinical / neutral palette per template ID.
 *   4. Assert zero `pageerror` events and zero `console.error`
 *      messages throughout the mount + artwork-resolve lifecycle.
 *
 * The matrix covers all three palette buckets:
 *   • warm  → `gallery-spotlight-gold-frame` (ivory bevel)
 *   • cool  → `brutalist-pillar-hall`        (clinical white)
 *   • cool  → `brutalist-dark-gallery`       (clinical white)
 *
 * NOTE: the `photo=` query param path is READ inside
 * `template-canvas.tsx` at mount (see line ~117:
 *   `useState(typeof params.photo === "string" ? params.photo : null)`
 * ) which is exactly what a real user's picker triggers on web
 * builds. No test-only hook, no monkey-patch — we're integration-
 * testing the same path production users hit.
 */
import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import * as path from "node:path";

interface BevelMatrixEntry {
  templateId: string;
  displayName: string;
  /** The RGBA string SkiaTemplateCanvas should compute for this palette. */
  expectedBevelColor: string;
  /** True → studio suppresses OUTER_CONTACT for the donor frame. */
  isFrameless: boolean;
}

// Colour constants MUST mirror the values in
// SkiaTemplateCanvas.tsx `MAT_BEVEL_COLOR_*`. If the studio
// changes the palette, this spec turns red — that's the whole
// point of the lock.
const WARM = "rgba(255,252,240,0.90)";
const COOL = "rgba(245,247,250,0.85)";

const MATRIX: BevelMatrixEntry[] = [
  {
    templateId: "gallery-spotlight-gold-frame",
    displayName: "Gallery Spotlight Hall (warm ivory bevel)",
    expectedBevelColor: WARM,
    isFrameless: false,
  },
  {
    templateId: "brutalist-pillar-hall",
    displayName: "Brutalist Pillar Hall (cool clinical bevel, frameless)",
    expectedBevelColor: COOL,
    isFrameless: true,
  },
  {
    templateId: "brutalist-dark-gallery",
    displayName: "Brutalist Dark Gallery (cool clinical bevel)",
    expectedBevelColor: COOL,
    isFrameless: false,
  },
];

// Realistic test artwork — a small 200×160 landscape JPEG stored
// as a base64 data URL fixture. Loaded from disk once per test so
// the payload can grow beyond a 4-KB URL cap without bloating this
// spec file. See `e2e/fixtures/test-artwork.b64.txt` — created by
// a small PIL script, committed to the repo for deterministic CI.
let cachedArtworkDataUrl: string | null = null;
async function loadTestArtwork(): Promise<string> {
  if (cachedArtworkDataUrl) return cachedArtworkDataUrl;
  const buf = await readFile(
    path.join(__dirname, "fixtures", "test-artwork.b64.txt"),
    "utf-8",
  );
  cachedArtworkDataUrl = buf.trim();
  return cachedArtworkDataUrl;
}

interface MockupStudioDebug {
  templateId: string | null;
  templateStyle: string | null;
  hasArtwork: boolean;
  artworkResolved: boolean;
  matBevelColor: string;
  matBevelStroke: number;
  matLipShadow: { dx: number; dy: number; blur: number; color: string };
  isFramelessTemplate: boolean;
  canvasW: number;
  canvasH: number;
  artRect: { x: number; y: number; w: number; h: number };
  layers: {
    matBevelLine: boolean;
    matLipShadow: boolean;
    outerContact: boolean;
    innerRebate: boolean;
  };
  timestamp: number;
}

async function waitForStudioAndArtworkReady(
  page: import("@playwright/test").Page,
) {
  // Shell paint gate — root has text content.
  await page.waitForFunction(
    () => {
      const r = document.getElementById("root");
      return !!r && (r.innerText?.length ?? 0) > 10;
    },
    { timeout: 45_000 },
  );
  // Crop-modal auto-cancel (the picker sometimes surfaces the
  // crop modal on hydration; we don't want to modify state).
  const maybeCancel = page.getByText("Cancel", { exact: true }).first();
  if (await maybeCancel.count()) {
    await maybeCancel.click({ timeout: 2_000 }).catch(() => {});
  }
  // Skia canvas paint gate — non-zero dimensions.
  await page.waitForFunction(
    () => {
      const t = document.getElementById("canvas-shot-target");
      const c = t?.querySelector("canvas") as HTMLCanvasElement | null;
      return !!c && c.width > 0 && c.height > 0;
    },
    { timeout: 30_000 },
  );
  // Debug-hook gate — the introspection payload MUST report
  // `artworkResolved === true` before we sample it. Skia's
  // `useImage` for base64 data URLs is synchronous on web but
  // still routes through a promise, so give it a poll window.
  await page.waitForFunction(
    () => {
      const dbg = (window as any).__mockupStudioDebug__ as
        | { artworkResolved?: boolean }
        | undefined;
      return !!dbg?.artworkResolved;
    },
    { timeout: 15_000 },
  );
}

test.describe("mat bevel & mat-lip shadow — artwork-loaded canvas", () => {
  for (const entry of MATRIX) {
    test(`${entry.templateId} — ${entry.displayName}`, async ({
      page,
      browserName,
    }) => {
      const consoleErrors: string[] = [];
      const pageErrors: string[] = [];
      page.on("console", (msg) => {
        if (msg.type() === "error") consoleErrors.push(msg.text());
      });
      page.on("pageerror", (err) => pageErrors.push(err.message));

      const artworkUri = await loadTestArtwork();
      // The `photo` query param is read by `template-canvas.tsx` on
      // mount and seeded straight into `useState`, which is exactly
      // what the picker flow would inject on web. Encode the base64
      // so `?` / `&` / whitespace inside the data URL don't wreck
      // param parsing.
      const url =
        `/template-canvas?templateId=${entry.templateId}` +
        `&photo=${encodeURIComponent(artworkUri)}` +
        `&aspect=1.25`;
      await page.goto(url);

      // ── Assertion 1: studio boots + canvas mounts + artwork
      //    registers on the render tree (all inside the wait). ────
      await waitForStudioAndArtworkReady(page);

      // ── Assertion 2: introspection payload is coherent. ────────
      const dbg = (await page.evaluate(
        () => (window as any).__mockupStudioDebug__,
      )) as MockupStudioDebug;

      expect(dbg, "debug hook payload must exist").toBeTruthy();
      expect(
        dbg.templateId,
        `templateId must match query param (got ${dbg.templateId})`,
      ).toBe(entry.templateId);
      expect(dbg.hasArtwork, "hasArtwork should be true").toBe(true);
      expect(dbg.artworkResolved, "artwork must be Skia-resolved").toBe(true);
      expect(
        dbg.canvasW,
        `canvasW must be positive (got ${dbg.canvasW})`,
      ).toBeGreaterThan(0);
      expect(
        dbg.canvasH,
        `canvasH must be positive (got ${dbg.canvasH})`,
      ).toBeGreaterThan(0);
      expect(
        dbg.artRect.w,
        `artRect.w must be positive (got ${dbg.artRect.w})`,
      ).toBeGreaterThan(0);
      expect(
        dbg.artRect.h,
        `artRect.h must be positive (got ${dbg.artRect.h})`,
      ).toBeGreaterThan(0);

      // ── Assertion 3: MAT BEVEL LINE + MAT-LIP SHADOW layers are
      //    ACTIVE — proves the bevel stroke + directional inner
      //    shadow are actually drawing over the composition, not
      //    just referenced somewhere in the source. ───────────────
      expect(
        dbg.layers.matBevelLine,
        "MAT_BEVEL_STROKE layer must be rendering when artwork is loaded",
      ).toBe(true);
      expect(
        dbg.layers.matLipShadow,
        "MAT_LIP_SHADOW directional inner shadow must be rendering",
      ).toBe(true);
      expect(
        dbg.isFramelessTemplate,
        `isFrameless=${dbg.isFramelessTemplate} should match manifest`,
      ).toBe(entry.isFrameless);
      // Frameless donors legitimately suppress the outer-contact
      // stack; framed templates MUST have it on so the frame
      // grounds against the wall.
      expect(
        dbg.layers.outerContact,
        entry.isFrameless
          ? "outerContact must be suppressed in frameless mode"
          : "outerContact must be active for framed template",
      ).toBe(!entry.isFrameless);

      // ── Assertion 4: mat bevel palette matches expected tint. ──
      expect(
        dbg.matBevelColor,
        `[${entry.templateId}] bevel colour palette mismatch\n` +
          `  expected: ${entry.expectedBevelColor}\n` +
          `  received: ${dbg.matBevelColor}`,
      ).toBe(entry.expectedBevelColor);
      expect(dbg.matBevelStroke, "bevel stroke width").toBe(1.2);

      // ── Assertion 5: directional mat-lip shadow uses spec values.
      // dx=1 dy=2 blur=3 — the crisp inside-lip cast per user directive.
      expect(dbg.matLipShadow.dx, "MAT_LIP_SHADOW dx").toBe(1);
      expect(dbg.matLipShadow.dy, "MAT_LIP_SHADOW dy").toBe(2);
      expect(dbg.matLipShadow.blur, "MAT_LIP_SHADOW blur").toBe(3);

      // ── Assertion 6: zero uncaught errors throughout the flow. ─
      expect(
        consoleErrors,
        `[${entry.templateId}] console.error(s):\n${consoleErrors.join(
          "\n---\n",
        )}`,
      ).toEqual([]);
      expect(
        pageErrors,
        `[${entry.templateId}] pageerror(s):\n${pageErrors.join("\n---\n")}`,
      ).toEqual([]);

      console.log(
        `[mat-bevel] ✓ ${entry.templateId} · ${browserName} · ` +
          `palette=${dbg.matBevelColor} · frameless=${dbg.isFramelessTemplate} · ` +
          `canvas=${dbg.canvasW}×${dbg.canvasH} · ` +
          `artRect=${dbg.artRect.w}×${dbg.artRect.h}`,
      );
    });
  }

  test("bevel palette falls back to neutral default for an uncatalogued template", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    const artworkUri = await loadTestArtwork();
    // Pick a template that's NOT in either the warm or cool set so
    // the resolver falls through to `MAT_BEVEL_COLOR_DEFAULT`.
    const templateId = "bright-master-bedroom";
    const url =
      `/template-canvas?templateId=${templateId}` +
      `&photo=${encodeURIComponent(artworkUri)}` +
      `&aspect=1.25`;
    await page.goto(url);
    await waitForStudioAndArtworkReady(page);

    const dbg = (await page.evaluate(
      () => (window as any).__mockupStudioDebug__,
    )) as MockupStudioDebug;

    expect(dbg.templateId).toBe(templateId);
    // Default off-white; NOT warm ivory, NOT cool clinical.
    expect(
      dbg.matBevelColor,
      `default bevel palette should be neutral off-white, got ${dbg.matBevelColor}`,
    ).toBe("rgba(255,253,245,0.85)");
    expect(dbg.matBevelColor).not.toBe(WARM);
    expect(dbg.matBevelColor).not.toBe(COOL);

    expect(
      consoleErrors,
      `Console errors during default-palette flow:\n${consoleErrors.join(
        "\n---\n",
      )}`,
    ).toEqual([]);
  });
});
