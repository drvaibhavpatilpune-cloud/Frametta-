/**
 * PinchableStage — reusable pinch-to-scale wrapper for Presentation
 * Hub modes. Built on `react-native-gesture-handler` (Gesture API)
 * + `react-native-reanimated` shared values. Reads/writes the
 * session-scoped scale store so the scale persists when the user
 * switches modes.
 *
 * Design contract per user spec (2026-06):
 *   • min = 0.70, default = 1.00, max = 1.40 (museum: 1.20)
 *   • scale persists while in the presentation session
 *   • frame must never exceed the stage's viewport bounds —
 *     enforced by the per-mode cap in presentationScale.ts
 *
 * The wrapper produces an Animated.View whose scale tracks the
 * shared value. The CHILD owns its own size; PinchableStage only
 * controls transform.scale.
 */
import React, { useEffect } from "react";
import { StyleSheet, ViewProps, ViewStyle } from "react-native";
import {
  Gesture,
  GestureDetector,
} from "react-native-gesture-handler";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  runOnJS,
  withTiming,
} from "react-native-reanimated";

import {
  PRES_SCALE_DEFAULT,
  PRES_SCALE_MIN,
  PRES_SCALE_MAX,
  PRES_SCALE_MAX_BY_MODE,
  getPresentationScale,
  setPresentationScale,
  usePresentationScale,
} from "@/src/lib/presentationScale";

export type PinchableStageProps = ViewProps & {
  /**
   * The presentation mode id — used to look up the per-mode max
   * scale (museum is capped lower because of the in-stage plaque).
   */
  modeId?: string;
  /**
   * Optional override for max scale (rare; per-mode default
   * usually applies).
   */
  maxScale?: number;
  /** Optional override for min scale. */
  minScale?: number;
  /** Optional style applied to the inner Animated.View. */
  style?: ViewStyle | ViewStyle[];
  children?: React.ReactNode;
};

export default function PinchableStage({
  modeId,
  maxScale,
  minScale,
  style,
  children,
  ...rest
}: PinchableStageProps) {
  const max =
    maxScale ??
    (modeId
      ? PRES_SCALE_MAX_BY_MODE[modeId] ?? PRES_SCALE_MAX
      : PRES_SCALE_MAX);
  const min = minScale ?? PRES_SCALE_MIN;

  // Sync the shared value with the session store on mount so the
  // user's last gesture survives a mode switch.
  const scale = useSharedValue<number>(getPresentationScale());
  const startScale = useSharedValue<number>(1.0);

  // External store → SharedValue: subscribe to changes so other
  // renderers' updates (e.g. resetPresentationScale on route blur)
  // reflect here too.
  const storedScale = usePresentationScale(modeId);
  useEffect(() => {
    scale.value = withTiming(storedScale, { duration: 160 });
  }, [storedScale, scale]);

  const pinch = Gesture.Pinch()
    .onStart(() => {
      startScale.value = scale.value;
    })
    .onUpdate((e) => {
      const next = startScale.value * e.scale;
      // Clamp on the UI thread for buttery feel; persistence
      // happens on end so we don't thrash the JS store.
      scale.value = Math.min(Math.max(next, min), max);
    })
    .onEnd(() => {
      // Persist to the session store so a mode switch keeps the
      // gesture's outcome.
      runOnJS(setPresentationScale)(scale.value, modeId);
    });

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return (
    <GestureDetector gesture={pinch}>
      <Animated.View
        collapsable={false}
        style={[styles.fill, animatedStyle, style as ViewStyle]}
        {...rest}
      >
        {children}
      </Animated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  fill: {
    alignItems: "center",
    justifyContent: "center",
  },
});

export {
  PRES_SCALE_DEFAULT,
  PRES_SCALE_MIN,
  PRES_SCALE_MAX,
};
