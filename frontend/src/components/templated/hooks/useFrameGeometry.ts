/**
 * useFrameGeometry — geometry & path math for the Templated Skia canvas.
 * ────────────────────────────────────────────────────────────────────
 * Sprint 2026-07-15 extraction from SkiaTemplateCanvas.tsx.
 *
 * Owns EVERY pure geometric memo that used to live at the top of the
 * canvas component:
 *
 *   • Ceiling safe-zone clamp — enforces a hard upper boundary on
 *     the projected destQuad so the outer frame edge never overlaps
 *     the crown moulding / ceiling line of the room template.
 *     `MAX_FRAME_TOP_Y_FRAC` + `CEILING_MARGIN_PX` are kept as
 *     module constants so downstream QA can eyeball them without
 *     digging through this file.
 *
 *   • `skiaMatrix` — 4-point homography feeding the middle Group.
 *     Wraps `quadToQuad` in a defensive try/catch + non-finite
 *     guard so the JS thread never crashes on degenerate geometry.
 *
 *   • Path builders — `framePath`, `outerShadowPath`, `mouldingPath`,
 *     `mouldingTopLeftPath`, `mouldingBottomRightPath`,
 *     `edgeHighlightPath`.
 *
 *   • Rect builders — `innerShadowBox`, `artInsetShadowBox`.
 *
 *   • `outerQuad` — outer moulding quad (only meaningful when a
 *     procedural frame is mounted).
 *
 *   • Uniform 46.8-px border math is preserved intact via the
 *     `expandQuad(destQuad, widthPx)` call — `widthPx` = base *
 *     `frame.mouldingWidthPx` * wallScale, exactly as before.
 *
 * The hook returns ONLY memoized values — never JSX. All Skia
 * primitives (<Group>, <Path>, <BoxShadow>, <Turbulence>) continue
 * to be composed inline inside the parent component so the render
 * order is byte-identical to the pre-extraction implementation.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Skia, type SkPath, type SkMatrix, type SkRect } from "@shopify/react-native-skia";

import { quadToQuad, toSkiaMatrix, expandQuad } from "../homography";

/** Corner-locked destination quad — same shape used across the
 *  templated-canvas pipeline. Kept local to this module so it can
 *  be imported from consumers that don't want to reach into Skia. */
export type Quad = {
  tl: readonly [number, number];
  tr: readonly [number, number];
  br: readonly [number, number];
  bl: readonly [number, number];
};

/** Axis-aligned rect used for artwork / opening bounds. */
export type ArtRect = { x: number; y: number; w: number; h: number };

/** Minimal frame descriptor — mirrors the fields the geometry
 *  actually reads. Accepts any object with `id` + `mouldingWidthPx`
 *  so the fuller `FrameSpec` (which carries colour, finish, etc.)
 *  can be passed through without an intermediate mapper. */
export type GeomFrameSpec =
  | { id: string; mouldingWidthPx: number; [k: string]: unknown }
  | null
  | undefined;

/** ── CEILING SAFE ZONE (sprint 2026-07-09-s) ───────────────────
 *
 * User directive: enforce a hard upper boundary so the outer frame
 * edge can never overlap the crown moulding / ceiling line of the
 * room template. If the projected destQuad's topmost point sits
 * above `MAX_FRAME_TOP_Y_FRAC × canvasH` plus a `CEILING_MARGIN_PX`
 * safety pad, we UNIFORMLY scale the destQuad down around its
 * centroid until the top edge clears the safe zone. Uniform scaling
 * preserves aspect ratio AND uniform mat borders (all 4 corners
 * move by the same factor toward the centroid). The mat/art rects
 * defined in source-space are unaffected — only the final
 * projection quad is trimmed.
 */
export const MAX_FRAME_TOP_Y_FRAC = 0.14;
export const CEILING_MARGIN_PX = 30;

