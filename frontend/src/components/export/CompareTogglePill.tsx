import React from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";

import { Fonts } from "@/src/lib/theme";
import type { ExportPreset } from "@/src/lib/exportPresets";

/**
 * CompareTogglePill — Phase E2 quiet two-segment selector.
 *
 * STABILIZATION PASS (Option A) — converted from a single TouchableOpacity
 * wrap (which behaved as a TOGGLE, oscillating state on every tap and
 * causing the "tap BEFORE then BEFORE returns to AFTER" confusion) into
 * a TRUE segmented control: each label is its own TouchableOpacity that
 * SETS state to the named segment. Tapping the currently-selected
 * segment is now idempotent (no flip, no haptic, no animation) — the
 * standard iOS segmented-control contract.
 *
 * Flips the preview canvas between the framed presentation (After) and
 * the user's original photo (Before). Sits at the bottom-center of the
 * canvas. Designed to read as a viewer control, not as something that
 * mutates the export — the saved/shared output is always the framed
 * After composition regardless of the toggle state.
 *
 * Visual language is byte-identical to the previous build: hairline-
 * bordered pill, two side-by-side segments, the active one filled with
 * preset.ink.primaryBtnBg + onPrimaryBtn ink. Only the tap routing
 * changed.
 */
type CompareTogglePillProps = {
  preset: ExportPreset;
  comparing: boolean;
  /** Selects BEFORE (sets comparing=true). Tapping while in BEFORE is a no-op. */
  onSelectBefore: () => void;
  /** Selects AFTER (sets comparing=false). Tapping while in AFTER is a no-op. */
  onSelectAfter: () => void;
};

export default function CompareTogglePill({
  preset,
  comparing,
  onSelectBefore,
  onSelectAfter,
}: CompareTogglePillProps) {
  return (
    <View pointerEvents="box-none" style={styles.comparePillWrap}>
      <View
        style={[
          styles.comparePill,
          {
            backgroundColor: preset.chromeBg,
            borderColor: preset.ink.border,
          },
        ]}
      >
        {/* BEFORE segment — sets state to comparing=true. Independent
            TouchableOpacity so tapping while already in BEFORE is a
            true no-op (idempotent select), not a toggle that flips
            back to AFTER as the previous build did. */}
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={onSelectBefore}
          style={[
            styles.compareSegment,
            comparing && { backgroundColor: preset.ink.primaryBtnBg },
          ]}
          testID="export-compare-before"
          accessibilityRole="button"
          accessibilityState={{ selected: comparing }}
          accessibilityLabel="Show original photo"
          hitSlop={{ top: 8, bottom: 8, left: 4, right: 2 }}
        >
          <Text
            style={[
              styles.compareSegmentTxt,
              { color: comparing ? preset.ink.onPrimaryBtn : preset.ink.secondary },
            ]}
          >
            BEFORE
          </Text>
        </TouchableOpacity>

        {/* AFTER segment — sets state to comparing=false. */}
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={onSelectAfter}
          style={[
            styles.compareSegment,
            !comparing && { backgroundColor: preset.ink.primaryBtnBg },
          ]}
          testID="export-compare-after"
          accessibilityRole="button"
          accessibilityState={{ selected: !comparing }}
          accessibilityLabel="Show framed presentation"
          hitSlop={{ top: 8, bottom: 8, left: 2, right: 4 }}
        >
          <Text
            style={[
              styles.compareSegmentTxt,
              { color: !comparing ? preset.ink.onPrimaryBtn : preset.ink.secondary },
            ]}
          >
            AFTER
          </Text>
        </TouchableOpacity>
      </View>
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
