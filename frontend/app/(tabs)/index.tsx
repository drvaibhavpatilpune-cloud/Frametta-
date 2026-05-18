import React, { useCallback, useEffect, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ImageBackground,
  Dimensions,
  ActivityIndicator,
  Alert,
} from "react-native";
import { useRouter, useFocusEffect } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import * as ImageManipulator from "expo-image-manipulator";
import * as Haptics from "expo-haptics";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { Image } from "expo-image";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

import { Colors, Fonts, Shadows } from "@/src/lib/theme";
import { api, type Project } from "@/src/lib/api";

const HERO_IMAGE =
  "https://static.prod-images.emergentagent.com/jobs/55c0d61d-c36c-423f-8634-94e04248b6b0/images/368567573cf0d1383668f2e303cd43e2fb0e88684f0178742bcb2aeae2175647.png";

// Downscale a picked photo to a max edge — keeps everything downstream snappy.
const MAX_EDGE = 2400;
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

  const loadRecents = useCallback(async () => {
    try {
      const data = await api.listProjects();
      setRecents(data.projects ?? []);
    } catch {
      setRecents([]);
    }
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
        const scaled = await downscaleIfNeeded(a.uri, a.width ?? 4, a.height ?? 5);
        const aspect = scaled.width / scaled.height;
        router.push({
          pathname: "/editor",
          params: { photo: scaled.uri, aspect: String(aspect) },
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
        const scaled = await downscaleIfNeeded(a.uri, a.width ?? 4, a.height ?? 5);
        const aspect = scaled.width / scaled.height;
        router.push({
          pathname: "/editor",
          params: { photo: scaled.uri, aspect: String(aspect) },
        });
      }
    } finally {
      setLoadingPick(false);
    }
  };

  return (
    <View style={styles.root} testID="home-screen">
      <ImageBackground source={{ uri: HERO_IMAGE }} style={styles.hero} resizeMode="cover">
        <LinearGradient
          colors={["rgba(10,10,10,0.55)", "rgba(10,10,10,0.7)", "rgba(10,10,10,1)"]}
          locations={[0, 0.55, 1]}
          style={StyleSheet.absoluteFill}
        />
        <SafeAreaView style={{ flex: 1 }} edges={["top"]}>
          <View style={styles.heroInner}>
            <View style={styles.brandRow}>
              <Text style={styles.brand}>FRAMECRAFT</Text>
              <View style={styles.brandDot} />
              <Text style={styles.brandSub}>STUDIO</Text>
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
                  <ActivityIndicator color="#000" />
                ) : (
                  <>
                    <Ionicons name="images-outline" size={18} color="#0A0A0A" />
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
      </ImageBackground>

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
            {recents.map((p) => (
              <TouchableOpacity
                key={p.id}
                style={styles.recentCard}
                onPress={() =>
                  router.push({
                    pathname: "/editor",
                    params: {
                      photo: p.photoBase64,
                      aspect: String(p.photoAspect),
                      frameId: p.frameId,
                      sizeId: p.sizeId,
                    },
                  })
                }
                testID={`recent-${p.id}`}
                activeOpacity={0.85}
              >
                <Image
                  source={{ uri: p.thumbnailBase64 ?? p.photoBase64 }}
                  style={styles.recentImg}
                  contentFit="cover"
                />
              </TouchableOpacity>
            ))}
          </ScrollView>
        )}
      </View>
    </View>
  );
}

const { height: SCREEN_H } = Dimensions.get("window");

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },
  hero: {
    height: SCREEN_H * 0.72,
    width: "100%",
    backgroundColor: Colors.bg,
  },
  heroInner: {
    flex: 1,
    paddingHorizontal: 28,
    paddingTop: 12,
    justifyContent: "space-between",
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
  heroMid: {},
  tagline: {
    color: Colors.textPrimary,
    fontFamily: Fonts.display,
    fontSize: 42,
    lineHeight: 46,
  },
  taglineEm: {
    color: Colors.accent,
    fontFamily: Fonts.displayBold,
    fontSize: 46,
    lineHeight: 50,
    fontStyle: "italic",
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
    backgroundColor: Colors.accent,
    paddingVertical: 16,
    paddingHorizontal: 22,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  primaryCtaText: {
    color: "#0A0A0A",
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
    backgroundColor: "rgba(255,255,255,0.04)",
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
  recentCard: {
    width: 120,
    height: 150,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    ...Shadows.card,
  },
  recentImg: { width: "100%", height: "100%" },
});
