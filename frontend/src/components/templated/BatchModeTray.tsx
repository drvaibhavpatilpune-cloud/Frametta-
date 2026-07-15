/**
 * BatchModeTray — presentational shell for the Batch Mode UX.
 * ─────────────────────────────────────────────────────────────────
 * Lives under the curated Template Canvas as the alternate-tab
 * surface when "Batch Mode" is active. Renders:
 *
 *   • Header row with batch counter (N / 25) and remaining-slots
 *     pill so artists know exactly how much headroom they have.
 *   • Thumbnail grid of the staged artworks with per-asset status
 *     overlays (idle, processing, success, failed). Long-press
 *     /×-tap removes an asset.
 *   • Action row: Add Artworks · Clear All · Render & Export ZIP.
 *
 * Pure presentational — all state owned by `useBatchUpload()` and
 * passed in by the host. The Render/Export CTA fires a callback;
 * the host actually owns the captureRef → Skia render loop → ZIP
 * compilation → share-sheet pipeline.
 */
import React from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Image,
  ScrollView,
  ActivityIndicator,
  useWindowDimensions,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { Gallery as HOME } from "@/src/lib/theme";
import { MAX_BATCH, type UploadAsset } from "@/src/lib/batchUpload";

export interface BatchModeTrayProps {
  assets: UploadAsset[];
  remainingSlots: number;
  isProcessing: boolean;
  isFull: boolean;
  /** 0..N — how many have status === "success" so far. */
  successCount: number;
  /** 0..N — how many have status === "failed" so far. */
  failedCount: number;
  /** Picker entry — opens the multi-image library. */
  onPickArtworks: () => void;
  /** Remove a single asset by id. */
  onRemoveAsset: (id: string) => void;
  /** Wipe the array. */
  onClearAll: () => void;
  /** Kick off the render + ZIP pipeline. The host owns this. */
  onRenderBatch: () => void;
  /** True when the host's render-loop is mid-flight (separate
   *  from per-asset `isProcessing` — used to disable everything
   *  while the ZIP is being assembled). */
  isRendering: boolean;
  /** Pipeline progress — number of assets whose render pass has
   *  completed (regardless of success/failure). */
  renderedCount?: number;
  /** Total number of assets in the current run. */
  renderedTotal?: number;
  /** 0..100 percent bar to accompany "Processing X of N…" text. */
  renderProgress?: number;
  /** External cancel signal from the host pipeline — when defined
   *  and `isRendering === true` we surface a Cancel chip next to
   *  the progress row so long batches can be aborted gracefully. */
  onAbort?: () => void;
  /** When populated, the tray renders a
   *    "Cancelled after N of M artworks"
   *  banner in place of the progress row. The pipeline hook
   *  auto-clears this after 4.5 s so the panel gracefully
   *  transitions back to the idle default state. */
  cancelSummary?: { count: number; total: number } | null;
}

