/**
 * Home tab — Mockup Studio premium landing view.
 *
 * Sprint 2026-07-09-n — LANDING RESTORED.
 * The earlier auto-redirect (2026-07-09-i) was too aggressive
 * — it forced users straight into a live canvas layout without
 * a moment of orientation. This landing view establishes a
 * clean initial workspace state: brand identity, one-sentence
 * value prop, and a single prominent primary CTA that takes
 * the user into the template catalogue. Users still reach
 * `/templates` in one tap, but they see the product's premise
 * first.
 *
 * Design tokens (kept intentionally minimal):
 *   • Background   : warm plaster (matches Skia fallback)
 *   • Ink primary  : #1E1C1A (deep gallery moulding)
 *   • Gold accent  : #7A6E56 (curator label tone)
 *   • CTA button   : filled dark, cream text — matches the app's
 *                    top-chip primary style used throughout Studio
 */
import React, { useCallback } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  SafeAreaView,
  StatusBar,
} from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";

const INK = "#1E1C1A";
const CREAM = "#EEE7D6";
const CREAM_DEEP = "#E4DBC9";
const GOLD = "#7A6E56";
const MUTED = "#5B564E";

export default function StudioHome(): React.ReactElement {
  const router = useRouter();

  const openTemplates = useCallback(() => {
    Haptics.selectionAsync().catch(() => {});
    router.push("/templates" as never);
  }, [router]);

  return (
    <SafeAreaView style={styles.safe} testID="studio-home">
      <StatusBar barStyle="dark-content" />
      <View style={styles.container}>
        {/* ── Brand mark ────────────────────────────── */}
        <View style={styles.brandRow}>
          <Ionicons name="easel-outline" size={18} color={GOLD} />
          <Text style={styles.brandLabel}>MOCKUP STUDIO</Text>
        </View>

        {/* ── Headline block ────────────────────────── */}
        <View style={styles.headlineBlock}>
          <Text style={styles.headline}>Frame your artwork</Text>
          <Text style={[styles.headline, styles.headlineAccent]}>
            in a museum-grade room.
          </Text>
          <Text style={styles.subhead}>
            Choose from a curated catalogue of gallery interiors,
            style the frame + mat, then export a print-ready mockup.
          </Text>
        </View>

        {/* ── Primary CTA ───────────────────────────── */}
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Select a Room and frame your artwork"
          onPress={openTemplates}
          activeOpacity={0.9}
          style={styles.cta}
          testID="cta-open-templates"
        >
          <Ionicons name="images" size={18} color={CREAM} />
          <Text style={styles.ctaTxt}>Select a Room &amp; Frame Artwork</Text>
          <Ionicons name="arrow-forward" size={16} color={CREAM} />
        </TouchableOpacity>

        {/* ── Sub-CTA / meta ────────────────────────── */}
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
    backgroundColor: CREAM,
  },
  container: {
    flex: 1,
    paddingHorizontal: 28,
    paddingTop: 40,
    paddingBottom: 40,
    justifyContent: "space-between",
    // Subtle warm gradient feel via bg + border transitions.
    borderBottomColor: CREAM_DEEP,
  },
  brandRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  brandLabel: {
    color: GOLD,
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 2.2,
  },
  headlineBlock: {
    flex: 1,
    justifyContent: "center",
    marginTop: -24, // optical centring above the CTA
  },
  headline: {
    color: INK,
    fontSize: 34,
    lineHeight: 40,
    fontWeight: "700",
    letterSpacing: -0.4,
  },
  headlineAccent: {
    color: GOLD,
  },
  subhead: {
    marginTop: 18,
    color: MUTED,
    fontSize: 15,
    lineHeight: 22,
    maxWidth: 320,
  },
  cta: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    backgroundColor: INK,
    paddingVertical: 16,
    paddingHorizontal: 22,
    borderRadius: 999,
    // Soft shadow so the CTA sits above the plaster background,
    // matching the "hanging picture frame" aesthetic used inside
    // the Studio canvas itself.
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.14,
    shadowRadius: 14,
    elevation: 4,
  },
  ctaTxt: {
    color: CREAM,
    fontSize: 15,
    fontWeight: "600",
    letterSpacing: 0.5,
    textTransform: "uppercase",
    flexShrink: 1,
  },
  meta: {
    marginTop: 18,
    textAlign: "center",
    color: MUTED,
    fontSize: 12,
    letterSpacing: 0.4,
  },
});
