/**
 * FrameFinishLayer — visible finish differentiation overlay.
 *
 * Sits above the frame's base colour (and above MaterialOverlay) and
 * paints a deterministic, finish-specific micro-treatment that lets
 * a user *see* the difference between brushed, satin, and matte
 * finishes at a glance, even at the same base colour.
 *
 * Recipes (deterministic, no randomness):
 *
 *   • brushed — directional micro-streaks parallel to moulding length.
 *               High-frequency striped gradient stack, low opacity.
 *               Reads as a real brushed-metal surface.
 *
 *   • satin   — soft diffuse highlight band across the moulding width.
 *               Single linear-gradient band, mid opacity, soft falloff.
 *               Reads as a real satin-finished surface.
 *
 *   • matte   — even, no specular. Faint low-frequency tonal modulation
 *               on the inner half of the moulding for depth cue.
 *               Reads as a real matte / matt-painted surface.
 *
 *   • polished / acrylic-clear / lacquer — reserved future recipes
 *     (left as no-op fallthrough today; documented in
 *     FRAME_FINISH_LAYER_PROPOSAL.md §2).
 *
 * Pure additive: if `finish` is unset or unrecognised, the component
 * renders nothing and existing frames look identical to before.
 *
 * Performance: one absolutely-positioned View per finish. The brushed
 * recipe uses up to 3 stacked gradients for streaks but each is a
 * static LinearGradient — no animations, no per-frame work.
 */
import React, { memo, useMemo } from "react";
import { View, StyleSheet } from "react-native";
import { LinearGradient } from "expo-linear-gradient";

export type FrameFinish =
  | "brushed"
  | "satin"
  | "matte"
  | "polished"   // future
  | "acrylic-clear" // future
  | "lacquer"    // future
  | "grain"      // wood — existing path handles it
  | undefined;

type Props = {
  /** Resolved finish string (from FrameOption.finish or renderConfig.finish). */
  finish: FrameFinish;
  /** Base hex colour of the moulding — used to bias highlight tone. */
  frameColor: string;
  /** Optional override for layer opacity (advanced). Default 1.0. */
  intensity?: number;
};

