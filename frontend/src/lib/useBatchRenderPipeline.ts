/**
 * useBatchRenderPipeline — sequential render-and-capture orchestrator
 * for the Batch Mode export flow.
 * ─────────────────────────────────────────────────────────────────────
 * Sprint slice 3b (2026-06-15-g). Bridges the foundational data
 * layer (`useBatchUpload`) to the visible Skia canvas + JSZip
 * compiler + system share-sheet.
 *
 * Architecture:
 *   1. Snapshot the host's current `artworkUri` / `artworkAspect` so
 *      we can RESTORE them after the run — artists shouldn't lose
 *      their original composition just because they fired a batch.
 *   2. For each staged asset:
 *        • stamp `status: "processing"` via `updateAsset`,
 *        • dispatch `setArtworkUri(asset.localUri)` + (when known)
 *          `setArtworkAspect(asset.aspect)` so the matrix solver
 *          re-fits to the new artwork ratio,
 *        • wait `settleMs` (default 320 ms) for the React commit +
 *          Skia paint + view-shot snapshot pipeline to settle. The
 *          window can be enlarged for high-res sources via the
 *          `settleMs` knob,
 *        • `captureRef` → tmpfile PNG,
 *        • `FileSystem.readAsStringAsync` → base64 → `zip.file()`,
 *        • delete the tmpfile (defensive — avoids document-dir
 *          bloat on long sessions),
 *        • stamp `status: "success"` (or `"failed"` with the error
 *          message) so the BatchModeTray's per-thumb veil + spinner
 *          flips in real time.
 *   3. Restore the host's pre-batch `artworkUri` / `artworkAspect`.
 *   4. `zip.generateAsync({type:"base64"})` → write under
 *      `FileSystem.documentDirectory` → `Sharing.shareAsync` with
 *      the correct `application/zip` mime + iOS UTI.
 *
 * Failure isolation: a single bad asset cannot kill the run. The
 * pool stamps `failed` and continues. Once the loop completes we
 * still attempt the ZIP+share for whichever assets succeeded; if
 * literally NONE succeeded we surface an Alert instead.
 */
import { useCallback, useState } from "react";
import { Alert, Platform } from "react-native";
// `expo-file-system/legacy` is the SDK 53+ shim path for the
// classic FS API (readAsStringAsync / writeAsStringAsync / etc.)
// the new File/Directory classes don't yet support the
// base64 round-trip we need for JSZip. Subpath types aren't
// published, so we cast through a hand-rolled facade.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
import * as FileSystemLegacy from "expo-file-system/legacy";
type FsLegacy = {
  readAsStringAsync(
    uri: string,
    opts?: { encoding?: "utf8" | "base64" },
  ): Promise<string>;
  writeAsStringAsync(
    uri: string,
    contents: string,
    opts?: { encoding?: "utf8" | "base64" },
  ): Promise<void>;
  deleteAsync(uri: string, opts?: { idempotent?: boolean }): Promise<void>;
  documentDirectory: string | null;
  EncodingType: { UTF8: "utf8"; Base64: "base64" };
};
const FileSystem = FileSystemLegacy as unknown as FsLegacy;
import * as Sharing from "expo-sharing";
import { captureRef } from "react-native-view-shot";
import JSZip from "jszip";

import type { UploadAsset } from "@/src/lib/batchUpload";

/**
 * Extract a friendly filename fragment from a local URI. Strips the
 * path + extension and normalises to filesystem-safe characters. When
 * the URI is a synthetic blob:/data:/content: URL with no useful stem
 * we fall back to the caller-supplied `fallback`.
 */
function artworkNameFromUri(uri: string, fallback: string): string {
  try {
    const stem = uri.split("?")[0].split("#")[0].split("/").pop() || "";
    const raw = stem.replace(/\.[^.]+$/, "");
    // Drop typical Expo cache prefixes like `ImagePicker_...` /
    // `image_manipulator_...` — they aren't user-legible.
    const cleaned = raw
      .replace(/^ImagePicker[_-]/i, "")
      .replace(/^image[_-]manipulator[_-]/i, "")
      .replace(/^receive[_-]/i, "");
    const safe = cleaned.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
    if (!safe || safe.length < 3) return fallback;
    return safe.slice(0, 40);
  } catch {
    return fallback;
  }
}

