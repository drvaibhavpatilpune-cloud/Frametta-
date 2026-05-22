import React, { memo, useMemo } from "react";
import { View, StyleSheet, ImageBackground } from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { Shadows } from "@/src/lib/theme";
import type { FrameOption } from "@/src/lib/api";

// Material overlay textures (reused from backend asset library) for realistic grain/brushing.
const WOOD_GRAIN_URL =
  "https://static.prod-images.emergentagent.com/jobs/55c0d61d-c36c-423f-8634-94e04248b6b0/images/b680ff5ba3a2d2ef0a7c2414a75fe3bdbd597e63032d72d0879ef0627d9bacc0.png";
const METAL_BRUSH_URL =
  "https://static.prod-images.emergentagent.com/jobs/55c0d61d-c36c-423f-8634-94e04248b6b0/images/692bdfd6738d26e5d2f3f419d57a035bbc29236defc35868cb9b048cf0d3ee6b.png";

export type PhotoTransform = {
  zoom: number; // 0.5 - 3
  panX: number; // -1..1 (fraction of width)
  panY: number; // -1..1
  rotate: number; // degrees (visual extra rotation; persisted rotation is baked into URI)
  fit: "cover" | "contain";
  blurBg: boolean;
  perspective: number; // -15..15 degrees (TILT Y axis — pitch up/down)
  perspectiveY: number; // -15..15 degrees (TILT X axis — yaw left/right)
  brightness: number; // 0..2 (1 = neutral)
  warmth: number; // -1..1 (0 = neutral, + warm/amber, - cool/blue)
};

export const DEFAULT_PHOTO_TRANSFORM: PhotoTransform = {
  zoom: 1,
  panX: 0,
  panY: 0,
  rotate: 0,
  fit: "cover",
  blurBg: false,
  perspective: 0,
  perspectiveY: 0,
  brightness: 1,
  warmth: 0,
};

type Props = {
  photoUri: string | null;
  frame: FrameOption;
  containerWidth: number;
  /**
   * Optional max outer height budget. Only consulted when
   * `photoLockedLayout=true` so the composition can be uniformly scaled down
   * to fit both axes.
   */
  containerHeight?: number;
  aspect: number; // width / height of the frame (size preset)
  matWidth?: number;
  frameWidth?: number;
  showShadow?: boolean;
  showGlassReflection?: boolean;
  photoTransform?: PhotoTransform;
  /**
   * Optional original photo aspect ratio (w/h). Used by the dynamic mat
   * intelligence to shrink the mat when the photo is portrait/tall so the
   * artwork stays the visual hero (the user's photo, not the white border).
   */
  photoAspect?: number;
  /**
   * Photo-Locked Additive Layout (the architectural fix for the
   * "artwork shrinks when I change the frame" UX bug).
   *
   * When TRUE:
   *   - The photo window is dimensioned first from (containerWidth, aspect).
   *   - Frame + mat are then added as OUTER padding around the photo.
   *   - If the resulting outer composition exceeds the (containerWidth,
   *     containerHeight) budget, the whole composition is uniformly scaled
   *     down — but the photo aspect, focal point, zoom, and pan are
   *     preserved exactly. Composition inside the photo is INVARIANT under
   *     frame/mat/style changes.
   *
   * When FALSE (default — backward compatible):
   *   - The outer dimensions are fixed to (containerWidth, containerWidth/aspect)
   *     and the photo shrinks as frame/mat grow inward. Kept for tiny
   *     catalogue swatches & thumbnail previews where this is the desired
   *     behaviour.
   */
  photoLockedLayout?: boolean;
};

const BASE_REF = 320;

