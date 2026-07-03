/**
 * ExportPanel — sprint 2026-06-22-ii extraction.
 *
 * Houses the "Share to Socials" CTA, the Browse-Templates escape,
 * the dev-only watermark preview pill, the BatchModeTray (rendered
 * when `mode === 'batch'`), and the bottom dev-note. All side-effects
 * remain owned by the parent screen — this component is render-only.
 */
import React from "react";
import {
  View,
  Text,
  TouchableOpacity,
  ActivityIndicator,
  StyleSheet,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";

import BatchModeTray from "@/src/components/templated/BatchModeTray";
import { HOME, commonPanelStyles } from "./panelStyles";

// Re-typed locally to avoid pulling the full hook into props. Matches
// the shape returned by `useBatchUpload`.
export interface BatchHandle {
  assets: unknown[];
  remainingSlots: number;
  isProcessing: boolean;
  isFull: boolean;
  summary: { success: number; failed: number };
  pickArtworks: () => Promise<unknown>;
  removeAsset: (id: string) => void;
  updateAsset: (id: string, patch: unknown) => void;
  clearAll: () => void;
}

export interface ExportPanelProps {
  /** True while the parent's share captureRef call is in-flight. */
  sharing: boolean;
  onShare: () => void;
  /** Sprint 2026-07-03 — print-ready PDF handler + in-flight flag. */
  exportingPdf: boolean;
  onExportPdf: () => void;
  /** Navigate to template browser. */
  onSwapTemplate: () => void;
  /** Dev-only watermark preview toggle (visible only in __DEV__). */
  watermarkDevPreview: boolean;
  onToggleWatermarkPreview: () => void;
  /** Studio mode — batch tray is only rendered for `batch`. */
  mode: "single" | "batch";
  /** Pre-bound batch state from `useBatchUpload`. */
  batch: BatchHandle;
  /** Pre-bound batch render handler from the parent. */
  onRenderBatch: () => Promise<void> | void;
  /** True while the batch render pipeline is iterating. */
  isBatchRendering: boolean;
  /** Optional root testID override. Default "export-panel". */
  testID?: string;
}

const ExportPanel: React.FC<ExportPanelProps> = ({
  sharing,
  onShare,
  exportingPdf,
  onExportPdf,
  onSwapTemplate,
  watermarkDevPreview,
  onToggleWatermarkPreview,
  mode,
  batch,
  onRenderBatch,
  isBatchRendering,
  testID = "export-panel",
}) => {
  return (
    <View style={commonPanelStyles.panel} testID={testID}>
      <Text style={commonPanelStyles.panelLabel}>EXPORT &amp; SHARE</Text>

      <TouchableOpacity
        style={[styles.shareBtn, sharing ? { opacity: 0.65 } : null]}
        onPress={onShare}
        activeOpacity={0.85}
        disabled={sharing}
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        testID="template-share-button"
      >
        {sharing ? (
          <ActivityIndicator size="small" color={HOME.bg} />
        ) : (
          <Ionicons name="share-social" size={18} color={HOME.bg} />
        )}
        <Text style={styles.shareBtnTxt}>
          {sharing ? "Capturing…" : "Share to Socials"}
        </Text>
      </TouchableOpacity>

      {/* Sprint 2026-07-03 — Print-ready PDF spec sheet button.
          Secondary action ranked BELOW the primary social share so the
          social flow (the mainstream use case) stays visually dominant.
          Route: `POST /api/export/pdf` returns a letter-sized 300-DPI
          spec sheet the customer hands directly to a framing shop. */}
      <TouchableOpacity
        style={[styles.pdfBtn, exportingPdf ? { opacity: 0.65 } : null]}
        onPress={onExportPdf}
        activeOpacity={0.85}
        disabled={exportingPdf}
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        testID="template-pdf-button"
      >
        {exportingPdf ? (
          <ActivityIndicator size="small" color={HOME.gold} />
        ) : (
          <Ionicons name="document-text-outline" size={18} color={HOME.gold} />
        )}
        <Text style={styles.pdfBtnTxt}>
          {exportingPdf ? "Generating PDF…" : "Save as PDF (Print-Ready)"}
        </Text>
      </TouchableOpacity>

      <TouchableOpacity
        style={styles.secondaryBtn}
        onPress={onSwapTemplate}
        activeOpacity={0.85}
        testID="template-swap-template"
      >
        <Ionicons name="grid-outline" size={16} color={HOME.gold} />
        <Text style={styles.secondaryBtnTxt}>Browse Templates</Text>
      </TouchableOpacity>

      {__DEV__ ? (
        <TouchableOpacity
          onPress={() => {
            Haptics.selectionAsync().catch(() => {});
            onToggleWatermarkPreview();
          }}
          style={[
            styles.watermarkDevPill,
            watermarkDevPreview ? styles.watermarkDevPillActive : null,
          ]}
          activeOpacity={0.85}
          testID="watermark-dev-preview-toggle"
        >
          <Ionicons
            name={watermarkDevPreview ? "eye" : "eye-off-outline"}
            size={11}
            color={watermarkDevPreview ? HOME.gold : HOME.inkSoft}
          />
          <Text
            style={[
              styles.watermarkDevPillTxt,
              watermarkDevPreview ? styles.watermarkDevPillTxtActive : null,
            ]}
          >
            {watermarkDevPreview ? "WATERMARK ON (DEV)" : "WATERMARK PREVIEW"}
          </Text>
        </TouchableOpacity>
      ) : null}

      {mode === "batch" ? (
        <BatchModeTray
          assets={batch.assets as never}
          remainingSlots={batch.remainingSlots}
          isProcessing={batch.isProcessing}
          isFull={batch.isFull}
          successCount={batch.summary.success}
          failedCount={batch.summary.failed}
          onPickArtworks={async () => {
            await batch.pickArtworks();
          }}
          onRemoveAsset={batch.removeAsset}
          onClearAll={batch.clearAll}
          onRenderBatch={async () => {
            await onRenderBatch();
          }}
          isRendering={isBatchRendering}
        />
      ) : null}

      <View style={styles.devNote}>
        <Ionicons name="flask-outline" size={14} color={HOME.gold} />
        <Text style={styles.devNoteTxt}>
          Beta · templated-canvas-v1 — Skia-driven perspective warp,
          baked watermark, ZIP-batch export ready.
        </Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  shareBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    paddingVertical: 14,
    borderRadius: 10,
    backgroundColor: HOME.gold,
    minHeight: 48,
    // Sprint 2026-06-23-x — Unified `boxShadow` migration.
    // Replaces the legacy iOS `shadowColor/Opacity/Radius/Offset`
    // quadruplet AND the Android `elevation: 6` with a single
    // cross-platform CSS-style string (RN ≥ 0.76). Format:
    //   "<offsetX> <offsetY> <blurRadius> <spreadRadius> <color>"
    // Gold = HOME.gold (#C4A265) at 40 % α — a soft halo glow that
    // makes the primary "Share Mockup" CTA pop on dark backgrounds.
    // Centralising on `boxShadow` silences the RN deprecation
    // warnings, keeps Android visually faithful to the design
    // (gold halo rather than a flat grey elevation drop), and
    // shaves a Platform.select tree out of the style compile.
    boxShadow: "0px 0px 10px 0px rgba(196,162,101,0.40)",
  },
  shareBtnTxt: {
    color: HOME.bg,
    fontSize: 14,
    fontWeight: "700",
    letterSpacing: 1,
    textTransform: "uppercase",
  },
  // Sprint 2026-07-03 — outlined gold secondary style differentiates
  //   the PDF spec-sheet action from the primary social share (solid
  //   gold) above. Same footprint / min height so the two buttons
  //   read as a paired export cluster.
  pdfBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 14,
    borderRadius: 8,
    backgroundColor: "transparent",
    borderWidth: 1.5,
    borderColor: HOME.gold,
    minHeight: 48,
    marginTop: 4,
  },
  pdfBtnTxt: {
    color: HOME.gold,
    fontSize: 13.5,
    fontWeight: "700",
    letterSpacing: 1,
    textTransform: "uppercase",
  },
  secondaryBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 14,
    borderRadius: 8,
    backgroundColor: "transparent",
    borderWidth: 1,
    borderColor: HOME.gold,
    minHeight: 48,
  },
  secondaryBtnTxt: {
    color: HOME.gold,
    fontWeight: "700",
    fontSize: 14,
    letterSpacing: 1.1,
    textTransform: "uppercase",
  },
  watermarkDevPill: {
    alignSelf: "flex-end",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: HOME.borderHairline,
    backgroundColor: HOME.bg,
    marginTop: 10,
  },
  watermarkDevPillActive: {
    borderColor: HOME.gold,
    backgroundColor: "rgba(212,175,55,0.12)",
  },
  watermarkDevPillTxt: {
    color: HOME.inkSoft,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 1.0,
  },
  watermarkDevPillTxtActive: {
    color: HOME.gold,
  },
  devNote: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    padding: 12,
    borderRadius: 6,
    backgroundColor: "rgba(212,175,55,0.06)",
    borderWidth: 1,
    borderColor: "rgba(212,175,55,0.18)",
  },
  devNoteTxt: {
    flex: 1,
    color: HOME.inkMuted,
    fontSize: 12,
    lineHeight: 16,
  },
});

export default ExportPanel;
