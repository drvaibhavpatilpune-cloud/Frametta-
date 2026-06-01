import React, { memo } from "react";
import { View, Text, StyleSheet } from "react-native";

import { Fonts } from "@/src/lib/theme";
import type { KitProjectSnapshot } from "@/src/components/presentation/kitFormatting";
import {
  formatDimensions,
  formatMaterial,
  effectiveTitle,
  effectiveArtist,
  effectiveYear,
} from "@/src/components/presentation/kitFormatting";

/**
 * CertificateOfAuthenticityLayout — in-app preview tile mirroring the
 * archival-museum PDF rendered by /app/frontend/src/lib/certificatePdf.ts.
 *
 * Phase T2.1 — fourth deliverable of the Artwork Documents screen.
 *
 * Visual contract — every typographic + colour decision here must
 * match the PDF template's CSS so the preview and the printed
 * artefact read as the SAME document, just at different scales.
 *
 *   • Parchment background        #F8F4ED
 *   • Primary ink                 #1A1817
 *   • Hairline divider tone       #D4CCBC
 *   • Quiet meta-label tone       #8A8378
 *   • Display: Playfair italic    title
 *   • Body: serif italic          opening clause
 *   • Caps: Outfit semibold       kicker, labels, footer
 *
 * The visible width is `width` (typically 320–360pt in the kit
 * scroll). Every value below uses ratio multipliers so the preview
 * stays cohesive at any size — the only thing that should vary is
 * the absolute pixel scale, not the rhythm.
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
  const collection = meta.collection?.trim() || null;
  const exhibition = meta.exhibitionTitle?.trim() || null;
  const archival = meta.archivalReference?.trim() || null;
  const dimensions = formatDimensions(project.size);
  const material = formatMaterial(project.frame);
  const frameName = project.frame?.name ?? "";

  return (
    <View
      style={[
        styles.page,
        { width, padding: 22 * s, paddingTop: 26 * s, paddingBottom: 24 * s },
      ]}
    >
      {/* ── Header tier ── */}
      <Text style={[styles.kicker, { fontSize: 8 * s, letterSpacing: 3.6 * s }]}>
        FrameCraft Studio
      </Text>
      <Text style={[styles.heading, { fontSize: 11 * s, letterSpacing: 5 * s, marginTop: 6 * s }]}>
        CERTIFICATE OF AUTHENTICITY
      </Text>
      <View style={[styles.headingRule, { width: 30 * s, marginVertical: 12 * s }]} />

      {/* ── Title tier ── */}
      <Text
        style={[styles.title, { fontSize: 22 * s, lineHeight: 26 * s }]}
        numberOfLines={2}
        adjustsFontSizeToFit
        minimumFontScale={0.72}
      >
        {title}
      </Text>
      <Text
        style={[styles.artist, { fontSize: 9 * s, letterSpacing: 3.4 * s, marginTop: 4 * s, marginBottom: 16 * s }]}
        numberOfLines={1}
      >
        {artist.toUpperCase()}
      </Text>

      {/* ── Hairline-framed body block ── */}
      <View style={[styles.frame, { paddingVertical: 16 * s, paddingHorizontal: 6 * s }]}>
        <Text
          style={[styles.body, { fontSize: 9.5 * s, lineHeight: 14.5 * s, marginHorizontal: 4 * s, marginBottom: 12 * s }]}
        >
          This document certifies that the work titled{" "}
          <Text style={styles.bodyItalic}>{title}</Text>, executed by{" "}
          {artist} in {year}, is an authentic and original piece,
          presented in the archival framing specifications recorded
          below.
        </Text>

        <View style={styles.grid}>
          <Row s={s} label="Title" value={title} italic />
          <Row s={s} label="Artist" value={artist} />
          <Row s={s} label="Year" value={year} />
          {edition ? <Row s={s} label="Edition" value={edition} /> : null}
          {collection ? <Row s={s} label="Collection" value={collection} /> : null}
          {exhibition ? <Row s={s} label="Exhibition" value={exhibition} /> : null}
          <Row s={s} label="Dimensions" value={dimensions || "—"} />
          <Row
            s={s}
            label="Frame"
            value={`${frameName}${material ? `  ·  ${material}` : ""}`}
          />
          {archival ? <Row s={s} label="Archival Ref." value={archival} last /> : null}
        </View>
      </View>

      {/* ── Signature block ── */}
      <View style={[styles.signature, { marginTop: 28 * s, gap: 26 * s }]}>
        <View style={styles.sigCol}>
          <View style={styles.sigLine} />
          <Text style={[styles.sigCaption, { fontSize: 7.5 * s, letterSpacing: 2.4 * s, marginTop: 5 * s }]}>
            ARTIST SIGNATURE
          </Text>
        </View>
        <View style={styles.sigCol}>
          <View style={styles.sigLine} />
          <Text style={[styles.sigCaption, { fontSize: 7.5 * s, letterSpacing: 2.4 * s, marginTop: 5 * s }]}>
            DATE
          </Text>
        </View>
      </View>

      {/* ── Footer ── */}
      <View style={[styles.footer, { marginTop: 22 * s, paddingTop: 10 * s }]}>
        <Text style={[styles.footerTxt, { fontSize: 7 * s, letterSpacing: 2.2 * s }]}>
          FRAMECRAFT  ·  ARCHIVAL DOCUMENTATION
        </Text>
        <Text style={[styles.footerTxt, { fontSize: 7 * s, letterSpacing: 2.2 * s }]}>
          {(archival || String(new Date().getFullYear())).toUpperCase()}
        </Text>
      </View>
    </View>
  );
}

