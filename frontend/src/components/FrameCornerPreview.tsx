import React, { useMemo } from "react";
import { View, StyleSheet, Platform } from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";

import { Colors } from "@/src/lib/theme";
import type { FrameOption } from "@/src/lib/api";

/**
 * FrameCornerPreview v2 — physical profile rendering.
 *
 * What changed from v1: the thumbnail no longer just shows a coloured
 * band. It now renders the moulding as a dimensional object with:
 *
 *   • directional top-face highlight (light from top-left, consistent
 *     across the catalogue → professional coherence)
 *   • lit left side wall
 *   • shadowed right & bottom side walls (moulding depth)
 *   • mitre seam at the 45° corner (two mouldings joining)
 *   • inner-lip recess shadow where the frame steps down to the mat
 *
 * Each material has its own calibration of those cue intensities so
 * the FRAME SILHOUETTE reads instantly, even at small thumbnail size.
 *
 * Aluminum   — bright top highlight, no inner lip (machined single piece)
 * Oak        — soft rolled top, visible warm inner lip, faint mitre
 * Ash        — pale top, no inner lip (float gap handles the recess)
 * Walnut     — subtle top, STRONG inner lip + deep side walls
 * Bronze     — metallic top, visible mitre, stepped inner lip (liner)
 *
 * Lighting direction is FIXED for all frames → catalogue coherence.
 */
const WOOD_GRAIN_URL =
  "https://images.unsplash.com/photo-1597078914192-c4eaa86fee2c?w=600&q=70";

type Props = {
  frame: FrameOption;
  size?: number;
  selected?: boolean;
};

// ─── Per-material profile cue calibration ────────────────────────────────
// These numbers are the visible knobs of recognizability. Tune carefully —
// even a 0.04 alpha bump can tip a frame from "flat" to "physical".
type ProfileCue = {
  topHighlight: number;       // top-face directional light (0..1 alpha)
  leftHighlight: number;       // left-face directional light
  sideWallShadow: number;     // right + bottom darken (depth cue)
  innerLipShadow: number;     // recess shadow on mat at inner frame edge
  mitreOpacity: number;       // 45° corner seam shadow
};

function getProfileCue(material: string | null | undefined): ProfileCue {
  switch (material) {
    case "matte-aluminum":
      // Anodised — catches a clean light, machined single piece (no
      // mitre seam, no inner lip recess). Razor edges read crisp.
      return {
        topHighlight: 0.18,
        leftHighlight: 0.10,
        sideWallShadow: 0.10,
        innerLipShadow: 0,
        mitreOpacity: 0,
      };
    case "natural-oak":
      // Rolled rounded outer + visible inner lip warmth + faint mitre
      // where two oak mouldings meet at 45°. Soft Nordic light.
      return {
        topHighlight: 0.11,
        leftHighlight: 0.07,
        sideWallShadow: 0.16,
        innerLipShadow: 0.18,
        mitreOpacity: 0.10,
      };
    case "white-ash":
      // Airy pale — minimal directional cues, no inner lip recess
      // because the float gap (rendered separately) handles that role.
      return {
        topHighlight: 0.09,
        leftHighlight: 0.05,
        sideWallShadow: 0.10,
        innerLipShadow: 0,
        mitreOpacity: 0.06,
      };
    case "dark-walnut":
      // Deep cinematic mass — STRONG inner lip + heavy side walls so
      // the frame reads as substantial collector-grade moulding.
      return {
        topHighlight: 0.08,
        leftHighlight: 0.05,
        sideWallShadow: 0.30,
        innerLipShadow: 0.32,
        mitreOpacity: 0.18,
      };
    case "antique-bronze":
      // Patinated metal + collector-style stepped inner lip — both the
      // moulding face AND the inner liner read as raised contours.
      return {
        topHighlight: 0.15,
        leftHighlight: 0.09,
        sideWallShadow: 0.20,
        innerLipShadow: 0.22,
        mitreOpacity: 0.15,
      };
    default:
      return {
        topHighlight: 0.10,
        leftHighlight: 0.06,
        sideWallShadow: 0.16,
        innerLipShadow: 0.16,
        mitreOpacity: 0.08,
      };
  }
}

