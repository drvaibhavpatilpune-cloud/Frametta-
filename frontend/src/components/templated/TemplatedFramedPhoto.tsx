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
import type { FrameSpec } from "./SkiaTemplateCanvas";

/**
 * Fine-Tune Canvas Placement — manual perspective/alignment override.
 *
 * Authored 2026-06-15 per user spec ("Fine-Tune Canvas Placement"
 * workflow). When the user enters Fine-Tune mode the artwork + mat +
 * frame moulding are treated as a UNIFIED LAYER GROUP that can be
 * panned (1-finger drag) and pinched (2-finger uniform zoom) over
 * the room photograph. The pan/scale offsets get baked into the
 * destQuad BEFORE the homography is solved, so:
 *
 *   • The artwork's aspect ratio is mathematically preserved
 *     (uniform centroid-anchored scale + uniform translation; no
 *     skew, no shear).
 *   • The mat band, the warped artwork pixels, AND the procedural
 *     moulding all move together because every downstream layer
 *     derives its geometry from the same destQuad.
 *   • The room background stays put because it is rendered as the
 *     base Skia layer with no homography matrix applied.
 *   • Export via `react-native-view-shot` naturally captures the
 *     adjusted alignment — the transform IS the render.
 */
export type PlacementTransform = {
  /** Canvas-display pixels of translation along X. */
  tx: number;
  /** Canvas-display pixels of translation along Y. */
  ty: number;
  /** Uniform multiplier around the destQuad centroid. 1.0 = identity. */
  scale: number;
};

export const IDENTITY_PLACEMENT: PlacementTransform = {
  tx: 0,
  ty: 0,
  scale: 1,
};

