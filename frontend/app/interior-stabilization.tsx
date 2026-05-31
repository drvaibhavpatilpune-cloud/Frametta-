/**
 * interior-stabilization — verification harness for the 3 approved
 * frame-replacement environments. Renders each at the same canvas
 * size with a sample landscape photo so the user can confirm:
 *   1. Artwork stays fully inside photographed frame
 *   2. No artwork extends beyond moulding
 *   3. Frame remains visible
 *   4. Preview size is usable
 *   5. All 3 follow ONE consistent compositing rule
 */
import React from "react";
import { View, Text, StyleSheet, ScrollView } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useLocalSearchParams } from "expo-router";
import InteriorPreview from "@/src/components/interior/InteriorPreview";
import {
  INTERIOR_ENVIRONMENTS,
  type InteriorEnvironment,
} from "@/src/lib/interiorEnvironments";
import type { FrameOption, SizePreset } from "@/src/lib/api";

const STUB_PHOTO =
  "https://images.unsplash.com/photo-1506905925346-21bda4d32df4?w=1080&q=80&auto=format&fit=crop";

const STUB_FRAME = {
  id: "gallery-minimal-aluminum",
  name: "Gallery Minimal",
  defaultWidth: 6,
  material: "matte-aluminum",
  matColor: "#F2EAD6",
  matWidth: 0,
  color: "#1B1C1E",
  profile: "hairline",
  profileDepth: "slim",
  finish: "matte",
} as unknown as FrameOption;

const STUB_SIZE = {
  id: "a2",
  label: "A2",
  width: 16.5,
  height: 23.4,
  unit: "in",
} as unknown as SizePreset;

const APPROVED_IDS = new Set([
  "living-room-hero",
  "warm-contemporary-console",
  "charcoal-collector",
]);

function PreviewBlock({
  env,
  canvasW,
}: {
  env: InteriorEnvironment;
  canvasW: number;
}) {
  return (
    <View style={styles.block}>
      <Text style={styles.envName}>{env.name.toUpperCase()}</Text>
      <Text style={styles.envCaption}>{env.caption}</Text>
      <View
        style={{
          width: canvasW,
          aspectRatio: env.imageAspect,
          backgroundColor: "#000",
          overflow: "hidden",
        }}
      >
        <InteriorPreview
          environment={env}
          photoUri={STUB_PHOTO}
          photoAspect={1.5}
          frame={STUB_FRAME}
          size={STUB_SIZE}
          matColor="#F2EAD6"
          matWidth={0}
          frameWidth={6}
          containerWidth={canvasW}
        />
      </View>
    </View>
  );
}

export default function InteriorStabilizationPage() {
  const params = useLocalSearchParams<{ env?: string; w?: string }>();
  const w = parseInt(String(params.w || "440"), 10);
  // De-duplicate by id (the legacy charcoal-collector entry at the
  // top of the catalogue lacks a frameReplacement spec; we want the
  // approved one). Filter to only entries that carry a
  // frameReplacement spec.
  const approved = INTERIOR_ENVIRONMENTS.filter(
    (e) => APPROVED_IDS.has(e.id) && (e as any).frameReplacement,
  );
  const filtered = params.env
    ? approved.filter((e) => e.id === params.env)
    : approved;
  return (
    <SafeAreaView style={styles.root}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={styles.title}>Interior Stabilization — 3 envs</Text>
        <Text style={styles.subtitle}>
          One consistent rule · frame stays inside moulding · ~77% fill
        </Text>
        {filtered.map((e) => (
          <PreviewBlock key={e.id} env={e} canvasW={w} />
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#1A1916" },
  scroll: { padding: 16, alignItems: "flex-start" },
  title: { color: "#fff", fontSize: 18, fontWeight: "600", marginBottom: 2 },
  subtitle: {
    color: "#9A9285",
    fontSize: 11,
    letterSpacing: 1.2,
    marginBottom: 18,
  },
  block: { marginBottom: 24 },
  envName: {
    color: "#E8E2D6",
    fontSize: 12,
    letterSpacing: 2,
    marginBottom: 2,
  },
  envCaption: {
    color: "#9A9285",
    fontSize: 11,
    marginBottom: 10,
  },
});