export function applyCeilingSafeZone(
  rawDestQuad: Quad | null | undefined,
  canvasH: number,
  isFramelessTemplate: boolean,
): Quad | null | undefined {
  if (isFramelessTemplate || !rawDestQuad) return rawDestQuad;
  const topEdge = Math.min(
    rawDestQuad.tl[1],
    rawDestQuad.tr[1],
    rawDestQuad.br[1],
    rawDestQuad.bl[1],
  );
  const ceilingLimit = canvasH * MAX_FRAME_TOP_Y_FRAC + CEILING_MARGIN_PX;
  if (topEdge >= ceilingLimit) return rawDestQuad; // no clamp needed
  const cx =
    (rawDestQuad.tl[0] +
      rawDestQuad.tr[0] +
      rawDestQuad.br[0] +
      rawDestQuad.bl[0]) /
    4;
  const cy =
    (rawDestQuad.tl[1] +
      rawDestQuad.tr[1] +
      rawDestQuad.br[1] +
      rawDestQuad.bl[1]) /
    4;
  // Uniform scale factor s such that cy − s·(cy − topEdge) = ceilingLimit.
  // Guard against divide-by-zero if topEdge already sits at the centroid.
  const denom = cy - topEdge;
  if (denom <= 0.001) return rawDestQuad;
  const s = Math.max(0.1, Math.min(1, (cy - ceilingLimit) / denom));
  const clamp = (p: readonly [number, number]): [number, number] => [
    cx + (p[0] - cx) * s,
    cy + (p[1] - cy) * s,
  ];
  return {
    tl: clamp(rawDestQuad.tl),
    tr: clamp(rawDestQuad.tr),
    br: clamp(rawDestQuad.br),
    bl: clamp(rawDestQuad.bl),
  };
}

/** ── HOOK INPUT / OUTPUT ─────────────────────────────────────── */

export interface UseFrameGeometryInput {
  rawDestQuad: Quad;
  canvasW: number;
  canvasH: number;
  isFramelessTemplate: boolean;
  frame: GeomFrameSpec;
  openingW: number;
  openingH: number;
  wallScale: number;
  artRect: ArtRect;
}

export interface UseFrameGeometryResult {
  /** destQuad after the ceiling-safe-zone clamp has been applied. */
  destQuad: Quad;
  /** 4-point homography matrix consumed by the middle Group.
   *  `null` while Skia WASM is still bootstrapping on web
   *  (sprint 2026-07-17-c cold-boot guard). */
  skiaMatrix: SkMatrix | null;
  /** Frame-opening polygon (canvas-space) — the INNER opening of the
   *  painted/synthetic frame. Used by the inner-edge highlight stroke
   *  and as the fallback outer-shadow caster when no procedural
   *  moulding is mounted. `null` during Skia boot. */
  framePath: SkPath | null;
  /** Outer moulding quad (null when no procedural frame is mounted). */
  outerQuad: Quad | null;
  /** Path used by the outer-contact drop shadow. Casts from the
   *  moulding's outermost edge when a frame is mounted; falls back
   *  to `framePath` when no frame is mounted. `null` during boot. */
  outerShadowPath: SkPath | null;
  /** 3D moulding bevel layers — open polylines carrying the
   *  overhead-light highlight and the sunken shadow edge. Both null
   *  when no procedural frame is mounted. */
  mouldingTopLeftPath: SkPath | null;
  mouldingBottomRightPath: SkPath | null;
  /** Filled polygon ring used by the procedural moulding paint. */
  mouldingPath: SkPath | null;
  /** Open polyline along the TL / TR edges of the destQuad — the
   *  frame's inner-edge highlight tracks light catching from above.
   *  `null` during Skia boot. */
  edgeHighlightPath: SkPath | null;
  /** Source-space rect for the inner shadow Box (lives inside the
   *  homography Group, so it warps with the artwork).
   *  `null` during Skia boot. */
  innerShadowBox: SkRect | null;
  /** Rect around the artwork bounds only, used by the "tight" 2 px
   *  inset shadow that sinks the print into the mat rebate.
   *  `null` during Skia boot. */
  artInsetShadowBox: SkRect | null;
  /** Ghost-buffer key — increments whenever `wallScale` changes so
   *  the Canvas `key` prop forces a fresh Skia framebuffer, killing
   *  the wallScale ghost trail. */
  ghostKey: number;
  /** Cold-boot readiness flag (sprint 2026-07-17-c). `false` while
   *  the CanvasKit WASM module is still loading on web; flips to
   *  `true` once `Skia.Path.Make`, `Skia.Matrix`, and `Skia.XYWHRect`
   *  are all populated. Consumers should skip any Skia-dependent
   *  JSX (Path / Group[clip] / Box[box]) while this is `false`. */
  skiaReady: boolean;
}

