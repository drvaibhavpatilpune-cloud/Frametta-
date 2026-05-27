import React from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";

import { Fonts } from "@/src/lib/theme";
import type { ExportPreset } from "@/src/lib/exportPresets";

/**
 * CompareTogglePill — Phase E2 quiet two-segment selector.
 *
 * Flips the preview canvas between the framed presentation (After) and
 * the user's original photo (Before). Sits at the bottom-center of the
 * canvas. Designed to read as a viewer control, not as something that
 * mutates the export — the saved/shared output is always the framed
 * After composition regardless of the toggle state.
 *
 * Extracted from /app/frontend/app/export.tsx during the modular
 * cleanup. Visually identical to the previous inline implementation.
 */
type CompareTogglePillProps = {
  preset: ExportPreset;
  comparing: boolean;
  onToggle: () => void;
};

export default function CompareTogglePill({
  preset,
  comparing,
  onToggle,
}: CompareTogglePillProps) {
  return (
    <View pointerEvents="box-none" style={styles.comparePillWrap}>
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={onToggle}
        style={[
          styles.comparePill,
          {
            backgroundColor: preset.chromeBg,
            borderColor: preset.ink.border,
          },
        ]}
        testID="export-compare-toggle"
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      >
        <View
          style={[
            styles.compareSegment,
            comparing && { backgroundColor: preset.ink.primaryBtnBg },
          ]}
        >
          <Text
            style={[
              styles.compareSegmentTxt,
              { color: comparing ? preset.ink.onPrimaryBtn : preset.ink.secondary },
            ]}
          >
            BEFORE
          </Text>
        </View>
        <View
          style={[
            styles.compareSegment,
            !comparing && { backgroundColor: preset.ink.primaryBtnBg },
          ]}
        >
          <Text
            style={[
              styles.compareSegmentTxt,
              { color: !comparing ? preset.ink.onPrimaryBtn : preset.ink.secondary },
            ]}
          >
            AFTER
          </Text>
        </View>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  comparePillWrap: {
    position: "absolute",
    bottom: 14,
    left: 0,
    right: 0,
    alignItems: "center",
  },
  comparePill: {
    flexDirection: "row",
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 22,
    overflow: "hidden",
  },
  compareSegment: {
    paddingVertical: 7,
    paddingHorizontal: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  compareSegmentTxt: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 10,
    letterSpacing: 2,
  },
});
