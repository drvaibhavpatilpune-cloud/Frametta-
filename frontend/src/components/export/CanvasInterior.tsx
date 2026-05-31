import React, { memo } from "react";
import { View, StyleSheet } from "react-native";

import FramedPhoto, { DEFAULT_PHOTO_TRANSFORM } from "@/src/components/FramedPhoto";
import type { ExportPreset } from "@/src/lib/exportPresets";
import type { ExportSnapshot } from "@/src/lib/exportBus";
import { studioShadowFromPreset } from "./shadow";
import InventoryCard from "./InventoryCard";
import SideMetadata from "./SideMetadata";
import {
  computeDiptychLayout,
  type PresentationFormat,
} from "@/src/lib/diptychLayout";
import type { PlacardMetadata } from "@/src/lib/placardMetadata";

/**
 * CanvasInterior — on-screen PREVIEW composition for the export screen.
 *
 * Renders the same layout used both as the calm in-app preview and as
 * the visual referent the user inspects before sharing. The off-screen
 * 1080² capture path uses a DIFFERENT component (ExportCanvas) so this
 * preview stays spacious and gallery-on-wall while the exported file
 * is artwork-dominant.
 *
 * Reads its presentation atmosphere (canvas color, vignette tint,
 * shadow softness, breathing-room budget) from the active ExportPreset
 * so a single mode change re-orchestrates the entire composition.
 *
 * When `withCollectorCard` is true the preview reserves vertical space
 * for an InventoryCard rendered directly below the framed artwork —
 * mirroring the export composition so the user sees exactly what they
 * will share.
 *
 * Extracted from /app/frontend/app/export.tsx during the modular
 * cleanup — pure architecture move, no visual change.
 */
type CanvasInteriorProps = {
  preset: ExportPreset;
  scale: number;
  previewBudgetW: number;
  previewBudgetH: number;
  shadow: { color: string; opacity: number; radius: number; offsetY: number };
  photoUri: string;
  frame: ExportSnapshot["frame"];
  size: ExportSnapshot["size"];
  sizeAspect: number;
  matWidth: number;
  matColor: string;
  frameWidth: number;
  photoAspect: number;
  withCollectorCard?: boolean;
  /** Phase I-1 — presentation format ("single" | "diptych"). */
  presentationFormat?: PresentationFormat;
  /** P1 — optional editorial metadata for the collector placard. */
  metadata?: PlacardMetadata;
  /** P1 Phase 3 — right-piece editorial metadata for diptych mode.
   *  Ignored when presentationFormat is "single". */
  rightMetadata?: PlacardMetadata;
};

