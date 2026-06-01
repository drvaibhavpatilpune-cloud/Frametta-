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
 * CertificateOfAuthenticityLayout — PREMIUM COLLECTOR REDESIGN v3
 * (June 2025).
 *
 * Repositioned from "archival certificate template" → "document an
 * artist would proudly send to a collector and a collector would
 * comfortably print and keep". The v2 design (three-region archival
 * with signature/date lines + seal) still read as a form. This v3
 * design eliminates every form-like element and lets the ARTWORK be
 * the hero, with metadata as a quiet, premium sidebar.
 *
 * Layout — TWO-COLUMN COLLECTOR PAGE:
 *
 *   ┌──────────────────────────────────────────────────────────────┐
 *   │ FRAMECRAFT STUDIO            CERTIFICATE OF AUTHENTICITY     │
 *   │ ──────────────────────────────────────────────────────────── │
 *   │                                  │                            │
 *   │                                  │ Beautiful  (italic, large) │
 *   │      ┌─────────────────┐        │                            │
 *   │      │                 │         │ Dr Ashwini Patil           │
 *   │      │ FRAMED ARTWORK  │         │                            │
 *   │      │                 │         │ YEAR                       │
 *   │      │   ~62% column   │         │ 2026                       │
 *   │      │ vertically      │         │                            │
 *   │      │  centred        │         │ MEDIUM                     │
 *   │      │                 │         │ Watercolour on Paper       │
 *   │      └─────────────────┘         │                            │
 *   │                                  │ FRAME                      │
 *   │                                  │ Scandinavian               │
 *   │                                  │ Natural Oak                │
 *   │                                  │                            │
 *   │                                  │ DIMENSIONS                 │
 *   │                                  │ 20.3 × 25.4 cm             │
 *   │                                  │ 8 × 10 in                  │
 *   │                                  │                            │
 *   │                                  │ CERTIFICATE NUMBER         │
 *   │                                  │ FC-2026-0001               │
 *   │                                  │                            │
 *   │ ──────────────────────────────────────────────────────────── │
 *   │   "This certifies that the artwork described above is an     │
 *   │    authentic, original work by the artist of record."        │
 *   └──────────────────────────────────────────────────────────────┘
 *
 * What CHANGED from v2:
 *   • Column ratio 52/48 → 62/38. Artwork dominates the page.
 *   • Artwork VERTICALLY CENTRED inside its column (was top-aligned).
 *   • Removed Artist Signature blank, Date blank, FC seal — all
 *     "form-like" decoration.
 *   • Certificate number moved INTO the metadata stack as a labelled
 *     entry rather than living in a separate authentication band.
 *   • Format changed COA-{year}-{6-digit hash} → FC-{year}-{4-digit
 *     hash} per user spec. Still deterministic from project identity.
 *   • A single italic certification clause survives as a quiet
 *     footer beneath both columns — no blanks, no signature line.
 *
 * Tone references (unchanged from v2):
 *   • Sotheby's lot documentation
 *   • Christie's lot documentation
 *   • Gallery collector packets
 *   • Museum acquisition records
 *
 * Anti-tone:
 *   • Forms with blank lines
 *   • Diploma certificates
 *   • Gold-foil seals
 *   • Drop-shadow card stacks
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
  const medium = (meta as any).medium?.trim() || "Original Artwork";
  const dimensionsIn = formatDimensions(project.size);
  const dimensionsCm = formatDimensionsCm(project.size);
  const material = formatMaterial(project.frame);
  const frameName = project.frame?.name ?? "";

  // Compose frame value — frame name + material when material adds
  // distinct information. The value cell is configured to allow
  // multi-line wrap so "Scandinavian Natural Oak" naturally breaks
  // into two lines on the narrower 38% column.
  const frameValue =
    material && material.toLowerCase() !== frameName.toLowerCase()
      ? `${frameName}\n${material}`
      : frameName || material || "—";

  // Certificate number — FC-{year}-{4-digit deterministic hash}.
  // Per user spec the format mimics a sequential ID; without a server
  // counter the four digits are derived from a djb2 hash of the
  // project's identifying fields, so the same project always yields
  // the same number across sessions and exports. That's the only
  // honest way to produce a stable ID client-side.
  const certNumber = generateCertNumber(project);

  // Page MIN-aspect — A4-ish portrait so the in-app preview reads as
  // "a page" rather than "a card". minHeight (not fixed height) so
  // long metadata values can extend the capture without clipping the
  // footer.
  const PAGE_ASPECT = 1.36;
  const minPageHeight = width * PAGE_ASPECT;

  // Padding + column geometry.
  const padX = 22 * s;
  const innerW = width - padX * 2;
  const gutter = 20 * s;
  // 62 / 38 split per user spec — artwork is the hero, metadata is
  // the sidebar.
  const artworkColumnW = (innerW - gutter) * 0.62;
  const metaColumnW = (innerW - gutter) * 0.38;

  // Artwork sized by ITS OWN aspect from the column width. The
  // FramedPhoto's height is derived from the print aspect so portrait
  // and landscape artworks both occupy their natural shape inside the
  // column. The hero row's vertical breathing room is provided by
  // `justifyContent: "center"` on the artwork column.
  const printAspect =
    (project.size?.width ?? 8) / (project.size?.height ?? 10);
  const artworkBoxW = artworkColumnW;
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
          paddingBottom: 22 * s,
        },
      ]}
    >
      {/* ═══════════ HEADER ═══════════ */}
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
      <View
        style={[
          styles.hairline,
          { marginTop: 9 * s, marginBottom: 26 * s },
        ]}
      />

      {/* ═══════════ TWO-COLUMN HERO ═══════════ */}
      <View style={[styles.heroRow, { gap: gutter }]}>
        {/* LEFT — framed artwork hero, VERTICALLY CENTRED in its
            column. Hairline-subtle shadow (3% opacity) only —
            archival, never a card. */}
        <View style={[styles.artworkCol, { width: artworkColumnW }]}>
          <View
            style={{
              width: artworkBoxW,
              height: artworkBoxH,
              // Archival hairline shadow — 3% opacity. So faint it
              // reads as "weight of paper", never decoration.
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

        {/* RIGHT — metadata sidebar.
            Title → Artist → labelled values, top-aligned. The
            artwork column is taller than the metadata column for
            most projects, so the sidebar reads as a quiet annotation
            beside the hero work. */}
        <View style={[styles.metaCol, { width: metaColumnW }]}>
          {/* TITLE — the largest text in the column. Italic Playfair,
              ink black, tight line-height. Sized to comfortably fit
              the 38%-wide metadata column without breaking single
              words like "Beautiful" mid-glyph. */}
          <Text
            style={[
              styles.title,
              { fontSize: 22 * s, lineHeight: 26 * s },
            ]}
            adjustsFontSizeToFit
            minimumFontScale={0.6}
            numberOfLines={3}
          >
            {title}
          </Text>

          {/* ARTIST — second largest. Serif sentence-case (NOT all
              caps per user spec). Sized to fit "Dr Ashwini Patil"-
              length artist names comfortably on a single line in
              the 38% column. */}
          <Text
            style={[
              styles.artist,
              {
                fontSize: 12 * s,
                lineHeight: 15.5 * s,
                marginTop: 8 * s,
              },
            ]}
            numberOfLines={2}
          >
            {artist}
          </Text>

          {/* SPEC STACK — labels above values, generous rhythm. */}
          <View style={[styles.specStack, { marginTop: 24 * s }]}>
            {year ? <LabeledValue s={s} label="YEAR" value={year} /> : null}
            <LabeledValue s={s} label="MEDIUM" value={medium} />
            <LabeledValue s={s} label="FRAME" value={frameValue} maxLines={4} />
            <LabeledValue
              s={s}
              label="DIMENSIONS"
              value={[dimensionsCm, dimensionsIn].filter(Boolean).join("\n")}
              maxLines={3}
            />
            <LabeledValue
              s={s}
              label="CERTIFICATE NUMBER"
              value={certNumber}
              monospaced
            />
          </View>
        </View>
      </View>

      {/* ═══════════ FOOTER — single quiet certification clause ═══ */}
      <View style={[styles.footer, { marginTop: 28 * s }]}>
        <View style={[styles.hairline, { marginBottom: 16 * s }]} />
        <Text
          style={[
            styles.clause,
            { fontSize: 9 * s, lineHeight: 13.5 * s },
          ]}
        >
          “This certifies that the artwork described above is an
          authentic, original work by the artist of record.”
        </Text>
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
  maxLines = 3,
  monospaced = false,
}: {
  s: number;
  label: string;
  value: string;
  maxLines?: number;
  monospaced?: boolean;
}) {
  return (
    <View style={[lvStyles.row, { marginBottom: 13 * s }]}>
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
          monospaced && lvStyles.valueMono,
          { fontSize: 11 * s, lineHeight: 15 * s },
        ]}
        numberOfLines={maxLines}
      >
        {value}
      </Text>
    </View>
  );
}

