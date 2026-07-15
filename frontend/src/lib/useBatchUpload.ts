/**
 * useBatchUpload — single-source-of-truth hook for the Batch Mode
 * artwork array inside the curated Template Canvas.
 * ─────────────────────────────────────────────────────────────────
 *
 * Owns:
 *   • the `UploadAsset[]` array (bounded by `MAX_BATCH = 25`),
 *   • the multi-file picker integration with `expo-image-picker`'s
 *     `allowsMultipleSelection` + `selectionLimit` flags,
 *   • the batch summary aggregator,
 *   • per-asset patching that the worker pool emits through
 *     `onProgress` (the pool clones internally so we only need to
 *     swap the array entry by id).
 *
 * Does NOT own:
 *   • the actual render-and-capture loop — that lives in
 *     `template-canvas.tsx` because it needs the shared Skia
 *     `captureRef`. The hook simply exposes `setAssets` so the
 *     loop can update entries.
 *   • the ZIP-and-share pipeline — wired in a later sprint slice.
 */
import { useCallback, useMemo, useState } from "react";
import { Alert, Platform } from "react-native";
import * as ImagePicker from "expo-image-picker";

import {
  MAX_BATCH,
  type UploadAsset,
  type BatchSummary,
  makeBatchAssetId,
  summariseBatch,
} from "@/src/lib/batchUpload";

export interface UseBatchUploadResult {
  assets: UploadAsset[];
  summary: BatchSummary;
  /** True when there's at least one asset (i.e. the export CTA
   *  can light up). */
  hasAssets: boolean;
  /** True when at least one asset is still mid-flight. The host
   *  uses this to disable the Add/Clear buttons during a render. */
  isProcessing: boolean;
  /** True when the array has hit the hard cap. */
  isFull: boolean;
  /** Number of additional artworks that can still be appended. */
  remainingSlots: number;

  /** Open the multi-image picker, append picked items (deduped on
   *  `localUri`) up to the cap. Returns the count actually added. */
  pickArtworks: () => Promise<number>;
  /** Direct append from a pre-resolved set of URIs — used by tests
   *  + future drag/drop flows. */
  appendAssets: (
    rows: Array<{
      localUri: string;
      width?: number;
      height?: number;
      displayName?: string;
    }>,
  ) => number;
  /** Patch a single asset by id. Used by the host's render loop
   *  through `onProgress`. Returns the new array reference so React
   *  detects the update. */
  updateAsset: (id: string, patch: Partial<UploadAsset>) => void;
  /** Replace the entire array (worker-pool returns a fresh array
   *  on completion — caller can swap atomically). */
  setAssets: (next: UploadAsset[]) => void;
  /** Remove a single asset by id. */
  removeAsset: (id: string) => void;
  /** Reset everything. */
  clearAll: () => void;
}

const isProcessingStatus = (s: UploadAsset["status"]): boolean =>
  s === "processing";

