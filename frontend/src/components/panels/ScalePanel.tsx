/**
 * ScalePanel — sprint 2026-06-22-ii extraction.
 *
 * Unified "Scale" control that drives the linked artwork+frame wall-
 * scale slider. The slider value is owned by the parent
 * (`template-canvas.tsx`) so it can be threaded into the Skia
 * renderer; this component is intentionally dumb-presentational.
 *
 * Range: 0.4 → 1.6 (mapped to 40% → 160% in the UI). Tapping the
 * percentage badge calls `onReset` which the parent uses to snap back
 * to 1.0.
 */
import React from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import Slider from "@react-native-community/slider";
import * as Haptics from "expo-haptics";

import { HOME, commonPanelStyles } from "./panelStyles";
import { Type, Spacing } from "@/src/lib/theme";

/**
 * WALL_SCALE_MIN / WALL_SCALE_MAX — Sprint 2026-07-09-g (final ghost-frame lockdown).
 *
 * Previously 0.85 which STILL let the active procedural frame
 * shrink slightly below the donor placeholder baked into the
 * template photo — the user flagged the resulting "double frame"
 * artifact recurring on production tests. Locking the floor at
 * 1.00 makes the slider "grow only" (1.0 → 1.6): the active frame
 * always covers the donor placeholder exactly at native size or
 * larger. There is no valid downward headroom that avoids
 * exposing the donor, so we remove it entirely.
 *
 * UX note: users can still enlarge oversized statement pieces
 * up to 160%. If they want a smaller framed piece on the wall,
 * they should pick a smaller frame or a template with a smaller
 * baked opening — never shrink below the baked geometry.
 */
export const WALL_SCALE_MIN = 1.0;
export const WALL_SCALE_MAX = 1.6;

/** Utility — clamp any inbound scale value to the safe range. Kept
 *  next to the slider so caller-site clamps stay in sync when the
 *  boundary is ever revisited. */
export function clampWallScale(v: number): number {
  if (!Number.isFinite(v)) return 1.0;
  return Math.min(WALL_SCALE_MAX, Math.max(WALL_SCALE_MIN, v));
}

export interface ScalePanelProps {
  /** Current wall-scale factor (1.0 = identity). */
  wallScale: number;
  /** Continuous value-change handler bound to the slider. */
  onChange: (value: number) => void;
  /** Tap-the-badge reset (parent snaps back to 1.0). */
  onReset: () => void;
  /** Optional root testID override. Default "scale-panel". */
  testID?: string;
}

const ScalePanel: React.FC<ScalePanelProps> = ({
  wallScale,
  onChange,
  onReset,
  testID = "scale-panel",
}) => {
  const isDefault = Math.abs(wallScale - 1.0) < 0.001;
  return (
    <View style={commonPanelStyles.panel} testID={testID}>
      <View style={styles.header}>
        <Text style={commonPanelStyles.panelLabel}>SCALE</Text>
        <TouchableOpacity
          onPress={() => {
            Haptics.selectionAsync().catch(() => {});
            onReset();
          }}
          hitSlop={{ top: 6, bottom: 6, left: 8, right: 8 }}
          testID="mockup-wall-scale-reset"
        >
          <Text
            style={[
              styles.valueBadge,
              isDefault ? styles.valueBadgeDefault : null,
            ]}
          >
            {Math.round(wallScale * 100)}%
          </Text>
        </TouchableOpacity>
      </View>
      <Slider
        style={styles.slider}
        minimumValue={WALL_SCALE_MIN}
        maximumValue={WALL_SCALE_MAX}
        step={0.02}
        value={wallScale}
        onValueChange={(v) => onChange(clampWallScale(v))}
        minimumTrackTintColor={HOME.gold}
        maximumTrackTintColor={HOME.borderHairline}
        thumbTintColor={HOME.gold}
        testID="mockup-wall-scale-slider"
      />
      <Text style={styles.help}>
        Scales the framed piece — artwork &amp; frame stay locked
        together — relative to the wall.
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  valueBadge: {
    ...Type.chipLabel,
    color: HOME.gold,
    fontVariant: ["tabular-nums"],
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: HOME.goldSoft,
    backgroundColor: HOME.goldSoft,
    overflow: "hidden",
  },
  valueBadgeDefault: {
    color: HOME.inkMuted,
    fontWeight: "500",
    backgroundColor: "transparent",
    borderColor: HOME.borderHairline,
  },
  slider: {
    width: "100%",
    height: 36,
  },
  help: {
    ...Type.caption,
    color: HOME.inkMuted,
    fontStyle: "italic",
  },
});

export default ScalePanel;
