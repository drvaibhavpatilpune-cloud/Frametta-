import React, { memo } from "react";
import { View, StyleSheet } from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import Animated, { type AnimatedStyle } from "react-native-reanimated";

import type { FrameMaterial } from "@/src/lib/frameProfile";

export const WOOD_GRAIN_URL =
  "https://static.prod-images.emergentagent.com/jobs/55c0d61d-c36c-423f-8634-94e04248b6b0/images/b680ff5ba3a2d2ef0a7c2414a75fe3bdbd597e63032d72d0879ef0627d9bacc0.png";

// F4 perf — texture pre-warm was attempted at module load via
// Image.prefetch but breaks SSR (the expo-image web shim references
// a global `Image` constructor that doesn't exist on Node). The
// pre-warm is now handled by the natural cachePolicy="memory-disk"
// on the first <Image> render — the first export pays one decode,
// every subsequent export hits the in-memory cache. Acceptable.

/**
 * MaterialOverlay — extracted from FramedPhoto during the F5 modular
 * cleanup. Pure architecture move: byte-identical rendering to the
 * original inline `renderMaterialOverlay()` function.
 *
 * Painted as an absoluteFillObject layer INSIDE the frame view but
 * BEFORE the mat in JSX order, so the solid mat background covers the
 * texture in the central region and the material is only visible on
 * the frame border.
 *
 *   • Wood (oak / walnut / ash) — shared grain image at material-
 *     specific opacity. The frame.color dominates; the grain just
 *     modulates it.
 *   • Matte aluminum — very faint vertical sheen, no texture.
 *   • Antique bronze — directional brushed sheen + soft corner patina.
 *
 * Animated path: each material overlay's opacity is a shared value so
 * swapping a wood frame for a metal frame fades grain ↔ sheen with no
 * flicker. Static path is used by archetype cards and small swatches
 * that never animate (captureRef needs a settled tree).
 */
/**
 * Subtle wood-grain overlay applied only to the Scandinavian Oak archetype.
 * Now lives in /src/components/framed/MaterialOverlay.tsx — kept here as
 * a comment for breadcrumb purposes.
 */
type MaterialOverlayProps = {
  /** When true, render the animated path (opacity driven by shared values). */
  animate: boolean;
  /** Resolved material identity, drives which overlay variant ships. */
  material: FrameMaterial;
  /** Animated opacity styles — one per material overlay. */
  woodGrainAnimStyle: AnimatedStyle<{ opacity: number }>;
  aluminumSheenAnimStyle: AnimatedStyle<{ opacity: number }>;
  bronzeSheenAnimStyle: AnimatedStyle<{ opacity: number }>;
};

function MaterialOverlay({
  animate,
  material,
  woodGrainAnimStyle,
  aluminumSheenAnimStyle,
  bronzeSheenAnimStyle,
}: MaterialOverlayProps) {
  if (animate) {
    return (
      <>
        {/* Wood grain — opacity per material (oak 0.22 / walnut 0.24 /
            ash 0.10 / non-wood 0) animates smoothly between transitions. */}
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFillObject, woodGrainAnimStyle]}
        >
          <Image
            source={{ uri: WOOD_GRAIN_URL }}
            style={StyleSheet.absoluteFillObject}
            contentFit="cover"
            cachePolicy="memory-disk"
            recyclingKey="mat-wood"
            pointerEvents="none"
          />
        </Animated.View>
        {/* Matte aluminum — very subtle vertical sheen suggesting
            anodised surface picking up diffuse studio light.
            MICRO-LIGHTING: dialled back from (0.05, 0, 0.04) →
            (0.03, 0, 0.025) so the metal stays matte-machined
            instead of catching a glossy specular highlight. */}
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFillObject, aluminumSheenAnimStyle]}
        >
          <LinearGradient
            pointerEvents="none"
            colors={[
              "rgba(255,255,255,0.03)",
              "rgba(255,255,255,0)",
              "rgba(255,255,255,0.025)",
            ]}
            locations={[0, 0.5, 1]}
            start={{ x: 0, y: 0 }}
            end={{ x: 0, y: 1 }}
            style={StyleSheet.absoluteFillObject}
          />
        </Animated.View>
        {/* Antique bronze — restrained horizontal brushed sheen +
            soft corner patina. MICRO-LIGHTING: warm-cream hue shifted
            from (255,235,210) → (245,232,215) (cooler, less yellow),
            opacity 0.07 → 0.05; patina darken 0.16 → 0.12 so the
            metal feels aged and matte, not casino-gold. */}
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFillObject, bronzeSheenAnimStyle]}
        >
          <LinearGradient
            pointerEvents="none"
            colors={[
              "rgba(245,232,215,0)",
              "rgba(245,232,215,0.05)",
              "rgba(245,232,215,0)",
            ]}
            locations={[0, 0.5, 1]}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={StyleSheet.absoluteFillObject}
          />
          <LinearGradient
            pointerEvents="none"
            colors={["rgba(25,18,5,0.12)", "rgba(0,0,0,0)"]}
            start={{ x: 0, y: 0 }}
            end={{ x: 0.55, y: 0.55 }}
            style={StyleSheet.absoluteFillObject}
          />
        </Animated.View>
      </>
    );
  }

  // Static fallback for archetype cards / small swatches.
  if (material === "natural-oak" || material === "dark-walnut" || material === "white-ash") {
    const op =
      material === "natural-oak" ? 0.22 : material === "dark-walnut" ? 0.30 : 0.10;
    return (
      <Image
        source={{ uri: WOOD_GRAIN_URL }}
        style={[StyleSheet.absoluteFillObject, { opacity: op }]}
        contentFit="cover"
        cachePolicy="memory-disk"
        recyclingKey="mat-wood"
        pointerEvents="none"
      />
    );
  }
  if (material === "matte-aluminum") {
    return (
      <LinearGradient
        pointerEvents="none"
        colors={[
          "rgba(255,255,255,0.03)",
          "rgba(255,255,255,0)",
          "rgba(255,255,255,0.025)",
        ]}
        locations={[0, 0.5, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 0, y: 1 }}
        style={StyleSheet.absoluteFillObject}
      />
    );
  }
  if (material === "antique-bronze") {
    return (
      <>
        <LinearGradient
          pointerEvents="none"
          colors={[
            "rgba(245,232,215,0)",
            "rgba(245,232,215,0.05)",
            "rgba(245,232,215,0)",
          ]}
          locations={[0, 0.5, 1]}
          start={{ x: 0, y: 0.5 }}
          end={{ x: 1, y: 0.5 }}
          style={StyleSheet.absoluteFillObject}
        />
        <LinearGradient
          pointerEvents="none"
          colors={["rgba(25,18,5,0.12)", "rgba(0,0,0,0)"]}
          start={{ x: 0, y: 0 }}
          end={{ x: 0.55, y: 0.55 }}
          style={StyleSheet.absoluteFillObject}
        />
      </>
    );
  }
  return null;
}

export default memo(MaterialOverlay);
