import React, { memo } from "react";
import { View, StyleSheet } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Animated, { type AnimatedStyle } from "react-native-reanimated";

import type { ProfileCue } from "@/src/lib/frameProfile";

/**
 * ProfileCues — extracted from FramedPhoto during the F5 modular
 * cleanup. Pure architecture move: byte-identical rendering to the
 * original inline `renderProfileCues()` function.
 *
 * Renders the moulding as a dimensional 3D object using 5 restrained
 * directional gradients (calibrated per material in frameProfile.ts).
 * Lighting direction is FIXED (key light from top-left) for every
 * frame on every surface — catalogue, editor, and export share the
 * exact same physical profile language.
 *
 *   ┌─────────────────────────────────┐
 *   │ TOP HIGHLIGHT  (top-face light) │
 *   ├──┬───────────────────────────┬──┤
 *   │L │                           │R │  L = LEFT highlight
 *   │  │       inner-lip-top       │  │  R = RIGHT side-wall shadow
 *   │  │ ┌─────────────────────┐ │  │
 *   │  │ │ il                  │ │  │   il = inner-lip-left recess
 *   │  │ │                     │ │  │   (these recesses sit OVER the
 *   │  │ │     (mat / photo)   │ │  │    mat's outer edge so the
 *   │  │ │                     │ │  │    frame reads as PHYSICALLY
 *   │  │ └─────────────────────┘ │  │    stepping down to the mat)
 *   │  │                           │  │
 *   ├──┴───────────────────────────┴──┤
 *   │ BOTTOM SHADOW (side-wall depth) │
 *   └─────────────────────────────────┘
 *
 * The depth doesn't come from a single bevel stripe — it comes from
 * the COMPOSITION of all 5 cues working together.
 *
 * F1A — Adds OUTER CHAMFER (thin grazing-light highlight on top + left
 * outer edges) and CORNER OCCLUSION (soft ambient-occlusion darkening
 * at the 4 corners where two moulding sticks meet). Both communicate
 * a real cut + assembled moulding rather than a printed border.
 */
type ProfileCuesProps = {
  animate: boolean;
  /** Material-specific cue calibration. */
  cue: ProfileCue;
  /** Static frame thickness (px) — used by the !animate path. */
  fw: number;
  /** Static side-wall depth factor (per profile depth). */
  sideWallFactor: number;
  /** Static inner-lip depth factor (per profile depth). */
  innerLipFactor: number;
  /** Static F1A chamfer factor (per profile depth). */
  chamferFactor: number;
  /** Static F1A corner-occlusion factor (per profile depth). */
  cornerOcclusionFactor: number;
  // ── Animated wrapper styles (animate path) ──
  topHighlightAnimStyle: AnimatedStyle<{ height: number }>;
  leftHighlightAnimStyle: AnimatedStyle<{ width: number }>;
  rightShadowAnimStyle: AnimatedStyle<{ width: number }>;
  bottomShadowAnimStyle: AnimatedStyle<{ height: number }>;
  innerLipTopAnimStyle: AnimatedStyle<{
    top: number;
    left: number;
    right: number;
    height: number;
  }>;
  innerLipLeftAnimStyle: AnimatedStyle<{
    top: number;
    left: number;
    bottom: number;
    width: number;
  }>;
};

