/**
 * /dev/realism-compare — temporary side-by-side comparison route for
 * the June 2026 Pass 1–3 realism upgrade. Lets a reviewer see the
 * LEGACY and ENHANCED renderers next to each other on the same
 * artwork + frame + size, without flipping the persisted setting.
 *
 * Frames shown (the four the product owner asked for):
 *   • Gallery Black
 *   • Gallery White
 *   • Walnut Classic
 *   • Heritage Bronze   (Heritage Gold is draft-only in the catalogue)
 *
 * Removable in one commit along with the rendererMode singleton and
 * the Settings developer toggle once the upgrade is approved.
 */
import React, { useMemo } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Image,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Fonts, Gallery } from "@/src/lib/theme";
import FramedPhoto from "@/src/components/FramedPhoto";
import type { FrameOption } from "@/src/lib/api";

// Embedded reference artwork (small SVG) — keeps the page network-free
// so screenshots are deterministic. A simple still life with strong
// dark / light contrast so frame depth + shadow read clearly.
const SAMPLE_ARTWORK =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 400 500'>
       <defs>
         <linearGradient id='sky' x1='0' y1='0' x2='0' y2='1'>
           <stop offset='0' stop-color='#d4c5a8'/>
           <stop offset='1' stop-color='#8a755a'/>
         </linearGradient>
       </defs>
       <rect width='400' height='500' fill='url(#sky)'/>
       <path d='M0 380 L120 280 L210 340 L300 230 L400 320 L400 500 L0 500 Z' fill='#3d2f23'/>
       <circle cx='320' cy='110' r='42' fill='#f6e4b8'/>
     </svg>`,
  );

const WANTED_NAMES = [
  "Gallery Black",
  "Gallery White",
  "Walnut Classic",
  "Heritage Bronze",
];

// Hard-coded shape of the four review frames so the comparison page
// stays network-free and renders deterministically. Values mirror the
// fields seeded into MongoDB from the manifests; the renderer reads
// `color`, `matColor`, `material`, `finish`, `defaultWidth`, and
// `matWidth` to make every layer-by-layer rendering decision.
const REVIEW_FRAMES: FrameOption[] = [
  {
    id: "gallery-black",
    name: "Gallery Black",
    color: "#161616",
    matColor: "#F4EFE6",
    defaultWidth: 22,
    matWidth: 32,
    bevelColor: "rgba(0,0,0,0.6)",
    material: "paintedWood",
    finish: "matte",
    profileDepth: "gallery",
    mouldingWidthPx: 22,
  } as any,
  {
    id: "gallery-white",
    name: "Gallery White",
    color: "#F2EBDC",
    matColor: "#FFFFFF",
    defaultWidth: 22,
    matWidth: 32,
    bevelColor: "rgba(0,0,0,0.18)",
    material: "paintedWood",
    finish: "satin",
    profileDepth: "gallery",
    mouldingWidthPx: 22,
  } as any,
  {
    id: "editorial-walnut",
    name: "Walnut Classic",
    color: "#4B311F",
    matColor: "#F0E6D2",
    defaultWidth: 20,
    matWidth: 30,
    bevelColor: "rgba(0,0,0,0.45)",
    material: "walnut",
    finish: "grain",
    profileDepth: "medium",
    mouldingWidthPx: 20,
  } as any,
  {
    id: "heritage-bronze",
    name: "Heritage Bronze",
    color: "#7A5230",
    matColor: "#F4E9D4",
    defaultWidth: 24,
    matWidth: 34,
    bevelColor: "rgba(0,0,0,0.32)",
    material: "bronze",
    finish: "satin",
    profileDepth: "gallery",
    mouldingWidthPx: 24,
    linerWidth: 3,
    linerColor: "#C8A14A",
  } as any,
];

const TILE_W = 220;
const SAMPLE_ASPECT = 4 / 5;

export default function RealismCompareScreen() {
  const insets = useSafeAreaInsets();
  const frames = useMemo(() => REVIEW_FRAMES, []);

  return (
    <SafeAreaView style={styles.root} edges={["top"]}>
      <ScrollView
        contentContainerStyle={{
          paddingBottom: insets.bottom + 60,
          paddingHorizontal: 16,
        }}
      >
        <View style={styles.header}>
          <Text style={styles.eyebrow}>REALISM PASS · JUNE 2026</Text>
          <Text style={styles.title}>Legacy ↔ Enhanced</Text>
          <Text style={styles.body}>
            Pass 1 — Rebate inner walls (4 visible side-wall planes)
          </Text>
          <Text style={styles.body}>
            Pass 2 — Directional cast + tight contact shadow pair
          </Text>
          <Text style={styles.body}>
            Pass 3 — Mat bevel catch-light · Fillet renderer support
          </Text>
        </View>

        {/* Source artwork chip — what's being framed below. */}
        <View style={styles.artworkChip}>
          <Image
            source={{ uri: SAMPLE_ARTWORK }}
            style={styles.artworkChipImg}
            resizeMode="cover"
          />
          <View style={{ flex: 1 }}>
            <Text style={styles.chipKicker}>REFERENCE ARTWORK</Text>
            <Text style={styles.chipTitle}>
              Sample still life · 4:5 · 16×20 in
            </Text>
            <Text style={styles.chipNote}>
              Same artwork, mat width, frame width, and size on both renderers.
            </Text>
          </View>
        </View>

        {frames.map((frame) => (
          <View key={frame.id} style={styles.frameRow}>
            <Text style={styles.frameName}>{frame.name}</Text>
            <View style={styles.pair}>
              <ComparePanel
                label="LEGACY"
                frame={frame}
                forceMode="legacy"
              />
              <ComparePanel
                label="ENHANCED"
                frame={frame}
                forceMode="enhanced"
              />
            </View>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

function ComparePanel({
  label,
  frame,
  forceMode,
}: {
  label: string;
  frame: FrameOption;
  forceMode: "legacy" | "enhanced";
}) {
  return (
    <View style={styles.panel}>
      <Text style={styles.panelLabel}>{label}</Text>
      <View style={styles.panelInner}>
        <FramedPhoto
          photoUri={SAMPLE_ARTWORK}
          frame={frame}
          containerWidth={TILE_W}
          aspect={SAMPLE_ASPECT}
          photoAspect={SAMPLE_ASPECT}
          photoLockedLayout
          forceRendererMode={forceMode}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Gallery.bg },
  header: { paddingTop: 18, paddingBottom: 14 },
  eyebrow: {
    color: Gallery.gold,
    fontFamily: Fonts.bodyMedium,
    fontSize: 10,
    letterSpacing: 3,
  },
  title: {
    color: Gallery.ink,
    fontFamily: Fonts.display,
    fontSize: 26,
    marginTop: 6,
    marginBottom: 14,
  },
  body: {
    color: Gallery.inkSoft,
    fontFamily: Fonts.body,
    fontSize: 12,
    lineHeight: 18,
  },
  artworkChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: Gallery.bgElev,
    borderRadius: 10,
    padding: 12,
    marginTop: 8,
    marginBottom: 22,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Gallery.borderHairline,
  },
  artworkChipImg: {
    width: 56,
    height: 70,
    borderRadius: 4,
    backgroundColor: "#000",
  },
  chipKicker: {
    color: Gallery.gold,
    fontFamily: Fonts.bodyMedium,
    fontSize: 9,
    letterSpacing: 2,
  },
  chipTitle: {
    color: Gallery.ink,
    fontFamily: Fonts.body,
    fontSize: 13,
    marginTop: 2,
  },
  chipNote: {
    color: Gallery.inkMuted,
    fontFamily: Fonts.body,
    fontStyle: "italic",
    fontSize: 11,
    marginTop: 4,
  },
  loadingWrap: { alignItems: "center", gap: 10, paddingVertical: 30 },
  frameRow: { marginBottom: 28 },
  frameName: {
    color: Gallery.ink,
    fontFamily: Fonts.bodySemibold,
    fontSize: 14,
    letterSpacing: 2,
    marginBottom: 12,
    textTransform: "uppercase",
  },
  pair: { flexDirection: "row", justifyContent: "space-between", gap: 16 },
  panel: {
    flex: 1,
    alignItems: "center",
    backgroundColor: Gallery.bgElev,
    borderRadius: 10,
    paddingTop: 10,
    paddingBottom: 18,
    paddingHorizontal: 6,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Gallery.borderHairline,
  },
  panelLabel: {
    color: Gallery.gold,
    fontFamily: Fonts.bodyMedium,
    fontSize: 9,
    letterSpacing: 2.4,
    marginBottom: 12,
  },
  panelInner: { alignItems: "center", justifyContent: "center" },
});
