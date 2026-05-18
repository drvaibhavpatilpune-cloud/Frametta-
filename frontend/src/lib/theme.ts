import { Platform } from "react-native";

// FrameCraft Dark Jewel & Luxury theme tokens
export const Colors = {
  bg: "#0A0A0A",
  surface: "#141414",
  surfaceElev: "#1B1B1B",
  surfaceGlass: "rgba(20,20,20,0.7)",
  accent: "#C4A265",
  accentHover: "#D4B57E",
  textPrimary: "#F5F5F0",
  textSecondary: "#A3A3A3",
  textMuted: "#6E6E6E",
  border: "rgba(255,255,255,0.10)",
  borderStrong: "rgba(255,255,255,0.18)",
  danger: "#C25656",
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

// Unified shadow language — every elevated surface uses these.
export const Shadows = {
  // Card / chip — subtle lift.
  card: Platform.select({
    ios: {
      shadowColor: "#000",
      shadowOpacity: 0.25,
      shadowRadius: 8,
      shadowOffset: { width: 0, height: 4 },
    },
    android: { elevation: 4 },
    default: {
      // @ts-ignore web-only
      boxShadow: "0 4px 12px rgba(0,0,0,0.25)",
    },
  }),
  // Framed art — gallery-grade ambient.
  artwork: Platform.select({
    ios: {
      shadowColor: "#000",
      shadowOpacity: 0.55,
      shadowRadius: 24,
      shadowOffset: { width: 0, height: 18 },
    },
    android: { elevation: 20 },
    default: {
      // @ts-ignore web-only
      boxShadow: "0 18px 40px rgba(0,0,0,0.55), 0 6px 14px rgba(0,0,0,0.35)",
    },
  }),
};
