/**
 * CaptionOverlay — Roadmap §P2
 *
 * Elegant gallery-grade "sales sheet" caption baked over the bottom-
 * left corner of the Mockup Studio canvas. The overlay is rendered
 * INSIDE the `canvasShotRef` View, so `react-native-view-shot`
 * captures it natively when the user taps "Share to Socials".
 *
 * Typography:
 *   · Title  → elegant serif (Georgia on iOS, serif on Android), 600
 *   · Meta   → fine sans-serif tracked-out caps, 200, letterSpacing 1.4
 *   · Price  → tabular numerals, gold tint
 *
 * Visual treatment:
 *   · Off-black gradient backdrop with subtle gold hairline rule
 *   · Auto-hides any empty fields so partial captions still read clean
 *   · Anchored at bottom-LEFT with 18 px padding for breathing room
 */
import React from "react";
import { View, Text, StyleSheet, Platform } from "react-native";

import { Gallery as HOME } from "@/src/lib/theme";

export type CaptionData = {
  title: string;
  dimensions: string;
  medium: string;
  price: string;
};

export type CaptionOverlayProps = {
  data: CaptionData;
  /** Canvas width (px). Caption max-width = 62% of canvas. */
  canvasWidth: number;
  testID?: string;
};

const SERIF_FAMILY = Platform.select({
  ios: "Georgia",
  android: "serif",
  default: "serif",
});

export default function CaptionOverlay({
  data,
  canvasWidth,
  testID,
}: CaptionOverlayProps) {
  const { title, dimensions, medium, price } = data;

  const hasAnything =
    title.trim() || dimensions.trim() || medium.trim() || price.trim();
  if (!hasAnything) return null;

  // Build the middle "meta line" by joining present-only segments
  // so an artist can ship "title only" or "title + price" cleanly.
  const metaSegments = [dimensions.trim(), medium.trim()].filter(Boolean);
  const metaLine = metaSegments.join("  ·  ");

  return (
    <View
      style={[
        styles.wrap,
        { maxWidth: Math.round(canvasWidth * 0.62) },
      ]}
      pointerEvents="none"
      testID={testID || "canvas-caption-overlay"}
    >
      {/* Soft off-black card body with a 1 px gold hairline rule.
          Box-shadow gives it lift off the artwork without competing
          with the existing ambient drop shadows on the frame. */}
      <View style={styles.card}>
        {title.trim() ? (
          <Text
            style={[styles.title, { fontFamily: SERIF_FAMILY }]}
            numberOfLines={2}
          >
            {title.trim()}
          </Text>
        ) : null}

        {metaLine ? (
          <Text style={styles.meta} numberOfLines={1}>
            {metaLine}
          </Text>
        ) : null}

        {price.trim() ? (
          <View style={styles.priceRow}>
            <View style={styles.goldRule} />
            <Text style={styles.price}>{price.trim()}</Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: "absolute",
    left: 18,
    bottom: 18,
    zIndex: 30,
  },
  card: {
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 6,
    backgroundColor: "rgba(8,8,10,0.78)",
    borderLeftWidth: 2,
    borderLeftColor: HOME.gold,
    shadowColor: "#000",
    shadowOpacity: 0.35,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  title: {
    color: "#FAF8F2",
    fontSize: 16,
    fontWeight: "600",
    lineHeight: 20,
    letterSpacing: 0.2,
  },
  meta: {
    marginTop: 4,
    color: "rgba(250,248,242,0.78)",
    fontSize: 10,
    fontWeight: "500",
    letterSpacing: 1.4,
    textTransform: "uppercase",
  },
  priceRow: {
    marginTop: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  goldRule: {
    width: 16,
    height: 1.2,
    backgroundColor: HOME.gold,
    opacity: 0.85,
  },
  price: {
    color: HOME.gold,
    fontSize: 13,
    fontWeight: "700",
    letterSpacing: 0.6,
    fontVariant: ["tabular-nums"],
  },
});
