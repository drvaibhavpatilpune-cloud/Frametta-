import React, { memo } from "react";
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";

import { Fonts } from "@/src/lib/theme";
import type { ExportPreset } from "@/src/lib/exportPresets";

/**
 * SaveProjectAffordance — quiet editorial promotion from in-memory
 * session to persistent project.
 *
 * Appears in the export dock ONLY when:
 *   • the user has entered editorial metadata
 *   • the current session is NOT yet a saved project (projectId is
 *     undefined)
 *
 * Once the user explicitly taps it, the in-memory composition is
 * promoted into a backend-backed Project record with all current
 * metadata attached. From that point forward, every metadata edit
 * persists via PATCH against the project (not the local last-used
 * slot), and the project is reachable from the gallery.
 *
 * Visual language — deliberately understated:
 *   • full-row hairline-bordered button (matches CollectorCardToggle)
 *   • no chevron or pill-styled call-to-action
 *   • secondary-ink small caps label
 *   • bookmark icon (intentional ownership symbol)
 *   • non-modal — the tap simply does the work and updates state
 *
 * Loading state shows a tiny ActivityIndicator on the right edge so
 * the user knows the network round-trip is in flight; the row never
 * blocks the rest of the dock.
 *
 * After save succeeds, this affordance unmounts (parent stops passing
 * projectId === undefined) and the dock returns to its quiet state.
 */
type SaveProjectAffordanceProps = {
  preset: ExportPreset;
  busy: boolean;
  /** P1 Phase 4 — when the previous save attempt failed, the affordance
   *  swaps to a calm retry caption (the metadata is preserved locally).
   *  Reset by the parent when a retry is initiated. */
  errored?: boolean;
  onPress: () => void;
};

function SaveProjectAffordance({ preset, busy, errored, onPress }: SaveProjectAffordanceProps) {
  // Caption swap — three states:
  //   • idle    → "Keep this composition · metadata persists across sessions"
  //   • busy    → keep idle caption; ActivityIndicator shows progress
  //   • errored → calm retry message ("Couldn't save right now · your
  //               metadata stays here · tap to retry"). No red theatrics.
  const caption = errored
    ? "Couldn't save right now · your metadata stays here · tap to retry"
    : "Keep this composition · metadata persists across sessions";

  return (
    <TouchableOpacity
      onPress={() => {
        if (busy) return;
        Haptics.selectionAsync().catch(() => {});
        onPress();
      }}
      activeOpacity={0.85}
      style={[styles.row, { borderColor: preset.ink.border }]}
      testID="export-save-project"
    >
      <Ionicons
        name={errored ? "refresh-outline" : "bookmark-outline"}
        size={14}
        color={preset.ink.secondary}
        style={{ marginRight: 10 }}
      />
      <View style={styles.labelStack}>
        <Text style={[styles.title, { color: preset.ink.primary }]}>
          {errored ? "RETRY SAVE" : "SAVE PROJECT"}
        </Text>
        <Text style={[styles.caption, { color: preset.ink.secondary }]}>
          {caption}
        </Text>
      </View>
      {busy ? (
        <ActivityIndicator size="small" color={preset.ink.secondary} />
      ) : null}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 9,
    paddingHorizontal: 12,
    marginTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  labelStack: {
    flex: 1,
    flexDirection: "column",
    gap: 2,
  },
  title: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 11,
    letterSpacing: 2,
  },
  caption: {
    fontFamily: Fonts.body,
    fontSize: 10,
    letterSpacing: 0.3,
    opacity: 0.85,
  },
});

export default memo(SaveProjectAffordance);
