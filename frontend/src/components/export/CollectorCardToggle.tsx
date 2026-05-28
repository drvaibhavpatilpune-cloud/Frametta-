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
 * P1 — Optional Editorial Metadata. When the card is ON, this row
 * exposes a quiet "EDIT METADATA · TAP TO COMPOSE" affordance on the
 * right edge. Tapping it opens the MetadataSheet for title / year /
 * edition / collection. The affordance never appears when the card
 * is off so the dock stays calm in the default state. A subtle dot
 * indicator next to the affordance fills when any metadata is set —
 * a quiet confirmation that an exhibition label is composed.
 */
type CollectorCardToggleProps = {
  preset: ExportPreset;
  value: boolean;
  onChange: (next: boolean) => void;
  /** P1 — opens the metadata editor sheet. Only invoked while value=true. */
  onEditMetadata?: () => void;
  /** P1 — true when at least one editorial field is non-empty. Drives
   *  the small dot indicator state next to the EDIT MEAT affordance. */
  hasMetadata?: boolean;
};

function CollectorCardToggle({
  preset,
  value,
  onChange,
  onEditMetadata,
  hasMetadata,
}: CollectorCardToggleProps) {
  return (
    <View style={[styles.cardToggleRow, { borderColor: preset.ink.border }]}>
      <TouchableOpacity
        onPress={() => {
          Haptics.selectionAsync().catch(() => {});
          onChange(!value);
        }}
        activeOpacity={0.85}
        style={styles.toggleHit}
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

      {/* P1 — EDIT METADATA affordance. Visible only when the card is
          on. Stays quiet (small caps, secondary ink). The dot fills
          when any editorial field is set. */}
      {value && onEditMetadata ? (
        <TouchableOpacity
          onPress={() => {
            Haptics.selectionAsync().catch(() => {});
            onEditMetadata();
          }}
          activeOpacity={0.7}
          hitSlop={6}
          style={styles.editMetaWrap}
          testID="export-edit-metadata"
        >
          <View
            style={[
              styles.editMetaDot,
              {
                borderColor: preset.ink.secondary,
                backgroundColor: hasMetadata
                  ? preset.ink.primary
                  : "transparent",
              },
            ]}
          />
          <Text
            style={[
              styles.editMetaLabel,
              { color: preset.ink.secondary },
            ]}
          >
            {hasMetadata ? "EDIT LABEL" : "ADD LABEL"}
          </Text>
        </TouchableOpacity>
      ) : null}
    </View>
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
  },
  toggleHit: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    flex: 1,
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
  editMetaWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingLeft: 12,
  },
  editMetaDot: {
    width: 7,
    height: 7,
    borderRadius: 7,
    borderWidth: 1,
  },
  editMetaLabel: {
    fontFamily: Fonts.body,
    fontSize: 10,
    letterSpacing: 1.8,
  },
});

export default memo(CollectorCardToggle);
