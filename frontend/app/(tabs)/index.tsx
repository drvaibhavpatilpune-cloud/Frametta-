import React, { useCallback, useEffect, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Alert,
} from "react-native";
import { useRouter, useFocusEffect } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import * as ImageManipulator from "expo-image-manipulator";
import * as Haptics from "expo-haptics";
import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

import { Colors, Fonts, Shadows } from "@/src/lib/theme";
import { api, type FrameOption, type Project } from "@/src/lib/api";
import FramedPhoto from "@/src/components/FramedPhoto";
import {
  normalizePlacardMetadata,
  hasAnyPlacardMetadata,
  type PlacardMetadata,
} from "@/src/lib/placardMetadata";

/** humanize a backend material slug like "natural-oak" → "Natural Oak". */
function humanizeMaterial(slug: string | undefined | null): string {
  if (!slug) return "";
  return slug
    .split("-")
    .map((s) => (s.length === 0 ? s : s[0].toUpperCase() + s.slice(1)))
    .join(" ");
}

// Downscale a picked photo to a max edge — keeps everything downstream snappy.
const MAX_EDGE = 3200;
async function downscaleIfNeeded(uri: string, w: number, h: number): Promise<{ uri: string; width: number; height: number }> {
  const longest = Math.max(w, h);
  if (longest <= MAX_EDGE) return { uri, width: w, height: h };
  const scale = MAX_EDGE / longest;
  const result = await ImageManipulator.manipulateAsync(
    uri,
    [{ resize: { width: Math.round(w * scale), height: Math.round(h * scale) } }],
    { compress: 0.88, format: ImageManipulator.SaveFormat.JPEG },
  );
  return { uri: result.uri, width: result.width, height: result.height };
}

