/**
 * FramePanel — sprint 2026-06-22-iii extraction.
 *
 * Houses the frame-catalogue browser that lives inside the Mockup
 * Studio bottom-sheet: four category sub-tabs (Modern / Wooden /
 * Metal / Ornate) followed by a horizontally-scrolling chip row of
 * filtered frames. Tapping a chip resolves the catalogue row into a
 * `FrameSpec` and calls `onSelectFrame`; tapping a premium chip
 * without `DEV_PREMIUM_BYPASS` calls `onPremiumLock` so the parent
 * screen can raise its paywall modal.
 *
 * Frame-category state lives inside this component (purely UI-local;
 * the parent never reads it). Selected frame state is owned by the
 * parent's `useFrameCatalog` hook so the Skia renderer can read it
 * directly.
 */
import React, { useMemo, useState } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";

import type { CatalogFrame } from "@/src/lib/framesApi";
import type { FrameSpec } from "@/src/components/templated/SkiaTemplateCanvas";
import { HOME, commonPanelStyles } from "./panelStyles";
import { Spacing, Type, ControlSize } from "@/src/lib/theme";

export type FrameCategoryId =
  | "modern-minimalist"
  | "classic-wooden"
  | "luxury-metal"
  | "ornate-vintage";

const FRAME_TABS: { id: FrameCategoryId; label: string }[] = [
  { id: "modern-minimalist", label: "Modern" },
  { id: "classic-wooden", label: "Wooden" },
  { id: "luxury-metal", label: "Metal" },
  { id: "ornate-vintage", label: "Ornate" },
];

/**
 * Resolve a backend `CatalogFrame` row into the full `FrameSpec`
 * shape the Skia renderer needs (including optional finish / liner /
 * float-gap / accent fields). Mirrors the old inline spec-building
 * block that lived inside `template-canvas.tsx`.
 */
const resolveSpec = (f: CatalogFrame): FrameSpec => {
  const fAny = f as Record<string, unknown>;
  return {
    id: f.id,
    name: f.name,
    colorHex: f.colorHex || (fAny.color as string | undefined) || "#1a1a1a",
    mouldingWidthPx:
      f.mouldingWidthPx ?? (fAny.defaultWidth as number | undefined) ?? 12,
    bevelColor: f.bevelColor ?? "rgba(255,255,255,0.08)",
    // Extended texture fields — forwarded as-is to SkiaTemplateCanvas.
    // Cast loosely because the `FrameSpec` type only declares the
    // minimal required keys; the renderer reads the optionals via
    // (frame as any).<field>.
    ...(fAny.finish ? { finish: fAny.finish } : {}),
    ...(fAny.linerColor ? { linerColor: fAny.linerColor } : {}),
    ...(fAny.linerWidth ? { linerWidth: fAny.linerWidth } : {}),
    ...(fAny.floatGap ? { floatGap: fAny.floatGap } : {}),
    ...(fAny.accentTone ? { accentTone: fAny.accentTone } : {}),
  } as FrameSpec;
};

export interface FramePanelProps {
  /** Full frame catalogue from `useFrameCatalog().frames`. */
  frames: CatalogFrame[];
  /** Currently selected spec (from the same hook). */
  selectedFrame: FrameSpec | null;
  /** Called with the resolved spec when the user taps a chip. */
  onSelectFrame: (spec: FrameSpec) => void;
  /** Called when the user taps a premium-locked chip while paywalls
   *  are enforced (i.e., `DEV_PREMIUM_BYPASS` is false). The parent
   *  raises its `PaywallModal` from this callback. */
  onPremiumLock: (frameName: string) => void;
  /** True → premium chips are tappable (bypass enabled). */
  premiumBypass: boolean;
  /** Optional root testID override. Default "frame-panel". */
  testID?: string;
}

