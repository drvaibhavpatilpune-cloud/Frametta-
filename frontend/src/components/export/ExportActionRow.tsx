import React, { memo } from "react";
import { View, Text, StyleSheet, ActivityIndicator } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { Fonts } from "@/src/lib/theme";
import TactileButton from "@/src/components/TactileButton";
import type { ExportPreset } from "@/src/lib/exportPresets";

/**
 * ExportActionRow — the Share + Save CTAs at the bottom of the dock.
 *
 * The SAVE button is the primary action (filled, ~1.4× width) and the
 * SHARE button is the secondary action (outlined). Both honour the
 * preset's ink palette so the row reads coherently against any of the
 * 4 chrome backgrounds. Each button disables itself AND the other when
 * either operation is in flight, preventing double-capture races.
 *
 * Haptics are intentionally NOT fired here — the parent's saveToPhotos
 * and share handlers fire their own tactile pulses so the rhythm of
 * the operation (tap → busy overlay fade → completion) stays under
 * the parent's control.
 *
 * Extracted from /app/frontend/app/export.tsx during the export.tsx
 * modular cleanup. Pure architecture move — byte-identical rendering.
 */
type ExportActionRowProps = {
  preset: ExportPreset;
  sharing: boolean;
  saving: boolean;
  onShare: () => void;
  onSave: () => void;
};

function ExportActionRow({
  preset,
  sharing,
  saving,
  onShare,
  onSave,
}: ExportActionRowProps) {
  const disabled = sharing || saving;
  return (
    <View>
      <View style={styles.actionRow}>
        <TactileButton
          onPress={onShare}
          disabled={disabled}
          disableFeedback={disabled}
          haptic={false /* the parent share() handler fires its own light haptic */}
          style={[
            styles.actionBtn,
            styles.actionSecondary,
            { borderColor: preset.ink.border },
            disabled && styles.actionBtnDisabled,
          ]}
          testID="export-share"
        >
          <View style={styles.actionBtnInner}>
            {sharing ? (
              <ActivityIndicator color={preset.ink.primary} size="small" />
            ) : (
              <>
                <Ionicons name="share-outline" size={16} color={preset.ink.primary} />
                <Text style={[styles.actionSecondaryTxt, { color: preset.ink.primary }]}>
                  SHARE
                </Text>
              </>
            )}
          </View>
        </TactileButton>
        <TactileButton
          onPress={onSave}
          disabled={disabled}
          disableFeedback={disabled}
          haptic={false /* the parent saveToPhotos() handler fires its own light haptic */}
          style={[
            styles.actionBtn,
            styles.actionPrimary,
            { backgroundColor: preset.ink.primaryBtnBg },
            disabled && styles.actionBtnDisabled,
          ]}
          testID="export-save"
        >
          <View style={styles.actionBtnInner}>
            {saving ? (
              <ActivityIndicator color={preset.ink.onPrimaryBtn} size="small" />
            ) : (
              <>
                <Ionicons name="download-outline" size={16} color={preset.ink.onPrimaryBtn} />
                <Text style={[styles.actionPrimaryTxt, { color: preset.ink.onPrimaryBtn }]}>
                  SAVE TO PHOTOS
                </Text>
              </>
            )}
          </View>
        </TactileButton>
      </View>

      {/* PHASE C MICRO-COPY — a single restrained line beneath the
          action row pairs with the SAVE PROJECT affordance's
          "Saves editable work" caption above the dock. Both lines
          use the same small + secondary type so the user reads
          them as a quiet legend, not as additional UI chrome.
          Column widths mirror the button flex ratios (1 : 1.4) so
          each caption lives under its corresponding button without
          any borders, icons, or cards. */}
      <View style={styles.captionRow} pointerEvents="none">
        <View style={styles.captionLeft} />
        <Text
          style={[styles.captionRight, { color: preset.ink.secondary }]}
          numberOfLines={1}
        >
          Saves to Camera Roll
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  actionRow: {
    flexDirection: "row",
    gap: 10,
    paddingTop: 10,
  },
  actionBtn: {
    flex: 1,
    paddingVertical: 13,
  },
  actionBtnInner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  actionBtnDisabled: { opacity: 0.55 },
  actionPrimary: { flex: 1.4 },
  actionPrimaryTxt: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 11,
    letterSpacing: 2,
  },
  actionSecondary: {
    backgroundColor: "transparent",
    borderWidth: 1,
  },
  actionSecondaryTxt: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 11,
    letterSpacing: 2,
  },
  // PHASE C MICRO-COPY — restrained caption row beneath the buttons.
  // Mirrors the SHARE / SAVE column ratios (1 : 1.4) so the caption
  // text lines up under SAVE TO PHOTOS. Caption itself is small,
  // secondary, no chrome — just one line of explanatory text.
  captionRow: {
    flexDirection: "row",
    paddingTop: 5,
    paddingHorizontal: 2,
  },
  captionLeft: {
    flex: 1, // matches actionSecondary (SHARE) flex
  },
  captionRight: {
    flex: 1.4, // matches actionPrimary (SAVE TO PHOTOS) flex
    fontFamily: Fonts.body,
    fontSize: 10,
    letterSpacing: 0.3,
    textAlign: "center",
    opacity: 0.78,
  },
});

export default memo(ExportActionRow);