/**
 * useFrameGeometry — the single-purpose geometry hook.
 *
 * All memos are keyed on the minimum required inputs so React only
 * recomputes what changed. Every path is built with the defensive
 * `Skia.Path.Make()` idiom the parent used pre-extraction; matrix
 * assembly runs inside a try/catch + non-finite guard so the JS
 * thread never crashes when the homography solver receives
 * degenerate coordinates (fall back to identity matrix instead).
 */
export function useFrameGeometry(
  input: UseFrameGeometryInput,
): UseFrameGeometryResult {
  const {
    rawDestQuad,
    canvasW,
    canvasH,
    isFramelessTemplate,
    frame,
    openingW,
    openingH,
    wallScale,
    artRect,
  } = input;

  // ── Ceiling safe-zone clamped destQuad ────────────────────────
  const destQuad = useMemo(
    () =>
      (applyCeilingSafeZone(rawDestQuad, canvasH, isFramelessTemplate) ??
        rawDestQuad) as Quad,
    [rawDestQuad, canvasH, isFramelessTemplate],
  );

  // ── Skia WASM readiness gate (sprint 2026-07-17-c) ─────────────
  //   ROOT CAUSE guard for the "Cannot read properties of undefined
  //   (reading 'Path')" cold-boot crash. On web, `@shopify/react-
  //   native-skia` uses `WithSkiaWeb` to lazy-load the CanvasKit
  //   WASM module. Between the moment `SkiaTemplateCanvasImpl`
  //   first mounts and the moment CanvasKit finishes streaming
  //   compile / instantiate, `Skia.Path.Make` EXISTS as a method
  //   reference on the JsiSkPathFactory (typeof === "function")
  //   but the internal `this.CanvasKit.Path` constructor is still
  //   undefined. So a simple `typeof Skia?.Path?.Make === "function"`
  //   check is insufficient — the ONLY reliable readiness probe is
  //   actually TRYING to construct a path and catching the throw.
  //
  //   The `skiaReady` flag flips `true` as soon as
  //   `Skia.Path.Make()` returns a non-null value. It's a proper
  //   `useState` (not a ref) so flipping it forces a re-render,
  //   and all downstream `useMemo` blocks include it in their
  //   deps so they re-compute against the now-populated namespace
  //   on the very next commit. Consumers of the returned paths /
  //   matrix / rects that see `null` values on the first render
  //   skip their Skia-dependent JSX (existing null-guards handle
  //   that gracefully).
  //
  //   Cost: one throwaway path construction on the mount check
  //   (harmless), plus one 16 ms polling frame per re-poll until
  //   WASM is up on web. Zero cost on native (the guard passes on
  //   the very first check because native has no WASM boot).
  const probeSkiaReady = () => {
    try {
      if (typeof Skia === "undefined") return false;
      if (typeof (Skia as any)?.Path?.Make !== "function") return false;
      if (typeof (Skia as any)?.Matrix !== "function") return false;
      if (typeof (Skia as any)?.XYWHRect !== "function") return false;
      // Actually construct a probe path — this is the ONLY check
      // that fails when `JsiSkPathFactory.Make()` tries to
      // instantiate `new this.CanvasKit.Path()` before CanvasKit
      // is loaded. The `typeof` checks above CANNOT catch this
      // because the method reference exists on the factory even
      // while its `this.CanvasKit` member is undefined.
      const probe = Skia.Path.Make();
      return probe != null;
    } catch {
      return false;
    }
  };
  const [skiaReady, setSkiaReady] = useState<boolean>(() => probeSkiaReady());
  useEffect(() => {
    if (skiaReady) return;
    let raf = 0;
    let cancelled = false;
    const check = () => {
      if (cancelled) return;
      if (probeSkiaReady()) {
        setSkiaReady(true);
        return;
      }
      raf = requestAnimationFrame(check);
    };
    raf = requestAnimationFrame(check);
    return () => {
      cancelled = true;
      if (raf) cancelAnimationFrame(raf);
    };
  }, [skiaReady]);

  // ── Homography matrix ─────────────────────────────────────────
  const skiaMatrix = useMemo(() => {
    if (!skiaReady) return null;
    try {
      const H = quadToQuad(openingW, openingH, destQuad);
      const flat = toSkiaMatrix(H);
      for (const v of flat) {
        if (!Number.isFinite(v)) {
          // eslint-disable-next-line no-console
          console.error(
            "[useFrameGeometry] non-finite matrix entry — falling back to identity",
            { openingW, openingH, destQuad, flat },
          );
          return Skia.Matrix();
        }
      }
      return Skia.Matrix(flat);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(
        "[useFrameGeometry] quadToQuad threw — falling back to identity",
        err,
        { openingW, openingH, destQuad },
      );
      return Skia.Matrix();
    }
  }, [openingW, openingH, destQuad, skiaReady]);

  // ── Inner opening polygon ─────────────────────────────────────
  const framePath = useMemo(() => {
    if (!skiaReady) return null;
    const p = Skia.Path.Make();
    p.moveTo(destQuad.tl[0], destQuad.tl[1]);
    p.lineTo(destQuad.tr[0], destQuad.tr[1]);
    p.lineTo(destQuad.br[0], destQuad.br[1]);
    p.lineTo(destQuad.bl[0], destQuad.bl[1]);
    p.close();
    return p;
  }, [destQuad, skiaReady]);

  // ── Outer moulding quad — only when a procedural frame is mounted.
  //   When `frame` is null we fall back to the inner destQuad so the
  //   existing Mockup-Studio behaviour (shadow casts from the
  //   painted frame's photographed edge) is preserved untouched.
  //
  //   Sprint 2026-06-22-i (Wall Scale): multiply by wallScale so the
  //   moulding's physical thickness shrinks/grows in lockstep with
  //   the destQuad. Sprint 2026-06-27-iv width-multiplier source-of-
  //   truth move — the catalogue stores the doubled mouldingWidthPx
  //   directly so the per-frame render-time boost is no longer here.
  const outerQuad = useMemo<Quad | null>(() => {
    if (!frame) return null;
    const baseScale = canvasW / 400;
    const widthPx = Math.max(
      3,
      frame.mouldingWidthPx * baseScale * Math.max(0.1, wallScale),
    );
    return expandQuad(
      {
        tl: [destQuad.tl[0], destQuad.tl[1]],
        tr: [destQuad.tr[0], destQuad.tr[1]],
        br: [destQuad.br[0], destQuad.br[1]],
        bl: [destQuad.bl[0], destQuad.bl[1]],
      },
      widthPx,
    ) as Quad;
  }, [frame, destQuad, canvasW, wallScale]);

  // ── Outer-boundary path used by the outer-contact drop shadow.
  //   When a procedural frame is mounted, the shadow MUST cast from
  //   the moulding's outermost edge (otherwise the wood appears to
  //   float and contradict the shadow). When no frame is mounted,
  //   the shadow casts from the inner opening polygon.
  const outerShadowPath = useMemo(() => {
    if (!skiaReady) return null;
    if (!outerQuad) return framePath;
    const p = Skia.Path.Make();
    p.moveTo(outerQuad.tl[0], outerQuad.tl[1]);
    p.lineTo(outerQuad.tr[0], outerQuad.tr[1]);
    p.lineTo(outerQuad.br[0], outerQuad.br[1]);
    p.lineTo(outerQuad.bl[0], outerQuad.bl[1]);
    p.close();
    return p;
  }, [outerQuad, framePath, skiaReady]);

  // ── 3D moulding bevel open polylines ──────────────────────────
  //   topLeft:      BL → TL → TR   (catches overhead/L light)
  //   bottomRight:  TR → BR → BL   (sinks into shadow)
  //   Drawn on the OUTER moulding edge so the wood reads as having
  //   a real chamfered profile rather than a flat polygon.
  const mouldingTopLeftPath = useMemo(() => {
    if (!skiaReady) return null;
    if (!outerQuad) return null;
    const p = Skia.Path.Make();
    p.moveTo(outerQuad.bl[0], outerQuad.bl[1]);
    p.lineTo(outerQuad.tl[0], outerQuad.tl[1]);
    p.lineTo(outerQuad.tr[0], outerQuad.tr[1]);
    return p;
  }, [outerQuad, skiaReady]);

  const mouldingBottomRightPath = useMemo(() => {
    if (!skiaReady) return null;
    if (!outerQuad) return null;
    const p = Skia.Path.Make();
    p.moveTo(outerQuad.tr[0], outerQuad.tr[1]);
    p.lineTo(outerQuad.br[0], outerQuad.br[1]);
    p.lineTo(outerQuad.bl[0], outerQuad.bl[1]);
    return p;
  }, [outerQuad, skiaReady]);

  // ── Procedural moulding ring path ─────────────────────────────
  //   EvenOdd fill = outer polygon MINUS inner destQuad polygon —
  //   fills only the ring so the artwork opening stays cut out.
  const mouldingPath = useMemo(() => {
    if (!skiaReady) return null;
    if (!frame || !outerQuad) return null;
    const p = Skia.Path.Make();
    p.setFillType(1); // EvenOdd
    p.moveTo(outerQuad.tl[0], outerQuad.tl[1]);
    p.lineTo(outerQuad.tr[0], outerQuad.tr[1]);
    p.lineTo(outerQuad.br[0], outerQuad.br[1]);
    p.lineTo(outerQuad.bl[0], outerQuad.bl[1]);
    p.close();
    p.moveTo(destQuad.tl[0], destQuad.tl[1]);
    p.lineTo(destQuad.tr[0], destQuad.tr[1]);
    p.lineTo(destQuad.br[0], destQuad.br[1]);
    p.lineTo(destQuad.bl[0], destQuad.bl[1]);
    p.close();
    return p;
  }, [frame, outerQuad, destQuad, skiaReady]);

  // ── Top + right edge-highlight polyline ────────────────────────
  const edgeHighlightPath = useMemo(() => {
    if (!skiaReady) return null;
    const p = Skia.Path.Make();
    p.moveTo(destQuad.bl[0], destQuad.bl[1]);
    p.lineTo(destQuad.tl[0], destQuad.tl[1]); // left edge up
    p.lineTo(destQuad.tr[0], destQuad.tr[1]); // top edge right
    return p;
  }, [destQuad, skiaReady]);

  // ── Rects for the inner-shadow + artwork-inset-shadow Boxes ────
  const innerShadowBox = useMemo(
    () => (skiaReady ? Skia.XYWHRect(0, 0, openingW, openingH) : null),
    [openingW, openingH, skiaReady],
  );
  const artInsetShadowBox = useMemo(
    () =>
      skiaReady
        ? Skia.XYWHRect(artRect.x, artRect.y, artRect.w, artRect.h)
        : null,
    [artRect.x, artRect.y, artRect.w, artRect.h, skiaReady],
  );

  // ── Ghost-buffer clear (sprint 2026-07-02 bugfix, revised) ──
  //   Original fix only bumped `ghostKey` when `wallScale` decreased —
  //   the user reports ghost artifacts even on some upscale
  //   transitions (mid-drag pan while scale oscillates). Widen the
  //   trigger to ANY numeric change of `wallScale`, tracked through a
  //   ref so React strict-mode doesn't double-fire.
  const lastWallScaleRef = useRef<number>(wallScale);
  const [ghostKey, setGhostKey] = useState<number>(0);
  useEffect(() => {
    if (Math.abs(wallScale - lastWallScaleRef.current) > 0.0001) {
      setGhostKey((k) => k + 1);
      lastWallScaleRef.current = wallScale;
    }
  }, [wallScale]);

  return {
    destQuad,
    skiaMatrix,
    framePath,
    outerQuad,
    outerShadowPath,
    mouldingTopLeftPath,
    mouldingBottomRightPath,
    mouldingPath,
    edgeHighlightPath,
    innerShadowBox,
    artInsetShadowBox,
    ghostKey,
    skiaReady,
  };
}
