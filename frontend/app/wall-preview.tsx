import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Dimensions,
  ActivityIndicator,
  ScrollView,
  Alert,
  Animated,
  Easing,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Image as ExpoImage } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import Slider from "@react-native-community/slider";
import * as Haptics from "expo-haptics";
import * as MediaLibrary from "expo-media-library";
import AsyncStorage from "@react-native-async-storage/async-storage";
import ViewShot, { captureRef } from "react-native-view-shot";

import { Colors, Fonts } from "@/src/lib/theme";
import { api, type FrameOption, type Scene, type SizePreset } from "@/src/lib/api";
import FramedPhoto from "@/src/components/FramedPhoto";

const BASE = process.env.EXPO_PUBLIC_BACKEND_URL;
const AI_RENDER_CACHE_PREFIX = "framecraft:airender:";  // AsyncStorage key prefix
const { width: SCREEN_W, height: SCREEN_H } = Dimensions.get("window");

type LightingMood = "daylight" | "evening" | "spotlight";

// Lighting overlay presets — applied as gradient + tint layers over the room scene.
const LIGHTING: Record<
  LightingMood,
  {
    label: string;
    icon: any;
    topTint: string; // top-of-scene wash
    bottomTint: string;
    vignette: string; // edge vignette darkness
    frameGlow: string; // subtle glow around the artwork
  }
> = {
  daylight: {
    label: "Daylight",
    icon: "sunny-outline",
    topTint: "rgba(255,240,215,0.025)",
    bottomTint: "rgba(40,30,20,0.06)",
    vignette: "rgba(0,0,0,0.10)",
    frameGlow: "rgba(255,250,235,0.06)",
  },
  evening: {
    label: "Warm Evening",
    icon: "moon-outline",
    topTint: "rgba(255,175,95,0.06)",
    bottomTint: "rgba(40,20,10,0.20)",
    vignette: "rgba(0,0,0,0.28)",
    frameGlow: "rgba(255,210,150,0.12)",
  },
  spotlight: {
    label: "Gallery Spot",
    icon: "flashlight-outline",
    topTint: "rgba(255,255,245,0.10)",
    bottomTint: "rgba(0,0,0,0.38)",
    vignette: "rgba(0,0,0,0.36)",
    frameGlow: "rgba(255,250,230,0.22)",
  },
};

