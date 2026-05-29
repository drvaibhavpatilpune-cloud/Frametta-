import React, { forwardRef } from "react";
import { View, StyleSheet } from "react-native";
import ViewShot from "react-native-view-shot";

import type { ExportPreset, ShareAspect } from "@/src/lib/exportPresets";
import type { ExportSnapshot } from "@/src/lib/exportBus";
import ExportCanvas from "@/src/components/export/ExportCanvas";
import type { PresentationFormat } from "@/src/lib/diptychLayout";
import type { PlacardMetadata } from "@/src/lib/placardMetadata";

/**
 * OffScreenExportStage — the hi-res off-screen replica used by
 * captureRef to produce the saved/shared PNG.
 *
 * Mounted on idle as soon as the user lands on the export screen with
 * a snapshot ready (F4 eager-warmup), positioned at left=-20000 with
 * opacity=0 so it's invisible but laid out. iOS / Android capture the
 * tree at native device pixel ratio (typically @3×) producing a
 * 3240/4860-px wide PNG without us rendering a 3240-point view (which
 * was the drawViewHierarchyInRect crash root cause — see RCA log).
 *
 * The ViewShot ref is forwarded so the parent's captureExport can
 * snapshot the tree without rewrapping the JSX.
 *
 * Extracted from /app/frontend/app/export.tsx during the export.tsx
 * modular cleanup. Pure architecture move — byte-identical behaviour.
 */
type OffScreenExportStageProps = {
  /** Mount flag. When false the heavy tree is unmounted so it can't
   *  eat memory. F4 keeps this true between captures for instant
   *  Share/Save. */
  mounted: boolean;
  preset: ExportPreset;
  shareDims: { w: number; h: number };
  sizeAspect: number;
  photoUri: string;
  frame: ExportSnapshot["frame"];
  size: ExportSnapshot["size"];
  matWidth: number;
  matColor: string;
  frameWidth: number;
  photoAspect: number;
  withCollectorCard: boolean;
  shareAspect: ShareAspect;
  /** Phase I-1 — presentation format ("single" | "diptych"). */
  presentationFormat?: PresentationFormat;
  /** P1 — optional editorial metadata for the collector placard. */
  metadata?: PlacardMetadata;
  /** P1 Phase 3 — right-piece metadata for diptych mode. */
  rightMetadata?: PlacardMetadata;
};

const OffScreenExportStage = forwardRef<ViewShot, OffScreenExportStageProps>(
  function OffScreenExportStage(
    {
      mounted,
      preset,
      shareDims,
      sizeAspect,
      photoUri,
      frame,
      size,
      matWidth,
      matColor,
      frameWidth,
      photoAspect,
      withCollectorCard,
      shareAspect,
      presentationFormat = "single",
      metadata,
      rightMetadata,
    },
    ref,
  ) {
    if (!mounted) return null;
    return (
      <View
        style={[
          styles.hiResStage,
          { width: shareDims.w, height: shareDims.h },
        ]}
      >
        <ViewShot
          ref={ref}
          options={{ format: "png", quality: 1 }}
          style={{ width: shareDims.w, height: shareDims.h }}
        >
          <ExportCanvas
            preset={preset}
            sizeAspect={sizeAspect}
            photoUri={photoUri}
            frame={frame}
            size={size}
            matWidth={matWidth}
            matColor={matColor}
            frameWidth={frameWidth}
            photoAspect={photoAspect}
            withCollectorCard={withCollectorCard}
            shareAspect={shareAspect}
            presentationFormat={presentationFormat}
            metadata={metadata}
            rightMetadata={rightMetadata}
          />
        </ViewShot>
      </View>
    );
  },
);

const styles = StyleSheet.create({
  hiResStage: {
    position: "absolute",
    left: -20000,
    top: 0,
    opacity: 0,
  },
});

export default OffScreenExportStage;