function CanvasInterior({
  preset,
  scale,
  previewBudgetW,
  previewBudgetH,
  shadow,
  photoUri,
  frame,
  size,
  sizeAspect,
  matWidth,
  matColor,
  frameWidth,
  photoAspect,
  withCollectorCard,
  presentationFormat = "single",
  metadata,
  rightMetadata,
}: CanvasInteriorProps) {
  // Vignette base sizes — the soft radial darkening at the canvas
  // corners. Charcoal Studio uses larger, denser vignettes so the
  // soft-dark wall gets a touch of atmospheric depth without ever
  // sliding into "void".
  const vignetteTLSize = (preset.tone === "dark" ? 260 : 220) * scale;
  const vignetteBRSize = (preset.tone === "dark" ? 320 : 280) * scale;

  return (
    <>
      {/* Soft corner vignette — top-left + bottom-right. Adds
          gallery-wall ambience without darkening the canvas as a whole. */}
      <View
        pointerEvents="none"
        style={[
          styles.canvasVignetteBase,
          {
            backgroundColor: preset.vignette,
            top: 0,
            left: 0,
            width: vignetteTLSize,
            height: vignetteTLSize,
            borderRadius: vignetteTLSize,
            opacity: preset.vignetteOpacity * 0.85,
            transform: [
              { translateX: -vignetteTLSize / 2 },
              { translateY: -vignetteTLSize / 2 },
            ],
          },
        ]}
      />
      <View
        pointerEvents="none"
        style={[
          styles.canvasVignetteBase,
          {
            backgroundColor: preset.vignette,
            bottom: 0,
            right: 0,
            width: vignetteBRSize,
            height: vignetteBRSize,
            borderRadius: vignetteBRSize,
            opacity: preset.vignetteOpacity,
            transform: [
              { translateX: vignetteBRSize / 2 },
              { translateY: vignetteBRSize / 2 },
            ],
          },
        ]}
      />

      {/* Soft studio drop shadow + framed artwork. Shadow values are
          the preset's calibrated values pre-scaled for the current DPR
          — so the captured hi-res PNG has the same proportional
          softness as the on-screen preview, not a blurry up-sample.

          When the collector card is on, the artwork + card stack as a
          vertical column so the card sits as the closing line of a
          gallery placard composition. The outer flex centering
          (provided by the parent ViewShot wrapper) keeps the stack
          centered in the canvas.

          E12 — switched from photoLockedLayout → exportFillMode so the
          framed composition (frame + mat + artwork) fills the ENTIRE
          previewBudget rather than the 78% interior allocation
          photoLockedLayout uses. This brings the on-screen preview
          into perfect parity with the off-screen ExportCanvas — the
          user now sees exactly what gets shared, with the framed
          composition visually dominant rather than islanded in
          whitespace. */}
      {/* ─── P0-1 fix (post-F3 audit) ─────────────────────────────────
          Couple the framed outer's aspect to the PHOTO aspect so the
          frame wraps the artwork — not a generic budget rectangle.

          Before the fix, the framed outer was sized to the FULL
          previewBudgetW × previewBudgetH rectangle (which is the 4:5
          social-safe canvas aspect). Any photo whose aspect ≠ 4:5
          produced mat slabs filling the difference between the
          aperture aspect (≈ 4:5) and the photo aspect — a 5:2
          panorama collapsed to a thin horizontal strip with huge
          mat slabs above + below, and a 9:16 ultra-tall portrait
          showed vertical mat slabs left + right.

          The off-screen ExportCanvas already does aspect coupling
          via `getExportComposition` (artworkW = artworkH * sizeAspect).
          This brings the on-screen preview into parity. */}
      {(() => {
        const aspectSafe = photoAspect > 0 ? photoAspect : 1;
        // PREVIEW STABILIZATION (Step 1 — REVISED) — Side-metadata
        // column footprint reduced from 22% → 17% width, gap 3% → 2%.
        // The narrower column gives the framed artwork ~5pt of
        // additional horizontal room which compounds with the
        // canvas's higher minHeight floor to keep the artwork the
        // visual hero on iPhone SE when Collector Card is ON.
        //
        // The off-screen ExportCanvas continues to use the original
        // 22%/3% proportions for share/save renders (handled in
        // `getExportComposition`) so the EXPORTED image still has
        // generous metadata-column breathing room — only the on-
        // screen preview is compressed to keep the artwork dominant.
        const sideLayout = withCollectorCard && presentationFormat !== "diptych";
        const SIDE_CARD_WIDTH_FRAC = 0.17;
        const SIDE_CARD_GAP_FRAC = 0.02;
        const artworkBudgetW = sideLayout
          ? previewBudgetW * (1 - SIDE_CARD_WIDTH_FRAC - SIDE_CARD_GAP_FRAC)
          : previewBudgetW;

        // Fit a photoAspect-shaped rectangle inside the (possibly
        // reduced) artwork budget.
        let frameOuterW = artworkBudgetW;
        let frameOuterH = frameOuterW / aspectSafe;
        if (frameOuterH > previewBudgetH) {
          frameOuterH = previewBudgetH;
          frameOuterW = frameOuterH * aspectSafe;
        }
        return (
          <View
            style={[
              styles.canvasContentStack,
              sideLayout && styles.canvasContentStackRow,
            ]}
          >
            {presentationFormat === "diptych" ? (() => {
              const dx = computeDiptychLayout(
                frameOuterW,
                frameOuterH,
                photoAspect && photoAspect > 0 ? photoAspect : aspectSafe,
              );
              return (
                <View
                  style={[
                    styles.diptychStage,
                    { width: frameOuterW, height: frameOuterH },
                  ]}
                >
                  {dx.pieces.map((p, idx) => (
                    <View
                      key={idx}
                      style={[
                        studioShadowFromPreset(shadow),
                        {
                          position: "absolute",
                          left: p.x,
                          top: p.y,
                          width: p.w,
                          height: p.h,
                        },
                      ]}
                    >
                      <FramedPhoto
                        photoUri={photoUri}
                        frame={frame}
                        containerWidth={p.w}
                        containerHeight={p.h}
                        aspect={sizeAspect}
                        matWidth={matWidth}
                        matColor={matColor}
                        frameWidth={frameWidth}
                        photoTransform={DEFAULT_PHOTO_TRANSFORM}
                        photoAspect={photoAspect}
                        exportFillMode
                        printDimensions={{ width: size.width, height: size.height }}
                        showShadow={false}
                        showGlassReflection={false}
                      />
                    </View>
                  ))}
                </View>
              );
            })() : (
              <View style={[styles.artworkWrap, studioShadowFromPreset(shadow)]}>
                <FramedPhoto
                  photoUri={photoUri}
                  frame={frame}
                  containerWidth={frameOuterW}
                  containerHeight={frameOuterH}
                  aspect={sizeAspect}
                  matWidth={matWidth}
                  matColor={matColor}
                  frameWidth={frameWidth}
                  photoTransform={DEFAULT_PHOTO_TRANSFORM}
                  photoAspect={photoAspect}
                  exportFillMode
                  printDimensions={{ width: size.width, height: size.height }}
                  showShadow={false}
                  showGlassReflection={false}
                />
              </View>
            )}
            {withCollectorCard ? (
              sideLayout ? (
                // E15 — Side-metadata layout. Narrow right column
                // with bottom-aligned museum-label content. Width
                // matches the artwork budget reservation made above,
                // height matches frame outer height so the
                // SideMetadata's `justifyContent:flex-end` lands the
                // last line (dimensions) level with the artwork's
                // bottom edge.
                <View
                  style={[
                    styles.sideMetaWrap,
                    {
                      width: previewBudgetW * SIDE_CARD_WIDTH_FRAC,
                      height: frameOuterH,
                      marginLeft: previewBudgetW * SIDE_CARD_GAP_FRAC,
                    },
                  ]}
                >
                  <SideMetadata
                    preset={preset}
                    frame={frame}
                    size={size}
                    scale={scale * 0.45}
                    metadata={metadata}
                  />
                </View>
              ) : (
                <View style={[styles.previewCardWrap, { width: frameOuterW }]}>
                  {presentationFormat === "diptych" && rightMetadata ? (
                    // P1 Phase 3 — diptych placard pair. Two InventoryCards
                    // side-by-side, each at half-width minus a thin gap.
                    // Visual unity comes from identical typography +
                    // preset.ink palette + matched hairlines, so the pair
                    // reads as ONE exhibition pairing rather than two
                    // unrelated records.
                    <View style={styles.diptychCardRow}>
                      <View style={styles.diptychCardHalf}>
                        <InventoryCard
                          preset={preset}
                          frame={frame}
                          size={size}
                          scale={scale * 0.42}
                          metadata={metadata}
                        />
                      </View>
                      <View style={styles.diptychCardHalf}>
                        <InventoryCard
                          preset={preset}
                          frame={frame}
                          size={size}
                          scale={scale * 0.42}
                          metadata={rightMetadata}
                        />
                      </View>
                    </View>
                  ) : (
                    <InventoryCard
                      preset={preset}
                      frame={frame}
                      size={size}
                      scale={scale * 0.45}
                      metadata={metadata}
                    />
                  )}
                </View>
              )
            ) : null}
          </View>
        );
      })()}
    </>
  );
}

