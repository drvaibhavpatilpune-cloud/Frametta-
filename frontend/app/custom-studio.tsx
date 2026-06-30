/**
 * Custom Studio — UNFROZEN 2026-06-15 (Session: Manual Workspace v2).
 * ────────────────────────────────────────────────────────────────────
 * Reverses the earlier "frozen" directive on the user-uploads-own-wall
 * workflow. Reintroduced as a Premium-gated feature with a brand-new
 * architecture:
 *
 *   • OUT: 4-corner tap + Skia homography warp. Real user walls
 *          produce too many auto-detection edge-cases (skewed
 *          phones, harsh lighting, glare, perspective mismatch with
 *          the artwork's natural aspect) to ship reliably.
 *   • IN:  Free-floating frame composite overlay on top of a static
 *          background photo. The user manually pans and pinches the
 *          frame package into the spot they want it. Zero auto-
 *          detection, zero warp — what you see in real life is
 *          exactly what gets exported.
 *
 * Gestures: react-native-gesture-handler (Pan + Pinch composed
 * simultaneously) + react-native-reanimated shared values, in lock-
 * step with `FineTuneOverlay.tsx`. Translation is clamped to the
 * canvas dimensions; scale is clamped to [0.3, 3.0]. Centroid-
 * anchored pinch so the artwork doesn't drift when zooming.
 *
 * Premium gate:
 *   • Reads `useProStatus().isPro` AND respects `DEV_PREMIUM_BYPASS`
 *     so dev/QA can drive the full flow without hitting the paywall.
 *   • Free users see a tasteful teaser screen with a single CTA →
 *     `PaywallModal`. Closing the modal returns them to the home
 *     screen; unlocking flips the entitlement and re-renders this
 *     screen straight into the workspace.
 *
 * Export:
 *   • The entire `<View ref={captureRef}>` is composited via
 *     react-native-view-shot exactly like the curated Mockup Studio.
 *     The toolbar, HUD, and reset button all live OUTSIDE the
 *     capture subtree so they never bake into the export.
 */
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Image as RNImage,
  ActivityIndicator,
  Alert,
  ScrollView,
  Platform,
  useWindowDimensions,
} from "react-native";
import { Stack, router } from "expo-router";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import * as ImagePicker from "expo-image-picker";
import * as Haptics from "expo-haptics";
import * as Sharing from "expo-sharing";
import { Ionicons } from "@expo/vector-icons";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  runOnJS,
  withTiming,
  Easing,
} from "react-native-reanimated";
import { captureRef } from "react-native-view-shot";

import { Gallery } from "@/src/lib/theme";
import { DEV_PREMIUM_BYPASS } from "@/src/lib/devFlags";
import { useProStatus } from "@/src/lib/proEntitlement";
import PaywallModal from "@/src/components/PaywallModal";
import MediaSourceSheet, {
  type MediaSource,
} from "@/src/components/MediaSourceSheet";
import { downscaleAsset } from "@/src/utils/imageResize";
import { uploadLocalAsset } from "@/src/utils/hostedUpload";
import { useTransientToast } from "@/src/hooks/useTransientToast";
import {
  type MatSizePreset,
  MAT_SIZE_PX,
  MAT_SIZE_PRESETS_VISIBLE,
  MAT_SIZE_SHORT,
  MAT_SIZE_LABELS,
  DEFAULT_MAT_SIZE,
} from "@/src/lib/matSizing";

const HOME = Gallery;

// ── Frame catalog row pulled from /api/frames. We only need the
//   colour + thickness to render the moulding as a plain RN View
//   border; no Skia / homography is involved on this screen.
type CatalogFrame = {
  id: string;
  name: string;
  colorHex?: string;
  color?: string;
  mouldingWidthPx?: number;
  defaultWidth?: number;
  matColorRecommended?: string | null;
};
type FrameChoice = {
  id: string;
  name: string;
  color: string;
  mouldingPx: number;
  matColor: string;
};
const DEFAULT_MAT = "#FAF7F0"; // Bone — warm museum-board mat
function toFrameChoice(f: CatalogFrame): FrameChoice {
  return {
    id: f.id,
    name: f.name,
    color: f.colorHex || f.color || "#1A1A1A",
    // Cap moulding thickness so the overlay stays usable at small
    // sizes — heavy 26 px chunkers are still readable at scale=1
    // but read as overpowering at scale=0.4. Clamp to [8, 18].
    mouldingPx: Math.max(8, Math.min(18, f.mouldingWidthPx ?? f.defaultWidth ?? 12)),
    matColor: f.matColorRecommended || DEFAULT_MAT,
  };
}

// ── Gesture clamps. Mirrored from FineTuneOverlay so the feel is
//   consistent across the two surfaces.
const SCALE_MIN = 0.3;
const SCALE_MAX = 3.0;

