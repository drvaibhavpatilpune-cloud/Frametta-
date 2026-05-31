import React, { forwardRef } from "react";
import { View, StyleSheet, Animated } from "react-native";
import ViewShot from "react-native-view-shot";

import type { ExportPreset } from "@/src/lib/exportPresets";
import type { ExportSnapshot } from "@/src/lib/exportBus";
import CanvasInterior from "@/src/components/export/CanvasInterior";
import OriginalPreview from "@/src/components/export/OriginalPreview";
import CompareTogglePill from "@/src/components/export/CompareTogglePill";
import type { PresentationFormat } from "@/src/lib/diptychLayout";
import type { PlacardMetadata } from "@/src/lib/placardMetadata";

/**
 * ExportPreviewStage — the on-screen export preview canvas.
 *
 * Renders two stacked absoluteFill layers inside a single ViewShot:
 *   • AFTER  — the framed presentation (CanvasInterior). Fades OUT to
 *              opacity 0 when the user toggles to Before.
 *   • BEFORE — the original uncropped photo (OriginalPreview),
 *              displayed in the same outer budget so the transition
 *              feels like a respectful "lifting of the frame" rather
 *              than a layout swap. Fades IN to opacity 1.
 *
 * The CompareTogglePill is rendered OUTSIDE the ViewShot (still inside
 * the canvas) so the toggle UI is never captured by the (currently
 * unused) on-screen ViewShot capture path and is irrelevant to the
 * off-screen export pipeline by design.
 *
 * The ViewShot ref is forwarded to the parent so the parent can drive
 * any future on-screen capture flow without re-wrapping the JSX.
 *
 * Extracted from /app/frontend/app/export.tsx during the export.tsx
 * modular cleanup. Pure architecture move — byte-identical rendering.
 */
type ExportPreviewStageProps = {
  preset: ExportPreset;
  canvasW: number;
  canvasH: number;
  composition: {
    previewBudgetW: number;
    previewBudgetH: number;
    shadow: { color: string; opacity: number; radius: number; offsetY: number };
  };
  photoUri: string;
  frame: ExportSnapshot["frame"];
  size: ExportSnapshot["size"];
  sizeAspect: number;
  matWidth: number;
  matColor: string;
  frameWidth: number;
  photoAspect: number;
  withCollectorCard: boolean;
  /** Animated.Value driving the cross-fade. 0 = After visible, 1 = Before visible. */
  compareFade: Animated.Value;
  comparing: boolean;
  /** STABILIZATION PASS — segmented control handlers. Replaces the
   *  previous single `onToggleCompare` which caused the BEFORE/BEFORE
   *  taps to oscillate state and appear identical to the user. */
  onSelectBefore: () => void;
  onSelectAfter: () => void;
  /** Phase I-1 — presentation format ("single" | "diptych"). */
  presentationFormat?: PresentationFormat;
  /** P1 — optional editorial metadata for the collector placard. */
  metadata?: PlacardMetadata;
  /** P1 Phase 3 — right-piece metadata for diptych mode. */
  rightMetadata?: PlacardMetadata;
};

const ExportPreviewStage = forwardRef<ViewShot, ExportPreviewStageProps>(
  function ExportPreviewStage(
    {
      preset,
      canvasW,
      canvasH,
      composition,
      photoUri,
      frame,
      size,
      sizeAspect,
      matWidth,
      matColor,
      frameWidth,
      photoAspect,
      withCollectorCard,
      compareFade,
      comparing,
      onSelectBefore,
      onSelectAfter,
      presentationFormat = "single",
      metadata,
      rightMetadata,
    },
    ref,
  ) {
    return (
      <View
        style={[
          styles.canvas,
          { width: canvasW, height: canvasH, backgroundColor: preset.canvas },
        ]}
      >
        <ViewShot
          ref={ref}
          options={{ format: "png", quality: 1 }}
          style={styles.shot}
        >
          {/* AFTER layer — framed presentation. Fades OUT to 0 when
              the user requests the Before view. absoluteFill so both
              layers occupy identical bounds (no shift during fade). */}
          <Animated.View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFillObject,
              styles.compareLayer,
              {
                opacity: compareFade.interpolate({
                  inputRange: [0, 1],
                  outputRange: [1, 0],
                }),
              },
            ]}
          >
            <CanvasInterior
              preset={preset}
              scale={1}
              previewBudgetW={composition.previewBudgetW}
              previewBudgetH={composition.previewBudgetH}
              shadow={composition.shadow}
              photoUri={photoUri}
              frame={frame}
              size={size}
              sizeAspect={sizeAspect}
              matWidth={matWidth}
              matColor={matColor}
              frameWidth={frameWidth}
              photoAspect={photoAspect}
              withCollectorCard={withCollectorCard}
              presentationFormat={presentationFormat}
              metadata={metadata}
              rightMetadata={rightMetadata}
            />
          </Animated.View>

          {/* BEFORE layer — original uncropped photo at natural aspect,
              displayed within the same outer budget as the framed piece
              so the transition feels like a respectful "lifting of the
              frame" rather than a layout swap. Subtle preset-tinted
              shadow keeps it grounded; small hairline ring + "ORIGINAL"
              caption make clear this is the source file. */}
          <Animated.View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFillObject,
              styles.compareLayer,
              { opacity: compareFade },
            ]}
          >
            <OriginalPreview
              preset={preset}
              budgetW={composition.previewBudgetW}
              budgetH={composition.previewBudgetH}
              shadow={composition.shadow}
              photoUri={photoUri}
              photoAspect={photoAspect}
            />
          </Animated.View>
        </ViewShot>

        {/* Compare toggle pill — quiet two-segment control. Lives in the
            canvas but outside the ViewShot, so it never appears in any
            on-screen capture (and is irrelevant to the off-screen
            export pipeline by design). */}
        <CompareTogglePill
          preset={preset}
          comparing={comparing}
          onSelectBefore={onSelectBefore}
          onSelectAfter={onSelectAfter}
        />
      </View>
    );
  },
);

const styles = StyleSheet.create({
  canvas: {
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
    overflow: "hidden",
  },
  shot: {
    width: "100%",
    height: "100%",
    alignItems: "center",
    justifyContent: "center",
  },
  compareLayer: {
    alignItems: "center",
    justifyContent: "center",
  },
});

export default ExportPreviewStage;
