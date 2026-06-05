/**
 * FramedPhotoNinePatch — asset-based rendering path for the FramedPhoto
 * pipeline. Used when a frame's `renderEngine === "ninePatch"`.
 *
 * Reuses:
 *   • computeFramedLayout — same layout math as procedural (the photo +
 *     mat composition is identical; only the frame "skin" differs).
 *   • ArtworkRenderer — paints the photo + mat inside the inner window.
 *
 * Skips:
 *   • ProfileCues / MaterialOverlay / depth-shadow stack — the PNG
 *     asset already bakes those into the frame texture.
 *   • The animated cross-fade tree — texture transitions cross-fade
 *     differently (we use a stacked-image dissolve in a later pass).
 *
 * The center cell is the transparent inner window of the 9-slice; we
 * render the mat + photo INSIDE that cell so the artwork sits visually
 * behind the frame asset's bevel / glass / mat.
 *
 * Schema contract on `frame.renderConfig`:
 *   assetWidth   — PNG width in pixels
 *   assetHeight  — PNG height in pixels
 *   borderInset  — uniform number OR { top, right, bottom, left }
 *                  pixels of fixed border in the PNG
 *   (optional)   matInsetPx — additional mat thickness rendered inside
 *                             the inner window (px at 1× container).
 *                             When > 0, the mat colour is sourced from
 *                             frame.matColor / matColor prop, same as
 *                             the procedural path.
 *
 * No PNG assets ship with the app yet. This file is the receiving
 * wire so the moment a manifest entry switches engine + asset is
 * dropped, the renderer activates without further code touches.
 */
import React, { useMemo } from "react";
import { View, StyleSheet } from "react-native";
import { Shadows } from "@/src/lib/theme";
import type { FrameOption } from "@/src/lib/api";
import {
  computeFramedLayout,
  type FramedLayoutInput,
} from "@/src/lib/framedPhotoLayout";
import ArtworkRenderer from "@/src/components/framed/ArtworkRenderer";
import FrameNinePatch, {
  ninePatchAssetUrl,
  type NineSliceInset,
} from "@/src/components/framed/FrameNinePatch";

export type FramedPhotoNinePatchProps = {
  photoUri: string | null;
  frame: FrameOption;
  containerWidth: number;
  containerHeight?: number;
  aspect: number;
  matWidth?: number;
  matColor?: string;
  frameWidth?: number;
  showShadow?: boolean;
  showGlassReflection?: boolean;
  photoAspect?: number;
  photoLockedLayout?: boolean;
  exportFillMode?: boolean;
  printDimensions?: { width: number; height: number };
};

export default function FramedPhotoNinePatch(props: FramedPhotoNinePatchProps) {
  const {
    photoUri,
    frame,
    containerWidth,
    containerHeight,
    aspect,
    matWidth,
    matColor,
    frameWidth,
    showShadow = true,
    showGlassReflection = true,
    photoAspect,
    photoLockedLayout = false,
    exportFillMode = false,
    printDimensions,
  } = props;

  // ─── LAYOUT — reuse the same math as the procedural path so a
  // frame swap between procedural ↔ ninePatch keeps the photo
  // window at the same on-screen size.
  const layout = useMemo(() => {
    const input: FramedLayoutInput = {
      containerWidth,
      containerHeight,
      aspect,
      frame,
      matWidth,
      matColor,
      frameWidth,
      photoAspect,
      photoLockedLayout,
      exportFillMode,
      printDimensions,
    };
    return computeFramedLayout(input);
  }, [
    containerWidth,
    containerHeight,
    aspect,
    frame,
    matWidth,
    matColor,
    frameWidth,
    photoAspect,
    photoLockedLayout,
    exportFillMode,
    printDimensions,
  ]);

  const { outerW, outerH, photoW, photoH, fw, mwH, mwV, resolvedMatColor } = layout;
  const hasMat = mwH > 0 || mwV > 0;

  // ─── ASSET RESOLUTION ──────────────────────────────────────────────
  const config = (frame as any).renderConfig ?? {};
  const assetWidth: number = Number(config.assetWidth) || 512;
  const assetHeight: number = Number(config.assetHeight) || 512;
  const rawInset = config.borderInset;
  const inset: number | NineSliceInset = useMemo(() => {
    if (rawInset == null) return Math.max(16, fw); // sensible default = procedural fw
    if (typeof rawInset === "number") return rawInset;
    return {
      top: Number(rawInset.top) || 0,
      right: Number(rawInset.right) || 0,
      bottom: Number(rawInset.bottom) || 0,
      left: Number(rawInset.left) || 0,
    };
  }, [rawInset, fw]);

  const assetUrl = useMemo(
    () => (config.assetUrl as string | undefined) ?? ninePatchAssetUrl(frame.id),
    [config.assetUrl, frame.id],
  );

  const resolvedMatColorForArtwork = matColor ?? frame.matColor ?? "#F4EFE6";
  const outerShadowStyle = showShadow ? Shadows.artwork : undefined;

  // ─── COMPOSITION ──────────────────────────────────────────────────
  // The PNG asset paints the frame skin (with its own baked bevel /
  // shadow). Inside the transparent inner window, we paint:
  //   1. Mat background (when hasMat) — flat colour fill
  //   2. ArtworkRenderer — photo + optional glass reflection
  // The artwork sits at the centre of the inner cell, padded by the
  // computed mat thickness so the geometry matches the procedural path.

  return (
    <View
      style={[
        { width: outerW, height: outerH, alignItems: "center", justifyContent: "center" },
        outerShadowStyle,
      ]}
      testID={`framed-photo-ninepatch-${frame.id}`}
    >
      <FrameNinePatch
        source={assetUrl}
        sourceWidth={assetWidth}
        sourceHeight={assetHeight}
        inset={inset}
        width={outerW}
        height={outerH}
      >
        <View
          style={[
            styles.innerMat,
            {
              backgroundColor: hasMat ? resolvedMatColor : "transparent",
              paddingHorizontal: mwH,
              paddingVertical: mwV,
            },
          ]}
        >
          <ArtworkRenderer
            animate={false}
            photoUri={photoUri}
            photoW={photoW}
            photoH={photoH}
            photoBoxAnimStyle={undefined as any}
            exportFillMode={exportFillMode}
            resolvedMatColor={resolvedMatColorForArtwork}
            photoTransformStyle={undefined as any}
            showGlassReflection={showGlassReflection}
            hasMat={hasMat}
            matInnerShadowAnimStyle={undefined as any}
          />
        </View>
      </FrameNinePatch>
    </View>
  );
}

const styles = StyleSheet.create({
  innerMat: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
});