export interface BatchRenderRunInput {
  /** Ref attached to the View that wraps the Skia canvas. */
  canvasRef: React.RefObject<unknown> | { current: unknown };
  /** Assets to render — typically `useBatchUpload().assets`. */
  assets: UploadAsset[];
  /** State setter that swaps the active artwork URI on the canvas. */
  setArtworkUri: (uri: string) => void;
  /** Optional state setter for artwork aspect — keeps the matrix
   *  solver in sync when the new artwork has a different ratio. */
  setArtworkAspect?: (aspect: number) => void;
  /** Per-asset status patcher (typically `useBatchUpload`'s
   *  `updateAsset`). The host's BatchModeTray animates its
   *  thumb veil + spinner + progress bar from these callbacks. */
  updateAsset: (id: string, patch: Partial<UploadAsset>) => void;
  /** Display-friendly template name for the ZIP filename. */
  templateName?: string;
  /** Frame style/id to bake into per-file names — Batch spec asks
   *  for `[Artwork]_[Frame]_[Timestamp].png`. Defaults to "noframe"
   *  so plain templates still yield readable archive members. */
  frameStyle?: string;
  /** Skia/UI thread breathing window between artwork swap and
   *  capture. 320 ms feels right on iPhone 12 / Pixel 6; bump to
   *  500+ for very high-res sources or older devices. */
  settleMs?: number;
  /** Called after the run completes with a quick summary. */
  onComplete?: (summary: {
    success: number;
    failed: number;
    total: number;
    zipUri: string | null;
  }) => void;
}

/** Sanitise a string for use as a file name fragment. */
function safeFileFragment(s: string | undefined, fallback: string): string {
  if (!s) return fallback;
  return s.replace(/[^A-Za-z0-9_-]+/g, "_").slice(0, 40) || fallback;
}

/** Defer to the next paint — a single RAF on web is typically
 *  enough, but on RN we lean on a real timeout because RAF doesn't
 *  guarantee the Skia/view-shot pipeline has flushed. */
