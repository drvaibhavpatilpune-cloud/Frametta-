import { Platform } from "react-native";

// FrameLab — Soft Gallery Light theme.
// The UI visually disappears behind the artwork. Calm museum tones,
// restrained typography, no gold-heavy accents.
//
// NOTE (June 2025 redesign): the Home screen and the (tabs)/* shell
// now use the `Gallery` dark palette below instead of `Colors`. The
// light Colors palette is retained for /editor and /export which
// continue to render against a light gallery wall (deferred to
// v1.0.1 polish).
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

// FrameLab — Gallery Dark palette (the premium gallery aesthetic).
// Powers the home screen and the entire (tabs) shell. Editor + export
// stay on the Soft Gallery Light palette above for v1.0; a future
// polish pass can lift them onto Gallery without churning these
// tokens.
//
// Visual rules:
//   • Background `bg` is a true gallery-wall charcoal.
//   • Cards float on `bgElev` so dark frames don't disappear into
//     the wall — preserving frame visibility was a hard requirement
//     of the dark-theme extension.
//   • Champagne `gold` is brand-accent only; never a body colour.
//   • `inkSoft` / `inkMuted` are derived from the warm-white ink so
//     long copy still has temperature.
export const Gallery = {
  // Surfaces
  bg: "#0A0A0A",              // gallery wall — pure charcoal
  bgElev: "#141414",          // card / row / chip ground
  bgElev2: "#1B1B1B",         // hover / selected / highlight card backplate
  surfaceGlass: "rgba(10,10,10,0.92)",

  // Borders
  borderHairline: "rgba(244,237,224,0.10)",
  borderAccent: "rgba(196,162,101,0.55)",
  borderStrong: "rgba(244,237,224,0.22)",

  // Ink (warm-white system)
  ink: "#F4EDE0",             // primary headlines + body
  inkSoft: "rgba(244,237,224,0.78)",   // subtitles
  inkMuted: "rgba(244,237,224,0.52)",  // captions, placeholders
  inkDim: "rgba(244,237,224,0.28)",    // dividers, hairlines

  // Accent — champagne gold (brand spine)
  gold: "#C4A265",
  goldDim: "rgba(196,162,101,0.42)",
  goldSoft: "rgba(196,162,101,0.18)",

  // Highlighted CTA fill (Home "Try on Your Wall" tile)
  cream: "#F4EDE0",
  inkOnCream: "#1A1815",

  danger: "#D38080",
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
// Sprint 2026-06-29 — migrated to the `boxShadow` shorthand across
// all platforms (RN 0.76+ supports boxShadow natively on iOS/Android,
// and it's the only spelling RN-Web accepts). `elevation` stays for
// Android compositor depth where it influences material physics.
export const Shadows = {
  // Card / chip — almost a hairline lift.
  card: Platform.select({
    android: {
      boxShadow: "0px 2px 8px rgba(0,0,0,0.06)",
      elevation: 2,
    },
    default: {
      boxShadow: "0px 2px 8px rgba(0,0,0,0.06)",
    },
  }),
  // Framed art — calm studio depth, never dramatic.
  artwork: Platform.select({
    android: {
      boxShadow:
        "0px 14px 28px rgba(0,0,0,0.14), 0px 4px 10px rgba(0,0,0,0.08)",
      elevation: 10,
    },
    default: {
      boxShadow:
        "0px 14px 28px rgba(0,0,0,0.14), 0px 4px 10px rgba(0,0,0,0.08)",
    },
  }),

  // ── Pass 2 of the realism upgrade (June 2026) ──────────────────────
  // The legacy `artwork` shadow above is symmetric — a calm radial halo
  // around the frame that reads as "digital mockup". Real frames sit
  // on a wall with a TWO-PART shadow:
  //   • CONTACT — tight, dark, anchors the frame to the wall.
  //   • CAST    — wide, soft, directional (key light from top-left
  //               throws the shadow down + to the right).
  //
  // The FramedPhoto outer composition is wrapped in TWO nested
  // containers: the outer one carries the CAST shadow, the inner one
  // carries the CONTACT shadow. With `boxShadow` we can compose both
  // shadows in a single rule, but we keep the two-layer structure for
  // RN-native parity (elevation still only fires on the outer view).
  //
  // These are consumed ONLY when the renderer mode is "enhanced".
  artworkCast: Platform.select({
    android: {
      boxShadow: "12px 18px 36px rgba(0,0,0,0.18)",
      elevation: 14,
    },
    default: {
      boxShadow: "12px 18px 36px rgba(0,0,0,0.18)",
    },
  }),
  artworkContact: Platform.select({
    android: {
      // Android can only render one elevation shadow per view; the cast
      // wrapper above already owns it. Keep contact as a boxShadow-only
      // overlay so we don't double-elevate.
      boxShadow: "1px 3px 6px rgba(0,0,0,0.32)",
    },
    default: {
      boxShadow: "1px 3px 6px rgba(0,0,0,0.32)",
    },
  }),
};
