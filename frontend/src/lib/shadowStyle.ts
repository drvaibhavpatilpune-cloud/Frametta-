/**
 * shadowStyle — cross-platform shadow style helper.
 * ─────────────────────────────────────────────────────────────────
 * Sprint 2026-07-15 — introduced during the RN-Web shadow-migration
 * sweep. React Native ≥ 0.76 deprecated the legacy `shadowColor` /
 * `shadowOffset` / `shadowOpacity` / `shadowRadius` set on Web in
 * favour of the standard CSS `boxShadow`. Native (iOS + Android)
 * keep their platform-idiomatic APIs.
 *
 * Rather than sprinkle a `Platform.select({...})` block across ~10
 * files, callers use this helper to spread the correct fork into
 * their StyleSheet entries:
 *
 *   ```
 *   const styles = StyleSheet.create({
 *     card: {
 *       borderRadius: 12,
 *       ...shadowStyle({ color: "#000", opacity: 0.18, radius: 14,
 *                         offsetY: 6, elevation: 5 }),
 *     },
 *   });
 *   ```
 *
 * Behaviour:
 *   • iOS   — native shadowColor / shadowOpacity / shadowRadius /
 *              shadowOffset (unchanged from the pre-migration APIs).
 *   • Android — native `elevation` (deprecation-free; RN-Web does
 *                NOT accept elevation, so we keep it native-only).
 *   • Web   — CSS-standard `boxShadow` string with the shadow
 *              colour+alpha inlined into an rgba() colour stop.
 */
import { Platform, type ViewStyle } from "react-native";

export interface ShadowStyleInput {
  /** Shadow colour — accepts hex (#rgb / #rrggbb) or rgb()/rgba() strings. */
  color: string;
  /** 0..1 alpha the shadow is drawn at. */
  opacity: number;
  /** Blur radius in pixels. */
  radius: number;
  /** Horizontal offset in pixels. Defaults to 0. */
  offsetX?: number;
  /** Vertical offset in pixels. Defaults to 0. */
  offsetY?: number;
  /** Android elevation (0..24). If omitted a sensible mapping is
   *  derived from `radius + opacity` — the same band the export
   *  presets used pre-migration. */
  elevation?: number;
}

/** Convert an input colour (#hex or rgb/rgba) into rgba(r,g,b,alpha). */
function toRgba(input: string, alpha: number): string {
  const s = (input || "").trim();
  // hex (#rgb / #rrggbb)
  const hexMatch = s.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hexMatch) {
    const hex = hexMatch[1];
    const full =
      hex.length === 3 ? hex.split("").map((c) => c + c).join("") : hex;
    const r = parseInt(full.slice(0, 2), 16);
    const g = parseInt(full.slice(2, 4), 16);
    const b = parseInt(full.slice(4, 6), 16);
    return `rgba(${r},${g},${b},${alpha})`;
  }
  // rgb()/rgba() — swap in the requested alpha, keep the channels.
  const rgbMatch = s.match(
    /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)$/i,
  );
  if (rgbMatch) {
    const r = parseInt(rgbMatch[1], 10);
    const g = parseInt(rgbMatch[2], 10);
    const b = parseInt(rgbMatch[3], 10);
    return `rgba(${r},${g},${b},${alpha})`;
  }
  // Named colours ("black", "white") — just wrap the alpha.
  if (/^[a-z]+$/i.test(s)) {
    // Best-effort — most engines still accept `rgba(name,alpha)`-style
    // via CSS Color 4, but we defer to raw alpha-suffixed black so
    // the shadow doesn't disappear on Web when the name isn't known.
    return `rgba(0,0,0,${alpha})`;
  }
  return `rgba(0,0,0,${alpha})`;
}

/**
 * shadowStyle — returns a `ViewStyle` partial ready to spread into
 * a StyleSheet entry. See file header for behaviour notes.
 */
export function shadowStyle(input: ShadowStyleInput): ViewStyle {
  const {
    color,
    opacity,
    radius,
    offsetX = 0,
    offsetY = 0,
    elevation,
  } = input;

  const androidElevation =
    elevation !== undefined
      ? elevation
      : Math.max(
          0,
          Math.min(24, Math.round(radius * 0.35 + opacity * 10)),
        );

  return (
    Platform.select<ViewStyle>({
      ios: {
        shadowColor: color,
        shadowOpacity: opacity,
        shadowRadius: radius,
        shadowOffset: { width: offsetX, height: offsetY },
      },
      android: {
        elevation: androidElevation,
      },
      default: {
        // Web / other targets — standard CSS box-shadow. Format:
        //   "<offsetX> <offsetY> <blurRadius> <spreadRadius> <color>"
        // We keep spread at 0 to match the native shadow behaviour;
        // callers wanting an outset can wrap this helper.
        // The `as unknown as ViewStyle` cast silences the RN typedef
        // which doesn't yet enumerate `boxShadow` on ViewStyle.
        ...({
          boxShadow: `${offsetX}px ${offsetY}px ${radius}px 0px ${toRgba(color, opacity)}`,
        } as unknown as ViewStyle),
      },
    }) ?? {}
  );
}
