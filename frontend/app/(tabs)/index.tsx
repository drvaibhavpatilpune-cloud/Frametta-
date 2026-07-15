/**
 * Home tab — Mockup Studio premium hero landing.
 *
 * Sprint 2026-07-09-o — HERO RESTORED.
 * Adds a large-scale gallery hero image above the CTA so the
 * landing view lands the luxury design-studio impression the
 * product deserves. Layout:
 *
 *   ┌────────────────────────────────┐
 *   │  [gallery hero image + tint]   │  ← 62 % of screen height
 *   │   MOCKUP STUDIO (brand tag)    │
 *   │   "Frame your artwork in a     │  ← overlay copy on hero
 *   │    museum-grade room."         │
 *   └────────────────────────────────┘
 *   ┌────────────────────────────────┐
 *   │   sub-headline                  │
 *   │                                 │
 *   │   [ SELECT A ROOM & FRAME…  →]  │  ← primary CTA (dark pill)
 *   │   free preview · watermark…    │
 *   └────────────────────────────────┘
 *
 * The hero is a warmly-lit gallery interior photograph (sourced
 * via the vision expert to match "gallery wall framed artwork
 * spotlight" premium tone). A dark linear gradient overlays the
 * bottom third so the overlay text sits legibly regardless of
 * the underlying pixel content.
 */
import React, { useCallback } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  SafeAreaView,
  StatusBar,
  ImageBackground,
  Dimensions,
  Platform,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";

const INK = "#1E1C1A";
const CREAM = "#EEE7D6";
const GOLD = "#C9A961";
const MUTED = "#5B564E";

const HERO_URL =
  "https://images.unsplash.com/photo-1606819717115-9159c900370b?crop=entropy&cs=srgb&fm=jpg&ixid=M3w3NDQ2MzR8MHwxfHNlYXJjaHwxfHxhcnQlMjBnYWxsZXJ5fGVufDB8fHx8MTc4MzkzNTE3Nnww&ixlib=rb-4.1.0&q=85&w=1200";

// Cross-platform CTA drop shadow — Platform.select fork.
//   iOS: native shadowColor + shadow* props
//   Android: elevation (shadow* are silently ignored on this platform)
//   Web: standard CSS boxShadow (avoids RN-Web shadow* deprecation)
const CTA_SHADOW =
  Platform.select({
    ios: {
      shadowColor: "#000",
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.18,
      shadowRadius: 14,
    },
    android: { elevation: 5 },
    default: {
      boxShadow: "0px 6px 14px rgba(0,0,0,0.18)" as unknown as undefined,
    },
  }) ?? {};

export default function StudioHome(): React.ReactElement {
  const router = useRouter();
  const { height: screenH } = Dimensions.get("window");
  const heroH = Math.round(screenH * 0.58);

  const openTemplates = useCallback(() => {
    Haptics.selectionAsync().catch(() => {});
    router.push("/templates" as never);
  }, [router]);

  return (
    <SafeAreaView style={styles.safe} testID="studio-home">
      <StatusBar barStyle="light-content" />

      {/* ── HERO IMAGE with overlay copy ─────────────────── */}
      <ImageBackground
        source={{ uri: HERO_URL }}
        style={[styles.hero, { height: heroH }]}
        resizeMode="cover"
        testID="studio-home-hero"
      >
        {/* Deep gradient wash so overlay text stays legible
             across the hero pixel content variety. */}
        <LinearGradient
          colors={[
            "rgba(30,28,26,0.18)",
            "rgba(30,28,26,0.42)",
            "rgba(30,28,26,0.88)",
          ]}
          locations={[0, 0.55, 1]}
          style={StyleSheet.absoluteFillObject}
        />

        <View style={styles.heroContent}>
          <View style={styles.brandRow}>
            <Ionicons name="easel-outline" size={16} color={GOLD} />
            <Text style={styles.brandLabel}>MOCKUP STUDIO</Text>
          </View>
          <Text style={styles.heroHeadline}>Frame your artwork</Text>
          <Text style={[styles.heroHeadline, styles.heroHeadlineAccent]}>
            in a museum-grade room.
          </Text>
        </View>
      </ImageBackground>

      {/* ── CREAM PANEL with sub-copy + CTA ───────────────── */}
      <View style={styles.panel}>
        <Text style={styles.subhead}>
          Choose from a curated catalogue of gallery interiors,
          style the frame and mat, then export a print-ready
          mockup.
        </Text>

        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Select a Room and frame your artwork"
          onPress={openTemplates}
          activeOpacity={0.9}
          style={[styles.cta, CTA_SHADOW]}
          testID="cta-open-templates"
        >
          <Ionicons name="images" size={17} color={CREAM} />
          <Text style={styles.ctaTxt}>Select a Room &amp; Frame Artwork</Text>
          <Ionicons name="arrow-forward" size={15} color={CREAM} />
        </TouchableOpacity>

        <Text style={styles.meta}>
          Free to preview · Watermark removed with Premium
        </Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: INK,
  },
  hero: {
    width: "100%",
    justifyContent: "flex-end",
  },
  heroContent: {
    padding: 24,
    paddingBottom: 26,
    gap: 6,
  },
  brandRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 8,
  },
  brandLabel: {
    color: GOLD,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 2.4,
  },
  heroHeadline: {
    color: CREAM,
    fontSize: 30,
    lineHeight: 36,
    fontWeight: "700",
    letterSpacing: -0.3,
  },
  heroHeadlineAccent: {
    color: GOLD,
  },
  panel: {
    flex: 1,
    backgroundColor: CREAM,
    paddingHorizontal: 26,
    paddingTop: 22,
    paddingBottom: 24,
    justifyContent: "space-between",
  },
  subhead: {
    color: MUTED,
    fontSize: 14.5,
    lineHeight: 21,
    maxWidth: 340,
  },
  cta: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    backgroundColor: INK,
    paddingVertical: 15,
    paddingHorizontal: 20,
    borderRadius: 999,
  },
  ctaTxt: {
    color: CREAM,
    fontSize: 14.5,
    fontWeight: "600",
    letterSpacing: 0.5,
    textTransform: "uppercase",
    flexShrink: 1,
  },
  meta: {
    textAlign: "center",
    color: MUTED,
    fontSize: 11.5,
    letterSpacing: 0.4,
  },
});
