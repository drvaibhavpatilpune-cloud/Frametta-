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
    rows: Array<{ localUri: string; width?: number; height?: number }>,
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

  /** Multi-select image picker. Reads remaining slots from latest
   *  state via the functional setter pattern so concurrent picks
   *  can't race past the cap. */
  const pickArtworks = useCallback<UseBatchUploadResult["pickArtworks"]>(
    async () => {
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

      // Compute remaining slots at pick-time (not via closure) so a
      // user who taps the picker twice quickly can't over-fill.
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

      const result = await ImagePicker.launchImageLibraryAsync({
        // Native (iOS/Android) honours allowsMultipleSelection;
        // web falls back to single selection (the user can re-tap
        // to add more).
        allowsMultipleSelection: Platform.OS !== "web",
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
      const rows = trimmed.map((a) => ({
        localUri: a.uri,
        width: a.width,
        height: a.height,
      }));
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
