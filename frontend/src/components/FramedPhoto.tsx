import React, { memo, useMemo } from "react";
import { View, StyleSheet, ImageBackground, Platform } from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import type { FrameOption } from "@/src/lib/api";

export type PhotoTransform = {
  zoom: number; // 0.5 - 3
  panX: number; // -1..1 (fraction of width)
  panY: number; // -1..1
  rotate: number; // degrees (visual extra rotation; persisted rotation is baked into URI)
  fit: "cover" | "contain";
  blurBg: boolean;
  perspective: number; // -15..15 degrees
};

export const DEFAULT_PHOTO_TRANSFORM: PhotoTransform = {
  zoom: 1,
  panX: 0,
  panY: 0,
  rotate: 0,
  fit: "cover",
  blurBg: false,
  perspective: 0,
};

type Props = {
  photoUri: string | null;
  frame: FrameOption;
  containerWidth: number;
  aspect: number; // width / height of the frame (size preset)
  matWidth?: number;
  frameWidth?: number;
  showShadow?: boolean;
  showGlassReflection?: boolean;
  photoTransform?: PhotoTransform;
};

const BASE_REF = 320;

/** Realistic framed-photo renderer. Memoized to avoid re-render on parent state changes. */
function FramedPhotoImpl({
  photoUri,
  frame,
  containerWidth,
  aspect,
  matWidth,
  frameWidth,
  showShadow = true,
  showGlassReflection = true,
  photoTransform,
}: Props) {
  const t = photoTransform ?? DEFAULT_PHOTO_TRANSFORM;

  const { w, h, fw, mw, isCanvas, isGlass, isTexture, isMetallic } = useMemo(() => {
    const w = containerWidth;
    const h = w / aspect;
    const scale = w / BASE_REF;
    const fw = (frameWidth ?? frame.defaultWidth) * scale;
    const mw = (matWidth ?? frame.matWidth) * scale;
    return {
      w,
      h,
      fw,
      mw,
      isCanvas: frame.style === "canvas",
      isGlass: frame.style === "glass",
      isTexture: frame.style === "texture" && !!frame.textureUrl,
      isMetallic: frame.style === "metallic",
    };
  }, [containerWidth, aspect, frame, matWidth, frameWidth]);

  const outerShadowStyle = useMemo(() => {
    if (!showShadow) return undefined;
    return Platform.select({
      ios: {
        shadowColor: "#000",
        shadowOpacity: 0.55,
        shadowRadius: 24,
        shadowOffset: { width: 0, height: 18 },
      },
      android: { elevation: 20 },
      default: {
        // @ts-ignore - web only
        boxShadow: "0 18px 40px rgba(0,0,0,0.55), 0 6px 14px rgba(0,0,0,0.35)",
      },
    });
  }, [showShadow]);

  const photoTransformStyle = useMemo(() => {
    const innerW = w - 2 * fw - 2 * (isCanvas ? 0 : mw);
    return {
      transform: [
        { translateX: t.panX * innerW * 0.4 },
        { translateY: t.panY * innerW * 0.4 },
        { scale: t.zoom },
        { rotate: `${t.rotate}deg` },
        { perspective: 800 },
        { rotateX: `${t.perspective}deg` },
      ] as any,
    };
  }, [t.panX, t.panY, t.zoom, t.rotate, t.perspective, w, fw, mw, isCanvas]);

  const renderInterior = () => (
    <View
      style={{
        width: "100%",
        height: "100%",
        backgroundColor: frame.matColor,
        padding: isCanvas ? 0 : mw,
        position: "relative",
      }}
    >
      <View style={{ flex: 1, backgroundColor: "#000", overflow: "hidden" }}>
        {photoUri ? (
          <>
            {/* Blurred background (visible when fit=contain or blurBg explicit) */}
            {t.blurBg && t.fit === "contain" && (
              <Image
                source={{ uri: photoUri }}
                style={[StyleSheet.absoluteFillObject, { opacity: 0.85 }]}
                contentFit="cover"
                cachePolicy="memory-disk"
                blurRadius={28}
                recyclingKey={`bg-${photoUri.slice(-32)}`}
              />
            )}
            <Image
              source={{ uri: photoUri }}
              style={[{ width: "100%", height: "100%" }, photoTransformStyle]}
              contentFit={t.fit}
              cachePolicy="memory-disk"
              transition={120}
              recyclingKey={`fg-${photoUri.slice(-32)}`}
            />
            {showGlassReflection && !isCanvas && (
              <LinearGradient
                pointerEvents="none"
                colors={[
                  "rgba(255,255,255,0.18)",
                  "rgba(255,255,255,0.02)",
                  "rgba(255,255,255,0)",
                ]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={StyleSheet.absoluteFillObject}
              />
            )}
          </>
        ) : (
          <View style={styles.placeholder} />
        )}
      </View>
    </View>
  );

  const renderFrameLayer = () => {
    if (isTexture && frame.textureUrl) {
      return (
        <ImageBackground
          source={{ uri: frame.textureUrl }}
          style={{ padding: fw }}
          imageStyle={{ resizeMode: "cover" }}
        >
          {renderInterior()}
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
          colors={[top, base, "#000000", base, top]}
          locations={[0, 0.25, 0.5, 0.75, 1]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={{ padding: fw }}
        >
          {renderInterior()}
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
        </LinearGradient>
      );
    }
    if (isCanvas) {
      return (
        <View style={{ padding: fw, backgroundColor: frame.color }}>
          {renderInterior()}
          <View pointerEvents="none" style={styles.canvasEdgeShadow} />
        </View>
      );
    }
    return (
      <View style={{ padding: fw, backgroundColor: frame.color }}>
        {renderInterior()}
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
    prev.aspect === next.aspect &&
    prev.matWidth === next.matWidth &&
    prev.frameWidth === next.frameWidth &&
    prev.showShadow === next.showShadow &&
    prev.showGlassReflection === next.showGlassReflection &&
    prev.frame.id === next.frame.id &&
    prev.frame.color === next.frame.color &&
    prev.frame.matColor === next.frame.matColor &&
    prev.frame.textureUrl === next.frame.textureUrl &&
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
    a.perspective === b.perspective
  );
}

export default FramedPhoto;

const styles = StyleSheet.create({
  innerBevel: { ...StyleSheet.absoluteFillObject, borderWidth: 1 },
  canvasEdgeShadow: { ...StyleSheet.absoluteFillObject, borderWidth: 1, borderColor: "rgba(0,0,0,0.25)" },
  placeholder: { flex: 1, backgroundColor: "#1B1B1B" },
});