function ProfileCues({
  animate,
  cue,
  fw,
  sideWallFactor,
  innerLipFactor,
  chamferFactor,
  cornerOcclusionFactor,
  topHighlightAnimStyle,
  leftHighlightAnimStyle,
  rightShadowAnimStyle,
  bottomShadowAnimStyle,
  innerLipTopAnimStyle,
  innerLipLeftAnimStyle,
}: ProfileCuesProps) {
  if (animate) {
    return (
      <>
        {/* TOP FACE — directional key-light highlight. */}
        {cue.topHighlight > 0 && (
          <Animated.View
            pointerEvents="none"
            style={[
              { position: "absolute", top: 0, left: 0, right: 0 },
              topHighlightAnimStyle,
            ]}
          >
            <LinearGradient
              pointerEvents="none"
              colors={[
                `rgba(255,255,255,${cue.topHighlight})`,
                `rgba(255,255,255,${cue.topHighlight * 0.25})`,
                "rgba(255,255,255,0)",
              ]}
              locations={[0, 0.4, 1]}
              start={{ x: 0.5, y: 0 }}
              end={{ x: 0.5, y: 1 }}
              style={StyleSheet.absoluteFillObject}
            />
          </Animated.View>
        )}

        {/* LEFT FACE — same key light grazes the left face, subtler. */}
        {cue.leftHighlight > 0 && (
          <Animated.View
            pointerEvents="none"
            style={[
              { position: "absolute", top: 0, bottom: 0, left: 0 },
              leftHighlightAnimStyle,
            ]}
          >
            <LinearGradient
              pointerEvents="none"
              colors={[
                `rgba(255,255,255,${cue.leftHighlight})`,
                `rgba(255,255,255,${cue.leftHighlight * 0.25})`,
                "rgba(255,255,255,0)",
              ]}
              locations={[0, 0.4, 1]}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={StyleSheet.absoluteFillObject}
            />
          </Animated.View>
        )}

        {/* RIGHT SIDE-WALL — opposite the key light. */}
        {cue.sideWallShadow > 0 && (
          <Animated.View
            pointerEvents="none"
            style={[
              { position: "absolute", top: 0, bottom: 0, right: 0 },
              rightShadowAnimStyle,
            ]}
          >
            <LinearGradient
              pointerEvents="none"
              colors={[
                "rgba(0,0,0,0)",
                `rgba(0,0,0,${cue.sideWallShadow * 0.30})`,
                `rgba(0,0,0,${cue.sideWallShadow})`,
              ]}
              locations={[0, 0.55, 1]}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={StyleSheet.absoluteFillObject}
            />
          </Animated.View>
        )}

        {/* BOTTOM SIDE-WALL — light falls off as we move down. */}
        {cue.sideWallShadow > 0 && (
          <Animated.View
            pointerEvents="none"
            style={[
              { position: "absolute", left: 0, right: 0, bottom: 0 },
              bottomShadowAnimStyle,
            ]}
          >
            <LinearGradient
              pointerEvents="none"
              colors={[
                "rgba(0,0,0,0)",
                `rgba(0,0,0,${cue.sideWallShadow * 0.30})`,
                `rgba(0,0,0,${cue.sideWallShadow})`,
              ]}
              locations={[0, 0.55, 1]}
              start={{ x: 0.5, y: 0 }}
              end={{ x: 0.5, y: 1 }}
              style={StyleSheet.absoluteFillObject}
            />
          </Animated.View>
        )}

        {/* INNER LIP — TOP. The single most important cue. */}
        {cue.innerLipShadow > 0 && (
          <Animated.View
            pointerEvents="none"
            style={[{ position: "absolute" }, innerLipTopAnimStyle]}
          >
            <LinearGradient
              pointerEvents="none"
              colors={[
                `rgba(0,0,0,${cue.innerLipShadow})`,
                `rgba(0,0,0,${cue.innerLipShadow * 0.35})`,
                "rgba(0,0,0,0)",
              ]}
              locations={[0, 0.45, 1]}
              start={{ x: 0.5, y: 0 }}
              end={{ x: 0.5, y: 1 }}
              style={StyleSheet.absoluteFillObject}
            />
          </Animated.View>
        )}

        {/* INNER LIP — LEFT. Recess on the left inner edge. */}
        {cue.innerLipShadow > 0 && (
          <Animated.View
            pointerEvents="none"
            style={[{ position: "absolute" }, innerLipLeftAnimStyle]}
          >
            <LinearGradient
              pointerEvents="none"
              colors={[
                `rgba(0,0,0,${cue.innerLipShadow * 0.7})`,
                `rgba(0,0,0,${cue.innerLipShadow * 0.25})`,
                "rgba(0,0,0,0)",
              ]}
              locations={[0, 0.45, 1]}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={StyleSheet.absoluteFillObject}
            />
          </Animated.View>
        )}

        {/* F1A — OUTER CHAMFER (animated path). */}
        {cue.outerChamfer > 0 && fw >= 3 && (
          <>
            <View
              pointerEvents="none"
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                right: 0,
                height: Math.max(1.2, fw * chamferFactor),
                backgroundColor: `rgba(255,255,255,${cue.outerChamfer})`,
              }}
            />
            <View
              pointerEvents="none"
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                bottom: 0,
                width: Math.max(1.2, fw * chamferFactor),
                backgroundColor: `rgba(255,255,255,${cue.outerChamfer * 0.65})`,
              }}
            />
          </>
        )}

        {/* F1A — CORNER OCCLUSION (animated path). */}
        {cue.cornerOcclusion > 0 && fw >= 3 && (() => {
          const cs = Math.max(8, fw * cornerOcclusionFactor);
          const c0 = `rgba(0,0,0,${cue.cornerOcclusion})`;
          const c1 = "rgba(0,0,0,0)";
          return (
            <>
              <View pointerEvents="none" style={{ position: "absolute", top: 0, left: 0, width: cs, height: cs }}>
                <LinearGradient colors={[c0, c1]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFillObject} />
              </View>
              <View pointerEvents="none" style={{ position: "absolute", top: 0, right: 0, width: cs, height: cs }}>
                <LinearGradient colors={[c0, c1]} start={{ x: 1, y: 0 }} end={{ x: 0, y: 1 }} style={StyleSheet.absoluteFillObject} />
              </View>
              <View pointerEvents="none" style={{ position: "absolute", bottom: 0, left: 0, width: cs, height: cs }}>
                <LinearGradient colors={[c0, c1]} start={{ x: 0, y: 1 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFillObject} />
              </View>
              <View pointerEvents="none" style={{ position: "absolute", bottom: 0, right: 0, width: cs, height: cs }}>
                <LinearGradient colors={[c0, c1]} start={{ x: 1, y: 1 }} end={{ x: 0, y: 0 }} style={StyleSheet.absoluteFillObject} />
              </View>
            </>
          );
        })()}
      </>
    );
  }

  // Static path — used by archetype cards and small swatches.
  // Multi-stop gradients keep the bevel transitions soft so depth reads
  // as physical diffusion, not as a hard linear ramp.
  if (fw < 3) return null;
  const sideWall = Math.max(4, fw * sideWallFactor);
  const lipDepth = Math.max(3, fw * innerLipFactor);
  return (
    <>
      {cue.topHighlight > 0 && (
        <LinearGradient
          pointerEvents="none"
          colors={[
            `rgba(255,255,255,${cue.topHighlight})`,
            `rgba(255,255,255,${cue.topHighlight * 0.25})`,
            "rgba(255,255,255,0)",
          ]}
          locations={[0, 0.4, 1]}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={{ position: "absolute", top: 0, left: 0, right: 0, height: fw }}
        />
      )}
      {cue.leftHighlight > 0 && (
        <LinearGradient
          pointerEvents="none"
          colors={[
            `rgba(255,255,255,${cue.leftHighlight})`,
            `rgba(255,255,255,${cue.leftHighlight * 0.25})`,
            "rgba(255,255,255,0)",
          ]}
          locations={[0, 0.4, 1]}
          start={{ x: 0, y: 0.5 }}
          end={{ x: 1, y: 0.5 }}
          style={{ position: "absolute", top: 0, bottom: 0, left: 0, width: fw }}
        />
      )}
      {cue.sideWallShadow > 0 && (
        <LinearGradient
          pointerEvents="none"
          colors={[
            "rgba(0,0,0,0)",
            `rgba(0,0,0,${cue.sideWallShadow * 0.30})`,
            `rgba(0,0,0,${cue.sideWallShadow})`,
          ]}
          locations={[0, 0.55, 1]}
          start={{ x: 0, y: 0.5 }}
          end={{ x: 1, y: 0.5 }}
          style={{ position: "absolute", top: 0, bottom: 0, right: 0, width: sideWall }}
        />
      )}
      {cue.sideWallShadow > 0 && (
        <LinearGradient
          pointerEvents="none"
          colors={[
            "rgba(0,0,0,0)",
            `rgba(0,0,0,${cue.sideWallShadow * 0.30})`,
            `rgba(0,0,0,${cue.sideWallShadow})`,
          ]}
          locations={[0, 0.55, 1]}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: sideWall }}
        />
      )}
      {cue.innerLipShadow > 0 && (
        <>
          <LinearGradient
            pointerEvents="none"
            colors={[
              `rgba(0,0,0,${cue.innerLipShadow})`,
              `rgba(0,0,0,${cue.innerLipShadow * 0.35})`,
              "rgba(0,0,0,0)",
            ]}
            locations={[0, 0.45, 1]}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={{ position: "absolute", top: fw, left: fw, right: fw, height: lipDepth }}
          />
          <LinearGradient
            pointerEvents="none"
            colors={[
              `rgba(0,0,0,${cue.innerLipShadow * 0.7})`,
              `rgba(0,0,0,${cue.innerLipShadow * 0.25})`,
              "rgba(0,0,0,0)",
            ]}
            locations={[0, 0.45, 1]}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={{ position: "absolute", top: fw, left: fw, bottom: fw, width: lipDepth }}
          />
        </>
      )}

      {/* F1A — OUTER CHAMFER (static path). */}
      {cue.outerChamfer > 0 && (
        <>
          <View
            pointerEvents="none"
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              height: Math.max(1.2, fw * chamferFactor),
              backgroundColor: `rgba(255,255,255,${cue.outerChamfer})`,
            }}
          />
          <View
            pointerEvents="none"
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              bottom: 0,
              width: Math.max(1.2, fw * chamferFactor),
              backgroundColor: `rgba(255,255,255,${cue.outerChamfer * 0.65})`,
            }}
          />
        </>
      )}

      {/* F1A — CORNER OCCLUSION (static path). */}
      {cue.cornerOcclusion > 0 && (() => {
        const cs = Math.max(8, fw * cornerOcclusionFactor);
        const c0 = `rgba(0,0,0,${cue.cornerOcclusion})`;
        const c1 = "rgba(0,0,0,0)";
        return (
          <>
            <View pointerEvents="none" style={{ position: "absolute", top: 0, left: 0, width: cs, height: cs }}>
              <LinearGradient colors={[c0, c1]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFillObject} />
            </View>
            <View pointerEvents="none" style={{ position: "absolute", top: 0, right: 0, width: cs, height: cs }}>
              <LinearGradient colors={[c0, c1]} start={{ x: 1, y: 0 }} end={{ x: 0, y: 1 }} style={StyleSheet.absoluteFillObject} />
            </View>
            <View pointerEvents="none" style={{ position: "absolute", bottom: 0, left: 0, width: cs, height: cs }}>
              <LinearGradient colors={[c0, c1]} start={{ x: 0, y: 1 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFillObject} />
            </View>
            <View pointerEvents="none" style={{ position: "absolute", bottom: 0, right: 0, width: cs, height: cs }}>
              <LinearGradient colors={[c0, c1]} start={{ x: 1, y: 1 }} end={{ x: 0, y: 0 }} style={StyleSheet.absoluteFillObject} />
            </View>
          </>
        );
      })()}
    </>
  );
}

export default memo(ProfileCues);
