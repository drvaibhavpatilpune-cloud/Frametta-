import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Colors, Fonts } from "@/src/lib/theme";
import type { FrameTier } from "@/src/lib/api";

/**
 * TierBadge — compact, editorial-styled badge shown on frame cards.
 *
 * Renders nothing for "free" frames. For premium tiers it prints a
 * letterspaced uppercase pill with a tier-specific accent.
 *
 *   pro       — Champagne gold pill ("PRO")
 *   luxury    — Bronze/black pill ("LUXURY")
 *   exclusive — Hairline outline, all-caps ("EXCLUSIVE")
 *
 * Keep restrained — the badge is a wayfinding signal, not a brag.
 */
export function TierBadge({
  tier,
  compact = false,
}: {
  tier?: FrameTier | null;
  compact?: boolean;
}) {
  if (!tier || tier === "free") return null;
  const palette = TIER_PALETTE[tier];
  return (
    <View
      style={[
        styles.pill,
        compact && styles.pillCompact,
        { backgroundColor: palette.bg, borderColor: palette.border },
      ]}
      testID={`tier-badge-${tier}`}
    >
      {palette.icon ? (
        <Ionicons name={palette.icon as any} size={compact ? 8 : 9} color={palette.fg} />
      ) : null}
      <Text style={[styles.label, { color: palette.fg }, compact && styles.labelCompact]}>
        {palette.text}
      </Text>
    </View>
  );
}

const TIER_PALETTE: Record<Exclude<FrameTier, "free">, {
  bg: string;
  border: string;
  fg: string;
  text: string;
  icon?: string;
}> = {
  pro: {
    bg: "rgba(196,162,101,0.95)",
    border: "rgba(196,162,101,0.95)",
    fg: "#1A1612",
    text: "PRO",
    icon: "star",
  },
  luxury: {
    bg: "#1F1A14",
    border: "#3E3327",
    fg: "#D8C49A",
    text: "LUXURY",
    icon: "diamond",
  },
  exclusive: {
    bg: "transparent",
    border: Colors.accent,
    fg: Colors.accent,
    text: "EXCLUSIVE",
    icon: "lock-closed",
  },
};

const styles = StyleSheet.create({
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderWidth: 1,
    borderRadius: 2,
  },
  pillCompact: {
    paddingHorizontal: 5,
    paddingVertical: 2,
    gap: 3,
  },
  label: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 9,
    letterSpacing: 1.4,
  },
  labelCompact: {
    fontSize: 8,
    letterSpacing: 1.2,
  },
});

export default TierBadge;
