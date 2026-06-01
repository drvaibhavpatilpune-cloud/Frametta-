import React, { memo } from "react";
import { View, Text, StyleSheet } from "react-native";

import { Fonts } from "@/src/lib/theme";
import FramedPhoto, { DEFAULT_PHOTO_TRANSFORM } from "@/src/components/FramedPhoto";
import {
  effectiveArtist,
  effectiveTitle,
  effectiveYear,
  formatDimensions,
  formatMaterial,
  type KitProjectSnapshot,
} from "@/src/components/presentation/kitFormatting";

/**
 * ArtworkInformationSheet — single-page editorial spread.
 *
 * The format collectors, galleries, and exhibition juries actually
 * ask for: a single page with the artwork up top and a clean
 * typographic spec block beneath. Aspect is A4 portrait
 * (1240 × 1754 at 150dpi-equivalent), so when PDF export ships in
 * a later phase, the same render at this aspect drops straight
 * into a letter-sized PDF page with no re-layout work.
 *
 * Composition:
 *   • Top — ~55% of the page — the artwork preview, centred,
 *     letterboxed to its print aspect.
 *   • Lower — ~45% — typographic spec block:
 *       - Artist (small caps kicker)
 *       - Title (italic display)
 *       - Spec stack (Year / Medium / Dimensions / Edition)
 *       - Optional Collection / Exhibition lines (italic)
 *       - Footer signature (FrameCraft wordmark)
 *
 * Built to live happily inside a 1240-wide capture as well as a
 * 600-wide preview; every dimension scales linearly off `width`.
 *
 * FRAMED-COMPOSITION FIX (June 2025) — the hero now renders the
 * user's FRAMED artwork (frame + mat + photo) via the same
 * <FramedPhoto> component used by the preview and the main export
 * pipeline. Previously the hero rendered the raw photo only — which
 * dropped the selected frame from every shared / exported copy of
 * the Information Sheet and broke the app's core promise that
 * "the framed presentation is what gets exported". The frame name
 * still appears in the typographic spec block below, but the visual
 * hero is now the framed work itself, not the underlying photo.
 */
export type ArtworkInformationSheetProps = {
  width: number;
  project: KitProjectSnapshot;
  /** Optional artist statement / description. Single paragraph,
   *  rendered in body type at the foot of the spec block. */
  artistStatement?: string;
};

