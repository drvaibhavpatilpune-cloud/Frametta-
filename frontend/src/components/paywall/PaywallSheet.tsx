/**
 * PaywallSheet.tsx — restrained editorial paywall modal.
 *
 * Phase 2 — first Pro-gated feature in FrameCraft (Signature
 * Mockups). The sheet is intentionally calm and gallery-styled:
 * Cormorant heading, restrained copy, no neon CTAs, no scarcity
 * countdowns. It currently surfaces a SINGLE "Unlock Pro" action
 * that flips the local entitlement flag — the IAP/RevenueCat
 * wire-up is a Launch-Readiness deliverable; the gate, copy, and
 * benefit list are already production-grade.
 */
import React from "react";
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Pressable,
  Platform,
  ActivityIndicator,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Colors, Fonts, Spacing, Radii } from "@/src/lib/theme";
import { useProStatus } from "@/src/lib/proEntitlement";

type Props = {
  visible: boolean;
  onClose: () => void;
  /** Called once the user has successfully unlocked Pro inside the
   *  sheet. The host screen can use this to immediately render the
   *  template that was tapped, with no extra navigation. */
  onUnlocked?: () => void;
  /** Optional context — surfaced as the headline so the sheet feels
   *  contextual rather than generic. */
  headline?: string;
  subheadline?: string;
};

const BENEFITS: { icon: keyof typeof Ionicons.glyphMap; title: string; body: string }[] = [
  {
    icon: "albums-outline",
    title: "Full Signature Mockup library",
    body: "Unlock every curated editorial wall, including the saturated and collector environments.",
  },
  {
    icon: "image-outline",
    title: "Unlimited high-resolution exports",
    body: "Share gallery-grade composites at full backplate resolution to any channel.",
  },
  {
    icon: "infinite-outline",
    title: "Every future template",
    body: "New Signature Mockups arrive in updates — Pro members receive them automatically.",
  },
];

export default function PaywallSheet({ visible, onClose, onUnlocked, headline, subheadline }: Props) {
  const insets = useSafeAreaInsets();
  const { unlock } = useProStatus();
  const [busy, setBusy] = React.useState(false);

  const handleUnlock = async () => {
    if (busy) return;
    setBusy(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    // Simulated purchase latency so the action feels real and the
    // UI lock state is reasonable. Replace this with the actual IAP
    // / RevenueCat purchase flow in Launch Readiness.
    await new Promise((r) => setTimeout(r, 350));
    await unlock();
    setBusy(false);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    onUnlocked?.();
    onClose();
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable
          // stop-prop so a tap on the sheet itself doesn't dismiss
          onPress={(e) => e.stopPropagation()}
          style={[
            styles.sheet,
            { paddingBottom: Math.max(insets.bottom + Spacing.lg, Spacing.xl) },
          ]}
        >
          {/* Drag handle */}
          <View style={styles.handle} />

          <View style={styles.headerRow}>
            <View style={styles.proBadge}>
              <Text style={styles.proBadgeText}>FRAMECRAFT PRO</Text>
            </View>
            <TouchableOpacity
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                onClose();
              }}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              testID="paywall-close"
            >
              <Ionicons name="close" size={22} color={Colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <Text style={styles.headline}>
            {headline || "Unlock the full Signature Mockup library."}
          </Text>
          <Text style={styles.subhead}>
            {subheadline ||
              "Two curated environments are included with every account. Pro unlocks the saturated and collector mockups — and every editorial wall added in future updates."}
          </Text>

          <View style={styles.benefitsList}>
            {BENEFITS.map((b) => (
              <View key={b.title} style={styles.benefitRow}>
                <View style={styles.benefitIcon}>
                  <Ionicons name={b.icon} size={16} color={Colors.textPrimary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.benefitTitle}>{b.title}</Text>
                  <Text style={styles.benefitBody}>{b.body}</Text>
                </View>
              </View>
            ))}
          </View>

          <TouchableOpacity
            activeOpacity={0.85}
            onPress={handleUnlock}
            disabled={busy}
            style={[styles.cta, busy && { opacity: 0.6 }]}
            testID="paywall-unlock"
          >
            {busy ? (
              <ActivityIndicator color={Colors.inkOn} />
            ) : (
              <Text style={styles.ctaText}>UNLOCK PRO</Text>
            )}
          </TouchableOpacity>

          <Text style={styles.finePrint}>
            Local entitlement preview · IAP wires up at launch.
          </Text>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(20,18,16,0.55)",
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: Colors.bg,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.sm,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: Colors.border,
    alignSelf: "center",
    marginBottom: Spacing.md,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: Spacing.lg,
  },
  proBadge: {
    backgroundColor: Colors.inkPrimary,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radii.sm,
  },
  proBadgeText: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 10,
    letterSpacing: 1.6,
    color: Colors.inkOn,
  },
  headline: {
    fontFamily: Fonts.display,
    fontSize: 26,
    lineHeight: 32,
    color: Colors.textPrimary,
    marginBottom: Spacing.sm,
  },
  subhead: {
    fontFamily: Fonts.body,
    fontSize: 14,
    lineHeight: 21,
    color: Colors.textSecondary,
    marginBottom: Spacing.lg,
  },
  benefitsList: {
    marginBottom: Spacing.lg,
  },
  benefitRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    marginBottom: Spacing.md,
  },
  benefitIcon: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: Colors.surface,
    alignItems: "center",
    justifyContent: "center",
    marginRight: Spacing.md,
    marginTop: 1,
  },
  benefitTitle: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 14,
    lineHeight: 19,
    color: Colors.textPrimary,
    marginBottom: 2,
  },
  benefitBody: {
    fontFamily: Fonts.body,
    fontSize: 12.5,
    lineHeight: 18,
    color: Colors.textSecondary,
  },
  cta: {
    backgroundColor: Colors.inkPrimary,
    paddingVertical: 16,
    borderRadius: Radii.sm,
    alignItems: "center",
    minHeight: 48,
    justifyContent: "center",
  },
  ctaText: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 13,
    letterSpacing: 2,
    color: Colors.inkOn,
  },
  finePrint: {
    fontFamily: Fonts.body,
    fontSize: 11,
    color: Colors.textMuted,
    textAlign: "center",
    marginTop: Spacing.md,
    letterSpacing: 0.3,
    ...Platform.select({
      web: { userSelect: "none" as any },
      default: {},
    }),
  },
});
