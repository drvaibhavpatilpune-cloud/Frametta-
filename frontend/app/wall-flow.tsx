/**
 * /wall-flow — UNIFIED wall-intake flow.
 *
 * P0 LAUNCH-BLOCKER FIX (June 2026): this is now the SINGLE entry
 * point for picking artwork and / or a wall photo. The legacy
 * `/wall-upload` modal has been collapsed into this screen because
 * the two competing intake paths were the root cause of the wall
 * canvas overlay / stale-state bug:
 *
 *   • /wall-canvas, on a real iOS device, occasionally hydrated
 *     AsyncStorage before the wall write had flushed → it pushed a
 *     modal /wall-upload on top of the (still-mounted) /wall-flow.
 *   • /wall-upload had a separate persistence pipeline that did NOT
 *     re-seed exportBus.photoUri → after returning to /wall-canvas
 *     the snap still held a stale artwork URI from a previous broken
 *     session, OR worse, the wall URI itself, which rendered the
 *     wall photo *inside* the framed artwork.
 *
 * The new contract is rigid:
 *
 *   mode=start (default) — Full 2-step flow:
 *     • CLEARS exportBus and the persisted wall image on mount
 *       (no stale state can leak between sessions).
 *     • STEP 1 OF 2 — Choose Artwork
 *     • STEP 2 OF 2 — Choose Your Wall
 *     • → /wall-canvas (router.replace)
 *
 *   mode=artwork — Replace artwork only:
 *     • Preserves the persisted wall image.
 *     • Pick artwork → update exportBus.photoUri + photoAspect.
 *     • → /wall-canvas (router.replace)
 *
 *   mode=wall — Replace wall only:
 *     • Preserves exportBus (artwork + frame + size + mat).
 *     • Pick wall → persist AsyncStorage.
 *     • → /wall-canvas (router.replace)
 *
 * No screen stacking. No modal layering. Each mode begins on the
 * correct step, and progress dots / eyebrow copy adapt.
 */
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
  Platform,
  Linking,
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Image as ExpoImage } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import * as ImageManipulator from "expo-image-manipulator";
import * as Haptics from "expo-haptics";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { Fonts, Gallery } from "@/src/lib/theme";
import { api, type FrameOption, type SizePreset } from "@/src/lib/api";
import { exportBus } from "@/src/lib/exportBus";

// Single canonical key shared with /wall-canvas hydration.
const WALL_STORAGE_KEY = "framelab:wallImage:default";

const WALL_MAX_DIM = 2400;
const WALL_MIN_DIM = 320;

type Step = "artwork" | "wall";
type Mode = "start" | "artwork" | "wall";

