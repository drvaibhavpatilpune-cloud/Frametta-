/**
 * Phase 1 — Mockup Studio template catalog browser.
 *
 * Lists the curated templates fetched from `/api/templates` and lets
 * the user tap one to enter `/template-canvas?templateId=…`.
 *
 * Behind the `templated-canvas-v1` feature flag for entry-point
 * discoverability; the route itself is always reachable by deep link
 * so QA can validate the renderer even when the Home card is hidden
 * (e.g. production builds).
 */
import React, { useEffect, useState, useCallback } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  useWindowDimensions,
} from "react-native";
import { useRouter, Stack } from "expo-router";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import * as Haptics from "expo-haptics";

import { Gallery } from "@/src/lib/theme";
import { templatesApi, type MockupTemplate } from "@/src/lib/templatesApi";
import PaywallModal from "@/src/components/PaywallModal";

const HOME = Gallery;

export default function TemplatesScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [templates, setTemplates] = useState<MockupTemplate[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Paywall sheet state — triggered when a locked template card is tapped.
  const [paywall, setPaywall] = useState<{
    visible: boolean;
    assetName?: string;
  }>({ visible: false });

  const cardWidth = Math.min(width - 32, 520);

  const handleCardPress = useCallback(
    (t: MockupTemplate) => {
      Haptics.selectionAsync().catch(() => {});
      // `isFreemium === true` means "this template is in the free tier".
      // Anything else (false/undefined) → premium → intercept via paywall.
      if (!t.isFreemium) {
        setPaywall({ visible: true, assetName: t.name });
        return;
      }
      router.push({
        pathname: "/template-canvas",
        params: { templateId: t.id },
      });
    },
    [router],
  );

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await templatesApi.list();
        if (alive) setTemplates(res.templates);
      } catch (e: any) {
        if (alive) setError(e?.message || "Failed to load templates");
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  return (
    <View style={styles.root} testID="templates-screen">
      <Stack.Screen
        options={{
          headerShown: true,
          headerTitle: "Mockup Studio",
          headerStyle: { backgroundColor: HOME.bg },
          headerTintColor: HOME.gold,
          headerTitleStyle: { color: HOME.ink, fontWeight: "600" },
        }}
      />
      <SafeAreaView edges={["bottom"]} style={styles.flex}>
        <ScrollView
          contentContainerStyle={{
            padding: 16,
            paddingBottom: insets.bottom + 32,
            gap: 16,
          }}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.headerBlock}>
            <Text style={styles.eyebrow}>PREMIUM MOCKUP STUDIO · BETA</Text>
            <Text style={styles.headline}>Curated room interiors</Text>
            <Text style={styles.subhead}>
              Tap a template to place your artwork inside the framed scene
              with a true 4-point perspective warp.
            </Text>
          </View>

          {error ? (
            <View style={styles.errorBox}>
              <Ionicons name="alert-circle" size={18} color="#FF8A6B" />
              <Text style={styles.errorTxt}>{error}</Text>
            </View>
          ) : null}

          {!templates && !error ? (
            <View style={styles.loadingBox}>
              <ActivityIndicator color={HOME.gold} />
              <Text style={styles.loadingTxt}>Loading templates…</Text>
            </View>
          ) : null}

          {templates?.map((t) => {
            const locked = !t.isFreemium;
            return (
              <TouchableOpacity
                key={t.id}
                style={[styles.card, { width: cardWidth }]}
                onPress={() => handleCardPress(t)}
                activeOpacity={0.85}
                testID={`template-card-${t.id}`}
              >
                <View style={styles.cardThumbWrap}>
                  <Image
                    source={{ uri: t.thumbnailUrl || t.imageUrl }}
                    style={[
                      styles.cardThumb,
                      locked ? styles.cardThumbDim : null,
                    ]}
                    contentFit="cover"
                    transition={200}
                  />
                  {locked ? (
                    <>
                      {/* Dim scrim so the lock badge reads cleanly
                          regardless of the room's brightness. */}
                      <View style={styles.lockScrim} pointerEvents="none" />
                      <View style={styles.premiumPill} pointerEvents="none">
                        <Ionicons
                          name="lock-closed"
                          size={11}
                          color={HOME.bg}
                        />
                        <Text style={styles.premiumPillTxt}>PREMIUM</Text>
                      </View>
                    </>
                  ) : (
                    <View style={styles.freePill} pointerEvents="none">
                      <Text style={styles.freePillTxt}>FREE</Text>
                    </View>
                  )}
                </View>
                <View style={styles.cardMeta}>
                  <Text style={styles.cardTitle}>{t.name}</Text>
                  <Text style={styles.cardStyle}>
                    {t.style.toUpperCase()} · {t.aspectHint || "—"}
                  </Text>
                  {t.matColorRecommendedName ? (
                    <View style={styles.matChipRow}>
                      <View
                        style={[
                          styles.matSwatch,
                          { backgroundColor: t.matColorRecommended || "#F9F9F9" },
                        ]}
                      />
                      <Text style={styles.matChipTxt}>
                        {t.matColorRecommendedName} mat
                      </Text>
                    </View>
                  ) : null}
                </View>
                <Ionicons
                  name={locked ? "lock-closed" : "chevron-forward"}
                  size={20}
                  color={HOME.gold}
                  style={styles.chev}
                />
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </SafeAreaView>

      {/* Premium paywall — fires when a non-freemium template is tapped. */}
      <PaywallModal
        visible={paywall.visible}
        assetName={paywall.assetName}
        assetKind="template"
        onClose={() => setPaywall({ visible: false })}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: HOME.bg },
  flex: { flex: 1 },
  headerBlock: { paddingHorizontal: 4, gap: 6, marginTop: 4 },
  eyebrow: {
    color: HOME.gold,
    fontSize: 11,
    letterSpacing: 1.4,
    fontWeight: "600",
  },
  headline: { color: HOME.ink, fontSize: 24, fontWeight: "600" },
  subhead: { color: HOME.inkMuted, fontSize: 14, lineHeight: 20 },
  loadingBox: { alignItems: "center", padding: 32, gap: 12 },
  loadingTxt: {
    color: HOME.inkMuted,
    fontSize: 12,
    letterSpacing: 1.2,
    textTransform: "uppercase",
  },
  errorBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 12,
    borderRadius: 6,
    backgroundColor: "#3a1f1c",
    borderWidth: 1,
    borderColor: "#7c2d22",
  },
  errorTxt: { color: "#ffb7a3", fontSize: 13, flex: 1 },
  card: {
    alignSelf: "center",
    backgroundColor: HOME.bgElev,
    borderRadius: 12,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: HOME.borderHairline,
    position: "relative",
  },
  cardThumbWrap: { width: "100%", aspectRatio: 6 / 5, backgroundColor: "#0a0a0c", position: "relative" },
  cardThumb: { width: "100%", height: "100%" },
  cardThumbDim: { opacity: 0.55 },
  lockScrim: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(8,8,10,0.28)",
  },
  premiumPill: {
    position: "absolute",
    top: 10,
    right: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingVertical: 4,
    paddingHorizontal: 9,
    borderRadius: 999,
    backgroundColor: HOME.gold,
    shadowColor: "#000",
    shadowOpacity: 0.4,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 5,
  },
  premiumPillTxt: {
    color: HOME.bg,
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 1.2,
  },
  freePill: {
    position: "absolute",
    top: 10,
    right: 10,
    paddingVertical: 3,
    paddingHorizontal: 9,
    borderRadius: 999,
    backgroundColor: "rgba(8,8,10,0.55)",
    borderWidth: 1,
    borderColor: "rgba(212,175,55,0.55)",
  },
  freePillTxt: {
    color: HOME.gold,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 1.2,
  },
  cardMeta: { padding: 14, gap: 4 },
  cardTitle: { color: HOME.ink, fontSize: 17, fontWeight: "600" },
  cardStyle: {
    color: HOME.inkMuted,
    fontSize: 11,
    letterSpacing: 1.2,
    marginTop: 2,
  },
  matChipRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 6,
  },
  matSwatch: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
  },
  matChipTxt: {
    color: HOME.inkMuted,
    fontSize: 12,
    fontStyle: "italic",
  },
  chev: {
    position: "absolute",
    right: 16,
    bottom: 22,
  },
});
