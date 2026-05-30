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

  return (
    <SafeAreaView style={styles.safe} testID="interior-test-screen">
      <ScrollView contentContainerStyle={styles.scroll}>
        {/* ─── PROOF-OF-CONCEPT BANNER ─────────────────────────────── */}
        {pocEnv ? (
          <View style={styles.pocBanner}>
            <Text style={styles.pocBadge}>OPTION B PoC</Text>
            <Text style={styles.h1}>Frame-Replacement Architecture</Text>
            <Text style={styles.h2}>
              backplate is a photo of a REAL installed frame · only the
              inner-art pixels are replaced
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
            <Text style={styles.pocCaption}>
              ↑ Frame · shadow · wall · perspective · light direction: ALL
              from the source photo. Only the user&apos;s photo is
              composited (axis-aligned, no transforms).
            </Text>
          </View>
        ) : null}

        <View style={styles.divider} />
        <Text style={styles.h2}>Legacy composite architecture (for comparison)</Text>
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