/** Single metadata row — kept inline because it has no reuse outside
 *  this template and inlining keeps the rhythm visible in one place. */
function Row({
  s,
  label,
  value,
  italic,
  last,
}: {
  s: number;
  label: string;
  value: string;
  italic?: boolean;
  last?: boolean;
}) {
  return (
    <View
      style={[
        styles.row,
        { paddingVertical: 5 * s },
        !last && {
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: "#D4CCBC",
        },
      ]}
    >
      <Text style={[styles.rowLabel, { fontSize: 7.5 * s, letterSpacing: 2.4 * s }]}>
        {label.toUpperCase()}
      </Text>
      <Text
        style={[
          styles.rowValue,
          italic && styles.rowValueItalic,
          { fontSize: 9.5 * s },
        ]}
        numberOfLines={2}
      >
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  page: {
    backgroundColor: "#F8F4ED",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#1A18171F",
  },
  kicker: {
    fontFamily: Fonts.bodySemibold,
    color: "#8A8378",
    textAlign: "center",
  },
  heading: {
    fontFamily: Fonts.bodySemibold,
    color: "#1A1817",
    textAlign: "center",
  },
  headingRule: {
    borderBottomWidth: 0.75,
    borderBottomColor: "#1A1817",
    alignSelf: "center",
  },
  title: {
    fontFamily: Fonts.display,
    fontStyle: "italic",
    color: "#1A1817",
    textAlign: "center",
  },
  artist: {
    fontFamily: Fonts.bodySemibold,
    color: "#1A1817",
    textAlign: "center",
  },
  frame: {
    borderTopWidth: 0.5,
    borderBottomWidth: 0.5,
    borderColor: "#1A1817",
  },
  body: {
    fontFamily: Fonts.body,
    color: "#1A1817",
    textAlign: "center",
  },
  bodyItalic: {
    fontStyle: "italic",
  },
  grid: {
    width: "100%",
  },
  row: {
    flexDirection: "row",
    alignItems: "baseline",
  },
  rowLabel: {
    flexBasis: "38%",
    fontFamily: Fonts.bodySemibold,
    color: "#8A8378",
  },
  rowValue: {
    flex: 1,
    fontFamily: Fonts.body,
    color: "#1A1817",
  },
  rowValueItalic: {
    fontStyle: "italic",
  },
  signature: {
    flexDirection: "row",
  },
  sigCol: {
    flex: 1,
  },
  sigLine: {
    borderBottomWidth: 0.5,
    borderBottomColor: "#1A1817",
    height: 22,
  },
  sigCaption: {
    fontFamily: Fonts.bodySemibold,
    color: "#8A8378",
  },
  footer: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "baseline",
    borderTopWidth: 0.25,
    borderTopColor: "#D4CCBC",
  },
  footerTxt: {
    fontFamily: Fonts.bodySemibold,
    color: "#8A8378",
  },
});

export default memo(CertificateOfAuthenticityLayout);