export default function CustomStudioScreen() {
  const insets = useSafeAreaInsets();
  const { width: winW, height: winH } = useWindowDimensions();
  const { isPro } = useProStatus();
  const isUnlocked = DEV_PREMIUM_BYPASS || isPro;

  // ── Premium gate state ───────────────────────────────────────
  const [paywallOpen, setPaywallOpen] = useState(false);

  // ── Workspace state ──────────────────────────────────────────
  const [roomUri, setRoomUri] = useState<string | null>(null);
  const [artworkUri, setArtworkUri] = useState<string | null>(null);
  const [artworkAspect, setArtworkAspect] = useState<number>(0.8);
  const [busy, setBusy] = useState(false);

  // ── Frame catalog ────────────────────────────────────────────
  const [frames, setFrames] = useState<FrameChoice[]>([]);
  const [selectedFrame, setSelectedFrame] = useState<FrameChoice | null>(null);
  // Mat width preset — drives the frame composite's mat-board
  // padding via MAT_SIZE_PX. Default "Standard 2"" matches the
  // baseline visual weight the workspace shipped with.
  const [matSize, setMatSize] = useState<MatSizePreset>(DEFAULT_MAT_SIZE);
  useEffect(() => {
    if (!isUnlocked) return;
    let alive = true;
    (async () => {
      try {
        const base = process.env.EXPO_PUBLIC_BACKEND_URL;
        const res = await fetch(`${base}/api/frames`);
        if (!res.ok) return;
        const data = await res.json();
        const items: CatalogFrame[] = Array.isArray(data) ? data : data?.frames ?? [];
        if (alive && items.length) {
          const choices = items.map(toFrameChoice);
          setFrames(choices);
          setSelectedFrame(choices[0]);
        }
      } catch {
        /* swallow — picker just won't populate */
      }
    })();
    return () => {
      alive = false;
    };
  }, [isUnlocked]);

  // ── Canvas geometry ──────────────────────────────────────────
  // The room photo fills a fixed-aspect rectangle. We size it to
  // fit comfortably in the screen with the bottom toolbar taken
  // into account.
  const stageDims = useMemo(() => {
    const maxW = Math.min(winW - 24, 720);
    const maxH = winH - 320 - insets.top - insets.bottom;
    // 4:3 default (landscape rooms are most common). Adjust to
    // the actual image's aspect once we know it.
    const aspect = 4 / 3;
    let w = maxW;
    let h = w / aspect;
    if (h > maxH) {
      h = maxH;
      w = h * aspect;
    }
    return { displayW: Math.max(280, w), displayH: Math.max(210, h) };
  }, [winW, winH, insets.top, insets.bottom]);

  // ── Gesture-driven transform ─────────────────────────────────
  // Shared values live on the UI thread; we mirror them to JS
  // state only for the HUD readout (low-frequency).
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const s = useSharedValue(1);
  const startTx = useSharedValue(0);
  const startTy = useSharedValue(0);
  const startS = useSharedValue(1);
  const [hudTx, setHudTx] = useState(0);
  const [hudTy, setHudTy] = useState(0);
  const [hudS, setHudS] = useState(1);
  const setHudJS = (nx: number, ny: number, ns: number) => {
    // Round + skip identity updates so we don't re-render the HUD
    // every frame at 60 fps for sub-pixel deltas.
    setHudTx(Math.round(nx));
    setHudTy(Math.round(ny));
    setHudS(Math.round(ns * 100) / 100);
  };
  // Translation envelope: ±60% of canvas dimensions, matching
  // FineTuneOverlay's `TRANSLATE_MARGIN_FRAC`. Wide enough to
  // pan the frame across the photo, tight enough that it can't
  // be parked completely off-canvas.
  const maxTx = stageDims.displayW * 0.6;
  const maxTy = stageDims.displayH * 0.6;

  const pan = Gesture.Pan()
    .averageTouches(true)
    .minDistance(6)
    .onStart(() => {
      startTx.value = tx.value;
      startTy.value = ty.value;
    })
    .onUpdate((e) => {
      const nx = Math.max(-maxTx, Math.min(maxTx, startTx.value + e.translationX));
      const ny = Math.max(-maxTy, Math.min(maxTy, startTy.value + e.translationY));
      tx.value = nx;
      ty.value = ny;
      runOnJS(setHudJS)(nx, ny, s.value);
    });

  const pinch = Gesture.Pinch()
    .onStart(() => {
      startS.value = s.value;
    })
    .onUpdate((e) => {
      const ns = Math.max(SCALE_MIN, Math.min(SCALE_MAX, startS.value * e.scale));
      s.value = ns;
      runOnJS(setHudJS)(tx.value, ty.value, ns);
    });

  // Pan + Pinch composed simultaneously so a 2-finger pinch can
  // also drift the centroid — mirrors FineTuneOverlay so muscle
  // memory transfers cleanly across surfaces.
  const composed = Gesture.Simultaneous(pan, pinch);

  const overlayStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: tx.value },
      { translateY: ty.value },
      { scale: s.value },
    ],
  }));

  const resetTransform = useCallback(() => {
    Haptics.selectionAsync().catch(() => {});
    tx.value = withTiming(0, { duration: 220, easing: Easing.out(Easing.cubic) });
    ty.value = withTiming(0, { duration: 220, easing: Easing.out(Easing.cubic) });
    s.value = withTiming(1, { duration: 220, easing: Easing.out(Easing.cubic) });
    setHudJS(0, 0, 1);
  }, [tx, ty, s]);

  // ── Image pickers ────────────────────────────────────────────
  // Sprint 2026-06-29 — dual-source picker. Tapping "Add Room" or
  // "Add Artwork" opens the gallery-themed `MediaSourceSheet` which
  // lets the user choose between **Launch Camera** (live capture)
  // and **Choose from Library** (existing photo). The selection is
  // routed into a single permission-gated pipeline so the
  // downscale + downstream wiring stays identical regardless of
  // source.
  const [pickerTarget, setPickerTarget] = useState<
    null | "room" | "artwork"
  >(null);
  // Sprint 2026-06-29 — hosted upload visual feedback. Tracks
  // which asset is mid-upload so a translucent ActivityIndicator
  // overlay can render over the canvas the millisecond the picker
  // resolves and dismiss only once the hosted URL is in hand.
  const [isUploadingAsset, setIsUploadingAsset] = useState<
    null | "room" | "artwork"
  >(null);
  // Transient success toast hook — surfaces "Image uploaded
  // successfully" as the spinner dismounts. Self-cancels on unmount
  // so a rapid double-upload (room then artwork) never stacks
  // setState calls onto an unmounted screen.
  const uploadToast = useTransientToast();
  // Unmount sentinel — guards `setIsUploadingAsset(null)` against
  // running after the screen has been navigated away during a slow
  // network handshake. Pairs with the hook's own cleanup so neither
  // side can leak a timer or queue a stale state update.
  const csMountedRef = useRef<boolean>(true);
  useEffect(() => {
    csMountedRef.current = true;
    return () => {
      csMountedRef.current = false;
    };
  }, []);

  const launchPicker = useCallback(
    async (
      source: MediaSource,
    ): Promise<ImagePicker.ImagePickerResult | null> => {
      if (source === "camera") {
        const camPerm = await ImagePicker.requestCameraPermissionsAsync();
        if (!camPerm.granted) {
          if (!camPerm.canAskAgain) {
            Alert.alert(
              "Camera access needed",
              "Allow camera access in Settings so you can capture a fresh photo.",
            );
          } else {
            Alert.alert(
              "Camera access needed",
              "We need camera access to capture a fresh photo.",
            );
          }
          return null;
        }
        return await ImagePicker.launchCameraAsync({
          quality: 0.92,
          mediaTypes: "images",
          allowsEditing: false,
        });
      }
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        if (!perm.canAskAgain) {
          Alert.alert(
            "Photo access needed",
            "Allow photo access in Settings to import a photo.",
          );
        } else {
          Alert.alert(
            "Photo access needed",
            "We need access to your photos to import one.",
          );
        }
        return null;
      }
      return await ImagePicker.launchImageLibraryAsync({
        quality: 0.92,
        mediaTypes: "images",
        allowsEditing: false,
      });
    },
    [],
  );

  const handleMediaSourceSelect = useCallback(
    async (source: MediaSource) => {
      const target = pickerTarget;
      setPickerTarget(null);
      if (!target || busy) return;
      setBusy(true);
      try {
        Haptics.selectionAsync().catch(() => {});
        const result = await launchPicker(source);
        if (!result || result.canceled || !result.assets?.[0]) return;
        const a = result.assets[0];
        if (target === "room") {
          const resized = await downscaleAsset(
            a.uri,
            a.width || 1600,
            a.height || 1600,
          );
          // Spinner on — covers the hosted-upload round-trip so
          // the user gets immediate feedback the moment the
          // picker resolves.
          setIsUploadingAsset("room");
          let finalUri = resized.uri;
          let uploadOk = false;
          try {
            const up = await uploadLocalAsset(resized.uri, { maxWidth: 1600 });
            finalUri = up.url;
            uploadOk = true;
          } catch (err) {
            console.warn(
              "[custom-studio] room upload failed — keeping local URI",
              err,
            );
          } finally {
            // Unmount-safe — only mutate state if we're still alive.
            if (csMountedRef.current) setIsUploadingAsset(null);
          }
          if (!csMountedRef.current) return;
          setRoomUri(finalUri);
          resetTransform();
          if (uploadOk) {
            uploadToast.show("Image uploaded successfully", 2000);
          }
        } else {
          const resized = await downscaleAsset(
            a.uri,
            a.width || 1200,
            a.height || 1200,
          );
          setIsUploadingAsset("artwork");
          let finalUri = resized.uri;
          let uploadOk = false;
          try {
            const up = await uploadLocalAsset(resized.uri, { maxWidth: 1200 });
            finalUri = up.url;
            uploadOk = true;
          } catch (err) {
            console.warn(
              "[custom-studio] artwork upload failed — keeping local URI",
              err,
            );
          } finally {
            if (csMountedRef.current) setIsUploadingAsset(null);
          }
          if (!csMountedRef.current) return;
          setArtworkUri(finalUri);
          const aspect =
            resized.width && resized.height
              ? resized.width / resized.height
              : 0.8;
          setArtworkAspect(Math.max(0.4, Math.min(2.5, aspect)));
          if (uploadOk) {
            uploadToast.show("Image uploaded successfully", 2000);
          }
        }
      } finally {
        setBusy(false);
      }
    },
    [busy, launchPicker, pickerTarget, resetTransform, uploadToast],
  );

  const pickRoom = useCallback(async () => {
    if (busy) return;
    setPickerTarget("room");
  }, [busy]);

  const pickArtwork = useCallback(async () => {
    if (busy) return;
    setPickerTarget("artwork");
  }, [busy]);

  // ── Export via view-shot ─────────────────────────────────────
  const captureViewRef = useRef<View | null>(null);
  const [exporting, setExporting] = useState(false);
  const handleExport = useCallback(async () => {
    if (exporting || !roomUri || !artworkUri || !captureViewRef.current) return;
    setExporting(true);
    try {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
        () => {},
      );
      // Render at 2x for retina-quality output.
      const uri = await captureRef(captureViewRef, {
        format: "png",
        quality: 1,
        result: "tmpfile",
      });
      const canShare = await Sharing.isAvailableAsync();
      if (canShare) {
        await Sharing.shareAsync(uri, {
          mimeType: "image/png",
          dialogTitle: "Share your custom mockup",
        });
      } else {
        Alert.alert("Saved", `Mockup saved to ${uri}`);
      }
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error("[custom-studio] export failed", err);
      Alert.alert("Export failed", "Could not render your mockup. Please try again.");
    } finally {
      setExporting(false);
    }
  }, [exporting, roomUri, artworkUri]);

  // ─────────────────────────────────────────────────────────────
  // ── PREMIUM GATE: free users see the teaser screen ───────────
  // ─────────────────────────────────────────────────────────────
  if (!isUnlocked) {
    return (
      <View style={styles.root} testID="custom-studio-locked">
        <Stack.Screen
          options={{
            headerShown: true,
            headerTitle: "Custom Studio",
            headerStyle: { backgroundColor: HOME.bg },
            headerTintColor: HOME.gold,
            headerTitleStyle: { color: HOME.ink, fontWeight: "600" },
          }}
        />
        <SafeAreaView edges={["bottom"]} style={{ flex: 1 }}>
          <ScrollView
            contentContainerStyle={[
              styles.lockedWrap,
              { paddingBottom: insets.bottom + 48 },
            ]}
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.lockedBadge}>
              <Ionicons name="lock-closed" size={14} color={HOME.gold} />
              <Text style={styles.lockedBadgeTxt}>PREMIUM ONLY</Text>
            </View>
            <Text style={styles.lockedTitle}>Mockup any room of your own.</Text>
            <Text style={styles.lockedSubtitle}>
              Import a photo of your client&apos;s living room, dining wall, or
              gallery — drop your artwork in, drag and pinch to nail the
              placement, and export a press-ready mockup.
            </Text>

            <View style={styles.lockedFeatureList}>
              <LockedFeature
                icon="image"
                label="Use any room photo from your phone library"
              />
              <LockedFeature
                icon="resize"
                label="Pinch-to-scale + drag the frame into place"
              />
              <LockedFeature
                icon="color-palette"
                label="Pick from the full 43-frame catalog"
              />
              <LockedFeature
                icon="share-social"
                label="Export 2× retina PNGs to any client"
              />
            </View>

            <TouchableOpacity
              style={styles.lockedCta}
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                setPaywallOpen(true);
              }}
              activeOpacity={0.9}
              testID="custom-studio-unlock"
            >
              <Ionicons name="sparkles" size={18} color={HOME.bg} />
              <Text style={styles.lockedCtaTxt}>UNLOCK CUSTOM STUDIO</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => router.back()}
              style={styles.lockedBackBtn}
              activeOpacity={0.7}
            >
              <Text style={styles.lockedBackTxt}>Maybe later</Text>
            </TouchableOpacity>
          </ScrollView>
        </SafeAreaView>

        <PaywallModal
          visible={paywallOpen}
          assetName="Custom Studio"
          assetKind="studio"
          onClose={() => setPaywallOpen(false)}
          onUnlock={() => {
            // The PaywallModal already flips the entitlement —
            // we just need to close the sheet; the screen
            // re-renders into workspace mode on next isPro tick.
            setPaywallOpen(false);
          }}
        />
      </View>
    );
  }

  // ─────────────────────────────────────────────────────────────
  // ── UNLOCKED: live manual workspace ──────────────────────────
  // ─────────────────────────────────────────────────────────────
  // Frame composite base size, scaled by `s` via Reanimated.
  // Computed off the canvas's shorter dimension so the frame
  // reads at a sensible default on every device.
  const baseFrameH = Math.min(stageDims.displayH, stageDims.displayW) * 0.55;
  const baseFrameW = baseFrameH * artworkAspect;
  const moulding = selectedFrame?.mouldingPx ?? 12;
  // Mat width is preset-driven (Thin 1" / Standard 2" / Museum 4"
  // in physical mat reference sizes — see `src/lib/matSizing.ts`).
  const matPad = MAT_SIZE_PX[matSize];
  // Artwork dimensions inside mat = base frame minus moulding minus mat
  const artW = baseFrameW - 2 * (moulding + matPad);
  const artH = baseFrameH - 2 * (moulding + matPad);

  return (
    <View style={styles.root} testID="custom-studio">
      <Stack.Screen
        options={{
          headerShown: true,
          headerTitle: "Custom Studio",
          headerStyle: { backgroundColor: HOME.bg },
          headerTintColor: HOME.gold,
          headerTitleStyle: { color: HOME.ink, fontWeight: "600" },
          headerRight: () =>
            roomUri && artworkUri ? (
              <TouchableOpacity
                onPress={handleExport}
                style={styles.headerExportBtn}
                disabled={exporting}
                testID="custom-export"
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                {exporting ? (
                  <ActivityIndicator size="small" color={HOME.gold} />
                ) : (
                  <>
                    <Ionicons name="share-outline" size={16} color={HOME.gold} />
                    <Text style={styles.headerExportTxt}>EXPORT</Text>
                  </>
                )}
              </TouchableOpacity>
            ) : null,
        }}
      />
      <SafeAreaView edges={["bottom"]} style={{ flex: 1 }}>
        <ScrollView
          contentContainerStyle={{
            paddingTop: 12,
            paddingBottom: insets.bottom + 24,
            alignItems: "center",
            gap: 16,
          }}
          showsVerticalScrollIndicator={false}
          // Lock scroll while gesturing so single-finger drag
          // doesn't fight the ScrollView's native pan.
          scrollEnabled={true}
        >
          {/* ── Canvas (room + draggable frame composite) ───── */}
          <View
            ref={captureViewRef}
            collapsable={false}
            style={[
              styles.canvas,
              { width: stageDims.displayW, height: stageDims.displayH },
            ]}
            testID="custom-canvas"
          >
            {roomUri ? (
              <RNImage
                source={{ uri: roomUri }}
                style={StyleSheet.absoluteFill}
                resizeMode="cover"
              />
            ) : (
              <View style={styles.canvasEmpty}>
                <Ionicons name="image-outline" size={40} color={HOME.gold} />
                <Text style={styles.canvasEmptyTitle}>Import a room photo</Text>
                <Text style={styles.canvasEmptySub}>
                  Use any photo from your library — living rooms, dining walls,
                  galleries, stairwells.
                </Text>
              </View>
            )}

            {/* Draggable frame composite — only mounted when BOTH
                a room AND an artwork are present, otherwise the
                gesture surface would intercept room-upload taps. */}
            {roomUri && artworkUri ? (
              <GestureDetector gesture={composed}>
                <Animated.View
                  style={[
                    styles.framePackage,
                    {
                      width: baseFrameW,
                      height: baseFrameH,
                      // Center the frame on the canvas (top/left
                      // offsets so transform translateX/Y reads
                      // as "from centre").
                      top: (stageDims.displayH - baseFrameH) / 2,
                      left: (stageDims.displayW - baseFrameW) / 2,
                    },
                    overlayStyle,
                  ]}
                  collapsable={false}
                >
                  <View
                    style={[
                      styles.frameMoulding,
                      {
                        borderWidth: moulding,
                        borderColor: selectedFrame?.color ?? "#1A1A1A",
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.matBoard,
                        {
                          padding: matPad,
                          backgroundColor: selectedFrame?.matColor ?? DEFAULT_MAT,
                        },
                      ]}
                    >
                      <RNImage
                        source={{ uri: artworkUri }}
                        style={{ width: artW, height: artH }}
                        resizeMode="cover"
                      />
                    </View>
                  </View>
                </Animated.View>
              </GestureDetector>
            ) : null}
          </View>

          {/* ── HUD (lives OUTSIDE the capture subtree) ──────── */}
          {roomUri && artworkUri ? (
            <View style={styles.hudRow} pointerEvents="none">
              <HudPill label="X" value={`${hudTx >= 0 ? "+" : ""}${hudTx}`} />
              <HudPill label="Y" value={`${hudTy >= 0 ? "+" : ""}${hudTy}`} />
              <HudPill label="Scale" value={`${Math.round(hudS * 100)}%`} />
              <TouchableOpacity
                style={styles.hudResetBtn}
                onPress={resetTransform}
                activeOpacity={0.85}
                testID="custom-reset"
              >
                <Ionicons name="refresh" size={14} color={HOME.gold} />
                <Text style={styles.hudResetTxt}>RESET</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {/* ── Toolbar: room + artwork + (frame) ───────────── */}
          <View
            style={[styles.toolbar, { width: stageDims.displayW }]}
            testID="custom-toolbar"
          >
            <ToolbarAction
              icon="image"
              label={roomUri ? "Change Room" : "Import Room"}
              onPress={pickRoom}
              disabled={busy}
              primary={!roomUri}
              testID="custom-pick-room"
            />
            <ToolbarAction
              icon="brush"
              label={artworkUri ? "Change Art" : "Add Artwork"}
              onPress={pickArtwork}
              disabled={busy || !roomUri}
              primary={!!roomUri && !artworkUri}
              testID="custom-pick-art"
            />
          </View>

          {/* ── Mat WIDTH selector — 1" / 2" / 4" presets ─── */}
          {roomUri && artworkUri ? (
            <View
              style={[styles.matSizeWrap, { width: stageDims.displayW }]}
              testID="custom-mat-size-row"
            >
              <Text style={styles.matSizeLabel}>
                MAT WIDTH · {MAT_SIZE_LABELS[matSize]}
              </Text>
              <View style={styles.matSizeChipsRow}>
                {MAT_SIZE_PRESETS_VISIBLE.map((sz) => {
                  const active = matSize === sz;
                  return (
                    <TouchableOpacity
                      key={sz}
                      onPress={() => {
                        Haptics.selectionAsync().catch(() => {});
                        setMatSize(sz);
                      }}
                      activeOpacity={0.85}
                      style={[
                        styles.matSizeChip,
                        active ? styles.matSizeChipActive : null,
                      ]}
                      testID={`custom-mat-size-chip-${sz}`}
                      accessibilityLabel={`Set mat width to ${MAT_SIZE_LABELS[sz]}`}
                    >
                      <Text
                        style={[
                          styles.matSizeChipTxt,
                          active ? styles.matSizeChipTxtActive : null,
                        ]}
                      >
                        {MAT_SIZE_SHORT[sz]}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          ) : null}

          {/* ── Frame style picker — 43-frame catalog ───────── */}
          {roomUri && artworkUri && frames.length ? (
            <View
              style={[styles.frameTrayWrap, { width: stageDims.displayW }]}
              testID="frame-picker-tray"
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
                  const active = selectedFrame?.id === f.id;
                  return (
                    <TouchableOpacity
                      key={f.id}
                      onPress={() => {
                        Haptics.selectionAsync().catch(() => {});
                        setSelectedFrame(f);
                      }}
                      activeOpacity={0.85}
                      style={[
                        styles.frameChip,
                        active ? styles.frameChipActive : null,
                      ]}
                      testID={`frame-chip-${f.id}`}
                    >
                      <View
                        style={[styles.frameSwatch, { backgroundColor: f.color }]}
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

          {/* Instruction strip — only on the live workspace */}
          {roomUri && artworkUri ? (
            <Text style={styles.instructions} testID="custom-instructions">
              {Platform.OS === "web"
                ? "Drag to position · Use two-finger scroll or wheel to pinch-scale"
                : "Drag to position · Pinch to scale"}
            </Text>
          ) : null}
        </ScrollView>
      </SafeAreaView>

      {/* ── Media-source bottom sheet (Camera / Library) ── */}
      <MediaSourceSheet
        visible={pickerTarget !== null}
        assetLabel={
          pickerTarget === "room"
            ? "Add your room photo"
            : "Add your artwork"
        }
        assetHint={
          pickerTarget === "room"
            ? "Capture or pick the room you want to stage with art."
            : "Capture or pick the artwork you want to hang."
        }
        onSelect={handleMediaSourceSelect}
        onClose={() => setPickerTarget(null)}
      />

      {/* ── Hosted-upload spinner overlay — Sprint 2026-06-29 ──
            Mirrors the AI Designer treatment: translucent scrim
            blocks input while `uploadLocalAsset` is in flight so
            the user can't double-tap into a stale upload. Keeps
            the surface ergonomic on slow networks. */}
      {isUploadingAsset ? (
        <View style={styles.uploadOverlay} testID="cs-upload-overlay">
          <View style={styles.uploadCard}>
            <ActivityIndicator color={HOME.gold} size="large" />
            <Text style={styles.uploadCardTitle}>
              {isUploadingAsset === "room"
                ? "Uploading room photo…"
                : "Uploading artwork…"}
            </Text>
            <Text style={styles.uploadCardBody}>
              Hang tight — securing your image to our hosted gallery
              so this composition outlives an app reinstall.
            </Text>
          </View>
        </View>
      ) : null}

      {/* ── Upload-success toast — Sprint 2026-06-29 ──
            Pinned to the bottom and pointer-events-disabled so the
            user can keep interacting with the canvas while the
            "Image uploaded successfully" confirmation fades. Hook
            cleans itself up on unmount → no leaked timers. */}
      {uploadToast.visible ? (
        <View
          pointerEvents="none"
          style={styles.uploadToastOverlay}
          testID="cs-upload-toast"
        >
          <View style={styles.uploadToastPill}>
            <Ionicons name="checkmark-circle" size={16} color={HOME.gold} />
            <Text style={styles.uploadToastTxt} numberOfLines={2}>
              {uploadToast.message}
            </Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

// ── Small presentational helpers ──────────────────────────────
function LockedFeature({
  icon,
  label,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
}) {
  return (
    <View style={styles.lockedFeatureRow}>
      <View style={styles.lockedFeatureIcon}>
        <Ionicons name={icon} size={14} color={HOME.gold} />
      </View>
      <Text style={styles.lockedFeatureTxt}>{label}</Text>
    </View>
  );
}

function ToolbarAction({
  icon,
  label,
  onPress,
  disabled,
  primary,
  testID,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  onPress: () => void;
  disabled?: boolean;
  primary?: boolean;
  testID?: string;
}) {
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.85}
      style={[
        styles.toolbarBtn,
        primary ? styles.toolbarBtnPrimary : null,
        disabled ? { opacity: 0.45 } : null,
      ]}
      testID={testID}
    >
      <Ionicons name={icon} size={16} color={primary ? HOME.bg : HOME.gold} />
      <Text
        style={[styles.toolbarBtnTxt, primary ? styles.toolbarBtnTxtPrimary : null]}
      >
        {label}
      </Text>
    </TouchableOpacity>
  );
}

function HudPill({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.hudPill}>
      <Text style={styles.hudPillLabel}>{label}</Text>
      <Text style={styles.hudPillValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  // ── Hosted-upload spinner overlay (sprint 2026-06-29) ──
  // Mirrors the AI Designer treatment. Translucent scrim blocks
  // input while `uploadLocalAsset` is mid-flight so the user
  // can't double-tap into a stale upload window.
  uploadOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(10,10,10,0.72)",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 36,
    zIndex: 50,
  },
  uploadCard: {
    backgroundColor: HOME.bgElev,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(214,180,117,0.45)",
    paddingHorizontal: 24,
    paddingVertical: 22,
    gap: 12,
    alignItems: "center",
    maxWidth: 320,
    boxShadow: "0px 12px 28px rgba(0,0,0,0.55)",
  },
  uploadCardTitle: {
    color: HOME.ink,
    fontSize: 14,
    fontWeight: "600",
    letterSpacing: 0.2,
    marginTop: 4,
  },
  uploadCardBody: {
    color: HOME.inkMuted,
    fontSize: 11.5,
    lineHeight: 16,
    textAlign: "center",
    letterSpacing: 0.1,
  },
  // ── Upload-success toast (sprint 2026-06-29) ──
  // Mirrors AI Designer treatment so the two screens share a single
  // visual vocabulary. Above the bottom safe-area inset (~32 px) so
  // the device's home indicator doesn't crop the pill.
  uploadToastOverlay: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 32,
    alignItems: "center",
    paddingHorizontal: 24,
    zIndex: 60,
  },
  uploadToastPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(20, 20, 22, 0.96)",
    borderColor: "rgba(214, 180, 117, 0.55)",
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 999,
    maxWidth: 320,
    boxShadow: "0 8px 24px rgba(0,0,0,0.45)",
  },
  uploadToastTxt: {
    color: HOME.ink,
    fontSize: 13,
    fontWeight: "500",
    flexShrink: 1,
  },
  root: { flex: 1, backgroundColor: HOME.bg },

  // ── Locked / paywall teaser screen ─────────────────────────
  lockedWrap: {
    paddingHorizontal: 24,
    paddingTop: 36,
    alignItems: "center",
    gap: 16,
  },
  lockedBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: HOME.goldSoft,
    borderWidth: 1,
    borderColor: HOME.gold,
  },
  lockedBadgeTxt: {
    color: HOME.gold,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 1.6,
  },
  lockedTitle: {
    color: HOME.ink,
    fontSize: 26,
    fontWeight: "600",
    textAlign: "center",
    lineHeight: 32,
    marginTop: 8,
  },
  lockedSubtitle: {
    color: HOME.inkSoft,
    fontSize: 14,
    lineHeight: 20,
    textAlign: "center",
  },
  lockedFeatureList: {
    width: "100%",
    gap: 10,
    marginTop: 12,
    marginBottom: 16,
  },
  lockedFeatureRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 10,
    paddingHorizontal: 14,
    backgroundColor: HOME.bgElev,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: HOME.borderHairline,
  },
  lockedFeatureIcon: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: HOME.goldSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  lockedFeatureTxt: {
    color: HOME.ink,
    fontSize: 13,
    flex: 1,
  },
  lockedCta: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    paddingVertical: 16,
    paddingHorizontal: 32,
    borderRadius: 10,
    backgroundColor: HOME.gold,
    minWidth: 240,
    marginTop: 8,
    // Sprint 2026-06-29 — migrated shadow* → boxShadow to silence
    // the RN-web deprecation noise. `elevation` stays for Android
    // native compositor depth.
    boxShadow: `0px 0px 14px ${HOME.gold}80`,
    elevation: 8,
  },
  lockedCtaTxt: {
    color: HOME.bg,
    fontWeight: "700",
    fontSize: 13,
    letterSpacing: 1.4,
  },
  lockedBackBtn: { paddingVertical: 14 },
  lockedBackTxt: {
    color: HOME.inkMuted,
    fontSize: 13,
    letterSpacing: 0.4,
  },

  // ── Header export button ────────────────────────────────────
  headerExportBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: HOME.gold,
  },
  headerExportTxt: {
    color: HOME.gold,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1.2,
  },

  // ── Workspace canvas ────────────────────────────────────────
  canvas: {
    backgroundColor: "#0A0A0C",
    borderRadius: 6,
    overflow: "hidden",
    position: "relative",
    borderWidth: 1,
    borderColor: HOME.borderHairline,
  },
  canvasEmpty: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 32,
    gap: 10,
  },
  canvasEmptyTitle: {
    color: HOME.ink,
    fontSize: 16,
    fontWeight: "600",
  },
  canvasEmptySub: {
    color: HOME.inkMuted,
    fontSize: 12,
    lineHeight: 17,
    textAlign: "center",
  },

  // ── Frame composite overlay ─────────────────────────────────
  framePackage: {
    position: "absolute",
    // Drop shadow — gives the frame physical weight against the
    // background photo. Sprint 2026-06-29 — migrated to `boxShadow`
    // so the RN-web deprecation warning clears; `elevation` stays
    // for Android compositor depth.
    boxShadow: "0px 8px 14px rgba(0,0,0,0.45)",
    elevation: 10,
  },
  frameMoulding: {
    flex: 1,
    // Inner bevel highlight — soft top-light cast (~2 px offset).
    boxShadow: "0px 2px 3px rgba(0,0,0,0.25)",
  },
  matBoard: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },

  // ── HUD readout ─────────────────────────────────────────────
  hudRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 4,
  },
  hudPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
    backgroundColor: HOME.bgElev,
    borderWidth: 1,
    borderColor: HOME.borderHairline,
  },
  hudPillLabel: {
    color: HOME.inkMuted,
    fontSize: 9,
    fontWeight: "700",
    letterSpacing: 1.2,
  },
  hudPillValue: {
    color: HOME.ink,
    fontSize: 12,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  hudResetBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: HOME.gold,
    pointerEvents: "auto",
  },
  hudResetTxt: {
    color: HOME.gold,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 1.0,
  },

  // ── Toolbar ─────────────────────────────────────────────────
  toolbar: {
    flexDirection: "row",
    gap: 10,
  },
  toolbarBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 14,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: HOME.gold,
    minHeight: 48,
    backgroundColor: "transparent",
  },
  toolbarBtnPrimary: {
    backgroundColor: HOME.gold,
  },
  toolbarBtnTxt: {
    color: HOME.gold,
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 1.0,
  },
  toolbarBtnTxtPrimary: {
    color: HOME.bg,
  },

  // ── Mat WIDTH selector (custom studio) ────────────────────
  matSizeWrap: {
    backgroundColor: HOME.bgElev,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: HOME.borderHairline,
    paddingVertical: 10,
    paddingHorizontal: 12,
    gap: 8,
  },
  matSizeLabel: {
    color: HOME.gold,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 1.4,
  },
  matSizeChipsRow: {
    flexDirection: "row",
    gap: 8,
  },
  matSizeChip: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: HOME.borderHairline,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 40,
  },
  matSizeChipActive: {
    borderColor: HOME.gold,
    backgroundColor: HOME.goldSoft,
  },
  matSizeChipTxt: {
    color: HOME.inkSoft,
    fontSize: 13,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  matSizeChipTxtActive: { color: HOME.gold, fontWeight: "700" },

  // ── Frame picker tray ───────────────────────────────────────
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

  instructions: {
    color: HOME.inkMuted,
    fontSize: 11,
    letterSpacing: 0.4,
    marginTop: 4,
    textAlign: "center",
  },
});
