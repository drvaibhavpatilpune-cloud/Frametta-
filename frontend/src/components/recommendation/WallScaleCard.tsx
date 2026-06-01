import React, { memo } from "react";
import { View, Text, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { Fonts } from "@/src/lib/theme";

/**
 * WallScaleCard — visual scale preview tile (Phase T3).
 *
 * One of three tiles surfaced on the Wall Size Recommendation screen
 * (Small Wall / Ideal Wall / Large Wall). Renders an editorial
 * elevation sketch — a wall outline with the framed artwork drawn to
 * proportional scale inside it — plus a verdict label.
 *
 * Visual language: museum-elevation drawing.
 *   • Wall: hairline-stroked rectangle on parchment ground.
 *   • Floor line: a single hairline at the bottom of the wall.
 *   • Artwork: solid charcoal rectangle at proportional scale,
 *     vertically centred on the wall.
 *   • Caption: editorial verdict + wall width in feet.
 *
 * No raw percentages exposed — verdict text is doing the work.
 */

export type WallScaleCardVerdict = "too-small" | "recommended" | "oversized";

export type WallScaleCardProps = {
  /** Tile width in points. */
  width: number;
  /** Headline above the elevation sketch. */
  label: string;
  /** Verdict copy displayed in a coloured pill below the sketch. */
  verdictLabel: string;
  verdict: WallScaleCardVerdict;
  /** Wall width in inches (for the "≈ X ft" caption). */
  wallWidthIn: number;
  /** Framed artwork width / height in inches (for proportional draw). */
  artworkWidthIn: number;
  artworkHeightIn: number;
};

const TILE_ASPECT = 1.1; // gentle portrait tile so the wall reads tall
const PAD = 18;
const WALL_HEIGHT_FT = 9; // assume ~9 ft ceiling for the elevation sketch

function WallScaleCard({
  width,
  label,
  verdictLabel,
  verdict,
  wallWidthIn,
  artworkWidthIn,
  artworkHeightIn,
}: WallScaleCardProps) {
  const height = width * TILE_ASPECT;
  const sketchAreaW = width - PAD * 2;
  const sketchAreaH = height * 0.62; // leave room for label + verdict

  // Wall is drawn at full sketch-area height, width proportional to
  // wall-inch span vs. the largest wall tile we'll show on the screen.
  // The caller normalises the three tiles against the same reference
  // span (the LARGE tile) so the SMALL tile reads visually smaller.
  // For self-contained rendering we use a baseline of 12 ft = sketchAreaW.
  const BASELINE_WALL_IN = 12 * 12;
  const wallScale = Math.min(1, wallWidthIn / BASELINE_WALL_IN);
  const wallDrawnW = sketchAreaW * Math.max(0.42, wallScale);
  const wallDrawnH = sketchAreaH * 0.92;

  // Artwork proportional to wall.
  const artScale = wallDrawnW / wallWidthIn; // pts per inch within this tile
  const artW = Math.max(8, artworkWidthIn * artScale);
  const artH = Math.max(8, artworkHeightIn * artScale);

  const verdictColors = VERDICT_COLORS[verdict];

  return (
    <View style={[styles.card, { width, height }]}>
      {/* Sketch area */}
      <View style={[styles.sketchArea, { height: sketchAreaH }]}>
        {/* Wall outline — centred horizontally inside the sketch area */}
        <View
          style={[
            styles.wall,
            {
              width: wallDrawnW,
              height: wallDrawnH,
            },
          ]}
        >
          {/* Floor line */}
          <View style={styles.floorLine} />
          {/* Artwork at proportional scale, vertically centred */}
          <View
            style={[
              styles.artwork,
              {
                width: artW,
                height: artH,
              },
            ]}
          />
        </View>
      </View>

      {/* Label */}
      <Text style={styles.label}>{label.toUpperCase()}</Text>

      {/* Verdict pill */}
      <View
        style={[
          styles.verdictPill,
          { backgroundColor: verdictColors.bg, borderColor: verdictColors.border },
        ]}
      >
        {verdict === "recommended" ? (
          <Ionicons name="checkmark" size={11} color={verdictColors.fg} />
        ) : verdict === "too-small" ? (
          <Ionicons name="alert-circle-outline" size={11} color={verdictColors.fg} />
        ) : (
          <Ionicons name="expand-outline" size={11} color={verdictColors.fg} />
        )}
        <Text style={[styles.verdictTxt, { color: verdictColors.fg }]}>
          {verdictLabel.toUpperCase()}
        </Text>
      </View>

      {/* Wall width caption */}
      <Text style={styles.captionTxt}>
        {formatFeet(wallWidthIn)} wall
      </Text>
    </View>
  );
}

function formatFeet(inches: number): string {
  const ft = inches / 12;
  if (ft >= 1) {
    const rounded = Math.round(ft * 2) / 2;
    return rounded === Math.floor(rounded)
      ? `${rounded.toFixed(0)} ft`
      : `${rounded.toFixed(1)} ft`;
  }
  return `${Math.round(inches)} in`;
}

const VERDICT_COLORS: Record<
  WallScaleCardVerdict,
  { bg: string; border: string; fg: string }
> = {
  "too-small": { bg: "#F5E9E2", border: "#E0C4B0", fg: "#7A3B1F" },
  recommended: { bg: "#E8EDE3", border: "#B7C5A6", fg: "#3D5128" },
  oversized: { bg: "#EDE6DA", border: "#C7B898", fg: "#6E5A2E" },
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: "#FBF7EE",
    borderRadius: 4,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#D4CCBC",
    paddingHorizontal: PAD,
    paddingVertical: 14,
    alignItems: "center",
    overflow: "hidden",
  },
  sketchArea: {
    width: "100%",
    alignItems: "center",
    justifyContent: "flex-end",
  },
  wall: {
    borderWidth: 0.5,
    borderColor: "#1A1817",
    backgroundColor: "#F5F0E5",
    position: "relative",
    alignItems: "center",
    justifyContent: "center",
  },
  floorLine: {
    position: "absolute",
    left: -6,
    right: -6,
    bottom: -1,
    height: 1,
    backgroundColor: "#1A1817",
  },
  artwork: {
    backgroundColor: "#1A1817",
    borderRadius: 1,
    // Subtle drop-shadow to read as a hung piece.
    boxShadow: "0px 2px 4px rgba(0,0,0,0.18)" as any,
  },
  label: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 9,
    letterSpacing: 2.4,
    color: "#6E665C",
    marginTop: 10,
  },
  verdictPill: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    marginTop: 6,
    gap: 4,
  },
  verdictTxt: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 9,
    letterSpacing: 1.4,
  },
  captionTxt: {
    fontFamily: Fonts.body,
    fontSize: 10,
    letterSpacing: 0.4,
    color: "#8A8378",
    marginTop: 4,
  },
});

export default memo(WallScaleCard);
