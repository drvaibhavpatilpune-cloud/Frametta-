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
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  ScrollView,
  Share,
  useWindowDimensions,
} from "react-native";
import { useLocalSearchParams, useRouter, Stack } from "expo-router";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import * as ImagePicker from "expo-image-picker";
import * as Haptics from "expo-haptics";
import { captureRef } from "react-native-view-shot";
import { Ionicons } from "@expo/vector-icons";

import { Gallery } from "@/src/lib/theme";
import { templatesApi, type MockupTemplate } from "@/src/lib/templatesApi";
import TemplatedFramedPhoto from "@/src/components/templated/TemplatedFramedPhoto";
import ArtworkCropperModal, {
  type CropResult,
} from "@/src/components/templated/ArtworkCropperModal";
import { downscaleAsset } from "@/src/utils/imageResize";
import { useFrameCatalog } from "@/src/lib/framesApi";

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
  // Ref used to snapshot the rendered Skia canvas for native share.
  const canvasShotRef = useRef<View>(null);
  const [sharing, setSharing] = useState(false);

  const [picking, setPicking] = useState(false);

  // 43-frame catalog — chip-tray selection drives the procedural
  // moulding overlay on the curated template.
  const { frames, selectedFrame, setSelectedFrame } = useFrameCatalog();

  // ── Mat board selection engine ──
  // The user can pick from a curated set of museum-board tones, or
  // "No Mat" which collapses the matting and lets the artwork fill
  // the painted frame opening edge-to-edge.
  type MatOption = {
    id: string;
    label: string;
    color: string | null; // null = "no mat" (fill opening, no inset)
  };
  const MAT_OPTIONS: MatOption[] = [
    { id: "bright-white", label: "Bright White", color: "#FFFFFF" },
    { id: "warm-cream", label: "Warm Cream", color: "#FFFDF9" },
    { id: "gallery-gray", label: "Gallery Gray", color: "#EAE8E4" },
    { id: "no-mat", label: "No Mat", color: null },
  ];
  const [selectedMatId, setSelectedMatId] = useState<string>("warm-cream");
  const selectedMat = useMemo(
    () => MAT_OPTIONS.find((m) => m.id === selectedMatId) ?? MAT_OPTIONS[1],
    [selectedMatId],
  );

  const handleShare = useCallback(async () => {
    if (sharing) return;
    setSharing(true);
    try {
      Haptics.selectionAsync().catch(() => {});

      // 1. Capture the exact canvas state via viewShot ref.
      //    `result: 'tmpfile'` writes to the platform's cache
      //    directory and returns a file:// URI that the OS share
      //    sheet can consume directly — no manual cache-write
      //    plumbing required.
      const targetUri = await captureRef(canvasShotRef, {
        format: "jpg",
        quality: 0.95,
        result: "tmpfile",
      });

      // 2. Gate-keep: bail if the snapshot didn't materialise.
      if (!targetUri) {
        throw new Error("Canvas snapshot generation failed");
      }
      // eslint-disable-next-line no-console
      console.log("[template-canvas] share snapshot ready:", targetUri);

      // 3. Dispatch the native iOS/Android share sheet. RN's
      //    `Share.share({ url, message })` is the canonical entry
      //    point — Expo Sharing has been retired here because it
      //    was racing the file-write callback on iOS Expo Go and
      //    failing silently. The `url` field is iOS-specific; on
      //    Android, `message` is what the receiving app consumes
      //    (the JPEG attaches via the system file provider when
      //    `url` is set).
      const result = await Share.share(
        {
          url: targetUri,
          message: "Look at my artwork framed in Mockup Studio!",
        },
        {
          dialogTitle: "Share your framed mockup",
        },
      );
      // eslint-disable-next-line no-console
      console.log("[template-canvas] share result:", result.action);
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error("[template-canvas] sharing sequence collapsed:", error);
      Alert.alert(
        "Couldn't share",
        "Something went wrong capturing the canvas. Please try again.",
      );
    } finally {
      setSharing(false);
    }
  }, [sharing]);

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
        // modal before reaching the Skia renderer. We downscale FIRST
        // (≤1000 px width, 0.7 JPEG quality) so the cropper modal's
        // Image preview doesn't OOM-crash on a 12-48 MP source, then
        // stash the result. Setting `pendingCrop` opens the modal,
        // whose onConfirm callback commits the cropped result to
        // artworkUri.
        const resized = await downscaleAsset(
          a.uri,
          a.width || 1200,
          a.height || 1200,
        );
        setPendingCrop({
          uri: resized.uri,
          width: resized.width,
          height: resized.height,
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
            <View ref={canvasShotRef} collapsable={false}>
              <TemplatedFramedPhoto
                template={template}
                artworkUri={artworkUri}
                artworkAspect={artworkAspect}
                displayWidth={displayWidth}
                frame={selectedFrame}
                matColorOverride={selectedMat.color}
                noMat={selectedMat.color === null}
                testID="templated-framed-photo"
              />
            </View>
          ) : null}

          {/* — Mat board selector — */}
          <View
            style={[styles.matSelectorWrap, { width: displayWidth }]}
            testID="mockup-mat-selector"
          >
            <Text style={styles.matSelectorLabel}>
              MAT BOARD · {selectedMat.label}
            </Text>
            <View style={styles.matSelectorRow}>
              {MAT_OPTIONS.map((m) => {
                const active = selectedMatId === m.id;
                const isNoMat = m.color === null;
                return (
                  <TouchableOpacity
                    key={m.id}
                    onPress={() => {
                      Haptics.selectionAsync().catch(() => {});
                      setSelectedMatId(m.id);
                    }}
                    activeOpacity={0.85}
                    style={[
                      styles.matChip,
                      active ? styles.matChipActive : null,
                    ]}
                    hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
                    testID={`mockup-mat-chip-${m.id}`}
                  >
                    <View
                      style={[
                        styles.matSwatch,
                        isNoMat
                          ? styles.matSwatchNoMat
                          : { backgroundColor: m.color! },
                      ]}
                    >
                      {isNoMat ? (
                        <Ionicons
                          name="close"
                          size={14}
                          color="#666"
                        />
                      ) : null}
                    </View>
                    <Text
                      style={[
                        styles.matChipTxt,
                        active ? styles.matChipTxtActive : null,
                      ]}
                      numberOfLines={1}
                    >
                      {m.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          {/* — Frame chip tray — 43-frame catalog — */}
          {frames.length ? (
            <View
              style={[styles.frameTrayWrap, { width: displayWidth }]}
              testID="mockup-frame-tray"
            >
              <Text style={styles.frameTrayLabel}>
                FRAME · {selectedFrame?.name ?? "—"}
              </Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.frameTrayRow}
              >
                {frames.map((f) => {
                  const spec = {
                    id: f.id,
                    name: f.name,
                    colorHex:
                      f.colorHex || (f as any).color || "#1a1a1a",
                    mouldingWidthPx:
                      f.mouldingWidthPx ?? (f as any).defaultWidth ?? 12,
                    bevelColor:
                      f.bevelColor ?? "rgba(255,255,255,0.08)",
                  };
                  const active = selectedFrame?.id === spec.id;
                  return (
                    <TouchableOpacity
                      key={f.id}
                      onPress={() => {
                        Haptics.selectionAsync().catch(() => {});
                        setSelectedFrame(spec);
                      }}
                      activeOpacity={0.85}
                      style={[
                        styles.frameChip,
                        active ? styles.frameChipActive : null,
                      ]}
                      testID={`mockup-frame-chip-${f.id}`}
                    >
                      <View
                        style={[
                          styles.frameSwatch,
                          { backgroundColor: spec.colorHex },
                        ]}
                      />
                      <Text
                        style={[
                          styles.frameChipTxt,
                          active ? styles.frameChipTxtActive : null,
                        ]}
                        numberOfLines={1}
                      >
                        {f.name}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>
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

          {/* ── Share row — native iOS/Android share sheet ─── */}
          <View style={[styles.shareRow, { width: displayWidth }]}>
            <TouchableOpacity
              style={[styles.shareBtn, sharing ? { opacity: 0.65 } : null]}
              onPress={handleShare}
              activeOpacity={0.85}
              disabled={sharing}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              testID="template-share-button"
            >
              {sharing ? (
                <ActivityIndicator size="small" color={HOME.bg} />
              ) : (
                <Ionicons
                  name="share-social"
                  size={18}
                  color={HOME.bg}
                />
              )}
              <Text style={styles.shareBtnTxt}>
                {sharing ? "Capturing…" : "Share to Socials"}
              </Text>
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
  // ── Native share row ─────────────────────────────────────────
  shareRow: {
    paddingHorizontal: 0,
  },
  shareBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    paddingVertical: 14,
    borderRadius: 10,
    backgroundColor: HOME.gold,
    minHeight: 48,
    shadowColor: HOME.gold,
    shadowOpacity: 0.4,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 0 },
    elevation: 6,
  },
  shareBtnTxt: {
    color: HOME.bg,
    fontSize: 14,
    fontWeight: "700",
    letterSpacing: 1,
    textTransform: "uppercase",
  },
  // ── Frame chip tray ──────────────────────────────────────────
  frameTrayWrap: {
    backgroundColor: HOME.bgElev,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: HOME.borderHairline,
    paddingVertical: 10,
    paddingHorizontal: 12,
    gap: 8,
  },
  frameTrayLabel: {
    color: HOME.gold,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 1.4,
  },
  frameTrayRow: {
    gap: 8,
    paddingRight: 6,
  },
  frameChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: "transparent",
    borderWidth: 1,
    borderColor: HOME.borderHairline,
    minHeight: 36,
    maxWidth: 160,
  },
  frameChipActive: {
    borderColor: HOME.gold,
    backgroundColor: HOME.goldSoft,
  },
  frameSwatch: {
    width: 16,
    height: 16,
    borderRadius: 3,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
  },
  frameChipTxt: {
    color: HOME.inkSoft,
    fontSize: 11,
    fontWeight: "600",
    letterSpacing: 0.4,
  },
  frameChipTxtActive: {
    color: HOME.ink,
  },
  // ── Mat board selector ──────────────────────────────────────
  matSelectorWrap: {
    backgroundColor: HOME.bgElev,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: HOME.borderHairline,
    paddingVertical: 10,
    paddingHorizontal: 12,
    gap: 10,
  },
  matSelectorLabel: {
    color: HOME.gold,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 1.4,
  },
  matSelectorRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  matChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: "transparent",
    borderWidth: 1,
    borderColor: HOME.borderHairline,
    minHeight: 36,
  },
  matChipActive: {
    borderColor: HOME.gold,
    backgroundColor: HOME.goldSoft,
  },
  matSwatch: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.22)",
    alignItems: "center",
    justifyContent: "center",
  },
  matSwatchNoMat: {
    backgroundColor: "rgba(255,255,255,0.06)",
    borderStyle: "dashed",
    borderColor: "rgba(255,255,255,0.35)",
  },
  matChipTxt: {
    color: HOME.inkSoft,
    fontSize: 11,
    fontWeight: "600",
    letterSpacing: 0.4,
  },
  matChipTxtActive: {
    color: HOME.ink,
  },
});
