/**
 * blend-mode-override.spec.ts — Sprint 2026-07-05 lock.
 *
 * Guards the per-template `blendModeOverride` contract added on
 * top of the default `BlendMode.Multiply` artwork compositing:
 *
 *   • unset / null / "multiply" → renderer applies `multiply`
 *     so the donor room's baked mat + inner-lip shadows pass
 *     through the printed artwork.
 *   • "srcOver" → falls back to native Skia SrcOver, disabling
 *     the multiply darkening for donor assets whose baked mat
 *     is already flat-lit.
 *
 * End-to-end matrix (backend Pydantic → Mongo → JSON API →
 * `MockupTemplate` type → `TemplatedFramedPhoto` →
 * `SkiaTemplateCanvas` → `window.__mockupStudioDebug__`) checked
 * for every template we ship an explicit expectation on:
 *
 *   ┌──────────────────────────────────────┬────────────┬────────────┐
 *   │ templateId                           │ override   │ effective  │
 *   ├──────────────────────────────────────┼────────────┼────────────┤
 *   │ gallery-spotlight-gold-frame         │ null       │ multiply   │
 *   │ brutalist-pillar-hall                │ null       │ multiply   │
 *   │ brutalist-dark-gallery               │ null       │ multiply   │
 *   │ japandi-platform-bedroom             │ srcOver    │ srcOver    │
 *   └──────────────────────────────────────┴────────────┴────────────┘
 *
 * Assertions per row:
 *   1. Debug hook payload exists and reports the expected
 *      `blendModeOverride` string (or `null` for unpinned rows).
 *   2. `artworkBlendMode` on the payload matches the expected
 *      effective mode — proves the resolver chose correctly.
 *   3. Layout coordinates unchanged: `artRect.w > 0`, `artRect.h > 0`,
 *      `canvasW > 0`, `canvasH > 0` (the sole visual regression this
 *      pass could realistically cause).
 *   4. Zero console.error / pageerror during the mount + artwork
 *      resolution lifecycle.
 */
import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import * as path from "node:path";

interface OverrideMatrixEntry {
  templateId: string;
  expectedOverride: "srcOver" | "multiply" | null;
  expectedEffective: "srcOver" | "multiply";
  description: string;
}

const MATRIX: OverrideMatrixEntry[] = [
  {
    templateId: "gallery-spotlight-gold-frame",
    expectedOverride: null,
    expectedEffective: "multiply",
    description: "no override → default multiply",
  },
  {
    templateId: "brutalist-pillar-hall",
    expectedOverride: null,
    expectedEffective: "multiply",
    description: "frameless-donor + no override → default multiply",
  },
  {
    templateId: "brutalist-dark-gallery",
    expectedOverride: null,
    expectedEffective: "multiply",
    description: "framed + no override → default multiply",
  },
  {
    templateId: "japandi-platform-bedroom",
    expectedOverride: "srcOver",
    expectedEffective: "srcOver",
    description: "curator-pinned srcOver override reaches renderer",
  },
];

interface MockupStudioDebug {
  templateId: string | null;
  hasArtwork: boolean;
  artworkResolved: boolean;
  artworkBlendMode: "srcOver" | "multiply";
  blendModeOverride: "srcOver" | "multiply" | null;
  canvasW: number;
  canvasH: number;
  artRect: { x: number; y: number; w: number; h: number };
}

let cachedArtwork: string | null = null;
async function loadTestArtwork(): Promise<string> {
  if (cachedArtwork) return cachedArtwork;
  cachedArtwork = (
    await readFile(
      path.join(__dirname, "fixtures", "test-artwork.b64.txt"),
      "utf-8",
    )
  ).trim();
  return cachedArtwork;
}

async function waitForCanvasWithArtwork(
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
  await page.waitForFunction(
    () => {
      const dbg = (window as unknown as {
        __mockupStudioDebug__?: { artworkResolved?: boolean };
      }).__mockupStudioDebug__;
      return !!dbg?.artworkResolved;
    },
    { timeout: 15_000 },
  );
}

test.describe("blendModeOverride — per-template artwork compositing", () => {
  for (const entry of MATRIX) {
    test(`${entry.templateId} — ${entry.description}`, async ({
      page,
      browserName,
    }) => {
      const consoleErrors: string[] = [];
      const pageErrors: string[] = [];
      page.on("console", (m) => {
        if (m.type() === "error") consoleErrors.push(m.text());
      });
      page.on("pageerror", (e) => pageErrors.push(e.message));

      const artwork = await loadTestArtwork();
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(
        `/template-canvas?templateId=${entry.templateId}` +
          `&photo=${encodeURIComponent(artwork)}` +
          `&aspect=1.25`,
      );
      await waitForCanvasWithArtwork(page);

      const dbg = (await page.evaluate(
        () =>
          (window as unknown as { __mockupStudioDebug__: MockupStudioDebug })
            .__mockupStudioDebug__,
      )) as MockupStudioDebug;

      expect(dbg, "debug hook must be present").toBeTruthy();
      expect(dbg.templateId, "templateId must match query param").toBe(
        entry.templateId,
      );

      // ── Assertion 1: manifest → API → prop → debug hook. ──────
      expect(
        dbg.blendModeOverride,
        `[${entry.templateId}] blendModeOverride surface mismatch\n` +
          `  expected: ${entry.expectedOverride}\n` +
          `  received: ${dbg.blendModeOverride}`,
      ).toBe(entry.expectedOverride);

      // ── Assertion 2: renderer resolved the correct effective
      //    blend mode based on the override + default fallback. ──
      expect(
        dbg.artworkBlendMode,
        `[${entry.templateId}] artworkBlendMode resolver mismatch\n` +
          `  expected: ${entry.expectedEffective}\n` +
          `  received: ${dbg.artworkBlendMode}`,
      ).toBe(entry.expectedEffective);

      // ── Assertion 3: layout coordinates unchanged (this pass
      //    MUST NOT shift any placement — pure compositing swap). ─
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

      // ── Assertion 4: zero uncaught errors. ────────────────────
      expect(
        consoleErrors,
        `[${entry.templateId}] console.error(s):\n${consoleErrors.join("\n---\n")}`,
      ).toEqual([]);
      expect(
        pageErrors,
        `[${entry.templateId}] pageerror(s):\n${pageErrors.join("\n---\n")}`,
      ).toEqual([]);

      console.log(
        `[blend-override] ✓ ${entry.templateId} · ${browserName} · ` +
          `override=${dbg.blendModeOverride} → effective=${dbg.artworkBlendMode}`,
      );
    });
  }
});
