import { Platform } from "react-native";

// FrameCraft — Soft Gallery Light theme.
// The UI visually disappears behind the artwork. Calm museum tones,
// restrained typography, no gold-heavy accents.
export const Colors = {
  // Surfaces ───────────────────────────────────────────────────────────────
  bg: "#F4EFE6",              // warm off-white ivory — the gallery wall
  surface: "#EAE3D5",         // museum beige — tabs, panels, cards
  surfaceElev: "#E2D9C7",     // deeper beige — active card, swatch backdrop
  surfaceGlass: "rgba(244,239,230,0.85)",

  // Borders ────────────────────────────────────────────────────────────────
  border: "rgba(0,0,0,0.10)",
  borderStrong: "rgba(0,0,0,0.18)",

  // Ink ────────────────────────────────────────────────────────────────────
  textPrimary: "#1A1815",     // graphite ink — headings, body
  textSecondary: "#5C5448",   // warm gray — captions
  textMuted: "#9B9182",       // labels, hints

  // Accent — used only for active indicators / selected states.
  // NOT every CTA — primary buttons use ink for the calmest gallery feel.
  accent: "#8C6E42",          // restrained heritage bronze
  accentHover: "#A0814F",

  // Primary action ink — dark button on light bg, calmest framing-studio style.
  inkPrimary: "#1A1815",
  inkOn: "#F4EFE6",           // text colour used on top of inkPrimary

  danger: "#A04848",
};

export const Spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
};

export const Radii = {
  none: 0,
  sm: 2,
  md: 4,
  pill: 999,
};

export const Fonts = {
  display: "PlayfairDisplay_500Medium",
  displayBold: "PlayfairDisplay_700Bold",
  body: "Outfit_400Regular",
  bodyMedium: "Outfit_500Medium",
  bodySemibold: "Outfit_600SemiBold",
};

// Unified shadow language — tuned for light backgrounds. Always soft.
export const Shadows = {
  // Card / chip — almost a hairline lift.
  card: Platform.select({
    ios: {
      shadowColor: "#000",
      shadowOpacity: 0.06,
      shadowRadius: 6,
      shadowOffset: { width: 0, height: 2 },
    },
    android: { elevation: 2 },
    default: {
      // @ts-ignore web-only
      boxShadow: "0 2px 8px rgba(0,0,0,0.06)",
    },
  }),
  // Framed art — calm studio depth, never dramatic.
  artwork: Platform.select({
    ios: {
      shadowColor: "#000",
      shadowOpacity: 0.14,
      shadowRadius: 22,
      shadowOffset: { width: 0, height: 14 },
    },
    android: { elevation: 10 },
    default: {
      // @ts-ignore web-only
      boxShadow: "0 14px 28px rgba(0,0,0,0.14), 0 4px 10px rgba(0,0,0,0.08)",
    },
  }),
};