function ArtworkInformationSheet({
  width,
  project,
  artistStatement,
}: ArtworkInformationSheetProps) {
  // A4-ish portrait — print-ready aspect.
  const aspect = 1240 / 1754;
  const height = width / aspect;
  const s = width / 1240;

  const artist = effectiveArtist(project.metadata);
  const title = effectiveTitle(project.metadata);
  const year = effectiveYear(project.metadata);
  const dims = formatDimensions(project.size);
  const material = formatMaterial(project.frame);
  const collection = project.metadata.collection?.trim() || null;
  const exhibition = project.metadata.exhibitionTitle?.trim() || null;
  const edition = project.metadata.edition?.trim() || null;

  // Hero block dims — letterbox the user's print aspect inside the
  // top ~55% region with a comfortable margin.
  const heroPad = 110 * s;
  const heroAreaW = width - heroPad * 2;
  const heroAreaH = height * 0.55 - heroPad;
  const printAspect = (project.size?.width ?? 4) / (project.size?.height ?? 5);
  let heroW: number;
  let heroH: number;
  if (heroAreaW / heroAreaH > printAspect) {
    heroH = heroAreaH;
    heroW = heroH * printAspect;
  } else {
    heroW = heroAreaW;
    heroH = heroW / printAspect;
  }

  return (
    <View
      style={[
        styles.root,
        {
          width,
          height,
          paddingHorizontal: heroPad,
          paddingTop: heroPad,
          paddingBottom: 80 * s,
        },
      ]}
      testID="presentation-information-sheet"
    >
      {/* HERO — FRAMED artwork. Renders the user's selected frame +
          mat + photo via the same <FramedPhoto> component used by
          the preview and main export pipeline, so what the user
          sees in the Sheet matches what they composed in /export.
          The frame is the visual subject; the typographic spec
          block below documents the metadata. */}
      <View style={styles.heroBlock}>
        <View
          style={{
            width: heroW,
            height: heroH,
            // Soft document-grade drop shadow so the framed work
            // reads as "object on page" rather than "banner image".
            boxShadow: "0px 8px 28px rgba(0,0,0,0.10)" as any,
          }}
        >
          <FramedPhoto
            photoUri={project.photoUri}
            frame={project.frame}
            containerWidth={heroW}
            containerHeight={heroH}
            aspect={printAspect}
            matWidth={(project.frame as any)?.matWidth ?? 22}
            matColor={(project.frame as any)?.matColor ?? "#F2EAD6"}
            frameWidth={
              (project.frame as any)?.defaultWidth ?? 14
            }
            photoTransform={DEFAULT_PHOTO_TRANSFORM}
            photoAspect={printAspect}
            exportFillMode
            printDimensions={{
              width: project.size?.width ?? 8,
              height: project.size?.height ?? 10,
            }}
            showShadow={false}
            showGlassReflection={false}
          />
        </View>
      </View>

      {/* HAIRLINE divider — quiet anchor between image and spec. */}
      <View style={[styles.rule, { marginTop: 50 * s, marginBottom: 38 * s }]} />

      {/* SPEC BLOCK — single column, left-aligned, editorial spec. */}
      <View style={styles.specBlock}>
        {artist ? (
          <Text
            style={[
              styles.artist,
              {
                fontSize: 22 * s,
                letterSpacing: 5 * s,
                marginBottom: 14 * s,
              },
            ]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.7}
          >
            {artist.toUpperCase()}
          </Text>
        ) : null}

        {title ? (
          <Text
            style={[
              styles.title,
              {
                fontSize: 58 * s,
                lineHeight: 64 * s,
                marginBottom: 26 * s,
              },
            ]}
            numberOfLines={3}
            adjustsFontSizeToFit
            minimumFontScale={0.6}
          >
            {title}
          </Text>
        ) : null}

        {/* Two-column spec grid — label / value pairs. Pure CSS
            flex; renders identically on web and native. */}
        <View style={styles.specGrid}>
          {[
            ["YEAR", year],
            ["MEDIUM", material],
            ["DIMENSIONS", dims],
            edition ? ["EDITION", edition] : null,
            collection ? ["COLLECTION", collection] : null,
            exhibition ? ["EXHIBITION", exhibition] : null,
          ]
            .filter((row): row is [string, string] => Boolean(row && row[1]))
            .map(([label, value]) => (
              <View key={label} style={[styles.specRow, { paddingVertical: 9 * s }]}>
                <Text
                  style={[
                    styles.specLabel,
                    {
                      fontSize: 14 * s,
                      letterSpacing: 3 * s,
                      width: 200 * s,
                    },
                  ]}
                >
                  {label}
                </Text>
                <Text
                  style={[
                    styles.specValue,
                    {
                      fontSize: 20 * s,
                      lineHeight: 28 * s,
                    },
                  ]}
                >
                  {value}
                </Text>
              </View>
            ))}
        </View>

        {/* Artist statement — optional paragraph in body type. Lives
            below the spec grid with breathing space + an italic
            kicker so it reads as commentary, not as another field. */}
        {artistStatement ? (
          <View style={{ marginTop: 36 * s }}>
            <Text
              style={[
                styles.statementKicker,
                {
                  fontSize: 13 * s,
                  letterSpacing: 3 * s,
                  marginBottom: 8 * s,
                },
              ]}
            >
              STATEMENT
            </Text>
            <Text
              style={[
                styles.statementBody,
                {
                  fontSize: 17 * s,
                  lineHeight: 26 * s,
                },
              ]}
              numberOfLines={8}
            >
              {artistStatement}
            </Text>
          </View>
        ) : null}
      </View>

      {/* FOOTER — absolute-bottom wordmark, quiet credit line. */}
      <View style={styles.footer}>
        <Text
          style={[
            styles.footerTxt,
            {
              fontSize: 11 * s,
              letterSpacing: 4 * s,
            },
          ]}
        >
          FRAMECRAFT · ARTWORK INFORMATION
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    backgroundColor: "#FBF8F1", // soft archival paper
  },
  heroBlock: {
    alignItems: "center",
    justifyContent: "center",
  },
  rule: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: "#1A1817",
    opacity: 0.18,
  },
  specBlock: {
    flex: 1,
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
  specGrid: {
    flexDirection: "column",
  },
  specRow: {
    flexDirection: "row",
    alignItems: "baseline",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: "#1A18171A",
  },
  specLabel: {
    fontFamily: Fonts.bodySemibold,
    color: "#8A8378",
  },
  specValue: {
    flex: 1,
    fontFamily: Fonts.body,
    color: "#1A1817",
  },
  statementKicker: {
    fontFamily: Fonts.bodySemibold,
    color: "#8A8378",
  },
  statementBody: {
    fontFamily: Fonts.body,
    color: "#1A1817",
  },
  footer: {
    alignItems: "center",
  },
  footerTxt: {
    fontFamily: Fonts.bodyMedium,
    color: "#A39B90",
  },
});

export default memo(ArtworkInformationSheet);
