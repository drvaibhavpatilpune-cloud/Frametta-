import React, { useMemo } from "react";
import { View, StyleSheet, Platform } from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";

import { Colors } from "@/src/lib/theme";
import type { FrameOption } from "@/src/lib/api";
import {
  getProfileCue,
  getSideWallDepthFactor,
  getInnerLipDepthFactor,
} from "@/src/lib/frameProfile";
import type { FrameMaterial } from "@/src/lib/frameProfile";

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
// Calibration lives in /src/lib/frameProfile.ts — single source of truth so
// the catalogue thumbnail, the editor preview, and the export pipeline all
// render the SAME physical profile language. Identical cue intensities,
// identical lighting direction, identical material behaviour.

// Profile thickness in pixels-per-defaultWidth-unit. Bronze (22 units)
// renders ~95 px thick → frame dominates the thumbnail. Aluminum (6 units)
// renders ~26 px → razor precision identity reads.
const REFERENCE_FRAME_PX = 95;
const REFERENCE_DEFAULT_WIDTH = 22;

// ─── CATALOGUE READABILITY UPGRADE ──────────────────────────────────
// The catalogue thumbnail is the surface where the frame's physical
// identity must read INSTANTLY (<100 ms glance) at a small size. Two
// levers compensate for that smallness:
//
//   ZOOM — how tightly we crop into the corner. Higher = more frame
//   visible per pixel = stronger profile readability. 4.0 means the
//   thumbnail shows ~25% of the corner area; the frame itself
//   dominates the card while still revealing where it meets the mat.
//
//   THUMB_CUE_BOOST — a thumbnail-only multiplier on the directional
//   cue alphas from frameProfile.ts. The editor calibration is tuned
//   for restraint at large scale; thumbnails need a touch more
//   contour energy to read as physical at thumbnail scale. The boost
//   is small (1.45×) — enough to lift the silhouette out of the cream
//   background, never enough to feel glossy or game-rendered.
const ZOOM = 4.0;
const THUMB_CUE_BOOST = 1.45;

