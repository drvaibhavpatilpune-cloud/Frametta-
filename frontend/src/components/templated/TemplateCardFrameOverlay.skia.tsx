/**
 * TemplateCardFrameOverlay.skia — sprint 2026-07-16-b (inner)
 * ────────────────────────────────────────────────────────────────
 * The Skia-consuming subtree of `TemplateCardFrameOverlay`. Kept
 * as a separate module so the outer wrapper can lazy-import it
 * via `WithSkiaWeb` on the web target — CanvasKit (wasm) must
 * finish initialising before any `Skia.Path.Make()` calls run.
 *
 * On native this module is imported directly (no WithSkiaWeb
 * suspense boundary needed).
 */
import React, { useMemo } from "react";
import { StyleSheet, View } from "react-native";
import { Canvas, Path, Skia } from "@shopify/react-native-skia";

import type { MockupTemplate } from "@/src/lib/templatesApi";
import { expandQuad } from "./homography";

const CARD_MOULDING_WIDTH_SRC_PX = 34;
const CARD_MOULDING_FILL = "#2c1e15";
const CARD_MOULDING_INNER_STROKE = "rgba(255,255,255,0.14)";

export interface TemplateCardFrameOverlaySkiaProps {
  template: MockupTemplate;
  cardW: number;
  cardH: number;
}

const TemplateCardFrameOverlaySkia: React.FC<TemplateCardFrameOverlaySkiaProps> = ({
  template,
  cardW,
  cardH,
}) => {
  const paths = useMemo(() => {
    const { imageWidth: srcW, imageHeight: srcH, frameOpening } = template;
    if (
      !srcW ||
      !srcH ||
      !cardW ||
      !cardH ||
      !frameOpening ||
      !Skia?.Path
    ) {
      return null;
    }

    // Cover-fit transform: reproduce `contentFit="cover"` on the
    // <Image> layer so the moulding lands on the SAME visible
    // portion of the room photo that the card is showing.
    const scale = Math.max(cardW / srcW, cardH / srcH);
    const scaledSrcW = srcW * scale;
    const scaledSrcH = srcH * scale;
    const offsetX = (cardW - scaledSrcW) / 2;
    const offsetY = (cardH - scaledSrcH) / 2;

    const proj = (p: readonly [number, number]): [number, number] => [
      p[0] * scale + offsetX,
      p[1] * scale + offsetY,
    ];

    const innerQuad = {
      tl: proj(frameOpening.topLeft),
      tr: proj(frameOpening.topRight),
      br: proj(frameOpening.bottomRight),
      bl: proj(frameOpening.bottomLeft),
    } as const;

    const allFinite = [
      ...innerQuad.tl,
      ...innerQuad.tr,
      ...innerQuad.br,
      ...innerQuad.bl,
    ].every(Number.isFinite);
    if (!allFinite) return null;

    const mouldingCardPx = Math.max(2, CARD_MOULDING_WIDTH_SRC_PX * scale);
    const outerQuad = expandQuad(
      {
        tl: [innerQuad.tl[0], innerQuad.tl[1]],
        tr: [innerQuad.tr[0], innerQuad.tr[1]],
        br: [innerQuad.br[0], innerQuad.br[1]],
        bl: [innerQuad.bl[0], innerQuad.bl[1]],
      },
      mouldingCardPx,
    );

    // Moulding ring — flat EvenOdd fill between outer + inner
    // quads. No shaders, no bevels, no shadows. Scroll-cheap.
    const ring = Skia.Path.Make();
    ring.setFillType(1); // EvenOdd
    ring.moveTo(outerQuad.tl[0], outerQuad.tl[1]);
    ring.lineTo(outerQuad.tr[0], outerQuad.tr[1]);
    ring.lineTo(outerQuad.br[0], outerQuad.br[1]);
    ring.lineTo(outerQuad.bl[0], outerQuad.bl[1]);
    ring.close();
    ring.moveTo(innerQuad.tl[0], innerQuad.tl[1]);
    ring.lineTo(innerQuad.tr[0], innerQuad.tr[1]);
    ring.lineTo(innerQuad.br[0], innerQuad.br[1]);
    ring.lineTo(innerQuad.bl[0], innerQuad.bl[1]);
    ring.close();

    const inner = Skia.Path.Make();
    inner.moveTo(innerQuad.tl[0], innerQuad.tl[1]);
    inner.lineTo(innerQuad.tr[0], innerQuad.tr[1]);
    inner.lineTo(innerQuad.br[0], innerQuad.br[1]);
    inner.lineTo(innerQuad.bl[0], innerQuad.bl[1]);
    inner.close();

    return { ring, inner };
  }, [template, cardW, cardH]);

  if (!paths) return null;

  return (
    <View style={StyleSheet.absoluteFillObject} pointerEvents="none">
      <Canvas style={{ width: cardW, height: cardH }}>
        <Path path={paths.ring} color={CARD_MOULDING_FILL} style="fill" />
        <Path
          path={paths.inner}
          color={CARD_MOULDING_INNER_STROKE}
          style="stroke"
          strokeWidth={1}
        />
      </Canvas>
    </View>
  );
};

export default React.memo(TemplateCardFrameOverlaySkia);