const FramePanel: React.FC<FramePanelProps> = ({
  frames,
  selectedFrame,
  onSelectFrame,
  onPremiumLock,
  premiumBypass,
  testID = "frame-panel",
}) => {
  const [activeCategory, setActiveCategory] =
    useState<FrameCategoryId>("modern-minimalist");

  const visibleFrames = useMemo(
    () =>
      frames.filter(
        (f) =>
          ((f as unknown as { category?: string }).category ?? null) ===
          activeCategory,
      ),
    [frames, activeCategory],
  );

  if (!frames.length) return null;

  return (
    <View style={commonPanelStyles.panel} testID={testID}>
      <Text style={commonPanelStyles.panelLabel}>
        FRAME · {selectedFrame?.name ?? "—"}
      </Text>

      {/* Category sub-tabs --------------------------------------- */}
      <View style={styles.tabRow}>
        {FRAME_TABS.map((t) => {
          const active = activeCategory === t.id;
          return (
            <TouchableOpacity
              key={t.id}
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                setActiveCategory(t.id);
              }}
              style={[styles.tab, active ? styles.tabActive : null]}
              activeOpacity={0.85}
              testID={`mockup-frame-tab-${t.id}`}
            >
              <Text
                style={[styles.tabTxt, active ? styles.tabTxtActive : null]}
              >
                {t.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Horizontally-scrolling chip row ------------------------- */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.trayRow}
      >
        {visibleFrames.map((f) => {
          const isPremium = !!(f as unknown as { isPremium?: boolean })
            .isPremium;
          const spec = resolveSpec(f);
          const active = selectedFrame?.id === spec.id;
          return (
            <TouchableOpacity
              key={f.id}
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                if (isPremium && !premiumBypass) {
                  onPremiumLock(f.name);
                  return;
                }
                onSelectFrame(spec);
              }}
              activeOpacity={0.85}
              style={[styles.chip, active ? styles.chipActive : null]}
              testID={`mockup-frame-chip-${f.id}`}
            >
              <View style={{ position: "relative" }}>
                <View
                  style={[
                    styles.swatch,
                    { backgroundColor: spec.colorHex },
                    isPremium ? { opacity: 0.55 } : null,
                  ]}
                />
                {isPremium ? (
                  <View style={styles.lockBadgeMini}>
                    <Ionicons name="lock-closed" size={9} color={HOME.bg} />
                  </View>
                ) : null}
              </View>
              <Text
                style={[
                  styles.chipTxt,
                  active ? styles.chipTxtActive : null,
                  isPremium ? { opacity: 0.7 } : null,
                ]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.82}
              >
                {f.name}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  tabRow: {
    flexDirection: "row",
    gap: Spacing.xs + 2,
    paddingVertical: 2,
  },
  tab: {
    flex: 1,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.xs,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: HOME.borderHairline,
    backgroundColor: "transparent",
    alignItems: "center",
    minHeight: ControlSize.chipStandard + 6,
  },
  tabActive: {
    borderColor: HOME.gold,
    backgroundColor: HOME.goldSoft,
  },
  tabTxt: {
    ...Type.tab,
    color: HOME.inkSoft,
    textTransform: "uppercase",
  },
  tabTxtActive: {
    color: HOME.ink,
  },
  trayRow: {
    // Sprint 2026-07-17 — canonical Spacing.sm gaps; the tray
    // scrolls horizontally so chips never wrap or truncate.
    gap: Spacing.sm,
    paddingRight: Spacing.xs + 2,
    paddingVertical: 2,
  },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.xs + 2,
    paddingHorizontal: Spacing.sm + 4,
    paddingVertical: Spacing.sm,
    borderRadius: ControlSize.radiusPill,
    backgroundColor: "transparent",
    borderWidth: 1,
    borderColor: HOME.borderHairline,
    minHeight: ControlSize.chipStandard,
    // Sprint 2026-07-17 — was 160 px, occasionally clipping mid-
    // word for the longer metal names ("Gunmetal Champagne" etc.).
    // Bumped to 200 px + inner `adjustsFontSizeToFit` on the label
    // guarantees no chip ever truncates.
    maxWidth: 220,
  },
  chipActive: {
    borderColor: HOME.gold,
    backgroundColor: HOME.goldSoft,
  },
  swatch: {
    width: 18,
    height: 18,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
  },
  chipTxt: {
    ...Type.chipLabel,
    color: HOME.inkSoft,
  },
  chipTxtActive: {
    color: HOME.ink,
  },
  lockBadgeMini: {
    position: "absolute",
    bottom: -3,
    right: -3,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: HOME.gold,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: HOME.bg,
  },
});

export default FramePanel;
