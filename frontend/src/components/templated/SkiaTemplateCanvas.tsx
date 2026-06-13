/**
 * Phase 1 — Skia render leaf for the Templated Mockup Studio.
 *
 * v2.0 — Three-Layer Foreground-Mask Depth Stack
 * ------------------------------------------------
 * Previous versions composited the warped artwork as a single flat
 * projection. On-device A/B against Frameit / commercial mockup
 * apps the result read as "digital sticker" rather than physical
 * framed art. This rewrite restructures the render tree to match
 * how real physical depth reads on glossy paper behind glass.
 *
 * Render order (z-bottom → z-top):
 *
 *   [Base]         Room/wallpaper photograph (1:1 with canvas).
 *
 *   [Middle Group, matrix = 4-point homography]
 *      a. Mat backdrop (occluded by artwork; empty-state only).
 *      b. Cropped artwork — corner-locked, fit="fill".
 *      c. Inner shadow Box — `<Box><BoxShadow inner blur=4
 *         color="rgba(0,0,0,0.4)"/></Box>`. Sinks the artwork's
 *         physical edge behind the painted mat / frame rebate.
 *      d. Subtle 3 % top-to-bottom ambient gradient
 *         (multiply, opacity 0.18 to keep watercolour pigment
 *         depth intact).
 *
 *   [Foreground Overlay, no matrix]
 *      e. Outer contact drop shadow — a single Path along destQuad
 *         carrying one Shadow filter `dx=4 dy=8 blur=12
 *         alpha=0.20`. Casts onto the wallpaper visible outside
 *         the painted frame edge, grounding the molding against
 *         the wall.
 *      f. Frame inner-edge highlight — thin pale stroke along the
 *         TL / TR edges only (light catches from above).
 *
 *   [Glass]
 *      g. Crystal glare — diagonal LinearGradient at max alpha
 *         exactly 0.02 with BlendMode.Screen, so the highlight
 *         adds reflection without subtracting watercolour
 *         saturation.
 *
 * Tuning parameters live as named constants up top so they can be
 * eyeballed on device without diving through the render tree.
 */
import React, { useMemo } from "react";
import {
  Canvas,
  Image as SkiaImage,
  Group,
  Rect,
  Path,
  Shadow,
  Box,
  BoxShadow,
  LinearGradient,
  Skia,
  useImage,
  vec,
} from "@shopify/react-native-skia";

import { quadToQuad, toSkiaMatrix, expandQuad } from "./homography";

// ── Tuning parameters (v2.0 production) ───────────────────────────
const INNER_SHADOW = { blur: 4, color: "rgba(0,0,0,0.4)" };
const OUTER_CONTACT = { dx: 4, dy: 8, blur: 12, color: "rgba(0,0,0,0.2)" };
const EDGE_HIGHLIGHT_OPACITY = 0.12;
const AMBIENT_GRADIENT_OPACITY = 0.18; // multiply layer alpha
const GLASS_GLARE_MAX_ALPHA = 0.02;

/**
 * Optional procedural-moulding spec — used ONLY by the Custom
 * Studio path where the user supplies a bare wall photo with no
 * baked-in painted frame. The curated Mockup Studio templates have
 * the moulding rendered photographically inside the JPEG, so this
 * prop stays null for them.
 *
 * Shape mirrors the legacy /api/frames catalog so the existing 43
 * frames work without any data conversion.
 */
export type FrameSpec = {
  id: string;
  /** Hex like "#161616" — the moulding base fill. */
  colorHex: string;
  /** Width of the moulding in source-image px. */
  mouldingWidthPx: number;
  /** Optional bevel highlight rgba, e.g. "rgba(255,255,255,0.05)". */
  bevelColor?: string | null;
  /** Optional name for accessibility / testID. */
  name?: string;
};