export type TemplatedFramedPhotoProps = {
  template: MockupTemplate;
  /** Local URI / remote URL / data URI of the user's artwork. */
  artworkUri: string | null;
  /** Aspect ratio (width / height) of the source artwork. */
  artworkAspect?: number | null;
  /** Width in pt the canvas should render at. Defaults to 320. */
  displayWidth?: number;
  artworkInsetFraction?: number;
  /**
   * Manual artwork size override applied AFTER the symmetric mat
   * inset math. `1.0` (default) = aspect-fit baseline (the
   * verified-symmetric layout from sprint 2026-06-16-i). `0.5` =
   * artwork shrinks to 50 % of baseline inside the mat (mat
   * thickness visually grows). `1.5` = artwork enlarges 150 %, crops
   * cleanly at the opening edge via a source-space clip applied
   * inside `SkiaTemplateCanvas`. Symmetry is preserved at every
   * scale because the scale is applied uniformly to both axes from
   * the artRect centre.
   */
  artworkSizeScale?: number;
  /**
   * Optional procedural-moulding spec. Forwarded to the Skia leaf.
   * Used by the Custom Studio path; null for curated templates that
   * already have a baked-in painted frame.
   */
  frame?: FrameSpec | null;
  /**
   * User-selected mat board colour (hex). Overrides the
   * template's manifest `matColorRecommended`. When null +
   * `noMat: true` together, the mat is skipped and the artwork
   * fills the opening edge-to-edge.
   */
  matColorOverride?: string | null;
  /**
   * When true, the mat layer is suppressed: artwork fills the
   * destQuad edge-to-edge with no inset and no surrounding mat
   * band. Used by the "No Mat" choice in the mat selector.
   */
  noMat?: boolean;
  /**
   * Roadmap §Fine-Tune — manual pan/scale offset applied uniformly
   * to the destQuad's 4 corners (centroid-anchored). The default
   * `IDENTITY_PLACEMENT` is a no-op and the renderer behaves
   * exactly as before.
   */
  placementTransform?: PlacementTransform;
  /**
   * Roadmap §Wall Scale (sprint 2026-06-22-i). Unified scale factor
   * that scales the destQuad uniformly around its centroid BEFORE
   * the Fine-Tune placement transform is applied. The artwork, mat,
   * and procedural frame moulding all shrink/grow together because
   * every downstream layer derives its canvas-space geometry from
   * the destQuad — so the user perceives the framed piece scaling
   * relative to the room wall while the wall photograph stays put.
   * Defaults to 1.0 (identity).
   */
  wallScale?: number;
  /**
   * Roadmap §P2 — Premium Watermarking. Forwarded straight to the
   * Skia leaf. When true a diagonal grid of low-alpha brand text is
   * baked into the canvas (free-tier screenshot protection).
   */
  showWatermark?: boolean;
  /** Optional override of the watermark stamp text. */
  watermarkText?: string;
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
    artworkSizeScale = 1.0,
    frame = null,
    matColorOverride = null,
    noMat = false,
    placementTransform = IDENTITY_PLACEMENT,
    wallScale = 1,
    showWatermark = false,
    watermarkText,
    testID,
  } = props;

  // Roadmap §Frameless-Donor — when the template ships with a
  // built-in photographed frame, override caller-supplied frame /
  // mat selections so the Skia renderer drops ALL digital
  // decoration. The user's frame chip selection is honoured for
  // non-frameless templates but ignored here; same for mat colour.
  const isFrameless = template.isFramelessTemplate === true;
  const effectiveFrame = isFrameless ? null : frame;
  const effectiveNoMat = isFrameless ? true : noMat;
  const effectiveMatOverride = isFrameless ? null : matColorOverride;

  // ----- canvas geometry -----
  const ratio = template.imageHeight / template.imageWidth;
  const canvasW = displayWidth;
  const canvasH = displayWidth * ratio;
  // pixel-space → display-space scale
  const scale = canvasW / template.imageWidth;

  // ----- frame-opening quad in DISPLAY coords -----
  const baseDestQuad = useMemo(() => {
    const fo = template.frameOpening;
    return {
      tl: [fo.topLeft[0] * scale, fo.topLeft[1] * scale] as const,
      tr: [fo.topRight[0] * scale, fo.topRight[1] * scale] as const,
      br: [fo.bottomRight[0] * scale, fo.bottomRight[1] * scale] as const,
      bl: [fo.bottomLeft[0] * scale, fo.bottomLeft[1] * scale] as const,
    };
  }, [template.frameOpening, scale]);

  // ----- Apply Fine-Tune placement transform (centroid-anchored) -----
  //
  // Two modes, switched by `isFramelessTemplate`:
  //
  //   • Standard (digital frame) — the placement transform is applied
  //     to the destQuad's 4 corners (centroid-anchored uniform
  //     scale + uniform translation). The artwork + mat + procedural
  //     moulding move together as one group while the room stays
  //     put. This is the original Fine-Tune behaviour shipped
  //     2026-06-15-b.
  //
  //   • Frameless-donor — the destQuad is LOCKED to the donor frame
  //     opening so the clip mask stays anchored to the room's
  //     physical wood / metal border. The transform is applied
  //     instead in SOURCE space (see `framelessArtRect` below), so
  //     the artwork slides UNDERNEATH the fixed clip. Skia clips
  //     to the source rect on the Group, which projects to the
  //     destQuad polygon — overflow: hidden semantics, exactly as
  //     the user spec demanded.
  // ----- Apply Wall Scale + Fine-Tune placement (centroid-anchored) -----
  //
  // Order of operations (sprint 2026-06-22-i):
  //   1. Wall Scale — uniform centroid scale of baseDestQuad. Drives
  //      the user-facing "Scale" slider that resizes the framed piece
  //      relative to the wall. Skipped when wallScale is exactly 1
  //      OR in frameless-donor mode (donor opening is locked to the
  //      photographed frame so scaling would detach the artwork).
  //   2. Fine-Tune placementTransform — additional uniform tx/ty/scale
  //      from the gesture overlay, applied on top.
  //
  // Both transforms are uniform centroid-anchored so the destQuad
  // remains a similar polygon — no shear, no aspect distortion.
  const destQuad = useMemo(() => {
    const wallS = Math.max(0.1, wallScale);
    const { tx, ty, scale: s } = placementTransform;
    const placementIsIdentity =
      tx === 0 && ty === 0 && (s === 1 || Math.abs(s - 1) < 1e-6);
    const wallIsIdentity = Math.abs(wallS - 1) < 1e-6;
    if ((placementIsIdentity && wallIsIdentity) || isFrameless) {
      // Frameless donors still skip wall scaling (clip is locked to
      // the photographed opening), and identity-on-both means no work.
      if (isFrameless) return baseDestQuad;
      if (wallIsIdentity) return baseDestQuad;
    }
    const cx =
      (baseDestQuad.tl[0] +
        baseDestQuad.tr[0] +
        baseDestQuad.br[0] +
        baseDestQuad.bl[0]) /
      4;
    const cy =
      (baseDestQuad.tl[1] +
        baseDestQuad.tr[1] +
        baseDestQuad.br[1] +
        baseDestQuad.bl[1]) /
      4;
    // Composed scale (wall × fine-tune) and combined translation.
    const composedScale = wallS * (placementIsIdentity ? 1 : s);
    const composedTx = placementIsIdentity ? 0 : tx;
    const composedTy = placementIsIdentity ? 0 : ty;
    const apply = (p: readonly [number, number]): readonly [number, number] => [
      cx + (p[0] - cx) * composedScale + composedTx,
      cy + (p[1] - cy) * composedScale + composedTy,
    ];
    return {
      tl: apply(baseDestQuad.tl),
      tr: apply(baseDestQuad.tr),
      br: apply(baseDestQuad.br),
      bl: apply(baseDestQuad.bl),
    };
  }, [baseDestQuad, placementTransform, wallScale, isFrameless]);

  // ----- destQuad NATURAL aspect ratio (TRUE wall surface AR) -----
  //
  // Engineering note (user directive 2026-06-13-h):
  //   Previously we computed `openingBox` as the axis-aligned
  //   bounding box of the destQuad, then used `openingBox.w /
  //   openingBox.h` as the wall's aspect ratio for aspect-fitting
  //   the artwork. This is wrong whenever the user pinned a
  //   perspective trapezoid — the bounding box stretches with the
  //   perspective, so the artwork was placed in source-coords with
  //   a skewed aspect, then the homography warped that skew into
  //   the destQuad and the print read as distorted.
  //
  //   Fix: compute the wall's NATURAL aspect from average edge
  //   lengths (top+bottom horizontal vs left+right vertical). For
  //   rectangular openings (Mockup Studio's painted frames) this
  //   collapses to the bounding-box aspect, so Damask et al. don't
  //   regress. For perspective trapezoids (Custom Studio user
  //   pinning) it gives the TRUE on-wall aspect, so the artwork
  //   warps onto the destQuad with its native proportions
  //   preserved.
  const naturalAspect = useMemo(() => {
    const dq = destQuad;
    const len = (a: readonly [number, number], b: readonly [number, number]) =>
      Math.hypot(a[0] - b[0], a[1] - b[1]);
    const topW = len(dq.tl, dq.tr);
    const botW = len(dq.bl, dq.br);
    const leftH = len(dq.tl, dq.bl);
    const rightH = len(dq.tr, dq.br);
    const avgW = (topW + botW) / 2;
    const avgH = (leftH + rightH) / 2;
    return avgW / Math.max(1, avgH);
  }, [destQuad]);

  // Source-rectangle dimensions used as the homography's pre-image.
  // We anchor `openingH` to a reference constant and derive
  // `openingW` from the natural aspect so the source rect IS the
  // wall's natural proportions. Absolute scale doesn't matter — the
  // homography matrix is recomputed from these source dims.
  const openingW = useMemo(() => 1000 * naturalAspect, [naturalAspect]);
  const openingH = 1000;

  // ── UNIFORM MAT PADDING (sprint 2026-07-09) ────────────────────
  //   Single source-of-truth for the mat border thickness. This
  //   value is subtracted IDENTICALLY from the Top, Bottom, Left,
  //   and Right edges of the frame interior to derive `artRect`,
  //   guaranteeing perfectly balanced mat margins on all 4 sides
  //   REGARDLESS of the artwork's natural aspect ratio.
  //
  //   Bumped from 0.06 → 0.08 for a more premium gallery-grade
  //   presentation (matches physical museum mat proportions where
  //   the exposed mat is typically 8-10 % of the shortest opening
  //   dimension). Callers may still override via
  //   `artworkInsetFraction` for edge-cases (Fine-Tune mode etc.).
  const MAT_PADDING_FRAC =
    typeof artworkInsetFraction === "number" && artworkInsetFraction >= 0
      ? artworkInsetFraction
      : 0.08;

  // ----- artwork rect: ASPECT-AWARE letterboxed fit inside the opening -----
  //
  // POLICY CHANGE (per user directive 2026-06-13-c):
  //   Previous policy was edge-to-edge corner-lock (stretch the artwork
  //   non-uniformly to fit the opening). This produced visible pixel-
  //   squishing whenever the artwork's aspect ratio didn't match the
  //   painted frame opening — e.g. a landscape watercolour stretched
  //   vertically into a portrait Damask opening lost its architectural
  //   proportions and water-reflection scale.
  //
  //   New policy: aspect-FIT (a.k.a. letterbox / contain). We scale the
  //   artwork proportionally to fit completely INSIDE the opening box,
  //   and centre it. The leftover bands top/bottom or left/right reveal
  //   the mat colour (#FFFDF9 off-white by default; per-template
  //   override allowed via manifest `matColorRecommended`). The mat
  //   layer is drawn FIRST inside the homography Group so it fills the
  //   full opening; the artwork is then drawn on top of just its
  //   aspect-correct subrect, so the surrounding mat stays visible.
  //
  //   The whole result still rides the 4-point homography Group, so the
  //   centred artwork still warps perspective-correctly onto the
  //   painted destQuad — only its INTERNAL placement inside the source
  //   rect is now aspect-aware. No distortion, true-to-life
  //   proportions.
  // ── Sprint 2026-06-22-iv — STRICT-SYMMETRIC MAT POLICY ─────────
  //   User directive: "Left/Right width must always equal Top/Bottom
  //   height. Mat padding must be perfectly symmetrical on all 4
  //   sides." The prior aspect-fit policy filled the entire opening
  //   with matColor; when the artwork's aspect didn't match the
  //   opening's aspect, the aspect-mismatch letterbox bands were
  //   ALSO rendered as mat color — creating the appearance of
  //   asymmetric mat margins ("top/bottom expand drastically while
  //   sides stay narrow").
  //
  //   New policy:
  //     • The MAT BAND is a uniform-thickness border that hugs the
  //       artwork (matRect = artRect expanded by borderPx on all 4
  //       sides). This is the user's chosen 1"/2"/4" mat, rendered
  //       at GEOMETRICALLY EQUAL thickness on every side.
  //     • The rest of the opening (aspect-mismatch letterbox) is
  //       rendered as a slightly darker "backing" — looks like the
  //       inner frame surround or a back-of-mat panel. This is
  //       returned as `openingRect` for the Skia renderer to draw
  //       underneath the symmetric mat band.
  //
  //   Result: regardless of artwork aspect, the user sees a literal
  //   1"/2"/4" mat band of strict uniform thickness around their
  //   artwork. Mat-size chips visibly grow/shrink this band on all
  //   four sides in lockstep.
  const artworkLayout = useMemo(() => {
    const openingRect = { x: 0, y: 0, w: openingW, h: openingH };

    // ── Hotfix 2026-07-09-e — WRAP LAYOUT MATH IN TRY/CATCH.
    //   Per production emergency directive: guard the whole
    //   layout computation so no arithmetic edge case (NaN /
    //   Infinity from a corrupt aspect ratio, division-by-zero
    //   when a template resolves with zero-width opening, etc.)
    //   can throw during a render pass and leave the parent
    //   Studio component in a mid-mount broken state — which was
    //   suspected of freezing Frame / Mat / Scale / Caption /
    //   Export tabs on the live production build. The catch
    //   collapses to a safe openingRect-fills-everything fallback
    //   so the UI stays responsive even if the numbers go weird.
    try {
      // ── NO MAT mode: artwork fills the entire opening; matRect ==
      //   openingRect so the mat layer is fully covered by the
      //   artwork. Skia renderer treats this case as "no visible mat".
      if (noMat) {
        return { matRect: openingRect, artRect: openingRect, openingRect };
      }

      // No artwork yet — render the opening filled with mat color as
      // the empty-state preview. matRect == openingRect collapses the
      // symmetric-mat overlay until artwork is loaded.
      if (
        !artworkAspect ||
        artworkAspect <= 0 ||
        !Number.isFinite(artworkAspect)
      ) {
        return { matRect: openingRect, artRect: openingRect, openingRect };
      }

      // Guard against degenerate opening dimensions (e.g. a
      // template loads with 0×0 quad while the room asset is still
      // resolving). Fall through to fill-opening fallback.
      if (
        !Number.isFinite(openingW) ||
        !Number.isFinite(openingH) ||
        openingW <= 0 ||
        openingH <= 0
      ) {
        return { matRect: openingRect, artRect: openingRect, openingRect };
      }

      // ── Step 1 — LOCKED PADDING + ASPECT-FIT + MAX-MAT CAP
      //   (sprint 2026-07-16-e). Three-tier geometry:
      //
      //     1. `template.paddingRatio` — curator-authored per-side
      //        MINIMUM mat depth [top, right, bottom, left] as
      //        fractions of min(openingW, openingH). Defines the
      //        available slot the artwork may occupy.
      //
      //     2. Aspect-fit-contain INSIDE the padded slot using the
      //        uploaded artwork's intrinsic aspect ratio. `artRect`
      //        is the largest sub-rect whose W/H matches
      //        `artworkAspect`. In this "no-cap" band the artwork
      //        is drawn at 100 % of its pixels — zero crop.
      //
      //     3. Max-mat guardrail — if aspect-fit produces mats
      //        deeper than **15 %** of the opening on ANY axis,
      //        the engine clamps `artRect` to `openingRect − 15 %`
      //        on all four sides. Result: perfectly uniform 15 %
      //        mat on every edge, with Skia `fit="cover"`
      //        producing the minimum symmetric centre-crop of the
      //        artwork on the mismatch axis. This prevents the
      //        "postage-stamp-in-a-sea-of-mat" outcome that pure
      //        aspect-fit produces for heavily aspect-mismatched
      //        art.
      //
      //   The cap is applied SYNCHRONOUSLY within this useMemo,
      //   so a fresh upload's constraint takes effect on the same
      //   render that first observes the new `artworkAspect` prop
      //   — no route round-trip or navigation refresh required.
      const refDim = Math.min(openingW, openingH);

      // ── Step 0 — MANIFEST OVERRIDE (sprint 2026-07-16-h) ───
      //   HARD escape hatch. When the curator sets
      //   `template.overrideMatPadding` in the manifest JSON,
      //   this block bypasses the dynamic aspect-fit + max-mat
      //   cap engine entirely and applies a rigid uniform mat
      //   padding on all four sides.
      //
      //   Behaviour (updated per user directive 2026-07-16-h):
      //   inside the 12 %-padded slot the artwork is drawn with
      //   **CENTER-CONTAIN scaling** — the largest sub-rect
      //   whose W/H matches `artworkAspect` that fits entirely
      //   inside the padded slot. Because Skia downstream
      //   receives `fit="cover"` on this aspect-matched rect,
      //   cover behaves as an identity stretch: NO edges are
      //   clipped, and the mat naturally shows slightly more
      //   band on the letterbox axis but never LESS than the
      //   curator-specified uniform padding on the tight axis.
      //
      //   If `artworkAspect` is unknown (no artwork uploaded
      //   yet, or aspect not computed) we fall back to the
      //   padded slot dimensions directly — the empty-state
      //   preview still respects the 12 % framing.
      const overrideFrac =
        typeof template.overrideMatPadding === "number" &&
        template.overrideMatPadding >= 0 &&
        template.overrideMatPadding < 0.5 &&
        Number.isFinite(template.overrideMatPadding)
          ? template.overrideMatPadding
          : null;
      if (overrideFrac !== null) {
        const pad = refDim * overrideFrac;
        const overrideSlotW = Math.max(1, openingW - 2 * pad);
        const overrideSlotH = Math.max(1, openingH - 2 * pad);
        // Aspect-fit-contain inside the padded slot. If aspect
        // is unknown fall back to filling the slot.
        let overrideArtW = overrideSlotW;
        let overrideArtH = overrideSlotH;
        if (
          typeof artworkAspect === "number" &&
          artworkAspect > 0 &&
          Number.isFinite(artworkAspect)
        ) {
          const overrideSlotAspect = overrideSlotW / overrideSlotH;
          if (artworkAspect >= overrideSlotAspect) {
            overrideArtW = overrideSlotW;
            overrideArtH = overrideSlotW / artworkAspect;
          } else {
            overrideArtH = overrideSlotH;
            overrideArtW = overrideSlotH * artworkAspect;
          }
        }
        const overrideSafeScale = Math.max(0.1, artworkSizeScale);
        const overrideScaledW = overrideArtW * overrideSafeScale;
        const overrideScaledH = overrideArtH * overrideSafeScale;
        const overrideArtRect = {
          x: (openingW - overrideScaledW) / 2,
          y: (openingH - overrideScaledH) / 2,
          w: overrideScaledW,
          h: overrideScaledH,
        };
        const overrideMatRect = { x: 0, y: 0, w: openingW, h: openingH };
        return {
          matRect: overrideMatRect,
          artRect: overrideArtRect,
          openingRect,
        };
      }

      // Resolve per-template padding (curator-authored) with an
      // explicit `artworkInsetFraction` override winning when the
      // Fine-Tune / power-user path supplies one.
      const explicitOverride =
        typeof artworkInsetFraction === "number" &&
        artworkInsetFraction >= 0 &&
        artworkInsetFraction !== DEFAULT_ARTWORK_INSET
          ? artworkInsetFraction
          : null;

      const pr =
        explicitOverride !== null
          ? [explicitOverride, explicitOverride, explicitOverride, explicitOverride]
          : Array.isArray(template.paddingRatio) &&
            template.paddingRatio.length === 4 &&
            template.paddingRatio.every(
              (n) => typeof n === "number" && Number.isFinite(n) && n >= 0,
            )
          ? template.paddingRatio
          : [MAT_PADDING_FRAC, MAT_PADDING_FRAC, MAT_PADDING_FRAC, MAT_PADDING_FRAC];

      const padTop = refDim * pr[0];
      const padRight = refDim * pr[1];
      const padBottom = refDim * pr[2];
      const padLeft = refDim * pr[3];

      // Padded slot dimensions = maximum bounds the artwork may
      // occupy under aspect-fit (before the max-mat cap kicks in).
      const slotW = Math.max(1, openingW - padLeft - padRight);
      const slotH = Math.max(1, openingH - padTop - padBottom);
      const slotAspect = slotW / slotH;

      // Aspect-fit-contain: choose the largest sub-rect inside the
      // slot whose W/H equals `artworkAspect`. Whichever axis of
      // the artwork is proportionally larger becomes the
      // constraint.
      let fittedW: number;
      let fittedH: number;
      if (artworkAspect >= slotAspect) {
        // Artwork is proportionally wider than slot → width-locked.
        fittedW = slotW;
        fittedH = slotW / artworkAspect;
      } else {
        // Artwork is proportionally taller than slot → height-locked.
        fittedH = slotH;
        fittedW = slotH * artworkAspect;
      }

      // ── Step 1b — MAX-MAT GUARDRAIL (sprint 2026-07-16-f) ────
      //   User directive TIGHTENED: hard ceiling of **15%** of the
      //   frame opening on ANY axis (was 20%). This ends the
      //   "shrink to a stamp" outcome that pure aspect-fit
      //   produces for aspect-mismatched artwork.
      //
      //   Rule: any time the aspect-fit above would leave a mat
      //   band deeper than 15% on any side, INSTEAD of shrinking
      //   the artwork further we clamp the artRect to
      //   `openingRect − 15%` on all four sides — producing a
      //   PERFECTLY UNIFORM 15% mat on every edge. Skia's
      //   `fit="cover"` then paints the artwork into that clamped
      //   rect while preserving its native aspect; the mismatch
      //   axis receives the minimum symmetric centre-crop needed
      //   to fill the rect. Result: landscape art in a portrait
      //   frame keeps its natural width, has its sides
      //   symmetrically cropped, and reads as a premium framed
      //   print — not a postage stamp floating in a sea of mat.
      //
      //   The curator's per-side `paddingRatio` remains the
      //   MINIMUM floor. The 15% cap is the HARD CEILING. Mats
      //   live inside `[paddingRatio, 15%]` on every side.
      //
      //   This block runs SYNCHRONOUSLY inside the render-scope
      //   useMemo — no useEffect, no ref shadow, no async
      //   lifecycle. The cap takes effect on the FIRST commit
      //   after upload; no route round-trip required.
      const MAX_MAT_FRAC = 0.15;

      // Aspect-fit visible mat depth on each axis (before cap).
      const fitSideMat = (openingW - fittedW) / 2;
      const fitTopBottomMat = (openingH - fittedH) / 2;

      const maxSideMatPx = openingW * MAX_MAT_FRAC;
      const maxTopBottomMatPx = openingH * MAX_MAT_FRAC;

      const capTriggered =
        fitSideMat > maxSideMatPx || fitTopBottomMat > maxTopBottomMatPx;

      if (capTriggered) {
        // Clamp both axes to the 15% cap → uniform mat on all
        // four sides. Skia `fit="cover"` centre-crops the
        // mismatch axis by the minimum symmetric amount needed
        // to preserve the artwork's native aspect ratio.
        fittedW = Math.max(1, openingW - 2 * maxSideMatPx);
        fittedH = Math.max(1, openingH - 2 * maxTopBottomMatPx);
      }

      // Apply the user's wallScale on the (possibly capped)
      // artwork rect, scaling about the OPENING's centre so the
      // artwork stays pleasingly centred either way.
      const safeScale = Math.max(0.1, artworkSizeScale);
      const scaledW = fittedW * safeScale;
      const scaledH = fittedH * safeScale;
      const openingCentreX = openingW / 2;
      const openingCentreY = openingH / 2;
      const artX = openingCentreX - scaledW / 2;
      const artY = openingCentreY - scaledH / 2;

      // Matboard bounds — the mat fills the entire opening; the
      // visible mat band is `openingRect − artRect` on each side.
      // The visible band on the letterbox axis will naturally be
      // deeper than the curator padding — that is the intended
      // behaviour ("mat boundaries adjust naturally to frame the
      // work cleanly"). The base four-sided minimum from
      // `paddingRatio` is always respected.
      const matW = openingW;
      const matH = openingH;
      const matX = 0;
      const matY = 0;

      // Final sanity check — any NaN/Infinity escapes the fallback.
      if (
        !Number.isFinite(scaledW) ||
        !Number.isFinite(scaledH) ||
        !Number.isFinite(matX) ||
        !Number.isFinite(matY) ||
        scaledW <= 0 ||
        scaledH <= 0
      ) {
        return { matRect: openingRect, artRect: openingRect, openingRect };
      }

      return {
        matRect: { x: matX, y: matY, w: matW, h: matH },
        artRect: { x: artX, y: artY, w: scaledW, h: scaledH },
        openingRect,
      };
    } catch (err) {
      // Layout math threw — collapse to safe fill-opening fallback.
      // Never surface a crash to the parent Studio component.
      console.warn("[TemplatedFramedPhoto] artworkLayout failed", err);
      return { matRect: openingRect, artRect: openingRect, openingRect };
    }
  }, [
    openingW,
    openingH,
    MAT_PADDING_FRAC,
    artworkAspect,
    noMat,
    artworkSizeScale,
    artworkInsetFraction,
    template.paddingRatio,
    template.overrideMatPadding,
  ]);

  // ----- Frameless-donor Fine-Tune: slide artwork in SOURCE space -----
  //
  // Roadmap §Frameless-Donor 2026-06-15-c: in frameless mode the
  // destQuad is locked to the donor frame opening (so the Skia
  // clip rect stays anchored to the room's physical wood / metal
  // border). The Fine-Tune (tx, ty, scale) transform must instead
  // be applied to the artwork's source-space rect, which the
  // homography then projects into the destQuad polygon and the
  // Group's `clip` enforces overflow: hidden — the user sees the
  // artwork pan / zoom UNDERNEATH the donor frame.
  //
  // Display→source conversion uses the destQuad's average edge
  // length so pan velocity feels natural on the user's finger
  // regardless of how far the wall is from the camera in the
  // template photograph.
  const placedArtRect = useMemo(() => {
    if (!isFrameless) return artworkLayout.artRect;
    const { tx, ty, scale: s } = placementTransform;
    const isIdentity =
      tx === 0 && ty === 0 && (s === 1 || Math.abs(s - 1) < 1e-6);
    if (isIdentity) return artworkLayout.artRect;

    // Average destQuad edge lengths (DISPLAY px) used to convert
    // finger pan velocity (display px) into source-rect px.
    const dq = baseDestQuad;
    const len = (a: readonly [number, number], b: readonly [number, number]) =>
      Math.hypot(a[0] - b[0], a[1] - b[1]);
    const avgDestW = Math.max(1, (len(dq.tl, dq.tr) + len(dq.bl, dq.br)) / 2);
    const avgDestH = Math.max(1, (len(dq.tl, dq.bl) + len(dq.tr, dq.br)) / 2);
    const srcTx = tx * (openingW / avgDestW);
    const srcTy = ty * (openingH / avgDestH);

    // Centroid-anchored uniform scale around the source-rect centre,
    // then translate. Works whether the base artRect is full-bleed
    // (frameless default) or letterboxed.
    const base = artworkLayout.artRect;
    const baseCx = base.x + base.w / 2;
    const baseCy = base.y + base.h / 2;
    const newW = base.w * s;
    const newH = base.h * s;
    const cx = openingW / 2;
    const cy = openingH / 2;
    // Anchor the scale around the source-rect centre so zooming
    // doesn't drift the artwork off-centre, then add the pan.
    const newCx = cx + (baseCx - cx) * s + srcTx;
    const newCy = cy + (baseCy - cy) * s + srcTy;
    return {
      x: newCx - newW / 2,
      y: newCy - newH / 2,
      w: newW,
      h: newH,
    };
  }, [
    isFrameless,
    placementTransform,
    artworkLayout.artRect,
    baseDestQuad,
    openingW,
    openingH,
  ]);

  // User-selected mat colour wins over the template manifest's
  // recommended colour. `matColorOverride === null` AND `noMat`
  // together collapse the mat layer entirely (the Skia leaf still
  // gets a non-null `matColor` because the empty-state still uses
  // it as the destQuad backdrop when no artwork is loaded; but
  // when artwork IS loaded, artRect = matRect so the mat is fully
  // covered).
  const matColor =
    matColorOverride !== null
      ? matColorOverride
      : resolveMatColor(template);

  const skiaProps = useMemo(
    () => ({
      templateImageUrl: template.imageUrl,
      artworkUri,
      canvasW,
      canvasH,
      destQuad,
      openingW,
      openingH,
      matRect: artworkLayout.matRect,
      openingRect: artworkLayout.openingRect,
      artRect: placedArtRect,
      matColor,
      frame: effectiveFrame,
      isFramelessTemplate: isFrameless,
      showWatermark,
      watermarkText,
      wallScale,
      // Sprint 2026-07-04 — palette-aware mat bevel colour hint.
      templateId: template.id,
      templateStyle: template.style,
      // Sprint 2026-07-05-v — Layer 3 asset URL (3-Layer Asset Stack).
      // ALWAYS absolutise against `EXPO_PUBLIC_BACKEND_URL` when the
      // manifest ships a relative `/api/uploads/…` path. In dev the
      // Expo Metro server on :3000 doesn't proxy /api → :8001, and
      // `resolveImageUrl` intentionally short-circuits in __DEV__
      // (rule #4), so we explicitly prepend the backend host here
      // to make Skia's `useImage` texture load resolve correctly.
      frameOverlayImage: (() => {
        const raw = template.frameOverlayImage;
        if (!raw) return null;
        if (/^(https?:|blob:|data:|file:)/i.test(raw)) return raw;
        const base = (process.env.EXPO_PUBLIC_BACKEND_URL || "").replace(
          /\/+$/,
          "",
        );
        return base ? `${base}${raw.startsWith("/") ? "" : "/"}${raw}` : raw;
      })(),
      // Sprint 2026-07-05 — per-template artwork blend mode
      // override. `undefined` on templates that don't set it →
      // renderer keeps its `BlendMode.Multiply` default.
      blendModeOverride: template.blendModeOverride ?? null,
    }),
    [
      template.id,
      template.style,
      template.blendModeOverride,
      template.frameOverlayImage,
      template.imageUrl,
      artworkUri,
      canvasW,
      canvasH,
      destQuad,
      openingW,
      openingH,
      artworkLayout.matRect,
      artworkLayout.openingRect,
      placedArtRect,
      matColor,
      effectiveFrame,
      isFrameless,
      showWatermark,
      watermarkText,
      wallScale,
    ],
  );

  // ── Ref-stable props passed to `<WithSkiaWeb>` (sprint 2026-07-08) ─
  //   These three were previously inline literals in the JSX tree
  //   below, which meant WithSkiaWeb's Suspense boundary reconciled
  //   on every parent state change (bottom-sheet drag, panel
  //   toggle, mat swatch hover). The heavy Skia canvas is already
  //   isolated by `React.memo(SkiaTemplateCanvas)`, but hoisting
  //   these into `useMemo` eliminates the last mile of VDOM churn
  //   in the wrapper tree.
  //
  //   `getComponent` and `opts.locateFile` have zero data
  //   dependencies — the CanvasKit wasm URL never changes at
  //   runtime, and the dynamic import is a module-level constant.
  //
  //   `fallback` only depends on the canvas dimensions (used to
  //   size the placeholder wrapper) and the platform-conditional
  //   copy — both stable per session, so we memoise on canvasW /
  //   canvasH alone.
  const skiaGetComponent = useMemo(
    () => () => import("./SkiaTemplateCanvas"),
    [],
  );
  const skiaOpts = useMemo(
    () => ({
      locateFile: (file: string) => {
        if (file.endsWith(".wasm")) {
          // Same-origin first; CanvasKit will surface its own fetch
          // errors which our `WithSkiaWeb` Suspense fallback shows.
          return `/${file}`;
        }
        return file;
      },
    }),
    [],
  );
  const fallback = useMemo(
    () => (
      <View style={[styles.wrap, { width: canvasW, height: canvasH }]}>
        <View style={styles.overlay} pointerEvents="none">
          <ActivityIndicator color="#F2EAD6" />
          <Text style={styles.overlayTxt}>
            {Platform.OS === "web" ? "Initialising renderer…" : "Loading…"}
          </Text>
        </View>
      </View>
    ),
    [canvasW, canvasH],
  );

  // Outer wrapper style — also memoised because the array + inline
  // dimension object were being rebuilt on every render, causing a
  // fresh style prop on the root `<View>`.
  const wrapStyle = useMemo(
    () => [styles.wrap, { width: canvasW, height: canvasH }],
    [canvasW, canvasH],
  );

  return (
    <View
      style={wrapStyle}
      testID={testID}
      pointerEvents="none"
    >
      <WithSkiaWeb
        // Dynamic import so the Skia runtime module is only evaluated
        // AFTER CanvasKit (wasm) has finished initialising. On native,
        // WithSkiaWeb is effectively a no-op Suspense boundary.
        getComponent={skiaGetComponent}
        // Tell CanvasKit where to find its wasm bundle. We host a copy
        // at /canvaskit.wasm (from /app/frontend/public/) so the dev
        // preview works offline; if Expo's static handler ever misses
        // the file, fall through to the public unpkg CDN. The opts
        // are no-ops on native.
        opts={skiaOpts}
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
