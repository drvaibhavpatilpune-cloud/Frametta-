import React, { useEffect, useMemo, useRef, useState } from "react";import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  useWindowDimensions,
  Platform,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import ViewShot, { captureRef } from "react-native-view-shot";
import * as Sharing from "expo-sharing";
import * as FileSystem from "expo-file-system/legacy";
import * as Haptics from "expo-haptics";

import { Fonts } from "@/src/lib/theme";
import { exportBus } from "@/src/lib/exportBus";
import CollectorCardLayout from "@/src/components/presentation/layouts/CollectorCardLayout";
import ExhibitionLabelLayout from "@/src/components/presentation/layouts/ExhibitionLabelLayout";
import ArtworkInformationSheet from "@/src/components/presentation/layouts/ArtworkInformationSheet";
import CertificateOfAuthenticityLayout from "@/src/components/presentation/layouts/CertificateOfAuthenticityLayout";
import { shareCertificatePdf } from "@/src/lib/certificatePdf";
import { shareCollectorPackage } from "@/src/lib/collectorPackage";
import type { KitProjectSnapshot } from "@/src/components/presentation/kitFormatting";
// METADATA SCOPING FIX (June 2025) — the kit screen no longer falls
// back to the global AsyncStorage slot for metadata; doing so was
// leaking the LAST artwork's title / artist / year into the kit for
// the NEXT artwork. Metadata flows exclusively from the export-screen
// bus (live React state). When the bus carries no metadata (deep-link
// entry to /presentation-kit), the kit renders with empty editorial
// fields — the user must visit Export and type the metadata there
// before the kit picks it up.

/**
 * PresentationKitScreen — T1 ARTWORK PRESENTATION KIT.
 *
 * Single screen surfacing the three premium presentation outputs:
 *
 *   1. Collector Card        — standalone editorial card.
 *   2. Exhibition Label      — museum wall-label.
 *   3. Artwork Information Sheet — single-page collector spread.
 *
 * Each is rendered TWICE inside the page tree:
 *   • ONCE at the visible preview scale (sized to fit on a phone),
 *     wrapped in a tactile share-card.
 *   • ONCE at full export resolution off-screen, wrapped in a
 *     ViewShot that captureRef() can grab when the user taps SHARE.
 *
 * The off-screen full-res render is necessary because react-native-
 * view-shot's snapshotContentContainer / captureRef capture pixels at
 * the rendered DOM size; rendering at 1080 (Collector / Label) and
 * 1240 (Info Sheet) widths in a hidden absolute-positioned wrapper
 * gives us print-grade output without making the visible preview
 * laggy or memory-heavy.
 *
 * All data comes from the same exportBus snapshot the export screen
 * uses, so the kit always reflects the user's CURRENT composition
 * choices (frame, size, metadata) — no separate input pass required.
 */
