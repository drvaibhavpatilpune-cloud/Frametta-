/**
 * MatBevelHighlight — Pass 3a of the realism pass (June 2026).
 *
 * A real matboard is cut at 45° around the artwork opening, exposing
 * a thin angled edge between the mat surface and the artwork plane.
 * That cut catches the key light on the top + left edges (bright)
 * and falls into self-shadow on the right + bottom edges (dim).
 *
 * On screen this is the difference between:
 *
 *   • a mat that reads as "a coloured rectangle behind a photo" (current)
 *   • a mat that reads as "a cut piece of matboard sitting in front
 *     of and floating above the photo" (reference)
 *
 * Implementation: four thin (1.5–2 px) absolutely-positioned strips
 * along the inside edge of the mat, hugging the photo opening.
 *   • Top + left: bright warm-white (the bevel core)
 *   • Right + bottom: thin dark line (self-shadow under the bevel)
 *
 * The bright strips use a soft inner gradient so the bevel reads as
 * a chamfered edge, not as a hard outlined rectangle.
 *
 * Activation: only when `useRendererMode() === "enhanced"` AND the
 * frame has a mat (mwH > 0 || mwV > 0).
 */
import React, { memo } from "react";
import { View, StyleSheet } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { luminance } from "@/src/lib/frameColorMath";

type Props = {
  /** Resolved mat colour (used to bias the bevel core toward warm/cool). */
  matColor: string;
  /** Bevel strip thickness in px. Default 1.6. */
  thickness?: number;
};

function MatBevelHighlightImpl({ matColor, thickness = 1.6 }: Props) {
  // Bevel core: a brighter warm-white than the mat. Darker mats get a
  // marginally cooler bevel (the cut exposes the inner core of the
  // matboard, typically a near-white).
  const lum = luminance(matColor);
  const litCore =
    lum < 0.65
      ? "rgba(255,250,242,0.78)" // warmer for dark / coloured mats
      : "rgba(255,255,255,0.62)"; // softer for light mats
  const litCoreSide =
    lum < 0.65 ? "rgba(255,250,242,0.58)" : "rgba(255,255,255,0.42)";
  const shadowCore = "rgba(0,0,0,0.22)";
  const shadowCoreSide = "rgba(0,0,0,0.16)";

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {/* TOP bevel — strongest catch-light. */}
      <LinearGradient
        pointerEvents="none"
        colors={[litCore, "rgba(255,255,255,0)"]}
        locations={[0, 1]}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 1 }}
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          height: thickness,
        }}
      />
      {/* LEFT bevel — moderate catch-light. */}
      <LinearGradient
        pointerEvents="none"
        colors={[litCoreSide, "rgba(255,255,255,0)"]}
        locations={[0, 1]}
        start={{ x: 0, y: 0.5 }}
        end={{ x: 1, y: 0.5 }}
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          bottom: 0,
          width: thickness,
        }}
      />
      {/* RIGHT bevel — thin self-shadow. */}
      <LinearGradient
        pointerEvents="none"
        colors={["rgba(0,0,0,0)", shadowCoreSide]}
        locations={[0, 1]}
        start={{ x: 0, y: 0.5 }}
        end={{ x: 1, y: 0.5 }}
        style={{
          position: "absolute",
          top: 0,
          right: 0,
          bottom: 0,
          width: thickness,
        }}
      />
      {/* BOTTOM bevel — strongest self-shadow. */}
      <LinearGradient
        pointerEvents="none"
        colors={["rgba(0,0,0,0)", shadowCore]}
        locations={[0, 1]}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 1 }}
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 0,
          height: thickness,
        }}
      />
    </View>
  );
}

const MatBevelHighlight = memo(MatBevelHighlightImpl);
export default MatBevelHighlight;