/** Generate a deterministic certificate number for a given project.
 *
 *  Format: FC-{YYYY}-{4-digit hash}
 *
 *  • YYYY = the artwork's stated year if it contains a 4-digit
 *    sequence (e.g. "c. 2024", "Spring 2026" → 2024 / 2026),
 *    otherwise the current year.
 *  • Hash = djb2 of (photoUri + title + artist), modulo 10_000,
 *    zero-padded. Stable for the lifetime of the project — the same
 *    artwork always yields the same certificate number across
 *    exports and sessions, which is the property collectors expect
 *    from a citation reference.
 *
 *  Without a server-backed counter, this is the only honest way to
 *  produce a stable ID. The "0001" appearance of the example value
 *  is a sequential-looking aesthetic; the actual hash will land
 *  anywhere in 0000–9999. */
function generateCertNumber(project: KitProjectSnapshot): string {
  const meta = project.metadata ?? {};
  const yearMatch = (meta.year ?? "").match(/\d{4}/);
  const year =
    yearMatch && yearMatch[0] ? yearMatch[0] : String(new Date().getFullYear());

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
  const num = String(h % 10_000).padStart(4, "0");
  return `FC-${year}-${num}`;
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
    alignItems: "stretch",
  },
  artworkCol: {
    alignItems: "flex-start",
    // VERTICALLY CENTRE the artwork in its column per user spec.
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
    fontFamily: Fonts.display,
    color: "#1A1817",
  },

  // ── Spec stack ──
  specStack: {},

  // ── Footer (certification clause) ──
  footer: {
    width: "100%",
  },
  clause: {
    fontFamily: Fonts.display,
    fontStyle: "italic",
    color: "#1A1817",
    textAlign: "center",
    opacity: 0.78,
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
  valueMono: {
    // Tabular spacing for the FC-YYYY-NNNN cert number so it reads
    // like a citation. Outfit's tabular numerals aren't exposed via
    // the Fonts theme, so we fall back to slightly increased letter
    // tracking to evoke a monospaced feel without bringing in a new
    // font family for one row.
    letterSpacing: 1.5,
  },
});

export default memo(CertificateOfAuthenticityLayout);
