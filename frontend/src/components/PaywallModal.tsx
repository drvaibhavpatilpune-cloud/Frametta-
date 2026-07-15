/**
 * Paywall modal — premium tier upsell scaffold.
 *
 * Triggered whenever a free-tier user taps any of the 39 premium
 * frames or any locked template. Visually styled as a luxury
 * bottom-sheet with the gold accent. Billing integration is TBD;
 * the "Unlock Premium" CTA currently just dismisses the sheet —
 * wire to the subscription provider when that lands.
 */
import React from "react";
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Pressable,
  Platform,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { Gallery } from "@/src/lib/theme";
import { shadowStyle } from "@/src/lib/shadowStyle";

const HOME = Gallery;

export type PaywallModalProps = {
  visible: boolean;
  /** Display name of the locked asset that triggered the modal. */
  assetName?: string;
  /** "frame" | "template" — drives the copy. */
  assetKind?: "frame" | "template" | "feature" | "studio";
  onClose: () => void;
  onUnlock?: () => void;
};

export default function PaywallModal({
  visible,
  assetName,
  assetKind = "frame",
  onClose,
  onUnlock,
}: PaywallModalProps) {
  const kindLabel =
    assetKind === "template"
      ? "Premium Room"
      : assetKind === "feature"
        ? "Premium Feature"
        : assetKind === "studio"
          ? "Premium Studio"
          : "Premium Frame";

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <Pressable
        style={styles.backdrop}
        onPress={onClose}
        testID="paywall-backdrop"
      >
        {/* Inner sheet — intercept presses so taps INSIDE the
            sheet don't dismiss the modal via the backdrop. */}
        <Pressable
          style={styles.sheet}
          onPress={(e) => e.stopPropagation?.()}
          testID="paywall-sheet"
        >
          <View style={styles.sheetHandle} />

          <View style={styles.lockBadge}>
            <Ionicons name="lock-closed" size={26} color={HOME.gold} />
          </View>

          <Text style={styles.kicker}>{kindLabel.toUpperCase()}</Text>
          <Text style={styles.title}>Unlock the full studio</Text>
          {assetName ? (
            <Text style={styles.subtitle}>
              <Text style={styles.subtitleStrong}>{assetName}</Text> is part
              of the premium catalogue.
            </Text>
          ) : (
            <Text style={styles.subtitle}>
              This asset is part of the premium catalogue.
            </Text>
          )}

          <View style={styles.benefits}>
            <BenefitRow icon="color-palette" text="All 39 designer frames" />
            <BenefitRow icon="image" text="24 curated luxury rooms" />
            <BenefitRow icon="share-social" text="Watermark-free exports" />
            <BenefitRow icon="sparkles" text="Future premium drops" />
          </View>

          <TouchableOpacity
            style={styles.primaryBtn}
            onPress={() => {
              if (onUnlock) onUnlock();
              onClose();
            }}
            activeOpacity={0.85}
            testID="paywall-cta-unlock"
          >
            <Ionicons name="star" size={18} color={HOME.bg} />
            <Text style={styles.primaryBtnTxt}>Unlock Premium</Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={onClose}
            activeOpacity={0.7}
            style={styles.dismissBtn}
            hitSlop={{ top: 8, bottom: 8, left: 16, right: 16 }}
            testID="paywall-dismiss"
          >
            <Text style={styles.dismissTxt}>Maybe later</Text>
          </TouchableOpacity>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function BenefitRow({ icon, text }: { icon: any; text: string }) {
  return (
    <View style={styles.benefitRow}>
      <Ionicons name={icon} size={16} color={HOME.gold} />
      <Text style={styles.benefitTxt}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.62)",
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: HOME.bg,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: HOME.gold,
    paddingHorizontal: 24,
    paddingTop: 12,
    paddingBottom: Platform.select({ ios: 36, default: 24 }),
    alignItems: "center",
    gap: 14,
  },
  sheetHandle: {
    width: 44,
    height: 4,
    borderRadius: 2,
    backgroundColor: HOME.borderHairline,
    marginBottom: 8,
  },
  lockBadge: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: HOME.goldSoft,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: HOME.gold,
  },
  kicker: {
    color: HOME.gold,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 2,
  },
  title: {
    color: HOME.ink,
    fontSize: 22,
    fontWeight: "700",
    textAlign: "center",
    letterSpacing: 0.3,
  },
  subtitle: {
    color: HOME.inkSoft,
    fontSize: 13,
    lineHeight: 19,
    textAlign: "center",
    paddingHorizontal: 8,
  },
  subtitleStrong: {
    color: HOME.ink,
    fontWeight: "700",
  },
  benefits: {
    width: "100%",
    gap: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
    backgroundColor: HOME.bgElev,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: HOME.borderHairline,
  },
  benefitRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 4,
  },
  benefitTxt: {
    color: HOME.inkSoft,
    fontSize: 13,
    letterSpacing: 0.2,
  },
  primaryBtn: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    paddingVertical: 16,
    borderRadius: 12,
    backgroundColor: HOME.gold,
    marginTop: 4,
    // Cross-platform gold-halo glow (sprint 2026-07-15 migration).
    // Native: iOS shadow + Android elevation. Web: standard boxShadow.
    ...shadowStyle({
      color: HOME.gold,
      opacity: 0.55,
      radius: 16,
      offsetY: 0,
      elevation: 10,
    }),
  },
  primaryBtnTxt: {
    color: HOME.bg,
    fontSize: 15,
    fontWeight: "800",
    letterSpacing: 1.2,
    textTransform: "uppercase",
  },
  dismissBtn: {
    paddingVertical: 6,
  },
  dismissTxt: {
    color: HOME.inkMuted,
    fontSize: 12,
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },
});
