import React, { memo } from "react";
import { View, Text, StyleSheet, TouchableOpacity, ScrollView } from "react-native";
import { Image } from "expo-image";
import * as Haptics from "expo-haptics";

import { Fonts } from "@/src/lib/theme";
import type { ExportPreset } from "@/src/lib/exportPresets";
import {
  INTERIOR_ENVIRONMENTS,
  type InteriorEnvironment,
} from "@/src/lib/interiorEnvironments";

/**
 * INTERIOR PICKER — Phase 1 horizontal selector for the four
 * curated environments. Visual language matches the existing
 * preset / aspect chips in the export dock: small thumbnail card
 * with a calm small-caps label and a thin underline on the active
 * selection. No pills, no colour, no decorative chrome.
 *
 * Each thumbnail is the backplate image itself (clipped) — so the
 * picker doubles as a recognisable preview of the environment at a
 * glance. Tap a thumbnail to swap the active environment; the
 * preview component above re-composites the user's frame onto the
 * new wall.
 */

type InteriorPickerProps = {
  preset: ExportPreset;
  activeId: string;
  onSelect: (env: InteriorEnvironment) => void;
};

function InteriorPickerImpl({ preset, activeId, onSelect }: InteriorPickerProps) {
  return (
    <View style={styles.outer}>
      <Text style={[styles.sectionLabel, { color: preset.ink.secondary }]}>
        ENVIRONMENT
      </Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.row}
        // Generous content padding so the first/last thumbs don't
        // bump the dock edges.
        style={styles.scroller}
      >
        {INTERIOR_ENVIRONMENTS.filter(
          // CATALOGUE QUALITY GATE — only environments that have
          // migrated to the Frame Replacement architecture
          // (i.e. carry a `frameReplacement` spec) appear in the
          // picker. Legacy synthesis environments remain in the
          // catalogue (and the renderer) but are intentionally not
          // selectable until they pass real-device review on the
          // new architecture. This keeps the user's pool restricted
          // to confirmed-strong interiors per the no-compromises
          // catalogue rule.
          (env) => Boolean(env.frameReplacement),
        ).map((env) => {
          const active = env.id === activeId;
          return (
            <TouchableOpacity
              key={env.id}
              onPress={() => {
                if (active) return;
                Haptics.selectionAsync().catch(() => {});
                onSelect(env);
              }}
              activeOpacity={0.85}
              style={styles.chip}
              testID={`interior-chip-${env.id}`}
            >
              <View
                style={[
                  styles.thumb,
                  active && {
                    borderColor: preset.ink.primary,
                    borderWidth: StyleSheet.hairlineWidth * 2.5,
                  },
                  !active && { borderColor: preset.ink.border },
                ]}
              >
                <Image
                  source={{ uri: env.imageUri }}
                  style={styles.thumbImage}
                  contentFit="cover"
                  cachePolicy="memory-disk"
                  transition={120}
                />
              </View>
              <Text
                style={[
                  styles.thumbLabel,
                  { color: active ? preset.ink.primary : preset.ink.secondary },
                ]}
                numberOfLines={1}
              >
                {env.name}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: {
    marginTop: 14,
  },
  sectionLabel: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 10,
    letterSpacing: 2.2,
    marginBottom: 10,
    paddingHorizontal: 12,
  },
  scroller: {
    // The horizontal scroll itself.
  },
  row: {
    paddingHorizontal: 12,
    gap: 14,
    paddingBottom: 4,
  },
  chip: {
    width: 84,
    alignItems: "center",
  },
  thumb: {
    width: 84,
    height: 60,
    borderRadius: 2,
    overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth,
  },
  thumbImage: {
    width: "100%",
    height: "100%",
  },
  thumbLabel: {
    marginTop: 6,
    fontFamily: Fonts.bodyMedium,
    fontSize: 9,
    letterSpacing: 1.2,
    textTransform: "uppercase",
    textAlign: "center",
  },
});

export default memo(InteriorPickerImpl);