const styles = StyleSheet.create({
  canvasVignetteBase: {
    position: "absolute",
  },
  artworkWrap: {
    alignItems: "center",
    justifyContent: "center",
  },
  canvasContentStack: {
    alignItems: "center",
    justifyContent: "center",
  },
  // E15 — Row layout for the artwork + side-metadata pair. The metadata
  // wrapper is bottom-aligned with the artwork so the last metadata
  // line (dimensions) terminates at the frame's bottom edge — museum
  // wall-label convention.
  canvasContentStackRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "center",
  },
  // E15 — Right-of-artwork museum label column. Width / height /
  // marginLeft are set inline by the parent so the column matches the
  // artwork's vertical extent precisely (so `justifyContent:flex-end`
  // inside SideMetadata pins the last line to the frame's bottom edge).
  sideMetaWrap: {
    alignSelf: "stretch",
    flexDirection: "column",
    justifyContent: "flex-end",
  },
  diptychStage: {
    position: "relative",
    alignItems: "center",
    justifyContent: "center",
  },
  previewCardWrap: {
    marginTop: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  diptychCardRow: {
    flexDirection: "row",
    alignItems: "stretch",
    justifyContent: "center",
    width: "100%",
    gap: 8,
  },
  diptychCardHalf: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
});

export default memo(CanvasInterior);
