/**
 * TemplateCardFrameOverlay — sprint 2026-07-16-b (outer wrapper)
 * ────────────────────────────────────────────────────────────────
 * Deploys a lightweight Skia moulding overlay on top of each
 * template card thumbnail.
 *
 * Web bootstrap contract:
 *   • `useIsHydrated()` — never render the Skia subtree during
 *     the SSR pass; wait until the client has hydrated. Without
 *     this the static export would try to `Skia.Path.Make()` in
 *     Node, where CanvasKit isn't available.
 *   • `WithSkiaWeb` — deferred lazy() + Suspense boundary. Its
 *     internal Promise awaits `LoadSkiaWeb(opts)` before the
 *     `getComponent()` dynamic import resolves, so by the time
 *     the child renders CanvasKit is ready and
 *     `Skia.Path.Make()` is safe.
 *   • `opts.locateFile` — points CanvasKit at the co-hosted
 *     `/canvaskit.wasm` asset (from `frontend/public/`). Required
 *     so the wasm resolves under the local dev proxy AND
 *     production static builds.
 *
 * Design constraints (user directive 2026-07-16-b):
 *   • Card thumbnail keeps its 6:5 crop and `contentFit="cover"`.
 *   • Overlay renders only the primary procedural moulding ring
 *     (no bevels, no shaders, no shadows) so scrolling a list of
 *     ~30 cards stays smooth.
 *   • Frameless / baked-frame templates opt out (no overlay).
 *   • Fallback while wasm loads = null — the raw room photo
 *     underneath remains visible, never a broken box.
 */
import React, { useMemo } from "react";
import { StyleSheet, View, type ViewStyle } from "react-native";
import { WithSkiaWeb } from "@shopify/react-native-skia/lib/module/web";

import type { MockupTemplate } from "@/src/lib/templatesApi";
import { useIsHydrated } from "@/src/hooks/useIsHydrated";

export interface TemplateCardFrameOverlayProps {
  template: MockupTemplate;
  /** Rendered thumbnail width in px (post layout). */
  cardW: number;
  /** Rendered thumbnail height in px (post layout). */
  cardH: number;
  /** Optional wrapper style override. */
  style?: ViewStyle;
}

const TemplateCardFrameOverlay: React.FC<TemplateCardFrameOverlayProps> = ({
  template,
  cardW,
  cardH,
  style,
}) => {
  const hydrated = useIsHydrated();

  // Opt-out gates — resolved BEFORE the Skia subtree is touched so
  // frameless / baked-frame templates never trigger CanvasKit.
  const shouldRender =
    !template.isFramelessTemplate &&
    !template.hasBakedFrame &&
    Number.isFinite(cardW) &&
    Number.isFinite(cardH) &&
    cardW > 0 &&
    cardH > 0 &&
    Number.isFinite(template.imageWidth) &&
    Number.isFinite(template.imageHeight) &&
    template.imageWidth > 0 &&
    template.imageHeight > 0 &&
    !!template.frameOpening;

  // Stable componentProps — a fresh object per render would tear
  // down + remount the lazy subtree and thrash the CanvasKit
  // surface on every scroll frame.
  const skiaProps = useMemo(
    () => ({ template, cardW, cardH }),
    [template, cardW, cardH],
  );

  const skiaGetComponent = useMemo(
    () => () => import("./TemplateCardFrameOverlay.skia"),
    [],
  );

  // Point CanvasKit at the co-hosted /canvaskit.wasm asset so the
  // dev preview / prod build both bootstrap correctly. Matches the
  // primary `TemplatedFramedPhoto` bootstrap. Without this the
  // dynamic import can resolve BEFORE wasm is ready, which crashes
  // the child at first `Skia.Path.Make()` call.
  const skiaOpts = useMemo(
    () => ({
      locateFile: (file: string) =>
        file.endsWith(".wasm") ? `/${file}` : file,
    }),
    [],
  );

  if (!shouldRender || !hydrated) return null;

  return (
    <View
      style={[StyleSheet.absoluteFillObject, style]}
      pointerEvents="none"
      testID={`template-card-frame-${template.id}`}
    >
      <WithSkiaWeb
        getComponent={skiaGetComponent}
        componentProps={skiaProps}
        opts={skiaOpts}
        fallback={null}
      />
    </View>
  );
};

export default React.memo(TemplateCardFrameOverlay);