export function useBatchUpload(): UseBatchUploadResult {
  const [assets, setAssetsRaw] = useState<UploadAsset[]>([]);

  const summary = useMemo<BatchSummary>(
    () => summariseBatch(assets),
    [assets],
  );
  const hasAssets = assets.length > 0;
  const isProcessing = useMemo(
    () => assets.some((a) => isProcessingStatus(a.status)),
    [assets],
  );
  const isFull = assets.length >= MAX_BATCH;
  const remainingSlots = Math.max(0, MAX_BATCH - assets.length);

  /** Append a set of pre-resolved rows. Dedupes against existing
   *  `localUri` so an artist can re-tap "Add Artworks" after a
   *  failed render without spawning duplicates. */
  const appendAssets = useCallback<UseBatchUploadResult["appendAssets"]>(
    (rows) => {
      let appendedCount = 0;
      setAssetsRaw((prev) => {
        const seen = new Set(prev.map((a) => a.localUri));
        const next = [...prev];
        for (const r of rows) {
          if (next.length >= MAX_BATCH) break;
          if (seen.has(r.localUri)) continue;
          const w = r.width;
          const h = r.height;
          const aspect = w && h ? w / h : undefined;
          next.push({
            id: makeBatchAssetId(),
            localUri: r.localUri,
            displayName: r.displayName,
            width: w,
            height: h,
            aspect,
            renderedUri: null,
            status: "idle",
            progress: 0,
          });
          seen.add(r.localUri);
          appendedCount += 1;
        }
        return next;
      });
      return appendedCount;
    },
    [],
  );

  /** Multi-select image picker. On native we use `expo-image-picker`'s
   *  `allowsMultipleSelection`. On web the same API only supports
   *  single-file at a time — so we fall back to a synthetic native
   *  `<input type="file" multiple>` element that lets users pick many
   *  images in a single dialog (spec: "multi-file selection trigger"). */
  const pickArtworks = useCallback<UseBatchUploadResult["pickArtworks"]>(
    async () => {
      // Compute remaining slots up front so the atomic cap check runs
      // BEFORE we call any platform picker (avoids the OS-level dialog
      // appearing then rejecting).
      const remaining = await new Promise<number>((resolve) => {
        setAssetsRaw((prev) => {
          resolve(Math.max(0, MAX_BATCH - prev.length));
          return prev;
        });
      });
      if (remaining <= 0) {
        Alert.alert(
          "Batch full",
          `You can stage up to ${MAX_BATCH} artworks per batch. Remove one to add another.`,
        );
        return 0;
      }

      // ── WEB — native <input type="file" multiple> ────────────
      // Web browsers give us multi-file selection for free through
      // the file input element. This bypasses expo-image-picker's
      // web fallback (single-file only) and gives users the native
      // "shift-click / cmd-click" bulk-select ergonomics.
      if (Platform.OS === "web") {
        const files = await new Promise<File[]>((resolve) => {
          const input = document.createElement("input");
          input.type = "file";
          input.accept = "image/*";
          input.multiple = true;
          input.style.position = "fixed";
          input.style.left = "-9999px";
          input.style.top = "-9999px";
          const cleanup = () => {
            try {
              document.body.removeChild(input);
            } catch {
              /* noop */
            }
          };
          input.onchange = () => {
            const picked = Array.from(input.files ?? []);
            cleanup();
            resolve(picked);
          };
          // Some browsers only fire onchange, some also fire
          // oncancel — either way we clean up. If neither fires
          // (rare, some ad blockers) the input just sits in the
          // DOM at -9999px until the tab reloads.
          (input as unknown as { oncancel?: () => void }).oncancel = () => {
            cleanup();
            resolve([]);
          };
          document.body.appendChild(input);
          input.click();
        });

        if (files.length === 0) return 0;
        const trimmed = files.slice(0, remaining);

        // Convert each File → blob URL + native intrinsic dimensions.
        const rows = await Promise.all(
          trimmed.map(async (file) => {
            const localUri = URL.createObjectURL(file);
            const dims = await new Promise<{ w?: number; h?: number }>(
              (resolve) => {
                const img = new window.Image();
                img.onload = () => resolve({ w: img.width, h: img.height });
                img.onerror = () => resolve({});
                img.src = localUri;
              },
            );
            // Preserve the original file name (sans extension) so
            // the batch ZIP export names files after the user's
            // real artwork rather than the opaque blob UUID.
            const stem = (file.name || "").replace(/\.[^.]+$/, "");
            return {
              localUri,
              displayName: stem || undefined,
              width: dims.w,
              height: dims.h,
            };
          }),
        );
        return appendAssets(rows);
      }

      // ── NATIVE — expo-image-picker ────────────────────────────
      // Permission gate — surfaced as a one-shot Alert (host
      // already handles the canAskAgain branch on first install
      // through the single-artwork picker, so this is the
      // fallback path).
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert(
          "Photo access needed",
          "Allow photo access to import your artworks in bulk.",
        );
        return 0;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        allowsMultipleSelection: true,
        selectionLimit: remaining,
        mediaTypes: "images",
        quality: 0.92,
        // No editing — batch users want their compositions intact.
        allowsEditing: false,
      });

      if (result.canceled || !result.assets?.length) return 0;

      // Hard-stop at the cap regardless of what the OS returned
      // (Android selectionLimit is advisory on some OEMs).
      const trimmed = result.assets.slice(0, remaining);
      const rows = trimmed.map((a) => {
        // Best-effort filename from the native URI stem so the
        // batch ZIP names read like "IMG_1234_gallery-white_...png"
        // rather than an opaque cache key.
        const stem = (a.fileName || (a.uri.split("/").pop() ?? ""))
          .replace(/\.[^.]+$/, "");
        return {
          localUri: a.uri,
          displayName: stem || undefined,
          width: a.width,
          height: a.height,
        };
      });
      return appendAssets(rows);
    },
    [appendAssets],
  );

  const updateAsset = useCallback<UseBatchUploadResult["updateAsset"]>(
    (id, patch) => {
      setAssetsRaw((prev) => {
        const idx = prev.findIndex((a) => a.id === id);
        if (idx < 0) return prev;
        const next = prev.slice();
        next[idx] = { ...next[idx], ...patch };
        return next;
      });
    },
    [],
  );

  const setAssets = useCallback<UseBatchUploadResult["setAssets"]>((next) => {
    setAssetsRaw(next);
  }, []);

  const removeAsset = useCallback<UseBatchUploadResult["removeAsset"]>(
    (id) => {
      setAssetsRaw((prev) => prev.filter((a) => a.id !== id));
    },
    [],
  );

  const clearAll = useCallback<UseBatchUploadResult["clearAll"]>(() => {
    setAssetsRaw([]);
  }, []);

  return {
    assets,
    summary,
    hasAssets,
    isProcessing,
    isFull,
    remainingSlots,
    pickArtworks,
    appendAssets,
    updateAsset,
    setAssets,
    removeAsset,
    clearAll,
  };
}
