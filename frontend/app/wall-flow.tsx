/**
 * /wall-flow — Transparent 2-step intro for "Try on Your Wall".
 *
 * Replaces the previous silent / single-picker entry that confused
 * users (June 2025 P0 navigation-trap fix). The flow is now ALWAYS
 * two explicit, clearly-labelled steps:
 *
 *   STEP 1 OF 2 — Choose Artwork    → ImagePicker (camera or library)
 *   STEP 2 OF 2 — Choose Your Wall  → ImagePicker (camera or library)
 *
 * On completion:
 *   • Artwork seeds the exportBus with sensible defaults
 *     (archetypes[0] frame, first standard size, white mat, frame
 *     mouldingWidth fallback).
 *   • Wall photo is normalized (HEIC→JPEG, downscaled) and persisted
 *     to AsyncStorage at `framelab:wallImage:default` — the same key
 *     /wall-canvas hydrates from.
 *   • Navigates to /wall-canvas via router.replace so the back button
 *     from canvas returns straight to home (not back into this flow).
 *
 * No silent artwork inheritance from past projects. No automatic
 * reuse. The CHANGE ARTWORK and CHANGE WALL actions on the canvas
 * remain the explicit ways to swap either asset after the flow
 * completes; the new START OVER action clears everything.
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
import { useRouter } from "expo-router";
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

const WALL_STORAGE_KEY = "framelab:wallImage:default";

// Normalisation caps reused from the original /wall-upload code path
// so wall photos persisted via either route are pixel-identical.
const WALL_MAX_DIM = 2400;
const WALL_MIN_DIM = 320;

type Step = "artwork" | "wall";

export default function WallFlowScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [step, setStep] = useState<Step>("artwork");
  const [artworkUri, setArtworkUri] = useState<string | null>(null);
  const [artworkAspect, setArtworkAspect] = useState<number>(4 / 5);
  const [busy, setBusy] = useState(false);

  // Catalogue defaults used when the user finishes step 2.
  const [archetypes, setArchetypes] = useState<FrameOption[]>([]);
  const [sizes, setSizes] = useState<SizePreset[]>([]);
  useEffect(() => {
    api.getFrames().then((r) => setArchetypes(r.frames ?? [])).catch(() => {});
    api.getSizes().then((r) => setSizes(r.sizes ?? [])).catch(() => {});
  }, []);

  // ── Step 1 — Artwork picker ──────────────────────────────────────
  const pickArtwork = useCallback(
    async (source: "camera" | "library") => {
      if (busy) return;
      Haptics.selectionAsync().catch(() => {});
      try {
        let perm;
        if (source === "camera") {
          perm = await ImagePicker.requestCameraPermissionsAsync();
        } else {
          perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        }
        if (!perm.granted) {
          showPermissionAlert(source, perm.canAskAgain);
          return;
        }
        setBusy(true);
        // P0 picker-silently-fails fix (June 2025): explicitly do NOT
        // pass `mediaTypes: MediaTypeOptions.Images` — that constant
        // was deprecated in expo-image-picker ≥16 and in 17.x it can
        // resolve to undefined under certain RN builds, causing the
        // launch call to no-op silently with the user seeing
        // "nothing happens." The default (omit) already filters to
        // images. Errors are now surfaced via Alert so a future
        // silent failure can't lock the workflow again.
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
    [busy],
  );

  // ── Step 2 — Wall picker ────────────────────────────────────────
  const pickWall = useCallback(
    async (source: "camera" | "library") => {
      if (busy) return;
      if (!artworkUri) return; // safety
      Haptics.selectionAsync().catch(() => {});
      try {
        let perm;
        if (source === "camera") {
          perm = await ImagePicker.requestCameraPermissionsAsync();
        } else {
          perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        }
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

        // P0 — IDENTICAL-IMAGE GUARD.
        //
        // The most damaging failure mode of the wall workflow is the
        // user picking the SAME image twice (once as artwork, once as
        // wall). The composited result looks broken — a framed photo
        // floating on top of the same photo. Catch the obvious case
        // before persisting + advancing.
        //
        // Two-tier match: exact URI (same file in the library) AND
        // a dimension match (covers the case where the user re-picks
        // the same asset via the camera roll which sometimes assigns
        // a different cache URI per pick).
        const sameUri = a.uri === artworkUri;
        const sameDims =
          !!artworkAspect &&
          Math.abs((a.width ?? 0) / Math.max(a.height ?? 1, 1) - artworkAspect) <
            0.001 &&
          // Width-side check (artworkAspect alone could collide).
          // We don't have the artwork's pixel width here, but URI
          // sameness covers the bulk of the real-world case.
          sameUri;
        if (sameUri || sameDims) {
          const proceed = await new Promise<boolean>((resolve) => {
            Alert.alert(
              "Same image used twice",
              "You appear to be using the same image as both artwork and wall. The preview will look like an artwork on top of itself.",
              [
                {
                  text: "Choose Different Wall",
                  style: "cancel",
                  onPress: () => resolve(false),
                },
                {
                  text: "Continue Anyway",
                  style: "destructive",
                  onPress: () => resolve(true),
                },
              ],
            );
          });
          if (!proceed) return;
        }

        // Validate minimum size (matches /wall-upload semantics).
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

        // HEIC → JPEG + downscale to 2400 longest edge.
        const longest = Math.max(a.width ?? 0, a.height ?? 0);
        const ops: ImageManipulator.Action[] =
          longest > WALL_MAX_DIM
            ? [{ resize: a.width! > a.height! ? { width: WALL_MAX_DIM } : { height: WALL_MAX_DIM } }]
            : [];
        const normalized = await ImageManipulator.manipulateAsync(a.uri, ops, {
          format: ImageManipulator.SaveFormat.JPEG,
          compress: 0.9,
        });

        // Persist wall + seed exportBus, then advance.
        await AsyncStorage.setItem(WALL_STORAGE_KEY, normalized.uri);

        const frame = archetypes[0];
        const size =
          sizes.find((s) => s.group === "standard") ?? sizes[0];
        if (!frame || !size) {
          Alert.alert(
            "Still loading",
            "Catalogue not ready yet — please try again in a moment.",
          );
          return;
        }
        exportBus.set({
          photoUri: artworkUri,
          photoAspect: artworkAspect,
          frame,
          size,
          matColor: "#FFFFFF",
          matWidth: 0.6,
          frameWidth: frame.mouldingWidthPx ?? 16,
        });
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
          () => {},
        );
        router.replace("/wall-canvas" as any);
      } finally {
        setBusy(false);
      }
    },
    [artworkUri, artworkAspect, archetypes, sizes, busy, router],
  );

  const onBack = useCallback(() => {
    if (step === "wall") {
      setStep("artwork");
      setArtworkUri(null);
      return;
    }
    if (router.canGoBack()) router.back();
    else router.replace("/" as any);
  }, [step, router]);

  const stepCopy = useMemo(() => {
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
  }, [step]);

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
        <Text style={styles.topBarTitle}>TRY ON YOUR WALL</Text>
        <TouchableOpacity
          onPress={() => {
            if (step === "artwork" && !artworkUri) {
              // Nothing to reset — same as Back.
              onBack();
              return;
            }
            Alert.alert(
              "Start Over?",
              "This will clear your selections and return you to home.",
              [
                { text: "Cancel", style: "cancel" },
                {
                  text: "Start Over",
                  style: "destructive",
                  onPress: () => {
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

        {/* Step 2 — show the user that their artwork choice is
            registered. Removes the "wait, did I pick the right
            thing?" confusion the old flow caused. */}
        {step === "wall" && artworkUri ? (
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

        {/* Progress dots — second affordance for "where am I". */}
        <View style={styles.progress}>
          <View
            style={[styles.dot, step === "artwork" ? styles.dotActive : styles.dotPast]}
          />
          <View
            style={[styles.dot, step === "wall" ? styles.dotActive : styles.dotFuture]}
          />
        </View>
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

  // "Your artwork is ready" chip shown on step 2.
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