export type SkiaTemplateCanvasProps = {
  templateImageUrl: string;
  artworkUri: string | null;
  canvasW: number;
  canvasH: number;
  destQuad: {
    tl: readonly [number, number];
    tr: readonly [number, number];
    br: readonly [number, number];
    bl: readonly [number, number];
  };
  openingW: number;
  openingH: number;
  matRect: { x: number; y: number; w: number; h: number };
  artRect: { x: number; y: number; w: number; h: number };
  matColor: string;
  /** Optional procedural frame moulding (Custom Studio path only). */
  frame?: FrameSpec | null;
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
    frame,
  } = props;

  const templateImage = useImage(templateImageUrl);
  const artworkImage = useImage(artworkUri || undefined);

  const skiaMatrix = useMemo(() => {
    try {
      const H = quadToQuad(openingW, openingH, destQuad);
      const flat = toSkiaMatrix(H);
      // Guard: any non-finite entry means the homography solver
      // got garbage geometry. Fall back to identity so the canvas
      // still renders something instead of crashing the JS thread.
      for (const v of flat) {
        if (!Number.isFinite(v)) {
          // eslint-disable-next-line no-console
          console.error(
            "[SkiaTemplateCanvas] non-finite matrix entry — falling back to identity",
            { openingW, openingH, destQuad, flat },
          );
          return Skia.Matrix();
        }
      }
      return Skia.Matrix(flat);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(
        "[SkiaTemplateCanvas] quadToQuad threw — falling back to identity",
        err,
        { openingW, openingH, destQuad },
      );
      return Skia.Matrix();
    }
  }, [openingW, openingH, destQuad]);

  // Frame-opening polygon (canvas-space) used by both the outer
  // contact-shadow caster and the inner-edge highlight stroke.
  const framePath = useMemo(() => {
    const p = Skia.Path.Make();
    p.moveTo(destQuad.tl[0], destQuad.tl[1]);
    p.lineTo(destQuad.tr[0], destQuad.tr[1]);
    p.lineTo(destQuad.br[0], destQuad.br[1]);
    p.lineTo(destQuad.bl[0], destQuad.bl[1]);
    p.close();
    return p;
  }, [destQuad]);

  // Custom Studio procedural moulding — only built when a frame
  // spec is provided. The moulding region is the ring between the
  // tapped destQuad (inner) and an outward-expanded outer quad.
  // Filled with EvenOdd rule so only the ring renders, leaving the
  // opening's interior untouched by the moulding fill.
  const mouldingPath = useMemo(() => {
    if (!frame) return null;
    // Scale the catalog px width to canvas px. The legacy catalog
    // sizes (8-30 px) were authored against ~400-pt-wide renders;
    // we proportionally rescale to the canvas so a thick frame
    // reads as thick on a 360-pt iPhone and on a 768-pt iPad.
    const baseScale = canvasW / 400;
    const widthPx = Math.max(3, frame.mouldingWidthPx * baseScale);
    const outer = expandQuad(
      {
        tl: [destQuad.tl[0], destQuad.tl[1]],
        tr: [destQuad.tr[0], destQuad.tr[1]],
        br: [destQuad.br[0], destQuad.br[1]],
        bl: [destQuad.bl[0], destQuad.bl[1]],
      },
      widthPx,
    );
    const p = Skia.Path.Make();
    p.setFillType(1); // EvenOdd — fills only the ring.
    p.moveTo(outer.tl[0], outer.tl[1]);
    p.lineTo(outer.tr[0], outer.tr[1]);
    p.lineTo(outer.br[0], outer.br[1]);
    p.lineTo(outer.bl[0], outer.bl[1]);
    p.close();
    p.moveTo(destQuad.tl[0], destQuad.tl[1]);
    p.lineTo(destQuad.tr[0], destQuad.tr[1]);
    p.lineTo(destQuad.br[0], destQuad.br[1]);
    p.lineTo(destQuad.bl[0], destQuad.bl[1]);
    p.close();
    return p;
  }, [frame, destQuad, canvasW]);

  // Top + right edges only — these catch light from a notional
  // overhead gallery spotlight. Bottom + left stay dark (sink into
  // the contact shadow). Drawn as a stroked polyline rather than a
  // closed path so the corners don't double-light.
  const edgeHighlightPath = useMemo(() => {
    const p = Skia.Path.Make();
    p.moveTo(destQuad.bl[0], destQuad.bl[1]);
    p.lineTo(destQuad.tl[0], destQuad.tl[1]); // left edge up
    p.lineTo(destQuad.tr[0], destQuad.tr[1]); // top edge right
    return p;
  }, [destQuad]);

  // Source-space rect for the inner shadow Box (lives inside the
  // homography Group, so it warps with the artwork).
  const innerShadowBox = useMemo(
    () => Skia.XYWHRect(0, 0, openingW, openingH),
    [openingW, openingH],
  );

  return (
    <Canvas style={{ width: canvasW, height: canvasH }}>
      {/* ═══ [Base] Room photograph ════════════════════════════ */}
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

      {/* ═══ [Pre-Group] Outer contact drop shadow ════════════════
            CRITICAL ORDERING: this MUST be drawn BEFORE the
            homography group so the shadow's bleed casts onto the
            wallpaper outside the painted frame edge, while the
            path's solid-black interior gets fully covered by the
            mat + artwork drawn next. Previously this was rendered
            AFTER the group, which caused the solid-black fill to
            occlude the artwork — symptom was a black box inside
            the frame regardless of whether an artwork was loaded.
            (Bug fix: 2026-06-13.) */}
      {/* ═══ [Pre-Group] Outer contact drop shadow ════════════════
            CRITICAL ORDERING: this MUST be drawn BEFORE the
            homography group so the shadow's bleed casts onto the
            wallpaper outside the painted frame edge, while the
            path's solid-black interior gets fully covered by the
            mat + artwork drawn next. Previously this was rendered
            AFTER the group, which caused the solid-black fill to
            occlude the artwork — symptom was a black box inside
            the frame regardless of whether an artwork was loaded.
            (Bug fix: 2026-06-13.) */}
      <Path path={framePath} color="black">
        <Shadow
          dx={OUTER_CONTACT.dx}
          dy={OUTER_CONTACT.dy}
          blur={OUTER_CONTACT.blur}
          color={OUTER_CONTACT.color}
        />
      </Path>

      {/* ═══ [Middle Group] Warped artwork stack ═════════════════
            Everything inside this Group rides the 4-point
            homography. Source coords are [0..openingW, 0..openingH].
            This draws ON TOP of the outer-shadow path interior,
            so the only visible part of that path is the shadow
            bleed outside the destQuad polygon. */}
      <Group matrix={skiaMatrix}>
        {/* a) Mat backdrop — covered by artwork when present. */}
        <Rect
          x={matRect.x}
          y={matRect.y}
          width={matRect.w}
          height={matRect.h}
          color={matColor}
        />

        {/* b) The artwork — corner-locked edge-to-edge fill. */}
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

        {/* c) Inner shadow — sinks the artwork behind the painted
              mat rebate. `<Box>` + `<BoxShadow inner>` is Skia's
              first-class primitive for this; we don't have to fake
              it with stroked paths or masked blurs. */}
        <Box box={innerShadowBox} color="transparent">
          <BoxShadow
            inner
            dx={0}
            dy={0}
            blur={INNER_SHADOW.blur}
            color={INNER_SHADOW.color}
          />
        </Box>

        {/* d) Ambient lighting — subtle 3 % gradient that lifts the
              top and quiets the bottom. Multiply opacity dropped to
              0.18 so watercolour pigments don't lose saturation. */}
        <Rect
          x={0}
          y={0}
          width={openingW}
          height={openingH}
          blendMode="multiply"
          opacity={AMBIENT_GRADIENT_OPACITY}
        >
          <LinearGradient
            start={vec(openingW / 2, 0)}
            end={vec(openingW / 2, openingH)}
            colors={[
              "rgba(255,253,247,1)", // top: warm-neutral lift
              "rgba(238,234,228,1)", // hold (no change)
              "rgba(214,208,200,1)", // gentle decline
              "rgba(180,172,164,1)", // bottom: ambient sink
            ]}
            positions={[0, 0.35, 0.78, 1]}
          />
        </Rect>
      </Group>

      {/* ═══ [Moulding] Optional procedural frame for Custom Studio ═══
            Drawn AFTER the warped artwork group so the moulding
            sits visually in front of the artwork's outer edge. */}
      {frame && mouldingPath ? (
        <>
          {/* Base moulding fill — the body of the wood / metal
              moulding, painted in the catalog's hex colour. */}
          <Path
            path={mouldingPath}
            color={frame.colorHex}
            style="fill"
          />
          {/* Bevel highlight — fine inner stroke catches the
              gallery light along the moulding's inner edge. */}
          {frame.bevelColor ? (
            <Path
              path={framePath}
              style="stroke"
              strokeWidth={1.4}
              color={frame.bevelColor}
            />
          ) : null}
        </>
      ) : null}

      {/* ═══ [Foreground Overlay] Edge highlights ═════════════════ */}

      {/* f) Frame inner-edge highlight — thin pale stroke that
            catches imaginary overhead gallery light along the
            top + left edges. */}
      <Path
        path={edgeHighlightPath}
        style="stroke"
        strokeWidth={1.2}
        color={`rgba(255,250,235,${EDGE_HIGHLIGHT_OPACITY})`}
      />

      {/* ═══ [Glass] Crystal glare ═══════════════════════════════
            BlendMode.Screen ADDS the highlight to whatever's
            underneath (artwork + everything) without darkening,
            simulating an anti-reflective museum-grade coating.
            Max alpha pegged to GLASS_GLARE_MAX_ALPHA so deep
            pigment saturation is preserved. */}
      <Rect
        x={0}
        y={0}
        width={canvasW}
        height={canvasH}
        blendMode="screen"
        opacity={1}
      >
        <LinearGradient
          start={vec(0, 0)}
          end={vec(canvasW, canvasH)}
          colors={[
            `rgba(255,255,255,${GLASS_GLARE_MAX_ALPHA})`,
            "rgba(255,255,255,0.00)",
            `rgba(255,255,255,${GLASS_GLARE_MAX_ALPHA * 0.6})`,
            "rgba(255,255,255,0.00)",
          ]}
          positions={[0, 0.32, 0.55, 1]}
        />
      </Rect>
    </Canvas>
  );
}
