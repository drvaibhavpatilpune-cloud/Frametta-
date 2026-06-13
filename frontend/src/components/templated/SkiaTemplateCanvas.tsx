/**
 * Phase 1 — Skia render leaf for the Templated Mockup Studio.
 *
 * This file is the ONLY surface that statically imports the
 * `@shopify/react-native-skia` runtime, so the web build can defer
 * its evaluation behind `WithSkiaWeb` until CanvasKit (wasm) has
 * finished initialising.
 *
 * v1.1 — Procedural Realism Pass (per directive 2026-06-12-d):
 *   On top of the base 4-point homography fill we now render three
 *   curated realism layers, each gated behind the destQuad geometry
 *   so they line up perfectly with the painted frame opening.
 *
 *   1) Directional drop shadow (depth perception)
 *      - Ambient: soft 15-blur, ~15% opacity, no offset — global
 *        room-lighting penumbra around the frame edge.
 *      - Contact: tight 5-blur, ~30% opacity, slight (2, 6) downward
 *        offset — physically grounds the frame against the wall.
 *      The shadow caster is the destQuad path filled black; the
 *      warped artwork is drawn ON TOP so the path's interior is
 *      occluded, leaving only the shadow visible on the wallpaper.
 *
 *   2) Ambient light blend mask (surroundings sync)
 *      - Linear gradient white→neutral→black mapped top-to-bottom
 *        of the warped opening, rendered inside the Group with
 *        BlendMode.Multiply so it darkens/lightens the artwork
 *        without changing hue. Simulates an overhead gallery
 *        spotlight + a soft pool of shadow at the frame's bottom.
 *
 *   3) Glass glare simulation
 *      - Faint diagonal white highlight (3-5% opacity) across the
 *        artwork, rendered inside the Group as a Rect filled by a
 *        diagonal LinearGradient. Mimics the protective glass
 *        sheen in high-end framing.
 */
import React, { useMemo } from "react";
import {
  Canvas,
  Image as SkiaImage,
  Group,
  Rect,
  Path,
  Shadow,
  LinearGradient,
  Skia,
  useImage,
  vec,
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

  // 4-point homography matrix (row-major; converted at the boundary).
  const skiaMatrix = useMemo(() => {
    const H = quadToQuad(openingW, openingH, destQuad);
    return Skia.Matrix(toSkiaMatrix(H));
  }, [openingW, openingH, destQuad]);

  // Frame-opening polygon for the drop-shadow caster. Built once per
  // destQuad change; Skia paths are cheap and the path is also used
  // as the visual stage boundary for downstream clipping if we want
  // to add it later.
  const framePath = useMemo(() => {
    const p = Skia.Path.Make();
    p.moveTo(destQuad.tl[0], destQuad.tl[1]);
    p.lineTo(destQuad.tr[0], destQuad.tr[1]);
    p.lineTo(destQuad.br[0], destQuad.br[1]);
    p.lineTo(destQuad.bl[0], destQuad.bl[1]);
    p.close();
    return p;
  }, [destQuad]);

  return (
    <Canvas style={{ width: canvasW, height: canvasH }}>
      {/* ── 1) Base: the room photograph (1:1 with the canvas). ── */}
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

      {/* ── 2) Directional drop shadow caster ──────────────────────
            A solid-black path of the frame opening, carrying two
            Shadow filters that bloom OUTWARD onto the wallpaper.
            We draw it ABOVE the room photo and BELOW the warped
            artwork — the artwork covers the path's interior, so
            only the surrounding shadow is visible on the wall. */}
      <Path path={framePath} color="black">
        {/* Ambient — wide soft penumbra, no directional offset.
            v1.2 production tuning: wider blur, lighter opacity for a
            softer expansive bleed onto the wallpaper. */}
        <Shadow dx={0} dy={0} blur={20} color="rgba(0,0,0,0.12)" />
        {/* Contact — tighter darker shadow grounded downward.
            v1.2 production tuning: deeper offset for added physical
            depth perception against the wall. */}
        <Shadow dx={3} dy={7} blur={5} color="rgba(0,0,0,0.25)" />
      </Path>

      {/* ── 3) Warped artwork + overlays (all inside the Group so
             they ride the same 4-point homography as the artwork). */}
      <Group matrix={skiaMatrix}>
        {/* 3a) Empty-state backdrop — covered by the artwork when
                present, visible as the auto-mat otherwise. */}
        <Rect
          x={matRect.x}
          y={matRect.y}
          width={matRect.w}
          height={matRect.h}
          color={matColor}
        />

        {/* 3b) The artwork — corner-locked edge-to-edge fill. */}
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

        {/* 3c) Ambient light blend — vertical gradient drawn with
                multiply so light at top brightens, dark at bottom
                ambient-shadows the warped artwork without shifting
                hue. Confined to the opening rect so it never spills
                onto the painted frame border.

                v1.2 production tuning: softened both the highlight
                (closer to neutral so vibrant watercolour tones don't
                overexpose) and the shadow band (a quieter sink at
                the bottom instead of a pronounced darken). Opacity
                dropped from 0.75 → 0.55 so the multiply layer reads
                as ambience, not a vignette. */}
        <Rect
          x={0}
          y={0}
          width={openingW}
          height={openingH}
          blendMode="multiply"
          opacity={0.55}
        >
          <LinearGradient
            start={vec(openingW / 2, 0)}
            end={vec(openingW / 2, openingH)}
            colors={[
              // Top: warm-neutral lift — keeps highlights honest.
              "rgba(247,243,235,1)",
              // Mid-upper hold (identity-ish, 35%).
              "rgba(238,234,228,1)",
              // Lower-mid: gentle decline.
              "rgba(220,214,208,1)",
              // Bottom: subtle ambient sink (warm shadow, not grey).
              "rgba(196,188,180,1)",
            ]}
            positions={[0, 0.35, 0.75, 1]}
          />
        </Rect>

        {/* 3d) Glass glare — faint diagonal highlight band drawn
                additively to mimic a protective sheet of museum
                glass. v1.2 production cap: max alpha exactly 0.03
                so the glare reads as premium anti-reflective coating
                rather than a visible wash. */}
        <Rect
          x={0}
          y={0}
          width={openingW}
          height={openingH}
          blendMode="plus"
          opacity={1}
        >
          <LinearGradient
            start={vec(0, 0)}
            end={vec(openingW, openingH)}
            colors={[
              "rgba(255,255,255,0.03)",
              "rgba(255,255,255,0.00)",
              "rgba(255,255,255,0.02)",
              "rgba(255,255,255,0.00)",
            ]}
            positions={[0, 0.35, 0.55, 1]}
          />
        </Rect>
      </Group>
    </Canvas>
  );
}