/**
 * Artwork-Priority Layout Engine.
 *
 * Guarantees the photo always occupies at least MIN_PHOTO_RATIO of the
 * container width. When the chosen frame + mat would consume too much, both
 * are proportionally scaled down so the artwork stays the visual hero across
 * frame / mat / style changes. This kills the "my photo keeps shrinking when
 * I switch frames" UX bug — frames now adapt around the artwork, not the
 * reverse.
 *
 * Returns adjusted (fw, mw) such that:
 *   container - 2*(fw + mw) >= container * MIN_PHOTO_RATIO
 *
 * @param fwBase  desired frame thickness in px (per side, already scaled)
 * @param mwBase  desired mat thickness in px (per side, already scaled)
 * @param container container width in px
 */
const MIN_PHOTO_RATIO = 0.62; // artwork must always be ≥62% of the container
function applyArtworkPriority(
  fwBase: number,
  mwBase: number,
  container: number,
): { fw: number; mw: number } {
  const maxFurniture = container * (1 - MIN_PHOTO_RATIO);
  const requested = 2 * (fwBase + mwBase);
  if (requested <= maxFurniture) return { fw: fwBase, mw: mwBase };
  // Frame and mat together exceed the allowed share — scale BOTH down
  // proportionally so their visual relationship is preserved.
  const factor = maxFurniture / requested;
  return { fw: fwBase * factor, mw: mwBase * factor };
}
function computeEffectiveMat(
  baseMat: number,
  containerWidth: number,
  frameWidthPx: number,
  frameProfile: string | undefined,
  photoAspect: number | undefined,
): number {
  if (!baseMat) return 0;
  if (frameProfile === "floating" || frameProfile === "shadow-box") return 0;
  let mw = baseMat;
  if (photoAspect && photoAspect > 0) {
    if (photoAspect < 0.75) {
      // very tall portrait → cut mat significantly
      mw = baseMat * 0.6;
    } else if (photoAspect < 1.0) {
      // portrait
      mw = baseMat * 0.75;
    }
  }
  // Never let mat consume more than half the inside area
  const maxAllowed = Math.max(0, (containerWidth - 2 * frameWidthPx) * 0.25);
  return Math.min(mw, maxAllowed);
}

