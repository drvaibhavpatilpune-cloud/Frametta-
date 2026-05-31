import React, { memo } from "react";
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";

import { Fonts } from "@/src/lib/theme";
import type { ExportPreset } from "@/src/lib/exportPresets";

/**
 * SaveProjectAffordance — quiet editorial promotion from in-memory
 * session to persistent project, OR explicit re-save of a previously
 * saved project ("Update Project").
 *
 * TWO MODES:
 *   • "save"   — fresh promotion. Appears when the user has entered
 *     editorial metadata AND the current session is NOT yet a saved
 *     project (projectId undefined). Tap creates a new backend record.
 *
 *   • "update" — explicit re-save. Appears when the user has re-opened
 *     a previously saved project (projectId set). Tap PATCHes the
 *     stored record with the current curatorial intent (metadata,
 *     mat, presentation format, export environment).
 *
 * Both share the same hairline-bordered editorial visual language —
 * deliberately understated, never modal, never an oversized CTA.
 * The label and icon swap based on mode; the structure is identical.
 *
 * Visual contract:
 *   • full-row hairline-bordered button (matches CollectorCardToggle)
 *   • secondary-ink small caps label, body caption beneath
 *   • bookmark-outline (save) / refresh-outline (update)
 *   • non-modal — the tap does the work and updates state in place
 *
 * Loading state shows a tiny ActivityIndicator on the right edge so
 * the user knows the network round-trip is in flight; the row never
 * blocks the rest of the dock.
 *
 * After a successful "save" the parent flips mode to "update" (since
 * projectId is now set). After a successful "update" the affordance
 * stays mounted — the user can keep iterating and re-saving.
 */
export type SaveProjectAffordanceMode = "save" | "update";

type SaveProjectAffordanceProps = {
  preset: ExportPreset;
  busy: boolean;
  /** "save" → fresh promotion. "update" → re-save an existing project. */
  mode: SaveProjectAffordanceMode;
  /** P1 Phase 4 — when the previous attempt failed, the affordance
   *  swaps to a calm retry caption (the metadata is preserved locally
   *  for "save"; the saved record is intact for "update"). Reset by
   *  the parent when a retry is initiated. */
  errored?: boolean;
  onPress: () => void;
};

function SaveProjectAffordance({
  preset,
  busy,
  mode,
  errored,
  onPress,
}: SaveProjectAffordanceProps) {
  // ─── Caption + label ladder ──────────────────────────────────────
  //
  // The visual language remains identical across modes; only the
  // words and the icon change. The "update" caption emphasises the
  // archival-snapshot semantic: tapping refreshes the saved record
  // to reflect the current curatorial intent.
  let title: string;
  let caption: string;
  let iconName: "bookmark-outline" | "refresh-outline";

  if (errored) {
    title = mode === "update" ? "RETRY UPDATE" : "RETRY SAVE";
    caption = "Couldn't save right now · your work stays here · tap to retry";
    iconName = "refresh-outline";
  } else if (mode === "update") {
    title = "UPDATE PROJECT";
    // PHASE C MICRO-COPY — restrained explanatory line matching the
    // user-approved language pair ("Saves editable work" /
    // "Saves to Camera Roll"). Keeps the SAVE-vs-EXPORT mental
    // model clear without adding any new chrome.
    caption = "Updates editable work";
    iconName = "refresh-outline";
  } else {
    title = "SAVE PROJECT";
    caption = "Saves editable work";
    iconName = "bookmark-outline";
  }

  return (
    <TouchableOpacity
      onPress={() => {
        if (busy) return;
        Haptics.selectionAsync().catch(() => {});
        onPress();
      }}
      activeOpacity={0.85}
      style={[styles.row, { borderColor: preset.ink.border }]}
      testID={mode === "update" ? "export-update-project" : "export-save-project"}
    >
      <Ionicons
        name={iconName}
        size={14}
        color={preset.ink.secondary}
        style={{ marginRight: 10 }}
      />
      <View style={styles.labelStack}>
        <Text style={[styles.title, { color: preset.ink.primary }]}>
          {title}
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
