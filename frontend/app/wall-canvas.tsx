/**
 * Wall Canvas — the primary "Try on Your Wall" experience.
 *
 * MVP scope (June 2025, post-launch-readiness pivot):
 *   • Background: user-uploaded wall photo from AsyncStorage
 *     ("framelab:wallImage:default") — captured by /wall-upload (T3.5A).
 *   • Foreground: the user's framed artwork (FramedPhoto) on top, with
 *     two-finger pinch-to-scale and one-finger drag-to-position.
 *   • Export: full-canvas ViewShot → JPEG @ 0.88 share (primary) and
 *     PNG save to Photos (secondary). Reuses the proven export.tsx
 *     pipeline (encodeForShare logic) so WhatsApp / iMessage receive
 *     a payload that survives compression.
 *
 * Empty-state guards:
 *   • If no wall image persisted → router.replace to /wall-upload
 *     with returnTo=/wall-canvas.
 *   • If no artwork composition staged in exportBus → friendly
 *     "compose first" empty state with a way back to Export.
 *
 * Deferred (v1.1+):
 *   • Project persistence of wallImageUri on the backend.
 *   • Real-world scale calibration.
 *   • AI photoreal render against user wall.
 *   • Perspective auto-correction.
 *   • Wall ambient lighting match.
 */
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Dimensions,
  ActivityIndicator,
  Alert,
  Platform,
} from "react-native";
import { useRouter } from "expo-router";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Image as ExpoImage } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import * as MediaLibrary from "expo-media-library";
import * as Sharing from "expo-sharing";
import * as ImageManipulator from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  Gesture,
  GestureDetector,
  GestureHandlerRootView,
} from "react-native-gesture-handler";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  runOnJS,
} from "react-native-reanimated";
import ViewShot, { captureRef } from "react-native-view-shot";

import { exportBus } from "@/src/lib/exportBus";
import FramedPhoto from "@/src/components/FramedPhoto";

// AsyncStorage key matches the prefix used by /wall-upload (T3.5A).
// V1 uses a single per-device slot ("default"); v1.1 will scope by
// projectId once project-side persistence ships.
const WALL_STORAGE_KEY = "framelab:wallImage:default";

/**
 * Derive a human-readable name for an asset URI. Used in the
 * canvas state card so the user can SEE which image is which
 * (P0 nav-trap fix follow-up — generic "Untitled work" / "Your
 * wall photo" labels weren't enough to communicate state).
 *
 * Strategies (in order):
 *   1. iOS PHAsset URIs (`ph://`) → "Library photo"
 *   2. file:// URIs with a meaningful last segment → that segment
 *   3. data: URIs (base64 from Recent Works) → "Saved artwork"
 *   4. Otherwise → empty string (caller falls back to a default)
 */
function deriveAssetName(uri: string | null | undefined): string {
  if (!uri) return "";
  if (uri.startsWith("ph://")) return "Library photo";
  if (uri.startsWith("data:")) return "Saved artwork";
  try {
    // Strip query string then take the last path segment.
    const clean = uri.split("?")[0];
    const segments = clean.split("/").filter(Boolean);
    const last = segments[segments.length - 1] ?? "";
    // Hex-looking cache filenames (e.g., ImagePicker tmp files) are
    // not human-friendly — return a generic label instead.
    if (/^[a-f0-9-]{20,}\.(jpg|jpeg|png|heic|webp)$/i.test(last)) {
      return "Camera roll photo";
    }
    if (last && last.length < 64) return last;
  } catch {
    /* fallthrough */
  }
  return "";
}

// Gesture clamps — keep the artwork from disappearing off-screen or
// shrinking to nothing.
const MIN_SCALE = 0.4;
const MAX_SCALE = 3.0;

const { width: SCREEN_W, height: SCREEN_H } = Dimensions.get("window");

