import React, { useEffect, useMemo, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ImageBackground,
  Dimensions,
  ActivityIndicator,
  ScrollView,
  Alert,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { BlurView } from "expo-blur";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";

import { Colors, Fonts } from "@/src/lib/theme";
import { api, type FrameOption, type Scene, type SizePreset } from "@/src/lib/api";
import FramedPhoto from "@/src/components/FramedPhoto";

const { width: SCREEN_W, height: SCREEN_H } = Dimensions.get("window");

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
  const [activeScene, setActiveScene] = useState<string>("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const [sc, f, sz] = await Promise.all([api.getScenes(), api.getFrames(), api.getSizes()]);
        setScenes(sc.scenes ?? []);
        setFrames(f.frames ?? []);
        setSizes(sz.sizes ?? []);
        setActiveScene((sc.scenes ?? [])[0]?.id ?? "");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const scene = useMemo(() => scenes.find((s) => s.id === activeScene), [scenes, activeScene]);
  const frame = useMemo(
    () => frames.find((f) => f.id === params.frameId),
    [frames, params.frameId],
  );
  const size = useMemo(() => sizes.find((s) => s.id === params.sizeId), [sizes, params.sizeId]);

  if (loading || !scene || !frame || !size) {
    return (
      <View style={[styles.root, styles.center]}>
        <ActivityIndicator color={Colors.accent} />
      </View>
    );
  }

  if (!params.photo) {
    return (
      <View style={[styles.root, styles.center]}>
        <Text style={{ color: Colors.textPrimary, fontFamily: Fonts.body }}>No photo selected.</Text>
        <TouchableOpacity onPress={() => router.back()} style={{ marginTop: 16 }}>
          <Text style={{ color: Colors.accent, fontFamily: Fonts.bodyMedium }}>Go Back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const sizeAspect = size.width / size.height;
  const matScale = parseFloat(params.matWidthScale ?? "1");
  const frameScale = parseFloat(params.frameWidthScale ?? "1");
  const frameWPx = scene.frameMaxWidth * SCREEN_W;
  const photoAspect = parseFloat(params.photoAspect ?? "1");
  void photoAspect; // displayed by FramedPhoto via aspect prop = sizeAspect

  return (
    <View style={styles.root} testID="wall-preview-screen">
      <ImageBackground source={{ uri: scene.imageUrl }} style={styles.bg} resizeMode="cover">
        {/* subtle vignette */}
        <View style={styles.vignette} pointerEvents="none" />

        <SafeAreaView edges={["top"]}>
          <View style={styles.topBar}>
            <TouchableOpacity
              onPress={() => router.back()}
              style={styles.iconCircle}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              testID="wall-back"
            >
              <Ionicons name="chevron-back" size={18} color={Colors.textPrimary} />
            </TouchableOpacity>
            <View>
              <Text style={styles.topLabel}>VISUALISE</Text>
              <Text style={styles.topTitle}>{scene.name}</Text>
            </View>
            <View style={[styles.iconCircle, { opacity: 0 }]} />
          </View>
        </SafeAreaView>

        {/* Frame placement on wall */}
        <View
          style={[
            styles.framePlacement,
            {
              top: `${scene.frameCenterY * 100}%`,
              left: scene.frameCenterX * SCREEN_W,
              transform: [
                { translateX: -frameWPx / 2 },
                { translateY: -(frameWPx / sizeAspect) / 2 },
              ],
            },
          ]}
          pointerEvents="none"
        >
          <FramedPhoto
            photoUri={params.photo}
            frame={frame}
            containerWidth={frameWPx}
            aspect={sizeAspect}
            matWidth={frame.matWidth * matScale}
            frameWidth={frame.defaultWidth * frameScale}
            showShadow
          />
        </View>

        {/* Scene picker bottom sheet */}
        <View style={[styles.bottomSheet, { paddingBottom: insets.bottom + 14 }]}>
          <BlurView intensity={40} tint="dark" style={StyleSheet.absoluteFill} />
          <View style={styles.sheetOverlay} />
          <View style={{ paddingTop: 14 }}>
            <Text style={styles.sheetLabel}>SWAP THE ROOM</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ paddingHorizontal: 18, gap: 10, paddingTop: 8 }}
            >
              {scenes.map((s) => {
                const active = s.id === activeScene;
                return (
                  <TouchableOpacity
                    key={s.id}
                    onPress={() => {
                      Haptics.selectionAsync().catch(() => {});
                      setActiveScene(s.id);
                    }}
                    style={[styles.sceneCard, active && styles.sceneCardActive]}
                    testID={`wall-scene-${s.id}`}
                  >
                    <ImageBackground
                      source={{ uri: s.imageUrl }}
                      style={styles.sceneThumb}
                      resizeMode="cover"
                    />
                    <View style={styles.sceneMeta}>
                      <Text
                        style={[styles.sceneName, active && { color: Colors.accent }]}
                        numberOfLines={1}
                      >
                        {s.name}
                      </Text>
                      <Text style={styles.sceneMood}>{s.mood}</Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </ImageBackground>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },
  center: { alignItems: "center", justifyContent: "center" },
  bg: { flex: 1, width: "100%", height: "100%" },
  vignette: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(0,0,0,0.18)",
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingTop: 6,
  },
  iconCircle: {
    width: 38,
    height: 38,
    backgroundColor: "rgba(0,0,0,0.55)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
    alignItems: "center",
    justifyContent: "center",
  },
  topLabel: {
    color: Colors.accent,
    fontFamily: Fonts.bodyMedium,
    fontSize: 9,
    letterSpacing: 2.4,
    textAlign: "center",
  },
  topTitle: {
    color: Colors.textPrimary,
    fontFamily: Fonts.display,
    fontSize: 18,
    textAlign: "center",
    marginTop: 2,
  },
  framePlacement: { position: "absolute" },
  bottomSheet: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    overflow: "hidden",
    borderTopWidth: 1,
    borderTopColor: "rgba(255,255,255,0.12)",
  },
  sheetOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(10,10,10,0.55)" },
  sheetLabel: {
    color: Colors.accent,
    fontFamily: Fonts.bodyMedium,
    fontSize: 10,
    letterSpacing: 2.4,
    paddingHorizontal: 22,
  },
  sceneCard: {
    width: 160,
    backgroundColor: "rgba(0,0,0,0.6)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.10)",
  },
  sceneCardActive: { borderColor: Colors.accent },
  sceneThumb: { width: "100%", height: 90 },
  sceneMeta: { padding: 8 },
  sceneName: {
    color: Colors.textPrimary,
    fontFamily: Fonts.bodyMedium,
    fontSize: 12,
  },
  sceneMood: {
    color: Colors.textMuted,
    fontFamily: Fonts.body,
    fontSize: 10,
    fontStyle: "italic",
    marginTop: 2,
  },
});
