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
        minimumValue={0.4}
        maximumValue={1.6}
        step={0.02}
        value={wallScale}
        onValueChange={onChange}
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
    color: HOME.gold,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.6,
    fontVariant: ["tabular-nums"],
  },
  valueBadgeDefault: {
    color: HOME.inkMuted,
    fontWeight: "500",
  },
  slider: {
    width: "100%",
    height: 32,
  },
  help: {
    color: HOME.inkMuted,
    fontSize: 11,
    fontStyle: "italic",
    lineHeight: 14,
  },
});

export default ScalePanel;
