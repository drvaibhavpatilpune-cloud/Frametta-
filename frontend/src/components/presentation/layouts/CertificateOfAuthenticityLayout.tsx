import React, { memo } from "react";
import { View, Text, StyleSheet } from "react-native";

import { Fonts } from "@/src/lib/theme";
import FramedPhoto, { DEFAULT_PHOTO_TRANSFORM } from "@/src/components/FramedPhoto";
import type { KitProjectSnapshot } from "@/src/components/presentation/kitFormatting";
import {
  effectiveTitle,
  effectiveArtist,
  effectiveYear,
  formatDimensions,
  formatMaterial,
} from "@/src/components/presentation/kitFormatting";

/**
 * CertificateOfAuthenticityLayout — PREMIUM REDESIGN (June 2025).
 *
 * Phase T2.1 deliverable, re-architected after user feedback that the
 * v1 felt too generic and text-heavy and that the artwork was not
 * being celebrated as the hero. The v2 layout takes a museum-spread
 * two-column form:
 *
 *   ┌───────────────────────┬────────────────────────────┐
 *   │                       │  Beautiful                 │
 *   │      (framed          │  Dr Ashwini Patil          │
 *   │     artwork —         │                            │
 *   │      hero)            │  2026                      │
 *   │                       │  Watercolour on Paper      │
 *   │                       │  Scandinavian Natural Oak  │
 *   │                       │  20.3 × 25.4 cm            │
 *   │                       │  8 × 10 in                 │
 *   │                       │  Edition 3 / 10            │
 *   └───────────────────────┴────────────────────────────┘
 *   FRAMECRAFT · CERTIFICATE OF AUTHENTICITY · 2026
 *
 * Visual hierarchy:
 *   • TITLE — largest text on the page, italic Playfair, generous
 *     line-height. Reads as the headline of an editorial spread.
 *   • ARTIST — second tier, small-caps Outfit semibold, ink black.
 *     Wide letterspacing — never tiny.
 *   • SPEC STACK — body-weight serif lines flowing vertically below
 *     the artist. Each line a single editorial item: Year / Medium /
 *     Frame / Dimensions (cm + in on separate lines) / Edition.
 *     High-contrast ink, never muted into grey — readability over
 *     decoration.
 *   • CERTIFICATION CLAUSE — a single small-caps line at the very
 *     bottom of the page, hairline rule above. Signature block sits
 *     beneath it as a wide two-stroke rule for hand-signing.
 *
 * Aesthetic: parchment ground (#F8F4ED), primary ink (#1A1817),
 * hairline accents (#D4CCBC). Quiet, archival, never decorative.
 *
 * The hero artwork is rendered via the same <FramedPhoto> component
 * the preview / main export / Information Sheet use, in
 * `exportFillMode` — guaranteed to match every other surface in the
 * pipeline. The certificate is now a CELEBRATION of the framed work,
 * not a CSV of its metadata.
 */
type Props = {
  width: number;
  project: KitProjectSnapshot;
};

