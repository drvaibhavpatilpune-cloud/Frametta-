/**
 * Shared panel styling tokens for the Mockup Studio bottom-sheet
 * surface (sprint 2026-06-22-ii). Every panel under `panels/` reuses
 * `commonPanelStyles.panel` as its outer container and
 * `commonPanelStyles.panelLabel` for its kicker headline so that the
 * five sheet tabs share a single visual language.
 *
 * Panel-specific styles live next to each panel component; only the
 * truly global tokens (container chrome + kicker label) are hoisted
 * here.
 */
import { StyleSheet } from "react-native";
import { Gallery } from "@/src/lib/theme";

export const HOME = Gallery;

export const commonPanelStyles = StyleSheet.create({
  panel: {
    backgroundColor: HOME.bg,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: HOME.borderHairline,
    paddingVertical: 10,
    paddingHorizontal: 12,
    gap: 10,
  },
  panelLabel: {
    color: HOME.gold,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 1.4,
  },
});
