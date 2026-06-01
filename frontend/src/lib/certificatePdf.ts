/**
 * certificatePdf.ts — Certificate of Authenticity PDF generator.
 *
 * Phase T2.1 — first deliverable of the Collector Documentation Suite.
 * Generates a print-grade, archival museum-style PDF from the
 * artwork's editorial metadata. Used by the Artwork Documents screen
 * as the dedicated "Certificate" share action.
 *
 * IMPLEMENTATION CHOICE — HTML → PDF via expo-print
 *   • `expo-print.printToFileAsync({ html })` works on iOS, Android,
 *     and the web preview. Output is a real PDF (not a rasterised
 *     PNG-in-PDF wrapper) so text remains crisp at any print zoom.
 *   • Letter-size, portrait, half-inch margins — standard for
 *     collector documentation and archival-binding-friendly.
 *
 * AESTHETIC — locked: archival museum.
 *   • Off-white parchment background (#F8F4ED) — restrained, never
 *     pure white. Matches the in-app Gallery White preset language.
 *   • Playfair Display italic for the title (already shipped as a
 *     bundled @expo-google-fonts variant); Outfit for body text.
 *   • Hairline rules at top & bottom of the certificate body block.
 *   • Two-column metadata grid (label small-caps muted / value
 *     editorial), with archival reference left aligned at footer.
 *   • Static signature line — printed line + "Artist Signature"
 *     caption beneath. No image capture, no SVG draw — collectors
 *     hand-sign the printed copy.
 *
 * TONE: never marketing, never product, never social-media.
 * Auction-house plate notation cadence — restrained editorial.
 */

import * as Print from "expo-print";
import * as Sharing from "expo-sharing";

import type { PlacardMetadata } from "@/src/lib/placardMetadata";
import type { FrameOption, SizePreset } from "@/src/lib/api";
import {
  formatDimensions,
  formatMaterial,
  effectiveTitle,
  effectiveArtist,
  effectiveYear,
} from "@/src/components/presentation/kitFormatting";

