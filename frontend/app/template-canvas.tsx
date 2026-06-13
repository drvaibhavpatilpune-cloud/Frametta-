/**
 * Phase 1 — Premium Mockup Studio canvas (templated-canvas-v1).
 *
 * Renders a single template with the user's artwork warped into the
 * frame opening via Skia. The artwork can be picked from the gallery
 * or captured with the camera; until one is selected the renderer
 * shows the empty mat preview so the user sees the destination
 * geometry up-front.
 *
 * URL params:
 *   templateId  required — the manifest id from /api/templates
 *   photo       optional — a local file URI to seed the artwork
 *   aspect      optional — width/height of the seeded photo
 */
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  ScrollView,
  useWindowDimensions,
} from "react-native";
import { useLocalSearchParams, useRouter, Stack } from "expo-router";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import * as ImagePicker from "expo-image-picker";
import * as Haptics from "expo-haptics";
import { Ionicons } from "@expo/vector-icons";

import { Gallery } from "@/src/lib/theme";
import { templatesApi, type MockupTemplate } from "@/src/lib/templatesApi";
import TemplatedFramedPhoto from "@/src/components/templated/TemplatedFramedPhoto";
import ArtworkCropperModal, {
  type CropResult,
} from "@/src/components/templated/ArtworkCropperModal";
import { downscaleAsset } from "@/src/utils/imageResize";

const HOME = Gallery;

