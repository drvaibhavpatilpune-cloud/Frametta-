/**
 * interior-audit.tsx — DEV-ONLY curation review route.
 *
 * Renders the 3 "hold" envs (concrete-gallery, japanese-minimal,
 * luxury-hotel-suite) each with the SAME sample artwork composited
 * in, so the user can apply the interior quality bar against actual
 * rendered output rather than empty backplates.
 *
 * Sample artwork: Scandinavian Oak frame · cream archival mat ·
 * 16×20 landscape · mountain landscape photograph — the canonical
 * test combo used across the AI POC and earlier audits.
 *
 * Remove this file after the curation decision is made.
 */

import React, { useEffect, useState } from "react";
import { View, Text, StyleSheet, ScrollView } from "react-native";
import InteriorPreview from "@/src/components/interior/InteriorPreview";
import { findInteriorEnvironment } from "@/src/lib/interiorEnvironments";
import { api } from "@/src/lib/api";
import type { FrameOption, SizePreset } from "@/src/lib/api";

const SAMPLE_PHOTO_URI =
  "https://images.unsplash.com/photo-1469474968028-56623f02e42e?w=1200&q=85";

const HOLD_ENV_IDS = [
  "white-gallery", // shipping benchmark — for reference comparison
  "concrete-gallery",
  "japanese-minimal",
  "luxury-hotel-suite",
];

export default function InteriorAuditScreen() {
  const [frame, setFrame] = useState<FrameOption | null>(null);
  const [size, setSize] = useState<SizePreset | null>(null);

  useEffect(() => {
    (async () => {
      const [framesRes, sizesRes] = await Promise.all([
        api.getFrames(),
        api.getSizes(),
      ]);
      const f =
        framesRes.frames.find((x) => x.id === "scandinavian-oak") ??
        framesRes.frames[0];
      const s =
        sizesRes.sizes.find((x) => x.id === "16x20") ?? sizesRes.sizes[0];
      const landscape: SizePreset = { ...s, width: s.height, height: s.width };
      setFrame(f);
      setSize(landscape);
    })();
  }, []);

  if (!frame || !size) {
    return (
      <View style={s.loading}>
        <Text>Loading…</Text>
      </View>
    );
  }

  const photoAspect = size.width / size.height;
  const TILE_W = 340;

  return (
    <ScrollView contentContainerStyle={s.scroll}>
      <Text style={s.h1}>Interior Curation Audit — Hold Envs vs Bar</Text>
      <Text style={s.sub}>
        Same artwork (Scandinavian Oak · 16×20 · mountain landscape) in each.{"\n"}
        Apply the quality bar: artwork first, frame visible, scale believable,
        architecture supportive not competing.
      </Text>
      {HOLD_ENV_IDS.map((id) => {
        const env = findInteriorEnvironment(id);
        if (!env) return null;
        const isBenchmark = id === "white-gallery";
        return (
          <View key={id} style={s.row}>
            <View style={s.labelCol}>
              <Text style={s.envName}>{env.name.toUpperCase()}</Text>
              <Text style={s.envCaption}>{env.caption}</Text>
              <Text style={s.envId}>id: {env.id}</Text>
              {isBenchmark ? (
                <Text style={s.tagShip}>SHIPPING</Text>
              ) : (
                <Text style={s.tagHold}>HOLD</Text>
              )}
            </View>
            <View style={{ width: TILE_W }}>
              <InteriorPreview
                environment={env}
                photoUri={SAMPLE_PHOTO_URI}
                photoAspect={photoAspect}
                frame={frame}
                size={size}
                matColor="#F2EAD6"
                matWidth={(frame as any)?.matWidth ?? 22}
                frameWidth={(frame as any)?.defaultWidth ?? 14}
                containerWidth={TILE_W}
              />
            </View>
          </View>
        );
      })}
      <Text style={s.bar}>
        BAR: ✓ Artwork first · ✓ Frame visible · ✓ Mat visible · ✓ Scale
        believable · ✓ Meaningful wall presence · ✓ Room supports · ✓ Would
        share
      </Text>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  loading: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#F8F4ED",
  },
  scroll: {
    padding: 24,
    backgroundColor: "#EFE9DD",
    gap: 28,
    alignItems: "center",
  },
  h1: { fontSize: 18, fontWeight: "600", color: "#1A1817" },
  sub: {
    fontSize: 12,
    color: "#6E665C",
    textAlign: "center",
    lineHeight: 17,
    marginBottom: 8,
  },
  row: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 18,
    backgroundColor: "#FBF7EE",
    padding: 16,
    borderRadius: 6,
  },
  labelCol: {
    width: 160,
    paddingTop: 4,
  },
  envName: {
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 1.5,
    color: "#1A1817",
    marginBottom: 4,
  },
  envCaption: {
    fontSize: 11,
    color: "#6E665C",
    fontStyle: "italic",
    marginBottom: 6,
  },
  envId: { fontSize: 9, color: "#8A8378", marginBottom: 8 },
  tagShip: {
    fontSize: 9,
    color: "#3D5128",
    fontWeight: "600",
    letterSpacing: 1.4,
  },
  tagHold: {
    fontSize: 9,
    color: "#7A5A35",
    fontWeight: "600",
    letterSpacing: 1.4,
  },
  bar: {
    fontSize: 11,
    color: "#6E665C",
    textAlign: "center",
    lineHeight: 17,
    marginTop: 12,
  },
});
