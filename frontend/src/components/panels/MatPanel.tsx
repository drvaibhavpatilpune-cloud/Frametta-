/**
 * MatPanel — sprint 2026-06-22-ii extraction.
 *
 * Houses the mat-board colour selector + mat-width preset row that
 * used to live inline inside `template-canvas.tsx`. The colour catalogue
 * (`MAT_OPTIONS`) and its row-type (`MatOption`) are exported because
 * the parent screen still needs `selectedMat.color` to feed the Skia
 * canvas via `matColorOverride` / `noMat`.
 */
import React, { useMemo } from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";

import {
  type MatSizePreset,
  MAT_SIZE_PRESETS_VISIBLE,
  MAT_SIZE_SHORT,
  MAT_SIZE_LABELS,
} from "@/src/lib/matSizing";
import { MAT_COLORS } from "@/src/constants/theme";
import { HOME, commonPanelStyles } from "./panelStyles";
import { Spacing, Type, ControlSize } from "@/src/lib/theme";

export type MatOption = {
  /** Stable id used for selection state. */
  id: string;
  /** UI-facing label rendered in the chip. */
  label: string;
  /** Hex colour fed into the Skia mat backdrop. `null` = no-mat. */
  color: string | null;
};

export const MAT_OPTIONS: MatOption[] = [
  { id: "bright-white", label: "Bright White", color: MAT_COLORS.BRIGHT_WHITE },
  { id: "warm-cream", label: "Warm Cream", color: MAT_COLORS.WARM_CREAM },
  { id: "gallery-gray", label: "Gallery Gray", color: MAT_COLORS.GALLERY_GRAY },
  { id: "no-mat", label: "No Mat", color: null },
];

/** Resolve a MatOption by id with a safe fallback to Cream. */
export const resolveMatOption = (id: string): MatOption =>
  MAT_OPTIONS.find((m) => m.id === id) ?? MAT_OPTIONS[1];

export interface MatPanelProps {
  selectedMatId: string;
  onSelectMat: (id: string) => void;
  matSize: MatSizePreset;
  onSelectMatSize: (size: MatSizePreset) => void;
  /** Optional root testID override. Default "mockup-mat-selector". */
  testID?: string;
}

const MatPanel: React.FC<MatPanelProps> = ({
  selectedMatId,
  onSelectMat,
  matSize,
  onSelectMatSize,
  testID = "mockup-mat-selector",
}) => {
  const selectedMat = useMemo(
    () => resolveMatOption(selectedMatId),
    [selectedMatId],
  );
  const isNoMat = selectedMat.color === null;

  return (
    <View style={commonPanelStyles.panel} testID={testID}>
      <Text style={commonPanelStyles.panelLabel}>
        MAT BOARD · {selectedMat.label}
      </Text>

      {/* Mat colour chips ---------------------------------------- */}
      <View style={styles.selectorRow}>
        {MAT_OPTIONS.map((m) => {
          const active = selectedMatId === m.id;
          const noMat = m.color === null;
          return (
            <TouchableOpacity
              key={m.id}
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                onSelectMat(m.id);
              }}
              activeOpacity={0.85}
              style={[styles.chip, active ? styles.chipActive : null]}
              testID={`mockup-mat-chip-${m.id}`}
            >
              <View
                style={[
                  styles.swatch,
                  noMat ? styles.swatchNoMat : { backgroundColor: m.color! },
                ]}
              >
                {noMat ? (
                  <Ionicons name="close" size={14} color="#666" />
                ) : null}
              </View>
              <Text
                style={[
                  styles.chipTxt,
                  active ? styles.chipTxtActive : null,
                ]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.82}
              >
                {m.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Mat width row -------------------------------------------- */}
      <View style={styles.sizeRow} testID="mockup-mat-size-row">
        <Text style={styles.sizeKicker}>WIDTH</Text>
        {MAT_SIZE_PRESETS_VISIBLE.map((sz) => {
          const active = matSize === sz && !isNoMat;
          return (
            <TouchableOpacity
              key={sz}
              onPress={() => {
                if (isNoMat) return;
                Haptics.selectionAsync().catch(() => {});
                onSelectMatSize(sz);
              }}
              disabled={isNoMat}
              activeOpacity={0.85}
              style={[
                styles.sizeChip,
                active ? styles.sizeChipActive : null,
                isNoMat ? styles.sizeChipDisabled : null,
              ]}
              testID={`mockup-mat-size-chip-${sz}`}
              accessibilityLabel={`Set mat width to ${MAT_SIZE_LABELS[sz]}`}
            >
              <Text
                style={[
                  styles.sizeChipTxt,
                  active ? styles.sizeChipTxtActive : null,
                  isNoMat ? styles.sizeChipTxtDisabled : null,
                ]}
              >
                {MAT_SIZE_SHORT[sz]}
              </Text>
            </TouchableOpacity>
          );
        })}
        {isNoMat ? (
          <Text style={styles.sizeFootnote}>Edge-to-edge — width n/a</Text>
        ) : null}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  selectorRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Spacing.sm,
  },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    paddingHorizontal: Spacing.sm + 4,
    paddingVertical: Spacing.sm,
    borderRadius: ControlSize.radiusPill,
    backgroundColor: "transparent",
    borderWidth: 1,
    borderColor: HOME.borderHairline,
    minHeight: ControlSize.chipStandard,
  },
  chipActive: {
    borderColor: HOME.gold,
    backgroundColor: HOME.goldSoft,
  },
  swatch: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.22)",
    alignItems: "center",
    justifyContent: "center",
  },
  swatchNoMat: {
    backgroundColor: "rgba(255,255,255,0.06)",
    borderStyle: "dashed",
    borderColor: "rgba(255,255,255,0.35)",
  },
  chipTxt: {
    ...Type.chipLabel,
    color: HOME.inkSoft,
  },
  chipTxtActive: {
    color: HOME.ink,
  },
  sizeRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: Spacing.sm,
    marginTop: Spacing.sm,
    paddingTop: Spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: HOME.borderHairline,
  },
  sizeKicker: {
    ...Type.sectionKicker,
    color: HOME.gold,
    marginRight: 2,
  },
  sizeChip: {
    paddingHorizontal: Spacing.md - 2,
    paddingVertical: Spacing.sm,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: HOME.borderHairline,
    minWidth: 48,
    minHeight: ControlSize.chipStandard,
    alignItems: "center",
    justifyContent: "center",
  },
  sizeChipActive: {
    borderColor: HOME.gold,
    backgroundColor: HOME.goldSoft,
  },
  sizeChipDisabled: { opacity: 0.4 },
  sizeChipTxt: {
    ...Type.chipLabel,
    color: HOME.inkSoft,
    fontVariant: ["tabular-nums"],
  },
  sizeChipTxtActive: { color: HOME.gold, fontWeight: "700" },
  sizeChipTxtDisabled: { color: HOME.inkMuted },
  sizeFootnote: {
    ...Type.caption,
    color: HOME.inkMuted,
    fontStyle: "italic",
    marginLeft: Spacing.xs + 2,
  },
});

export default MatPanel;
