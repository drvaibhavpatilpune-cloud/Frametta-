import React, { memo } from "react";
import { View, StyleSheet } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Animated, { type AnimatedStyle } from "react-native-reanimated";

/**
 * MatInnerDepthShadow — extracted from FramedPhoto during the F5 modular
 * cleanup. Pure architecture move: byte-identical rendering to the
 * original inline `renderInnerDepthShadow()` function.
 *
 * The frame's inner edge casts a soft shadow on the mat top. Strength
 * is proportional to profileDepth (slim / medium / gallery). Rendered
 * inside the mat as an absolute overlay so the photo never moves;
 * only the perceived depth changes between archetypes.
 *
 * Three gradients composed:
 *   • Top stripe — strongest (gravity + key light from top-left)
 *   • Left stripe — softer, grazing-light
 *   • Right stripe — falloff/reflection
 */
type MatInnerDepthShadowProps = {
  animate: boolean;
  /** Static target opacity (used when !animate). Skipped if !hasMat or 0. */
  hasMat: boolean;
  depthShadowTarget: number;
  /** Animated opacity wrapper style (used when animate). */
  depthShadowAnimStyle: AnimatedStyle<{ opacity: number }>;
};

function MatInnerDepthShadow({
  animate,
  hasMat,
  depthShadowTarget,
  depthShadowAnimStyle,
}: MatInnerDepthShadowProps) {
  if (!animate) {
    if (!hasMat || depthShadowTarget <= 0) return null;
    return (
      <View
        pointerEvents="none"
        style={[StyleSheet.absoluteFillObject, { opacity: depthShadowTarget }]}
      >
        <LinearGradient
          pointerEvents="none"
          colors={["rgba(0,0,0,0.13)", "rgba(0,0,0,0)"]}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 0.5 }}
          style={{ position: "absolute", top: 0, left: 0, right: 0, height: "16%" }}
        />
        <LinearGradient
          pointerEvents="none"
          colors={["rgba(0,0,0,0.08)", "rgba(0,0,0,0)"]}
          start={{ x: 0, y: 0.5 }}
          end={{ x: 0.5, y: 0.5 }}
          style={{ position: "absolute", top: 0, bottom: 0, left: 0, width: "6%" }}
        />
        <LinearGradient
          pointerEvents="none"
          colors={["rgba(0,0,0,0)", "rgba(0,0,0,0.08)"]}
          start={{ x: 0.5, y: 0.5 }}
          end={{ x: 1, y: 0.5 }}
          style={{ position: "absolute", top: 0, bottom: 0, right: 0, width: "6%" }}
        />
      </View>
    );
  }
  return (
    <Animated.View
      pointerEvents="none"
      style={[StyleSheet.absoluteFillObject, depthShadowAnimStyle]}
    >
      <LinearGradient
        pointerEvents="none"
        colors={["rgba(0,0,0,0.13)", "rgba(0,0,0,0)"]}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 0.5 }}
        style={{ position: "absolute", top: 0, left: 0, right: 0, height: "16%" }}
      />
      <LinearGradient
        pointerEvents="none"
        colors={["rgba(0,0,0,0.08)", "rgba(0,0,0,0)"]}
        start={{ x: 0, y: 0.5 }}
        end={{ x: 0.5, y: 0.5 }}
        style={{ position: "absolute", top: 0, bottom: 0, left: 0, width: "6%" }}
      />
      <LinearGradient
        pointerEvents="none"
        colors={["rgba(0,0,0,0)", "rgba(0,0,0,0.08)"]}
        start={{ x: 0.5, y: 0.5 }}
        end={{ x: 1, y: 0.5 }}
        style={{ position: "absolute", top: 0, bottom: 0, right: 0, width: "6%" }}
      />
    </Animated.View>
  );
}

export default memo(MatInnerDepthShadow);