export default function WallPreviewScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{
    photo?: string;
    photoAspect?: string;
    frameId?: string;
    sizeId?: string;
    matWidthScale?: string;
    matColor?: string;
    frameWidthScale?: string;
  }>();

  const [scenes, setScenes] = useState<Scene[]>([]);
  const [frames, setFrames] = useState<FrameOption[]>([]);
  const [sizes, setSizes] = useState<SizePreset[]>([]);
  const [activeSceneId, setActiveSceneId] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [sceneSwapping, setSceneSwapping] = useState(false);
  const [saving, setSaving] = useState(false);

  // Adjustments
  const [lighting, setLighting] = useState<LightingMood>("daylight");
  const [wallColor, setWallColor] = useState<string | null>(null); // null = use original scene
  const [frameSizeScale, setFrameSizeScale] = useState(1); // 0.6..1.4
  const [posX, setPosX] = useState(0); // -0.2..0.2 (offset fraction)
  const [posY, setPosY] = useState(0);
  const [glassIntensity, setGlassIntensity] = useState(0.18); // 0..1 — restrained default for realism

  // UI mode
  const [immersive, setImmersive] = useState(false); // full-screen preview mode
  const [showAdvanced, setShowAdvanced] = useState(false);

  // ────── AI PHOTOREAL RENDER STATE ──────
  // Map of `${sceneId}:${frameId}` → base64 data-URI of the AI-rendered composite.
  // Persisted to AsyncStorage so repeat visits feel instant.
  const [aiRenders, setAiRenders] = useState<Record<string, string>>({});
  const [rendering, setRendering] = useState(false);
  const [renderProgress, setRenderProgress] = useState<string>(""); // status text
  // Off-screen capture target: the framed artwork composition (no scene background).
  const artworkShotRef = useRef<ViewShot>(null);
  // Cinematic loading animations
  const renderShimmerAnim = useRef(new Animated.Value(0)).current;
  const renderParallaxAnim = useRef(new Animated.Value(0)).current;

  const fade = useRef(new Animated.Value(1)).current;
  const scaleAnim = useRef(new Animated.Value(1)).current;
  const viewShotRef = useRef<ViewShot>(null);

  useEffect(() => {
    (async () => {
      try {
        const [sc, f, sz] = await Promise.all([api.getScenes(), api.getFrames(), api.getSizes()]);
        const allScenes = sc.scenes ?? [];
        setScenes(allScenes);
        setFrames(f.frames ?? []);
        setSizes(sz.sizes ?? []);
        // Smart suggestion: pick first scene that recommendsFor the current frame's collection.
        const currentFrame = (f.frames ?? []).find((fr) => fr.id === params.frameId);
        const matched =
          currentFrame &&
          allScenes.find(
            (s) =>
              s.recommendedFor?.includes((currentFrame as any).collection) ||
              s.recommendedFor?.some((tag) => (currentFrame as any).tags?.includes(tag)),
          );
        const chosen = matched ?? allScenes[0];
        setActiveSceneId(chosen?.id ?? "");
        if (chosen?.defaultLighting) setLighting(chosen.defaultLighting);
        // Prefetch other scene images in background for snappy switching.
        setTimeout(() => {
          allScenes.forEach((s) => ExpoImage.prefetch(s.imageUrl, "memory-disk").catch(() => {}));
        }, 400);
      } finally {
        setLoading(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const scene = useMemo(
    () => scenes.find((s) => s.id === activeSceneId),
    [scenes, activeSceneId],
  );
  const frame = useMemo(
    () => frames.find((f) => f.id === params.frameId),
    [frames, params.frameId],
  );
  const size = useMemo(() => sizes.find((s) => s.id === params.sizeId), [sizes, params.sizeId]);

  // ───── AI render cache: load any persisted renders on mount ─────
  useEffect(() => {
    (async () => {
      try {
        const keys = await AsyncStorage.getAllKeys();
        const targetKeys = keys.filter((k) => k.startsWith(AI_RENDER_CACHE_PREFIX));
        if (!targetKeys.length) return;
        const entries = await AsyncStorage.multiGet(targetKeys);
        const next: Record<string, string> = {};
        for (const [k, v] of entries) {
          if (!v) continue;
          const subKey = k.replace(AI_RENDER_CACHE_PREFIX, "");
          next[subKey] = v;
        }
        if (Object.keys(next).length) setAiRenders(next);
      } catch {
        /* ignore */
      }
    })();
  }, []);

  // Cache lookup helper.
  const aiRenderKeyFor = useCallback(
    (sceneId: string) => `${sceneId}:${params.frameId ?? ""}:${(params.photo ?? "").slice(-32)}`,
    [params.frameId, params.photo],
  );
  const activeAiRender = useMemo(
    () => (scene ? aiRenders[aiRenderKeyFor(scene.id)] : undefined),
    [scene, aiRenders, aiRenderKeyFor],
  );

  // Cinematic shimmer + parallax loop while rendering.
  useEffect(() => {
    if (!rendering) {
      renderShimmerAnim.stopAnimation();
      renderParallaxAnim.stopAnimation();
      renderShimmerAnim.setValue(0);
      renderParallaxAnim.setValue(0);
      return;
    }
    const shimmer = Animated.loop(
      Animated.sequence([
        Animated.timing(renderShimmerAnim, {
          toValue: 1,
          duration: 1800,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(renderShimmerAnim, {
          toValue: 0,
          duration: 1800,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    const parallax = Animated.loop(
      Animated.sequence([
        Animated.timing(renderParallaxAnim, {
          toValue: 1,
          duration: 4500,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(renderParallaxAnim, {
          toValue: 0,
          duration: 4500,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    shimmer.start();
    parallax.start();
    return () => {
      shimmer.stop();
      parallax.stop();
    };
  }, [rendering, renderShimmerAnim, renderParallaxAnim]);

  // ───── The render action ─────
  const renderActiveScene = useCallback(async () => {
    if (!scene || !frame || !params.photo || rendering) return;
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    setRendering(true);
    setRenderProgress("Capturing your composition…");
    try {
      // 1. Capture just the framed artwork (off-screen ViewShot).
      if (!artworkShotRef.current) throw new Error("Composition not ready");
      const artworkUri = await captureRef(artworkShotRef, {
        format: "png",
        quality: 1,
        result: "base64",
      });
      const artworkBase64 = typeof artworkUri === "string" ? artworkUri : "";
      if (!artworkBase64) throw new Error("Could not capture composition");

      setRenderProgress("Composing into the room…");
      // 2. POST to backend render endpoint.
      const resp = await fetch(`${BASE}/api/spaces/render`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sceneId: scene.id,
          frameId: frame.id,
          artworkBase64,
          lighting,
        }),
      });
      if (!resp.ok) {
        const txt = await resp.text();
        throw new Error(`Render failed (${resp.status}): ${txt.slice(0, 120)}`);
      }
      const data = await resp.json();
      if (!data?.image) throw new Error("Render returned no image");

      // 3. Store as data URI; persist in AsyncStorage.
      const dataUri = `data:image/png;base64,${data.image}`;
      const key = aiRenderKeyFor(scene.id);
      setAiRenders((prev) => ({ ...prev, [key]: dataUri }));
      try {
        await AsyncStorage.setItem(AI_RENDER_CACHE_PREFIX + key, dataUri);
      } catch {
        /* persistence is best-effort */
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch (e: any) {
      Alert.alert("Render failed", e?.message ?? "Please try again in a moment.");
    } finally {
      setRendering(false);
      setRenderProgress("");
    }
  }, [scene, frame, params.photo, lighting, rendering, aiRenderKeyFor]);

  const clearAiRenderForActive = useCallback(async () => {
    if (!scene) return;
    const key = aiRenderKeyFor(scene.id);
    setAiRenders((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
    try {
      await AsyncStorage.removeItem(AI_RENDER_CACHE_PREFIX + key);
    } catch {
      /* ignore */
    }
  }, [scene, aiRenderKeyFor]);

  // Recommended scenes for the user's current frame.
  const recommendedSceneIds = useMemo(() => {
    if (!frame) return new Set<string>();
    return new Set(
      scenes
        .filter(
          (s) =>
            s.recommendedFor?.includes((frame as any).collection) ||
            s.recommendedFor?.some((tag) => (frame as any).tags?.includes(tag)),
        )
        .map((s) => s.id),
    );
  }, [scenes, frame]);

  const switchScene = useCallback(
    (id: string) => {
      if (id === activeSceneId) return;
      Haptics.selectionAsync().catch(() => {});
      setSceneSwapping(true);
      // Cinematic curve — "camera settling" feel: slow fade out, scene swap,
      // then gentle scale-1.012 → 1 + fade in over ~520ms. No abrupt pop.
      const easeOut = Easing.bezier(0.22, 1, 0.36, 1);
      const easeIn = Easing.bezier(0.32, 0, 0.16, 1);
      Animated.parallel([
        Animated.timing(fade, {
          toValue: 0,
          duration: 380,
          easing: easeIn,
          useNativeDriver: true,
        }),
        Animated.timing(scaleAnim, {
          toValue: 1.012,
          duration: 380,
          easing: easeIn,
          useNativeDriver: true,
        }),
      ]).start(() => {
        setActiveSceneId(id);
        setWallColor(null);
        const s = scenes.find((x) => x.id === id);
        if (s?.defaultLighting) setLighting(s.defaultLighting);
        // Small settle delay so the image swap is invisible behind 0-opacity.
        setTimeout(() => {
          Animated.parallel([
            Animated.timing(fade, {
              toValue: 1,
              duration: 520,
              easing: easeOut,
              useNativeDriver: true,
            }),
            Animated.timing(scaleAnim, {
              toValue: 1,
              duration: 640,
              easing: easeOut,
              useNativeDriver: true,
            }),
          ]).start(() => setSceneSwapping(false));
        }, 110);
      });
    },
    [activeSceneId, fade, scaleAnim, scenes],
  );

  const saveSnapshot = async () => {
    if (saving) return;
    setSaving(true);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    try {
      const perm = await MediaLibrary.requestPermissionsAsync();
      if (!perm.granted) {
        Alert.alert("Permission Needed", "Allow media library access to save the image.");
        return;
      }
      const uri = await captureRef(viewShotRef, { format: "png", quality: 1.0 });
      await MediaLibrary.saveToLibraryAsync(uri);
      Alert.alert("Saved", "Your preview has been saved to your photos.");
    } catch {
      Alert.alert("Save failed", "Please try again.");
    } finally {
      setSaving(false);
    }
  };

  if (loading || !scene || !frame || !size) {
    return (
      <View style={[styles.root, styles.center]}>
        <ActivityIndicator color={Colors.accent} />
        <Text style={styles.loadingTxt}>Preparing spaces…</Text>
      </View>
    );
  }

  if (!params.photo) {
    return (
      <View style={[styles.root, styles.center]}>
        <Ionicons name="image-outline" size={40} color={Colors.textMuted} />
        <Text style={styles.emptyTitle}>No artwork selected</Text>
        <TouchableOpacity onPress={() => router.back()} style={styles.emptyBtn}>
          <Text style={styles.emptyBtnTxt}>GO BACK</Text>
        </TouchableOpacity>
      </View>
    );
  }

  // Compute the framed photo dimensions on this scene's wall.
  const sceneAspect = 3 / 4; // assume each scene image renders at ~3:4 ratio in preview
  const previewH = immersive ? SCREEN_H : Math.min(SCREEN_H * 0.62, SCREEN_W / sceneAspect);
  const previewW = SCREEN_W;
  const sizeAspect = size.width / size.height;
  const frameDisplayW = Math.min(
    previewW * scene.frameMaxWidth * frameSizeScale,
    previewW * 0.85,
  );
  // Position on wall (relative coords + manual offsets)
  const frameLeft = previewW * (scene.frameCenterX + posX) - frameDisplayW / 2;
  const frameTop =
    previewH * (scene.frameCenterY + posY) -
    (frameDisplayW / sizeAspect) / 2;

  const matWidth =
    frame.matWidth * (params.matWidthScale ? parseFloat(params.matWidthScale) : 1);
  const frameWidth =
    frame.defaultWidth * (params.frameWidthScale ? parseFloat(params.frameWidthScale) : 1);
  const matColor = params.matColor ?? frame.matColor;

  const light = LIGHTING[lighting];

  return (
    <View style={styles.root} testID="wall-preview-screen">
      {/* Top bar — hidden in immersive mode */}
      {!immersive && (
        <SafeAreaView edges={["top"]} style={{ backgroundColor: Colors.bg }}>
          <View style={styles.topBar}>
            <TouchableOpacity
              onPress={() => router.back()}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              testID="wall-back"
            >
              <Ionicons name="chevron-back" size={22} color={Colors.textPrimary} />
            </TouchableOpacity>
            <View style={{ alignItems: "center" }}>
              <Text style={styles.topLabel}>VIEW IN SPACES</Text>
              <Text style={styles.topTitle} numberOfLines={1}>
                {scene.name}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => setImmersive(true)}
              style={styles.iconBtn}
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              testID="wall-fullscreen"
            >
              <Ionicons name="expand-outline" size={18} color={Colors.textPrimary} />
            </TouchableOpacity>
          </View>
        </SafeAreaView>
      )}

      {/* IMMERSIVE PREVIEW (the room with composited artwork) */}
      <Animated.View
        style={[
          {
            opacity: fade,
            width: previewW,
            height: previewH,
            position: "relative",
            backgroundColor: "#0A0A0A",
            overflow: "hidden",
            transform: [{ scale: scaleAnim }],
          },
        ]}
      >
        <ViewShot
          ref={viewShotRef}
          options={{ format: "png", quality: 1 }}
          style={{ width: previewW, height: previewH }}
        >
          {activeAiRender ? (
            /* ════════ AI PHOTOREAL RENDER (preferred when cached) ════════ */
            <>
              <ExpoImage
                source={{ uri: activeAiRender }}
                style={StyleSheet.absoluteFillObject}
                contentFit="cover"
                cachePolicy="memory-disk"
                transition={400}
                recyclingKey={`ai-${scene.id}`}
              />
              {/* Optional subtle vignette to keep cinematic feel — no other overlays */}
              <LinearGradient
                pointerEvents="none"
                colors={["rgba(0,0,0,0)", "rgba(0,0,0,0.12)"]}
                locations={[0.7, 1]}
                start={{ x: 0.5, y: 0.5 }}
                end={{ x: 1, y: 1 }}
                style={StyleSheet.absoluteFillObject}
              />
            </>
          ) : (
            /* ════════ FAST CSS PREVIEW (browse mode) ════════ */
            <>
              {/* Room photo */}
              <ExpoImage
                source={{ uri: scene.imageUrl }}
                style={StyleSheet.absoluteFillObject}
                contentFit="cover"
                cachePolicy="memory-disk"
                transition={180}
              />

              {/* Wall color tint overlay (when user changed it) */}
              {wallColor && (
                <View
                  pointerEvents="none"
                  style={[StyleSheet.absoluteFillObject, { backgroundColor: wallColor, opacity: 0.32 }]}
                />
              )}

              {/* Lighting top tint (soft warmth from a window or lamp) */}
              <LinearGradient
                pointerEvents="none"
                colors={[light.topTint, "rgba(0,0,0,0)"]}
                start={{ x: 0.5, y: 0 }}
                end={{ x: 0.5, y: 0.6 }}
                style={StyleSheet.absoluteFillObject}
              />
              {/* Lighting bottom darkness (floor shadow) */}
              <LinearGradient
                pointerEvents="none"
                colors={["rgba(0,0,0,0)", light.bottomTint]}
                start={{ x: 0.5, y: 0.4 }}
                end={{ x: 0.5, y: 1 }}
                style={StyleSheet.absoluteFillObject}
              />
              {/* Edge vignette */}
              <LinearGradient
                pointerEvents="none"
                colors={["rgba(0,0,0,0)", light.vignette]}
                locations={[0.55, 1]}
                start={{ x: 0.5, y: 0.5 }}
                end={{ x: 1, y: 1 }}
                style={StyleSheet.absoluteFillObject}
              />

          {/* AMBIENT OCCLUSION — soft dark halo behind frame edges where it meets the wall.
              This is the single biggest realism cue: frames meet walls with a tiny dark line
              from contact shadow + occluded ambient light. */}
          <View
            pointerEvents="none"
            style={{
              position: "absolute",
              left: frameLeft - 6,
              top: frameTop - 4,
              width: frameDisplayW + 12,
              height: frameDisplayW / sizeAspect + 16,
              backgroundColor: "rgba(0,0,0,0.28)",
              shadowColor: "#000",
              shadowOpacity: 0.45,
              shadowRadius: 18,
              shadowOffset: { width: 0, height: 4 },
              borderRadius: 2,
            }}
          />

          {/* GROUNDED CAST SHADOW — offset downward, blurred. Sells "hanging on the wall" feel. */}
          <View
            pointerEvents="none"
            style={{
              position: "absolute",
              left: frameLeft + frameDisplayW * 0.04,
              top: frameTop + (frameDisplayW / sizeAspect) * 0.06,
              width: frameDisplayW * 0.92,
              height: (frameDisplayW / sizeAspect) * 0.95,
              backgroundColor: "rgba(0,0,0,0.55)",
              shadowColor: "#000",
              shadowOpacity: 0.55,
              shadowRadius: 26,
              shadowOffset: { width: 0, height: 14 },
              opacity: lighting === "spotlight" ? 0.85 : lighting === "evening" ? 0.65 : 0.45,
              borderRadius: 2,
            }}
          />

          {/* SUBTLE AMBIENT GLOW — only in low-key scenes; very restrained, no sticker halo. */}
          {lighting !== "daylight" && (
            <View
              pointerEvents="none"
              style={{
                position: "absolute",
                left: frameLeft - 22,
                top: frameTop - 22,
                width: frameDisplayW + 44,
                height: frameDisplayW / sizeAspect + 44,
                backgroundColor: light.frameGlow,
                borderRadius: 12,
                opacity: lighting === "spotlight" ? 0.6 : 0.35,
              }}
            />
          )}

          {/* The framed artwork — with subtle forward-tilt (camera POV) for natural depth.
              No heavy drop shadow here — the layers above handle that more believably. */}
          <View
            style={{
              position: "absolute",
              left: frameLeft,
              top: frameTop,
              width: frameDisplayW,
              transform: [{ perspective: 1200 }, { rotateX: "-0.6deg" }],
            }}
          >
            <FramedPhoto
              photoUri={params.photo!}
              frame={frame}
              containerWidth={frameDisplayW}
              aspect={sizeAspect}
              matWidth={matWidth}
              frameWidth={frameWidth}
              photoAspect={params.photoAspect ? parseFloat(params.photoAspect) : undefined}
              showShadow={false}
              showGlassReflection={glassIntensity > 0.05}
            />

            {/* SCENE-AWARE TOP HIGHLIGHT — picks up warmth/coolness of room's key light. */}
            <LinearGradient
              pointerEvents="none"
              colors={[
                lighting === "evening"
                  ? "rgba(255,215,160,0.22)"
                  : lighting === "spotlight"
                  ? "rgba(255,250,235,0.30)"
                  : "rgba(255,250,240,0.14)",
                "rgba(255,255,255,0)",
              ]}
              start={{ x: 0.5, y: 0 }}
              end={{ x: 0.5, y: 0.45 }}
              style={StyleSheet.absoluteFillObject}
            />

            {/* Bottom occluded edge — subtle dark to ground the frame visually. */}
            <LinearGradient
              pointerEvents="none"
              colors={["rgba(0,0,0,0)", "rgba(0,0,0,0.18)"]}
              start={{ x: 0.5, y: 0.55 }}
              end={{ x: 0.5, y: 1 }}
              style={StyleSheet.absoluteFillObject}
            />

            {/* Glass intensity boost — secondary specular only, restrained. */}
            {glassIntensity > 0.05 && (
              <LinearGradient
                pointerEvents="none"
                colors={[
                  `rgba(255,255,255,${0.06 * glassIntensity})`,
                  "rgba(255,255,255,0)",
                ]}
                start={{ x: 0, y: 0 }}
                end={{ x: 0.7, y: 1 }}
                style={StyleSheet.absoluteFillObject}
              />
            )}
          </View>
            </>
          )}
        </ViewShot>

        {/* CINEMATIC AI-RENDER LOADING OVERLAY — shimmer + parallax + status text */}
        {rendering && (
          <View
            pointerEvents="none"
            style={[StyleSheet.absoluteFillObject, { backgroundColor: "rgba(8,8,10,0.72)" }]}
          >
            {/* Shimmering vertical band */}
            <Animated.View
              style={{
                ...StyleSheet.absoluteFillObject,
                opacity: renderShimmerAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0.35, 0.8],
                }),
              }}
            >
              <LinearGradient
                colors={[
                  "rgba(255,255,255,0)",
                  "rgba(196,162,101,0.18)",
                  "rgba(255,255,255,0)",
                ]}
                start={{ x: 0, y: 0.5 }}
                end={{ x: 1, y: 0.5 }}
                style={StyleSheet.absoluteFillObject}
              />
            </Animated.View>
            {/* Slow parallax accent line */}
            <Animated.View
              style={{
                position: "absolute",
                left: 0,
                right: 0,
                top: "45%",
                height: 1,
                backgroundColor: Colors.accent,
                opacity: 0.55,
                transform: [
                  {
                    translateX: renderParallaxAnim.interpolate({
                      inputRange: [0, 1],
                      outputRange: [-40, 40],
                    }),
                  },
                ],
              }}
            />
            <View style={styles.renderOverlayCenter}>
              <Ionicons name="sparkles" size={18} color={Colors.accent} />
              <Text style={styles.renderTitle}>RENDERING SPACE</Text>
              <Text style={styles.renderSubtitle}>
                {renderProgress || "Composing photorealistic preview…"}
              </Text>
              <Text style={styles.renderHint}>This usually takes about 10–15 seconds</Text>
            </View>
          </View>
        )}

        {/* AI RENDER BADGE — shown when an AI render is active */}
        {activeAiRender && !rendering && !immersive && (
          <View style={styles.aiBadge}>
            <Ionicons name="sparkles" size={10} color="#0A0A0A" />
            <Text style={styles.aiBadgeTxt}>PREMIUM RENDER</Text>
          </View>
        )}

        {/* Loading shimmer overlay during scene switch */}
        {sceneSwapping && (
          <View style={[StyleSheet.absoluteFillObject, styles.shimmer]}>
            <ActivityIndicator color={Colors.accent} size="small" />
          </View>
        )}

        {/* Floating action row in immersive mode */}
        {immersive && (
          <SafeAreaView edges={["top", "bottom"]} style={StyleSheet.absoluteFillObject} pointerEvents="box-none">
            <View style={styles.immersiveTopRow}>
              <TouchableOpacity
                onPress={() => setImmersive(false)}
                style={styles.floatingBtn}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                testID="wall-exit-fullscreen"
              >
                <Ionicons name="contract-outline" size={18} color="#FFF" />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={saveSnapshot}
                style={styles.floatingBtn}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                disabled={saving}
              >
                {saving ? (
                  <ActivityIndicator color="#FFF" size="small" />
                ) : (
                  <Ionicons name="download-outline" size={18} color="#FFF" />
                )}
              </TouchableOpacity>
            </View>
          </SafeAreaView>
        )}
      </Animated.View>

      {/* CONTROLS PANEL — hidden in immersive mode */}
      {!immersive && (
        <View style={[styles.panel, { paddingBottom: insets.bottom + 6 }]}>
          {/* Smart suggestion chip */}
          {recommendedSceneIds.has(scene.id) ? (
            <View style={styles.suggestionRow}>
              <Ionicons name="sparkles" size={11} color={Colors.accent} />
              <Text style={styles.suggestionTxt}>SUGGESTED FOR YOUR FRAME</Text>
            </View>
          ) : (
            scene.tagline && (
              <View style={styles.suggestionRow}>
                <Text style={styles.taglineTxt}>{scene.tagline}</Text>
              </View>
            )
          )}

          {/* Scene picker */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ paddingHorizontal: 14, gap: 8 }}
            style={{ marginBottom: 8 }}
          >
            {scenes.map((s) => {
              const active = s.id === activeSceneId;
              const recommended = recommendedSceneIds.has(s.id);
              return (
                <TouchableOpacity
                  key={s.id}
                  onPress={() => switchScene(s.id)}
                  style={[styles.sceneCard, active && styles.sceneCardActive]}
                  testID={`scene-${s.id}`}
                  activeOpacity={0.85}
                >
                  <ExpoImage
                    source={{ uri: s.imageUrl }}
                    style={StyleSheet.absoluteFillObject}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                  />
                  <LinearGradient
                    pointerEvents="none"
                    colors={["rgba(0,0,0,0)", "rgba(0,0,0,0.72)"]}
                    start={{ x: 0.5, y: 0.3 }}
                    end={{ x: 0.5, y: 1 }}
                    style={StyleSheet.absoluteFillObject}
                  />
                  {recommended && (
                    <View style={styles.recBadge}>
                      <Ionicons name="sparkles" size={8} color="#0A0A0A" />
                    </View>
                  )}
                  <Text style={styles.sceneCardName} numberOfLines={1}>
                    {s.name}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {/* Lighting mood + advanced toggle */}
          <View style={styles.moodRow}>
            {(["daylight", "evening", "spotlight"] as LightingMood[]).map((m) => {
              const active = lighting === m;
              return (
                <TouchableOpacity
                  key={m}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setLighting(m);
                  }}
                  style={[styles.moodPill, active && styles.moodPillActive]}
                  testID={`mood-${m}`}
                >
                  <Ionicons
                    name={LIGHTING[m].icon}
                    size={12}
                    color={active ? Colors.accent : Colors.textSecondary}
                  />
                  <Text style={[styles.moodTxt, active && styles.moodTxtActive]}>
                    {LIGHTING[m].label.toUpperCase()}
                  </Text>
                </TouchableOpacity>
              );
            })}
            <TouchableOpacity
              onPress={() => setShowAdvanced((v) => !v)}
              style={styles.advBtn}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              testID="wall-toggle-advanced"
            >
              <Ionicons
                name={showAdvanced ? "chevron-down" : "options-outline"}
                size={16}
                color={Colors.textPrimary}
              />
            </TouchableOpacity>
          </View>

          {/* Advanced controls */}
          {showAdvanced && (
            <View style={styles.advPanel}>
              {/* Wall color */}
              <Text style={styles.ctrlLabel}>WALL COLOR</Text>
              <View style={styles.swatchRow}>
                <TouchableOpacity
                  onPress={() => setWallColor(null)}
                  style={[
                    styles.swatch,
                    styles.swatchOriginal,
                    !wallColor && styles.swatchActive,
                  ]}
                  testID="wall-color-original"
                >
                  <Ionicons name="refresh" size={11} color={Colors.textPrimary} />
                </TouchableOpacity>
                {(scene.wallColorPresets ?? []).map((c) => (
                  <TouchableOpacity
                    key={c}
                    onPress={() => {
                      Haptics.selectionAsync().catch(() => {});
                      setWallColor(c);
                    }}
                    style={[
                      styles.swatch,
                      { backgroundColor: c },
                      wallColor === c && styles.swatchActive,
                    ]}
                    testID={`wall-color-${c}`}
                  />
                ))}
              </View>

              {/* Frame size */}
              <View style={styles.sliderRow}>
                <Ionicons name="resize-outline" size={14} color={Colors.accent} />
                <Text style={styles.sliderLabel}>FRAME SIZE</Text>
                <Slider
                  style={{ flex: 1 }}
                  value={frameSizeScale}
                  minimumValue={0.6}
                  maximumValue={1.4}
                  step={0.02}
                  minimumTrackTintColor={Colors.accent}
                  maximumTrackTintColor={Colors.border}
                  thumbTintColor={Colors.accent}
                  onValueChange={setFrameSizeScale}
                  testID="wall-frame-size"
                />
              </View>

              {/* Position X */}
              <View style={styles.sliderRow}>
                <Ionicons name="swap-horizontal" size={14} color={Colors.accent} />
                <Text style={styles.sliderLabel}>POSITION X</Text>
                <Slider
                  style={{ flex: 1 }}
                  value={posX}
                  minimumValue={-0.25}
                  maximumValue={0.25}
                  step={0.01}
                  minimumTrackTintColor={Colors.accent}
                  maximumTrackTintColor={Colors.border}
                  thumbTintColor={Colors.accent}
                  onValueChange={setPosX}
                />
              </View>

              {/* Position Y */}
              <View style={styles.sliderRow}>
                <Ionicons name="swap-vertical" size={14} color={Colors.accent} />
                <Text style={styles.sliderLabel}>POSITION Y</Text>
                <Slider
                  style={{ flex: 1 }}
                  value={posY}
                  minimumValue={-0.2}
                  maximumValue={0.2}
                  step={0.01}
                  minimumTrackTintColor={Colors.accent}
                  maximumTrackTintColor={Colors.border}
                  thumbTintColor={Colors.accent}
                  onValueChange={setPosY}
                />
              </View>

              {/* Glass reflection intensity */}
              <View style={styles.sliderRow}>
                <Ionicons name="sunny" size={14} color={Colors.accent} />
                <Text style={styles.sliderLabel}>GLASS SHEEN</Text>
                <Slider
                  style={{ flex: 1 }}
                  value={glassIntensity}
                  minimumValue={0}
                  maximumValue={1}
                  step={0.02}
                  minimumTrackTintColor={Colors.accent}
                  maximumTrackTintColor={Colors.border}
                  thumbTintColor={Colors.accent}
                  onValueChange={setGlassIntensity}
                />
              </View>
            </View>
          )}

          {/* ════ PREMIUM AI RENDER ROW ════ */}
          <View style={styles.renderRow}>
            {activeAiRender ? (
              <>
                <View style={styles.renderActiveChip}>
                  <Ionicons name="sparkles" size={11} color={Colors.accent} />
                  <Text style={styles.renderActiveChipTxt}>PREMIUM RENDER ACTIVE</Text>
                </View>
                <TouchableOpacity
                  onPress={clearAiRenderForActive}
                  style={styles.renderResetBtn}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  testID="render-reset"
                >
                  <Ionicons name="refresh" size={12} color={Colors.textPrimary} />
                  <Text style={styles.renderResetTxt}>RESET</Text>
                </TouchableOpacity>
              </>
            ) : (
              <TouchableOpacity
                onPress={renderActiveScene}
                style={styles.renderHeroBtn}
                disabled={rendering}
                testID="render-this-space"
                activeOpacity={0.88}
              >
                <View style={styles.renderHeroIcon}>
                  <Ionicons name="sparkles" size={13} color={Colors.accent} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.renderHeroTitle}>RENDER THIS SPACE</Text>
                  <Text style={styles.renderHeroSub}>
                    Architectural-grade photoreal preview
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={14} color={Colors.accent} />
              </TouchableOpacity>
            )}
          </View>

          {/* Bottom action row */}
          <View style={styles.actionRow}>
            <TouchableOpacity
              onPress={() => setImmersive(true)}
              style={[styles.actionBtn, styles.actionSecondary]}
              testID="wall-immerse"
            >
              <Ionicons name="expand-outline" size={14} color={Colors.textPrimary} />
              <Text style={styles.actionSecondaryTxt}>IMMERSE</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={saveSnapshot}
              style={[styles.actionBtn, styles.actionPrimary]}
              testID="wall-save"
              disabled={saving}
            >
              {saving ? (
                <ActivityIndicator color="#0A0A0A" size="small" />
              ) : (
                <>
                  <Ionicons name="download" size={14} color="#0A0A0A" />
                  <Text style={styles.actionPrimaryTxt}>SAVE PREVIEW</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* ════ OFF-SCREEN CAPTURE: just the framed artwork composition (no scene).
            Used as INPUT 2 to the AI render. Renders at ~512px to keep payload light. ════ */}
      <View
        pointerEvents="none"
        style={styles.offscreenCapture}
      >
        <ViewShot
          ref={artworkShotRef}
          options={{ format: "png", quality: 1, result: "base64" }}
          style={{ width: 512, height: 512 / sizeAspect, backgroundColor: "transparent" }}
        >
          <FramedPhoto
            photoUri={params.photo!}
            frame={frame}
            containerWidth={512}
            aspect={sizeAspect}
            matWidth={matWidth}
            frameWidth={frameWidth}
            showShadow={false}
            showGlassReflection={false}
          />
        </ViewShot>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },
  center: { alignItems: "center", justifyContent: "center", gap: 12 },
  loadingTxt: {
    color: Colors.textMuted,
    fontFamily: Fonts.bodyMedium,
    fontSize: 10,
    letterSpacing: 2,
  },
  emptyTitle: {
    color: Colors.textPrimary,
    fontFamily: Fonts.display,
    fontSize: 18,
    marginTop: 12,
  },
  emptyBtn: {
    paddingHorizontal: 22,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: Colors.accent,
    marginTop: 12,
  },
  emptyBtnTxt: {
    color: Colors.accent,
    fontFamily: Fonts.bodyMedium,
    fontSize: 11,
    letterSpacing: 2,
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  },
  topLabel: {
    color: Colors.accent,
    fontFamily: Fonts.bodyMedium,
    fontSize: 9,
    letterSpacing: 2.4,
  },
  topTitle: {
    color: Colors.textPrimary,
    fontFamily: Fonts.display,
    fontSize: 17,
    marginTop: 2,
    maxWidth: 220,
  },
  iconBtn: {
    padding: 9,
    backgroundColor: "rgba(255,255,255,0.06)",
    borderWidth: 1,
    borderColor: Colors.border,
  },
  shimmer: {
    backgroundColor: "rgba(10,10,10,0.45)",
    alignItems: "center",
    justifyContent: "center",
  },
  immersiveTopRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    padding: 18,
  },
  floatingBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "rgba(0,0,0,0.6)",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.15)",
  },
  panel: {
    backgroundColor: Colors.surface,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    paddingTop: 12,
  },
  suggestionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 18,
    marginBottom: 10,
  },
  suggestionTxt: {
    color: Colors.accent,
    fontFamily: Fonts.bodyMedium,
    fontSize: 9,
    letterSpacing: 2,
  },
  taglineTxt: {
    color: Colors.textMuted,
    fontFamily: Fonts.body,
    fontSize: 11,
    fontStyle: "italic",
  },
  // Scene cards
  sceneCard: {
    width: 96,
    height: 64,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.bg,
    overflow: "hidden",
    justifyContent: "flex-end",
    paddingHorizontal: 6,
    paddingBottom: 4,
  },
  sceneCardActive: {
    borderColor: Colors.accent,
    borderWidth: 2,
  },
  sceneCardName: {
    color: "#FFFFFF",
    fontFamily: Fonts.bodyMedium,
    fontSize: 9,
    letterSpacing: 0.6,
  },
  recBadge: {
    position: "absolute",
    top: 4,
    right: 4,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: Colors.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  // Mood row
  moodRow: {
    flexDirection: "row",
    paddingHorizontal: 14,
    gap: 6,
    alignItems: "center",
    marginTop: 4,
    marginBottom: 8,
  },
  moodPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  moodPillActive: {
    borderColor: Colors.accent,
    backgroundColor: "rgba(196,162,101,0.08)",
  },
  moodTxt: {
    color: Colors.textSecondary,
    fontFamily: Fonts.bodyMedium,
    fontSize: 9,
    letterSpacing: 1.4,
  },
  moodTxtActive: { color: Colors.accent },
  advBtn: {
    marginLeft: "auto",
    padding: 8,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  // Advanced panel
  advPanel: {
    paddingHorizontal: 18,
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.border,
    gap: 8,
  },
  ctrlLabel: {
    color: Colors.textMuted,
    fontFamily: Fonts.bodyMedium,
    fontSize: 9,
    letterSpacing: 2,
    marginTop: 4,
  },
  swatchRow: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 6,
  },
  swatch: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  swatchOriginal: {
    backgroundColor: "transparent",
    alignItems: "center",
    justifyContent: "center",
  },
  swatchActive: { borderColor: Colors.accent, borderWidth: 2 },
  sliderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  sliderLabel: {
    color: Colors.textSecondary,
    fontFamily: Fonts.bodyMedium,
    fontSize: 9,
    letterSpacing: 1.4,
    width: 86,
  },
  // Action row
  actionRow: {
    flexDirection: "row",
    gap: 10,
    paddingHorizontal: 18,
    paddingTop: 10,
  },
  actionBtn: {
    flex: 1,
    paddingVertical: 13,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  actionPrimary: { backgroundColor: Colors.accent },
  actionPrimaryTxt: {
    color: "#0A0A0A",
    fontFamily: Fonts.bodySemibold,
    fontSize: 11,
    letterSpacing: 2,
  },
  actionSecondary: {
    backgroundColor: "transparent",
    borderWidth: 1,
    borderColor: Colors.borderStrong,
  },
  actionSecondaryTxt: {
    color: Colors.textPrimary,
    fontFamily: Fonts.bodyMedium,
    fontSize: 11,
    letterSpacing: 2,
  },
  // ───── Premium AI Render ─────
  renderRow: {
    flexDirection: "row",
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 4,
    alignItems: "center",
    gap: 8,
  },
  renderHeroBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: Colors.accent,
    backgroundColor: "rgba(196,162,101,0.06)",
  },
  renderHeroIcon: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: "rgba(196,162,101,0.15)",
    alignItems: "center",
    justifyContent: "center",
  },
  renderHeroTitle: {
    color: Colors.accent,
    fontFamily: Fonts.bodySemibold,
    fontSize: 11,
    letterSpacing: 2,
  },
  renderHeroSub: {
    color: Colors.textMuted,
    fontFamily: Fonts.body,
    fontSize: 10,
    marginTop: 1,
    letterSpacing: 0.3,
  },
  renderActiveChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderWidth: 1,
    borderColor: Colors.accent,
    backgroundColor: "rgba(196,162,101,0.10)",
  },
  renderActiveChipTxt: {
    color: Colors.accent,
    fontFamily: Fonts.bodySemibold,
    fontSize: 9,
    letterSpacing: 1.8,
  },
  renderResetBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderWidth: 1,
    borderColor: Colors.border,
    marginLeft: "auto",
  },
  renderResetTxt: {
    color: Colors.textPrimary,
    fontFamily: Fonts.bodyMedium,
    fontSize: 9,
    letterSpacing: 1.6,
  },
  renderOverlayCenter: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  renderTitle: {
    color: Colors.accent,
    fontFamily: Fonts.bodySemibold,
    fontSize: 12,
    letterSpacing: 3,
    marginTop: 4,
  },
  renderSubtitle: {
    color: "#F0E8D8",
    fontFamily: Fonts.body,
    fontSize: 13,
    textAlign: "center",
    paddingHorizontal: 32,
  },
  renderHint: {
    color: Colors.textMuted,
    fontFamily: Fonts.body,
    fontSize: 11,
    fontStyle: "italic",
    marginTop: 4,
  },
  aiBadge: {
    position: "absolute",
    top: 14,
    left: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    backgroundColor: Colors.accent,
    borderRadius: 12,
  },
  aiBadgeTxt: {
    color: "#0A0A0A",
    fontFamily: Fonts.bodySemibold,
    fontSize: 8,
    letterSpacing: 1.6,
  },
  offscreenCapture: {
    position: "absolute",
    left: -2000,
    top: -2000,
    opacity: 0,
  },
});