/** Realistic framed-photo renderer. Memoized to avoid re-render on parent state changes. */
function FramedPhotoImpl({
  photoUri,
  frame,
  containerWidth,
  containerHeight,
  aspect,
  matWidth,
  frameWidth,
  showShadow = true,
  showGlassReflection = true,
  photoTransform,
  photoAspect,
  photoLockedLayout = false,
}: Props) {
  const t = photoTransform ?? DEFAULT_PHOTO_TRANSFORM;

  // -----------------------------------------------------------------------
  // LAYOUT MODEL
  //
  // Two layout modes share this component:
  //
  // (A) photoLockedLayout = TRUE   — "additive" layout, used by the editor &
  //     wall-preview. Photo window is dimensioned FIRST from the print aspect.
  //     Frame + mat are added OUTSIDE the photo. The whole composition is
  //     uniformly scaled to fit (containerWidth, containerHeight). The
  //     consequence: switching frame style / mat width never changes what's
  //     visible inside the photo — composition is invariant.
  //
  // (B) photoLockedLayout = FALSE  — legacy "outer-locked" layout, used by
  //     small catalogue swatches & thumbnails. Outer dimensions are fixed to
  //     (containerWidth, containerWidth/aspect); the photo shrinks inward as
  //     frame/mat grow. Preserved for thumbnail visual identity.
  // -----------------------------------------------------------------------

  const layout = useMemo(() => {
    const isCanvas = frame.style === "canvas";
    const isGlass = frame.style === "glass";
    const isTexture = frame.style === "texture" && !!frame.textureUrl;
    const isMetallic = frame.style === "metallic";

    if (photoLockedLayout) {
      // ----- PHOTO-LOCKED ADDITIVE LAYOUT -----
      // 1. Provisional photo window = whole budget (we will shrink uniformly later)
      const photoBaseW = containerWidth;
      const photoBaseH = photoBaseW / aspect;
      // 2. Frame & mat at this base scale
      const baseScale = photoBaseW / BASE_REF;
      const rawFw = (frameWidth ?? frame.defaultWidth) * baseScale;
      const baseMat = ((matWidth ?? frame.matWidth) || 0) * baseScale;
      // Dynamic mat intelligence (portrait shrink, profile rules) — compute
      // against the *photo* width, not the outer width, so behaviour is
      // stable across frame swaps.
      const rawMw = computeEffectiveMat(baseMat, photoBaseW, rawFw, (frame as any).profile, photoAspect);
      // 3. Provisional outer dims = photo + 2*(frame+mat) on each side
      const outerWNatural = photoBaseW + 2 * (rawFw + rawMw);
      const outerHNatural = photoBaseH + 2 * (rawFw + rawMw);
      // 4. Uniform downscale to fit (containerWidth, containerHeight) budget.
      //    We never enlarge above natural (scale capped at 1).
      const heightBudget = containerHeight ?? outerHNatural;
      const scale = Math.min(
        containerWidth / outerWNatural,
        heightBudget / outerHNatural,
        1,
      );
      const photoW = photoBaseW * scale;
      const photoH = photoBaseH * scale;
      const fw = rawFw * scale;
      const mw = rawMw * scale;
      const outerW = photoW + 2 * (fw + mw);
      const outerH = photoH + 2 * (fw + mw);
      return {
        outerW,
        outerH,
        photoW,
        photoH,
        fw,
        mw,
        isCanvas,
        isGlass,
        isTexture,
        isMetallic,
      };
    }

    // ----- LEGACY OUTER-LOCKED LAYOUT (swatches/thumbnails) -----
    const w = containerWidth;
    const h = w / aspect;
    const scale = w / BASE_REF;
    const rawFw = (frameWidth ?? frame.defaultWidth) * scale;
    const baseMat = ((matWidth ?? frame.matWidth) || 0) * scale;
    const rawMw = computeEffectiveMat(baseMat, w, rawFw, (frame as any).profile, photoAspect);
    const { fw, mw } = applyArtworkPriority(rawFw, rawMw, w);
    // Derive photo window from outer minus borders so the new transform math
    // also works in legacy mode (translateX/Y reference photo window, never
    // the inner "frame area").
    const photoW = Math.max(1, w - 2 * (fw + (isCanvas ? 0 : mw)));
    const photoH = Math.max(1, h - 2 * (fw + (isCanvas ? 0 : mw)));
    return {
      outerW: w,
      outerH: h,
      photoW,
      photoH,
      fw,
      mw,
      isCanvas,
      isGlass,
      isTexture,
      isMetallic,
    };
  }, [
    containerWidth,
    containerHeight,
    aspect,
    frame,
    matWidth,
    frameWidth,
    photoAspect,
    photoLockedLayout,
  ]);

  const { outerW: w, outerH: h, photoW, photoH, fw, mw, isCanvas, isGlass, isTexture, isMetallic } = layout;

  const outerShadowStyle = useMemo(() => {
    if (!showShadow) return undefined;
    return Shadows.artwork;
  }, [showShadow]);

  const photoTransformStyle = useMemo(() => {
    // Translate is expressed as a fraction of the STABLE photo window — so
    // pan / zoom stay anchored to the same image content even when frame or
    // mat thickness changes (composition-preserving, the whole point of the
    // photo-locked layout).
    return {
      transform: [
        { translateX: t.panX * photoW * 0.5 },
        { translateY: t.panY * photoH * 0.5 },
        { scale: t.zoom },
        { rotate: `${t.rotate}deg` },
        { perspective: 800 },
        { rotateX: `${t.perspective}deg` },
        { rotateY: `${t.perspectiveY}deg` },
      ] as any,
    };
  }, [t.panX, t.panY, t.zoom, t.rotate, t.perspective, t.perspectiveY, photoW, photoH]);

  // Color adjustment overlays — brightness & warmth.
  // Approximation via blended overlay layers (no shader required).
  const adjustmentOverlays = useMemo(() => {
    const layers: React.ReactNode[] = [];
    // Brightness: <1 darken, >1 lift highlights
    if (t.brightness < 1) {
      const a = Math.min(0.55, (1 - t.brightness) * 0.7);
      layers.push(
        <View
          key="bri-dn"
          pointerEvents="none"
          style={[StyleSheet.absoluteFillObject, { backgroundColor: `rgba(0,0,0,${a})` }]}
        />,
      );
    } else if (t.brightness > 1) {
      const a = Math.min(0.35, (t.brightness - 1) * 0.35);
      layers.push(
        <View
          key="bri-up"
          pointerEvents="none"
          style={[StyleSheet.absoluteFillObject, { backgroundColor: `rgba(255,255,255,${a})` }]}
        />,
      );
    }
    // Warmth: + amber, - cool blue
    if (t.warmth !== 0) {
      const a = Math.min(0.4, Math.abs(t.warmth) * 0.32);
      const color =
        t.warmth > 0
          ? `rgba(255,170,70,${a})` // amber wash
          : `rgba(70,140,210,${a})`; // cool blue wash
      layers.push(
        <View
          key="warmth"
          pointerEvents="none"
          style={[StyleSheet.absoluteFillObject, { backgroundColor: color }]}
        />,
      );
    }
    return layers;
  }, [t.brightness, t.warmth]);

  const renderInterior = () => {
    const profile = (frame as any).profile ?? "flat";
    const linerColor = (frame as any).linerColor ?? null;
    const linerWidth = ((frame as any).linerWidth ?? 0) * (w / BASE_REF);
    const liner2Color = (frame as any).liner2Color ?? null;
    const liner2Width = ((frame as any).liner2Width ?? 0) * (w / BASE_REF);
    const interior = (
      <View
        style={{
          width: "100%",
          height: "100%",
          backgroundColor: frame.matColor,
          padding: isCanvas ? 0 : mw,
          position: "relative",
        }}
      >
        {!isCanvas && mw > 4 && (
          <>
            <LinearGradient
              pointerEvents="none"
              colors={["rgba(0,0,0,0.18)", "rgba(0,0,0,0)"]}
              start={{ x: 0.5, y: 0 }}
              end={{ x: 0.5, y: 1 }}
              style={{ position: "absolute", left: mw, right: mw, top: mw, height: Math.min(10, mw * 0.5) }}
            />
            <LinearGradient
              pointerEvents="none"
              colors={["rgba(0,0,0,0)", "rgba(0,0,0,0.10)"]}
              start={{ x: 0.5, y: 0 }}
              end={{ x: 0.5, y: 1 }}
              style={{ position: "absolute", left: mw, right: mw, bottom: mw, height: Math.min(8, mw * 0.4) }}
            />
          </>
        )}
        {/* SCOOP overlay — concave shadow ring around the mat for carved-scoop frames */}
        {profile === "scoop" && !isCanvas && mw > 6 && (
          <>
            <LinearGradient
              pointerEvents="none"
              colors={["rgba(0,0,0,0.32)", "rgba(0,0,0,0)"]}
              start={{ x: 0.5, y: 0 }}
              end={{ x: 0.5, y: 1 }}
              style={{ position: "absolute", left: 0, right: 0, top: 0, height: mw * 0.65 }}
            />
            <LinearGradient
              pointerEvents="none"
              colors={["rgba(0,0,0,0)", "rgba(0,0,0,0.18)"]}
              start={{ x: 0.5, y: 0 }}
              end={{ x: 0.5, y: 1 }}
              style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: mw * 0.5 }}
            />
            <LinearGradient
              pointerEvents="none"
              colors={["rgba(0,0,0,0.18)", "rgba(0,0,0,0)"]}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={{ position: "absolute", top: 0, bottom: 0, left: 0, width: mw * 0.5 }}
            />
            <LinearGradient
              pointerEvents="none"
              colors={["rgba(0,0,0,0)", "rgba(0,0,0,0.18)"]}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={{ position: "absolute", top: 0, bottom: 0, right: 0, width: mw * 0.5 }}
            />
          </>
        )}
        {/* Smart composition preservation: when the user's cropped photo aspect
            differs noticeably from the frame's size aspect, switch to "contain"
            fit so the entire crop stays visible (letterboxed). The gap is
            filled with the mat color — this is how real galleries handle
            non-matching aspects and preserves the user's intentional crop. */}
        {(() => {
          // Decide effective fit: respect user's t.fit unless preserving composition is needed.
          const aspectDelta =
            photoAspect && aspect ? Math.abs(photoAspect - aspect) / aspect : 0;
          // If user explicitly chose cover and aspects roughly match, use cover.
          // Otherwise prefer contain to preserve the crop composition.
          const adaptiveFit =
            photoAspect && aspectDelta > 0.05 ? "contain" : t.fit;
          // Inner background: when we're in contain mode the gap should be the
          // mat colour (gallery letterbox), not black, so the photo doesn't
          // visually float on a void.
          const innerBg = adaptiveFit === "contain" ? frame.matColor : "#000";
          return (
            <View style={{ flex: 1, backgroundColor: innerBg, overflow: "hidden" }}>
              {photoUri ? (
                <>
                  {t.blurBg && (
                    <Image
                      source={{ uri: photoUri }}
                      style={[StyleSheet.absoluteFillObject, { opacity: 0.85 }]}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                      blurRadius={32}
                      recyclingKey={`bg-${photoUri.slice(-32)}`}
                    />
                  )}
                  <Image
                    source={{ uri: photoUri }}
                    style={[{ width: "100%", height: "100%" }, photoTransformStyle]}
                    contentFit={adaptiveFit}
                    cachePolicy="memory-disk"
                    transition={120}
                    recyclingKey={`fg-${photoUri.slice(-32)}`}
                  />
                  {adjustmentOverlays}
                  {showGlassReflection && !isCanvas && (
                <>
                  {/* Primary diagonal sheen — soft, broad */}
                  <LinearGradient
                    pointerEvents="none"
                    colors={[
                      "rgba(255,255,255,0.22)",
                      "rgba(255,255,255,0.04)",
                      "rgba(255,255,255,0)",
                    ]}
                    locations={[0, 0.42, 0.72]}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={StyleSheet.absoluteFillObject}
                  />
                  {/* Counter sheen — narrow secondary specular band across the photo */}
                  <LinearGradient
                    pointerEvents="none"
                    colors={[
                      "rgba(255,255,255,0)",
                      "rgba(255,255,255,0.10)",
                      "rgba(255,255,255,0)",
                    ]}
                    locations={[0.55, 0.66, 0.78]}
                    start={{ x: 0, y: 1 }}
                    end={{ x: 1, y: 0 }}
                    style={StyleSheet.absoluteFillObject}
                  />
                  {/* Corner vignette — subtle ambient occlusion at the photo's opposite corner */}
                  <LinearGradient
                    pointerEvents="none"
                    colors={["rgba(0,0,0,0)", "rgba(0,0,0,0.16)"]}
                    locations={[0.68, 1]}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={StyleSheet.absoluteFillObject}
                  />
                </>
              )}
            </>
          ) : (
            <View style={styles.placeholder} />
          )}
        </View>
          );
        })()}
      </View>
    );

    // Wrap interior in liner(s) for stepped/scoop profiles.
    let wrapped: React.ReactNode = interior;
    if ((profile === "stepped" || profile === "scoop") && linerColor && linerWidth > 0) {
      wrapped = (
        <View style={{ padding: linerWidth, backgroundColor: linerColor }}>
          {/* subtle highlight on liner top */}
          <LinearGradient
            pointerEvents="none"
            colors={["rgba(255,255,255,0.15)", "rgba(255,255,255,0)"]}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={{ position: "absolute", left: 0, right: 0, top: 0, height: Math.max(1, linerWidth * 0.5) }}
          />
          {wrapped}
        </View>
      );
      // Optional second (outer) liner — for elite double-step heritage frames.
      if (liner2Color && liner2Width > 0) {
        wrapped = (
          <View style={{ padding: liner2Width, backgroundColor: liner2Color }}>
            <LinearGradient
              pointerEvents="none"
              colors={["rgba(255,255,255,0.10)", "rgba(255,255,255,0)"]}
              start={{ x: 0.5, y: 0 }}
              end={{ x: 0.5, y: 1 }}
              style={{ position: "absolute", left: 0, right: 0, top: 0, height: Math.max(1, liner2Width * 0.5) }}
            />
            {wrapped}
          </View>
        );
      }
      return wrapped;
    }
    // PROFILE: "floating" — small dark gap around the mat that creates a "shadow box" feel.
    if (profile === "floating") {
      return (
        <View style={{ padding: 3, backgroundColor: linerColor ?? "#000" }}>
          {interior}
        </View>
      );
    }
    // PROFILE: "shadow-box" — pronounced floating gap with inner shadow depth.
    if (profile === "shadow-box") {
      const gap = Math.max(6, fw * 0.6);
      return (
        <View style={{ padding: gap, backgroundColor: linerColor ?? "#0A0A0A", position: "relative" }}>
          <LinearGradient
            pointerEvents="none"
            colors={["rgba(0,0,0,0.55)", "rgba(0,0,0,0)"]}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={{ position: "absolute", left: gap, right: gap, top: gap, height: gap * 0.9 }}
          />
          <LinearGradient
            pointerEvents="none"
            colors={["rgba(0,0,0,0)", "rgba(0,0,0,0.35)"]}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={{ position: "absolute", left: gap, right: gap, bottom: gap, height: gap * 0.7 }}
          />
          {interior}
        </View>
      );
    }
    // PROFILE: "museum-recess" — artwork sits in a visibly recessed well inside
    // the frame. Photography / contemporary-gallery signature: strong inset
    // shadow on all four sides of the mat creating a deep tray feel.
    if (profile === "museum-recess") {
      const recess = Math.max(4, fw * 0.35);
      return (
        <View style={{ position: "relative", width: "100%", height: "100%" }}>
          {interior}
          {/* 4-side inset shadow ring — sells the recessed depth */}
          <LinearGradient
            pointerEvents="none"
            colors={["rgba(0,0,0,0.45)", "rgba(0,0,0,0)"]}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={{ position: "absolute", left: 0, right: 0, top: 0, height: recess }}
          />
          <LinearGradient
            pointerEvents="none"
            colors={["rgba(0,0,0,0)", "rgba(0,0,0,0.28)"]}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: recess * 0.8 }}
          />
          <LinearGradient
            pointerEvents="none"
            colors={["rgba(0,0,0,0.32)", "rgba(0,0,0,0)"]}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={{ position: "absolute", top: 0, bottom: 0, left: 0, width: recess * 0.8 }}
          />
          <LinearGradient
            pointerEvents="none"
            colors={["rgba(0,0,0,0)", "rgba(0,0,0,0.32)"]}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={{ position: "absolute", top: 0, bottom: 0, right: 0, width: recess * 0.8 }}
          />
        </View>
      );
    }
    // PROFILE: "tray-modern" — Scandinavian / modern tray look. The frame body
    // has a visible inner wall band lighter than the outer. Two-tone silhouette.
    if (profile === "tray-modern") {
      const trayBand = Math.max(2, fw * 0.32);
      const trayColor = (frame as any).accentTone ?? linerColor ?? "rgba(255,255,255,0.10)";
      return (
        <View style={{ position: "relative", width: "100%", height: "100%" }}>
          {interior}
          {/* The inner-wall band, visible all around the artwork interior */}
          <View
            pointerEvents="none"
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              top: 0,
              height: trayBand,
              backgroundColor: trayColor,
              opacity: 0.55,
            }}
          />
          <View
            pointerEvents="none"
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              bottom: 0,
              height: trayBand * 0.85,
              backgroundColor: trayColor,
              opacity: 0.45,
            }}
          />
          <View
            pointerEvents="none"
            style={{
              position: "absolute",
              top: 0,
              bottom: 0,
              left: 0,
              width: trayBand * 0.9,
              backgroundColor: trayColor,
              opacity: 0.45,
            }}
          />
          <View
            pointerEvents="none"
            style={{
              position: "absolute",
              top: 0,
              bottom: 0,
              right: 0,
              width: trayBand * 0.9,
              backgroundColor: trayColor,
              opacity: 0.45,
            }}
          />
          {/* Soft inner shadow to ground the photograph inside the tray */}
          <LinearGradient
            pointerEvents="none"
            colors={["rgba(0,0,0,0.22)", "rgba(0,0,0,0)"]}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={{
              position: "absolute",
              left: trayBand,
              right: trayBand,
              top: trayBand,
              height: trayBand * 0.5,
            }}
          />
        </View>
      );
    }
    return interior;
  };

  // Premium bevel layers — applied inside every frame border for 3D realism.
  // Top: subtle light highlight (the lip catching ambient light).
  // Bottom: subtle dark shadow (the lip casting onto itself).
  const renderBevel = () => {
    // Skip detailed bevel work on small thumbnails — keeps catalog scrolling silky.
    if (fw < 4) return null;
    const isThumbnail = w < 120;
    const highlightAlpha = isMetallic ? 0.34 : isCanvas ? 0.10 : 0.20;
    const shadowAlpha = isMetallic ? 0.48 : isCanvas ? 0.16 : 0.34;
    const stripe = Math.max(1.5, fw * 0.2);
    return (
      <>
        <LinearGradient
          pointerEvents="none"
          colors={[`rgba(255,255,255,${highlightAlpha})`, "rgba(255,255,255,0)"]}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={{ position: "absolute", left: 0, right: 0, top: 0, height: stripe }}
        />
        <LinearGradient
          pointerEvents="none"
          colors={["rgba(0,0,0,0)", `rgba(0,0,0,${shadowAlpha})`]}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: stripe }}
        />
        {/* Side bevels are skipped on thumbnails to reduce overdraw */}
        {!isThumbnail && (
          <>
            <LinearGradient
              pointerEvents="none"
              colors={[`rgba(255,255,255,${highlightAlpha * 0.55})`, "rgba(255,255,255,0)"]}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={{ position: "absolute", top: 0, bottom: 0, left: 0, width: stripe * 0.7 }}
            />
            <LinearGradient
              pointerEvents="none"
              colors={["rgba(0,0,0,0)", `rgba(0,0,0,${shadowAlpha * 0.6})`]}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={{ position: "absolute", top: 0, bottom: 0, right: 0, width: stripe * 0.7 }}
            />
          </>
        )}
      </>
    );
  };

  // Material overlay — wood grain / brushed metal at low opacity on procedural frames.
  const renderMaterialOverlay = () => {
    const overlay = (frame as any).materialOverlay as "wood" | "metal" | null | undefined;
    if (!overlay) return null;
    const url = overlay === "wood" ? WOOD_GRAIN_URL : METAL_BRUSH_URL;
    const opacity = overlay === "wood" ? 0.32 : 0.28;
    return (
      <Image
        source={{ uri: url }}
        style={[StyleSheet.absoluteFillObject, { opacity }]}
        contentFit="cover"
        cachePolicy="memory-disk"
        recyclingKey={`mat-${overlay}`}
        pointerEvents="none"
      />
    );
  };

  const renderFrameLayer = () => {
    if (isTexture && frame.textureUrl) {
      return (
        <ImageBackground
          source={{ uri: frame.textureUrl }}
          style={{ padding: fw }}
          imageStyle={{ resizeMode: "cover" }}
        >
          {renderInterior()}
          {renderBevel()}
          <View
            pointerEvents="none"
            style={[
              styles.innerBevel,
              { borderColor: frame.bevelColor ?? "rgba(0,0,0,0.55)" },
            ]}
          />
        </ImageBackground>
      );
    }
    if (isMetallic) {
      const top = frame.accentTone ?? "#ffffff";
      const base = frame.color;
      return (
        <LinearGradient
          colors={[top, base, "#000000", base, top, base, top]}
          locations={[0, 0.16, 0.5, 0.7, 0.85, 0.92, 1]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={{ padding: fw }}
        >
          {renderInterior()}
          {renderMaterialOverlay()}
          {renderBevel()}
          <View
            pointerEvents="none"
            style={[
              styles.innerBevel,
              { borderColor: frame.bevelColor ?? "rgba(0,0,0,0.6)" },
            ]}
          />
        </LinearGradient>
      );
    }
    if (isGlass) {
      return (
        <LinearGradient
          colors={["rgba(255,255,255,0.85)", frame.color, "rgba(255,255,255,0.6)"]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={{ padding: fw }}
        >
          {renderInterior()}
          {renderBevel()}
        </LinearGradient>
      );
    }
    if (isCanvas) {
      return (
        <View style={{ padding: fw, backgroundColor: frame.color }}>
          {renderInterior()}
          {renderMaterialOverlay()}
          <View pointerEvents="none" style={styles.canvasEdgeShadow} />
        </View>
      );
    }
    return (
      <View style={{ padding: fw, backgroundColor: frame.color }}>
        {renderInterior()}
        {renderMaterialOverlay()}
        {renderBevel()}
        <View
          pointerEvents="none"
          style={[
            styles.innerBevel,
            { borderColor: frame.bevelColor ?? "rgba(0,0,0,0.55)" },
          ]}
        />
      </View>
    );
  };

  return (
    <View style={[{ width: w, height: h, alignItems: "center", justifyContent: "center" }, outerShadowStyle]}>
      <View style={{ width: w, height: h }}>{renderFrameLayer()}</View>
    </View>
  );
}

const FramedPhoto = memo(FramedPhotoImpl, (prev, next) => {
  return (
    prev.photoUri === next.photoUri &&
    prev.containerWidth === next.containerWidth &&
    prev.containerHeight === next.containerHeight &&
    prev.aspect === next.aspect &&
    prev.matWidth === next.matWidth &&
    prev.frameWidth === next.frameWidth &&
    prev.showShadow === next.showShadow &&
    prev.showGlassReflection === next.showGlassReflection &&
    prev.photoAspect === next.photoAspect &&
    prev.photoLockedLayout === next.photoLockedLayout &&
    prev.frame.id === next.frame.id &&
    prev.frame.color === next.frame.color &&
    prev.frame.matColor === next.frame.matColor &&
    prev.frame.textureUrl === next.frame.textureUrl &&
    (prev.frame as any).profile === (next.frame as any).profile &&
    (prev.frame as any).linerColor === (next.frame as any).linerColor &&
    (prev.frame as any).linerWidth === (next.frame as any).linerWidth &&
    samePhotoTransform(prev.photoTransform, next.photoTransform)
  );
});

function samePhotoTransform(a?: PhotoTransform, b?: PhotoTransform) {
  if (a === b) return true;
  if (!a || !b) return a === b;
  return (
    a.zoom === b.zoom &&
    a.panX === b.panX &&
    a.panY === b.panY &&
    a.rotate === b.rotate &&
    a.fit === b.fit &&
    a.blurBg === b.blurBg &&
    a.perspective === b.perspective &&
    a.perspectiveY === b.perspectiveY &&
    a.brightness === b.brightness &&
    a.warmth === b.warmth
  );
}

export default FramedPhoto;

const styles = StyleSheet.create({
  innerBevel: { ...StyleSheet.absoluteFillObject, borderWidth: 1 },
  canvasEdgeShadow: { ...StyleSheet.absoluteFillObject, borderWidth: 1, borderColor: "rgba(0,0,0,0.25)" },
  placeholder: { flex: 1, backgroundColor: "#1B1B1B" },
});
