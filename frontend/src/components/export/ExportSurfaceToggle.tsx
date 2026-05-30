import React from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";

import { Fonts } from "@/src/lib/theme";
import type { ExportPreset } from "@/src/lib/exportPresets";

/**
 * ExportSurfaceToggle — INTERIORS V2 / Preview-Share Consistency.
 *
 * A two-segment selector that determines WHAT is captured when the
 * user taps SHARE or SAVE on the export screen:
 *
 *   • FRAME ONLY  — the editorial frame-on-neutral composition
 *                   (off-screen `OffScreenExportStage`). High-res,
 *                   share-aspect-aware, collector-card-aware. This is
 *                   the archival product image.
 *   • IN SPACES   — the same frame composited onto the user's chosen
 *                   curated interior backplate. Captured from the
 *                   on-screen `InteriorPreview` so the user shares
 *                   EXACTLY what they're looking at.
 *
 * UX contract (approved Option 1):
 *   • Both modes are always available — no hidden behavior.
 *   • Toggling VIEW IN SPACES sets the DEFAULT for this control:
 *       VIS ON  → default = IN SPACES
 *       VIS OFF → default = FRAME ONLY
 *     The user can override at any time with a single tap here.
 *   • There are no silent export-mode changes — the active mode is
 *     always visible on the dock.
 *
 * Visual language mirrors `ShareAspectPill` and
 * `PresentationFormatPill` so the three sit as a coherent row of
 * pre-share decisions: format / aspect / surface.
 */
export type ExportSurface = "frame" | "spaces";

type Props = {
  preset: ExportPreset;
  value: ExportSurface;
  /** Only enable IN SPACES segment when the user actually has a
   *  curated interior selected (i.e. VIEW IN SPACES has been touched
   *  at least once this session). Keeps the dock honest — the user
   *  can never accidentally export into a state they haven't seen. */
  spacesAvailable: boolean;
  onChange: (next: ExportSurface) => void;
};

const SEGMENTS: ReadonlyArray<{ id: ExportSurface; label: string }> = [
  { id: "frame",  label: "FRAME ONLY" },
  { id: "spaces", label: "IN SPACES" },
];

export default function ExportSurfaceToggle({
  preset,
  value,
  spacesAvailable,
  onChange,
}: Props) {
  return (
    <View pointerEvents="box-none" style={styles.wrap}>
      <View
        style={[
          styles.pill,
          { backgroundColor: preset.chromeBg, borderColor: preset.ink.border },
        ]}
        testID="export-surface-toggle"
      >
        {SEGMENTS.map((seg) => {
          const active = value === seg.id;
          const isSpaces = seg.id === "spaces";
          const disabled = isSpaces && !spacesAvailable;
          return (
            <TouchableOpacity
              key={seg.id}
              activeOpacity={disabled ? 1 : 0.85}
              onPress={() => {
                if (disabled) return;
                onChange(seg.id);
              }}
              accessibilityLabel={`Export ${seg.label.toLowerCase()}`}
              accessibilityState={{ disabled, selected: active }}
              testID={`export-surface-${seg.id}`}
              hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
              style={[
                styles.segment,
                active && { backgroundColor: preset.ink.primaryBtnBg },
                disabled && { opacity: 0.35 },
              ]}
            >
              <Text
                style={[
                  styles.segmentTxt,
                  {
                    color: active
                      ? preset.ink.onPrimaryBtn
                      : preset.ink.secondary,
                  },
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
