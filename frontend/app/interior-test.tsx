/**
 * PHASE I2-C DIAGNOSTIC SCREEN
 *
 * Temporary visual-verification harness for the new per-environment
 * shadow profiles. Renders the same artwork through InteriorPreview
 * across the four anchor environments (White Gallery, Warm
 * Contemporary, Charcoal Collector, Scandinavian Minimal), and
 * through five different frame materials (walnut, oak, white-ash,
 * matte aluminum, bronze) on White Gallery for the material-identity
 * realism check.
 *
 * Delete this file after the user signs off on Phase I2-C.
 */

import React, { useEffect, useState } from "react";
import {
  ScrollView,
  View,
  Text,
  StyleSheet,
  useWindowDimensions,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import InteriorPreview from "@/src/components/interior/InteriorPreview";
import { INTERIOR_ENVIRONMENTS } from "@/src/lib/interiorEnvironments";
import { api, type FrameOption, type SizePreset } from "@/src/lib/api";

const TEST_PHOTO_URI =
  "https://images.unsplash.com/photo-1506905925346-21bda4d32df4?w=1600&q=80";
const TEST_PHOTO_ASPECT = 1.5;

const ANCHOR_IDS = [
  "white-gallery",
  "warm-living-room",
  "charcoal-collector",
  "scandinavian-minimal",
  "collector-library",
  "concrete-gallery",
  "luxury-hotel-suite",
  "japanese-minimal",
];

export default function InteriorTestScreen() {
  const { width } = useWindowDimensions();
  const stageWidth = Math.min(width - 32, 720);

  const [frames, setFrames] = useState<FrameOption[]>([]);
  const [sizes, setSizes] = useState<SizePreset[]>([]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [fRes, sRes] = await Promise.all([api.getFrames(), api.getSizes()]);
        if (!cancelled) {
          setFrames(fRes.frames ?? []);
          setSizes(sRes.sizes ?? []);
        }
      } catch (e) {
        // eslint-disable-next-line no-console
        console.log("[interior-test] fetch failed", e);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const walnut = frames.find((f) => f.id === "editorial-walnut");
  const size16x20 = sizes.find((s) => s.id === "16x20") ?? sizes[0];

  if (!walnut || !size16x20) {
    return (
      <SafeAreaView style={styles.loading} testID="interior-test-screen">
        <Text>Loading frames &amp; sizes…</Text>
      </SafeAreaView>
    );
  }

  const anchors = ANCHOR_IDS.map((id) =>
    INTERIOR_ENVIRONMENTS.find((e) => e.id === id),
  ).filter((e): e is NonNullable<typeof e> => Boolean(e));

  // PROOF-OF-CONCEPT — Frame-replacement env for side-by-side comparison.
  const pocEnv = INTERIOR_ENVIRONMENTS.find((e) => e.id === "studio-mockup-poc");
  // Build a SHADOW twin of the PoC env that uses the SAME backplate
  // photo but renders via the LEGACY composite branch (with a digital
  // walnut frame placed where the real frame is). This is the only
  // honest apples-to-apples: same JPG, same user photo, two
  // architectures.
  const legacyTwin = pocEnv
    ? {
        ...pocEnv,
        id: "studio-mockup-legacy-twin",
        name: "Studio Mockup (legacy)",
        frameReplacement: undefined,
        previewZoom: 1.4,
        framePlacement: {
          // Centred on the same frame the PoC replaces, sized so the
          // synthesised digital frame occupies the same on-screen
          // share as the photographed frame in the source.
          centerX: 0.50,
          centerY: 0.50,
          maxFractionWidth: 0.36,
          maxFractionHeight: 0.60,
        },
        shadowProfile: {
          color: "#A09A93",
          opacity: 0.30,
          offset: 0.034,
          blur: 12,
        },
      }
    : null;

  return (
    <SafeAreaView style={styles.safe} testID="interior-test-screen">
      <ScrollView contentContainerStyle={styles.scroll}>
        {/* ─── SIDE-BY-SIDE: OVERLAY vs FRAME-REPLACEMENT ──────────── */}
        {pocEnv && legacyTwin ? (
          <View style={styles.pocBanner}>
            <Text style={styles.pocBadge}>OPTION B PROOF</Text>
            <Text style={styles.h1}>
              Same backplate · Same user photo · Two architectures
            </Text>

            <Text style={[styles.envName, { marginTop: 18 }]}>
              1. LEGACY OVERLAY ARCHITECTURE
            </Text>
            <Text style={styles.envCaption}>
              Digital walnut frame composited on top of the same backplate
              JPG. boxShadow synthesised. Frame is a React Native View.
            </Text>
            <View
              style={styles.stage}
              testID="poc-legacy-twin-stage"
            >
              <InteriorPreview
                environment={legacyTwin}
                photoUri={TEST_PHOTO_URI}
                photoAspect={TEST_PHOTO_ASPECT}
                frame={walnut}
                size={size16x20}
                matColor="#F1ECE3"
                matWidth={28}
                frameWidth={walnut.defaultWidth ?? 32}
                containerWidth={stageWidth}
              />
            </View>

            <Text style={[styles.envName, { marginTop: 24 }]}>
              2. FRAME-REPLACEMENT ARCHITECTURE (Option B)
            </Text>
            <Text style={styles.envCaption}>
              The real frame in the backplate stays. Only the inner-art
              rectangle is replaced with the user&apos;s photo. NO digital
              frame, NO boxShadow, NO synthesised shadow.
            </Text>
            <View
              style={styles.stage}
              testID="poc-frame-replacement-stage"
            >
              <InteriorPreview
                environment={pocEnv}
                photoUri={TEST_PHOTO_URI}
                photoAspect={TEST_PHOTO_ASPECT}
                frame={walnut}
                size={size16x20}
                matColor="#F1ECE3"
                matWidth={28}
                frameWidth={walnut.defaultWidth ?? 32}
                containerWidth={stageWidth}
              />
            </View>
          </View>
        ) : null}

        <View style={styles.divider} />
        <Text style={styles.h2}>Legacy composite — across 4 anchor envs</Text>
        <Text style={styles.h1}>Phase I2-C Shadow Verification</Text>
        <Text style={styles.h2}>Walnut · 16×20 · across 4 anchor envs</Text>

        {anchors.map((env) => (
          <View key={env.id} style={styles.section}>
            <Text style={styles.envName}>{env.name}</Text>
            <Text style={styles.envCaption}>{env.caption}</Text>
            <Text style={styles.envMeta}>
              shadow · opacity {env.shadowProfile.opacity} · blur{" "}
              {env.shadowProfile.blur}px · offset {env.shadowProfile.offset} ·{" "}
              {env.shadowProfile.color}
            </Text>
            <View
              style={styles.stage}
              testID={`interior-stage-${env.id}`}
            >
              <InteriorPreview
                environment={env}
                photoUri={TEST_PHOTO_URI}
                photoAspect={TEST_PHOTO_ASPECT}
                frame={walnut}
                size={size16x20}
                matColor="#F1ECE3"
                matWidth={28}
                frameWidth={walnut.defaultWidth ?? 32}
                containerWidth={stageWidth}
              />
            </View>
          </View>
        ))}

        <View style={styles.divider} />
        <Text style={styles.h2}>Material identity · White Gallery</Text>
        {frames.map((f) => (
          <View key={f.id} style={styles.section}>
            <Text style={styles.envName}>
              {f.name} — {f.material ?? "(no material)"}
            </Text>
            <View style={styles.stage} testID={`material-stage-${f.id}`}>
              <InteriorPreview
                environment={anchors[0]}
                photoUri={TEST_PHOTO_URI}
                photoAspect={TEST_PHOTO_ASPECT}
                frame={f}
                size={size16x20}
                matColor="#F1ECE3"
                matWidth={28}
                frameWidth={f.defaultWidth ?? 32}
                containerWidth={stageWidth}
              />
            </View>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#F7F5F0" },
  loading: { flex: 1, alignItems: "center", justifyContent: "center" },
  scroll: { padding: 16, paddingBottom: 64 },
  h1: {
    fontSize: 16,
    letterSpacing: 1.5,
    color: "#1A1817",
    marginBottom: 4,
    fontWeight: "500",
  },
  h2: {
    fontSize: 12,
    letterSpacing: 1.2,
    color: "#5C544C",
    marginBottom: 20,
    marginTop: 8,
    textTransform: "uppercase",
  },
  section: { marginBottom: 28 },
  envName: {
    fontSize: 13,
    color: "#1A1817",
    fontWeight: "500",
    marginBottom: 2,
  },
  envCaption: { fontSize: 11, color: "#7A716A", marginBottom: 4 },
  envMeta: {
    fontSize: 10,
    color: "#9C948A",
    marginBottom: 8,
    fontFamily: "monospace",
  },
  stage: { width: "100%", alignSelf: "center" },
  divider: {
    height: 1,
    backgroundColor: "#E5DFD3",
    marginVertical: 24,
  },
  pocBanner: {
    paddingBottom: 8,
  },
  pocBadge: {
    fontFamily: "monospace",
    fontSize: 9.5,
    letterSpacing: 2,
    color: "#3D2A1F",
    marginBottom: 6,
  },
  pocCaption: {
    fontSize: 11,
    color: "#5C544C",
    fontStyle: "italic",
    marginTop: 12,
  },
});
