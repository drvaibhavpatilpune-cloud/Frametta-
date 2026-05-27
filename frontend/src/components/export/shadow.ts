import { Platform } from "react-native";

/**
 * Shared studio-shadow utility used by every export render target
 * (on-screen preview canvas, off-screen 1080² capture canvas, and the
 * Before/After OriginalPreview layer).
 *
 * Extracted from /app/frontend/app/export.tsx during the Phase E3+
 * modular cleanup. The behaviour is BYTE-IDENTICAL to the previous
 * inline implementation — pure architecture move, zero visual change.
 *
 * Platform mapping:
 *   • iOS    — native shadowColor / shadowOpacity / shadowRadius / shadowOffset
 *   • Android — elevation (clamped 12–22 — going above ~22 caused render-layer
 *     clipping issues on some devices, which was a contributor to the post-E1
 *     export regression we already fixed).
 *   • Web    — box-shadow fallback with the shadow's hex+opacity converted to rgba.
 */
export function studioShadowFromPreset(
  shadow: { color: string; opacity: number; radius: number; offsetY: number },
) {
  // Web box-shadow expects rgba; convert opacity into the alpha channel
  // of the shadow color. Native props get opacity directly.
  const webColor = hexToRgba(shadow.color, shadow.opacity);
  return Platform.select({
    ios: {
      shadowColor: shadow.color,
      shadowOpacity: shadow.opacity,
      shadowRadius: shadow.radius,
      shadowOffset: { width: 0, height: shadow.offsetY },
    },
    android: {
      // Android elevation can't accept a color/opacity directly. We map
      // the visual density into the 12–22 range — the same band the
      // original (pre-E1) constant 18 lived in. Going above ~22 caused
      // render-layer issues / shadow clipping on some devices.
      elevation: Math.max(
        12,
        Math.min(22, Math.round(shadow.radius * 0.5 + shadow.opacity * 12)),
      ),
    },
    default: {
      // @ts-ignore web-only
      boxShadow: `0 ${shadow.offsetY}px ${shadow.radius * 1.2}px ${webColor}, 0 ${Math.round(
        shadow.offsetY * 0.3,
      )}px ${Math.round(shadow.radius * 0.4)}px ${hexToRgba(
        shadow.color,
        shadow.opacity * 0.6,
      )}`,
    },
  }) as any;
}

/**
 * hexToRgba — tiny helper for the web shadow fallback. Accepts 3- or
 * 6-digit hex with optional leading #. Falls back to neutral black if
 * the input is malformed (shadows should never crash the renderer).
 */
export function hexToRgba(hex: string, alpha: number): string {
  let h = hex.replace("#", "").trim();
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  if (h.length !== 6) return `rgba(0,0,0,${alpha})`;
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  if ([r, g, b].some((n) => Number.isNaN(n))) return `rgba(0,0,0,${alpha})`;
  return `rgba(${r},${g},${b},${alpha})`;
}
