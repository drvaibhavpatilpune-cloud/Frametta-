/**
 * RebateInnerWalls — Pass 1 of the realism pass (June 2026).
 *
 * The single biggest gap between the current procedural renderer and
 * the reference photograph (cream wood frame on Instagram) was that
 * our frames render as ONE flat plane with directional gradient cues
 * implying depth. Real mouldings have a second visible plane: the
 * inner SIDE-WALLS of the rebate that drop DOWN from the outer face
 * to the plane where the mat sits.
 *
 * This component paints those four side-walls as actual geometry —
 * a thin coloured strip on each inner edge of the moulding, with
 * the moulding's own base colour modulated per-wall to encode the
 * fixed key-light direction (top-left):
 *
 *      ┌─────────────────────────────────┐
 *      │           top face              │
 *      │  ┌──TOP WALL (lit)──────────┐   │
 *      │  │ L                       R │  │
 *      │  │ E                       I │  │
 *      │  │ F                       G │  │
 *      │  │ T  …mat / photo…        H │  │
 *      │  │                         T │  │
 *      │  │     (key light from        │  │
 *      │  │      top-left)             │  │
 *      │  │                            │  │
 *      │  └──BOTTOM WALL (dark)──────┘  │
 *      │           top face              │
 *      └─────────────────────────────────┘
 *
 *   • Top wall — brightest, light strikes near-perpendicular.
 *   • Left wall — moderately lit, grazing light.
 *   • Right wall — moderate self-shadow, opposite the key light.
 *   • Bottom wall — deepest self-shadow.
 *
 * Each wall is the frame's own colour (so a walnut frame has walnut-
 * coloured walls, cream stays cream) blended with white or black
 * by a small percentage. Inside each wall a soft gradient breaks the
 * flat fill so the wall reads as receding into depth, not as a band.
 *
 * Render position: the walls sit OVER the inner `wallDepth` pixels
 * of the existing frame face. They steal those pixels visually but
 * do NOT change the parent layout — the mat still starts at exactly
 * `fw` inset from the outer edge. This means Pass 1 is a pure visual
 * upgrade with zero layout regression.
 *
 * Performance: 4 absolutely-positioned views, each containing one
 * static LinearGradient. No animation, no per-frame work, no
 * shared values. Memoised on (frameColor, fw).
 *
 * Activation: only rendered when the host `FramedPhoto` reads
 * `useRendererMode() === "enhanced"`. Legacy mode returns the
 * pre-realism-pass output byte-for-byte.
 */
import React, { memo, useMemo } from "react";
import { View, StyleSheet } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { lighten, darken } from "@/src/lib/frameColorMath";

type Props = {
  frameColor: string;
  /** Resolved frame thickness in px. */
  fw: number;
};

function RebateInnerWallsImpl({ frameColor, fw }: Props) {
  // Depth of the side-wall as a fraction of the moulding thickness.
  // 22% reads as a real rebate cut without dominating the face.
  const wallDepth = Math.max(3, Math.round(fw * 0.22));

  const colors = useMemo(() => {
    // Tone each wall toward white or black by a calibrated amount.
    // Numbers were chosen to match the per-wall luminance ratios
    // observed in the reference photograph at 45° key light.
    return {
      topFill: lighten(frameColor, 0.07),
      leftFill: lighten(frameColor, 0.02),
      rightFill: darken(frameColor, 0.26),
      bottomFill: darken(frameColor, 0.34),
    };
  }, [frameColor]);

  // Below ~6px the walls become a 1–2px noisy band and stop reading
  // as geometry. Skip for tiny swatches and very-slim frames. Returned
  // AFTER hooks so the React rule-of-hooks invariant holds.
  if (fw < 6) return null;

  // Render order matters for the four inner corners. We paint the
  // darker walls LAST so they own the corner pixels where they meet
  // a brighter wall — the inner corners read as deepest occlusion.
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {/* TOP wall — brightest. */}
      <View
        style={{
          position: "absolute",
          top: fw - wallDepth,
          left: fw - wallDepth,
          right: fw - wallDepth,
          height: wallDepth,
          backgroundColor: colors.topFill,
          overflow: "hidden",
        }}
      >
        <LinearGradient
          pointerEvents="none"
          colors={["rgba(255,255,255,0.05)", "rgba(0,0,0,0.18)"]}
          locations={[0, 1]}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={StyleSheet.absoluteFillObject}
        />
      </View>

      {/* LEFT wall — moderately lit. */}
      <View
        style={{
          position: "absolute",
          top: fw - wallDepth,
          left: fw - wallDepth,
          bottom: fw - wallDepth,
          width: wallDepth,
          backgroundColor: colors.leftFill,
          overflow: "hidden",
        }}
      >
        <LinearGradient
          pointerEvents="none"
          colors={["rgba(255,255,255,0.04)", "rgba(0,0,0,0.22)"]}
          locations={[0, 1]}
          start={{ x: 0, y: 0.5 }}
          end={{ x: 1, y: 0.5 }}
          style={StyleSheet.absoluteFillObject}
        />
      </View>

      {/* RIGHT wall — self-shadow, painted AFTER left so it owns the
          top-right and bottom-right corners. */}
      <View
        style={{
          position: "absolute",
          top: fw - wallDepth,
          right: fw - wallDepth,
          bottom: fw - wallDepth,
          width: wallDepth,
          backgroundColor: colors.rightFill,
          overflow: "hidden",
        }}
      >
        <LinearGradient
          pointerEvents="none"
          colors={["rgba(0,0,0,0.32)", "rgba(0,0,0,0.05)"]}
          locations={[0, 1]}
          start={{ x: 0, y: 0.5 }}
          end={{ x: 1, y: 0.5 }}
          style={StyleSheet.absoluteFillObject}
        />
      </View>

      {/* BOTTOM wall — deepest self-shadow, painted LAST so it owns the
          bottom-left and bottom-right corners. */}
      <View
        style={{
          position: "absolute",
          bottom: fw - wallDepth,
          left: fw - wallDepth,
          right: fw - wallDepth,
          height: wallDepth,
          backgroundColor: colors.bottomFill,
          overflow: "hidden",
        }}
      >
        <LinearGradient
          pointerEvents="none"
          colors={["rgba(0,0,0,0.36)", "rgba(0,0,0,0.08)"]}
          locations={[0, 1]}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={StyleSheet.absoluteFillObject}
        />
      </View>
    </View>
  );
}

const RebateInnerWalls = memo(RebateInnerWallsImpl);
export default RebateInnerWalls;
