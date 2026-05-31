import React, { memo } from "react";
import { View, StyleSheet } from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import Animated, { type AnimatedStyle } from "react-native-reanimated";

/**
 * ArtworkRenderer — extracted from FramedPhoto during the F5 modular
 * cleanup. Pure architecture move: byte-identical rendering to the
 * original inline `renderPhoto()` function.
 *
 * Renders the user's photo inside its aperture, with optional single-
 * sheen glass highlight and a subtle inner shadow ring that grounds
 * the photo inside the mat. Supports both the animated path (when the
 * outer FramedPhoto is animating) and the static path (for swatches
 * and the export pipeline that need a settled tree for captureRef).
 *
 * ─── PHOTO FIT MODE (E8 → E14 — REVERTED) ──────────────────────────
 * History:
 *   E8 introduced `contentFit: "contain"` in exportFillMode to avoid
 *   cropping a sliver of the photo on the short axis when the export
 *   aperture's aspect didn't exactly match the photo aspect (the
 *   off-screen export aperture is derived from `sizeAspect`, not
 *   `photoAspect`, so a 4-6% mismatch is normal).
 *
 *   E14 reverted that choice. The contain-fit produced visible mat-
 *   color slivers along the top + bottom of the photo on real-device
 *   exports — the user reported them as "thin light strips" that
 *   became more visible after WhatsApp's JPEG recompression. The user
 *   explicitly chose "no light strip" over "no tiny crop" and required
 *   "Exported artwork must match the editor crop exactly." Since the
 *   on-screen editor uses cover-fit (photoLockedLayout sizes its
 *   aperture exactly to the photo), the export now uses cover-fit
 *   too for byte-parity with the editor's rendering.
 *
 *   The tiny aspect mismatch (≤ 6% in the worst case) is absorbed as
 *   an imperceptible photo-edge crop — invisible at the resolutions
 *   users actually share at. Critically: this crop happens at the
 *   PIXEL edge of the photo, NOT at the mat-photo seam, so there is
 *   no mat-color sliver to be amplified by chroma sub-sampling.
 *
 * The mat-colour `photoBoxBgColor` is RETAINED as a defensive
 * measure — if a future code path ever lets through a transparent
 * photo node (e.g. a corrupted decode), the background will read as
 * a touch of extra mat, never as a transparent void onto the chrome.
 *
 * The on-screen preview's photoLockedLayout continues to use
 * cover-fit (unchanged) — both surfaces are now in lockstep.
 */
type ArtworkRendererProps = {
  /** When true, use the animated photoBoxAnimStyle. */
  animate: boolean;
  /** Photo URI or null for placeholder. */
  photoUri: string | null;
  /** Static photo box size (used when !animate). */
  photoW: number;
  photoH: number;
  /** Animated photo box style (used when animate). */
  photoBoxAnimStyle: AnimatedStyle<{ width: number; height: number }>;
  /** When true, use contain-fit + paint a mat-color background. */
  exportFillMode: boolean;
  /** Resolved mat color used as a sliver in exportFillMode contain-fit. */
  resolvedMatColor: string;
  /** Compose a transform on the image (zoom/pan/rotate). */
  photoTransformStyle: { transform: any[] };
  /** Toggle the subtle diagonal glass sheen highlight. */
  showGlassReflection: boolean;
  /** When true (animated path), photo inner shadow opacity tracks the
   *  matInnerShadowOpacity shared value; static path falls back to a
   *  static View when `hasMat` is true. */
  hasMat: boolean;
  /** Animated inner-shadow opacity wrapper (animated path only). */
  matInnerShadowAnimStyle: AnimatedStyle<{ opacity: number }>;
};

function ArtworkRenderer({
  animate,
  photoUri,
  photoW,
  photoH,
  photoBoxAnimStyle,
  exportFillMode,
  resolvedMatColor,
  photoTransformStyle,
  showGlassReflection,
  hasMat,
  matInnerShadowAnimStyle,
}: ArtworkRendererProps) {
  const photoBoxStyle = animate
    ? photoBoxAnimStyle
    : { width: photoW, height: photoH };

  // E14 — export uses cover-fit (same as editor) to eliminate mat-color
  // slivers that the previous contain-fit produced along the short axis
  // of any non-aspect-matched photo. See file-level docstring for the
  // full rationale + history.
  const photoContentFit: "cover" | "contain" = "cover";
  // Defensive: keep the mat-colored background under the photo node so
  // any future transparent-photo edge case still reads as mat, never
  // chrome.
  const photoBoxBgColor = exportFillMode ? resolvedMatColor : "transparent";

  if (!photoUri) {
    return (
      <Animated.View
        style={[
          { overflow: "hidden", backgroundColor: photoBoxBgColor },
          photoBoxStyle as any,
        ]}
      >
        <View style={styles.placeholder} />
      </Animated.View>
    );
  }
  return (
    <Animated.View
      style={[
        { overflow: "hidden", backgroundColor: photoBoxBgColor },
        photoBoxStyle as any,
      ]}
    >
      <Image
        source={{ uri: photoUri }}
        style={[{ width: "100%", height: "100%" }, photoTransformStyle]}
        contentFit={photoContentFit}
        cachePolicy="memory-disk"
        transition={120}
        recyclingKey={`fg-${photoUri.slice(-32)}`}
      />
      {/* Single restrained sheen — a very subtle diagonal highlight. */}
      {showGlassReflection && (
        <LinearGradient
          pointerEvents="none"
          colors={["rgba(255,255,255,0.06)", "rgba(255,255,255,0)"]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFillObject}
        />
      )}
      {/* Subtle inner shadow ring — grounds the photo inside the mat. */}
      {animate ? (
        <Animated.View
          pointerEvents="none"
          style={[styles.photoInnerShadow, matInnerShadowAnimStyle]}
        />
      ) : (
        hasMat && (
          <View pointerEvents="none" style={styles.photoInnerShadow} />
        )
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  placeholder: { flex: 1, backgroundColor: "#E2D9C7" },
  photoInnerShadow: {
    ...StyleSheet.absoluteFillObject,
    borderWidth: 1,
    borderColor: "rgba(0,0,0,0.18)",
  },
});

export default memo(ArtworkRenderer);