function CertificateOfAuthenticityLayout({ width, project }: Props) {
  // SCALE — base width is 320pt; all paddings + font sizes derive
  // from this so the preview card reads correctly at any visible
  // width handed in by the kit scroller.
  const s = width / 320;
  const meta = project.metadata ?? {};
  const title = effectiveTitle(meta) ?? "Untitled";
  const artist = effectiveArtist(meta) ?? "Artist Unknown";
  const year = effectiveYear(meta) ?? "—";
  const edition = meta.edition?.trim() || null;
  const medium = (meta as any).medium?.trim() || "Original Artwork";
  const dimensionsIn = formatDimensions(project.size);
  const dimensionsCm = formatDimensionsCm(project.size);
  const material = formatMaterial(project.frame);
  const frameName = project.frame?.name ?? "";

  // Page is intentionally tall — A4-ish portrait aspect so the in-app
  // preview reads as "a page" rather than "a card". The two-column
  // hero block sits inside the upper 75% so the certification clause
  // gets a generous footer band.
  const PAGE_ASPECT = 1.32;
  const pageHeight = width * PAGE_ASPECT;

  // Hero columns split: artwork takes ~52% of the inner width,
  // metadata 48% — gives the artwork breathing room without letting
  // metadata feel cramped. Padding scales with `s`.
  const innerW = width - 22 * s * 2;
  const heroH = pageHeight * 0.62;
  const artworkColumnW = innerW * 0.52;
  const metaColumnW = innerW * 0.48 - 14 * s; // gap

  // Framed artwork sized to occupy the artwork column with a small
  // breathing margin, vertically centred.
  const artworkBoxW = artworkColumnW;
  const artworkBoxH = heroH * 0.86;
  const printAspect =
    (project.size?.width ?? 8) / (project.size?.height ?? 10);

  return (
    <View
      style={[
        styles.page,
        {
          width,
          height: pageHeight,
          paddingHorizontal: 22 * s,
          paddingTop: 26 * s,
          paddingBottom: 22 * s,
        },
      ]}
    >
      {/* ── Header tier — quiet kicker at top ── */}
      <View style={styles.headerRow}>
        <Text style={[styles.kicker, { fontSize: 7.5 * s, letterSpacing: 3.2 * s }]}>
          FRAMECRAFT STUDIO
        </Text>
        <Text style={[styles.kickerRight, { fontSize: 7.5 * s, letterSpacing: 3.2 * s }]}>
          CERTIFICATE OF AUTHENTICITY
        </Text>
      </View>
      <View style={[styles.headerRule, { marginTop: 8 * s, marginBottom: 18 * s }]} />

      {/* ── HERO BLOCK — two-column spread ── */}
      <View style={[styles.heroRow, { height: heroH, gap: 14 * s }]}>
        {/* LEFT — framed artwork hero */}
        <View style={[styles.artworkCol, { width: artworkColumnW }]}>
          <View
            style={{
              width: artworkBoxW,
              height: artworkBoxH,
              // Document-grade drop shadow so the framed work reads as
              // "object on a page" rather than "banner image".
              boxShadow: "0px 8px 28px rgba(0,0,0,0.13)" as any,
            }}
          >
            <FramedPhoto
              photoUri={project.photoUri}
              frame={project.frame}
              containerWidth={artworkBoxW}
              containerHeight={artworkBoxH}
              aspect={printAspect}
              matWidth={(project.frame as any)?.matWidth ?? 22}
              matColor={(project.frame as any)?.matColor ?? "#F2EAD6"}
              frameWidth={(project.frame as any)?.defaultWidth ?? 14}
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

        {/* RIGHT — metadata column, top-aligned */}
        <View style={[styles.metaCol, { width: metaColumnW }]}>
          {/* TITLE — largest text on the page. Italic Playfair, generous
              line-height. Auto-shrinks for long titles. */}
          <Text
            style={[
              styles.title,
              {
                fontSize: 26 * s,
                lineHeight: 30 * s,
              },
            ]}
            adjustsFontSizeToFit
            minimumFontScale={0.68}
            numberOfLines={3}
          >
            {title}
          </Text>

          {/* ARTIST — second tier, small-caps Outfit semibold, full
              ink contrast. Wide letterspacing, never tiny. */}
          <Text
            style={[
              styles.artist,
              {
                fontSize: 10.5 * s,
                letterSpacing: 2.4 * s,
                marginTop: 10 * s,
                marginBottom: 22 * s,
              },
            ]}
            numberOfLines={2}
          >
            {artist.toUpperCase()}
          </Text>

          {/* SPEC STACK — clean editorial vertical rhythm. Each line
              high-contrast ink, never muted into grey. */}
          <View style={styles.specStack}>
            <SpecLine s={s} value={year} />
            <SpecLine s={s} value={medium} italic />
            <SpecLine s={s} value={`${frameName}${material ? `  ·  ${material}` : ""}`} />
            {dimensionsCm ? <SpecLine s={s} value={dimensionsCm} /> : null}
            <SpecLine s={s} value={dimensionsIn} />
            {edition ? <SpecLine s={s} value={`Edition ${edition}`} italic /> : null}
          </View>
        </View>
      </View>

      {/* ── Bottom band — certification clause + signature ── */}
      <View style={[styles.bottomBand, { marginTop: 22 * s }]}>
        <View style={styles.bottomRule} />
        <Text
          style={[
            styles.certClause,
            {
              fontSize: 8.5 * s,
              letterSpacing: 1.5 * s,
              marginTop: 14 * s,
              marginBottom: 22 * s,
            },
          ]}
        >
          THIS DOCUMENT CERTIFIES THE WORK ABOVE AS AN AUTHENTIC AND ORIGINAL PIECE
        </Text>

        {/* Signature block — two wide rules. */}
        <View style={[styles.signatureRow, { gap: 24 * s }]}>
          <View style={styles.sigCol}>
            <View style={[styles.sigLine, { height: 28 * s }]} />
            <Text style={[styles.sigCaption, { fontSize: 7 * s, letterSpacing: 2.2 * s, marginTop: 6 * s }]}>
              ARTIST SIGNATURE
            </Text>
          </View>
          <View style={styles.sigCol}>
            <View style={[styles.sigLine, { height: 28 * s }]} />
            <Text style={[styles.sigCaption, { fontSize: 7 * s, letterSpacing: 2.2 * s, marginTop: 6 * s }]}>
              DATE
            </Text>
          </View>
        </View>
      </View>
    </View>
  );
}

