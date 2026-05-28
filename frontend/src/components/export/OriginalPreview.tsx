import React, { memo } from "react";
import { View, Text, Image, StyleSheet } from "react-native";

import { Fonts } from "@/src/lib/theme";
import type { ExportPreset } from "@/src/lib/exportPresets";
import { studioShadowFromPreset } from "./shadow";

/**
 * OriginalPreview — Phase E2 "Before" layer for the comparison toggle.
 *
 * Shows the user's source photo at its natural aspect ratio inside the
 * same outer budget allocated to the framed piece. Uses a fitted
 * container so the photo is never cropped — the whole point of a
 * before/after is to honestly show what they uploaded. A soft
 * preset-tinted shadow + thin hairline ring keep it grounded so the
 * fade transition reads as "lifting the frame off" rather than a UI
 * state swap. A tiny "ORIGINAL" caption sits beneath the photo to give
 * the moment a quiet editorial label.
 *
 * Extracted from /app/frontend/app/export.tsx during the modular
 * cleanup — pure architecture move, no visual change.
 */
type OriginalPreviewProps = {
  preset: ExportPreset;
  budgetW: number;
  budgetH: number;
  shadow: { color: string; opacity: number; radius: number; offsetY: number };
  photoUri: string;
  photoAspect: number;
};

function OriginalPreview({
  preset,
  budgetW,
  budgetH,
  shadow,
  photoUri,
  photoAspect,
}: OriginalPreviewProps) {
  // Fit the photo's natural aspect inside the budget rect.
  const aspect = photoAspect && photoAspect > 0 ? photoAspect : 1;
  let w = budgetW;
  let h = w / aspect;
  if (h > budgetH) {
    h = budgetH;
    w = h * aspect;
  }
  // ─── Phase F (final tuning) — BEFORE/AFTER perceptual continuity ──
  // P0 FIX FOLLOW-UP. After AFTER mode was switched to exportFillMode
  // (frame outer = full budget) the previous 0.78 inset on BEFORE
  // made the bare photo read ~20% smaller than the framed artwork —
  // the flip felt like the photo magically grew when framed.
  //
  // AFTER (exportFillMode) sizes the framed-art OUTER to the full
  // budget. Inside that, the frame + mat eat roughly 4-8% on each
  // side, so the visible photo content is ~88-92% of the budget.
  //
  // Matching BEFORE's inset to 0.92 puts the bare photo at the same
  // footprint as AFTER's inner artwork. The toggle now feels like
  // "the photo stays put; the frame appears around it" instead of
  // a magical zoom — perceptual continuity restored without giving
  // up the new fill-mode AFTER architecture.
  const inset = 0.92;
  w *= inset;
  h *= inset;

  // Shadow is softer than the framed piece's so the original reads as
  // "uncomposed" — not bad, just less weighty.
  const lightShadow = {
    color: shadow.color,
    opacity: shadow.opacity * 0.55,
    radius: shadow.radius * 0.7,
    offsetY: Math.round(shadow.offsetY * 0.65),
  };

  return (
    <View style={styles.originalCenter}>
      <View
        style={[
          studioShadowFromPreset(lightShadow),
          { width: w, height: h, backgroundColor: preset.canvas },
        ]}
      >
        <Image
          source={{ uri: photoUri }}
          style={{ width: "100%", height: "100%" }}
          resizeMode="cover"
        />
        {/* Hairline ring — gives the bare photo a quiet "print on paper"
            edge so it doesn't look like it's floating in the canvas. */}
        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFillObject,
            { borderWidth: StyleSheet.hairlineWidth, borderColor: preset.ink.border },
          ]}
        />
      </View>
      <Text style={[styles.originalCaption, { color: preset.ink.secondary }]}>ORIGINAL</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  originalCenter: {
    alignItems: "center",
    justifyContent: "center",
  },
  originalCaption: {
    marginTop: 12,
    fontFamily: Fonts.bodyMedium,
    fontSize: 9,
    letterSpacing: 2.6,
  },
});

export default memo(OriginalPreview);
