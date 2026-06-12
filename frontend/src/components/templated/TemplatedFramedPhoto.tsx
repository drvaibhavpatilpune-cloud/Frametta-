/**
 * Phase 1 — Premium Mockup Studio renderer (templated-canvas-v1).
 *
 * Wraps the Skia-rendered canvas (in SkiaTemplateCanvas.tsx) with the
 * geometry / scale-to-fit / auto-matting business logic. On web the
 * Skia subtree is mounted via `WithSkiaWeb` so CanvasKit (wasm) is
 * loaded before any `Skia.PictureRecorder()` call. On native the
 * subtree is imported directly — `WithSkiaWeb` only delays mounting
 * by a microtask on native.
 *
 * Why split the file?
 *   The `@shopify/react-native-skia` runtime registers a Reanimated
 *   worklet (`drawOnscreen`) inside `sksg/Container.web.js` at the
 *   moment its top-level module is evaluated. If we import the
 *   runtime statically at the top of THIS file, that worklet runs
 *   before CanvasKit is loaded on web, crashing with:
 *     "Cannot read properties of undefined (reading 'PictureRecorder')"
 *   `WithSkiaWeb` defers the whole subtree via `lazy(import())`, so
 *   the Skia module isn't evaluated until CanvasKit is ready.
 */
import React, { useMemo } from "react";
import {
  View,
  Text,
  StyleSheet,
  ActivityIndicator,
  Platform,
} from "react-native";
import { WithSkiaWeb } from "@shopify/react-native-skia/lib/module/web";

import type { MockupTemplate } from "@/src/lib/templatesApi";
import { resolveMatColor } from "@/src/lib/templatesApi";

export type TemplatedFramedPhotoProps = {
  template: MockupTemplate;
  /** Local URI / remote URL / data URI of the user's artwork. */
  artworkUri: string | null;
  /** Aspect ratio (width / height) of the source artwork. */
  artworkAspect?: number | null;
  /** Width in pt the canvas should render at. Defaults to 320. */
  displayWidth?: number;
  /**
   * Fraction of the frame opening occupied by the artwork after
   * auto-matting. 1.0 = artwork fills the opening edge-to-edge (no
   * mat). The default leaves a small breathing margin so the warp
   * never reveals a hard edge artefact when the user's aspect ratio
   * matches the opening exactly.
   */
  artworkInsetFraction?: number;
  /** Optional test id for testing-agent automation. */
  testID?: string;
};

const DEFAULT_ARTWORK_INSET = 0.0;
// (kept for backward-compat with callers that still pass these props;
// their values are intentionally ignored now that we snap the artwork
// edge-to-edge — see comment in artworkLayout below.)

