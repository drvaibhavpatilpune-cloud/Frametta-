import React, { memo, useMemo } from "react";
import { View, StyleSheet } from "react-native";
import { Image } from "expo-image";

import FramedPhoto from "@/src/components/FramedPhoto";
import type { FrameOption, SizePreset } from "@/src/lib/api";
import type { InteriorEnvironment } from "@/src/lib/interiorEnvironments";

/**
 * INTERIOR PREVIEW — Phase 1 composite renderer.
 *
 * Renders the user's framed artwork onto a curated photographic
 * backplate (one of the four Phase-1 environments). Composition is:
 *
 *   [backplate Image fills container]
 *   [drop-shadow View positioned where the frame will sit, offset
 *    opposite the room's light direction]
 *   [FramedPhoto rendered in exportFillMode at the placement-zone
 *    pixel dimensions, positioned over the shadow]
 *
 * No perspective warping in Phase 1 — backplates are chosen to be as
 * head-on as possible and the affine scale-and-translate keeps the
 * frame believable for moderate frame sizes. The Phase-1 placement
 * zones are intentionally modest (≤40% of backplate width) so any
 * residual perspective in the backplate is masked by the room
 * context surrounding the frame.
 *
 * ARTWORK-FIRST RULE — The frame is the visual hero; the room is
 * supporting context. Shadow is subtle (default intensity 0.16–0.32
 * depending on wall), no edge-glow, no synthetic vignettes, no
 * decorative captioning. The room is left alone.
 */

type InteriorPreviewProps = {
  environment: InteriorEnvironment;
  photoUri: string;
  photoAspect: number; // print aspect — width / height
  frame: FrameOption;
  /** PHASE I2-A — the user's chosen print size. Drives realistic
   *  scale: an 8×10 hangs noticeably smaller than a 24×36 on the
   *  same wall. Previously, every print rendered at the same size
   *  regardless of inches — which was the proven scale-realism gap. */
  size: SizePreset;
  matColor: string;
  matWidth: number;
  frameWidth: number;
  /** Width to render the preview at. Height is derived from
   *  environment.imageAspect so the backplate is never letterboxed. */
  containerWidth: number;
  /** REALISM-RECOVERY — zoom-crop level. Backplate is rendered at
   *  this multiple of the container width and clipped around the
   *  placement-zone centre. >1 zooms in (frame larger, less room
   *  visible); 1.0 disables the crop. Defaults to 1.40 for the
   *  in-dock preview; the full-screen preview uses 1.55. */
  zoom?: number;
};

/**
 * INTERIORS V2 RESET — Print-size-aware scale reference (rebalanced).
 *
 * The placement zone in each env is the MAX area (calibrated for
 * a 16×20 print — by far the most common decorative size in the
 * catalogue). The user's print width is mapped to a multiplier on
 * that zone so smaller prints hang smaller and larger prints hang
 * larger, but the default product reads HERO not postage-stamp.
 *
 *   • REF (16")    — a 16" print fills 100% of the zone
 *   • FLOOR (0.70) — even small prints (5×7, 8×10) keep ≥70% of the
 *                    zone so the artwork remains the HERO in the
 *                    composite. Previously 0.40 + REF 22 produced
 *                    postage-stamp art on the wall on every env.
 *   • CEIL  (1.10) — over-sized prints (30×40) extend slightly past
 *                    the calibrated zone but never overflow the
 *                    wall section or crop at scene edges.
 */
const PRINT_FILL_REF_INCHES = 16;
const PRINT_SCALE_FLOOR = 0.70;
const PRINT_SCALE_CEIL = 1.10;

/**
 * PHASE I2-A FIX — Normalise a SizePreset's width to inches regardless
 * of its native unit. The catalogue mixes US imperial sizes (8×10,
 * 16×20) with metric (A4, 30×40 cm); the scale calibration is
 * inch-anchored so the conversion happens once here.
 */
function sizePresetWidthInInches(size: SizePreset): number {
  switch (size.unit) {
    case "in":
      return size.width;
    case "cm":
      return size.width / 2.54;
    case "mm":
      return size.width / 25.4;
    default:
      return size.width;
  }
}

/**
 * PHASE I2-C — Helper for the per-environment shadow boxShadow color.
 * Converts a hex string + opacity into an rgba() literal. Used only
 * inside this module; kept simple (no validation) since input is
 * always from our own interiorEnvironments catalog.
 */