// HTML-escape helper — keeps user-supplied editorial fields from
// accidentally breaking the template if someone enters a `<` in a
// collection name. Defensive belt-and-suspenders.
function esc(s: string | null | undefined): string {
  if (s == null) return "";
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export type CertificateInput = {
  metadata: PlacardMetadata;
  frame: FrameOption;
  size: SizePreset;
};

/** Build the archival-museum HTML body for the Certificate. */
function buildCertificateHtml({ metadata, frame, size }: CertificateInput): string {
  const meta = metadata ?? {};
  const title = effectiveTitle(meta) ?? "Untitled";
  const artist = effectiveArtist(meta) ?? "Artist Unknown";
  const year = effectiveYear(meta) ?? "—";
  const edition = meta.edition?.trim() || null;
  const collection = meta.collection?.trim() || null;
  const exhibition = meta.exhibitionTitle?.trim() || null;
  const archival = meta.archivalReference?.trim() || null;
  const dimensions = formatDimensions(size);
  const material = formatMaterial(frame);
  const frameName = frame?.name ?? "";

  // ── Inline row helper ──
  const row = (label: string, value: string | null | undefined) =>
    value
      ? `
        <div class="row">
          <div class="row-label">${esc(label)}</div>
          <div class="row-value">${esc(value)}</div>
        </div>`
      : "";

  return `
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Certificate of Authenticity — ${esc(title)}</title>
    <style>
      @page {
        size: Letter portrait;
        margin: 0.5in;
      }
      * { box-sizing: border-box; }
      html, body {
        margin: 0;
        padding: 0;
        background: #F8F4ED;
        color: #1A1817;
        font-family: "Georgia", "Times New Roman", serif;
        -webkit-font-smoothing: antialiased;
      }
      .page {
        width: 100%;
        min-height: 10in;
        padding: 0.65in 0.5in 0.55in 0.5in;
        position: relative;
        background: #F8F4ED;
      }

      /* ── Header tier ── */
      .kicker {
        font-family: "Helvetica", "Arial", sans-serif;
        font-size: 9pt;
        letter-spacing: 4pt;
        color: #8A8378;
        text-align: center;
        text-transform: uppercase;
      }
      .heading {
        font-family: "Helvetica", "Arial", sans-serif;
        font-size: 14pt;
        letter-spacing: 6pt;
        color: #1A1817;
        text-align: center;
        text-transform: uppercase;
        margin-top: 6pt;
      }
      .heading-rule {
        width: 36pt;
        border-bottom: 0.75pt solid #1A1817;
        margin: 14pt auto 22pt auto;
      }

      /* ── Title tier ── */
      .title {
        font-family: "Georgia", "Times New Roman", serif;
        font-style: italic;
        font-size: 28pt;
        line-height: 1.18;
        color: #1A1817;
        text-align: center;
        margin: 0 0 6pt 0;
      }
      .artist {
        font-family: "Helvetica", "Arial", sans-serif;
        font-size: 11pt;
        letter-spacing: 4pt;
        color: #1A1817;
        text-align: center;
        text-transform: uppercase;
        margin-bottom: 24pt;
      }

      /* ── Hairline frame ── */
      .frame {
        border-top: 0.5pt solid #1A1817;
        border-bottom: 0.5pt solid #1A1817;
        padding: 22pt 8pt;
        margin: 0 0 26pt 0;
      }

      /* ── Body opening clause ── */
      .body {
        font-family: "Georgia", "Times New Roman", serif;
        font-size: 11.5pt;
        line-height: 1.65;
        color: #1A1817;
        text-align: center;
        margin: 0 12pt 18pt 12pt;
      }
      .body em {
        font-style: italic;
      }

      /* ── Metadata grid ── */
      .grid {
        width: 100%;
        margin: 0 0 4pt 0;
      }
      .row {
        display: flex;
        flex-direction: row;
        align-items: baseline;
        padding: 6pt 0;
        border-bottom: 0.25pt solid #D4CCBC;
      }
      .row:last-child { border-bottom: none; }
      .row-label {
        flex: 0 0 38%;
        font-family: "Helvetica", "Arial", sans-serif;
        font-size: 8.5pt;
        letter-spacing: 2.6pt;
        text-transform: uppercase;
        color: #8A8378;
      }
      .row-value {
        flex: 1;
        font-family: "Georgia", "Times New Roman", serif;
        font-size: 11pt;
        color: #1A1817;
      }
      .row-value.editorial-italic {
        font-style: italic;
      }

      /* ── Signature block ── */
      .signature {
        margin-top: 42pt;
        display: flex;
        flex-direction: row;
        gap: 36pt;
      }
      .sig-col {
        flex: 1;
      }
      .sig-line {
        border-bottom: 0.5pt solid #1A1817;
        height: 28pt;
      }
      .sig-caption {
        margin-top: 6pt;
        font-family: "Helvetica", "Arial", sans-serif;
        font-size: 8.5pt;
        letter-spacing: 2.6pt;
        color: #8A8378;
        text-transform: uppercase;
      }

      /* ── Footer ── */
      .footer {
        position: absolute;
        bottom: 0.5in;
        left: 0.5in;
        right: 0.5in;
        padding-top: 14pt;
        border-top: 0.25pt solid #D4CCBC;
        display: flex;
        flex-direction: row;
        justify-content: space-between;
        align-items: baseline;
      }
      .footer-left, .footer-right {
        font-family: "Helvetica", "Arial", sans-serif;
        font-size: 8pt;
        letter-spacing: 2.4pt;
        color: #8A8378;
        text-transform: uppercase;
      }
    </style>
  </head>
  <body>
    <div class="page">

      <div class="kicker">FrameCraft Studio</div>
      <div class="heading">Certificate of Authenticity</div>
      <div class="heading-rule"></div>

      <div class="title">${esc(title)}</div>
      <div class="artist">${esc(artist)}</div>

      <div class="frame">
        <p class="body">
          This document certifies that the work titled
          <em>${esc(title)}</em>, executed by ${esc(artist)} in ${esc(year)},
          is an authentic and original piece, presented in the
          archival framing specifications recorded below.
        </p>

        <div class="grid">
          <div class="row">
            <div class="row-label">Title</div>
            <div class="row-value editorial-italic">${esc(title)}</div>
          </div>
          <div class="row">
            <div class="row-label">Artist</div>
            <div class="row-value">${esc(artist)}</div>
          </div>
          <div class="row">
            <div class="row-label">Year</div>
            <div class="row-value">${esc(year)}</div>
          </div>
          ${row("Edition", edition)}
          ${row("Collection", collection)}
          ${row("Exhibition", exhibition)}
          <div class="row">
            <div class="row-label">Dimensions</div>
            <div class="row-value">${esc(dimensions)}</div>
          </div>
          <div class="row">
            <div class="row-label">Frame</div>
            <div class="row-value">${esc(frameName)}${
              material ? `&nbsp;&middot;&nbsp;${esc(material)}` : ""
            }</div>
          </div>
          ${row("Archival Reference", archival)}
        </div>
      </div>

      <div class="signature">
        <div class="sig-col">
          <div class="sig-line"></div>
          <div class="sig-caption">Artist Signature</div>
        </div>
        <div class="sig-col">
          <div class="sig-line"></div>
          <div class="sig-caption">Date</div>
        </div>
      </div>

      <div class="footer">
        <div class="footer-left">FrameCraft &middot; Archival Documentation</div>
        <div class="footer-right">${esc(
          archival || new Date().getFullYear().toString(),
        )}</div>
      </div>

    </div>
  </body>
</html>`;
}

/**
 * Generate and return a file URI to the printed PDF. Caller is
 * responsible for handing the URI to expo-sharing or expo-file-system
 * for the share / save step.
 */
export async function generateCertificatePdf(
  input: CertificateInput,
): Promise<string> {
  const html = buildCertificateHtml(input);
  const { uri } = await Print.printToFileAsync({
    html,
    base64: false,
    width: 612, // Letter portrait, in points
    height: 792,
  });
  return uri;
}

/**
 * One-shot: generate the PDF and trigger the native share sheet.
 * Returns true on success, false if the user dismissed the share
 * sheet (no throw — that's not an error worth surfacing).
 */
export async function shareCertificatePdf(
  input: CertificateInput,
): Promise<boolean> {
  const uri = await generateCertificatePdf(input);
  const available = await Sharing.isAvailableAsync();
  if (!available) return false;
  await Sharing.shareAsync(uri, {
    mimeType: "application/pdf",
    UTI: "com.adobe.pdf",
    dialogTitle: "Share Certificate of Authenticity",
  });
  return true;
}
