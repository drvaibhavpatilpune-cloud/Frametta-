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
  Platform,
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
    ...Platform.select({
      ios: {
        shadowColor: HOME.gold,
        shadowOpacity: 0.4,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: 0 },
      },
      android: { elevation: 6 },
      default: {},
    }),
  },
  shareBtnTxt: {
    color: HOME.bg,
    fontSize: 14,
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
