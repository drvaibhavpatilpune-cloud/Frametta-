import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Dimensions,
  Alert,
  Platform,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import Slider from "@react-native-community/slider";
import * as Haptics from "expo-haptics";
import * as MediaLibrary from "expo-media-library";
import ViewShot, { captureRef } from "react-native-view-shot";
import * as ImagePicker from "expo-image-picker";

import { Colors, Fonts } from "@/src/lib/theme";
import { api, type FrameOption, type SizePreset } from "@/src/lib/api";
import FramedPhoto from "@/src/components/FramedPhoto";

const { width: SCREEN_W } = Dimensions.get("window");

const MAT_PALETTE = ["#F5F5F0", "#FFFFFF", "#EFE5D2", "#0A0A0A", "#2A2A2A", "#C4A265"];

const TABS = ["FRAME", "SIZE", "MAT", "WIDTH"] as const;
type TabKey = (typeof TABS)[number];

export default function EditorScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const params = useLocalSearchParams<{
    photo?: string;
    aspect?: string;
    frameId?: string;
    sizeId?: string;
  }>();

  const [photoUri, setPhotoUri] = useState<string | null>(params.photo ?? null);
  const [photoAspect, setPhotoAspect] = useState<number>(
    params.aspect ? parseFloat(params.aspect) : 4 / 5,
  );

  const [frames, setFrames] = useState<FrameOption[]>([]);
  const [sizes, setSizes] = useState<SizePreset[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [favs, setFavs] = useState<Set<string>>(new Set());

  const [activeFrameId, setActiveFrameId] = useState<string>(params.frameId ?? "walnut-premium");
  const [activeSizeId, setActiveSizeId] = useState<string>(params.sizeId ?? "8x10");
  const [activeCat, setActiveCat] = useState<string>("All");
  const [tab, setTab] = useState<TabKey>("FRAME");

  const [matWidthScale, setMatWidthScale] = useState(1); // multiplier
  const [matColor, setMatColor] = useState<string>("#F5F5F0");
  const [frameWidthScale, setFrameWidthScale] = useState(1); // multiplier
  const [saving, setSaving] = useState(false);
  const viewShotRef = useRef<ViewShot>(null);

  useEffect(() => {
    (async () => {
      const [f, s, fav] = await Promise.all([api.getFrames(), api.getSizes(), api.getFavorites()]);
      setFrames(f.frames ?? []);
      setCategories(["All", ...(f.categories ?? [])]);
      setSizes(s.sizes ?? []);
      setFavs(new Set(fav.favorites ?? []));
      const def = (f.frames ?? []).find((x) => x.id === activeFrameId) ?? (f.frames ?? [])[0];
      if (def) {
        setMatColor(def.matColor);
      }
    })();
  }, []);

  const frame = useMemo(
    () => frames.find((f) => f.id === activeFrameId),
    [frames, activeFrameId],
  );
  const size = useMemo(() => sizes.find((s) => s.id === activeSizeId), [sizes, activeSizeId]);

  // When user changes frame, sync mat color to frame's default mat
  useEffect(() => {
    if (frame) setMatColor(frame.matColor);
  }, [activeFrameId]);

  const sizeAspect = size ? size.width / size.height : 4 / 5;

  // available width on screen for the live preview
  const previewMaxW = SCREEN_W - 48;
  const previewMaxH = 380;
  // Fit either width or height
  const fitByWidth = previewMaxW;
  const fitByHeight = previewMaxH * sizeAspect;
  const previewW = Math.min(fitByWidth, fitByHeight);

  const filteredFrames = useMemo(() => {
    if (activeCat === "All") return frames;
    return frames.filter((f) => f.category === activeCat);
  }, [frames, activeCat]);

  const pickPhoto = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert("Photo Access Needed", "Please allow photo access to choose an image.");
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.92,
      base64: true,
    });
    if (!result.canceled && result.assets?.[0]) {
      const a = result.assets[0];
      setPhotoAspect((a.width ?? 4) / (a.height ?? 5));
      setPhotoUri(a.base64 ? `data:image/jpeg;base64,${a.base64}` : a.uri);
    }
  };

  const toggleFav = async (id: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    const next = new Set(favs);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setFavs(next);
    try {
      await api.toggleFavorite(id);
    } catch {}
  };

  const saveProject = async () => {
    if (!photoUri || !frame || !size) {
      Alert.alert("Add a Photo", "Please choose a photo first.");
      return;
    }
    setSaving(true);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    try {
      let thumbBase64: string | undefined;
      try {
        const captured = await captureRef(viewShotRef, {
          format: "jpg",
          quality: 0.7,
          result: "base64",
        });
        thumbBase64 = `data:image/jpeg;base64,${captured}`;
      } catch {}

      await api.createProject({
        title: frame.name,
        photoBase64: photoUri,
        photoAspect,
        frameId: frame.id,
        sizeId: size.id,
        matWidth: frame.matWidth * matWidthScale,
        matColor,
        frameWidth: frame.defaultWidth * frameWidthScale,
        frameColorOverride: null,
        thumbnailBase64: thumbBase64,
      });
      Alert.alert("Saved", "Your framed work is in the Studio gallery.");
    } catch (e) {
      Alert.alert("Could not save", "Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const exportToGallery = async () => {
    if (!photoUri || !frame) {
      Alert.alert("Add a Photo", "Please choose a photo first.");
      return;
    }
    try {
      const perm = await MediaLibrary.requestPermissionsAsync();
      if (!perm.granted) {
        Alert.alert("Permission Needed", "Allow media library access to save the image.");
        return;
      }
      const uri = await captureRef(viewShotRef, { format: "png", quality: 1.0 });
      await MediaLibrary.saveToLibraryAsync(uri);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      Alert.alert("Exported", "Saved to your photos.");
    } catch {
      Alert.alert("Export failed", "Please try again.");
    }
  };

  const openWallPreview = () => {
    if (!photoUri || !frame || !size) {
      Alert.alert("Add a Photo", "Please choose a photo first.");
      return;
    }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    router.push({
      pathname: "/wall-preview",
      params: {
        photo: photoUri,
        photoAspect: String(photoAspect),
        frameId: frame.id,
        sizeId: size.id,
        matWidthScale: String(matWidthScale),
        matColor,
        frameWidthScale: String(frameWidthScale),
      },
    });
  };

  if (!frame || !size) {
    return (
      <View style={[styles.root, styles.center]}>
        <ActivityIndicator color={Colors.accent} />
      </View>
    );
  }

  return (
    <View style={styles.root} testID="editor-screen">
      <SafeAreaView edges={["top"]} style={{ backgroundColor: Colors.bg }}>
        <View style={styles.topBar}>
          <TouchableOpacity onPress={() => router.back()} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} testID="editor-close">
            <Ionicons name="close" size={22} color={Colors.textPrimary} />
          </TouchableOpacity>
          <View>
            <Text style={styles.topLabel}>STUDIO</Text>
            <Text style={styles.topTitle}>{frame.name}</Text>
          </View>
          <TouchableOpacity
            onPress={openWallPreview}
            style={styles.iconBtn}
            testID="editor-wall-preview"
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons name="albums-outline" size={18} color={Colors.textPrimary} />
          </TouchableOpacity>
        </View>
      </SafeAreaView>

      {/* Live preview */}
      <View style={styles.previewArea}>
        <LinearGradient
          colors={["#1A1A1A", "#0A0A0A"]}
          style={StyleSheet.absoluteFill}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
        />
        {!photoUri ? (
          <TouchableOpacity style={styles.pickEmpty} onPress={pickPhoto} testID="editor-pick-empty">
            <Ionicons name="images-outline" size={28} color={Colors.accent} />
            <Text style={styles.pickEmptyTitle}>Add a Photograph</Text>
            <Text style={styles.pickEmptySub}>Choose from your gallery to begin.</Text>
          </TouchableOpacity>
        ) : (
          <ViewShot
            ref={viewShotRef}
            options={{ format: "png", quality: 1 }}
            style={{ alignItems: "center", justifyContent: "center" }}
          >
            <FramedPhoto
              photoUri={photoUri}
              frame={frame}
              containerWidth={previewW}
              aspect={sizeAspect}
              matWidth={frame.matWidth * matWidthScale}
              frameWidth={frame.defaultWidth * frameWidthScale}
              showShadow
            />
          </ViewShot>
        )}
        {photoUri && (
          <TouchableOpacity
            onPress={pickPhoto}
            style={styles.changePhotoBtn}
            testID="editor-change-photo"
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
          >
            <Ionicons name="refresh" size={12} color={Colors.textPrimary} />
            <Text style={styles.changePhotoTxt}>CHANGE PHOTO</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Bottom panel */}
      <View style={[styles.panel, { paddingBottom: insets.bottom + 8 }]}>
        <View style={styles.tabRow}>
          {TABS.map((t) => (
            <TouchableOpacity
              key={t}
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                setTab(t);
              }}
              style={[styles.tabBtn, tab === t && styles.tabBtnActive]}
              testID={`editor-tab-${t}`}
            >
              <Text style={[styles.tabTxt, tab === t && styles.tabTxtActive]}>{t}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {tab === "FRAME" && (
          <View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ paddingHorizontal: 18, gap: 6 }}
              style={{ marginBottom: 10 }}
            >
              {categories.map((c) => {
                const active = activeCat === c;
                return (
                  <TouchableOpacity
                    key={c}
                    onPress={() => {
                      Haptics.selectionAsync().catch(() => {});
                      setActiveCat(c);
                    }}
                    style={[styles.smallChip, active && styles.smallChipActive]}
                    testID={`editor-cat-${c}`}
                  >
                    <Text style={[styles.smallChipTxt, active && styles.smallChipTxtActive]}>
                      {c.toUpperCase()}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ paddingHorizontal: 18, gap: 10 }}
            >
              {filteredFrames.map((f) => {
                const active = f.id === activeFrameId;
                return (
                  <TouchableOpacity
                    key={f.id}
                    onPress={() => {
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                      setActiveFrameId(f.id);
                    }}
                    onLongPress={() => toggleFav(f.id)}
                    style={[styles.frameOpt, active && styles.frameOptActive]}
                    testID={`editor-frame-${f.id}`}
                  >
                    <FramedPhoto
                      photoUri={null}
                      frame={f}
                      containerWidth={72}
                      aspect={1}
                      showShadow={false}
                      showGlassReflection={false}
                    />
                    <Text style={styles.frameOptName} numberOfLines={1}>
                      {f.name}
                    </Text>
                    {favs.has(f.id) && (
                      <View style={styles.favDot}>
                        <Ionicons name="heart" size={9} color={Colors.accent} />
                      </View>
                    )}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        )}

        {tab === "SIZE" && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ paddingHorizontal: 18, gap: 10 }}
          >
            {sizes.map((s) => {
              const active = s.id === activeSizeId;
              return (
                <TouchableOpacity
                  key={s.id}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setActiveSizeId(s.id);
                  }}
                  style={[styles.sizeOpt, active && styles.sizeOptActive]}
                  testID={`editor-size-${s.id}`}
                >
                  <View
                    style={[
                      styles.sizeShape,
                      {
                        width: 36,
                        height: 36 / (s.width / s.height),
                      },
                    ]}
                  />
                  <Text style={[styles.sizeLabel, active && styles.sizeLabelActive]}>
                    {s.label}
                  </Text>
                  <Text style={styles.sizeGroup}>{s.group.toUpperCase()}</Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        )}

        {tab === "MAT" && (
          <View style={{ paddingHorizontal: 18 }}>
            <Text style={styles.controlLabel}>MAT COLOR</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 10 }}
              style={{ marginBottom: 12 }}
            >
              {MAT_PALETTE.map((c) => (
                <TouchableOpacity
                  key={c}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setMatColor(c);
                  }}
                  style={[
                    styles.swatch,
                    { backgroundColor: c },
                    matColor === c && styles.swatchActive,
                  ]}
                  testID={`editor-mat-color-${c}`}
                />
              ))}
            </ScrollView>
            <Text style={styles.controlLabel}>MAT THICKNESS</Text>
            <Slider
              value={matWidthScale}
              minimumValue={0}
              maximumValue={2}
              step={0.05}
              minimumTrackTintColor={Colors.accent}
              maximumTrackTintColor={Colors.border}
              thumbTintColor={Colors.accent}
              onValueChange={setMatWidthScale}
              testID="editor-mat-slider"
            />
          </View>
        )}

        {tab === "WIDTH" && (
          <View style={{ paddingHorizontal: 18 }}>
            <Text style={styles.controlLabel}>FRAME WIDTH</Text>
            <Slider
              value={frameWidthScale}
              minimumValue={0.4}
              maximumValue={1.8}
              step={0.05}
              minimumTrackTintColor={Colors.accent}
              maximumTrackTintColor={Colors.border}
              thumbTintColor={Colors.accent}
              onValueChange={setFrameWidthScale}
              testID="editor-frame-slider"
            />
            <View style={styles.widthHints}>
              <Text style={styles.widthHint}>THIN</Text>
              <Text style={styles.widthHint}>MEDIUM</Text>
              <Text style={styles.widthHint}>THICK</Text>
            </View>
          </View>
        )}

        <View style={styles.actionRow}>
          <TouchableOpacity
            onPress={exportToGallery}
            style={[styles.actionBtn, styles.actionSecondary]}
            testID="editor-export"
          >
            <Ionicons name="download-outline" size={14} color={Colors.textPrimary} />
            <Text style={styles.actionSecondaryTxt}>EXPORT</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={saveProject}
            disabled={saving}
            style={[styles.actionBtn, styles.actionPrimary]}
            testID="editor-save"
          >
            {saving ? (
              <ActivityIndicator color="#0A0A0A" size="small" />
            ) : (
              <>
                <Ionicons name="bookmark" size={14} color="#0A0A0A" />
                <Text style={styles.actionPrimaryTxt}>SAVE TO STUDIO</Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },
  center: { alignItems: "center", justifyContent: "center" },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 22,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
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
  iconBtn: {
    padding: 10,
    backgroundColor: "rgba(255,255,255,0.06)",
    borderWidth: 1,
    borderColor: Colors.border,
  },
  previewArea: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
    paddingVertical: 18,
  },
  pickEmpty: {
    paddingHorizontal: 32,
    paddingVertical: 40,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    alignItems: "center",
    gap: 8,
  },
  pickEmptyTitle: {
    color: Colors.textPrimary,
    fontFamily: Fonts.display,
    fontSize: 22,
    marginTop: 6,
  },
  pickEmptySub: { color: Colors.textMuted, fontFamily: Fonts.body, fontSize: 13 },
  changePhotoBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: "rgba(0,0,0,0.5)",
    borderWidth: 1,
    borderColor: Colors.border,
    marginTop: 16,
  },
  changePhotoTxt: {
    color: Colors.textPrimary,
    fontFamily: Fonts.bodyMedium,
    fontSize: 10,
    letterSpacing: 1.6,
  },
  panel: {
    backgroundColor: Colors.surface,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    paddingTop: 10,
  },
  tabRow: {
    flexDirection: "row",
    justifyContent: "space-around",
    paddingHorizontal: 18,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
    marginBottom: 14,
  },
  tabBtn: { paddingVertical: 6, paddingHorizontal: 6 },
  tabBtnActive: { borderBottomWidth: 1, borderBottomColor: Colors.accent },
  tabTxt: {
    color: Colors.textSecondary,
    fontFamily: Fonts.bodyMedium,
    fontSize: 11,
    letterSpacing: 2,
  },
  tabTxtActive: { color: Colors.accent },
  smallChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  smallChipActive: { borderColor: Colors.accent, backgroundColor: "rgba(196,162,101,0.1)" },
  smallChipTxt: { color: Colors.textSecondary, fontFamily: Fonts.bodyMedium, fontSize: 9, letterSpacing: 1.4 },
  smallChipTxtActive: { color: Colors.accent },
  frameOpt: {
    width: 92,
    padding: 6,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: "center",
    backgroundColor: Colors.bg,
    position: "relative",
  },
  frameOptActive: { borderColor: Colors.accent },
  frameOptName: {
    color: Colors.textSecondary,
    fontFamily: Fonts.body,
    fontSize: 10,
    marginTop: 6,
    textAlign: "center",
  },
  favDot: {
    position: "absolute",
    top: 4,
    right: 4,
    width: 14,
    height: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.6)",
  },
  sizeOpt: {
    minWidth: 78,
    padding: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: "center",
    backgroundColor: Colors.bg,
  },
  sizeOptActive: { borderColor: Colors.accent },
  sizeShape: { borderWidth: 1, borderColor: Colors.borderStrong, marginBottom: 8 },
  sizeLabel: {
    color: Colors.textSecondary,
    fontFamily: Fonts.bodyMedium,
    fontSize: 11,
  },
  sizeLabelActive: { color: Colors.accent },
  sizeGroup: {
    color: Colors.textMuted,
    fontFamily: Fonts.body,
    fontSize: 8,
    letterSpacing: 1.4,
    marginTop: 2,
  },
  controlLabel: {
    color: Colors.textMuted,
    fontFamily: Fonts.bodyMedium,
    fontSize: 10,
    letterSpacing: 2,
    marginBottom: 8,
  },
  swatch: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  swatchActive: { borderColor: Colors.accent, borderWidth: 2 },
  widthHints: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 4,
  },
  widthHint: {
    color: Colors.textMuted,
    fontFamily: Fonts.body,
    fontSize: 9,
    letterSpacing: 1.4,
  },
  actionRow: {
    flexDirection: "row",
    gap: 10,
    paddingHorizontal: 18,
    paddingTop: 14,
  },
  actionBtn: {
    flex: 1,
    paddingVertical: 14,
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
});
