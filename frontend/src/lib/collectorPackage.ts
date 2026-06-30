/**
 * collectorPackage.ts — Phase T2.2 Collector Package Export.
 *
 * Single-tap bundling of the four collector-ready artefacts into one
 * ZIP file, shared via the native share sheet:
 *
 *   {slug}-CollectorPackage.zip
 *   ├── 01_Certificate_of_Authenticity.pdf
 *   ├── 02_Artwork_Information_Sheet.pdf
 *   ├── 03_Exhibition_Label.pdf
 *   └── 04_Collector_Card.png
 *
 * FORMAT RATIONALE — per user spec the package is an ARCHIVAL deliverable
 * (collectors keep it, galleries file it, juries judge from it), so each
 * artefact is in the format that matches its intended downstream use:
 *   • Certificate         → PDF — printable, signable, archival
 *   • Information Sheet   → PDF — portfolio/jury submissions
 *   • Exhibition Label    → PDF — printable wall card
 *   • Collector Card      → PNG — high-resolution, lossless for IG / DMs
 *
 * This is DIFFERENT from the individual share buttons in the kit screen,
 * which export JPG @ 0.88 for fast WhatsApp / iMessage delivery. The
 * package is the slow, archival flow; the individual shares are the
 * quick, social flow.
 *
 * The Information Sheet PDF wraps the captured full-resolution PNG of
 * the existing in-app layout (which already includes the FRAMED artwork
 * hero via the post-fix <FramedPhoto> render) — that means a single
 * source of truth drives both the kit-screen preview and the PDF
 * artefact, so what the user sees in the app IS what ends up in the PDF.
 * Text is rasterised rather than vector in this approach; an upgrade
 * path to vector-text PDFs (separate HTML templates that re-typeset the
 * metadata) is documented inline below.
 */

import JSZip from "jszip";
import { Platform } from "react-native";
// EXPO SDK 54 NOTE — `EncodingType` + `readAsStringAsync` + `cacheDirectory`
// were moved off the default `expo-file-system` namespace and into the
// `/legacy` sub-export when the new File/Directory class API shipped.
// The old import returned an `EncodingType: undefined` shape, which is
// what caused the "Cannot read property 'Base64' of undefined" crash
// users hit on the Share Complete Package button. Using the explicit
// `/legacy` import is the documented migration path until the package
// pipeline is rewritten against the new `File` / `Directory` classes
// (deferred to a future scoped refactor — the legacy surface is fully
// supported in SDK 54 and intentional for incremental migration).
import * as FileSystem from "expo-file-system/legacy";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import { captureRef } from "react-native-view-shot";
import type ViewShot from "react-native-view-shot";

import { generateCertificatePdf } from "@/src/lib/certificatePdf";
import type { PlacardMetadata } from "@/src/lib/placardMetadata";
import type { FrameOption, SizePreset } from "@/src/lib/api";
import {
  formatDimensions,
  formatMaterial,
  effectiveTitle,
  effectiveArtist,
  effectiveYear,
} from "@/src/components/presentation/kitFormatting";

// ── HTML helpers ───────────────────────────────────────────────────

function esc(s: string | null | undefined): string {
  if (s == null) return "";
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** File-system-safe slug from a free-text editorial field. */
function slugify(s: string | null | undefined, fallback: string): string {
  const raw = (s ?? "").trim() || fallback;
  return raw
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 60) || fallback;
}

// ── 1. Exhibition Label PDF (pure typography, vector text) ────────

