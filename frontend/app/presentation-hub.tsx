/**
 * /app/frontend/app/presentation-hub.tsx
 *
 * PRESENTATION HUB — the single user-facing surface that replaced
 * VISUALIZE IN ROOM and SIGNATURE MOCKUPS as separate entry points
 * on /export. One CTA → one hub → four (and growing) modes.
 *
 * Architecture rule:
 *   The hub MUST stay data-driven. Adding a new mode is a single
 *   entry in `lib/presentationModes.ts` + a renderer component.
 *   No restructure of this file required.
 *
 * Deep linking:
 *   `?mode=visualize-room` (default) | `?mode=frame-only` |
 *   `?mode=museum` | `?mode=collector`
 *
 * The internal name "Signature Mockups" survives in backend code +
 * the `room-scene` engine label. End-user copy never says it.
 */
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Platform,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import * as Haptics from "expo-haptics";

import { Colors, Fonts } from "@/src/lib/theme";
import {
  PRESENTATION_MODES,
  getActivePresentationModes,
  getUpcomingPresentationModes,
  getDefaultPresentationMode,
  getPresentationMode,
  type PresentationMode,
  type PresentationModeId,
} from "@/src/lib/presentationModes";
import { useProStatus } from "@/src/lib/proEntitlement";
import { exportBus } from "@/src/lib/exportBus";
import PaywallSheet from "@/src/components/paywall/PaywallSheet";
import RoomSceneRenderer from "@/src/components/presentation/RoomSceneRenderer";
import FramedCanvasRenderer from "@/src/components/presentation/FramedCanvasRenderer";
import { resetPresentationScale } from "@/src/lib/presentationScale";

