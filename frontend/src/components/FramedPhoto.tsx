import React from "react";
import { View, StyleSheet, ImageBackground, Platform } from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import type { FrameOption } from "@/src/lib/api";

type Props = {
  photoUri: string | null;
  frame: FrameOption;
  containerWidth: number;
  aspect: number; // width / height of the frame (size preset)
  matWidth?: number; // override mat width (px)
  frameWidth?: number; // override frame width (px)
  showShadow?: boolean;
  showGlassReflection?: boolean;
};

/**
 * Premium realistic framed-photo renderer.
 * - shadow + ambient depth
 * - frame layer (texture | procedural color | metallic gradient | canvas | glass)
 * - inner bevel
 * - mat (single mat)
 * - photo
 * - optional glass reflection overlay
 */
export default function FramedPhoto({
  photoUri,
  frame,
  containerWidth,
  aspect,
  matWidth,
  frameWidth,
  showShadow = true,
  showGlassReflection = true,
}: Props) {
  const w = containerWidth;
  const h = w / aspect;

  // Scale frame & mat proportionally relative to a 320px reference width.
  const ref = 320;
  const scale = w / ref;
  const fw = (frameWidth ?? frame.defaultWidth) * scale;
  const mw = (matWidth ?? frame.matWidth) * scale;

  const isCanvas = frame.style === "canvas";
  const isGlass = frame.style === "glass";
  const isTexture = frame.style === "texture" && !!frame.textureUrl;
  const isMetallic = frame.style === "metallic";

  // Build the frame border layer
  const renderFrameLayer = (children: React.ReactNode) => {
    if (isTexture && frame.textureUrl) {
      return (
        <ImageBackground
          source={{ uri: frame.textureUrl }}
          style={{ padding: fw }}
          imageStyle={{ resizeMode: "cover" }}
        >
          {children}
          {/* inner bevel highlight */}
          <View pointerEvents="none" style={[styles.innerBevel, { borderColor: frame.bevelColor ?? "rgba(0,0,0,0.55)" }]} />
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
          {children}
          <View pointerEvents="none" style={[styles.innerBevel, { borderColor: frame.bevelColor ?? "rgba(0,0,0,0.6)" }]} />
        </LinearGradient>
      );
    }
    if (isGlass) {
      // Thin "acrylic" rim with subtle gradient
      return (
        <LinearGradient
          colors={["rgba(255,255,255,0.85)", frame.color, "rgba(255,255,255,0.6)"]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={{ padding: fw }}
        >
          {children}
        </LinearGradient>
      );
    }
    if (isCanvas) {
      // Canvas: no mat, slight edge shadow simulating wrap
      return (
        <View style={{ padding: fw, backgroundColor: frame.color }}>
          {children}
          <View pointerEvents="none" style={[styles.canvasEdgeShadow]} />
        </View>
      );
    }
    // procedural / default
    return (
      <View style={{ padding: fw, backgroundColor: frame.color }}>
        {children}
        <View pointerEvents="none" style={[styles.innerBevel, { borderColor: frame.bevelColor ?? "rgba(0,0,0,0.55)" }]} />
      </View>
    );
  };

  const outerShadowStyle = showShadow
    ? Platform.select({
        ios: {
          shadowColor: "#000",
          shadowOpacity: 0.55,
          shadowRadius: 24,
          shadowOffset: { width: 0, height: 18 },
        },
        android: { elevation: 20 },
        default: {
          // web
          // @ts-ignore - boxShadow valid on web
          boxShadow: "0 18px 40px rgba(0,0,0,0.55), 0 6px 14px rgba(0,0,0,0.35)",
        },
      })
    : {};

  return (
    <View style={[{ width: w, height: h, alignItems: "center", justifyContent: "center" }, outerShadowStyle]}>
      <View style={{ width: w, height: h }}>
        {renderFrameLayer(
          <View style={{ width: "100%", height: "100%", backgroundColor: frame.matColor, padding: isCanvas ? 0 : mw, position: "relative" }}>
            <View style={{ flex: 1, backgroundColor: "#000" }}>
              {photoUri ? (
                <Image
                  source={{ uri: photoUri }}
                  style={{ width: "100%", height: "100%" }}
                  contentFit="cover"
                  transition={200}
                />
              ) : (
                <View style={[styles.placeholder]} />
              )}
              {showGlassReflection && !isCanvas && (
                <LinearGradient
                  pointerEvents="none"
                  colors={["rgba(255,255,255,0.18)", "rgba(255,255,255,0.02)", "rgba(255,255,255,0)"]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={StyleSheet.absoluteFillObject}
                />
              )}
            </View>
          </View>,
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  innerBevel: {
    ...StyleSheet.absoluteFillObject,
    borderWidth: 1,
  },
  canvasEdgeShadow: {
    ...StyleSheet.absoluteFillObject,
    borderWidth: 1,
    borderColor: "rgba(0,0,0,0.25)",
  },
  placeholder: {
    flex: 1,
    backgroundColor: "#1B1B1B",
  },
});
