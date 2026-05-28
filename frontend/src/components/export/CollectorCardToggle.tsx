import React, { memo } from "react";
import { View, Text, StyleSheet, TouchableOpacity } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";

import { Fonts } from "@/src/lib/theme";
import type { ExportPreset } from "@/src/lib/exportPresets";

/**
 * CollectorCardToggle — quiet checkbox row that appears above the
 * action buttons. Unlike the Before/After comparison toggle (preview-
 * only), this DOES change the exported file: a small gallery placard
 * with the frame archetype, material, and print size is included
 * beside the artwork.
 *
 * Fires a selection haptic on toggle so the user feels the choice.
 *
 * Extracted from /app/frontend/app/export.tsx during the export.tsx
 * modular cleanup. Pure architecture move — byte-identical rendering.
 */
type CollectorCardToggleProps = {
  preset: ExportPreset;
  value: boolean;
  onChange: (next: boolean) => void;
};

function CollectorCardToggle({ preset, value, onChange }: CollectorCardToggleProps) {
  return (
    <TouchableOpacity
      onPress={() => {
        Haptics.selectionAsync().catch(() => {});
        onChange(!value);
      }}
      activeOpacity={0.85}
      style={[styles.cardToggleRow, { borderColor: preset.ink.border }]}
      testID="export-collector-toggle"
    >
      <View
        style={[
          styles.cardToggleCheckbox,
          {
            borderColor: value ? preset.ink.primary : preset.ink.border,
            backgroundColor: value ? preset.ink.primary : "transparent",
          },
        ]}
      >
        {value ? (
          <Ionicons name="checkmark" size={11} color={preset.ink.onPrimaryBtn} />
        ) : null}
      </View>
      <View style={styles.cardToggleLabels}>
        <Text style={[styles.cardToggleTitle, { color: preset.ink.primary }]}>
          COLLECTOR CARD
        </Text>
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  cardToggleRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 9,
    paddingHorizontal: 12,
    marginTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  cardToggleCheckbox: {
    width: 18,
    height: 18,
    borderWidth: 1.4,
    alignItems: "center",
    justifyContent: "center",
  },
  cardToggleLabels: {
    flex: 1,
    flexDirection: "column",
    gap: 2,
  },
  cardToggleTitle: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 11,
    letterSpacing: 2,
  },
});

export default memo(CollectorCardToggle);
