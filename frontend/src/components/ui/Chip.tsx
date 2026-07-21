/**
 * Chip — canonical selectable/action chip primitive.
 * Sprint 2026-07-17 visual polish pass.
 *
 * ONE component to rule the eight-plus ad-hoc chip styles that had
 * accreted across the app (topChip / topChipPrimary / sheetTab /
 * savePill / devPill / matChip / frameChip / sizeChip / …). Every
 * pill-shaped interactive element on the studio surface now
 * resolves to this component so paddings, corner radii, font
 * weights, and touch-target heights are enforced identically.
 *
 * Variants:
 *   • `primary`  — filled gold pill, dark ink text. For decisive
 *                  actions (Add Art, Confirm).
 *   • `outline`  — hairline gold border on transparent bg. For
 *                  secondary actions (Tune, Save).
 *   • `active`   — filled gold, use when a toggle is ON.
 *   • `ghost`    — no border, no fill, ink-soft text. Rarely used;
 *                  reserved for row-item actions on a card.
 *   • `dev`      — amber warning tint. Only the DEV badge.
 *
 * Sizes:
 *   • `compact`  — 30 px min height (top-bar inline chip)
 *   • `standard` — 34 px min height (panel option chip)
 *
 * Never accepts a raw `style` override — enforcing consistency is
 * the whole point. If a caller thinks they need a one-off style,
 * that's the wrong solution: either add a new variant here (with a
 * design review) or reconsider why the surface is inconsistent.
 */
import React from "react";
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Gallery, Spacing, Type, ControlSize } from "@/src/lib/theme";

export type ChipVariant =
  | "primary"
  | "outline"
  | "active"
  | "ghost"
  | "dev";
export type ChipSize = "compact" | "standard";

export interface ChipProps {
  label: string;
  onPress?: () => void;
  icon?: keyof typeof Ionicons.glyphMap;
  variant?: ChipVariant;
  size?: ChipSize;
  disabled?: boolean;
  busy?: boolean;
  /** Trailing dirty-state indicator. */
  dirty?: boolean;
  accessibilityLabel?: string;
  testID?: string;
}

export function Chip({
  label,
  onPress,
  icon,
  variant = "outline",
  size = "compact",
  disabled = false,
  busy = false,
  dirty = false,
  accessibilityLabel,
  testID,
}: ChipProps) {
  const wrapStyle = [
    styles.base,
    size === "standard" ? styles.standard : styles.compact,
    variantWrap[variant],
    disabled ? styles.disabled : null,
  ];
  const textColor = variantTextColor[variant];
  const iconColor = variantIconColor[variant];
  return (
    <TouchableOpacity
      accessibilityLabel={accessibilityLabel || label}
      testID={testID}
      onPress={onPress}
      disabled={disabled || busy || !onPress}
      activeOpacity={0.82}
      style={wrapStyle}
    >
      {busy ? (
        <ActivityIndicator color={iconColor} size="small" />
      ) : (
        <>
          {icon ? (
            <Ionicons name={icon} size={13} color={iconColor} />
          ) : null}
          <Text style={[styles.label, { color: textColor }]} numberOfLines={1}>
            {label}
          </Text>
          {dirty ? (
            <View style={[styles.dirtyDot, { backgroundColor: iconColor }]} />
          ) : null}
        </>
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  base: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.xs,
    borderRadius: ControlSize.radiusPill,
    paddingHorizontal: Spacing.sm + 2,
  },
  compact: {
    minHeight: ControlSize.chipCompact,
    paddingHorizontal: Spacing.sm + 2,
  },
  standard: {
    minHeight: ControlSize.chipStandard,
    paddingHorizontal: Spacing.md - 2,
  },
  label: {
    ...Type.chipLabel,
  },
  dirtyDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginLeft: 2,
  },
  disabled: {
    opacity: 0.55,
  },
});

const variantWrap = StyleSheet.create({
  primary: {
    backgroundColor: Gallery.gold,
    borderWidth: 1,
    borderColor: Gallery.gold,
  },
  outline: {
    backgroundColor: "rgba(196,162,101,0.08)",
    borderWidth: 1,
    borderColor: Gallery.gold,
  },
  active: {
    backgroundColor: Gallery.gold,
    borderWidth: 1,
    borderColor: Gallery.gold,
  },
  ghost: {
    backgroundColor: "transparent",
    borderWidth: 1,
    borderColor: "transparent",
  },
  dev: {
    backgroundColor: "rgba(255,214,106,0.14)",
    borderWidth: 1,
    borderColor: "rgba(255,214,106,0.55)",
  },
});

const variantTextColor: Record<ChipVariant, string> = {
  primary: Gallery.bg,
  outline: Gallery.gold,
  active: Gallery.bg,
  ghost: Gallery.inkSoft,
  dev: "#FFD66A",
};

const variantIconColor: Record<ChipVariant, string> = {
  primary: Gallery.bg,
  outline: Gallery.gold,
  active: Gallery.bg,
  ghost: Gallery.inkSoft,
  dev: "#FFD66A",
};