export default function PresentationHubScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ mode?: string; template?: string }>();
  const { isPro } = useProStatus();

  // Reset the session pinch-to-scale on every fresh entry into the
  // hub, and again on exit. Honors the user spec:
  //   "Persist scale while user remains in the presentation session"
  // i.e. scale persists ACROSS mode switches inside the hub but
  // resets when the user leaves.
  useEffect(() => {
    resetPresentationScale();
    return () => {
      resetPresentationScale();
    };
  }, []);

  const initialModeId: PresentationModeId = useMemo(() => {
    const requested = (params?.mode as PresentationModeId | undefined) ?? null;
    if (requested && PRESENTATION_MODES.find((m) => m.id === requested && !m.comingSoon)) {
      return requested;
    }
    return getDefaultPresentationMode().id;
  }, [params?.mode]);

  const [activeId, setActiveId] = useState<PresentationModeId>(initialModeId);
  const activeMode = useMemo(() => getPresentationMode(activeId), [activeId]);

  const [paywallVisible, setPaywallVisible] = useState(false);
  const [pendingProMode, setPendingProMode] = useState<PresentationModeId | null>(null);

  // If the export bus is empty we render a small empty-state below
  // instead of redirecting — eliminates the "navigate before mount"
  // edge case and gives the user a clear path forward.
  const hasArtwork = !!exportBus.read();

  const onSelectMode = useCallback(
    (mode: PresentationMode) => {
      if (mode.comingSoon) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
        return;
      }
      Haptics.selectionAsync().catch(() => {});
      if (mode.tier === "pro" && !isPro) {
        setPendingProMode(mode.id);
        setPaywallVisible(true);
        return;
      }
      setActiveId(mode.id);
    },
    [isPro],
  );

  const onPaywallUnlocked = useCallback(() => {
    const id = pendingProMode;
    setPendingProMode(null);
    if (id) setActiveId(id);
  }, [pendingProMode]);

  const onBack = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace("/export" as any);
  }, [router]);

  // ── Mode renderer dispatch ─────────────────────────────────────
  const renderActiveMode = () => {
    if (!hasArtwork) {
      return (
        <View style={styles.comingSoonInner} testID="hub-empty-state">
          <Ionicons name="image-outline" size={32} color={Colors.textMuted} />
          <Text style={styles.comingSoonTitle}>No artwork in session</Text>
          <Text style={styles.comingSoonSub}>
            Open a project from the editor first, then return to Gallery Modes.
          </Text>
          <TouchableOpacity
            onPress={() => router.replace("/editor" as any)}
            style={styles.emptyCta}
            activeOpacity={0.85}
            testID="hub-empty-go-editor"
          >
            <Text style={styles.emptyCtaText}>OPEN EDITOR</Text>
          </TouchableOpacity>
        </View>
      );
    }
    switch (activeMode.engine) {
      case "room-scene":
        return (
          <RoomSceneRenderer
            selectedTemplateId={params?.template as string | undefined}
          />
        );
      case "framed-canvas":
        return (
          <FramedCanvasRenderer
            mode={
              activeMode.id === "frame-only"
                ? "frame-only"
                : activeMode.id === "museum"
                ? "museum"
                : "collector"
            }
          />
        );
      case "social-aspect":
      case "client-sheet":
        return (
          <View style={styles.comingSoonInner}>
            <Ionicons name="construct-outline" size={28} color={Colors.textMuted} />
            <Text style={styles.comingSoonTitle}>On the way</Text>
            <Text style={styles.comingSoonSub}>
              This mode is wired into the registry and will activate as soon as the
              renderer ships.
            </Text>
          </View>
        );
      default:
        return null;
    }
  };

  const activeModes = getActivePresentationModes();
  const upcomingModes = getUpcomingPresentationModes();

  return (
    <View style={styles.root} testID="presentation-hub">
      <SafeAreaView edges={["top"]} style={{ backgroundColor: Colors.bg }}>
        <View style={styles.header}>
          <TouchableOpacity
            onPress={onBack}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            testID="hub-back"
            style={styles.headerBtn}
          >
            <Ionicons name="chevron-back" size={22} color={Colors.textPrimary} />
          </TouchableOpacity>
          <View style={{ alignItems: "center", flex: 1 }}>
            <Text style={styles.eyebrow}>GALLERY MODES</Text>
            <Text style={styles.title} numberOfLines={1}>
              {activeMode.label}
            </Text>
          </View>
          <View style={[styles.headerBtn, { opacity: 0 }]}>
            <Ionicons name="chevron-back" size={22} color="transparent" />
          </View>
        </View>

        {/* TAGLINE — editorial subtitle of the active mode. */}
        {activeMode.tagline ? (
          <Text style={styles.tagline} numberOfLines={2}>
            {activeMode.tagline}
          </Text>
        ) : null}
      </SafeAreaView>

      <ScrollView
        contentContainerStyle={{
          paddingTop: 8,
          paddingBottom: Math.max(insets.bottom + 32, 64),
        }}
        showsVerticalScrollIndicator={false}
      >
        {/* MODE STRIP — horizontally scrolling tabs. */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.modeStripContent}
          style={styles.modeStrip}
        >
          {activeModes.map((m) => {
            const active = m.id === activeId;
            const locked = m.tier === "pro" && !isPro;
            return (
              <TouchableOpacity
                key={m.id}
                onPress={() => onSelectMode(m)}
                activeOpacity={0.85}
                style={[styles.modeChip, active && styles.modeChipActive]}
                testID={`mode-chip-${m.id}`}
              >
                <Ionicons
                  name={m.icon}
                  size={14}
                  color={active ? Colors.accent : Colors.textSecondary}
                />
                <Text
                  style={[
                    styles.modeChipText,
                    active && styles.modeChipTextActive,
                  ]}
                >
                  {m.shortLabel}
                </Text>
                {locked ? (
                  <Ionicons
                    name="lock-closed"
                    size={9}
                    color={active ? Colors.accent : Colors.textMuted}
                  />
                ) : null}
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* MODE BODY — dispatched per engine. */}
        <View style={styles.body}>{renderActiveMode()}</View>

        {/* COMING SOON — registry-only modes surfaced as a roadmap row.
            Tapping a card just nudges; no dead-end navigation. */}
        {upcomingModes.length > 0 ? (
          <View style={styles.upcomingSection}>
            <Text style={styles.upcomingHeader}>ON THE WAY</Text>
            <View style={styles.upcomingGrid}>
              {upcomingModes.map((m) => (
                <View
                  key={m.id}
                  style={styles.upcomingCard}
                  testID={`upcoming-${m.id}`}
                >
                  <Ionicons name={m.icon} size={18} color={Colors.textSecondary} />
                  <Text style={styles.upcomingTitle}>{m.label}</Text>
                  <Text style={styles.upcomingBlurb} numberOfLines={2}>
                    {m.blurb}
                  </Text>
                  <Text style={styles.upcomingTag}>COMING SOON</Text>
                </View>
              ))}
            </View>
          </View>
        ) : null}
      </ScrollView>

      <PaywallSheet
        visible={paywallVisible}
        onClose={() => setPaywallVisible(false)}
        onUnlocked={onPaywallUnlocked}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 6,
  },
  headerBtn: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  eyebrow: {
    color: Colors.accent,
    fontFamily: Fonts.bodyMedium,
    fontSize: 9,
    letterSpacing: 3,
    marginBottom: 4,
  },
  title: {
    color: Colors.textPrimary,
    fontFamily: Fonts.display,
    fontSize: 20,
  },
  tagline: {
    color: Colors.textMuted,
    fontFamily: Fonts.body,
    fontSize: 12,
    textAlign: "center",
    paddingHorizontal: 32,
    paddingBottom: 10,
    paddingTop: 4,
  },
  modeStrip: {
    marginTop: 4,
    marginBottom: 16,
  },
  modeStripContent: {
    paddingHorizontal: 16,
    gap: 8,
  },
  modeChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    marginRight: 8,
  },
  modeChipActive: {
    borderColor: Colors.accent,
    backgroundColor: "rgba(196,162,101,0.08)",
  },
  modeChipText: {
    color: Colors.textSecondary,
    fontFamily: Fonts.bodyMedium,
    fontSize: 10,
    letterSpacing: 1.6,
  },
  modeChipTextActive: { color: Colors.accent },
  body: {
    paddingHorizontal: 16,
    paddingTop: 4,
  },
  comingSoonInner: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 64,
    gap: 12,
  },
  comingSoonTitle: {
    color: Colors.textPrimary,
    fontFamily: Fonts.display,
    fontSize: 18,
  },
  comingSoonSub: {
    color: Colors.textMuted,
    fontFamily: Fonts.body,
    fontSize: 12,
    textAlign: "center",
    paddingHorizontal: 36,
  },
  upcomingSection: {
    marginTop: 24,
    paddingHorizontal: 16,
  },
  upcomingHeader: {
    color: Colors.textMuted,
    fontFamily: Fonts.bodyMedium,
    fontSize: 10,
    letterSpacing: 2.4,
    marginBottom: 12,
  },
  upcomingGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  upcomingCard: {
    flexBasis: "48%",
    flexGrow: 1,
    minWidth: Platform.OS === "web" ? 220 : "48%",
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 14,
    gap: 6,
  },
  upcomingTitle: {
    color: Colors.textPrimary,
    fontFamily: Fonts.bodyMedium,
    fontSize: 13,
    marginTop: 4,
  },
  upcomingBlurb: {
    color: Colors.textMuted,
    fontFamily: Fonts.body,
    fontSize: 11,
    lineHeight: 16,
  },
  upcomingTag: {
    color: Colors.accent,
    fontFamily: Fonts.bodyMedium,
    fontSize: 9,
    letterSpacing: 1.8,
    marginTop: 4,
  },
  emptyCta: {
    marginTop: 16,
    paddingHorizontal: 22,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: Colors.accent,
  },
  emptyCtaText: {
    color: Colors.accent,
    fontFamily: Fonts.bodyMedium,
    fontSize: 11,
    letterSpacing: 2,
  },
});