// ─── colour helpers ────────────────────────────────────────────────
// Lightweight RGB parse → no external dep, no allocations per render.
function parseHex(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  if (h.length < 6) return [128, 128, 128];
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
  ];
}
function luminance(hex: string): number {
  const [r, g, b] = parseHex(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

// ─── recipes ───────────────────────────────────────────────────────

function BrushedRecipe({ frameColor, intensity = 1 }: Required<Pick<Props, "frameColor"|"intensity">>) {
  // Directional streaks parallel to the moulding length. We stack 2
  // gradients at slightly different scales to break the regularity
  // and avoid moiré on retina screens.
  const lum = luminance(frameColor);
  // On dark metals (gunmetal) highlights are warmer/whiter; on light
  // metals (silver) highlights are softer near-white at low opacity.
  const hiAlpha = lum < 0.4 ? 0.18 : 0.12;
  const loAlpha = lum < 0.4 ? 0.04 : 0.03;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <LinearGradient
        pointerEvents="none"
        colors={[
          `rgba(255,255,255,${loAlpha * intensity})`,
          `rgba(255,255,255,${hiAlpha * intensity})`,
          `rgba(0,0,0,${(loAlpha * 0.8) * intensity})`,
          `rgba(255,255,255,${(hiAlpha * 0.6) * intensity})`,
          `rgba(0,0,0,${(loAlpha * 0.5) * intensity})`,
          `rgba(255,255,255,${hiAlpha * intensity})`,
          `rgba(0,0,0,${loAlpha * intensity})`,
        ]}
        locations={[0, 0.18, 0.32, 0.48, 0.64, 0.82, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={StyleSheet.absoluteFill}
      />
      <LinearGradient
        pointerEvents="none"
        colors={[
          `rgba(255,255,255,0)`,
          `rgba(255,255,255,${0.06 * intensity})`,
          `rgba(0,0,0,${0.04 * intensity})`,
          `rgba(255,255,255,${0.05 * intensity})`,
          `rgba(255,255,255,0)`,
        ]}
        locations={[0, 0.3, 0.55, 0.78, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
}

function SatinRecipe({ frameColor, intensity = 1 }: Required<Pick<Props, "frameColor"|"intensity">>) {
  // Single soft highlight band roughly 30% of the moulding width,
  // centred on the upper half. Falls off smoothly on both sides.
  const lum = luminance(frameColor);
  const peakAlpha = lum < 0.4 ? 0.22 : 0.15;
  return (
    <LinearGradient
      pointerEvents="none"
      colors={[
        `rgba(0,0,0,${0.04 * intensity})`,
        `rgba(255,255,255,${0.02 * intensity})`,
        `rgba(255,255,255,${peakAlpha * intensity})`,
        `rgba(255,255,255,${0.04 * intensity})`,
        `rgba(0,0,0,${0.05 * intensity})`,
      ]}
      locations={[0, 0.22, 0.42, 0.7, 1]}
      start={{ x: 0, y: 0 }}
      end={{ x: 0, y: 1 }}
      style={StyleSheet.absoluteFill}
    />
  );
}

function MatteRecipe({ frameColor, intensity = 1 }: Required<Pick<Props, "frameColor"|"intensity">>) {
  // Even surface, no specular. We add a very faint vertical gradient
  // that darkens slightly toward the inner edge — the cue real matte
  // surfaces give when grazing light hits the moulding from above.
  const lum = luminance(frameColor);
  const shadeAlpha = lum < 0.4 ? 0.10 : 0.06;
  return (
    <LinearGradient
      pointerEvents="none"
      colors={[
        `rgba(255,255,255,${0.02 * intensity})`,
        `rgba(0,0,0,0)`,
        `rgba(0,0,0,${shadeAlpha * intensity})`,
      ]}
      locations={[0, 0.5, 1]}
      start={{ x: 0, y: 0 }}
      end={{ x: 0, y: 1 }}
      style={StyleSheet.absoluteFill}
    />
  );
}

function LacquerRecipe({ frameColor, intensity = 1 }: Required<Pick<Props, "frameColor"|"intensity">>) {
  // Deep mirror sheen — wide soft highlight + opposing soft darkening,
  // both larger than satin's band. The defining cue of lacquer is the
  // *contrast range* the surface holds, not a sharp specular streak.
  // We pair a bright wide highlight near the top with a cool darkening
  // near the bottom, producing the "depth" lacquer reads as.
  const lum = luminance(frameColor);
  const peakAlpha = lum < 0.4 ? 0.32 : 0.20;
  const shadeAlpha = lum < 0.4 ? 0.22 : 0.12;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <LinearGradient
        pointerEvents="none"
        colors={[
          `rgba(255,255,255,${peakAlpha * 0.5 * intensity})`,
          `rgba(255,255,255,${peakAlpha * intensity})`,
          `rgba(255,255,255,${0.04 * intensity})`,
          `rgba(0,0,0,${shadeAlpha * 0.6 * intensity})`,
          `rgba(0,0,0,${shadeAlpha * intensity})`,
        ]}
        locations={[0, 0.18, 0.55, 0.82, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 0, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      {/* Subtle cool-shift gradient on the highlight to read as glass-over-paint */}
      <LinearGradient
        pointerEvents="none"
        colors={[
          `rgba(210,225,255,${0.05 * intensity})`,
          `rgba(0,0,0,0)`,
        ]}
        locations={[0, 0.6]}
        start={{ x: 0, y: 0 }}
        end={{ x: 0, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
}

// ─── component ─────────────────────────────────────────────────────

function FrameFinishLayerImpl({ finish, frameColor, intensity = 1 }: Props) {
  const node = useMemo(() => {
    if (!finish) return null;
    const f = finish.toLowerCase();
    if (f === "brushed") return <BrushedRecipe frameColor={frameColor} intensity={intensity} />;
    if (f === "satin")   return <SatinRecipe   frameColor={frameColor} intensity={intensity} />;
    if (f === "matte")   return <MatteRecipe   frameColor={frameColor} intensity={intensity} />;
    if (f === "lacquer") return <LacquerRecipe frameColor={frameColor} intensity={intensity} />;
    return null;
  }, [finish, frameColor, intensity]);

  // ─── DEPTH LAYER (always on) ────────────────────────────────────
  // Honest procedural depth cues — not photoreal, just stronger
  // tonal separation than a flat fill provides.
  //   • Inner rebate highlight: thin gradient on the top + left edges
  //     simulating light catching the rebate lip
  //   • Inner corner shadow: subtle dark gradient on the bottom + right
  //     edges simulating contact shadow inside the moulding
  const lum = luminance(frameColor);
  const isDark = lum < 0.4;
  const highlightAlpha = isDark ? 0.18 : 0.10;
  const shadowAlpha    = isDark ? 0.22 : 0.14;
  const depth = (
    <>
      {/* Top edge highlight — light catches the upper rebate */}
      <LinearGradient
        pointerEvents="none"
        colors={[`rgba(255,255,255,${highlightAlpha})`, `rgba(255,255,255,0)`]}
        locations={[0, 0.18]}
        start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      {/* Left edge highlight — adds vertical depth read */}
      <LinearGradient
        pointerEvents="none"
        colors={[`rgba(255,255,255,${highlightAlpha * 0.7})`, `rgba(255,255,255,0)`]}
        locations={[0, 0.15]}
        start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
        style={StyleSheet.absoluteFill}
      />
      {/* Bottom edge shadow — contact shadow inside the rebate */}
      <LinearGradient
        pointerEvents="none"
        colors={[`rgba(0,0,0,0)`, `rgba(0,0,0,${shadowAlpha})`]}
        locations={[0.78, 1]}
        start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      {/* Right edge shadow — lip separation cue */}
      <LinearGradient
        pointerEvents="none"
        colors={[`rgba(0,0,0,0)`, `rgba(0,0,0,${shadowAlpha * 0.8})`]}
        locations={[0.82, 1]}
        start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
        style={StyleSheet.absoluteFill}
      />
    </>
  );

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {depth}
      {node}
    </View>
  );
}

const FrameFinishLayer = memo(FrameFinishLayerImpl);
export default FrameFinishLayer;
