import React, { memo } from "react";
import { View, Text, StyleSheet, TouchableOpacity } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { Fonts } from "@/src/lib/theme";
import type { ExportPreset } from "@/src/lib/exportPresets";

/**
 * ExportHeader — top chrome of the export screen.
 *
 * Three-slot row: close button (left) → centred EXPORT / title (centre)
 * → resolution badge (right). All ink (text + border) colours are
 * driven by the active preset so the mood reads coherently from the
 * top of the screen through to the canvas.
 *
 * Extracted from /app/frontend/app/export.tsx during the export.tsx
 * modular cleanup. Pure architecture move — byte-identical rendering.
 */
type ExportHeaderProps = {
  preset: ExportPreset;
  frameName: string;
  sizeLabel: string;
  insetsTop: number;
  onClose: () => void;
};

function ExportHeader({
  preset,
  frameName,
  sizeLabel,
  insetsTop,
  onClose,
}: ExportHeaderProps) {
  return (
    <View
      style={[
        styles.header,
        {
          paddingTop: insetsTop + 10,
          backgroundColor: preset.chromeBg,
          borderBottomColor: preset.ink.border,
        },
      ]}
    >
      <TouchableOpacity
        onPress={onClose}
        style={styles.headerBtn}
        hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
        testID="export-close"
      >
        <Ionicons name="close" size={22} color={preset.ink.primary} />
      </TouchableOpacity>
      <View style={styles.headerCenter}>
        <Text style={[styles.headerLabel, { color: preset.ink.secondary }]}>
          EXPORT
        </Text>
        <Text
          style={[styles.headerTitle, { color: preset.ink.primary }]}
          numberOfLines={1}
        >
          {frameName} · {sizeLabel}
        </Text>
      </View>
      {/* Resolution badge — subtle premium tell */}
      <View style={styles.headerBtn}>
        <Text style={[styles.resBadge, { color: preset.ink.secondary }]}>HD</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerBtn: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  headerCenter: { alignItems: "center" },
  headerLabel: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 9,
    letterSpacing: 2.4,
  },
  headerTitle: {
    fontFamily: Fonts.display,
    fontSize: 17,
    marginTop: 2,
  },
  resBadge: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 10,
    letterSpacing: 1.8,
  },
});

export default memo(ExportHeader);