export default function HomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [recents, setRecents] = useState<Project[]>([]);
  const [loadingPick, setLoadingPick] = useState(false);
  const [archetypes, setArchetypes] = useState<FrameOption[]>([]);

  const loadRecents = useCallback(async () => {
    try {
      const data = await api.listProjects();
      setRecents(data.projects ?? []);
    } catch {
      setRecents([]);
    }
  }, []);

  useEffect(() => {
    api
      .getFrames()
      .then((r) => setArchetypes(r.frames ?? []))
      .catch(() => setArchetypes([]));
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadRecents();
    }, [loadRecents]),
  );

  const pickFromGallery = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert(
          "Photo Access Needed",
          "Please allow photo access to frame your memories.",
          [{ text: "OK" }],
        );
        return;
      }
      setLoadingPick(true);
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        quality: 0.92,
        allowsEditing: false,
      });
      if (!result.canceled && result.assets?.[0]) {
        const a = result.assets[0];
        const aspect = (a.width ?? 4) / (a.height ?? 5);
        // Navigate INSTANTLY with the raw URI — editor will background-downscale.
        router.push({
          pathname: "/editor",
          params: { photo: a.uri, aspect: String(aspect) },
        });
      }
    } finally {
      setLoadingPick(false);
    }
  };

  const captureFromCamera = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        Alert.alert("Camera Access Needed", "Please allow camera access to capture a photo.");
        return;
      }
      setLoadingPick(true);
      const result = await ImagePicker.launchCameraAsync({
        quality: 0.92,
      });
      if (!result.canceled && result.assets?.[0]) {
        const a = result.assets[0];
        const aspect = (a.width ?? 4) / (a.height ?? 5);
        router.push({
          pathname: "/editor",
          params: { photo: a.uri, aspect: String(aspect) },
        });
      }
    } finally {
      setLoadingPick(false);
    }
  };

  return (
    <View style={styles.root} testID="home-screen">
      <SafeAreaView edges={["top"]} style={{ backgroundColor: Colors.bg }}>
        <View style={styles.heroInner}>
          <View style={styles.brandRow}>
            <Text style={styles.brand}>FRAMECRAFT</Text>
            <View style={styles.brandDot} />
            <Text style={styles.brandSub}>STUDIO</Text>
          </View>

          {/* Editorial museum-wall motif — the 3 archetypes at rest.
              No photographic background, no dramatic gradient.
              Just three quiet frames hung on a calm ivory wall. */}
          <View style={styles.archetypeRow} pointerEvents="none">
            {archetypes.slice(0, 3).map((f, i) => (
              <View
                key={f.id}
                style={[
                  styles.archetypeTile,
                  i === 1 ? styles.archetypeTileCenter : styles.archetypeTileSide,
                ]}
              >
                <FramedPhoto
                  photoUri={null}
                  frame={f}
                  containerWidth={i === 1 ? 96 : 76}
                  aspect={i === 1 ? 4 / 5 : 3 / 4}
                  showShadow
                  showGlassReflection={false}
                />
              </View>
            ))}
          </View>

          <View style={styles.heroMid}>
            <Text style={styles.tagline}>The art of framing,</Text>
            <Text style={styles.taglineEm}>elevated.</Text>
            <Text style={styles.subline}>
              Transform any photograph into a curated, gallery-grade work of art.
            </Text>
          </View>

          <View style={styles.ctaCol}>
            <TouchableOpacity
              style={styles.primaryCta}
              onPress={pickFromGallery}
              disabled={loadingPick}
              activeOpacity={0.85}
              testID="cta-frame-photo"
            >
              {loadingPick ? (
                <ActivityIndicator color={Colors.inkOn} />
              ) : (
                <>
                  <Ionicons name="images-outline" size={18} color={Colors.inkOn} />
                  <Text style={styles.primaryCtaText}>Frame a Photo</Text>
                </>
              )}
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.secondaryCta}
              onPress={captureFromCamera}
              activeOpacity={0.85}
              testID="cta-camera"
            >
              <Ionicons name="camera-outline" size={16} color={Colors.textPrimary} />
              <Text style={styles.secondaryCtaText}>Capture with Camera</Text>
            </TouchableOpacity>
          </View>
        </View>
      </SafeAreaView>

      <View style={styles.heroDivider} />

      <View style={[styles.recentSection, { paddingBottom: insets.bottom + 90 }]}>
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionLabel}>YOUR ATELIER</Text>
          <Text style={styles.sectionTitle}>Recent Works</Text>
        </View>
        {recents.length === 0 ? (
          <View style={styles.emptyState} testID="recents-empty">
            <Ionicons name="image-outline" size={28} color={Colors.textMuted} />
            <Text style={styles.emptyText}>Your framed pieces will appear here.</Text>
          </View>
        ) : (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ paddingHorizontal: 24, gap: 12 }}
          >
            {recents.map((p) => {
              // P1 Phase 3 — render editorial metadata when present.
              // Per product brief: thumbnail is hero; metadata is a
              // restrained 2–3 line summary that improves recognition.
              const meta = normalizePlacardMetadata(
                p.placardMetadata as PlacardMetadata | null | undefined,
              );
              const hasMeta = hasAnyPlacardMetadata(meta);
              // Footer fallback to exhibition (per user choice) when both
              // collection and exhibition are set; otherwise show
              // whichever exists. Empty string sentinel keeps the
              // conditional render terse below.
              const footerLine = meta.exhibitionTitle || meta.collection || "";

              // Frame + material micro-line — appears only when at least
              // one editorial field is set, to avoid duplicating frame
              // info on default-without-metadata cards (which already
              // signal frame via the thumbnail's framed render).
              const frameOption = archetypes.find((a) => a.id === p.frameId);
              const frameMaterial = humanizeMaterial(
                (frameOption as any)?.material as string | undefined,
              );
              const frameSpecLine =
                hasMeta && frameOption
                  ? `${frameOption.name}${frameMaterial ? ` · ${frameMaterial}` : ""}`
                  : "";

              return (
                <TouchableOpacity
                  key={p.id}
                  style={styles.recentCardOuter}
                  onPress={() =>
                    router.push({
                      pathname: "/editor",
                      params: {
                        photo: p.photoBase64,
                        aspect: String(p.photoAspect),
                        frameId: p.frameId,
                        sizeId: p.sizeId,
                        // P1 Phase 2 — forward projectId so the export
                        // screen can hydrate / persist editorial metadata
                        // against this saved project's backend record.
                        projectId: p.id,
                      },
                    })
                  }
                  testID={`recent-${p.id}`}
                  activeOpacity={0.85}
                >
                  <View style={styles.recentCard}>
                    <Image
                      source={{ uri: p.thumbnailBase64 ?? p.photoBase64 }}
                      style={styles.recentImg}
                      contentFit="cover"
                    />
                  </View>

                  {/* Editorial metadata preview — only renders when at
                      least one field is set. Caps at 2 visible lines
                      (title + secondary) plus the optional footer to
                      keep the gallery calm and the thumbnail dominant. */}
                  {hasMeta ? (
                    <View style={styles.recentMetaBlock}>
                      {meta.title ? (
                        <Text style={styles.recentTitle} numberOfLines={1}>
                          {meta.title}
                        </Text>
                      ) : null}
                      {meta.artistName ? (
                        <Text style={styles.recentArtist} numberOfLines={1}>
                          {meta.artistName}
                        </Text>
                      ) : null}
                      {footerLine ? (
                        <Text style={styles.recentFooter} numberOfLines={1}>
                          {footerLine}
                        </Text>
                      ) : null}
                      {frameSpecLine ? (
                        <Text style={styles.recentSpec} numberOfLines={1}>
                          {frameSpecLine}
                        </Text>
                      ) : null}
                    </View>
                  ) : null}
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },
  heroInner: {
    paddingHorizontal: 28,
    paddingTop: 10,
    paddingBottom: 28,
    gap: 24,
  },
  brandRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  brand: {
    color: Colors.textPrimary,
    fontFamily: Fonts.bodySemibold,
    fontSize: 13,
    letterSpacing: 4,
  },
  brandDot: { width: 4, height: 4, backgroundColor: Colors.accent, marginHorizontal: 4 },
  brandSub: { color: Colors.accent, fontFamily: Fonts.body, fontSize: 11, letterSpacing: 3 },
  // Editorial museum-wall motif — the 3 archetypes hung on the ivory wall.
  archetypeRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 22,
    paddingVertical: 10,
    marginTop: 4,
  },
  archetypeTile: { alignItems: "center", justifyContent: "center" },
  archetypeTileSide: { opacity: 0.72, marginTop: 18 },
  archetypeTileCenter: { transform: [{ translateY: -6 }] },
  heroMid: { gap: 4 },
  tagline: {
    color: Colors.textPrimary,
    fontFamily: Fonts.display,
    fontSize: 38,
    lineHeight: 44,
  },
  taglineEm: {
    color: Colors.accent,
    fontFamily: Fonts.displayBold,
    fontSize: 42,
    lineHeight: 46,
    fontStyle: "italic",
  },
  heroDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: Colors.border,
    marginHorizontal: 28,
  },
  subline: {
    color: Colors.textSecondary,
    fontFamily: Fonts.body,
    fontSize: 14,
    marginTop: 16,
    maxWidth: 320,
    lineHeight: 22,
  },
  ctaCol: { gap: 10, paddingBottom: 24 },
  primaryCta: {
    backgroundColor: Colors.inkPrimary,
    paddingVertical: 16,
    paddingHorizontal: 22,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  primaryCtaText: {
    color: Colors.inkOn,
    fontFamily: Fonts.bodySemibold,
    fontSize: 14,
    letterSpacing: 2,
    textTransform: "uppercase",
  },
  secondaryCta: {
    paddingVertical: 14,
    paddingHorizontal: 22,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    backgroundColor: "rgba(0,0,0,0.03)",
  },
  secondaryCtaText: {
    color: Colors.textPrimary,
    fontFamily: Fonts.bodyMedium,
    fontSize: 13,
    letterSpacing: 1.6,
    textTransform: "uppercase",
  },
  recentSection: { flex: 1, paddingTop: 24 },
  sectionHeader: { paddingHorizontal: 28, marginBottom: 16 },
  sectionLabel: {
    color: Colors.accent,
    fontFamily: Fonts.bodyMedium,
    letterSpacing: 3,
    fontSize: 10,
    marginBottom: 6,
  },
  sectionTitle: {
    color: Colors.textPrimary,
    fontFamily: Fonts.display,
    fontSize: 28,
  },
  emptyState: {
    paddingHorizontal: 28,
    paddingVertical: 24,
    alignItems: "center",
    gap: 8,
  },
  emptyText: { color: Colors.textMuted, fontFamily: Fonts.body, fontSize: 13 },
  recentCardOuter: {
    width: 124,
    gap: 8,
  },
  recentCard: {
    width: 124,
    height: 150,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    ...Shadows.card,
  },
  recentImg: { width: "100%", height: "100%" },
  // Editorial metadata preview — appears below the thumbnail when the
  // project has any placardMetadata. Restrained 2–4 line block; the
  // thumbnail remains the visual hero.
  recentMetaBlock: {
    paddingHorizontal: 2,
    gap: 3,
  },
  recentTitle: {
    color: Colors.textPrimary,
    fontFamily: Fonts.display,
    fontStyle: "italic",
    fontSize: 13,
    lineHeight: 16,
  },
  recentArtist: {
    color: Colors.textMuted,
    fontFamily: Fonts.bodyMedium,
    fontSize: 9,
    letterSpacing: 1.6,
    textTransform: "uppercase",
  },
  recentFooter: {
    color: Colors.textMuted,
    fontFamily: Fonts.body,
    fontStyle: "italic",
    fontSize: 10,
    opacity: 0.8,
  },
  recentSpec: {
    color: Colors.textMuted,
    fontFamily: Fonts.body,
    fontSize: 9,
    letterSpacing: 0.6,
    opacity: 0.55,
  },
});
