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
  Linking,
} from "react-native";
import { useRouter } from "expo-router";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Image as ExpoImage } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import * as MediaLibrary from "expo-media-library";
import * as Sharing from "expo-sharing";
import * as ImageManipulator from "expo-image-manipulator";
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
          // No wall captured yet — push the user into the unified
          // wall-flow intake (which will reset session state and run
          // a fresh 2-step pick). NOTE: this used to redirect to the
          // legacy modal /wall-upload, which on real iOS Expo Go
          // stacked a modal on top of /wall-canvas (which was still
          // on top of /wall-flow). That was the root cause of the
          // "Step 2 visible underneath" launch-blocker.
          router.replace("/wall-flow" as any);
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

  // POST-P0 FIX — Change Artwork now routes through the unified
  // /wall-flow with mode=artwork. The previous in-canvas ImagePicker
  // mutation path was deleted because it allowed exportBus.photoUri
  // to be mutated while /wall-canvas was still rendering the previous
  // snap, briefly producing an inconsistent frame. Going through
  // /wall-flow gives us a clean route boundary AND lets the user back
  // out without committing a swap.
  const onChangeArtwork = useCallback(() => {
    Haptics.selectionAsync().catch(() => {});
    router.push({ pathname: "/wall-flow", params: { mode: "artwork" } } as any);
  }, [router]);

  const captureCanvas = useCallback(async (): Promise<string> => {
    if (!canvasRef.current) {
      console.error("[wall-canvas][capture] canvasRef is null — view not mounted");
      throw new Error("Canvas not ready yet — please wait a moment and try again.");
    }
    // CAPTURE FIX (June 2026 P0 reliability sprint): Animated transforms
    // applied to the framed-photo wrapper can produce a blank or
    // off-centre captureRef output on iOS, because the captured frame
    // is sampled with the user's pan/pinch state. We snap the
    // transform back to identity AND give RN a single paint frame to
    // commit before sampling. The user sees a tiny visual snap which
    // is acceptable for an export action.
    translateX.value = 0;
    translateY.value = 0;
    scale.value = 1;
    await new Promise<void>((resolve) => setTimeout(resolve, 80));
    console.log("[wall-canvas][capture] sampling viewshot…");
    let uri: string;
    try {
      uri = await captureRef(canvasRef, {
        format: "png",
        quality: 1,
        result: "tmpfile",
      });
    } catch (capErr) {
      console.error("[wall-canvas][capture] captureRef threw:", capErr);
      throw new Error(
        "Couldn't snapshot the preview: " +
          (capErr instanceof Error ? capErr.message : String(capErr)),
      );
    }
    if (!uri || typeof uri !== "string" || uri.length < 8) {
      console.error("[wall-canvas][capture] captureRef returned invalid uri:", uri);
      throw new Error("Snapshot returned an empty image — please try again.");
    }
    console.log(
      "[wall-canvas][capture] captured uri=" + uri.slice(0, 60) + "…",
    );
    return uri;
  }, [translateX, translateY, scale]);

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

  // Stable function to start a brand-new project from any
  // post-export state — clears persisted wall + in-memory bus and
  // routes to /wall-flow which will re-clear on mount (idempotent).
  const startNewProject = useCallback(async () => {
    console.log("[wall-canvas] startNewProject → clearing state");
    try {
      await AsyncStorage.removeItem(WALL_STORAGE_KEY);
    } catch (e) {
      console.warn("[wall-canvas] AsyncStorage clear failed (non-fatal):", e);
    }
    exportBus.clear();
    Haptics.notificationAsync(
      Haptics.NotificationFeedbackType.Success,
    ).catch(() => {});
    router.replace("/wall-flow" as any);
  }, [router]);

  const onSave = useCallback(async () => {
    if (saving) {
      console.warn("[wall-canvas][save] ignored — already saving");
      return;
    }
    setSaving(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    console.log("[wall-canvas][save] start");
    try {
      // ── 1. PERMISSION ──────────────────────────────────────────
      let perm;
      try {
        perm = await MediaLibrary.requestPermissionsAsync();
      } catch (permErr) {
        console.error("[wall-canvas][save] permission threw:", permErr);
        Alert.alert(
          "Permission check failed",
          (permErr instanceof Error ? permErr.message : String(permErr)) ||
            "Couldn't check Photo Library access.",
        );
        return;
      }
      if (!perm.granted) {
        console.warn("[wall-canvas][save] permission denied", perm);
        Alert.alert(
          "Photo Library access needed",
          perm.canAskAgain
            ? "Allow Photo Library access so your wall preview can be saved."
            : "Open Settings → FrameLab → Photos and enable access.",
          [
            { text: "Cancel", style: "cancel" },
            ...(perm.canAskAgain
              ? []
              : [
                  {
                    text: "Open Settings",
                    onPress: () => {
                      if (Platform.OS === "ios" || Platform.OS === "android") {
                        Linking.openSettings();
                      }
                    },
                  },
                ]),
          ],
        );
        return;
      }

      // ── 2. CAPTURE ─────────────────────────────────────────────
      const uri = await captureCanvas();

      // ── 3. SAVE TO LIBRARY ─────────────────────────────────────
      try {
        await MediaLibrary.saveToLibraryAsync(uri);
        console.log("[wall-canvas][save] saved to library");
      } catch (saveErr) {
        console.error("[wall-canvas][save] saveToLibraryAsync threw:", saveErr);
        Alert.alert(
          "Couldn't save to Photos",
          (saveErr instanceof Error ? saveErr.message : String(saveErr)) ||
            "Please try again.",
        );
        return;
      }

      // ── 4. SUCCESS + POST-SAVE ACTION SHEET ────────────────────
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      Alert.alert(
        "Saved",
        "Your wall preview is in your photo library.",
        [
          { text: "Done", style: "cancel" },
          {
            text: "Frame Another",
            onPress: () => startNewProject(),
          },
        ],
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error("[wall-canvas][save] unexpected error:", msg);
      Alert.alert("Save failed", msg || "Please try again.");
    } finally {
      setSaving(false);
    }
  }, [captureCanvas, saving, startNewProject]);

  const onShare = useCallback(async () => {
    if (sharing) {
      console.warn("[wall-canvas][share] ignored — already sharing");
      return;
    }
    setSharing(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    console.log("[wall-canvas][share] start");
    try {
      // ── 1. CAPTURE ─────────────────────────────────────────────
      const archivalUri = await captureCanvas();
      // ── 2. RE-ENCODE AS JPEG ───────────────────────────────────
      const shareUri = await encodeForShare(archivalUri);
      console.log("[wall-canvas][share] reencoded for share");
      // ── 3. AVAILABILITY ────────────────────────────────────────
      const available = await Sharing.isAvailableAsync();
      if (!available) {
        console.warn("[wall-canvas][share] Sharing.isAvailableAsync returned false");
        Alert.alert(
          "Share unavailable",
          "Sharing isn't available on this device. Try Save to Photos instead.",
        );
        return;
      }
      // ── 4. PRESENT SHEET ───────────────────────────────────────
      console.log("[wall-canvas][share] opening share sheet");
      await Sharing.shareAsync(shareUri, {
        mimeType: "image/jpeg",
        UTI: "public.jpeg",
        dialogTitle: snap?.frame?.name
          ? `${snap.frame.name} on your wall`
          : "Your framed wall preview",
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      console.log("[wall-canvas][share] sheet dismissed");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes("cancel") || msg.toLowerCase().includes("dismiss")) {
        // User-cancelled — no-op.
        console.log("[wall-canvas][share] user cancelled");
      } else {
        console.error("[wall-canvas][share] failed:", msg);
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
            Pick an artwork and a wall to preview your framed piece.
          </Text>
          <TouchableOpacity
            onPress={() => router.replace("/wall-flow" as any)}
            style={styles.emptyBackBtn}
            testID="wall-canvas-restart"
          >
            <Text style={styles.emptyBackTxt}>START WALL PREVIEW</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  // DEFENSIVE GUARD — if for any reason the artwork URI and wall URI
  // collapsed to the same value (legacy cached state, picker re-using
  // the same temp file), refuse to render the canvas. Instead surface
  // a corrective banner pointing back at /wall-flow so the user can
  // recover without seeing the bug class where the wall photo renders
  // *inside* the framed artwork.
  if (wallUri && snap.photoUri === wallUri) {
    return (
      <SafeAreaView style={[styles.root, { paddingTop: insets.top + 24 }]}>
        <View style={styles.emptyWrap}>
          <Ionicons name="warning-outline" size={42} color="#C4A265" />
          <Text style={styles.emptyTitle}>Same image used twice</Text>
          <Text style={styles.emptyBody}>
            Your artwork and wall photo are the same image. Pick different photos to continue.
          </Text>
          <TouchableOpacity
            onPress={async () => {
              try {
                exportBus.clear();
                await AsyncStorage.removeItem(WALL_STORAGE_KEY);
              } catch {}
              router.replace("/wall-flow" as any);
            }}
            style={styles.emptyBackBtn}
            testID="wall-canvas-recover"
          >
            <Text style={styles.emptyBackTxt}>START OVER</Text>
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
                testID="wall-canvas-change-artwork"
              >
                <View style={styles.iconBtn}>
                  <Ionicons name="images-outline" size={16} color="#FFFFFF" />
                </View>
                <Text style={styles.iconLabel}>ART</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() =>
                  router.push({
                    pathname: "/wall-flow",
                    params: { mode: "wall" },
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
                    "This will clear your artwork and wall photo and begin a fresh project.",
                    [
                      { text: "Cancel", style: "cancel" },
                      {
                        text: "Start Over",
                        style: "destructive",
                        onPress: () => startNewProject(),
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

        {/* Build marker — shown on canvas so the reviewer can confirm
            they're on the new bundle at the EXACT moment Save / Share
            / RESET fire. Removable once real-device sign-off lands. */}
        <View pointerEvents="none" style={styles.buildPill}>
          <Text style={styles.buildPillTxt}>build · wall-canvas · 2026-06-12.a</Text>
        </View>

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

  // Build marker — sits just above the bottom action bar so the
  // reviewer can confirm bundle version when validating Save / Share
  // on a real device. Removable after sign-off.
  buildPill: {
    position: "absolute",
    bottom: 90,
    alignSelf: "center",
    paddingHorizontal: 10,
    paddingVertical: 4,
    backgroundColor: "rgba(0,0,0,0.55)",
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.12)",
  },
  buildPillTxt: {
    color: "rgba(255,255,255,0.7)",
    fontSize: 9,
    letterSpacing: 1.4,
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