/** Single editorial spec line — high-contrast ink, body serif, modest
 *  vertical rhythm. Italic variant for editorial fields (medium,
 *  edition) so the eye reads a subtle hierarchy without losing
 *  contrast. */
function SpecLine({
  s,
  value,
  italic,
}: {
  s: number;
  value: string;
  italic?: boolean;
}) {
  return (
    <Text
      style={[
        styles.specLine,
        italic && styles.specLineItalic,
        { fontSize: 11.5 * s, lineHeight: 17 * s, marginBottom: 4 * s },
      ]}
      numberOfLines={2}
    >
      {value}
    </Text>
  );
}

/** Format size preset to centimetres. Kept inline because it's only
 *  used here — formatDimensions() in kitFormatting returns inches. */
function formatDimensionsCm(size: any): string | null {
  if (!size?.width || !size?.height) return null;
  const wCm = size.width * 2.54;
  const hCm = size.height * 2.54;
  const fmt = (n: number) => (Number.isInteger(n * 10) ? n.toFixed(1) : n.toFixed(1));
  return `${fmt(wCm)} × ${fmt(hCm)} cm`;
}

const styles = StyleSheet.create({
  page: {
    backgroundColor: "#F8F4ED",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#1A18171F",
  },

  // ── Header ──
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "baseline",
  },
  kicker: {
    fontFamily: Fonts.bodySemibold,
    color: "#8A8378",
  },
  kickerRight: {
    fontFamily: Fonts.bodySemibold,
    color: "#1A1817",
  },
  headerRule: {
    height: 0.5,
    backgroundColor: "#1A1817",
  },

  // ── Hero spread ──
  heroRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  artworkCol: {
    alignItems: "flex-start",
    justifyContent: "center",
  },
  metaCol: {
    alignItems: "flex-start",
    justifyContent: "flex-start",
  },

  // ── Title ──
  title: {
    fontFamily: Fonts.display,
    fontStyle: "italic",
    color: "#1A1817",
  },

  // ── Artist ──
  artist: {
    fontFamily: Fonts.bodySemibold,
    color: "#1A1817",
  },

  // ── Spec stack ──
  specStack: {},
  specLine: {
    fontFamily: Fonts.body,
    color: "#1A1817",
  },
  specLineItalic: {
    fontStyle: "italic",
  },

  // ── Bottom band ──
  bottomBand: {
    width: "100%",
  },
  bottomRule: {
    height: 0.5,
    backgroundColor: "#1A1817",
  },
  certClause: {
    fontFamily: Fonts.bodySemibold,
    color: "#1A1817",
    textAlign: "left",
  },

  signatureRow: {
    flexDirection: "row",
  },
  sigCol: {
    flex: 1,
  },
  sigLine: {
    borderBottomWidth: 0.5,
    borderBottomColor: "#1A1817",
  },
  sigCaption: {
    fontFamily: Fonts.bodySemibold,
    color: "#8A8378",
  },
});

export default memo(CertificateOfAuthenticityLayout);
