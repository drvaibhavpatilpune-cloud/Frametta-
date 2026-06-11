/**
 * Fillet — Pass 3b of the realism pass (June 2026).
 *
 * A fillet is a thin decorative strip (typically a few mm wide in real
 * life, 1–3 px on screen) sitting between the mat and the artwork. It
 * is most often metallic gold but can be any colour. On the reference
 * frame the fillet is the thin yellow line hugging the painting.
 *
 * This component renders only the SUPPORT for a fillet. None of the
 * 43 published frames have a fillet enabled today — fillets are an
 * opt-in per-frame property. The renderer wiring is added here so
 * future per-frame work can simply set `filletWidth` + `filletColor`
 * on a FrameOption and the fillet will appear without touching the
 * renderer again.
 *
 * Visual: a thin solid-colour ring around the photo. When the fillet
 * colour is metallic (gold / brass / silver), a soft top-to-bottom
 * specular gradient is overlaid so the fillet reads as polished
 * metal rather than as a printed coloured line.
 *
 * Activation in FramedPhoto:
 *   • Enhanced renderer mode
 *   • A FILLET PROP IS PRESENT (default: none)
 *
 * Layout: the fillet sits INSIDE the mat container, hugging the
 * photo. It increases the apparent mat inset by `filletWidth` so
 * the photo footprint shrinks by `2 * filletWidth`. Until a frame
 * sets a fillet, this component is never mounted and the photo
 * size is unchanged.
 */
import React, { memo } from "react";
import { View, StyleSheet } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { luminance } from "@/src/lib/frameColorMath";

type Props = {
  /** Fillet ring width in px. Typical: 1.5–3. */
  width: number;
  /** Fillet base colour (hex). Metallics get a specular overlay. */
  color: string;
  /** Forces the metallic specular overlay regardless of colour heuristic. */
  metallic?: boolean;
};

// Quick heuristic — golds / brasses / silvers fall into a small set
// of perceptual hues. We use it only as a default; callers can pass
// `metallic` explicitly.
function isLikelyMetallic(hex: string): boolean {
  const lum = luminance(hex);
  // Reasonable band where most golds (#C49A3F → #E7C063) and silvers
  // (#C0C0C0 → #E5E4E2) live.
  return lum > 0.45 && lum < 0.92;
}

function FilletImpl({ width, color, metallic }: Props) {
  if (width <= 0) return null;
  const showSpecular = metallic ?? isLikelyMetallic(color);

  return (
    <View
      pointerEvents="none"
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        borderWidth: width,
        borderColor: color,
      }}
    >
      {showSpecular ? (
        <LinearGradient
          pointerEvents="none"
          colors={[
            "rgba(255,255,255,0.32)",
            "rgba(255,255,255,0.05)",
            "rgba(0,0,0,0.18)",
          ]}
          locations={[0, 0.55, 1]}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={StyleSheet.absoluteFillObject}
        />
      ) : null}
    </View>
  );
}

const Fillet = memo(FilletImpl);
export default Fillet;
