import React from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";

import { Fonts } from "@/src/lib/theme";
import type { ExportPreset, ShareAspect } from "@/src/lib/exportPresets";

/**
 * ShareAspectPill — Phase F3 P0-3 fix.
 *
 * A quiet three-segment selector for the export canvas aspect ratio.
 * Sits below the BEFORE/AFTER compare pill, above the bottom action
 * bar. Designed to read as a calm pre-share choice — not as a noisy
 * feature selector.
 *
 *   SQ        : 1080 × 1080 (1:1) — universal-safe. Survives every
 *               platform crop. WhatsApp profile previews, IG grid
 *               thumbnails, link-card previews.
 *   PORTRAIT  : 1080 × 1350 (4:5) — the original FrameCraft default.
 *               IG portrait feed, IG Story (top-cropped), WhatsApp
 *               chat preview, iMessage, Telegram.
 *   LANDSCAPE : 1620 × 850  (1.91:1) — Twitter/X & Facebook link card
 *               aspect. Survives their landscape thumbnailing without
 *               losing the artwork's vertical extent.
 *
 * Visual language matches CompareTogglePill — same chromeBg, same
 * hairline border, same primary-btn highlight on the active segment.
 * The labels are deliberately glyph-only (▢ ▭ ▬) so the control reads
 * as a tactile micro-tool rather than a text-heavy widget — keeps the
 * footer composition restrained and editorial.
 */
type ShareAspectPillProps = {
  preset: ExportPreset;
  value: ShareAspect;
  onChange: (next: ShareAspect) => void;
};

type Segment = { id: ShareAspect; glyph: string; label: string };
const SEGMENTS: ReadonlyArray<Segment> = [
  { id: "square",    glyph: "▢", label: "SQUARE" },
  { id: "portrait",  glyph: "▯", label: "PORTRAIT" },
  { id: "landscape", glyph: "▭", label: "LANDSCAPE" },
];

export default function ShareAspectPill({
  preset,
  value,
  onChange,
}: ShareAspectPillProps) {
  return (
    <View pointerEvents="box-none" style={styles.wrap}>
      <View
        style={[
          styles.pill,
          {
            backgroundColor: preset.chromeBg,
            borderColor: preset.ink.border,
          },
        ]}
        testID="export-share-aspect-pill"
      >
        {SEGMENTS.map((seg) => {
          const active = value === seg.id;
          return (
            <TouchableOpacity
              key={seg.id}
              activeOpacity={0.85}
              onPress={() => onChange(seg.id)}
              accessibilityLabel={`Share aspect ${seg.label.toLowerCase()}`}
              testID={`export-share-aspect-${seg.id}`}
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
  wrap: {
    alignItems: "center",
    marginTop: 6,
    marginBottom: 4,
  },
  pill: {
    flexDirection: "row",
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 22,
    overflow: "hidden",
  },
  segment: {
    paddingVertical: 7,
    paddingHorizontal: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  segmentTxt: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 9.5,
    letterSpacing: 2,
  },
});
