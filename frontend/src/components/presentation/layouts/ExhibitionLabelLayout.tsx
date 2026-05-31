import React, { memo } from "react";
import { View, Text, StyleSheet } from "react-native";

import { Fonts } from "@/src/lib/theme";
import {
  effectiveArtist,
  effectiveTitle,
  effectiveYear,
  formatDimensions,
  formatMaterial,
  type KitProjectSnapshot,
} from "@/src/components/presentation/kitFormatting";

/**
 * ExhibitionLabelLayout — museum wall label.
 *
 * Pattern reference (from product brief):
 *
 *   DR ASHWINI PATIL          ← artist, small caps, letter-spaced
 *
 *   Beautiful                 ← title, italic display
 *
 *   2026                      ← year, regular
 *   Oil on Canvas             ← medium, regular
 *   20 × 24 in                ← dimensions, regular
 *   Collection Name           ← collection, italic
 *
 * Single column, left-aligned, with deliberate breathing space
 * between each line. Designed to read like the small white card
 * mounted beside a museum painting — the user can print this and
 * pin it next to their work for a studio visit, or share it as a
 * supplementary asset alongside the framed image.
 *
 * Aspect: 4:5 portrait (Instagram-share-friendly).
 */
export type ExhibitionLabelLayoutProps = {
  width: number;
  project: KitProjectSnapshot;
};

function ExhibitionLabelLayout({ width, project }: ExhibitionLabelLayoutProps) {
  const height = width * 1.25;
  const s = width / 1080;

  const artist = effectiveArtist(project.metadata);
  const title = effectiveTitle(project.metadata);
  const year = effectiveYear(project.metadata);
  const collection = project.metadata.collection?.trim() || null;
  const dims = formatDimensions(project.size);
  const material = formatMaterial(project.frame);
  const edition = project.metadata.edition?.trim() || null;

  return (
    <View
      style={[
        styles.root,
        {
          width,
          height,
          paddingHorizontal: 130 * s,
          paddingVertical: 150 * s,
        },
      ]}
      testID="presentation-exhibition-label"
    >
      {/* Artist kicker — anchored toward the top */}
      {artist ? (
        <Text
          style={[
            styles.artist,
            {
              fontSize: 26 * s,
              letterSpacing: 5 * s,
              lineHeight: 34 * s,
            },
          ]}
          numberOfLines={2}
          adjustsFontSizeToFit
          minimumFontScale={0.7}
        >
          {artist.toUpperCase()}
        </Text>
      ) : null}

      {/* Title — large italic, generous space above and below */}
      {title ? (
        <Text
          style={[
            styles.title,
            {
              fontSize: 76 * s,
              lineHeight: 86 * s,
              marginTop: artist ? 80 * s : 0,
            },
          ]}
          numberOfLines={4}
          adjustsFontSizeToFit
          minimumFontScale={0.6}
        >
          {title}
        </Text>
      ) : null}

      {/* Spec lines — each its own line, generous leading.
          Editorial museum-card spec, NOT a packed inline. */}
      <View style={[styles.specStack, { marginTop: 70 * s }]}>
        {year ? (
          <Text
            style={[
              styles.specLine,
              {
                fontSize: 28 * s,
                lineHeight: 44 * s,
              },
            ]}
          >
            {year}
          </Text>
        ) : null}
        {material ? (
          <Text
            style={[
              styles.specLine,
              {
                fontSize: 28 * s,
                lineHeight: 44 * s,
              },
            ]}
          >
            {material}
          </Text>
        ) : null}
        {dims ? (
          <Text
            style={[
              styles.specLine,
              {
                fontSize: 28 * s,
                lineHeight: 44 * s,
              },
            ]}
          >
            {dims}
          </Text>
        ) : null}
        {edition ? (
          <Text
            style={[
              styles.specLine,
              {
                fontSize: 24 * s,
                lineHeight: 40 * s,
                fontStyle: "italic",
              },
            ]}
          >
            {edition}
          </Text>
        ) : null}
      </View>

      {/* Collection / series — italic, bottom anchor */}
      {collection ? (
        <Text
          style={[
            styles.collection,
            {
              fontSize: 26 * s,
              lineHeight: 38 * s,
              marginTop: 50 * s,
            },
          ]}
          numberOfLines={2}
        >
          {collection}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    backgroundColor: "#FFFFFF",
  },
  artist: {
    fontFamily: Fonts.bodySemibold,
    color: "#1A1817",
  },
  title: {
    fontFamily: Fonts.display,
    fontStyle: "italic",
    color: "#1A1817",
  },
  specStack: {
    flexDirection: "column",
  },
  specLine: {
    fontFamily: Fonts.body,
    color: "#444036",
  },
  collection: {
    fontFamily: Fonts.display,
    fontStyle: "italic",
    color: "#6E665C",
  },
});

export default memo(ExhibitionLabelLayout);