export default function WallCanvasScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const snap = exportBus.read();

  // ── Wall image hydration ────────────────────────────────────────
  const [wallUri, setWallUri] = useState<string | null>(null);
  const [hydrating, setHydrating] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const stored = await AsyncStorage.getItem(WALL_STORAGE_KEY);
        if (cancelled) return;
        if (!stored) {
          // No wall captured yet — push the user into the intake
          // screen with a return path so they bounce straight back
          // here when they're done.
          router.replace({
            pathname: "/wall-upload",
            params: { returnTo: "/wall-canvas" },
          } as any);
          return;
        }
        setWallUri(stored);
      } catch (e) {
        console.warn("[wall-canvas] hydrate failed:", e);
      } finally {
        if (!cancelled) setHydrating(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [router]);

  // ── Gesture state ──────────────────────────────────────────────
  // Translation and scale of the framed artwork on top of the wall.
  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);
  const scale = useSharedValue(1);

  // Snapshot anchors for relative gestures.
  const startX = useSharedValue(0);
  const startY = useSharedValue(0);
  const startScale = useSharedValue(1);

  const pan = Gesture.Pan()
    .averageTouches(true)
    .onStart(() => {
      startX.value = translateX.value;
      startY.value = translateY.value;
    })
    .onUpdate((e) => {
      translateX.value = startX.value + e.translationX;
      translateY.value = startY.value + e.translationY;
    });

  const pinch = Gesture.Pinch()
    .onStart(() => {
      startScale.value = scale.value;
    })
    .onUpdate((e) => {
      const next = startScale.value * e.scale;
      scale.value = Math.min(Math.max(next, MIN_SCALE), MAX_SCALE);
    });

  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd(() => {
      // Reset transform with a gentle spring.
      translateX.value = withSpring(0);
      translateY.value = withSpring(0);
      scale.value = withSpring(1);
      runOnJS(emitSelectionHaptic)();
    });

  const composed = Gesture.Simultaneous(pan, pinch, doubleTap);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: translateX.value },
      { translateY: translateY.value },
      { scale: scale.value },
    ],
  }));

  // ── Capture / share ────────────────────────────────────────────
  const canvasRef = useRef<ViewShot>(null);
  const [saving, setSaving] = useState(false);
  const [sharing, setSharing] = useState(false);

  // POST-PHASE D — Change Artwork in-place. Pinned to user decision
  // 2 of the homepage promotion: "Default to the most recent artwork
  // automatically… provide a visible 'Change Artwork' action inside
  // the wall canvas." Updates the bus while preserving the active
  // frame + size + mat + wall, so the user stays inside the wall
  // workflow without bouncing back through /editor.
  const [swappingArt, setSwappingArt] = useState(false);
  const onChangeArtwork = useCallback(async () => {
    if (swappingArt) return;
    Haptics.selectionAsync().catch(() => {});
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert(
          "Photo Access Needed",
          "Allow photo access to change the artwork on your wall preview.",
        );
        return;
      }
      setSwappingArt(true);
      const result = await ImagePicker.launchImageLibraryAsync({
        // mediaTypes omitted — defaults to images. Avoids the
        // expo-image-picker 17.x deprecation (P0 picker-fail fix).
        quality: 0.92,
        allowsEditing: false,
      });
      if (result.canceled || !result.assets?.[0] || !snap) return;
      const a = result.assets[0];
      const aspect = (a.width ?? 4) / (a.height ?? 5);
      // Replace just photoUri + photoAspect on the existing snapshot.
      // Frame, size, mat and wall photo are intentionally preserved
      // so the user can A/B different artworks against the same wall
      // and frame without re-staging.
      exportBus.set({
        ...snap,
        photoUri: a.uri,
        photoAspect: aspect,
        // Clear projectId — the live composition no longer represents
        // the persisted project once the user swaps the artwork.
        projectId: undefined,
      });
      // Reset transform so the new artwork lands centered, then
      // gently spring the previous translation back to zero.
      translateX.value = 0;
      translateY.value = 0;
      scale.value = 1;
    } finally {
      setSwappingArt(false);
    }
  }, [snap, swappingArt, translateX, translateY, scale]);

  const captureCanvas = useCallback(async (): Promise<string> => {
    if (!canvasRef.current) {
      throw new Error("Canvas not ready");
    }
    const uri = await captureRef(canvasRef, {
      format: "png",
      quality: 1,
    });
    if (!uri || typeof uri !== "string") {
      throw new Error("Capture returned an invalid URI");
    }
    return uri;
  }, []);

  /**
   * WhatsApp / iMessage-safe re-encode. Identical pattern to
   * export.tsx::encodeForShare — JPEG @ 0.88 keeps the share payload
   * under ~1.5 MB so iOS share extensions don't fall back to a
   * generic file handler and strip the framed bitmap.
   */
  const encodeForShare = useCallback(async (archivalUri: string): Promise<string> => {
    try {
      const reencoded = await ImageManipulator.manipulateAsync(
        archivalUri,
        [],
        { format: ImageManipulator.SaveFormat.JPEG, compress: 0.88 },
      );
      return reencoded.uri;
    } catch (err) {
      console.warn("[wall-canvas] JPEG re-encode failed; falling back to PNG:", err);
      return archivalUri;
    }
  }, []);

  const onSave = useCallback(async () => {
    if (saving) return;
    setSaving(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    try {
      const perm = await MediaLibrary.requestPermissionsAsync();
      if (!perm.granted) {
        Alert.alert(
          "Photo Library access needed",
          "Allow access so your wall preview can be saved to your photos.",
        );
        return;
      }
      const uri = await captureCanvas();
      await MediaLibrary.saveToLibraryAsync(uri);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      Alert.alert("Saved", "Your wall preview is in your photo library.");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error("[wall-canvas] save failed:", msg);
      Alert.alert("Save failed", msg || "Please try again.");
    } finally {
      setSaving(false);
    }
  }, [captureCanvas, saving]);

  const onShare = useCallback(async () => {
    if (sharing) return;
    setSharing(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    try {
      const archivalUri = await captureCanvas();
      const shareUri = await encodeForShare(archivalUri);
      const available = await Sharing.isAvailableAsync();
      if (!available) {
        Alert.alert(
          "Share unavailable",
          "Sharing isn't available on this device. Try Save to Photos instead.",
        );
        return;
      }
      await Sharing.shareAsync(shareUri, {
        mimeType: "image/jpeg",
        UTI: "public.jpeg",
        dialogTitle: snap?.frame?.name
          ? `${snap.frame.name} on your wall`
          : "Your framed wall preview",
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes("cancel") || msg.toLowerCase().includes("dismiss")) {
        // User-cancelled — no-op.
      } else {
        console.error("[wall-canvas] share failed:", msg);
        Alert.alert("Share failed", msg || "Please try again.");
      }
    } finally {
      setSharing(false);
    }
  }, [captureCanvas, encodeForShare, sharing, snap?.frame?.name]);

  // ── Empty / loading states ─────────────────────────────────────
  if (hydrating) {
    return (
      <View style={[styles.root, styles.center]}>
        <ActivityIndicator color="#C4A265" />
        <Text style={styles.loadingTxt}>Loading your wall…</Text>
      </View>
    );
  }

  if (!snap || !snap.frame || !snap.size || !snap.photoUri) {
    // No artwork composition staged — friendly empty state.
    return (
      <SafeAreaView style={[styles.root, { paddingTop: insets.top + 24 }]}>
        <View style={styles.emptyWrap}>
          <Ionicons name="image-outline" size={42} color="#C4A265" />
          <Text style={styles.emptyTitle}>No artwork ready</Text>
          <Text style={styles.emptyBody}>
            Open an artwork in Export, then return here to preview it on your wall.
          </Text>
          <TouchableOpacity
            onPress={() => router.back()}
            style={styles.emptyBackBtn}
            testID="wall-canvas-back"
          >
            <Text style={styles.emptyBackTxt}>BACK</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  // Layout the framed artwork at a comfortable starting size relative
  // to the screen. ~58% of the screen width is a believable "single
  // medium piece on a wall" anchor. The user then pinches to fine-tune.
  const sizeAspect = snap.size.width / snap.size.height;
  const baseFrameWidth = SCREEN_W * 0.58;
  const baseFrameHeight = baseFrameWidth / sizeAspect;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <View style={styles.root}>
        {/* ════ CAPTURE TARGET — wall background + framed artwork ════ */}
        <ViewShot
          ref={canvasRef}
          options={{ format: "png", quality: 1 }}
          style={styles.canvas}
        >
          {/* Wall photo as background */}
          {wallUri ? (
            <ExpoImage
              source={{ uri: wallUri }}
              style={StyleSheet.absoluteFillObject}
              contentFit="cover"
              cachePolicy="memory-disk"
              transition={140}
            />
          ) : (
            <View style={[StyleSheet.absoluteFillObject, { backgroundColor: "#1A1A1A" }]} />
          )}

          {/* Gesture-driven framed artwork on top of the wall */}
          <GestureDetector gesture={composed}>
            <Animated.View
              style={[styles.frameWrap, animatedStyle]}
              testID="wall-canvas-frame"
              collapsable={false}
            >
              <FramedPhoto
                photoUri={snap.photoUri}
                frame={snap.frame}
                containerWidth={baseFrameWidth}
                containerHeight={baseFrameHeight}
                aspect={sizeAspect}
                matWidth={snap.matWidth}
                matColor={snap.matColor}
                frameWidth={snap.frameWidth}
                photoAspect={snap.photoAspect}
                showShadow={true}
                showGlassReflection={false}
              />
            </Animated.View>
          </GestureDetector>
        </ViewShot>

        {/* ════ TOP BAR ════ */}
        <SafeAreaView
          edges={["top"]}
          style={styles.topBarWrap}
          pointerEvents="box-none"
        >
          <View style={styles.topBar} pointerEvents="box-none">
            <TouchableOpacity
              onPress={() => router.back()}
              style={styles.iconBtn}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              testID="wall-canvas-close"
            >
              <Ionicons name="chevron-back" size={20} color="#FFFFFF" />
            </TouchableOpacity>

            <View style={styles.topTitleWrap}>
              <Text style={styles.topKicker}>STEP 3 — PREVIEW ON WALL</Text>
              {/* Structured state card — replaces the previous single
                  italic title. P0 fix: users couldn't tell which
                  image was the artwork vs the wall (a separate
                  screenshot showed both being the same photo). Now
                  every canvas always shows the 3-line summary with
                  the actual filenames derived from each URI. */}
              <View style={styles.stateCard}>
                <View style={styles.stateRow}>
                  <Text style={styles.stateLabel}>ARTWORK</Text>
                  <Text style={styles.stateValue} numberOfLines={1}>
                    {deriveAssetName(snap.photoUri) || "Untitled work"}
                  </Text>
                </View>
                <View style={styles.stateRow}>
                  <Text style={styles.stateLabel}>FRAME</Text>
                  <Text style={styles.stateValue} numberOfLines={1}>
                    {snap.frame?.name ?? "—"}
                  </Text>
                </View>
                <View style={styles.stateRow}>
                  <Text style={styles.stateLabel}>WALL</Text>
                  <Text style={styles.stateValue} numberOfLines={1}>
                    {deriveAssetName(wallUri) || "Your wall photo"}
                  </Text>
                </View>
              </View>
            </View>

            {/* Right cluster — three labelled icon buttons:
                ART · WALL · RESET. P0 nav-trap fix: previously the
                two image icons were visually identical and a Start
                Over action didn't exist. Now each button has a tiny
                gold caption, and Reset clears all state with
                confirmation. */}
            <View style={styles.topRightCluster}>
              <TouchableOpacity
                onPress={onChangeArtwork}
                style={styles.iconBtnCol}
                hitSlop={{ top: 10, bottom: 10, left: 6, right: 6 }}
                disabled={swappingArt}
                testID="wall-canvas-change-artwork"
              >
                <View style={styles.iconBtn}>
                  {swappingArt ? (
                    <ActivityIndicator color="#FFFFFF" size="small" />
                  ) : (
                    <Ionicons name="images-outline" size={16} color="#FFFFFF" />
                  )}
                </View>
                <Text style={styles.iconLabel}>ART</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() =>
                  router.push({
                    pathname: "/wall-upload",
                    params: { returnTo: "/wall-canvas" },
                  } as any)
                }
                style={styles.iconBtnCol}
                hitSlop={{ top: 10, bottom: 10, left: 6, right: 6 }}
                testID="wall-canvas-change-wall"
              >
                <View style={styles.iconBtn}>
                  <Ionicons name="square-outline" size={16} color="#FFFFFF" />
                </View>
                <Text style={styles.iconLabel}>WALL</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => {
                  Alert.alert(
                    "Start Over?",
                    "This will clear your artwork and wall photo, and return you to home.",
                    [
                      { text: "Cancel", style: "cancel" },
                      {
                        text: "Start Over",
                        style: "destructive",
                        onPress: async () => {
                          try {
                            await AsyncStorage.removeItem(WALL_STORAGE_KEY);
                          } catch {}
                          exportBus.clear();
                          Haptics.notificationAsync(
                            Haptics.NotificationFeedbackType.Success,
                          ).catch(() => {});
                          router.replace("/" as any);
                        },
                      },
                    ],
                  );
                }}
                style={styles.iconBtnCol}
                hitSlop={{ top: 10, bottom: 10, left: 6, right: 6 }}
                testID="wall-canvas-start-over"
              >
                <View style={styles.iconBtn}>
                  <Ionicons name="refresh-outline" size={16} color="#FFFFFF" />
                </View>
                <Text style={styles.iconLabel}>RESET</Text>
              </TouchableOpacity>
            </View>
          </View>
        </SafeAreaView>

        {/* ════ HINT (gestures) — fades after a few seconds via opacity timing ════ */}
        <GestureHint />

        {/* ════ BOTTOM ACTION BAR ════ */}
        <SafeAreaView edges={["bottom"]} style={styles.bottomBarWrap}>
          <View style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, 8) }]}>
            <TouchableOpacity
              onPress={onSave}
              style={[styles.actionBtn, styles.actionSecondary]}
              disabled={saving || sharing}
              testID="wall-canvas-save"
            >
              {saving ? (
                <ActivityIndicator color="#FFFFFF" size="small" />
              ) : (
                <>
                  <Ionicons name="download-outline" size={16} color="#FFFFFF" />
                  <Text style={styles.actionSecondaryTxt}>SAVE</Text>
                </>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              onPress={onShare}
              style={[styles.actionBtn, styles.actionPrimary]}
              disabled={sharing || saving}
              testID="wall-canvas-share"
            >
              {sharing ? (
                <ActivityIndicator color="#0A0A0A" size="small" />
              ) : (
                <>
                  <Ionicons name="share-outline" size={16} color="#0A0A0A" />
                  <Text style={styles.actionPrimaryTxt}>SHARE</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </SafeAreaView>
      </View>
    </GestureHandlerRootView>
  );
}

// ── Small helpers ────────────────────────────────────────────────

function emitSelectionHaptic() {
  Haptics.selectionAsync().catch(() => {});
}

/** Gesture hint pill — auto-fades after first interaction window. */
function GestureHint() {
  const opacity = useSharedValue(1);
  useEffect(() => {
    const t = setTimeout(() => {
      opacity.value = withSpring(0, { damping: 18, stiffness: 60 });
    }, 4200);
    return () => clearTimeout(t);
  }, [opacity]);

  const animated = useAnimatedStyle(() => ({ opacity: opacity.value }));

  return (
    <Animated.View pointerEvents="none" style={[styles.hint, animated]}>
      <Ionicons name="move-outline" size={11} color="#FFFFFF" />
      <Text style={styles.hintTxt}>DRAG · PINCH · DOUBLE-TAP TO RESET</Text>
    </Animated.View>
  );
}

// ── Styles ───────────────────────────────────────────────────────

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#0A0A0A" },
  center: { alignItems: "center", justifyContent: "center", gap: 10 },
  loadingTxt: { color: "#A8A395", fontSize: 11, letterSpacing: 2 },

  // Empty state
  emptyWrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 32,
    gap: 14,
    backgroundColor: "#F8F4ED",
  },
  emptyTitle: {
    fontSize: 22,
    color: "#1A1A1A",
    fontWeight: "600",
    marginTop: 4,
  },
  emptyBody: {
    fontSize: 14,
    lineHeight: 21,
    color: "#6E665C",
    textAlign: "center",
    maxWidth: 320,
  },
  emptyBackBtn: {
    marginTop: 18,
    paddingHorizontal: 22,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: "#1A1A1A",
    borderRadius: 22,
  },
  emptyBackTxt: {
    fontSize: 11,
    letterSpacing: 2,
    color: "#1A1A1A",
    fontWeight: "600",
  },

  // Canvas (capture target)
  canvas: {
    flex: 1,
    width: "100%",
    height: "100%",
    backgroundColor: "#0A0A0A",
    alignItems: "center",
    justifyContent: "center",
  },
  frameWrap: {
    // Reanimated transforms position the frame; this view simply
    // holds the FramedPhoto and lets the gesture system listen.
    shadowColor: "#000",
    shadowOpacity: 0.55,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 14 },
    elevation: 12,
  },

  // Top bar — floating
  topBarWrap: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  topTitleWrap: {
    flex: 1,
    paddingHorizontal: 10,
  },
  // Structured ARTWORK / FRAME / WALL state card. Sits under a
  // small STEP 3 eyebrow so the user always knows where they are.
  stateCard: {
    marginTop: 4,
    backgroundColor: "rgba(0,0,0,0.55)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.10)",
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    gap: 3,
  },
  stateRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  stateLabel: {
    color: "#C4A265",
    fontSize: 8.5,
    letterSpacing: 1.6,
    fontWeight: "700",
    width: 56,
  },
  stateValue: {
    color: "#FFFFFF",
    fontSize: 11,
    flex: 1,
  },
  topKicker: {
    color: "#C4A265",
    fontSize: 9,
    letterSpacing: 2.6,
    fontWeight: "600",
  },
  topTitle: {
    color: "#FFFFFF",
    fontSize: 14,
    marginTop: 2,
    maxWidth: 240,
  },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "rgba(0,0,0,0.45)",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.18)",
  },
  // Labelled icon column — ICON over tiny gold caption. Makes the
  // top-bar trio unambiguous (ART vs WALL vs RESET).
  iconBtnCol: { alignItems: "center", gap: 4 },
  iconLabel: {
    color: "#C4A265",
    fontSize: 8,
    letterSpacing: 1.6,
    fontWeight: "700",
  },
  topRightCluster: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  topSubtitle: {
    color: "rgba(255,255,255,0.62)",
    fontSize: 11,
    marginTop: 2,
    letterSpacing: 1.4,
  },

  // Gesture hint pill
  hint: {
    position: "absolute",
    top: Platform.select({ ios: 96, android: 80 }),
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    backgroundColor: "rgba(0,0,0,0.55)",
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.18)",
  },
  hintTxt: {
    color: "#FFFFFF",
    fontSize: 9.5,
    letterSpacing: 1.6,
    fontWeight: "600",
  },

  // Bottom action bar
  bottomBarWrap: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
  },
  bottomBar: {
    flexDirection: "row",
    gap: 12,
    paddingHorizontal: 14,
    paddingTop: 10,
  },
  actionBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 14,
    borderRadius: 12,
    gap: 8,
    minHeight: 48,
  },
  actionPrimary: { backgroundColor: "#C4A265" },
  actionPrimaryTxt: {
    color: "#0A0A0A",
    fontSize: 11,
    letterSpacing: 2,
    fontWeight: "700",
  },
  actionSecondary: {
    backgroundColor: "rgba(0,0,0,0.55)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.25)",
  },
  actionSecondaryTxt: {
    color: "#FFFFFF",
    fontSize: 11,
    letterSpacing: 2,
    fontWeight: "600",
  },
});

// Hint to keep TypeScript from complaining about unused screen height
void SCREEN_H;
