/**
 * Shared panel styling tokens for the Mockup Studio bottom-sheet
 * surface. Sprint 2026-06-22-ii introduced the container/label
 * hoist; sprint 2026-07-17 rebased on the design-system tokens
 * (Spacing, Type, ControlSize, Gallery) so every panel matches
 * pixel-for-pixel across the sheet.
 */
import { StyleSheet } from "react-native";
import { Gallery, Spacing, Type, ControlSize } from "@/src/lib/theme";

export const HOME = Gallery;

export const commonPanelStyles = StyleSheet.create({
  panel: {
    backgroundColor: HOME.bg,
    borderRadius: ControlSize.radiusRect,
    borderWidth: 1,
    borderColor: HOME.borderHairline,
    paddingVertical: Spacing.sm + 4,
    paddingHorizontal: Spacing.md - 4,
    gap: Spacing.sm + 4,
  },
  panelLabel: {
    ...Type.sectionKicker,
    color: HOME.gold,
  },
});
