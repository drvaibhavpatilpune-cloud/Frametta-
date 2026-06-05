/**
 * FrameNinePatch — cross-platform 9-slice frame renderer.
 *
 * Renders a single PNG frame asset (transparent inner window) at any
 * target size by slicing it into 9 cells:
 *
 *   ┌──┬──────────┬──┐
 *   │ A│    B     │ C│        A, C, G, I — fixed-size corners
 *   ├──┼──────────┼──┤        B           — stretched top edge
 *   │ D│    E     │ F│        D, F        — stretched side edges
 *   ├──┼──────────┼──┤        E           — transparent inner window
 *   │ G│    H     │ I│        H           — stretched bottom edge
 *   └──┴──────────┴──┘
 *
 * Implemented with pure React Native primitives (no native module)
 * by composing 8 <Image> tiles around the transparent center. Each
 * tile uses `transform: { scale }` derived from the source-vs-target
 * ratio, so the corner pixels never stretch and the edge pixels only
 * stretch along their long axis.
 *
 * For a target render size (W × H) and source size (sW × sH) with
 * an `inset` { top, right, bottom, left }, the four corners are
 * painted at their natural size; the four edges are painted via a
 * single full-asset <Image> rendered behind a clipping <View> of the
 * edge cell — `resizeMode="stretch"` produces a uniform edge stretch.
 *
 * No assets ship with the app yet. The pipeline is wired so that
 * the first time a manifest entry sets `renderEngine: "ninePatch"`
 * with a present `assets/<id>/frame.png`, FramedPhoto switches
 * automatically.
 */
import React from "react";
import { View, Image, StyleSheet, Platform } from "react-native";

export type NineSliceInset = {
  top: number;
  right: number;
  bottom: number;
  left: number;
};

export type NinePatchProps = {
  /** Public URL of the PNG asset (transparent inner window). */
  source: string;
  /** Source asset pixel dimensions. Drives the stretch math. */
  sourceWidth: number;
  sourceHeight: number;
  /** Pixels of fixed border in the source PNG. Pass a number for a
   *  uniform inset, or an object for per-edge control. */
  inset: number | NineSliceInset;
  /** Final render width × height of the frame box. The inner window
   *  exposes the artwork through the transparent center cell. */
  width: number;
  height: number;
  /** Optional outer drop shadow handled by the parent container. */
  style?: any;
  /** Optional children — rendered inside the inner window (the
   *  artwork + mat composition). */
  children?: React.ReactNode;
  /** Optional test ID for snapshot / unit tests. */
  testID?: string;
};

function normalizeInset(inset: number | NineSliceInset): NineSliceInset {
  if (typeof inset === "number") {
    return { top: inset, right: inset, bottom: inset, left: inset };
  }
  return inset;
}

/**
 * Render the frame asset clipped to one edge / corner. We use a fixed-
 * size <View> with `overflow: hidden` containing the full-size asset,
 * shifted with `style.transform` so the desired slice lands at (0, 0).
 *
 * For corners we paint the source at its natural size (no stretch).
 * For edges we paint the source stretched along the edge's long axis
 * via per-edge width/height overrides.
 */
function Slice({
  source,
  srcW,
  srcH,
  cellW,
  cellH,
  offsetX,
  offsetY,
  stretchW,
  stretchH,
}: {
  source: string;
  srcW: number;
  srcH: number;
  cellW: number;
  cellH: number;
  /** Pixel offset from the asset's top-left where this slice begins. */
  offsetX: number;
  offsetY: number;
  /** Output stretched dimensions for the underlying full-asset image
   *  so that the visible slice fills the cell at the desired scale. */
  stretchW: number;
  stretchH: number;
}) {
  return (
    <View
      style={{
        width: cellW,
        height: cellH,
        overflow: "hidden",
      }}
    >
      <Image
        source={{ uri: source }}
        // Stretching the full asset to (stretchW, stretchH) and then
        // shifting it by (-offsetX, -offsetY) is equivalent to painting
        // only the slice we want at (0, 0). resizeMode="stretch" is
        // required so the image isn't letter-boxed inside its box.
        style={{
          width: stretchW,
          height: stretchH,
          marginLeft: -offsetX,
          marginTop: -offsetY,
        }}
        resizeMode="stretch"
        // Web: fadeDuration shipped by react-native-web is animated by
        // default; disabling avoids a transient mismatch between tile
        // alpha layers during the cross-fade window.
        fadeDuration={0}
      />
    </View>
  );
}