export default function BatchModeTray(props: BatchModeTrayProps) {
  const {
    assets,
    remainingSlots,
    isProcessing,
    isFull,
    successCount,
    failedCount,
    onPickArtworks,
    onRemoveAsset,
    onClearAll,
    onRenderBatch,
    isRendering,
    renderedCount = 0,
    renderedTotal = 0,
    renderProgress = 0,
    onAbort,
    cancelSummary,
  } = props;

  const { width: winW } = useWindowDimensions();
  // 3-up thumbnail grid on phones (winW < 480), 5-up on tablets.
  const cols = winW < 480 ? 3 : 5;
  const trayHorizPad = 12;
  const thumbGap = 8;
  const innerW = Math.min(winW - 24, 720) - trayHorizPad * 2;
  const thumbSize = Math.floor((innerW - thumbGap * (cols - 1)) / cols);

  const hasAssets = assets.length > 0;
  const canRender = hasAssets && !isRendering && !isProcessing;
  const canPick = !isFull && !isRendering;
  const canClear = hasAssets && !isRendering;

  return (
    <View
      style={[styles.wrap, { width: Math.min(winW - 24, 720) }]}
      testID="batch-mode-tray"
    >
      {/* ── Header: counter + remaining-slots pill ─────────── */}
      <View style={styles.headerRow}>
        <View style={styles.headerLeft}>
          <Text style={styles.headerKicker}>BATCH MODE</Text>
          <Text style={styles.headerCount}>
            <Text style={styles.headerCountStrong}>{assets.length}</Text>
            <Text style={styles.headerCountSep}> / </Text>
            <Text style={styles.headerCountMax}>{MAX_BATCH}</Text>
            <Text style={styles.headerCountLabel}> artworks</Text>
          </Text>
        </View>
        <View style={styles.headerRight}>
          {hasAssets ? (
            <View style={styles.statusPillRow}>
              {successCount > 0 ? (
                <View style={[styles.statusPill, styles.statusPillOk]}>
                  <Ionicons name="checkmark" size={10} color={HOME.bg} />
                  <Text style={styles.statusPillTxtOk}>{successCount}</Text>
                </View>
              ) : null}
              {failedCount > 0 ? (
                <View style={[styles.statusPill, styles.statusPillFail]}>
                  <Ionicons name="close" size={10} color="#fff" />
                  <Text style={styles.statusPillTxtFail}>{failedCount}</Text>
                </View>
              ) : null}
            </View>
          ) : (
            <View style={styles.remainingPill}>
              <Text style={styles.remainingPillTxt}>
                {remainingSlots} SLOTS OPEN
              </Text>
            </View>
          )}
        </View>
      </View>

      {/* ── Thumbnail grid OR empty state ─────────────────── */}
      {hasAssets ? (
        <View
          style={[styles.gridWrap, { gap: thumbGap }]}
          testID="batch-thumb-grid"
        >
          {/* Bucket assets into rows of `cols`. We do this rather
              than a FlatList because Batch Mode tops out at 25 —
              well within Single-pass render budget — and we need
              the grid to flow inline alongside the canvas without
              its own ScrollView scrolling separately. */}
          {chunk(assets, cols).map((row, rIdx) => (
            <View key={`row-${rIdx}`} style={[styles.row, { gap: thumbGap }]}>
              {row.map((a) => (
                <BatchThumb
                  key={a.id}
                  asset={a}
                  size={thumbSize}
                  onRemove={() => onRemoveAsset(a.id)}
                  removable={!isRendering && a.status !== "processing"}
                />
              ))}
              {/* Pad the last partial row with invisible spacers so
                  every chip stays the same width. */}
              {row.length < cols
                ? Array.from({ length: cols - row.length }).map((_, j) => (
                    <View
                      key={`pad-${rIdx}-${j}`}
                      style={{ width: thumbSize, height: thumbSize }}
                    />
                  ))
                : null}
            </View>
          ))}
        </View>
      ) : (
        <View style={styles.emptyWrap} testID="batch-empty">
          <View style={styles.emptyIcon}>
            <Ionicons name="images" size={26} color={HOME.gold} />
          </View>
          <Text style={styles.emptyTitle}>Add up to {MAX_BATCH} artworks</Text>
          <Text style={styles.emptySub}>
            Drop in a whole series and we&apos;ll render each one against this
            template — then ZIP them all for one share.
          </Text>
        </View>
      )}

      {/* ── Action row ────────────────────────────────────── */}
      <View style={styles.actionRow}>
        <TouchableOpacity
          style={[
            styles.btn,
            styles.btnOutline,
            !canPick ? styles.btnDisabled : null,
          ]}
          onPress={canPick ? onPickArtworks : undefined}
          disabled={!canPick}
          activeOpacity={0.85}
          testID="batch-pick-artworks"
        >
          <Ionicons
            name={hasAssets ? "add-circle" : "add"}
            size={16}
            color={canPick ? HOME.gold : HOME.inkMuted}
          />
          <Text
            style={[styles.btnTxt, !canPick ? styles.btnTxtDisabled : null]}
          >
            {hasAssets ? "ADD MORE" : "ADD ARTWORKS"}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.btn,
            styles.btnGhost,
            !canClear ? styles.btnDisabled : null,
          ]}
          onPress={canClear ? onClearAll : undefined}
          disabled={!canClear}
          activeOpacity={0.85}
          testID="batch-clear-all"
        >
          <Ionicons
            name="trash-outline"
            size={14}
            color={canClear ? HOME.inkSoft : HOME.inkMuted}
          />
          <Text
            style={[
              styles.btnTxtGhost,
              !canClear ? styles.btnTxtDisabled : null,
            ]}
          >
            CLEAR
          </Text>
        </TouchableOpacity>
      </View>

      <TouchableOpacity
        style={[
          styles.exportBtn,
          !canRender ? styles.exportBtnDisabled : null,
        ]}
        onPress={canRender ? onRenderBatch : undefined}
        disabled={!canRender}
        activeOpacity={0.9}
        testID="batch-render-export"
      >
        {isRendering ? (
          <ActivityIndicator size="small" color={HOME.bg} />
        ) : (
          <Ionicons name="archive" size={16} color={HOME.bg} />
        )}
        <Text style={styles.exportBtnTxt}>
          {isRendering
            ? renderedTotal > 0
              ? `PROCESSING ${Math.min(renderedCount + 1, renderedTotal)} OF ${renderedTotal}…`
              : "RENDERING…"
            : hasAssets
              ? `RENDER & EXPORT ZIP · ${assets.length}`
              : "RENDER & EXPORT ZIP"}
        </Text>
      </TouchableOpacity>

      {cancelSummary ? (
        // ── Cancelled-run summary banner (sprint 2026-07-15 UX) ──
        //   Shown for 4.5 s after a user abort. The `onLayout`
        //   testID hook lets Playwright assert its transient
        //   presence without racing against the auto-clear timer.
        <View style={styles.cancelBanner} testID="batch-cancel-banner">
          <Ionicons name="close-circle" size={14} color={HOME.inkSoft} />
          <Text style={styles.cancelBannerTxt}>
            {`Cancelled after ${cancelSummary.count} of ${cancelSummary.total} artwork${cancelSummary.total === 1 ? "" : "s"}`}
          </Text>
        </View>
      ) : isRendering && renderedTotal > 0 ? (
        <View style={styles.runProgressWrap} testID="batch-run-progress">
          <View style={styles.runProgressTrack}>
            <View
              style={[
                styles.runProgressFill,
                { width: `${Math.max(2, Math.min(100, renderProgress))}%` },
              ]}
            />
          </View>
          <View style={styles.runProgressFoot}>
            <Text style={styles.runProgressTxt}>
              {`Rendered ${renderedCount} of ${renderedTotal} · ${Math.round(renderProgress)}%`}
            </Text>
            {onAbort ? (
              <TouchableOpacity
                onPress={onAbort}
                activeOpacity={0.85}
                style={styles.abortBtn}
                testID="batch-abort"
              >
                <Ionicons name="close" size={11} color={HOME.inkSoft} />
                <Text style={styles.abortBtnTxt}>CANCEL</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      ) : null}

      <Text style={styles.fineprint}>
        Batches render sequentially against the current room template, frame &amp;
        mat. Output is a single ZIP archive saved to your share-sheet.
      </Text>
    </View>
  );
}