// Profile thickness in pixels-per-defaultWidth-unit. Bronze (22 units)
// renders ~95 px thick → frame dominates the thumbnail. Aluminum (6 units)
// renders ~26 px → razor precision identity reads.
const REFERENCE_FRAME_PX = 95;
const REFERENCE_DEFAULT_WIDTH = 22;
const ZOOM = 3.2; // closer corner crop than v1 (was 2.4)

function FrameCornerPreviewImpl({ frame, size = 130, selected }: Props) {
  const scale = REFERENCE_FRAME_PX / REFERENCE_DEFAULT_WIDTH;
  const fw = Math.max(4, frame.defaultWidth * scale);
  const mw = (frame.matWidth || 0) * scale * 0.5;
  const linerWidth = ((frame as any).linerWidth || 0) * scale;
  const linerColor = (frame as any).linerColor as string | undefined;
  const floatGap = ((frame as any).floatGap || 0) * scale;
  const outerRadius = (frame as any).outerRadius || 0;
  const material = (frame as any).material as string | null | undefined;
  const cue = getProfileCue(material);

  // Material-specific overlay opacities (mirrors FramedPhoto).
  const woodOpacity =
    material === "natural-oak" ? 0.22 :
    material === "dark-walnut" ? 0.30 :
    material === "white-ash"   ? 0.10 : 0;
  const showAluminumSheen = material === "matte-aluminum";
  const showBronzeSheen = material === "antique-bronze";

  const innerSize = useMemo(() => size * ZOOM, [size]);

  // Depth cue widths — proportional to frame thickness so the same
  // recognizability logic holds across slim aluminum and thick bronze.
  const innerLipDepth = Math.max(5, fw * 0.18);
  const sideWallDepth = Math.max(8, fw * 0.45);

  return (
    <View
      style={[
        styles.canvas,
        {
          width: size,
          height: size,
          borderColor: selected ? Colors.accent : "rgba(0,0,0,0.06)",
        },
      ]}
    >
      <View
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: innerSize,
          height: innerSize,
        }}
      >
        {/* Uniform soft drop shadow — consistent lighting across all 5 */}
        <View style={[styles.outerShadow, { width: innerSize, height: innerSize }]} />

        {/* Frame body */}
        <View
          style={{
            width: innerSize,
            height: innerSize,
            padding: fw,
            backgroundColor: frame.color,
            borderRadius: outerRadius,
            overflow: "hidden",
            position: "relative",
          }}
        >
          {/* Material overlay — wood grain / aluminum sheen / bronze patina.
              Mounted as full-fill but only visible on the frame ring
              because the mat (rendered next) covers the centre. */}
          {woodOpacity > 0 && (
            <Image
              source={{ uri: WOOD_GRAIN_URL }}
              style={[StyleSheet.absoluteFillObject, { opacity: woodOpacity }]}
              contentFit="cover"
              cachePolicy="memory-disk"
              recyclingKey="corner-wood"
              pointerEvents="none"
            />
          )}
          {showAluminumSheen && (
            <LinearGradient
              pointerEvents="none"
              colors={[
                "rgba(255,255,255,0.06)",
                "rgba(255,255,255,0)",
                "rgba(255,255,255,0.04)",
              ]}
              locations={[0, 0.5, 1]}
              start={{ x: 0, y: 0 }}
              end={{ x: 0, y: 1 }}
              style={StyleSheet.absoluteFillObject}
            />
          )}
          {showBronzeSheen && (
            <>
              <LinearGradient
                pointerEvents="none"
                colors={[
                  "rgba(255,235,210,0)",
                  "rgba(255,235,210,0.08)",
                  "rgba(255,235,210,0)",
                ]}
                locations={[0, 0.5, 1]}
                start={{ x: 0, y: 0.5 }}
                end={{ x: 1, y: 0.5 }}
                style={StyleSheet.absoluteFillObject}
              />
              <LinearGradient
                pointerEvents="none"
                colors={["rgba(25,18,5,0.18)", "rgba(0,0,0,0)"]}
                start={{ x: 0, y: 0 }}
                end={{ x: 0.55, y: 0.55 }}
                style={StyleSheet.absoluteFillObject}
              />
            </>
          )}

          {/* ─── PHYSICAL DEPTH CUES (the recognizability layer) ─────── */}

          {/* Top-face directional highlight — light from above lands on
              the top moulding face. Stops halfway down the frame band. */}
          {cue.topHighlight > 0 && (
            <LinearGradient
              pointerEvents="none"
              colors={[
                `rgba(255,255,255,${cue.topHighlight})`,
                "rgba(255,255,255,0)",
              ]}
              start={{ x: 0.5, y: 0 }}
              end={{ x: 0.5, y: 1 }}
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                right: 0,
                height: fw,
              }}
            />
          )}

          {/* Left-face highlight — top-left light source also lights the
              left moulding face. Subtler than the top (single key light). */}
          {cue.leftHighlight > 0 && (
            <LinearGradient
              pointerEvents="none"
              colors={[
                `rgba(255,255,255,${cue.leftHighlight})`,
                "rgba(255,255,255,0)",
              ]}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={{
                position: "absolute",
                top: 0,
                bottom: 0,
                left: 0,
                width: fw,
              }}
            />
          )}

          {/* Right side-wall shadow — opposite the key light, the right
              moulding face falls into shadow. Depth perception. */}
          {cue.sideWallShadow > 0 && (
            <LinearGradient
              pointerEvents="none"
              colors={["rgba(0,0,0,0)", `rgba(0,0,0,${cue.sideWallShadow})`]}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={{
                position: "absolute",
                top: 0,
                bottom: 0,
                right: 0,
                width: sideWallDepth,
              }}
            />
          )}

          {/* Bottom side-wall shadow — light fades as we move down. */}
          {cue.sideWallShadow > 0 && (
            <LinearGradient
              pointerEvents="none"
              colors={["rgba(0,0,0,0)", `rgba(0,0,0,${cue.sideWallShadow})`]}
              start={{ x: 0.5, y: 0 }}
              end={{ x: 0.5, y: 1 }}
              style={{
                position: "absolute",
                left: 0,
                right: 0,
                bottom: 0,
                height: sideWallDepth,
              }}
            />
          )}

          {/* Mitre seam — 45° diagonal at the top-left corner where two
              moulding sticks meet. The thin diagonal "cut" reads as
              craftsmanship. Subtle — easy to miss but hard to fake. */}
          {cue.mitreOpacity > 0 && (
            <View
              pointerEvents="none"
              style={{
                position: "absolute",
                top: -fw * 0.3,
                left: -fw * 0.3,
                width: fw * 0.7,
                height: 1.5,
                transform: [{ rotate: "45deg" }],
                backgroundColor: `rgba(0,0,0,${cue.mitreOpacity})`,
                transformOrigin: "left center",
              }}
            />
          )}

          {/* Inner stack — liner (bronze) → floatGap (ash) → mat → photo */}
          {floatGap > 0 ? (
            <View
              style={{
                width: innerSize - 2 * fw,
                height: innerSize - 2 * fw,
                padding: floatGap,
                backgroundColor: Colors.bg,
              }}
            >
              {renderInnerStack({
                innerSize,
                fw,
                mw,
                linerWidth,
                linerColor,
                matColor: frame.matColor,
                floatGap,
              })}
            </View>
          ) : (
            renderInnerStack({
              innerSize,
              fw,
              mw,
              linerWidth,
              linerColor,
              matColor: frame.matColor,
              floatGap: 0,
            })
          )}

          {/* Inner-lip recess shadow — the STRONG "this is a real frame"
              cue. A thin dark band at the inner edge of the moulding
              where it steps down into the mat. Overlays the mat's outer
              edge so it reads as a physical recess, not a print line. */}
          {cue.innerLipShadow > 0 && (
            <>
              <LinearGradient
                pointerEvents="none"
                colors={[
                  `rgba(0,0,0,${cue.innerLipShadow})`,
                  "rgba(0,0,0,0)",
                ]}
                start={{ x: 0.5, y: 0 }}
                end={{ x: 0.5, y: 1 }}
                style={{
                  position: "absolute",
                  top: fw,
                  left: fw,
                  right: fw,
                  height: innerLipDepth,
                }}
              />
              <LinearGradient
                pointerEvents="none"
                colors={[
                  `rgba(0,0,0,${cue.innerLipShadow * 0.7})`,
                  "rgba(0,0,0,0)",
                ]}
                start={{ x: 0, y: 0.5 }}
                end={{ x: 1, y: 0.5 }}
                style={{
                  position: "absolute",
                  top: fw,
                  left: fw,
                  bottom: fw,
                  width: innerLipDepth,
                }}
              />
            </>
          )}

          {/* 1px inner crisp edge — clean separation between frame and mat */}
          <View
            pointerEvents="none"
            style={[
              styles.innerHairline,
              { borderColor: frame.bevelColor ?? "rgba(0,0,0,0.4)" },
            ]}
          />
        </View>
      </View>
    </View>
  );
}

