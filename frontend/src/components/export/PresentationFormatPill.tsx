import React from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";

import { Fonts } from "@/src/lib/theme";
import type { ExportPreset } from "@/src/lib/exportPresets";
import type { PresentationFormat } from "@/src/lib/diptychLayout";

/**
 * PresentationFormatPill — Phase I-1 Diptych Foundation.
 *
 * A restrained two-segment selector for the export presentation format.
 * Sits just below the BEFORE/AFTER compare pill (and above the
 * SHARE-ASPECT pill) so the user reads the controls top-to-bottom as:
 *
 *   • BEFORE / AFTER     — "how do I see it now?"  (preview-only)
 *   • SINGLE / DIPTYCH   — "what am I exporting?"   (composition)
 *   • SQUARE / PORTRAIT / LANDSCAPE — "for what platform?" (canvas)
 *
 * Visual language MATCHES ShareAspectPill: same chromeBg, same hairline
 * border, same primary-btn highlight on the active segment, same
 * tactile micro-tool feel. The pill reads as a quiet pre-share choice,
 * never as a feature-panel banner.
 *
 * MVP scope: SINGLE | DIPTYCH only. Future iterations will add LINEUP
 * / PORTFOLIO / COLLECTOR-BOARD segments as the multi-piece pipeline
 * matures. The pill's existing API stays additive — only new segments
 * get appended.
 */
type PresentationFormatPillProps = {
  preset: ExportPreset;
  value: PresentationFormat;
  onChange: (next: PresentationFormat) => void;
};

type Segment = { id: PresentationFormat; label: string };
const SEGMENTS: ReadonlyArray<Segment> = [
  { id: "single",  label: "SINGLE" },
  { id: "diptych", label: "DIPTYCH" },
];

export default function PresentationFormatPill({
  preset,
  value,
  onChange,
}: PresentationFormatPillProps) {
  return (
    <View pointerEvents="box-none" style={styles.wrap}>
      <View
        style={[
          styles.pill,
          { backgroundColor: preset.chromeBg, borderColor: preset.ink.border },
        ]}
        testID="export-presentation-format-pill"
      >
        {SEGMENTS.map((seg) => {
          const active = value === seg.id;
          return (
            <TouchableOpacity
              key={seg.id}
              activeOpacity={0.85}
              onPress={() => onChange(seg.id)}
              accessibilityLabel={`Presentation format ${seg.label.toLowerCase()}`}
              testID={`export-presentation-format-${seg.id}`}
              hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
              style={[
                styles.segment,
                active && { backgroundColor: preset.ink.primaryBtnBg },
              ]}
            >
              <Text
                style={[
                  styles.segmentTxt,
                  { color: active ? preset.ink.onPrimaryBtn : preset.ink.secondary },
                ]}
              >
                {seg.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: "center", marginTop: 6, marginBottom: 4 },
  pill: {
    flexDirection: "row",
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 22,
    overflow: "hidden",
  },
  segment: {
    paddingVertical: 7,
    paddingHorizontal: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  segmentTxt: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 9.5,
    letterSpacing: 2,
  },
});
