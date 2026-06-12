/**
 * Phase 1 \u2014 Skia render leaf for the Templated Mockup Studio.
 *
 * This file is the ONLY surface that statically imports the
 * `@shopify/react-native-skia` runtime, so the web build can defer
 * its evaluation behind `WithSkiaWeb` until CanvasKit (wasm) has
 * finished initialising. Without that gate, Skia's
 * `sksg/Container.web.js` triggers `Skia.PictureRecorder()` on mount,
 * which crashes because `global.CanvasKit` is still undefined.
 *
 * Public API: identical render shape to TemplatedFramedPhoto.tsx \u2014
 * the parent owns geometry / matting maths and feeds us pre-computed
 * destination quad + source rect.
 */
import React, { useMemo } from "react";
import {
  Canvas,
  Image as SkiaImage,
  Group,
  Rect,
  Skia,
  useImage,
} from "@shopify/react-native-skia";

import { quadToQuad, toSkiaMatrix } from "./homography";

export type SkiaTemplateCanvasProps = {
  templateImageUrl: string;
  artworkUri: string | null;
  canvasW: number;
  canvasH: number;
  // Frame-opening quad in DISPLAY coords (clockwise: TL, TR, BR, BL).
  destQuad: {
    tl: readonly [number, number];
    tr: readonly [number, number];
    br: readonly [number, number];
    bl: readonly [number, number];
  };
  openingW: number;
  openingH: number;
  // Layout of the mat fill + artwork rect inside the source-space.
  matRect: { x: number; y: number; w: number; h: number };
  artRect: { x: number; y: number; w: number; h: number };
  matColor: string;
};

export default function SkiaTemplateCanvas(props: SkiaTemplateCanvasProps) {
  const {
    templateImageUrl,
    artworkUri,
    canvasW,
    canvasH,
    destQuad,
    openingW,
    openingH,
    matRect,
    artRect,
    matColor,
  } = props;

  // Images load asynchronously via Skia's native decoder.
  const templateImage = useImage(templateImageUrl);
  const artworkImage = useImage(artworkUri || undefined);

  const skiaMatrix = useMemo(() => {
    const H = quadToQuad(openingW, openingH, destQuad);
    return Skia.Matrix(toSkiaMatrix(H));
  }, [openingW, openingH, destQuad]);

  return (
    <Canvas style={{ width: canvasW, height: canvasH }}>
      {templateImage ? (
        <SkiaImage
          image={templateImage}
          x={0}
          y={0}
          width={canvasW}
          height={canvasH}
          fit="cover"
        />
      ) : null}
      <Group matrix={skiaMatrix}>
        <Rect
          x={matRect.x}
          y={matRect.y}
          width={matRect.w}
          height={matRect.h}
          color={matColor}
        />
        {artworkImage ? (
          <SkiaImage
            image={artworkImage}
            x={artRect.x}
            y={artRect.y}
            width={artRect.w}
            height={artRect.h}
            fit="fill"
          />
        ) : null}
      </Group>
    </Canvas>
  );
}
