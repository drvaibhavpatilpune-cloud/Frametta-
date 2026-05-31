import React, { memo } from "react";
import { View, Text, StyleSheet } from "react-native";

import { Fonts } from "@/src/lib/theme";
import {
  effectiveArtist,
  effectiveTitle,
  effectiveYear,
  formatDimensions,
  formatMaterial,
  packMetaLine,
  type KitProjectSnapshot,
} from "@/src/components/presentation/kitFormatting";

/**
 * CollectorCardLayout — full-bleed standalone version of the existing
 * SideMetadata museum-wall label, sized as a shareable card.
 *
 * The existing on-canvas SideMetadata is a narrow right-side column
 * paired with the artwork. The Collector Card *output* is the same
 * editorial language, but laid out as a self-contained card — no
 * artwork, just the typography on a clean editorial backdrop. Designed
 * for: collector inquiries, gallery DMs, Instagram story share.
 *
 * Sizing contract: caller controls width via the `width` prop. Height
 * is implicit (4:5 portrait) so the card reads cleanly on any aspect.
 * Export resolution is achieved by the caller passing width=1080 (or
 * any target) — the layout scales linearly because all internal sizes
 * are derived from `width` via the `s` factor.
 */
export type CollectorCardLayoutProps = {
  width: number;
  project: KitProjectSnapshot;
  /** When true, renders the FrameCraft signature line at the bottom.
   *  Defaults to true on export; can be hidden in preview. */
  showSignature?: boolean;
};

function CollectorCardLayout({
  width,
  project,
  showSignature = true,
}: CollectorCardLayoutProps) {
  // 4:5 portrait — Instagram-friendly + readable on phone screens.
  const height = width * 1.25;
  // Scale factor — every internal dimension is keyed to this so the
  // card renders sharp at any target width (preview ≈ 320, export ≈ 1080).
  const s = width / 1080;

  const artist = effectiveArtist(project.metadata);
  const title = effectiveTitle(project.metadata);
  const year = effectiveYear(project.metadata);
  const collection = project.metadata.collection?.trim() || null;
  const exhibition = project.metadata.exhibitionTitle?.trim() || null;
  const dims = formatDimensions(project.size);
  const material = formatMaterial(project.frame);

  const metaLine = packMetaLine(year, material, dims);

  return (
    <View
      style={[
        styles.root,
        {
          width,
          height,
          paddingHorizontal: 96 * s,
          paddingVertical: 120 * s,
        },
      ]}
      testID="presentation-collector-card"
    >
      {/* TOP — Artist kicker. Always anchored to the top so the layout
          breathes when the title is short and tightens gracefully
          when the title is long. */}
      <View style={styles.topBlock}>
        {artist ? (
          <Text
            style={[
              styles.artist,
              {
                fontSize: 22 * s,
                letterSpacing: 6 * s,
                lineHeight: 30 * s,
              },
            ]}
            numberOfLines={2}
            adjustsFontSizeToFit
            minimumFontScale={0.7}
          >
            {artist.toUpperCase()}
          </Text>
        ) : null}
      </View>

      {/* CENTRE — Title + meta. Vertically centred so the card reads
          as a museum wall label. */}
      <View style={styles.centreBlock}>
        {title ? (
          <Text
            style={[
              styles.title,
              {
                fontSize: 86 * s,
                lineHeight: 96 * s,
                letterSpacing: 0.5 * s,
              },
            ]}
            numberOfLines={4}
            adjustsFontSizeToFit
            minimumFontScale={0.55}
          >
            {title}
          </Text>
        ) : null}

        {metaLine ? (
          <Text
            style={[
              styles.metaLine,
              {
                fontSize: 22 * s,
                letterSpacing: 3 * s,
                marginTop: 48 * s,
              },
            ]}
            numberOfLines={2}
          >
            {metaLine.toUpperCase()}
          </Text>
        ) : null}

        {collection ? (
          <Text
            style={[
              styles.collection,
              {
                fontSize: 28 * s,
                lineHeight: 36 * s,
                marginTop: 32 * s,
              },
            ]}
            numberOfLines={2}
          >
            {collection}
          </Text>
        ) : null}

        {exhibition ? (
          <Text
            style={[
              styles.exhibition,
              {
                fontSize: 18 * s,
                letterSpacing: 2 * s,
                marginTop: 16 * s,
              },
            ]}
            numberOfLines={2}
          >
            {exhibition.toUpperCase()}
          </Text>
        ) : null}
      </View>

      {/* BOTTOM — Signature. Optional via prop. */}
      <View style={styles.bottomBlock}>
        {showSignature ? (
          <Text
            style={[
              styles.signature,
              {
                fontSize: 14 * s,
                letterSpacing: 3 * s,
              },
            ]}
          >
            PRESENTED IN FRAMECRAFT
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    backgroundColor: "#F6F2EA", // warm archival cream — same family as the existing matColor defaults
    justifyContent: "space-between",
  },
  topBlock: {
    alignItems: "center",
  },
  centreBlock: {
    alignItems: "center",
    flex: 1,
    justifyContent: "center",
  },
  bottomBlock: {
    alignItems: "center",
  },
  artist: {
    fontFamily: Fonts.bodySemibold,
    color: "#1A1817",
    textAlign: "center",
  },
  title: {
    fontFamily: Fonts.display,
    fontStyle: "italic",
    color: "#1A1817",
    textAlign: "center",
  },
  metaLine: {
    fontFamily: Fonts.bodyMedium,
    color: "#6E665C",
    textAlign: "center",
  },
  collection: {
    fontFamily: Fonts.display,
    fontStyle: "italic",
    color: "#5B4F44",
    textAlign: "center",
  },
  exhibition: {
    fontFamily: Fonts.body,
    color: "#8A8378",
    textAlign: "center",
  },
  signature: {
    fontFamily: Fonts.bodyMedium,
    color: "#A39B90",
    textAlign: "center",
  },
});

export default memo(CollectorCardLayout);