export default function TemplatedFramedPhoto(
  props: TemplatedFramedPhotoProps,
) {
  const {
    template,
    artworkUri,
    artworkAspect,
    displayWidth = 320,
    artworkInsetFraction = DEFAULT_ARTWORK_INSET,
    testID,
  } = props;

  // ----- canvas geometry -----
  const ratio = template.imageHeight / template.imageWidth;
  const canvasW = displayWidth;
  const canvasH = displayWidth * ratio;
  // pixel-space → display-space scale
  const scale = canvasW / template.imageWidth;

  // ----- frame-opening quad in DISPLAY coords -----
  const destQuad = useMemo(() => {
    const fo = template.frameOpening;
    return {
      tl: [fo.topLeft[0] * scale, fo.topLeft[1] * scale] as const,
      tr: [fo.topRight[0] * scale, fo.topRight[1] * scale] as const,
      br: [fo.bottomRight[0] * scale, fo.bottomRight[1] * scale] as const,
      bl: [fo.bottomLeft[0] * scale, fo.bottomLeft[1] * scale] as const,
    };
  }, [template.frameOpening, scale]);

  // ----- opening bounding box (used as the source rect we warp) -----
  const openingBox = useMemo(() => {
    const xs = [destQuad.tl[0], destQuad.tr[0], destQuad.br[0], destQuad.bl[0]];
    const ys = [destQuad.tl[1], destQuad.tr[1], destQuad.br[1], destQuad.bl[1]];
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    return { w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY) };
  }, [destQuad]);

  // ----- artwork rect: edge-to-edge fill of the warped opening -----
  //
  // POLICY CHANGE (per user directive 2026-06-12-b):
  //   Previous: scale-to-fit (preserve artwork aspect ratio, fill any
  //   gap with auto-mat colour). This produced visible mat bands
  //   above/below portrait artwork in landscape openings (and vice
  //   versa) — read by the user as "white bands inside the frame".
  //   New: the artwork rectangle is identical to the opening rectangle.
  //   When the Group's 4-point homography is applied, the artwork
  //   warps corner-for-corner onto the destination quad, filling the
  //   painted frame opening edge-to-edge with ZERO mat margins.
  //
  //   The auto-mat is kept as the EMPTY-STATE backdrop only — it's
  //   rendered first, then the artwork (when present) draws on top of
  //   it and completely covers it. So the user still sees the warm
  //   cream mat before picking artwork, but once an image is loaded
  //   the mat is fully occluded.
  //
  //   Trade-off acknowledged: artwork whose aspect ratio doesn't
  //   match the opening will be non-uniformly stretched. This is the
  //   explicit ask — pixel-perfect frame fill > artwork aspect
  //   fidelity.
  const artworkLayout = useMemo(() => {
    void artworkInsetFraction; // (legacy param; no longer used)
    void artworkAspect;        // (artwork aspect intentionally ignored)
    const rect = { x: 0, y: 0, w: openingBox.w, h: openingBox.h };
    return { matRect: rect, artRect: rect };
  }, [openingBox.w, openingBox.h, artworkInsetFraction, artworkAspect]);

  const matColor = resolveMatColor(template);

  const skiaProps = useMemo(
    () => ({
      templateImageUrl: template.imageUrl,
      artworkUri,
      canvasW,
      canvasH,
      destQuad,
      openingW: openingBox.w,
      openingH: openingBox.h,
      matRect: artworkLayout.matRect,
      artRect: artworkLayout.artRect,
      matColor,
    }),
    [
      template.imageUrl,
      artworkUri,
      canvasW,
      canvasH,
      destQuad,
      openingBox.w,
      openingBox.h,
      artworkLayout.matRect,
      artworkLayout.artRect,
      matColor,
    ],
  );

  const fallback = (
    <View style={[styles.wrap, { width: canvasW, height: canvasH }]}>
      <View style={styles.overlay} pointerEvents="none">
        <ActivityIndicator color="#F2EAD6" />
        <Text style={styles.overlayTxt}>
          {Platform.OS === "web" ? "Initialising renderer…" : "Loading…"}
        </Text>
      </View>
    </View>
  );

  return (
    <View
      style={[styles.wrap, { width: canvasW, height: canvasH }]}
      testID={testID}
      pointerEvents="none"
    >
      <WithSkiaWeb
        // Dynamic import so the Skia runtime module is only evaluated
        // AFTER CanvasKit (wasm) has finished initialising. On native,
        // WithSkiaWeb is effectively a no-op Suspense boundary.
        getComponent={() => import("./SkiaTemplateCanvas")}
        // Tell CanvasKit where to find its wasm bundle. We host a copy
        // at /canvaskit.wasm (from /app/frontend/public/) so the dev
        // preview works offline; if Expo's static handler ever misses
        // the file, fall through to the public unpkg CDN. The opts
        // are no-ops on native.
        opts={{
          locateFile: (file: string) => {
            if (file.endsWith(".wasm")) {
              // Same-origin first; CanvasKit will surface its own fetch
              // errors which our `WithSkiaWeb` Suspense fallback shows.
              return `/${file}`;
            }
            return file;
          },
        }}
        fallback={fallback}
        componentProps={skiaProps}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    backgroundColor: "#0a0a0c",
    borderRadius: 4,
    overflow: "hidden",
    alignSelf: "center",
  },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  overlayTxt: {
    color: "#F2EAD6",
    fontSize: 12,
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },
});