function renderInnerStack({
  innerSize,
  fw,
  mw,
  linerWidth,
  linerColor,
  matColor,
  floatGap,
}: {
  innerSize: number;
  fw: number;
  mw: number;
  linerWidth: number;
  linerColor: string | undefined;
  matColor: string;
  floatGap: number;
}) {
  if (linerWidth > 0) {
    return (
      <View
        style={{
          width: innerSize - 2 * (fw + floatGap),
          height: innerSize - 2 * (fw + floatGap),
          padding: linerWidth,
          backgroundColor: linerColor ?? "transparent",
        }}
      >
        <View
          style={{
            width: innerSize - 2 * (fw + floatGap + linerWidth),
            height: innerSize - 2 * (fw + floatGap + linerWidth),
            padding: mw,
            backgroundColor: matColor,
          }}
        >
          <View style={styles.photoStandIn} />
        </View>
      </View>
    );
  }
  return (
    <View
      style={{
        width: innerSize - 2 * (fw + floatGap),
        height: innerSize - 2 * (fw + floatGap),
        padding: mw,
        backgroundColor: matColor,
      }}
    >
      <View style={styles.photoStandIn} />
    </View>
  );
}

const styles = StyleSheet.create({
  canvas: {
    backgroundColor: Colors.surface,
    overflow: "hidden",
    borderWidth: 1,
    position: "relative",
    ...Platform.select({
      ios: {
        shadowColor: "#000",
        shadowOpacity: 0.06,
        shadowRadius: 6,
        shadowOffset: { width: 0, height: 2 },
      },
      android: { elevation: 2 },
      default: {
        // @ts-ignore web-only
        boxShadow: "0 2px 6px rgba(0,0,0,0.06)",
      },
    }),
  },
  outerShadow: {
    position: "absolute",
    top: 0,
    left: 0,
    ...Platform.select({
      ios: {
        shadowColor: "#000",
        shadowOpacity: 0.10,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: 6 },
      },
      android: { elevation: 6 },
      default: {
        // @ts-ignore web-only
        boxShadow: "0 6px 12px rgba(0,0,0,0.10)",
      },
    }),
  },
  photoStandIn: {
    flex: 1,
    backgroundColor: "rgba(40, 32, 22, 0.18)",
  },
  innerHairline: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderWidth: StyleSheet.hairlineWidth,
  },
});

export default React.memo(FrameCornerPreviewImpl);
