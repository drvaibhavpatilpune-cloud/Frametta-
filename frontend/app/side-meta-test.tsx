/**
 * side-meta-test — dev harness for verifying the SideMetadata
 * museum-wall-label refinement.
 *
 * URL query params:
 *   ?preset=gallery-white|warm-paper|charcoal-studio|collector-neutral
 *   ?w=NUMBER (canvas width in points, default 540)
 */
import React from "react";
import { View, Text, StyleSheet, ScrollView } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams } from "expo-router";

import CanvasInterior from "@/src/components/export/CanvasInterior";
import {
  EXPORT_PRESETS,
  getCanvasComposition,
  type ExportPreset,
} from "@/src/lib/exportPresets";
import type { ExportSnapshot } from "@/src/lib/exportBus";
import type { PlacardMetadata } from "@/src/lib/placardMetadata";

const STUB_PHOTO =
  "https://images.unsplash.com/photo-1506905925346-21bda4d32df4?w=1080&q=80&auto=format&fit=crop";

const STUB_FRAME: ExportSnapshot["frame"] = {
  id: "gallery-minimal-aluminum",
  name: "Gallery Minimal",
  archetype: "Gallery Minimal",
  category: "Modern",
  collection: "modern",
  color: "#1B1C1E",
  defaultWidth: 6,
  finish: "matte",
  floatGap: 0,
  isPremium: false,
  linerColor: null,
  linerWidth: 0,
  matColor: "#F2EAD6",
  matWidth: 0,
  material: "matte-aluminum",
  materialOverlay: null,
  materialTint: null,
  outerRadius: 0,
  profile: "hairline",
  profileDepth: "slim",
  recommendedFor: ["photo", "modern", "minimal"],
  style: "procedural",
  tags: ["modern", "minimal", "gallery", "aluminum"],
  textureUrl: null,
  accentTone: "#2A2B2D",
  bevelColor: "rgba(255,255,255,0.08)",
  activeFlag: true,
  orderingWeight: 0,
} as any;

const STUB_SIZE: ExportSnapshot["size"] = {
  id: "a2",
  label: "A2",
  width: 16.5,
  height: 23.4,
  unit: "in" as any,
  aspectRatio: 0.7051,
  activeFlag: true,
  exportScalingProfile: "medium",
  group: "metric",
  orderingWeight: 0,
} as any;

const STUB_METADATA: PlacardMetadata = {
  artistName: "Dr Ashwini Patil",
  title: "Mountain",
  year: "2026",
};

function PresetPanel({ preset, canvasW }: { preset: ExportPreset; canvasW: number }) {
  const canvasH = Math.round(canvasW * (1350 / 1080));
  const comp = getCanvasComposition({
    preset,
    canvasW,
    canvasH,
    sizeAspect: STUB_SIZE.width / STUB_SIZE.height,
    profileDepth: "slim",
    scale: 1,
    withCollectorCard: true,
  });
  return (
    <View
      style={{
        width: canvasW,
        height: canvasH,
        backgroundColor: preset.canvas,
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
      }}
    >
      <CanvasInterior
        preset={preset}
        scale={1}
        previewBudgetW={comp.previewBudgetW}
        previewBudgetH={comp.previewBudgetH}
        shadow={comp.shadow}
        photoUri={STUB_PHOTO}
        frame={STUB_FRAME}
        size={STUB_SIZE}
        sizeAspect={STUB_SIZE.width / STUB_SIZE.height}
        matWidth={0}
        matColor={STUB_FRAME.matColor}
        frameWidth={STUB_FRAME.defaultWidth}
        photoAspect={STUB_SIZE.width / STUB_SIZE.height}
        withCollectorCard
        presentationFormat="single"
        metadata={STUB_METADATA}
      />
    </View>
  );
}

export default function SideMetaTestPage() {
  const params = useLocalSearchParams<{ preset?: string; w?: string }>();
  const presetId = params.preset || "gallery-white";
  const w = parseInt(String(params.w || "540"), 10);
  const preset =
    EXPORT_PRESETS.find((p) => p.id === presetId) || EXPORT_PRESETS[0];

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: preset.chromeBg }]}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={[styles.title, { color: preset.ink.primary }]}>
          {preset.name}
        </Text>
        <Text style={[styles.subtitle, { color: preset.ink.secondary }]}>
          Frame Only · {w}pt × {Math.round(w * 1350 / 1080)}pt
        </Text>
        <PresetPanel preset={preset} canvasW={w} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { padding: 16, alignItems: "flex-start" },
  title: { fontSize: 18, fontWeight: "600", marginBottom: 2 },
  subtitle: {
    fontSize: 11,
    letterSpacing: 1.2,
    textTransform: "uppercase",
    marginBottom: 12,
  },
});