/** ── Per-thumbnail card ─────────────────────────────────────── */

function BatchThumb({
  asset,
  size,
  onRemove,
  removable,
}: {
  asset: UploadAsset;
  size: number;
  onRemove: () => void;
  removable: boolean;
}) {
  const showSpinner = asset.status === "processing";
  const showSuccess = asset.status === "success";
  const showFailed = asset.status === "failed";

  return (
    <View
      style={[
        styles.thumb,
        { width: size, height: size },
        showFailed ? styles.thumbFail : null,
      ]}
      testID={`batch-thumb-${asset.id}`}
    >
      <Image
        source={{ uri: asset.localUri }}
        style={StyleSheet.absoluteFill}
        resizeMode="cover"
      />

      {/* Status veil — darkens the thumb when not idle so the
          status icon reads against any artwork. */}
      {asset.status !== "idle" ? <View style={styles.thumbVeil} /> : null}

      {showSpinner ? (
        <View style={styles.thumbStatus} pointerEvents="none">
          <ActivityIndicator size="small" color={HOME.gold} />
        </View>
      ) : null}

      {showSuccess ? (
        <View style={[styles.thumbStatus, styles.thumbStatusOk]}>
          <Ionicons name="checkmark" size={14} color={HOME.bg} />
        </View>
      ) : null}

      {showFailed ? (
        <View style={[styles.thumbStatus, styles.thumbStatusFail]}>
          <Ionicons name="alert" size={14} color="#fff" />
        </View>
      ) : null}

      {/* Per-asset progress bar — only visible while processing. */}
      {asset.status === "processing" && asset.progress > 0 ? (
        <View style={styles.thumbProgressTrack}>
          <View
            style={[
              styles.thumbProgressFill,
              { width: `${Math.round(asset.progress * 100)}%` },
            ]}
          />
        </View>
      ) : null}

      {removable ? (
        <TouchableOpacity
          style={styles.thumbCloseBtn}
          onPress={onRemove}
          activeOpacity={0.85}
          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
          testID={`batch-thumb-remove-${asset.id}`}
        >
          <Ionicons name="close" size={11} color="#fff" />
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

/** Chunk an array into sub-arrays of fixed size. */
function chunk<T>(arr: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

/** ── Styles ─────────────────────────────────────────────────── */

const styles = StyleSheet.create({
  wrap: {
    backgroundColor: HOME.bgElev,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: HOME.borderHairline,
    paddingHorizontal: 12,
    paddingVertical: 14,
    gap: 12,
  },

  /* ── Header ────────────────────────────────────────────── */
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  headerLeft: { gap: 2 },
  headerKicker: {
    color: HOME.gold,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 1.6,
  },
  headerCount: {
    fontSize: 14,
    color: HOME.inkSoft,
    fontWeight: "500",
  },
  headerCountStrong: { color: HOME.ink, fontWeight: "700", fontSize: 16 },
  headerCountSep: { color: HOME.inkMuted },
  headerCountMax: { color: HOME.inkSoft, fontWeight: "500" },
  headerCountLabel: { color: HOME.inkMuted, fontWeight: "400" },
  headerRight: { flexDirection: "row", alignItems: "center" },
  remainingPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: HOME.goldSoft,
    borderWidth: 1,
    borderColor: HOME.gold,
  },
  remainingPillTxt: {
    color: HOME.gold,
    fontSize: 9,
    fontWeight: "700",
    letterSpacing: 1.2,
  },
  statusPillRow: { flexDirection: "row", gap: 6 },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 999,
  },
  statusPillOk: { backgroundColor: HOME.gold },
  statusPillFail: { backgroundColor: "#A03A3A" },
  statusPillTxtOk: {
    color: HOME.bg,
    fontSize: 10,
    fontWeight: "700",
  },
  statusPillTxtFail: {
    color: "#fff",
    fontSize: 10,
    fontWeight: "700",
  },

  /* ── Grid ──────────────────────────────────────────────── */
  gridWrap: { gap: 8 },
  row: { flexDirection: "row" },

  thumb: {
    borderRadius: 6,
    backgroundColor: "#1A1A1C",
    overflow: "hidden",
    position: "relative",
    borderWidth: 1,
    borderColor: HOME.borderHairline,
  },
  thumbFail: { borderColor: "#A03A3A" },
  thumbVeil: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(0,0,0,0.45)",
  },
  thumbStatus: {
    position: "absolute",
    top: "50%",
    left: "50%",
    width: 24,
    height: 24,
    borderRadius: 12,
    marginTop: -12,
    marginLeft: -12,
    alignItems: "center",
    justifyContent: "center",
  },
  thumbStatusOk: { backgroundColor: HOME.gold },
  thumbStatusFail: { backgroundColor: "#A03A3A" },
  thumbProgressTrack: {
    position: "absolute",
    left: 4,
    right: 4,
    bottom: 4,
    height: 3,
    borderRadius: 2,
    backgroundColor: "rgba(0,0,0,0.45)",
    overflow: "hidden",
  },
  thumbProgressFill: {
    height: "100%",
    backgroundColor: HOME.gold,
  },
  thumbCloseBtn: {
    position: "absolute",
    top: 4,
    right: 4,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: "rgba(0,0,0,0.65)",
    alignItems: "center",
    justifyContent: "center",
  },

  /* ── Empty state ───────────────────────────────────────── */
  emptyWrap: {
    paddingVertical: 24,
    paddingHorizontal: 12,
    alignItems: "center",
    gap: 6,
  },
  emptyIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: HOME.goldSoft,
    borderWidth: 1,
    borderColor: HOME.gold,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  emptyTitle: {
    color: HOME.ink,
    fontSize: 14,
    fontWeight: "600",
  },
  emptySub: {
    color: HOME.inkMuted,
    fontSize: 11,
    lineHeight: 16,
    textAlign: "center",
    paddingHorizontal: 12,
  },

  /* ── Action row ────────────────────────────────────────── */
  actionRow: {
    flexDirection: "row",
    gap: 8,
  },
  btn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 12,
    borderRadius: 8,
    borderWidth: 1,
    minHeight: 44,
  },
  btnOutline: {
    flex: 1,
    borderColor: HOME.gold,
    backgroundColor: "transparent",
  },
  btnGhost: {
    paddingHorizontal: 14,
    borderColor: HOME.borderHairline,
    backgroundColor: "transparent",
  },
  btnDisabled: { opacity: 0.4 },
  btnTxt: {
    color: HOME.gold,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1.0,
  },
  btnTxtGhost: {
    color: HOME.inkSoft,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 1.0,
  },
  btnTxtDisabled: { color: HOME.inkMuted },

  exportBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 14,
    borderRadius: 8,
    backgroundColor: HOME.gold,
    minHeight: 48,
    // Sprint 2026-07-10 — migrated legacy iOS `shadow*` +
    // Android `elevation` to unified cross-platform `boxShadow`
    // (RN ≥ 0.76). Silences the RN-Web deprecation warnings
    // batch export flow was surfacing.
    boxShadow: "0px 0px 10px 0px rgba(196,162,101,0.45)",
  },
  exportBtnDisabled: {
    backgroundColor: HOME.goldSoft,
    boxShadow: "none",
  },
  exportBtnTxt: {
    color: HOME.bg,
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 1.2,
  },

  runProgressWrap: {
    gap: 4,
    paddingTop: 2,
  },
  runProgressTrack: {
    height: 4,
    borderRadius: 2,
    backgroundColor: "rgba(255,255,255,0.08)",
    overflow: "hidden",
  },
  runProgressFill: {
    height: "100%",
    backgroundColor: HOME.gold,
  },
  runProgressTxt: {
    color: HOME.inkSoft,
    fontSize: 10.5,
    fontWeight: "600",
    letterSpacing: 0.6,
    textAlign: "center",
  },
  runProgressFoot: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
  },
  abortBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.16)",
  },
  abortBtnTxt: {
    color: HOME.inkSoft,
    fontSize: 9.5,
    fontWeight: "700",
    letterSpacing: 0.8,
  },
  cancelBanner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 6,
    backgroundColor: "rgba(255,255,255,0.04)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.10)",
  },
  cancelBannerTxt: {
    color: HOME.inkSoft,
    fontSize: 12,
    fontWeight: "600",
    letterSpacing: 0.4,
  },

  fineprint: {
    color: HOME.inkMuted,
    fontSize: 10,
    lineHeight: 14,
    textAlign: "center",
    letterSpacing: 0.3,
    paddingHorizontal: 6,
  },
});

// Silence unused-import warnings until the host wires the
// future drag-rearrange + scrollable grid extension.
void ScrollView;
