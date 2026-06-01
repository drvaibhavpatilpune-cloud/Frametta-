/**
 * cert-preview.tsx — DEV-ONLY preview route for the Certificate of
 * Authenticity layout. Mounts the layout with synthetic sample data
 * so the redesign can be visually reviewed without going through
 * the full home → upload → export → kit flow.
 *
 * Remove this file before shipping if it's no longer needed; it has
 * no production callers.
 */

import React, { useEffect, useState } from "react";
import { View, Text, StyleSheet, ScrollView } from "react-native";
import CertificateOfAuthenticityLayout from "@/src/components/presentation/layouts/CertificateOfAuthenticityLayout";
import { api } from "@/src/lib/api";
import type { FrameOption, SizePreset } from "@/src/lib/api";

const SAMPLE_PHOTO =
  "https://images.unsplash.com/photo-1547826039-bfc35e0f1ea8?auto=format&fit=crop&w=800&q=80";

export default function CertPreviewScreen() {
  const [frame, setFrame] = useState<FrameOption | null>(null);
  const [size, setSize] = useState<SizePreset | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const [framesRes, sizesRes] = await Promise.all([api.getFrames(), api.getSizes()]);
        const frames = framesRes.frames;
        const sizes = sizesRes.sizes;
        // Prefer the Scandinavian oak frame for the user's example case.
        const oak = frames.find((f) => f.id === "scandinavian-oak") ?? frames[1] ?? frames[0];
        const size8x10 = sizes.find((s) => s.id === "8x10") ?? sizes[2] ?? sizes[0];
        setFrame(oak);
        setSize(size8x10);
      } catch (e) {
        console.warn("[cert-preview] failed to load catalogue", e);
      }
    })();
  }, []);

  if (!frame || !size) {
    return (
      <View style={styles.loading}>
        <Text>Loading sample data…</Text>
      </View>
    );
  }

  const project = {
    metadata: {
      title: "Beautiful",
      artistName: "Dr Ashwini Patil",
      year: "2026",
      edition: "3 / 10",
      medium: "Watercolour on Paper",
    } as any,
    frame,
    size,
    photoUri: SAMPLE_PHOTO,
    photoAspect: size.width / size.height,
  };

  return (
    <ScrollView contentContainerStyle={styles.scroll}>
      <Text style={styles.heading}>Certificate of Authenticity — DEV PREVIEW</Text>
      <View style={styles.card}>
        <CertificateOfAuthenticityLayout width={360} project={project} />
      </View>
      <Text style={styles.heading}>Wider variant — 520 (closer to print render)</Text>
      <View style={styles.card}>
        <CertificateOfAuthenticityLayout width={520} project={project} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: "#F8F4ED" },
  scroll: {
    padding: 24,
    backgroundColor: "#E8E0D2",
    alignItems: "center",
    gap: 24,
  },
  heading: {
    fontSize: 12,
    letterSpacing: 1.5,
    color: "#1A1817",
    fontWeight: "600",
    marginTop: 12,
  },
  card: {
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.06,
    shadowRadius: 12,
  },
});
