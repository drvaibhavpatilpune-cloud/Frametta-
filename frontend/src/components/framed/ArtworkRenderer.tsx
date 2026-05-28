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
 * ─── PHOTO FIT MODE (E8 fix) ────────────────────────────────────────
 * In exportFillMode the frame's APERTURE aspect doesn't exactly match
 * the photo aspect (a mathematical consequence of subtracting a uniform
 * frame+mat thickness from non-square outer bounds — the aperture is
 * always slightly more square than the outer). With contentFit "cover"
 * the photo gets cropped to fill the slight aspect mismatch — the user
 * reported this as "left side of the artwork is disappearing during
 * share".
 *
 * FIX: in exportFillMode use contentFit "contain" so the FULL photo is
 * always visible. Any tiny aspect mismatch is absorbed by a sliver of
 * mat color on the short axis (the photoBox bg is explicitly set to the
 * mat color so the sliver visually reads as a touch of extra mat, not
 * a void).
 *
 * The on-screen preview (photoLockedLayout) continues to use cover-fit
 * because there the aperture is sized exactly to the photo aspect at
 * layout time — cover and contain produce identical output.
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

  const photoContentFit: "cover" | "contain" = exportFillMode ? "contain" : "cover";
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