function FrameCornerPreviewImpl({ frame, size = 130, selected }: Props) {
  const scale = REFERENCE_FRAME_PX / REFERENCE_DEFAULT_WIDTH;
  const fw = Math.max(4, frame.defaultWidth * scale);
  // Mat in the thumbnail is intentionally narrower than in the editor
  // (0.5 → 0.35) so the FRAME becomes the hero — the user is browsing
  // for a moulding, not a mat. The mat still appears as a sliver of
  // cream against the photo stand-in, just not dominating the corner.
  const mw = (frame.matWidth || 0) * scale * 0.35;
  const linerWidth = ((frame as any).linerWidth || 0) * scale;
  const linerColor = (frame as any).linerColor as string | undefined;
  const floatGap = ((frame as any).floatGap || 0) * scale;
  const outerRadius = (frame as any).outerRadius || 0;
  const material = (frame as any).material as FrameMaterial;
  const profileDepth = (frame as any).profileDepth as
    | "slim"
    | "medium"
    | "gallery"
    | undefined;

  // ─── THUMBNAIL-SPECIFIC CUE BOOST ─────────────────────────────────
  // The editor calibration in frameProfile.ts is tuned for restraint
  // at large rendering scale. At thumbnail scale the SAME physical
  // profile would read flat because the cues compete with a smaller
  // pixel canvas. We multiply each cue by THUMB_CUE_BOOST (1.45×)
  // here only — the editor and export pipelines still see the unboosted
  // calibration, so the realism language stays unified while the
  // catalogue gains the readability it needs.
  const baseCue = getProfileCue(material);
  const cue = {
    topHighlight: Math.min(0.4, baseCue.topHighlight * THUMB_CUE_BOOST),
    leftHighlight: Math.min(0.3, baseCue.leftHighlight * THUMB_CUE_BOOST),
    sideWallShadow: Math.min(0.45, baseCue.sideWallShadow * THUMB_CUE_BOOST),
    innerLipShadow: Math.min(0.45, baseCue.innerLipShadow * THUMB_CUE_BOOST),
    mitreOpacity: Math.min(0.30, baseCue.mitreOpacity * THUMB_CUE_BOOST),
  };

  // Material-specific overlay opacities (mirrors FramedPhoto).
  // MICRO-LIGHTING: walnut grain pulled 0.30 → 0.24 so the dark wood
  // absorbs light into tonal depth rather than reading as surface noise.
  const woodOpacity =
    material === "natural-oak" ? 0.22 :
    material === "dark-walnut" ? 0.24 :
    material === "white-ash"   ? 0.10 : 0;
  const showAluminumSheen = material === "matte-aluminum";
  const showBronzeSheen = material === "antique-bronze";

  const innerSize = useMemo(() => size * ZOOM, [size]);

  // Depth cue widths — proportional to frame thickness so the same
  // recognizability logic holds across slim aluminum and thick bronze.
  // Multipliers come from the shared frameProfile module so the editor
  // and the thumbnail behave identically.
  const innerLipDepth = Math.max(5, fw * getInnerLipDepthFactor(profileDepth));
  const sideWallDepth = Math.max(8, fw * getSideWallDepthFactor(profileDepth));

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
                "rgba(255,255,255,0.04)",
                "rgba(255,255,255,0)",
                "rgba(255,255,255,0.03)",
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
                  "rgba(245,232,215,0)",
                  "rgba(245,232,215,0.06)",
                  "rgba(245,232,215,0)",
                ]}
                locations={[0, 0.5, 1]}
                start={{ x: 0, y: 0.5 }}
                end={{ x: 1, y: 0.5 }}
                style={StyleSheet.absoluteFillObject}
              />
              <LinearGradient
                pointerEvents="none"
                colors={["rgba(25,18,5,0.14)", "rgba(0,0,0,0)"]}
                start={{ x: 0, y: 0 }}
                end={{ x: 0.55, y: 0.55 }}
                style={StyleSheet.absoluteFillObject}
              />
            </>
          )}

          {/* ─── PHYSICAL DEPTH CUES (the recognizability layer) ───────
              Multi-stop gradients (3 stops, eased falloff) are the
              micro-lighting refinement — they replace the old linear
              ramps so transitions feel diffuse and physical instead
              of hard. Identical math is used in FramedPhoto so the
              SAME profile renders the SAME way across thumbnail,
              editor, and export. */}

          {/* Top-face directional highlight — light from above lands on
              the top moulding face. Stops halfway down the frame band. */}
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
                `rgba(255,255,255,${cue.leftHighlight * 0.25})`,
                "rgba(255,255,255,0)",
              ]}
              locations={[0, 0.4, 1]}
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
              colors={[
                "rgba(0,0,0,0)",
                `rgba(0,0,0,${cue.sideWallShadow * 0.30})`,
                `rgba(0,0,0,${cue.sideWallShadow})`,
              ]}
              locations={[0, 0.55, 1]}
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
              colors={[
                "rgba(0,0,0,0)",
                `rgba(0,0,0,${cue.sideWallShadow * 0.30})`,
                `rgba(0,0,0,${cue.sideWallShadow})`,
              ]}
              locations={[0, 0.55, 1]}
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
              edge so it reads as a physical recess, not a print line.
              Multi-stop falloff (item 5 of micro-lighting) keeps the
              recess soft — dense at onset, gently fading. */}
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
                  `rgba(0,0,0,${cue.innerLipShadow * 0.25})`,
                  "rgba(0,0,0,0)",
                ]}
                locations={[0, 0.45, 1]}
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

          {/* Inner crisp edge — slightly stronger than a hairline so the
              physical separation between frame and mat reads clearly at
              thumbnail scale. The bevelColor per frame keeps the hue
              material-appropriate (warm for wood, neutral for metal). */}
          <View
            pointerEvents="none"
            style={[
              styles.innerHairline,
              { borderColor: frame.bevelColor ?? "rgba(0,0,0,0.45)" },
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
  // Slightly more pronounced corner-drop shadow under the frame body
  // itself (separate from the card shadow) so the frame reads as a
  // physical object resting against the cream surface, not painted on.
  // Lifted from radius 10 / opacity 0.10 → radius 14 / opacity 0.14.
  outerShadow: {
    position: "absolute",
    top: 0,
    left: 0,
    ...Platform.select({
      ios: {
        shadowColor: "#000",
        shadowOpacity: 0.14,
        shadowRadius: 14,
        shadowOffset: { width: 0, height: 8 },
      },
      android: { elevation: 8 },
      default: {
        // @ts-ignore web-only
        boxShadow: "0 8px 16px rgba(0,0,0,0.14)",
      },
    }),
  },
  photoStandIn: {
    flex: 1,
    backgroundColor: "rgba(40, 32, 22, 0.18)",
  },
  // 0.75px inner hairline — heavier than StyleSheet.hairlineWidth
  // (typically 0.33 / 0.5px) so the physical separation between the
  // moulding's inner lip and the mat reads at thumbnail scale.
  // Below 0.75 the edge dissolves; above 1 it starts looking drawn.
  innerHairline: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderWidth: 0.75,
  },
});

export default React.memo(FrameCornerPreviewImpl);