function hexToRgba(hex: string, alpha: number): string {
  const h = hex.replace("#", "");
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function InteriorPreviewImpl({
  environment,
  photoUri,
  photoAspect,
  frame,
  size,
  matColor,
  matWidth,
  frameWidth,
  containerWidth,
  zoom: zoomProp,
}: InteriorPreviewProps) {
  const containerHeight = containerWidth / environment.imageAspect;

  // ─── REALISM-RECOVERY: zoom-crop around the placement zone ───────
  //
  // After multiple real-device review failures the core problem was
  // identified as VISUAL HIERARCHY, not absolute pixel size: the
  // backplate-as-whole-room reads as the subject of the photograph
  // while the user's framed work reads as inserted decoration.
  //
  // The fix is to render the backplate at >1× of the visible viewport
  // and clip around the placement-zone center. This:
  //   • makes the framed work occupy 20–30% of the visible viewport
  //     (instead of <15% on portrait backplates)
  //   • reduces the room context to "what's near the frame" rather
  //     than "the whole room"
  //   • lets the curated centerX/centerY placement zones do double
  //     duty as both "where to hang" and "where to crop"
  //
  // Default zoom is 1.40 for the in-dock preview; the full-screen
  // preview may pass a tighter zoom (e.g. 1.55) so the user can
  // judge frame-to-wall integration at maximum visual clarity.
  // Per-environment `previewZoom` overrides are also supported for
  // backplates whose placement geometry benefits from a different
  // crop tightness.
  const zoom = zoomProp ?? environment.previewZoom ?? 1.40;

  // ─── Frame placement geometry ────────────────────────────────────
  //
  // REALISM-RECOVERY (zoom-crop edition).
  //
  // STEP 1 — render the backplate at `zoom × containerWidth`. Bigger
  //          than the visible viewport, so we end up cropping it.
  // STEP 2 — translate the backplate so the placement-zone CENTRE
  //          lands at the container centre. Clamp the translation so
  //          the backplate always fully covers the container (no
  //          visible gaps at any edge).
  // STEP 3 — place the framed work at the placement-zone centre on
  //          the ZOOMED backplate (its size is determined by the
  //          unchanged `maxFractionWidth/Height` × scale × zoomed
  //          backplate dimensions — so a higher zoom = a larger
  //          frame in absolute pixels).
  // STEP 4 — render BOTH backplate image and framed work inside a
  //          single absolutely-positioned layer that is translated
  //          by (backplateLeft, backplateTop); the visible container
  //          is `overflow: hidden`, which gives us the crop.
  //
  // The fitted frame inherits the zoom multiplier — that is the
  // whole point. The mfW values in `interiorEnvironments.ts` remain
  // the source of truth for "how much of the wall does the frame
  // occupy"; zoom amplifies that on screen.
  const geometry = useMemo(() => {
    const fp = environment.framePlacement;
    const widthInches = sizePresetWidthInInches(size);
    const sizeScale = Math.min(
      PRINT_SCALE_CEIL,
      Math.max(PRINT_SCALE_FLOOR, widthInches / PRINT_FILL_REF_INCHES),
    );
    // Zoomed backplate dimensions.
    const bpW = containerWidth * zoom;
    const bpH = bpW / environment.imageAspect;

    // Placement-zone CENTRE in zoomed-backplate coords.
    const zoneCx = fp.centerX * bpW;
    const zoneCy = fp.centerY * bpH;

    // Translate the backplate inside the visible container so the
    // placement-zone centre lands at container centre. CLAMP so the
    // backplate always covers the container — no empty edges.
    const cW = containerWidth;
    const cH = containerHeight;
    const rawLeft = cW / 2 - zoneCx;
    const rawTop = cH / 2 - zoneCy;
    const minLeft = cW - bpW; // negative
    const maxLeft = 0;
    const minTop = cH - bpH; // negative
    const maxTop = 0;
    const bpLeft = Math.min(maxLeft, Math.max(minLeft, rawLeft));
    const bpTop = Math.min(maxTop, Math.max(minTop, rawTop));

    // Frame outer dimensions in zoomed-backplate coords. mfW/mfH are
    // fractions of the (zoomed) backplate.
    const zoneW = bpW * fp.maxFractionWidth * sizeScale;
    const zoneH = bpH * fp.maxFractionHeight * sizeScale;
    const frameAspect = photoAspect;
    let frameOuterW: number;
    let frameOuterH: number;
    if (zoneW / zoneH > frameAspect) {
      frameOuterH = zoneH;
      frameOuterW = frameOuterH * frameAspect;
    } else {
      frameOuterW = zoneW;
      frameOuterH = frameOuterW / frameAspect;
    }

    return {
      bpW,
      bpH,
      bpLeft,
      bpTop,
      frameOuterW,
      frameOuterH,
      // Frame top-left in ZOOMED BACKPLATE coords (we render the frame
      // inside the same absolutely-positioned layer as the backplate
      // image, so positions are backplate-local, not container-local).
      frameLeftInBp: zoneCx - frameOuterW / 2,
      frameTopInBp: zoneCy - frameOuterH / 2,
    };
  }, [
    containerWidth,
    containerHeight,
    environment.framePlacement,
    environment.imageAspect,
    photoAspect,
    size,
    zoom,
  ]);

  // ─── Cast shadow geometry ────────────────────────────────────────
  //
  // INTERIORS V2 RESET — TWO-LAYER SHADOW for physical anchoring.
  //
  // The "sticker look" problem traces to a single missing physical
  // cue: a real frame on a wall casts BOTH a soft directional cast
  // shadow AND a tight contact shadow where the frame's back edge
  // meets the wall surface. Without the contact shadow, even a
  // perfectly-tuned cast shadow reads as a layered overlay rather
  // than a physically present object.
  //
  // Layer 1 — CONTACT shadow (universal across envs):
  //   • offset 0 / +1px → directly under and slightly below the
  //     frame's bottom edge, simulating the frame's depth touching
  //     the wall
  //   • blur 2px → tight, hard near-edge feathering
  //   • color rgba(0,0,0,0.22) → restrained neutral
  // This layer is the same for every env because frame depth doesn't
  // change with the room — every wall mount produces this same
  // physical contact cue.
  //
  // Layer 2 — CAST shadow (per-env, from shadowProfile):
  //   • offset opposite the room's light direction
  //   • blur, color, opacity per env (Phase I2-C tuning)
  // This layer is the directional cast we tuned previously.
  //
  // The combination reads as "frame physically mounted on this
  // specific wall under this specific light" — which is the precise
  // perception needed to defeat the sticker effect.
  const shadowStyle = useMemo(() => {
    const profile = environment.shadowProfile;
    const lightRad = (environment.lightAngleDeg * Math.PI) / 180;
    const dirX = -Math.sin(lightRad);
    const dirY = Math.cos(lightRad);
    const longest = Math.max(geometry.frameOuterW, geometry.frameOuterH);
    const off = longest * profile.offset;
    const castX = Math.round(dirX * off * 100) / 100;
    const castY = Math.round(dirY * off * 100) / 100;
    const cast = `${castX}px ${castY}px ${profile.blur}px 0px ${hexToRgba(
      profile.color,
      profile.opacity,
    )}`;
    // Layer 1 — CONTACT shadow (universal across envs):
    //   • offset 0 / +2px → directly under the frame, simulating the
    //     frame's depth touching the wall
    //   • blur 4px → tight feathering, but not hard-edged
    //   • color rgba(0,0,0,0.32) → restrained but DEFINITIVELY
    //     anchoring — strong enough to defeat the sticker effect on
    //     light walls (gallery, scandi) and dark walls (charcoal).
    // The contact-shadow opacity was increased from the original
    // 0.22 to 0.32 after the real-device review identified residual
    // sticker-look across every env. This single change is what
    // physically anchors the frame to the wall surface.
    const contact = `0px 2px 4px 0px rgba(0,0,0,0.32)`;
    return {
      // CSS box-shadow accepts multiple comma-separated layers — RN
      // ≥ 0.76 parses this on iOS / Android / web. Render order:
      // first layer is OUTERMOST. We put contact FIRST (close to
      // frame, on top) and cast SECOND (further from frame).
      boxShadow: `${contact}, ${cast}`,
    } as const;
  }, [environment, geometry]);

  return (
    <View
      style={[
        styles.container,
        { width: containerWidth, height: containerHeight },
      ]}
    >
      {/* ─── FRAME-REPLACEMENT BRANCH (Option B architecture) ────────
          When an environment supplies a `frameReplacement` spec, the
          rendering pipeline is FUNDAMENTALLY different: the backplate
          is a photograph of an already-installed frame on a wall, and
          we composite the user's photo INSIDE the photographed
          frame's inner-art rectangle. The digital FrameOption is NOT
          rendered — the photograph supplies the frame, shadow, wall
          contact, light direction and perspective.
          For axis-aligned (head-on) frames we just absolute-position
          the user's image into the inner-art rect — no transforms, no
          perspective math, no synthetic shadow. The whole realism
          story is "what's in the JPG", which is the entire point. */}
      {environment.frameReplacement?.kind === "axis-aligned" ? (
        (() => {
          // FRAME-REPLACEMENT BRANCH (Option B) with frame-centred crop.
          //
          // The previous PoC just rendered the full backplate at
          // letterbox-fit, which surrounded the frame with empty wall
          // and made the artwork read as small. This branch now zooms
          // the backplate so the FRAME ITSELF occupies the target
          // share of the visible viewport.
          //
          // We compute a crop window whose dimensions are a chosen
          // multiple of the inner-art rectangle (so the frame + a
          // generous margin of surrounding wall remain visible), then
          // scale that crop window to fit the container.
          const r = environment.frameReplacement.innerArt;
          const innerW = (r.right - r.left); // in backplate fractions
          const innerH = (r.bottom - r.top);
          const innerCx = (r.left + r.right) / 2;
          const innerCy = (r.top + r.bottom) / 2;
          // Crop window must respect BOTH dimensions: the inner art
          // must fit horizontally AND vertically with margin. For a
          // landscape backplate (1.5) holding a portrait inner art,
          // the binding constraint is usually vertical. We compute the
          // minimum cropW that satisfies both, then clamp to [0,1].
          //   horizontal floor: innerW × MARGIN
          //   vertical floor:   innerH × imageAspect × MARGIN
          //                     (because cropH = cropW/imageAspect)
          // STABILIZATION PASS — one consistent rule for every approved
          // environment. The MARGIN constant is the ONLY knob that
          // governs how much wall context surrounds the framed work.
          // It is intentionally applied identically to all three
          // environments so the user experiences ONE consistent
          // compositing behavior — not a per-env tuning matrix.
          //
          // MARGIN = 1.30 — gives ~15% atmospheric rim on each side of
          // the frame in the visible preview. The framed work fills
          // ~77% of viewport width (1/1.30) — large enough for the
          // user to judge frame realism, scale, and placement quality
          // on a phone screen, while preserving enough wall context
          // for the room to read as a believable space.
          //
          // Calibration math (per env):
          //   Living Room Hero    inner 0.461 → crop 0.599 → frame 77%
          //   Warm Console (new)  inner 0.570 → crop 0.741 → frame 77%
          //   Charcoal            inner 0.458 → crop 0.596 → frame 77%
          //
          // All three converge on the SAME visual frame-fill ratio,
          // proving the rule is consistent. Per-environment variance
          // now lives only in the data (innerArt rectangles), not in
          // the compositing behavior.
          //
          // Previous value: 1.60 (frame 62% fill). Loosened crop made
          // the framed work read as inserted decoration rather than
          // the hero of the composition — user-reported as "preview
          // too small to judge realism".
          const MARGIN = 1.30;
          const cropWFromHoriz = innerW * MARGIN;
          const cropWFromVert = innerH * environment.imageAspect * MARGIN;
          const cropW = Math.min(1.0, Math.max(cropWFromHoriz, cropWFromVert));
          const cropH = cropW / environment.imageAspect;
          // Clamp crop window to stay inside [0,1] in backplate coords.
          const cropL = Math.max(0, Math.min(1 - cropW, innerCx - cropW / 2));
          const cropT = Math.max(0, Math.min(1 - cropH, innerCy - cropH / 2));
          // Backplate is rendered at containerWidth / cropW so that
          // the crop window fills the container horizontally; since
          // cropH = cropW/imageAspect, it also fills vertically.
          const bpRenderW = containerWidth / cropW;
          const bpRenderH = bpRenderW / environment.imageAspect;
          const bpLeft = -cropL * bpRenderW;
          const bpTop = -cropT * bpRenderH;
          // Inner-art rectangle in container-screen coordinates.
          const photoLeft = (r.left - cropL) * bpRenderW;
          const photoTop = (r.top - cropT) * bpRenderH;
          const photoW = innerW * bpRenderW;
          const photoH = innerH * bpRenderH;
          return (
            <View
              style={{
                position: "absolute",
                left: 0,
                top: 0,
                width: containerWidth,
                height: containerHeight,
              }}
              pointerEvents="none"
            >
              <Image
                source={{ uri: environment.imageUri }}
                style={{
                  position: "absolute",
                  left: bpLeft,
                  top: bpTop,
                  width: bpRenderW,
                  height: bpRenderH,
                }}
                contentFit="cover"
                cachePolicy="memory-disk"
                // COLOR-CONSISTENCY FIX — see comment block below the
                // user-photo Image. The backplate transition is also
                // disabled so the wall is never partially-faded during
                // a captureRef, which would let the user photo blend
                // against the page background and shift its perceived
                // colors.
                transition={0}
                // EXPLICIT ARTWORK-COLOR PROTECTION — we never want
                // any tint or color blend applied to the source image.
                // Cleared `tintColor` is the React Native default but
                // we state it for archival clarity.
                tintColor={undefined}
              />
              <Image
                source={{ uri: photoUri }}
                style={{
                  position: "absolute",
                  left: photoLeft,
                  top: photoTop,
                  width: photoW,
                  height: photoH,
                  // COLOR-CONSISTENCY FIX — explicit opaque background.
                  // Without an opaque backing, if the image takes even
                  // a single frame to finish decoding, the room behind
                  // bleeds through the photo and the captureRef can
                  // pick up a partial composite (warm wall × cool
                  // photo = cooler reading on export). Setting an
                  // opaque #000 backing under the photo's pixels
                  // ensures the photo's chroma is the only thing the
                  // ViewShot ever sees inside the inner-art rect.
                  backgroundColor: "#000",
                }}
                contentFit="cover"
                cachePolicy="memory-disk"
                // COLOR-CONSISTENCY FIX — transitions are a known
                // source of mid-decode alpha-blend with whatever is
                // rendered behind the image. The eager-mount export
                // path may fire captureRef before a 120ms fade-in
                // completes, which would composite partially-faded
                // user photo over the backplate wall. Setting
                // transition={0} forces the photo to appear at full
                // alpha the moment it's decoded, so the captured
                // pixels are exactly the user's pixels — no tint
                // mixing in from the environment. (Per user mandate:
                // "User artwork colors must remain unchanged between
                // editor, preview, and export.")
                transition={0}
                tintColor={undefined}
              />
            </View>
          );
        })()
      ) : (
      // ─── LEGACY ZOOM-CROP / COMPOSITE BRANCH ─────────────────
      // (Used by all envs that have NOT migrated to the
      //  frame-replacement architecture. Kept for backwards
      //  compatibility during the catalogue migration phase.)
      <View
        style={{
          position: "absolute",
          left: geometry.bpLeft,
          top: geometry.bpTop,
          width: geometry.bpW,
          height: geometry.bpH,
        }}
        pointerEvents="none"
      >
        <Image
          source={{ uri: environment.imageUri }}
          style={styles.backplate}
          contentFit="cover"
          cachePolicy="memory-disk"
          transition={120}
        />

        {/* PHASE I2-C — Per-environment cast shadow.
            Implemented as `boxShadow` on the frame slot wrapper. */}
        <View
          style={[
            styles.framedSlot,
            shadowStyle,
            {
              left: geometry.frameLeftInBp,
              top: geometry.frameTopInBp,
              width: geometry.frameOuterW,
              height: geometry.frameOuterH,
            },
          ]}
          pointerEvents="none"
        >
          <FramedPhoto
            photoUri={photoUri}
            frame={frame}
            containerWidth={geometry.frameOuterW}
            containerHeight={geometry.frameOuterH}
            aspect={photoAspect}
            matWidth={matWidth}
            matColor={matColor}
            frameWidth={frameWidth}
            photoAspect={photoAspect}
            exportFillMode
            showShadow={false /* shadow is rendered by us via boxShadow */}
            showGlassReflection
          />
        </View>

        {/* PHASE I1 — Subtle environmental color spill (frame-area only). */}
        {environment.colorGrading.spillOpacity > 0 ? (
          <View
            pointerEvents="none"
            style={[
              styles.spillPlate,
              {
                left: geometry.frameLeftInBp,
                top: geometry.frameTopInBp,
                width: geometry.frameOuterW,
                height: geometry.frameOuterH,
                backgroundColor: environment.colorGrading.spillColor,
                opacity: environment.colorGrading.spillOpacity,
              },
            ]}
            testID={`interior-spill-${environment.id}`}
          />
        ) : null}
      </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: "relative",
    overflow: "hidden",
    backgroundColor: "#000", // letterbox color if image is loading
  },
  backplate: {
    position: "absolute",
    top: 0,
    left: 0,
    width: "100%",
    height: "100%",
  },
  // PHASE I2-C — shadow now rendered via cross-platform `boxShadow`
  // applied directly to `framedSlot`, so no separate shadowPlate style.
  framedSlot: {
    position: "absolute",
  },
  // PHASE I1 — Subtle environmental color spill plate. Mounted at the
  // exact same coords/size as the framedSlot so the ambient tint
  // covers the entire framed composite. Opacity is controlled per
  // env (0.0–0.06) from interiorEnvironments.colorGrading.
  spillPlate: {
    position: "absolute",
  },
});

export default memo(InteriorPreviewImpl);