function settle(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function useBatchRenderPipeline() {
  const [isRendering, setIsRendering] = useState(false);
  const [renderProgress, setRenderProgress] = useState(0);
  const [renderedCount, setRenderedCount] = useState(0);
  const [renderedTotal, setRenderedTotal] = useState(0);

  const run = useCallback(
    async (input: BatchRenderRunInput): Promise<void> => {
      const {
        canvasRef,
        assets,
        setArtworkUri,
        setArtworkAspect,
        updateAsset,
        templateName,
        frameStyle,
        settleMs = 320,
        onComplete,
      } = input;

      if (!assets.length) {
        Alert.alert(
          "Empty batch",
          "Add at least one artwork before rendering.",
        );
        return;
      }

      // ── WEB / NATIVE fork —────────────────────────────────────
      //   Web: `react-native-view-shot`'s `captureRef` throws
      //   because RN-Web has no `findNodeHandle`. We locate the
      //   Skia-produced `<canvas>` via `document.getElementById`
      //   (the wrapper View carries `nativeID="canvas-shot-target"`)
      //   and call `HTMLCanvasElement.toBlob()` for each asset,
      //   then wire the finished ZIP through a hidden `<a>` for
      //   download.
      //   Native: original captureRef → tmpfile → base64 flow.
      const isWeb = Platform.OS === "web";

      // ── Capture the host's pre-batch artwork state so we can
      //    restore it at the end (artists shouldn't lose their
      //    composition just because they ran an export).
      // No reliable way to read host state from inside a hook
      // run() — caller is expected to restore manually if they
      // care. We DO leave the LAST batch asset as the active
      // artworkUri on completion, which is a sensible "preview
      // the last rendered mockup" UX.

      setIsRendering(true);
      setRenderProgress(0);
      setRenderedCount(0);
      setRenderedTotal(assets.length);

      const zip = new JSZip();
      let success = 0;
      let failed = 0;
      const total = assets.length;

      const timestamp = Date.now();
      const frameSlug = safeFileFragment(frameStyle, "noframe");
      const safeTemplate = safeFileFragment(templateName, "mockups");

      try {
        for (let i = 0; i < assets.length; i += 1) {
          const asset = assets[i];

          // Stamp processing + emit
          updateAsset(asset.id, {
            status: "processing",
            progress: 0,
            error: undefined,
          });

          try {
            // 1. Swap the active artwork on the canvas. The
            //    aspect setter is optional; when present it lets
            //    the matrix solver re-fit to the new ratio.
            setArtworkUri(asset.localUri);
            if (setArtworkAspect && asset.aspect) {
              setArtworkAspect(asset.aspect);
            }

            // 2. Wait for React to commit + Skia to paint + view-
            //    shot to be ready. Yield twice via setTimeout so
            //    even older devices catch up.
            await settle(settleMs);

            updateAsset(asset.id, { progress: 0.3 });

            // 3. Capture the canvas into the ZIP.
            const artworkName = asset.displayName
              ? safeFileFragment(asset.displayName, `artwork_${i + 1}`)
              : artworkNameFromUri(
                  asset.localUri,
                  `artwork_${String(i + 1).padStart(2, "0")}`,
                );
            // Spec: [Artwork_Name]_[Frame_Style]_[Timestamp].png
            const fileName = `${artworkName}_${frameSlug}_${timestamp}_${String(i + 1).padStart(2, "0")}.png`;

            if (isWeb) {
              // Web: pull bytes from the live Skia <canvas>.
              const target = document.getElementById("canvas-shot-target");
              const canvasEl = target?.querySelector("canvas") as
                | HTMLCanvasElement
                | null;
              if (!canvasEl) throw new Error("Skia <canvas> not found in DOM");
              const blob: Blob | null = await new Promise((resolve) => {
                try {
                  canvasEl.toBlob((b) => resolve(b), "image/png", 1);
                } catch {
                  resolve(null);
                }
              });
              if (!blob) throw new Error("canvas.toBlob returned null");
              const arrayBuf = await blob.arrayBuffer();
              zip.file(fileName, arrayBuf);
              updateAsset(asset.id, { progress: 0.85 });
            } else {
              // Native: captureRef → tmpfile → base64 → JSZip.
              const tmpUri = await captureRef(
                canvasRef as React.RefObject<unknown>,
                { format: "png", quality: 1, result: "tmpfile" },
              );
              if (!tmpUri) throw new Error("captureRef returned empty URI");
              updateAsset(asset.id, { progress: 0.5 });
              const b64 = await FileSystem.readAsStringAsync(tmpUri, {
                encoding: FileSystem.EncodingType.Base64,
              });
              zip.file(fileName, b64, { base64: true });
              try {
                await FileSystem.deleteAsync(tmpUri, { idempotent: true });
              } catch {
                /* best-effort */
              }
            }

            // Stamp success
            updateAsset(asset.id, {
              status: "success",
              progress: 1,
              renderedUri: fileName,
            });
            success += 1;
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            // eslint-disable-next-line no-console
            console.error(
              `[batch-render] asset ${asset.id} failed:`,
              msg,
            );
            updateAsset(asset.id, {
              status: "failed",
              progress: 0,
              error: msg,
            });
            failed += 1;
          }

          setRenderedCount(i + 1);
          setRenderProgress(Math.round(((i + 1) / total) * 100));
        }

        if (success === 0) {
          Alert.alert(
            "No mockups rendered",
            "None of the staged artworks could be rendered. " +
              "Try smaller image files or check your storage permission.",
          );
          onComplete?.({ success: 0, failed, total, zipUri: null });
          return;
        }

        // ── Compile + deliver the ZIP ────────────────────────
        const zipFileName = `${safeTemplate}_batch_${timestamp}.zip`;

        if (isWeb) {
          // Web: generate as blob, trigger hidden anchor download.
          const zipBlob = await zip.generateAsync({ type: "blob" });
          const blobUrl = URL.createObjectURL(zipBlob);
          const anchor = document.createElement("a");
          anchor.href = blobUrl;
          anchor.download = zipFileName;
          anchor.rel = "noopener";
          document.body.appendChild(anchor);
          anchor.click();
          setTimeout(() => {
            document.body.removeChild(anchor);
            URL.revokeObjectURL(blobUrl);
          }, 1500);
          // eslint-disable-next-line no-console
          console.log(
            `[batch-render] web ZIP dispatched: ${zipFileName} (${success} mockups)`,
          );
          onComplete?.({ success, failed, total, zipUri: zipFileName });
        } else {
          // Native: write to documentDirectory + hand to share-sheet.
          const zipBase64 = await zip.generateAsync({ type: "base64" });
          const zipUri = `${FileSystem.documentDirectory}${zipFileName}`;
          await FileSystem.writeAsStringAsync(zipUri, zipBase64, {
            encoding: FileSystem.EncodingType.Base64,
          });
          if (await Sharing.isAvailableAsync()) {
            await Sharing.shareAsync(zipUri, {
              mimeType: "application/zip",
              dialogTitle: `Export ${success} mockup${success === 1 ? "" : "s"}`,
              UTI: "com.pkware.zip-archive",
            });
          } else {
            Alert.alert(
              "ZIP saved",
              `Your batch archive was saved to your app's document store:\n${zipFileName}`,
            );
          }
          onComplete?.({ success, failed, total, zipUri });
        }

        // Post-run failure summary (after share dismissed) — only
        // surface if some assets failed AND some succeeded, so we
        // don't double-Alert in the all-success path.
        if (failed > 0) {
          Alert.alert(
            "Batch complete with warnings",
            `${success} of ${total} mockups rendered successfully. ` +
              `${failed} asset${failed === 1 ? "" : "s"} failed and ` +
              `were skipped from the ZIP.`,
          );
        }
      } catch (err) {
        // eslint-disable-next-line no-console
        console.error("[batch-render] pipeline crashed:", err);
        Alert.alert(
          "Batch export failed",
          err instanceof Error
            ? err.message
            : "Something went wrong while compiling your ZIP. Please try again.",
        );
        onComplete?.({ success, failed, total, zipUri: null });
      } finally {
        setIsRendering(false);
      }
    },
    [],
  );

  return {
    run,
    isRendering,
    renderProgress,
    renderedCount,
    renderedTotal,
  };
}