export default function PresentationKitScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { width: viewportW } = useWindowDimensions();

  // ─── Source data ────────────────────────────────────────────────
  // Pull the live export-screen snapshot from the bus; fall back to
  // empty metadata loaded from local storage if the user routed here
  // directly without first opening Export.
  const snap = exportBus.read();
  const [metadata, setMetadata] = useState<Record<string, any>>(
    () => snap?.metadata ?? {},
  );
  useEffect(() => {
    // METADATA SCOPING FIX — use ONLY the bus-carried metadata (live
    // edits from the export screen). When the bus didn't carry it
    // (e.g. deep-link entry to /presentation-kit), render with empty
    // editorial fields. The kit must never fall back to a global
    // AsyncStorage slot because that slot was the root cause of the
    // cross-artwork metadata leak — Artwork B inheriting Artwork A's
    // title / artist / year.
    if (snap?.metadata && Object.keys(snap.metadata).length > 0) {
      setMetadata(snap.metadata);
      return;
    }
    setMetadata({});
  }, [snap?.metadata]);

  // Hooks below MUST run on every render (rules-of-hooks). We always
  // build the project even when the snapshot is incomplete; the gate
  // `snapReady` decides whether to render the kit or the empty state.
  const project: KitProjectSnapshot = useMemo(
    () => ({
      metadata,
      frame: snap?.frame as any,
      size: snap?.size as any,
      photoUri: snap?.photoUri ?? "",
      photoAspect: snap?.photoAspect ?? 1,
    }),
    [metadata, snap?.frame, snap?.size, snap?.photoUri, snap?.photoAspect],
  );

  const collectorRef = useRef<ViewShot>(null);
  const labelRef = useRef<ViewShot>(null);
  const sheetRef = useRef<ViewShot>(null);
  const [sharingCard, setSharingCard] = useState(false);
  const [sharingLabel, setSharingLabel] = useState(false);
  const [sharingSheet, setSharingSheet] = useState(false);
  // T2.1 — Certificate of Authenticity (PDF).
  // No ViewShot ref needed: the certificate is generated as a true
  // PDF via expo-print's HTML pipeline rather than a captureRef PNG.
  // The in-app card is a preview only — the share action invokes
  // shareCertificatePdf() directly from the live project snapshot.
  const [sharingCertificate, setSharingCertificate] = useState(false);
  // T2.2 — Collector Package Export (ZIP).
  // One-tap orchestrator that generates Certificate PDF + Info Sheet
  // PDF + Exhibition Label PDF + Collector Card PNG, bundles them into
  // a single ZIP via JSZip, and hands the archive to the native share
  // sheet. The progress label is surfaced in the action button so the
  // user gets feedback during the multi-step generation pipeline.
  const [packageBusy, setPackageBusy] = useState(false);
  const [packageProgress, setPackageProgress] = useState<string>("");

  const snapReady = Boolean(snap?.frame && snap?.size && snap?.photoUri);

  if (!snapReady) {
    return (
      <View style={[styles.root, { paddingTop: insets.top + 24 }]}>
        <Text style={styles.emptyTitle}>No project loaded</Text>
        <Text style={styles.emptyBody}>
          Open an artwork in Export, then come back to generate
          collector-ready artwork documents.
        </Text>
        <TouchableOpacity onPress={() => router.back()} style={styles.emptyBackBtn}>
          <Text style={styles.emptyBackTxt}>BACK</Text>
        </TouchableOpacity>
      </View>
    );
  }

  // Preview width — leaves comfortable margin on both sides so cards
  // read as objects, not as full-bleed banners.
  const previewW = Math.min(viewportW - 56, 360);

  // Generic share dispatcher — captures a ref to a JPEG, writes to a
  // temp file (required on iOS for Sharing.shareAsync to attach a
  // proper UTI), and invokes the native share sheet.
  //
  // FORMAT CHOICE — JPEG @ 0.88 (Phase T2.1 follow-up, June 2025).
  // The prior implementation captured full-quality PNG, which
  // produced ~14 MB files for the 1240px-wide Artwork Information
  // Sheet. WhatsApp iOS silently rejected attachments at that size;
  // the share sheet opened but the message never sent. JPEG at 88%
  // brings the same composition under ~1.5 MB while remaining
  // visually indistinguishable on a phone screen — well under the
  // 3 MB target for reliable WhatsApp / iMessage / Mail handoff.
  // The Certificate of Authenticity remains the archival PDF
  // deliverable, so we don't need an alternate "high-resolution PNG"
  // affordance — collectors needing print fidelity use the PDF.
  // None of the three layouts (Collector Card, Exhibition Label,
  // Artwork Information Sheet) rely on transparency, so JPEG's lack
  // of an alpha channel is a non-issue.
  const shareImage = async (
    ref: React.RefObject<ViewShot>,
    suggestedName: string,
    setBusy: (v: boolean) => void,
  ) => {
    if (!ref.current) return;
    setBusy(true);
    Haptics.selectionAsync().catch(() => {});
    try {
      const uri = await captureRef(ref, {
        format: "jpg",
        quality: 0.88,
      });
      const targetUri = `${FileSystem.cacheDirectory}${suggestedName}.jpg`;
      try {
        await FileSystem.copyAsync({ from: uri, to: targetUri });
      } catch {
        // On some platforms captureRef returns a path that's already
        // shareable; the copy is best-effort.
      }
      const finalUri =
        Platform.OS === "web" ? uri : (await FileSystem.getInfoAsync(targetUri)).exists
          ? targetUri
          : uri;
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(finalUri, {
          mimeType: "image/jpeg",
          UTI: "public.jpeg",
          dialogTitle: "Share presentation asset",
        });
      } else if (Platform.OS === "web") {
        // Web fallback — open in a new tab so the user can save / copy.
        if (typeof window !== "undefined") window.open(uri, "_blank");
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch (err: any) {
      Alert.alert("Couldn't share", err?.message ?? "Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.root}>
      {/* Header */}
      <View style={[styles.header, { paddingTop: insets.top + 14 }]}>
        <TouchableOpacity
          onPress={() => router.back()}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          testID="kit-close"
        >
          <Ionicons name="close" size={24} color="#1A1817" />
        </TouchableOpacity>
        <View style={styles.headerCenter}>
          <Text style={styles.headerKicker}>ARTWORK DOCUMENTS</Text>
          <Text style={styles.headerTitle}>
            {project.metadata.title || "Untitled"}
          </Text>
        </View>
        <View style={{ width: 24 }} />
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={[
          styles.scroll,
          { paddingBottom: insets.bottom + 40 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* Intro micro-copy */}
        <Text style={styles.intro}>
          Four collector-ready documents generated from your
          artwork's metadata. Tap any card to share — the first three
          export as share-optimised JPG, and the Certificate exports
          as a print-ready archival PDF.
        </Text>

        {/* 1. COLLECTOR CARD */}
        <KitSection
          number="01"
          title="Collector Card"
          subtitle="Editorial summary card for share + outreach"
          busy={sharingCard}
          onShare={() =>
            shareImage(collectorRef, "collector-card", setSharingCard)
          }
        >
          <View style={[styles.previewWrap, { width: previewW }]}>
            <CollectorCardLayout width={previewW} project={project} />
          </View>
        </KitSection>

        {/* 2. EXHIBITION LABEL */}
        <KitSection
          number="02"
          title="Exhibition Label"
          subtitle="Museum-style wall card — ready to print and pin"
          busy={sharingLabel}
          onShare={() =>
            shareImage(labelRef, "exhibition-label", setSharingLabel)
          }
        >
          <View style={[styles.previewWrap, { width: previewW }]}>
            <ExhibitionLabelLayout width={previewW} project={project} />
          </View>
        </KitSection>

        {/* 3. ARTWORK INFORMATION SHEET */}
        <KitSection
          number="03"
          title="Artwork Information Sheet"
          subtitle="Single-page collector spread — portfolio-ready"
          busy={sharingSheet}
          onShare={() => shareImage(sheetRef, "information-sheet", setSharingSheet)}
        >
          <View style={[styles.previewWrap, { width: previewW }]}>
            <ArtworkInformationSheet width={previewW} project={project} />
          </View>
        </KitSection>

        {/* 4. CERTIFICATE OF AUTHENTICITY — PHASE T2.1.
            PDF-only deliverable. Unlike the three PNG cards above
            (which captureRef a ViewShot into a high-resolution PNG),
            the certificate is generated through expo-print's HTML
            pipeline so the printed artefact is a real, vector-text
            PDF — crisp at any print zoom and ready for archival
            binding. The in-app card below is a styled preview only;
            the actual share invokes shareCertificatePdf(project)
            which builds the HTML from the same metadata and hands
            the resulting file to the native share sheet. */}
        <KitSection
          number="04"
          title="Certificate of Authenticity"
          subtitle="Archival museum certificate — Letter-size PDF"
          busy={sharingCertificate}
          shareLabel="SHARE PDF"
          onShare={async () => {
            setSharingCertificate(true);
            Haptics.selectionAsync().catch(() => {});
            try {
              await shareCertificatePdf({
                metadata: project.metadata,
                frame: project.frame,
                size: project.size,
              });
              Haptics.notificationAsync(
                Haptics.NotificationFeedbackType.Success,
              ).catch(() => {});
            } catch (err: any) {
              Alert.alert(
                "Couldn't generate certificate",
                err?.message ?? "Please try again.",
              );
            } finally {
              setSharingCertificate(false);
            }
          }}
        >
          <View style={[styles.previewWrap, { width: previewW }]}>
            <CertificateOfAuthenticityLayout
              width={previewW}
              project={project}
            />
          </View>
        </KitSection>

        {/* T2.2 — COLLECTOR PACKAGE EXPORT.
            Single-tap orchestrator. Generates all four artefacts in the
            archival formats specified by the user spec (Certificate
            PDF + Information Sheet PDF + Exhibition Label PDF +
            Collector Card PNG), bundles them into a ZIP via JSZip, and
            hands the archive to the native share sheet. Sits below
            section 04 with deliberate breathing space so it reads as
            "the package option for the entire suite" rather than a
            fifth card. Progress label surfaces during the multi-step
            pipeline so the user knows the app isn't frozen. */}
        <View style={styles.packageBlock}>
          <Text style={styles.packageKicker}>EXPORT EVERYTHING</Text>
          <Text style={styles.packageTitle}>Collector Package</Text>
          <Text style={styles.packageSubtitle}>
            All four documents bundled into a single ZIP archive —
            ready to email, file, or hand off to a gallery.
          </Text>

          <View style={styles.packageManifest}>
            <Text style={styles.packageManifestRow}>
              01.  Certificate of Authenticity  ·  PDF
            </Text>
            <Text style={styles.packageManifestRow}>
              02.  Artwork Information Sheet  ·  PDF
            </Text>
            <Text style={styles.packageManifestRow}>
              03.  Exhibition Label  ·  PDF
            </Text>
            <Text style={styles.packageManifestRow}>
              04.  Collector Card  ·  PNG
            </Text>
          </View>

          <TouchableOpacity
            onPress={
              packageBusy
                ? undefined
                : async () => {
                    setPackageBusy(true);
                    setPackageProgress("Starting…");
                    Haptics.selectionAsync().catch(() => {});
                    try {
                      const shared = await shareCollectorPackage(
                        {
                          metadata: project.metadata,
                          frame: project.frame,
                          size: project.size,
                        },
                        {
                          informationSheetRef: sheetRef,
                          collectorCardRef: collectorRef,
                        },
                        (label) => setPackageProgress(label),
                      );
                      if (!shared) {
                        Alert.alert(
                          "Sharing unavailable",
                          "Sharing isn't supported on this device. Try on a phone.",
                        );
                      } else {
                        Haptics.notificationAsync(
                          Haptics.NotificationFeedbackType.Success,
                        ).catch(() => {});
                      }
                    } catch (err: any) {
                      console.warn("[collector-package] failed:", err);
                      Alert.alert(
                        "Couldn't build package",
                        err?.message ?? "Please try again.",
                      );
                    } finally {
                      setPackageBusy(false);
                      setPackageProgress("");
                    }
                  }
            }
            activeOpacity={0.85}
            style={[styles.packageBtn, packageBusy && { opacity: 0.7 }]}
            testID="kit-share-package"
          >
            {packageBusy ? (
              <>
                <ActivityIndicator
                  size="small"
                  color="#F8F4ED"
                  style={{ marginRight: 12 }}
                />
                <Text style={styles.packageBtnTxt}>
                  {(packageProgress || "Working…").toUpperCase()}
                </Text>
              </>
            ) : (
              <>
                <Ionicons name="archive-outline" size={16} color="#F8F4ED" />
                <Text style={styles.packageBtnTxt}>
                  SHARE COMPLETE PACKAGE
                </Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      </ScrollView>

      {/* OFF-SCREEN FULL-RES RENDERS — each wrapped in a ViewShot so
          captureRef can grab a print-resolution image. Positioned far
          off-screen + zero opacity so they never appear in the visible
          UI but still render their full pixel footprint.
          FORMAT — JPEG @ 0.88 (Phase T2.1 follow-up). The captureRef
          call in shareImage() passes its own format/quality which
          overrides these defaults, but we mirror them here so the
          intent is clear at the rendering site too. JPEG was chosen
          because the prior PNG captures at 1240px width produced
          ~14 MB files that WhatsApp iOS silently rejected on attach;
          JPEG at 88% drops the same composition to ~1–2 MB while
          remaining visually identical at phone-screen density. */}
      <View style={styles.offscreen} pointerEvents="none">
        <ViewShot ref={collectorRef} options={{ format: "jpg", quality: 0.88 }}>
          <CollectorCardLayout width={1080} project={project} />
        </ViewShot>
        <ViewShot ref={labelRef} options={{ format: "jpg", quality: 0.88 }}>
          <ExhibitionLabelLayout width={1080} project={project} />
        </ViewShot>
        <ViewShot ref={sheetRef} options={{ format: "jpg", quality: 0.88 }}>
          <ArtworkInformationSheet width={1240} project={project} />
        </ViewShot>
      </View>
    </View>
  );
}

// ─── Section card ──────────────────────────────────────────────────
function KitSection({
  number,
  title,
  subtitle,
  busy,
  onShare,
  shareLabel = "SHARE JPG",
  children,
}: {
  number: string;
  title: string;
  subtitle: string;
  busy: boolean;
  onShare: () => void;
  /** Optional override for the action button label. Defaults to
   *  "SHARE JPG" for the three image-based cards (Collector Card,
   *  Exhibition Label, Information Sheet) — JPEG @ 88% keeps shared
   *  files under ~1.5 MB so WhatsApp / iMessage / Mail handle them
   *  reliably; the prior PNG output produced ~14 MB files that
   *  WhatsApp silently rejected on attach. The Certificate section
   *  passes "SHARE PDF" instead so its archival print format reads
   *  clearly before the user taps. */
  shareLabel?: string;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionNumber}>{number}</Text>
        <View style={{ flex: 1, marginLeft: 12 }}>
          <Text style={styles.sectionTitle}>{title}</Text>
          <Text style={styles.sectionSubtitle}>{subtitle}</Text>
        </View>
      </View>
      <View style={styles.sectionPreview}>{children}</View>
      <TouchableOpacity
        onPress={busy ? undefined : onShare}
        activeOpacity={0.85}
        style={[styles.shareBtn, busy && { opacity: 0.6 }]}
        testID={`kit-share-${number}`}
      >
        {busy ? (
          <ActivityIndicator size="small" color="#1A1817" />
        ) : (
          <>
            <Ionicons name="share-outline" size={16} color="#1A1817" />
            <Text style={styles.shareBtnTxt}>{shareLabel}</Text>
          </>
        )}
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "#F4EFE6",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingBottom: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: "#1A18171A",
    backgroundColor: "#F4EFE6",
  },
  headerCenter: { flex: 1, alignItems: "center" },
  headerKicker: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 10,
    letterSpacing: 3,
    color: "#8A8378",
  },
  headerTitle: {
    fontFamily: Fonts.display,
    fontStyle: "italic",
    fontSize: 16,
    color: "#1A1817",
    marginTop: 2,
  },
  scroll: {
    paddingHorizontal: 24,
    paddingTop: 24,
  },
  intro: {
    fontFamily: Fonts.body,
    fontSize: 13,
    lineHeight: 20,
    color: "#6E665C",
    marginBottom: 28,
  },
  section: {
    marginBottom: 36,
    alignItems: "center",
  },
  sectionHeader: {
    flexDirection: "row",
    alignSelf: "stretch",
    alignItems: "center",
    marginBottom: 14,
  },
  sectionNumber: {
    fontFamily: Fonts.display,
    fontStyle: "italic",
    fontSize: 22,
    color: "#A39B90",
  },
  sectionTitle: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 14,
    letterSpacing: 2,
    color: "#1A1817",
  },
  sectionSubtitle: {
    fontFamily: Fonts.body,
    fontSize: 12,
    color: "#8A8378",
    marginTop: 2,
  },
  sectionPreview: {
    boxShadow: "0px 6px 24px rgba(0,0,0,0.10)" as any,
  },
  previewWrap: {
    overflow: "hidden",
  },
  shareBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginTop: 14,
    paddingVertical: 10,
    paddingHorizontal: 24,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#1A18174D",
    borderRadius: 22,
    backgroundColor: "#FFFFFFCC",
  },
  shareBtnTxt: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 11,
    letterSpacing: 2,
    color: "#1A1817",
  },
  // T2.2 — Collector Package Export block. Deliberately darker than
  // the per-section cards so it reads as the "headline" action for
  // the entire suite, but still museum-restrained.
  packageBlock: {
    marginTop: 36,
    marginBottom: 8,
    padding: 24,
    backgroundColor: "#1A1817",
    borderRadius: 4,
  },
  packageKicker: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 9,
    letterSpacing: 3,
    color: "#8A8378",
    marginBottom: 6,
  },
  packageTitle: {
    fontFamily: Fonts.display,
    fontStyle: "italic",
    fontSize: 22,
    color: "#F8F4ED",
    marginBottom: 8,
  },
  packageSubtitle: {
    fontFamily: Fonts.body,
    fontSize: 13,
    lineHeight: 19,
    color: "#C5BFB3",
    marginBottom: 20,
  },
  packageManifest: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#3A3631",
    paddingTop: 16,
    paddingBottom: 4,
    marginBottom: 18,
    gap: 6,
  },
  packageManifestRow: {
    fontFamily: Fonts.body,
    fontSize: 12,
    letterSpacing: 0.4,
    color: "#E0D9CC",
  },
  packageBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 14,
    paddingHorizontal: 22,
    borderRadius: 26,
    backgroundColor: "#3A3631",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#5A5651",
    gap: 10,
  },
  packageBtnTxt: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 11,
    letterSpacing: 2.2,
    color: "#F8F4ED",
  },
  offscreen: {
    position: "absolute",
    left: -10000,
    top: -10000,
    opacity: 0,
  },
  emptyTitle: {
    fontFamily: Fonts.display,
    fontStyle: "italic",
    fontSize: 22,
    color: "#1A1817",
    textAlign: "center",
    marginTop: 60,
  },
  emptyBody: {
    fontFamily: Fonts.body,
    fontSize: 14,
    color: "#6E665C",
    textAlign: "center",
    paddingHorizontal: 40,
    marginTop: 12,
  },
  emptyBackBtn: {
    alignSelf: "center",
    marginTop: 30,
    paddingHorizontal: 22,
    paddingVertical: 11,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#1A18174D",
    borderRadius: 22,
  },
  emptyBackTxt: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 11,
    letterSpacing: 2,
    color: "#1A1817",
  },
});