export default function FrameNinePatch({
  source,
  sourceWidth,
  sourceHeight,
  inset,
  width,
  height,
  style,
  children,
  testID,
}: NinePatchProps) {
  const ins = normalizeInset(inset);

  // Edge cell sizes (output px).
  const edgeTopH = ins.top;
  const edgeRightW = ins.right;
  const edgeBottomH = ins.bottom;
  const edgeLeftW = ins.left;
  const innerW = Math.max(0, width - edgeLeftW - edgeRightW);
  const innerH = Math.max(0, height - edgeTopH - edgeBottomH);

  // Source-edge cell sizes (px in the asset).
  const sInnerW = Math.max(1, sourceWidth - ins.left - ins.right);
  const sInnerH = Math.max(1, sourceHeight - ins.top - ins.bottom);

  // Stretch ratios so the visible edge / corner lands at the right scale.
  //   • Corners: paint the asset at natural source size (no stretch).
  //   • Top/bottom edges: stretch horizontally to fit innerW; height = ins.top/bottom.
  //   • Left/right edges: stretch vertically to fit innerH; width = ins.left/right.
  // The output `stretchW` / `stretchH` are the dimensions the FULL asset
  // is painted to, then `marginLeft/marginTop` clips it to the slice.

  // Top edge: scale the asset horizontally so its inner zone width equals innerW.
  const topStretchW =
    ins.left + innerW + ins.right; // = width
  const topStretchH = sourceHeight; // unscaled vertically
  // Bottom edge: same horizontal stretch, full vertical.
  const bottomStretchW = topStretchW;
  const bottomStretchH = topStretchH;
  // Left edge: scale the asset vertically so its inner zone height equals innerH.
  const leftStretchW = sourceWidth;
  const leftStretchH = ins.top + innerH + ins.bottom; // = height
  // Right edge: same vertical stretch, full horizontal.
  const rightStretchW = leftStretchW;
  const rightStretchH = leftStretchH;

  return (
    <View
      style={[{ width, height }, styles.root, style]}
      testID={testID ?? "frame-ninepatch"}
      // pointerEvents passes through so editor gesture handlers below
      // continue to receive touches on the photo.
      pointerEvents="box-none"
    >
      {/* TOP ROW — corner / edge / corner */}
      <View style={styles.row}>
        <Slice
          source={source}
          srcW={sourceWidth}
          srcH={sourceHeight}
          cellW={edgeLeftW}
          cellH={edgeTopH}
          offsetX={0}
          offsetY={0}
          stretchW={sourceWidth}
          stretchH={sourceHeight}
        />
        <Slice
          source={source}
          srcW={sourceWidth}
          srcH={sourceHeight}
          cellW={innerW}
          cellH={edgeTopH}
          offsetX={ins.left}
          offsetY={0}
          stretchW={topStretchW}
          stretchH={topStretchH}
        />
        <Slice
          source={source}
          srcW={sourceWidth}
          srcH={sourceHeight}
          cellW={edgeRightW}
          cellH={edgeTopH}
          offsetX={sourceWidth - ins.right}
          offsetY={0}
          stretchW={sourceWidth}
          stretchH={sourceHeight}
        />
      </View>

      {/* MIDDLE ROW — left edge / TRANSPARENT INNER / right edge */}
      <View style={styles.row}>
        <Slice
          source={source}
          srcW={sourceWidth}
          srcH={sourceHeight}
          cellW={edgeLeftW}
          cellH={innerH}
          offsetX={0}
          offsetY={ins.top}
          stretchW={leftStretchW}
          stretchH={leftStretchH}
        />
        <View
          style={{ width: innerW, height: innerH }}
          testID={`${testID ?? "frame-ninepatch"}-inner`}
          pointerEvents="auto"
        >
          {children}
        </View>
        <Slice
          source={source}
          srcW={sourceWidth}
          srcH={sourceHeight}
          cellW={edgeRightW}
          cellH={innerH}
          offsetX={sourceWidth - ins.right}
          offsetY={ins.top}
          stretchW={rightStretchW}
          stretchH={rightStretchH}
        />
      </View>

      {/* BOTTOM ROW — corner / edge / corner */}
      <View style={styles.row}>
        <Slice
          source={source}
          srcW={sourceWidth}
          srcH={sourceHeight}
          cellW={edgeLeftW}
          cellH={edgeBottomH}
          offsetX={0}
          offsetY={sourceHeight - ins.bottom}
          stretchW={sourceWidth}
          stretchH={sourceHeight}
        />
        <Slice
          source={source}
          srcW={sourceWidth}
          srcH={sourceHeight}
          cellW={innerW}
          cellH={edgeBottomH}
          offsetX={ins.left}
          offsetY={sourceHeight - ins.bottom}
          stretchW={bottomStretchW}
          stretchH={bottomStretchH}
        />
        <Slice
          source={source}
          srcW={sourceWidth}
          srcH={sourceHeight}
          cellW={edgeRightW}
          cellH={edgeBottomH}
          offsetX={sourceWidth - ins.right}
          offsetY={sourceHeight - ins.bottom}
          stretchW={sourceWidth}
          stretchH={sourceHeight}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    // Web needs an explicit display to honour row layout when nested in
    // a flex parent that didn't set flexDirection.
    ...Platform.select({
      web: { display: "flex" as any, flexDirection: "column" } as any,
      default: { flexDirection: "column" } as any,
    }),
  },
  row: { flexDirection: "row" },
});

/**
 * Helper — build the public asset URL for a frame's ninePatch PNG.
 * Backend-served route handles path-traversal validation.
 */
export function ninePatchAssetUrl(frameId: string, filename = "frame.png"): string {
  const base = process.env.EXPO_PUBLIC_BACKEND_URL ?? "";
  return `${base}/api/frames/assets/${encodeURIComponent(frameId)}/${encodeURIComponent(filename)}`;
}
