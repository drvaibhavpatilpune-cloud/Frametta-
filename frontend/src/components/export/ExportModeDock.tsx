import React, { memo } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from "react-native";
import * as Haptics from "expo-haptics";

import { Fonts } from "@/src/lib/theme";
import {
  EXPORT_PRESETS,
  type ExportPreset,
  type ExportPresetId,
} from "@/src/lib/exportPresets";

/**
 * ExportModeDock — horizontal 4-preset selector for presentation
 * environments (gallery-white / warm-paper / charcoal-studio /
 * collector-neutral). Each card carries a swatch + name + atmosphere
 * subtitle so choosing a mode feels like selecting a gallery, not
 * toggling a UI option.
 *
 * Fires a selection haptic on tap so the choice has tactile weight.
 *
 * Extracted from /app/frontend/app/export.tsx during the export.tsx
 * modular cleanup. Pure architecture move — byte-identical rendering.
 */
type ExportModeDockProps = {
  /** Currently-selected preset — drives chrome colours. */
  preset: ExportPreset;
  /** Currently-selected preset id — drives active-state styling. */
  presetId: ExportPresetId;
  /** Callback fired when the user picks a new preset. */
  onSelect: (id: ExportPresetId) => void;
};

function ExportModeDock({ preset, presetId, onSelect }: ExportModeDockProps) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.modeRow}
      style={styles.modeScroll}
    >
      {EXPORT_PRESETS.map((p) => {
        const active = p.id === presetId;
        return (
          <TouchableOpacity
            key={p.id}
            onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              onSelect(p.id);
            }}
            style={[
              styles.modeCard,
              {
                borderColor: active ? preset.ink.primary : preset.ink.border,
                backgroundColor: active ? preset.canvas : "transparent",
              },
            ]}
            testID={`export-mode-${p.id}`}
            activeOpacity={0.85}
          >
            <View
              style={[
                styles.modeSwatch,
                { backgroundColor: p.canvas, borderColor: preset.ink.border },
              ]}
            >
              {/* Miniature representation of a framed piece — a thin
                  inner rectangle that reads as "presentation" not "swatch". */}
              <View
                style={[
                  styles.modeSwatchInner,
                  { backgroundColor: p.tone === "dark" ? "#E8E2D6" : "#3A2E20" },
                ]}
              />
            </View>
            <Text style={[styles.modeName, { color: preset.ink.primary }]}>
              {p.name}
            </Text>
            <Text style={[styles.modeSubtitle, { color: preset.ink.secondary }]}>
              {p.subtitle}
            </Text>
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  modeScroll: { flexGrow: 0 },
  modeRow: {
    paddingHorizontal: 4,
    gap: 10,
    alignItems: "stretch",
  },
  modeCard: {
    width: 74,
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderWidth: 1,
    alignItems: "center",
    gap: 5,
  },
  modeSwatch: {
    width: 52,
    height: 30,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  // Tiny "framed piece" inside the swatch — gives the selector a clearly
  // presentational read instead of "color picker".
  modeSwatchInner: {
    width: 16,
    height: 11,
    opacity: 0.9,
  },
  modeName: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 10.5,
    textAlign: "center",
    letterSpacing: 0.4,
  },
  modeSubtitle: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 8,
    letterSpacing: 1.2,
    textAlign: "center",
    textTransform: "uppercase",
  },
});

export default memo(ExportModeDock);