export default function TemplateCanvasScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{
    templateId?: string;
    photo?: string;
    aspect?: string;
  }>();
  const { width } = useWindowDimensions();

  const [template, setTemplate] = useState<MockupTemplate | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [artworkUri, setArtworkUri] = useState<string | null>(
    typeof params.photo === "string" ? params.photo : null,
  );
  const [artworkAspect, setArtworkAspect] = useState<number | null>(
    typeof params.aspect === "string" ? parseFloat(params.aspect) || null : null,
  );
  const [picking, setPicking] = useState(false);

  // ----- mandatory cropper flow -----
  // When a new image is selected we stash its raw uri + native
  // dimensions in `pendingCrop`; the cropper modal opens, the user
  // adjusts the bounding box, and on confirm we commit the cropped
  // result to `artworkUri`. This is the only path from picker →
  // canvas, so no image bypasses the crop step.
  const [pendingCrop, setPendingCrop] = useState<{
    uri: string;
    width: number;
    height: number;
  } | null>(null);

  const handleCropConfirm = useCallback(async (result: CropResult) => {
    try {
      // Cap longest edge at 1200 px before handing off to the
      // Skia useImage hook to prevent texture-memory bloat.
      const w = Math.max(
        1,
        Math.round(result.aspect >= 1 ? 1200 : 1200 * result.aspect),
      );
      const h = Math.max(
        1,
        Math.round(result.aspect >= 1 ? 1200 / result.aspect : 1200),
      );
      const resized = await downscaleAsset(result.uri, w, h);
      setArtworkUri(resized.uri);
      setArtworkAspect(result.aspect);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(
        "[template-canvas] handleCropConfirm downscale threw:",
        err,
      );
      setArtworkUri(result.uri);
      setArtworkAspect(result.aspect);
    } finally {
      setPendingCrop(null);
    }
  }, []);

  const handleCropCancel = useCallback(() => {
    setPendingCrop(null);
  }, []);

  // ----- load template manifest -----
  useEffect(() => {
    let alive = true;
    (async () => {
      const id = typeof params.templateId === "string" ? params.templateId : null;
      if (!id) {
        // Fall back to listing and using the first template.
        try {
          const res = await templatesApi.list();
          if (alive) setTemplate(res.templates[0] || null);
        } catch (e: any) {
          if (alive) setError(e?.message || "No template id provided");
        }
        return;
      }
      try {
        const t = await templatesApi.get(id);
        if (alive) setTemplate(t);
      } catch (e: any) {
        if (alive) setError(e?.message || "Failed to load template");
      }
    })();
    return () => {
      alive = false;
    };
  }, [params.templateId]);

  // ----- canvas display size -----
  const displayWidth = useMemo(() => {
    // 16px gutter on each side; cap at 560pt on wide screens.
    const horizontal = Math.min(width - 32, 560);
    return Math.max(280, horizontal);
  }, [width]);

  // ----- artwork picker -----
  const pickArtwork = useCallback(async () => {
    if (picking) return;
    setPicking(true);
    try {
      Haptics.selectionAsync().catch(() => {});
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert(
          "Photo access needed",
          "Allow photo library access to pick your artwork.",
        );
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        quality: 0.92,
        mediaTypes: "images",
      });
      if (!result.canceled && result.assets?.[0]) {
        const a = result.assets[0];
        // PIPELINE INTERCEPT — the image MUST go through the cropper
        // modal before reaching the Skia renderer. We stash the raw
        // pick here; setting `pendingCrop` opens the modal, whose
        // onConfirm callback commits the cropped result to artworkUri.
        setPendingCrop({
          uri: a.uri,
          width: a.width || 1200,
          height: a.height || 1200,
        });
      }
    } finally {
      setPicking(false);
    }
  }, [picking]);

  const swapTemplate = useCallback(() => {
    router.push("/templates" as any);
  }, [router]);

  // ----- render -----
  return (
    <View style={styles.root} testID="template-canvas-screen">
      <Stack.Screen
        options={{
          headerShown: true,
          headerTitle: "Mockup Studio",
          headerStyle: { backgroundColor: HOME.bg },
          headerTintColor: HOME.gold,
          headerTitleStyle: { color: HOME.ink, fontWeight: "600" },
        }}
      />
      <SafeAreaView edges={["bottom"]} style={styles.flex}>
        <ScrollView
          contentContainerStyle={{
            padding: 16,
            paddingBottom: insets.bottom + 32,
            gap: 16,
            alignItems: "center",
          }}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.headerBlock}>
            <Text style={styles.eyebrow}>TEMPLATED CANVAS · V1</Text>
            <Text style={styles.headline}>
              {template?.name || "Loading template…"}
            </Text>
            {template?.matColorRecommendedName && !artworkUri ? (
              <Text style={styles.subhead}>
                Empty-state mat: {template.matColorRecommendedName}
              </Text>
            ) : null}
            {artworkUri ? (
              <Text style={styles.subhead}>
                Corner-locked 4-point homography fill
              </Text>
            ) : null}
          </View>

          {error ? (
            <View style={styles.errorBox}>
              <Ionicons name="alert-circle" size={18} color="#FF8A6B" />
              <Text style={styles.errorTxt}>{error}</Text>
            </View>
          ) : null}

          {!template && !error ? (
            <View style={styles.loadingBox}>
              <ActivityIndicator color={HOME.gold} />
            </View>
          ) : null}

          {template ? (
            <TemplatedFramedPhoto
              template={template}
              artworkUri={artworkUri}
              artworkAspect={artworkAspect}
              displayWidth={displayWidth}
              testID="templated-framed-photo"
            />
          ) : null}

          {/* Action row */}
          <View style={[styles.actionRow, { width: displayWidth }]}>
            <TouchableOpacity
              style={[styles.primaryBtn]}
              onPress={pickArtwork}
              disabled={picking}
              activeOpacity={0.85}
              testID="template-pick-artwork"
            >
              {picking ? (
                <ActivityIndicator color={HOME.bg} />
              ) : (
                <>
                  <Ionicons
                    name={artworkUri ? "swap-horizontal" : "images"}
                    size={18}
                    color={HOME.bg}
                  />
                  <Text style={styles.primaryBtnTxt}>
                    {artworkUri ? "Change Artwork" : "Choose Artwork"}
                  </Text>
                </>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.secondaryBtn}
              onPress={swapTemplate}
              activeOpacity={0.85}
              testID="template-swap-template"
            >
              <Ionicons name="grid-outline" size={18} color={HOME.gold} />
              <Text style={styles.secondaryBtnTxt}>Browse Templates</Text>
            </TouchableOpacity>
          </View>

          <View style={[styles.devNote, { width: displayWidth }]}>
            <Ionicons name="flask-outline" size={14} color={HOME.gold} />
            <Text style={styles.devNoteTxt}>
              Beta · templated-canvas-v1 — artwork is corner-locked
              to the painted frame via a true 4-point Skia
              perspective warp; zero mat margins inside the opening.
            </Text>
          </View>
        </ScrollView>
      </SafeAreaView>

      {/* Mandatory crop step — modal opens when `pendingCrop` is set
          by the picker callback, closes on confirm/cancel. */}
      <ArtworkCropperModal
        visible={!!pendingCrop}
        imageUri={pendingCrop?.uri ?? null}
        imageWidth={pendingCrop?.width ?? null}
        imageHeight={pendingCrop?.height ?? null}
        onCancel={handleCropCancel}
        onConfirm={handleCropConfirm}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: HOME.bg },
  flex: { flex: 1 },
  headerBlock: { gap: 6, alignItems: "center" },
  eyebrow: {
    color: HOME.gold,
    fontSize: 11,
    letterSpacing: 1.4,
    fontWeight: "600",
  },
  headline: { color: HOME.ink, fontSize: 22, fontWeight: "600", textAlign: "center" },
  subhead: { color: HOME.inkMuted, fontSize: 13, fontStyle: "italic" },
  loadingBox: { padding: 48 },
  errorBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 12,
    borderRadius: 6,
    backgroundColor: "#3a1f1c",
    borderWidth: 1,
    borderColor: "#7c2d22",
  },
  errorTxt: { color: "#ffb7a3", fontSize: 13, flex: 1 },
  actionRow: {
    flexDirection: "row",
    gap: 12,
    marginTop: 8,
  },
  primaryBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 14,
    borderRadius: 8,
    backgroundColor: HOME.gold,
    minHeight: 48,
  },
  primaryBtnTxt: {
    color: HOME.bg,
    fontWeight: "700",
    fontSize: 14,
    letterSpacing: 1.1,
    textTransform: "uppercase",
  },
  secondaryBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 14,
    borderRadius: 8,
    backgroundColor: "transparent",
    borderWidth: 1,
    borderColor: HOME.gold,
    minHeight: 48,
  },
  secondaryBtnTxt: {
    color: HOME.gold,
    fontWeight: "700",
    fontSize: 14,
    letterSpacing: 1.1,
    textTransform: "uppercase",
  },
  devNote: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    padding: 12,
    borderRadius: 6,
    backgroundColor: "rgba(212,175,55,0.06)",
    borderWidth: 1,
    borderColor: "rgba(212,175,55,0.18)",
  },
  devNoteTxt: {
    flex: 1,
    color: HOME.inkMuted,
    fontSize: 12,
    lineHeight: 16,
  },
});
