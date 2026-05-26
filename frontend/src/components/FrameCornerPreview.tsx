import React, { useMemo } from "react";
import { View, StyleSheet, Platform } from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";

import { Colors } from "@/src/lib/theme";
import type { FrameOption } from "@/src/lib/api";

/**
 * FrameCornerPreview — a thumbnail that focuses on the frame's CORNER so
 * the user can read the silhouette, profile depth, bevel, liner, float
 * gap, and material at a glance. Inspired by professional moulding-shop
 * catalogues where the corner sample is the universal hero.
 *
 * Render strategy: a clipped square canvas with an oversized frame
 * composition positioned at top-left. Only the top-left corner of the
 * frame is visible, scaled up so every material detail reads clearly.
 *
 * Lighting / scale / background are IDENTICAL across all 5 frames →
 * catalogue coherence. The only thing that changes is the frame itself.
 */
const WOOD_GRAIN_URL =
  "https://images.unsplash.com/photo-1597078914192-c4eaa86fee2c?w=600&q=70";

type Props = {
  frame: FrameOption;
  size?: number; // square thumbnail size, defaults to 130
  selected?: boolean;
};

/**
 * The corner preview renders the frame at a fixed PHYSICAL scale (in
 * px-equivalent), then clips to the thumbnail viewport. This means the
 * thicker the actual frame, the thicker it reads in the thumbnail —
 * exactly what the recognizability brief asks for.
 */
const REFERENCE_FRAME_PX = 78; // pixel-equivalent reference for a fw=22 (bronze) frame
const REFERENCE_DEFAULT_WIDTH = 22; // bronze is the thickest frame in the catalogue

function FrameCornerPreviewImpl({ frame, size = 130, selected }: Props) {
  // Map the frame.defaultWidth → visible corner thickness in the thumb.
  // Bronze (22) → 78 px → strong gallery presence
  // Aluminum (6) → 21 px → razor precision
  const scale = REFERENCE_FRAME_PX / REFERENCE_DEFAULT_WIDTH;
  const fw = Math.max(3, frame.defaultWidth * scale);
  const mw = (frame.matWidth || 0) * scale * 0.6; // mat compressed slightly so the FRAME stays hero
  const linerWidth = ((frame as any).linerWidth || 0) * scale;
  const linerColor = (frame as any).linerColor as string | undefined;
  const floatGap = ((frame as any).floatGap || 0) * scale;
  const outerRadius = (frame as any).outerRadius || 0;
  const material = (frame as any).material as string | null | undefined;

  // The frame composition is rendered at ~2.2× the thumbnail size and
  // anchored top-left, so the visible quadrant is the top-left corner.
  const innerSize = useMemo(() => size * 2.4, [size]);

  // Material-specific overlay opacities (mirrors FramedPhoto so the
  // corner reads the same character as the editor's full preview).
  const woodOpacity =
    material === "natural-oak" ? 0.22 :
    material === "dark-walnut" ? 0.30 :
    material === "white-ash"   ? 0.10 : 0;
  const showAluminumSheen = material === "matte-aluminum";
  const showBronzeSheen = material === "antique-bronze";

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
      {/* The oversized corner composition. position:absolute + top/left:0
          anchors the top-left of the frame at the canvas top-left, so the
          visible quadrant shows the corner geometry. */}
      <View
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: innerSize,
          height: innerSize,
        }}
      >
        {/* Outer subtle drop shadow — uniform across all frames for
            catalogue coherence (lighting consistency). */}
        <View style={[styles.outerShadow, { width: innerSize, height: innerSize }]} />

        {/* Frame layer — outerRadius softens oak/ash subtly */}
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
          {/* Material overlays — only visible on the frame ring because
              the inner content (mat) covers the central region. */}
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

          {/* Float gap (Scandinavian Ash) — thin "air" ring between the
              frame and the mat, suggesting an architectural floater. */}
          {floatGap > 0 ? (
            <View
              style={{
                width: innerSize - 2 * fw,
                height: innerSize - 2 * fw,
                padding: floatGap,
                backgroundColor: Colors.bg, // wall colour reads through
                position: "relative",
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

          {/* Top bevel highlight — UNIFORM across frames (lighting
              consistency). Material colour modulates how strong it reads. */}
          <LinearGradient
            pointerEvents="none"
            colors={["rgba(255,255,255,0.18)", "rgba(255,255,255,0)"]}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              top: 0,
              height: Math.max(2, fw * 0.22),
            }}
          />
          {/* 1px inner crisp edge */}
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
  // Stepped liner (Museum Heritage bronze) — a thin coloured ring
  // BETWEEN the frame and the mat, giving the collector-style profile.
  const linerContent = (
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
        {/* The "photo" stand-in is intentionally minimal — a subtle
            darker rectangle suggesting artwork, never distracting. The
            frame is the hero here, not the photo. */}
        <View style={styles.photoStandIn} />
      </View>
    </View>
  );
  if (linerWidth > 0) {
    return linerContent;
  }
  // No liner — render the mat directly.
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