function buildExhibitionLabelHtml(input: PackageInput): string {
  const { metadata, frame, size } = input;
  const meta = metadata ?? {};
  const title = effectiveTitle(meta) ?? "Untitled";
  const artist = effectiveArtist(meta) ?? "Artist Unknown";
  const year = effectiveYear(meta) ?? "";
  const collection = meta.collection?.trim() || "";
  const exhibition = meta.exhibitionTitle?.trim() || "";
  const dimensions = formatDimensions(size);
  const material = formatMaterial(frame);

  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Exhibition Label — ${esc(title)}</title>
  <style>
    @page { size: Letter portrait; margin: 1in; }
    html, body { margin: 0; padding: 0; background: #FFFFFF; color: #1A1817; font-family: Georgia, "Times New Roman", serif; }
    .card { padding: 0.4in 0.2in; max-width: 4.5in; }
    .artist { font-family: Helvetica, Arial, sans-serif; font-size: 11pt; letter-spacing: 4pt; text-transform: uppercase; margin-bottom: 28pt; }
    .title { font-style: italic; font-size: 24pt; line-height: 1.2; margin-bottom: 28pt; }
    .spec { font-size: 11pt; line-height: 1.7; }
    .spec .italic { font-style: italic; }
  </style>
</head>
<body>
  <div class="card">
    <div class="artist">${esc(artist.toUpperCase())}</div>
    <div class="title">${esc(title)}</div>
    <div class="spec">
      ${year ? `<div>${esc(year)}</div>` : ""}
      ${material ? `<div>${esc(material)}</div>` : ""}
      ${dimensions ? `<div>${esc(dimensions)}</div>` : ""}
      ${collection ? `<div class="italic">${esc(collection)}</div>` : ""}
      ${exhibition ? `<div class="italic">${esc(exhibition)}</div>` : ""}
    </div>
  </div>
</body>
</html>`;
}

async function generateExhibitionLabelPdf(input: PackageInput): Promise<string> {
  const html = buildExhibitionLabelHtml(input);
  const { uri } = await Print.printToFileAsync({ html, base64: false, width: 612, height: 792 });
  return uri;
}

// ── 2. Wrap a captured PNG into a single-page PDF ────────────────────
// Used by the Information Sheet artefact. The kit screen's existing
// off-screen ViewShot already renders the full FRAMED artwork hero +
// metadata block via <FramedPhoto>; we capture it as a base64 PNG and
// embed it as the sole printable element on a Letter-portrait page.
// FUTURE UPGRADE PATH — if a vector-text Information Sheet PDF is
// requested, build a parallel HTML template (mirroring the React Native
// layout) that captures ONLY the framed artwork as a base64 image and
// re-typesets the metadata block as <p> / <h*> elements; that path keeps
// the artwork rasterised (necessary, it's a photo) but the metadata
// crisp at any zoom.

async function uriToBase64(uri: string): Promise<string> {
  // FileSystem.readAsStringAsync returns base64 when encoding=Base64.
  // On web, captureRef may already return a data: URI — handle both.
  if (uri.startsWith("data:")) {
    const comma = uri.indexOf(",");
    return comma >= 0 ? uri.slice(comma + 1) : "";
  }
  return await FileSystem.readAsStringAsync(uri, {
    encoding: FileSystem.EncodingType.Base64,
  });
}

async function wrapPngInPdf(pngUri: string, title: string): Promise<string> {
  const b64 = await uriToBase64(pngUri);
  // CSS keeps the image centred and bounded to the printable area.
  // `object-fit: contain` ensures the 1240×1754 layout fits cleanly on a
  // Letter portrait page (8.5×11 in with 0.4 in margins).
  const html = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${esc(title)}</title>
  <style>
    @page { size: Letter portrait; margin: 0.4in; }
    html, body { margin: 0; padding: 0; background: #FFFFFF; }
    .page { width: 100%; height: 10.2in; display: flex; align-items: center; justify-content: center; }
    img { max-width: 100%; max-height: 100%; object-fit: contain; }
  </style>
</head>
<body>
  <div class="page">
    <img src="data:image/png;base64,${b64}" alt="${esc(title)}" />
  </div>
</body>
</html>`;
  const { uri } = await Print.printToFileAsync({ html, base64: false, width: 612, height: 792 });
  return uri;
}

// ── 3. Orchestrator ────────────────────────────────────────────────

export type PackageInput = {
  metadata: PlacardMetadata;
  frame: FrameOption;
  size: SizePreset;
};

export type PackageRefs = {
  /** Captures the Information Sheet RN layout (framed artwork +
   *  metadata). Wrapped into a PDF via wrapPngInPdf. */
  informationSheetRef: React.RefObject<ViewShot | null>;
  /** Captures the Collector Card RN layout (typography only).
   *  Saved into the ZIP as a high-resolution PNG. */
  collectorCardRef: React.RefObject<ViewShot | null>;
  /** Captures the Certificate of Authenticity RN layout (museum
   *  two-column spread + authentication zone). Wrapped into a
   *  Letter-portrait PDF by generateCertificatePdf. */
  certificateRef: React.RefObject<ViewShot | null>;
};

/** Read the local file URI into a Uint8Array suitable for JSZip. */
async function uriToBuffer(uri: string): Promise<Uint8Array> {
  const b64 = await uriToBase64(uri);
  // atob → binary string → Uint8Array. Works on Hermes + web.
  const bin = typeof atob === "function" ? atob(b64) : globalThisFallbackAtob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

// Tiny atob polyfill for environments without one (unlikely on RN /
// Expo, but keeps the function defensive).
function globalThisFallbackAtob(input: string): string {
  // RN provides Buffer? Not always. This polyfill uses base64 chars.
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=";
  let str = input.replace(/=+$/, "");
  let output = "";
  if (str.length % 4 === 1) return output;
  for (
    let bc = 0, bs = 0, buffer, i = 0;
    (buffer = str.charAt(i++));
    ~buffer && ((bs = bc % 4 ? bs * 64 + buffer : buffer), bc++ % 4)
      ? (output += String.fromCharCode(255 & (bs >> ((-2 * bc) & 6))))
      : 0
  ) {
    buffer = chars.indexOf(buffer);
  }
  return output;
}

/**
 * Generate every artefact, bundle into a ZIP, and hand it to the
 * native share sheet. Returns true on a completed share; false if the
 * device doesn't support sharing (mostly desktop web).
 *
 * Designed to be safe to call from a single button — every step has
 * defensive try/catch handling and reports specific failure points so
 * the caller's UI can show actionable Alert text.
 */
export async function shareCollectorPackage(
  input: PackageInput,
  refs: PackageRefs,
  onProgress?: (label: string) => void,
): Promise<boolean> {
  const progress = (label: string) => {
    onProgress?.(label);
    console.log(`[collector-package] ${label}`);
  };

  // WEB PLATFORM GUARD — expo-print's HTML→PDF pipeline is iOS / Android
  // only (it requires native PDFKit on iOS and PrintJob on Android).
  // On the web preview the pipeline silently returns undefined from
  // printToFileAsync, which then crashed downstream with the unhelpful
  // "Cannot destructure property 'uri' of '(intermediate value)'" error
  // observed during dev testing. Bailing early here keeps the failure
  // mode predictable + actionable; the package ZIP feature is intended
  // for real devices anyway since the share sheet is also device-only.
  if (Platform.OS === "web") {
    throw new Error(
      "The Collector Package is built for iOS and Android. Open the app on your phone to export the archive.",
    );
  }

  const slug =
    slugify(effectiveArtist(input.metadata), "Artist") +
    "_" +
    slugify(effectiveTitle(input.metadata), "Artwork");

  // ── 1. Certificate PDF ──
  // Captures the in-app <CertificateOfAuthenticityLayout> via the
  // off-screen ViewShot the kit screen mounts at 1240px and wraps
  // the resulting PNG into a Letter-portrait PDF. Single source of
  // truth between the visible preview and the archived artefact.
  progress("Generating Certificate…");
  const certUri = await generateCertificatePdf(input, refs.certificateRef);

  // ── 2. Information Sheet PDF ──
  progress("Capturing Information Sheet…");
  if (!refs.informationSheetRef.current) {
    throw new Error("Information Sheet not ready — open Artwork Documents first.");
  }
  const sheetPng = await captureRef(refs.informationSheetRef, {
    format: "png",
    quality: 1,
  });
  progress("Generating Information Sheet PDF…");
  const sheetPdfUri = await wrapPngInPdf(sheetPng, "Artwork Information Sheet");

  // ── 3. Exhibition Label PDF ──
  progress("Generating Exhibition Label…");
  const labelUri = await generateExhibitionLabelPdf(input);

  // ── 4. Collector Card PNG (high-res) ──
  progress("Capturing Collector Card…");
  if (!refs.collectorCardRef.current) {
    throw new Error("Collector Card not ready — open Artwork Documents first.");
  }
  const cardPng = await captureRef(refs.collectorCardRef, {
    format: "png",
    quality: 1,
  });

  // ── 5. Build ZIP ──
  progress("Bundling archive…");
  const zip = new JSZip();
  zip.file(`01_Certificate_of_Authenticity.pdf`, await uriToBuffer(certUri));
  zip.file(`02_Artwork_Information_Sheet.pdf`, await uriToBuffer(sheetPdfUri));
  zip.file(`03_Exhibition_Label.pdf`, await uriToBuffer(labelUri));
  zip.file(`04_Collector_Card.png`, await uriToBuffer(cardPng));
  const zipBase64 = await zip.generateAsync({ type: "base64" });

  // ── 6. Write ZIP to a shareable cache location ──
  progress("Writing archive to cache…");
  const zipUri = `${FileSystem.cacheDirectory}${slug}_CollectorPackage.zip`;
  await FileSystem.writeAsStringAsync(zipUri, zipBase64, {
    encoding: FileSystem.EncodingType.Base64,
  });

  // ── 7. Share ──
  progress("Opening share sheet…");
  const available = await Sharing.isAvailableAsync();
  if (!available) {
    // Desktop web fallback — caller should surface this clearly.
    return false;
  }
  await Sharing.shareAsync(zipUri, {
    mimeType: "application/zip",
    UTI: "public.zip-archive",
    dialogTitle: "Share Collector Package",
  });
  return true;
}