export default function WallFlowScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ mode?: string }>();

  // Normalise the mode param. Anything other than "artwork" / "wall"
  // becomes "start" (the safe, fresh-session default).
  const mode: Mode = useMemo(() => {
    const raw = String(params.mode ?? "start");
    if (raw === "artwork" || raw === "wall") return raw;
    return "start";
  }, [params.mode]);

  // Resolve the initial step. In `wall` mode we already have an
  // artwork — go straight to step 2. In `artwork` mode we only need
  // step 1. In `start` mode we run the full flow.
  const initialStep: Step = mode === "wall" ? "wall" : "artwork";
  const [step, setStep] = useState<Step>(initialStep);
  const [artworkUri, setArtworkUri] = useState<string | null>(null);
  const [artworkAspect, setArtworkAspect] = useState<number>(4 / 5);
  const [busy, setBusy] = useState(false);
  // Single-flag gate so the session-reset effect can't render the
  // pickers while the previous session's state is being cleared.
  const [readyForInput, setReadyForInput] = useState<boolean>(mode !== "start");

  // SESSION RESET — mount-time hard reset for the START mode. Clears
  // both halves of the wall-flow state machine:
  //   • exportBus (in-memory snapshot used by /wall-canvas)
  //   • AsyncStorage wall key (background image for /wall-canvas)
  // Without this, a user re-entering the flow after a prior broken
  // session would see the old wall image hydrate behind a brand-new
  // artwork — exactly the "wall in frame" bug class.
  useEffect(() => {
    if (mode !== "start") return;
    let cancelled = false;
    (async () => {
      try {
        exportBus.clear();
        await AsyncStorage.removeItem(WALL_STORAGE_KEY);
      } catch (e) {
        console.warn("[wall-flow] session reset failed (non-fatal):", e);
      } finally {
        if (!cancelled) setReadyForInput(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [mode]);

  // Cache catalogue defaults so completing the flow doesn't race the
  // API. We only seed exportBus from these in `start` mode where the
  // user has no existing snapshot.
  const [archetypes, setArchetypes] = useState<FrameOption[]>([]);
  const [sizes, setSizes] = useState<SizePreset[]>([]);
  useEffect(() => {
    api.getFrames().then((r) => setArchetypes(r.frames ?? [])).catch(() => {});
    api.getSizes().then((r) => setSizes(r.sizes ?? [])).catch(() => {});
  }, []);

  // ── Artwork picker ──────────────────────────────────────────────
  const pickArtwork = useCallback(
    async (source: "camera" | "library") => {
      if (busy || !readyForInput) return;
      Haptics.selectionAsync().catch(() => {});
      try {
        const perm =
          source === "camera"
            ? await ImagePicker.requestCameraPermissionsAsync()
            : await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) {
          showPermissionAlert(source, perm.canAskAgain);
          return;
        }
        setBusy(true);
        const result =
          source === "camera"
            ? await ImagePicker.launchCameraAsync({ quality: 0.92 })
            : await ImagePicker.launchImageLibraryAsync({
                quality: 0.92,
                allowsEditing: false,
              });
        if (result.canceled || !result.assets?.[0]) return;
        const a = result.assets[0];
        const aspect = (a.width ?? 4) / (a.height ?? 5);

        if (mode === "artwork") {
          // EDIT-ARTWORK MODE — preserve everything else on the snap.
          const snap = exportBus.read();
          if (!snap) {
            // Defensive: somehow the snap got wiped while user was
            // mid-pick. Fall through to start-mode behaviour.
            Alert.alert(
              "Session expired",
              "Your wall session has been reset — please start again.",
            );
            router.replace("/wall-flow" as any);
            return;
          }
          exportBus.set({
            ...snap,
            photoUri: a.uri,
            photoAspect: aspect,
            projectId: undefined,
          });
          Haptics.notificationAsync(
            Haptics.NotificationFeedbackType.Success,
          ).catch(() => {});
          router.replace("/wall-canvas" as any);
          return;
        }

        // START MODE — record in local state and advance to step 2.
        setArtworkUri(a.uri);
        setArtworkAspect(aspect);
        setStep("wall");
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error("[wall-flow] artwork picker failed:", msg);
        Alert.alert("Couldn't open picker", msg || "Please try again.");
      } finally {
        setBusy(false);
      }
    },
    [busy, mode, readyForInput, router],
  );

  // ── Wall picker ────────────────────────────────────────────────
  const pickWall = useCallback(
    async (source: "camera" | "library") => {
      if (busy || !readyForInput) return;
      // In start mode we need the freshly-picked artwork from local
      // state. In `wall` mode we instead read it from the existing
      // exportBus snap (so we can identical-URI-guard against it).
      const compareArtworkUri =
        mode === "wall" ? exportBus.read()?.photoUri ?? null : artworkUri;
      if (mode === "start" && !compareArtworkUri) return; // safety
      Haptics.selectionAsync().catch(() => {});
      try {
        const perm =
          source === "camera"
            ? await ImagePicker.requestCameraPermissionsAsync()
            : await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) {
          showPermissionAlert(source, perm.canAskAgain);
          return;
        }
        setBusy(true);
        const result =
          source === "camera"
            ? await ImagePicker.launchCameraAsync({ quality: 0.92 })
            : await ImagePicker.launchImageLibraryAsync({
                quality: 0.92,
                allowsEditing: false,
              });
        if (result.canceled || !result.assets?.[0]) return;
        const a = result.assets[0];

        // IDENTICAL-IMAGE GUARD — covers both modes.
        const sameUri = !!compareArtworkUri && a.uri === compareArtworkUri;
        if (sameUri) {
          const proceed = await new Promise<boolean>((resolve) => {
            Alert.alert(
              "Same image used twice",
              "You appear to be using the same image as both artwork and wall. The preview will look like the artwork on top of itself.",
              [
                { text: "Choose Different Wall", style: "cancel", onPress: () => resolve(false) },
                { text: "Continue Anyway", style: "destructive", onPress: () => resolve(true) },
              ],
            );
          });
          if (!proceed) return;
        }

        if (
          (a.width ?? 0) < WALL_MIN_DIM ||
          (a.height ?? 0) < WALL_MIN_DIM
        ) {
          Alert.alert(
            "Photo too small",
            `Please choose a wall photo at least ${WALL_MIN_DIM}px on each side.`,
          );
          return;
        }

        const longest = Math.max(a.width ?? 0, a.height ?? 0);
        const ops: ImageManipulator.Action[] =
          longest > WALL_MAX_DIM
            ? [
                {
                  resize:
                    (a.width ?? 0) > (a.height ?? 0)
                      ? { width: WALL_MAX_DIM }
                      : { height: WALL_MAX_DIM },
                },
              ]
            : [];
        const normalized = await ImageManipulator.manipulateAsync(a.uri, ops, {
          format: ImageManipulator.SaveFormat.JPEG,
          compress: 0.9,
        });

        // Persist wall BEFORE seeding the bus — that ordering ensures
        // /wall-canvas's hydration step can never race ahead of the
        // wall file being written.
        await AsyncStorage.setItem(WALL_STORAGE_KEY, normalized.uri);

        if (mode === "wall") {
          // EDIT-WALL MODE — keep the rest of the snap intact.
          Haptics.notificationAsync(
            Haptics.NotificationFeedbackType.Success,
          ).catch(() => {});
          router.replace("/wall-canvas" as any);
          return;
        }

        // START MODE — seed the bus from scratch.
        const frame = archetypes[0];
        const size = sizes.find((s) => s.group === "standard") ?? sizes[0];
        if (!frame || !size) {
          Alert.alert(
            "Still loading",
            "Catalogue not ready yet — please try again in a moment.",
          );
          return;
        }
        exportBus.set({
          photoUri: compareArtworkUri!,
          photoAspect: artworkAspect,
          frame,
          size,
          matColor: "#FFFFFF",
          matWidth: 0.6,
          frameWidth: frame.mouldingWidthPx ?? 16,
        });
        Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Success,
        ).catch(() => {});
        router.replace("/wall-canvas" as any);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error("[wall-flow] wall picker failed:", msg);
        Alert.alert("Couldn't open picker", msg || "Please try again.");
      } finally {
        setBusy(false);
      }
    },
    [artworkUri, artworkAspect, archetypes, sizes, busy, mode, readyForInput, router],
  );

  const onBack = useCallback(() => {
    if (mode === "start" && step === "wall") {
      setStep("artwork");
      setArtworkUri(null);
      return;
    }
    if (router.canGoBack()) router.back();
    else router.replace("/" as any);
  }, [step, mode, router]);

  // ── Header copy adapts to mode + step ───────────────────────────
  const stepCopy = useMemo(() => {
    if (mode === "artwork") {
      return {
        eyebrow: "REPLACE ARTWORK",
        title: "Choose New Artwork",
        subtitle:
          "Pick the artwork you'd like to swap in. Your wall and frame stay the same.",
        cameraLabel: "TAKE A PHOTO",
        libraryLabel: "CHOOSE FROM LIBRARY",
      };
    }
    if (mode === "wall") {
      return {
        eyebrow: "REPLACE WALL",
        title: "Choose Your Wall",
        subtitle:
          "Take a new wall photo or pick one from your library. Your artwork and frame stay the same.",
        cameraLabel: "CAPTURE YOUR WALL",
        libraryLabel: "CHOOSE FROM LIBRARY",
      };
    }
    if (step === "artwork") {
      return {
        eyebrow: "STEP 1 OF 2",
        title: "Choose Your Artwork",
        subtitle:
          "Pick the photograph or piece you'd like to see framed on your wall.",
        cameraLabel: "TAKE A PHOTO",
        libraryLabel: "CHOOSE FROM LIBRARY",
      };
    }
    return {
      eyebrow: "STEP 2 OF 2",
      title: "Choose Your Wall",
      subtitle:
        "Take a wall photo or pick one — we'll place your artwork on it next.",
      cameraLabel: "CAPTURE YOUR WALL",
      libraryLabel: "CHOOSE FROM LIBRARY",
    };
  }, [step, mode]);

  // Loading splash while session reset finishes. Prevents the user
  // from interacting with stale state during the brief async cleanup.
  if (!readyForInput) {
    return (
      <SafeAreaView style={[styles.root, styles.center]} edges={["top"]}>
        <ActivityIndicator color={Gallery.gold} />
        <Text style={styles.loadingTxt}>Preparing a fresh session…</Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.root} edges={["top"]}>
      <View style={styles.topBar}>
        <TouchableOpacity
          onPress={onBack}
          style={styles.iconBtn}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          testID="wall-flow-back"
        >
          <Ionicons name="chevron-back" size={20} color={Gallery.ink} />
        </TouchableOpacity>
        <Text style={styles.topBarTitle}>
          {mode === "artwork"
            ? "REPLACE ARTWORK"
            : mode === "wall"
              ? "REPLACE WALL"
              : "TRY ON YOUR WALL"}
        </Text>
        <TouchableOpacity
          onPress={() => {
            Alert.alert(
              "Start Over?",
              "This will clear your selections and return you to home.",
              [
                { text: "Cancel", style: "cancel" },
                {
                  text: "Start Over",
                  style: "destructive",
                  onPress: async () => {
                    try {
                      exportBus.clear();
                      await AsyncStorage.removeItem(WALL_STORAGE_KEY);
                    } catch {}
                    setArtworkUri(null);
                    setStep("artwork");
                    Haptics.notificationAsync(
                      Haptics.NotificationFeedbackType.Success,
                    ).catch(() => {});
                    router.replace("/" as any);
                  },
                },
              ],
            );
          }}
          style={styles.iconBtn}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          testID="wall-flow-start-over"
        >
          <Ionicons name="refresh-outline" size={18} color={Gallery.gold} />
        </TouchableOpacity>
      </View>

      <View
        style={[styles.body, { paddingBottom: Math.max(insets.bottom, 16) + 24 }]}
      >
        <Text style={styles.eyebrow}>{stepCopy.eyebrow}</Text>
        <Text style={styles.title}>{stepCopy.title}</Text>
        <Text style={styles.subtitle}>{stepCopy.subtitle}</Text>

        {/* Artwork chip shows on step 2 of the start mode so the user
            can SEE which artwork is staged. */}
        {mode === "start" && step === "wall" && artworkUri ? (
          <View style={styles.artChip} testID="wall-flow-art-chip">
            <ExpoImage
              source={{ uri: artworkUri }}
              style={styles.artChipThumb}
              contentFit="cover"
            />
            <View style={styles.artChipMeta}>
              <Text style={styles.artChipKicker}>YOUR ARTWORK</Text>
              <Text style={styles.artChipTitle}>Ready to be framed</Text>
            </View>
          </View>
        ) : null}

        <View style={styles.actionsCol}>
          <TouchableOpacity
            style={styles.primaryAction}
            disabled={busy}
            activeOpacity={0.85}
            onPress={() =>
              step === "artwork" ? pickArtwork("library") : pickWall("library")
            }
            testID={
              step === "artwork"
                ? "wall-flow-artwork-library"
                : "wall-flow-wall-library"
            }
          >
            {busy ? (
              <ActivityIndicator color={Gallery.inkOnCream} />
            ) : (
              <>
                <Ionicons name="images-outline" size={18} color={Gallery.inkOnCream} />
                <Text style={styles.primaryActionTxt}>{stepCopy.libraryLabel}</Text>
              </>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.secondaryAction}
            disabled={busy}
            activeOpacity={0.85}
            onPress={() =>
              step === "artwork" ? pickArtwork("camera") : pickWall("camera")
            }
            testID={
              step === "artwork"
                ? "wall-flow-artwork-camera"
                : "wall-flow-wall-camera"
            }
          >
            <Ionicons name="camera-outline" size={18} color={Gallery.gold} />
            <Text style={styles.secondaryActionTxt}>{stepCopy.cameraLabel}</Text>
          </TouchableOpacity>
        </View>

        {/* Progress dots only matter in start mode. */}
        {mode === "start" ? (
          <View style={styles.progress}>
            <View
              style={[styles.dot, step === "artwork" ? styles.dotActive : styles.dotPast]}
            />
            <View
              style={[styles.dot, step === "wall" ? styles.dotActive : styles.dotFuture]}
            />
          </View>
        ) : null}
      </View>
    </SafeAreaView>
  );
}

function showPermissionAlert(source: "camera" | "library", canAskAgain: boolean) {
  const label = source === "camera" ? "Camera" : "Photo Library";
  if (canAskAgain) {
    Alert.alert(
      `${label} access needed`,
      `Allow ${label.toLowerCase()} access so you can pick a photo.`,
    );
    return;
  }
  Alert.alert(
    `${label} access blocked`,
    `Enable ${label.toLowerCase()} access for FrameLab in Settings.`,
    [
      { text: "Cancel", style: "cancel" },
      {
        text: "Open Settings",
        onPress: () => {
          if (Platform.OS === "ios" || Platform.OS === "android") {
            Linking.openSettings();
          }
        },
      },
    ],
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Gallery.bg },
  center: { alignItems: "center", justifyContent: "center", gap: 10 },
  loadingTxt: {
    color: Gallery.inkSoft,
    fontFamily: Fonts.body,
    fontSize: 12,
    letterSpacing: 2,
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingTop: 8,
    paddingBottom: 10,
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: Gallery.bgElev,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Gallery.borderHairline,
    alignItems: "center",
    justifyContent: "center",
  },
  topBarTitle: {
    flex: 1,
    color: Gallery.gold,
    fontFamily: Fonts.bodySemibold,
    fontSize: 11,
    letterSpacing: 3,
    textAlign: "center",
  },
  body: { flex: 1, paddingHorizontal: 28, paddingTop: 18 },

  eyebrow: {
    color: Gallery.gold,
    fontFamily: Fonts.bodyMedium,
    fontSize: 10,
    letterSpacing: 3.4,
  },
  title: {
    color: Gallery.ink,
    fontFamily: Fonts.display,
    fontSize: 30,
    lineHeight: 34,
    marginTop: 8,
  },
  subtitle: {
    color: Gallery.inkSoft,
    fontFamily: Fonts.body,
    fontSize: 14,
    lineHeight: 21,
    marginTop: 12,
    maxWidth: 340,
  },

  artChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: Gallery.bgElev,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Gallery.borderAccent,
    borderRadius: 10,
    padding: 10,
    marginTop: 26,
  },
  artChipThumb: {
    width: 60,
    height: 60,
    borderRadius: 4,
    backgroundColor: "#000",
  },
  artChipMeta: { flex: 1, gap: 4 },
  artChipKicker: {
    color: Gallery.gold,
    fontFamily: Fonts.bodyMedium,
    fontSize: 9,
    letterSpacing: 2,
  },
  artChipTitle: {
    color: Gallery.ink,
    fontFamily: Fonts.body,
    fontSize: 14,
  },

  actionsCol: { gap: 12, marginTop: 32 },
  primaryAction: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Gallery.cream,
    paddingVertical: 16,
    borderRadius: 12,
    gap: 10,
    minHeight: 52,
  },
  primaryActionTxt: {
    color: Gallery.inkOnCream,
    fontFamily: Fonts.bodySemibold,
    fontSize: 13,
    letterSpacing: 2,
  },
  secondaryAction: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Gallery.bgElev,
    paddingVertical: 16,
    borderRadius: 12,
    gap: 10,
    minHeight: 52,
    borderWidth: 1,
    borderColor: Gallery.borderAccent,
  },
  secondaryActionTxt: {
    color: Gallery.gold,
    fontFamily: Fonts.bodySemibold,
    fontSize: 13,
    letterSpacing: 2,
  },

  progress: {
    flexDirection: "row",
    alignSelf: "center",
    gap: 8,
    marginTop: 24,
  },
  dot: { width: 6, height: 6, borderRadius: 3 },
  dotActive: { backgroundColor: Gallery.gold },
  dotPast: { backgroundColor: Gallery.goldDim },
  dotFuture: { backgroundColor: Gallery.inkDim },
});
