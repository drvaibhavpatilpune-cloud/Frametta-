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
 * CertificateOfAuthenticityLayout — PREMIUM REDESIGN v2 (June 2025).
 *
 * Phase T2.1 deliverable, re-architected after a second round of
 * user feedback that the v1 redesign (Apr 2025) still felt closer
 * to a "printable certificate template" than to museum / Sotheby's /
 * Christie's lot documentation. The v2 layout is a strict THREE-REGION
 * archival page:
 *
 *   ┌──────────────────────────────────────────────────────────────┐
 *   │ FRAMECRAFT STUDIO              CERTIFICATE OF AUTHENTICITY   │
 *   │ ────────────────────────────────────────────────────────────  │ ← REGION 1
 *   │                          │                                    │   ARTWORK
 *   │      [framed artwork]    │  Beautiful  (italic serif, largest)│   PRESENTATION
 *   │       (very subtle       │                                    │   +
 *   │        3% shadow only)   │  Dr Ashwini Patil (serif, 2nd)     │   METADATA
 *   │                          │                                    │
 *   │                          │  YEAR                              │ ← REGION 2
 *   │                          │  2026                              │
 *   │                          │  MEDIUM                            │
 *   │                          │  Watercolour on Paper              │
 *   │                          │  FRAME                             │
 *   │                          │  Scandinavian Natural Oak          │
 *   │                          │  DIMENSIONS                        │
 *   │                          │  20.3 × 25.4 cm                    │
 *   │                          │  8 × 10 in                         │
 *   │ ────────────────────────────────────────────────────────────  │
 *   │ AUTHENTICATION              COA-2026-000123                   │ ← REGION 3
 *   │                                                                │   AUTHENTICATION
 *   │ "This certifies that the artwork described above is an         │
 *   │  authentic and original work."                                 │
 *   │                                                                │
 *   │ ─────────────────────   ──────────       ┌─────┐               │
 *   │ ARTIST SIGNATURE        DATE             │ FC  │               │
 *   │                                          └─────┘  SEAL          │
 *   └──────────────────────────────────────────────────────────────┘
 *
 * Visual hierarchy (PRIORITY ORDER per user spec):
 *   1. Artwork (hero) — full framed image, hairline-shadow only
 *   2. Artwork Title — italic Playfair, the largest text on the page
 *   3. Artist Name — serif semibold, second largest, ink contrast
 *   4. Authentication content (cert number + clause + signature)
 *   5. Technical metadata (year/medium/frame/dimensions)
 *
 * Tone references (locked):
 *   • Sotheby's lot documentation
 *   • Christie's lot documentation
 *   • Gallery collector packets
 *   • Museum acquisition records
 *
 * Anti-tone (avoid):
 *   • "Diploma" certificates
 *   • Gold-foil award badges
 *   • Decorative ribbons / cartouches
 *   • Drop-shadow card stacks
 *   • Bevels, gradients, glass effects
 *
 * Aesthetic: parchment ground (#F8F4ED), primary ink (#1A1817),
 * hairline accents (#1A18172E), muted label ink (#8A8378). Strictly
 * archival — every visual decision either serves the artwork or the
 * authentication, never decoration.
 *
 * The hero artwork is rendered via the same <FramedPhoto> component
 * the preview / main export / Information Sheet use, in
 * `exportFillMode` — guaranteed to match every other surface in the
 * pipeline. The page is now a CELEBRATION of the framed work plus
 * a CREDIBLE authentication artefact — never a CSV of its metadata.
 */
type Props = {
  width: number;
  project: KitProjectSnapshot;
};

function CertificateOfAuthenticityLayout({ width, project }: Props) {
  // SCALE — base width is 320pt; all paddings + font sizes derive
  // from this so the preview card reads correctly at any visible
  // width handed in by the kit scroller and at the 1240pt offscreen
  // print capture.
  const s = width / 320;
  const meta = project.metadata ?? {};
  const title = effectiveTitle(meta) ?? "Untitled";
  const artist = effectiveArtist(meta) ?? "Artist Unknown";
  const year = effectiveYear(meta);
  const edition = meta.edition?.trim() || null;
  const medium = (meta as any).medium?.trim() || "Original Artwork";
  const dimensionsIn = formatDimensions(project.size);
  const dimensionsCm = formatDimensionsCm(project.size);
  const material = formatMaterial(project.frame);
  const frameName = project.frame?.name ?? "";

  // Compose frame value — frame name + material when material adds
  // information beyond the frame name. Editorial dot separator.
  const frameValue =
    material && material.toLowerCase() !== frameName.toLowerCase()
      ? `${frameName}  ·  ${material}`
      : frameName || material || "—";

  // Authentication number — derived deterministically from the
  // artwork's identifying fields so the same project always yields
  // the same COA number across exports + sessions.
  const authNumber = generateAuthNumber(project);

  // Page MIN-aspect — A4-ish portrait so the in-app preview reads
  // as "a page" rather than "a card". This is a MINIMUM height; if
  // dense metadata pushes the right column taller the page grows
  // naturally (a fixed height would clip the authentication band on
  // narrow previews). The PDF wrapper centres the captured image on
  // Letter portrait via object-fit: contain, so a variable capture
  // aspect is safe.
  const PAGE_ASPECT = 1.36;
  const minPageHeight = width * PAGE_ASPECT;

  // Artwork sized by ITS OWN aspect from the column width — never
  // by a derived "row height" (which clipped tall portrait artworks
  // on the prior version). The right column flows naturally beside
  // it; whichever column ends up taller drives the hero row height.
  const padX = 22 * s;
  const innerW = width - padX * 2;
  const gutter = 16 * s;
  const artworkColumnW = (innerW - gutter) * 0.52;
  const metaColumnW = (innerW - gutter) * 0.48;
  const artworkBoxW = artworkColumnW;
  const printAspect =
    (project.size?.width ?? 8) / (project.size?.height ?? 10);
  const artworkBoxH = artworkBoxW / printAspect;

  return (
    <View
      style={[
        styles.page,
        {
          width,
          minHeight: minPageHeight,
          paddingHorizontal: padX,
          paddingTop: 26 * s,
          paddingBottom: 24 * s,
        },
      ]}
    >
      {/* ═══════════ REGION 1 — HEADER ═══════════ */}
      <View style={styles.headerRow}>
        <Text
          style={[
            styles.headerKickerLeft,
            { fontSize: 7.5 * s, letterSpacing: 3.2 * s },
          ]}
        >
          FRAMECRAFT STUDIO
        </Text>
        <Text
          style={[
            styles.headerKickerRight,
            { fontSize: 7.5 * s, letterSpacing: 3.2 * s },
          ]}
        >
          CERTIFICATE OF AUTHENTICITY
        </Text>
      </View>
      <View style={[styles.hairline, { marginTop: 9 * s, marginBottom: 22 * s }]} />

      {/* ═══════════ REGION 2 — ARTWORK + METADATA SPREAD ═══════════ */}
      <View
        style={[
          styles.heroRow,
          { gap: gutter },
        ]}
      >
        {/* LEFT — framed artwork hero. Hairline-subtle shadow (3%
            opacity) only to separate the artwork from the parchment
            page. No card, no border, no bevel. */}
        <View style={[styles.artworkCol, { width: artworkColumnW }]}>
          <View
            style={{
              width: artworkBoxW,
              height: artworkBoxH,
              // Archival hairline shadow — 3% opacity, 6px blur.
              // Intentionally so faint it reads as "weight of paper",
              // never as a decorative drop shadow.
              boxShadow: "0px 2px 6px rgba(0,0,0,0.03)" as any,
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

        {/* RIGHT — metadata column, top-aligned. Strict hierarchy:
            Title → Artist → label/value blocks. Generous spacing
            between sections, never a table grid. */}
        <View style={[styles.metaCol, { width: metaColumnW }]}>
          {/* TITLE — the largest text in the entire page. Italic
              Playfair, ink black, tight line-height for a true
              editorial headline feel. */}
          <Text
            style={[
              styles.title,
              {
                fontSize: 26 * s,
                lineHeight: 30 * s,
              },
            ]}
            adjustsFontSizeToFit
            minimumFontScale={0.62}
            numberOfLines={3}
          >
            {title}
          </Text>

          {/* ARTIST — second largest, serif semibold, ink contrast,
              sentence case (NOT all caps — the user's reference
              specifically called for "Dr Ashwini Patil" rather than
              "DR ASHWINI PATIL"). Wide tracking would feel utility;
              loose normal tracking feels archival. */}
          <Text
            style={[
              styles.artist,
              {
                fontSize: 14 * s,
                lineHeight: 18 * s,
                marginTop: 10 * s,
              },
            ]}
            numberOfLines={2}
          >
            {artist}
          </Text>

          {/* SPEC STACK — label/value pairs with generous vertical
              rhythm. Each pair: small-caps tracked label ABOVE the
              value. No inline rows, no tables. */}
          <View style={[styles.specStack, { marginTop: 26 * s }]}>
            {year ? <LabeledValue s={s} label="YEAR" value={year} /> : null}
            <LabeledValue s={s} label="MEDIUM" value={medium} />
            <LabeledValue s={s} label="FRAME" value={frameValue} />
            <LabeledValue
              s={s}
              label="DIMENSIONS"
              value={[dimensionsCm, dimensionsIn].filter(Boolean).join("\n")}
            />
            {edition ? (
              <LabeledValue s={s} label="EDITION" value={edition} />
            ) : null}
          </View>
        </View>
      </View>

      {/* ═══════════ REGION 3 — AUTHENTICATION ZONE ═══════════ */}
      <View style={[styles.authBand, { marginTop: 20 * s }]}>
        <View style={styles.hairline} />

        {/* Authentication number — small caps label + monospaced
            number rendered inline so collectors can quote it in
            correspondence. */}
        <View
          style={[
            styles.authNumberRow,
            { marginTop: 14 * s, marginBottom: 14 * s },
          ]}
        >
          <Text
            style={[
              styles.authNumberLabel,
              { fontSize: 7 * s, letterSpacing: 2.4 * s },
            ]}
          >
            AUTHENTICATION
          </Text>
          <Text
            style={[
              styles.authNumberValue,
              { fontSize: 10 * s, letterSpacing: 1.4 * s },
            ]}
            selectable
          >
            {authNumber}
          </Text>
        </View>

        {/* Certification clause — italic serif, single line.
            Quoted to read as a formal statement, not body copy. */}
        <Text
          style={[
            styles.clause,
            {
              fontSize: 9.5 * s,
              lineHeight: 14 * s,
              marginBottom: 22 * s,
            },
          ]}
        >
          “This certifies that the artwork described above is an
          authentic and original work, produced and documented by the
          artist of record.”
        </Text>

        {/* Signature + Date + Seal row.
            Signature occupies the largest column for hand-signing.
            Date is narrower. Seal sits to the right as a small,
            restrained typographic emblem — never a gold-foil badge. */}
        <View style={[styles.signatureRow, { gap: 18 * s }]}>
          <View style={styles.sigCol}>
            <View style={[styles.sigLine, { height: 26 * s }]} />
            <Text
              style={[
                styles.sigCaption,
                {
                  fontSize: 6.8 * s,
                  letterSpacing: 2.2 * s,
                  marginTop: 6 * s,
                },
              ]}
            >
              ARTIST SIGNATURE
            </Text>
          </View>
          <View style={styles.dateCol}>
            <View style={[styles.sigLine, { height: 26 * s }]} />
            <Text
              style={[
                styles.sigCaption,
                {
                  fontSize: 6.8 * s,
                  letterSpacing: 2.2 * s,
                  marginTop: 6 * s,
                },
              ]}
            >
              DATE
            </Text>
          </View>
          <ArchivalSeal s={s} />
        </View>
      </View>
    </View>
  );
}

/** Label-above-value editorial block. Small-caps tracked label on
 *  the top line, body-weight serif value beneath. Generous bottom
 *  margin so the stack reads as a sequence of breathing sections
 *  rather than a database export. */
function LabeledValue({
  s,
  label,
  value,
}: {
  s: number;
  label: string;
  value: string;
}) {
  return (
    <View style={[lvStyles.row, { marginBottom: 14 * s }]}>
      <Text
        style={[
          lvStyles.label,
          {
            fontSize: 6.8 * s,
            letterSpacing: 2.4 * s,
            marginBottom: 5 * s,
          },
        ]}
      >
        {label}
      </Text>
      <Text
        style={[
          lvStyles.value,
          { fontSize: 11.5 * s, lineHeight: 15.5 * s },
        ]}
        numberOfLines={3}
      >
        {value}
      </Text>
    </View>
  );
}

/** ArchivalSeal — a quiet typographic emblem used at the bottom
 *  right of the authentication zone. NOT a gold-foil badge, NOT a
 *  diploma seal — just a hairline circle around an "FC" monogram
 *  in display italic. Reads as "this document carries a mark",
 *  not "this is a flashy certificate". */
function ArchivalSeal({ s }: { s: number }) {
  const size = 44 * s;
  return (
    <View style={sealStyles.wrap}>
      <View
        style={[
          sealStyles.ring,
          {
            width: size,
            height: size,
            borderRadius: size / 2,
            borderWidth: 0.6,
          },
        ]}
      >
        <View
          style={[
            sealStyles.innerRing,
            {
              width: size - 8 * s,
              height: size - 8 * s,
              borderRadius: (size - 8 * s) / 2,
              borderWidth: 0.4,
            },
          ]}
        >
          <Text style={[sealStyles.monogram, { fontSize: 14 * s }]}>FC</Text>
        </View>
      </View>
      <Text
        style={[
          sealStyles.caption,
          {
            fontSize: 6 * s,
            letterSpacing: 2 * s,
            marginTop: 6 * s,
          },
        ]}
      >
        SEAL
      </Text>
    </View>
  );
}

/** Generate a deterministic authentication number for a given project.
 *
 *  Format: COA-{YYYY}-{6-digit hash}
 *
 *  • YYYY = the artwork's stated year if it contains a 4-digit
 *    sequence, otherwise the current year. Free-form metadata is
 *    accepted (e.g. "c. 2024", "Spring 2026") and the 4-digit run
 *    is extracted; if none is found, current year wins.
 *  • Hash = djb2 of (photoUri + title + artist), modulo 1_000_000,
 *    zero-padded. Stable for the lifetime of the project — the same
 *    artwork always yields the same COA number across exports and
 *    sessions, which is the property collectors expect from an
 *    authentication reference. */
function generateAuthNumber(project: KitProjectSnapshot): string {
  const meta = project.metadata ?? {};
  const yearMatch = (meta.year ?? "").match(/\d{4}/);
  const year =
    yearMatch && yearMatch[0]
      ? yearMatch[0]
      : String(new Date().getFullYear());

  const base =
    (project.photoUri ?? "") +
    "|" +
    (meta.title ?? "") +
    "|" +
    (meta.artistName ?? "");

  // djb2 — fast, well-distributed for short strings.
  let h = 5381;
  for (let i = 0; i < base.length; i++) {
    h = ((h << 5) + h + base.charCodeAt(i)) >>> 0;
  }
  const num = String(h % 1_000_000).padStart(6, "0");
  return `COA-${year}-${num}`;
}

/** Format a SizePreset as centimetres. Kept inline because it's only
 *  used here — the shared formatDimensions() returns inches. */
function formatDimensionsCm(size: any): string | null {
  if (!size?.width || !size?.height) return null;
  const wCm = size.width * 2.54;
  const hCm = size.height * 2.54;
  const fmt = (n: number) => n.toFixed(1);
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
  headerKickerLeft: {
    fontFamily: Fonts.bodySemibold,
    color: "#8A8378",
  },
  headerKickerRight: {
    fontFamily: Fonts.bodySemibold,
    color: "#1A1817",
  },
  hairline: {
    height: 0.5,
    backgroundColor: "#1A1817",
    opacity: 0.55,
  },

  // ── Hero spread ──
  heroRow: {
    flexDirection: "row",
    alignItems: "flex-start",
  },
  artworkCol: {
    alignItems: "flex-start",
    justifyContent: "flex-start",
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
    fontFamily: Fonts.display,
    color: "#1A1817",
  },

  // ── Spec stack ──
  specStack: {},

  // ── Authentication band ──
  authBand: {
    width: "100%",
  },
  authNumberRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "baseline",
  },
  authNumberLabel: {
    fontFamily: Fonts.bodySemibold,
    color: "#8A8378",
  },
  authNumberValue: {
    fontFamily: Fonts.bodySemibold,
    color: "#1A1817",
  },
  clause: {
    fontFamily: Fonts.display,
    fontStyle: "italic",
    color: "#1A1817",
    textAlign: "left",
  },

  signatureRow: {
    flexDirection: "row",
    alignItems: "flex-end",
  },
  sigCol: {
    flex: 1.4,
  },
  dateCol: {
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

const lvStyles = StyleSheet.create({
  row: {},
  label: {
    fontFamily: Fonts.bodySemibold,
    color: "#8A8378",
  },
  value: {
    fontFamily: Fonts.body,
    color: "#1A1817",
  },
});

const sealStyles = StyleSheet.create({
  wrap: {
    alignItems: "center",
    justifyContent: "flex-end",
  },
  ring: {
    borderColor: "#1A1817",
    alignItems: "center",
    justifyContent: "center",
    opacity: 0.78,
  },
  innerRing: {
    borderColor: "#1A1817",
    alignItems: "center",
    justifyContent: "center",
    opacity: 0.92,
  },
  monogram: {
    fontFamily: Fonts.display,
    fontStyle: "italic",
    color: "#1A1817",
  },
  caption: {
    fontFamily: Fonts.bodySemibold,
    color: "#8A8378",
  },
});

export default memo(CertificateOfAuthenticityLayout);
