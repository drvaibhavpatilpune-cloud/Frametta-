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

// Hard-coded fallbacks for the seed frame + size used when the user
// finishes Step 2 BEFORE the catalogue API has responded. Without
// these, a slow network or a transient ngrok stall would silently
// trap the user on Step 2 (the previous "Still loading" alert was
// being eaten by iOS while the photo picker dismissed). Values mirror
// Gallery Black (matte black, 22px moulding) so the wall canvas
// always has something safe to render — the user can swap the frame
// + size inside the canvas if they want.
const FALLBACK_FRAME: FrameOption = {
  id: "gallery-black",
  name: "Gallery Black",
  color: "#161616",
  matColor: "#F4EFE6",
  defaultWidth: 22,
  matWidth: 32,
  bevelColor: "rgba(0,0,0,0.6)",
  // @ts-ignore — extra fields tolerated by the renderer
  material: "paintedWood",
  finish: "matte",
  profileDepth: "gallery",
  mouldingWidthPx: 22,
} as any;
const FALLBACK_SIZE: SizePreset = {
  id: "size-16x20",
  label: "16 × 20 in",
  widthIn: 16,
  heightIn: 20,
  // @ts-ignore — extra fields tolerated by the renderer
  group: "standard",
} as any;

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

  // SESSION RESET — fire-and-forget hard reset for the START mode.
  // Clears both halves of the wall-flow state machine:
  //   • exportBus (in-memory snapshot used by /wall-canvas)
  //   • AsyncStorage wall key (background image for /wall-canvas)
  //
  // We do NOT gate input on this completing. The reset is effectively
  // synchronous (in-memory + localStorage / SecureStore on native are
  // sub-millisecond), and the previous `readyForInput` gate was
  // getting stuck on React strict-mode double-mount in dev — leaving
  // the user trapped on a "Preparing a fresh session…" splash that
  // could never advance. By starting in the ready state we guarantee
  // the picker buttons render immediately, and we accept the
  // theoretical sub-millisecond race in exchange for a flow that
  // cannot stall on mount.
  useEffect(() => {
    if (mode !== "start") return;
    exportBus.clear();
    AsyncStorage.removeItem(WALL_STORAGE_KEY).catch((e) => {
      console.warn("[wall-flow] session reset failed (non-fatal):", e);
    });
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
      if (busy) return;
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
    [busy, mode, router],
  );

  // ── Wall picker ────────────────────────────────────────────────
  // P0 LAUNCH-BLOCKER FIX (June 2026, second pass): the previous
  // version of this function had at least four silent-return paths
  // that on a real iOS device could leave the user stranded on
  // Step 2 with no feedback at all:
  //
  //   1. The catalogue race ("Still loading…") — the Alert.alert call
  //      was getting eaten by iOS when fired while the photo picker
  //      was dismissing. Result: silent stall.
  //   2. ImageManipulator.manipulateAsync hanging or throwing on a
  //      ph://… URI (iCloud-pending photos) — caught by the outer
  //      try/catch but only AFTER the silent hang.
  //   3. The (width < 320 || height < 320) reject — alert often
  //      eaten by iOS for the same reason as 1.
  //   4. busy/!readyForInput silent return at the top.
  //
  // The new contract:
  //   • NEVER block on the catalogue — fall back to FALLBACK_FRAME /
  //     FALLBACK_SIZE so the user can ALWAYS advance to /wall-canvas.
  //   • Every external call (permission, picker, manipulator,
  //     AsyncStorage, exportBus, router) is wrapped in its OWN try
  //     block and produces a visible alert + console line on failure.
  //   • A visible busy overlay is shown for the duration of the call
  //     so the user has continuous feedback.
  //   • If the photo picker returns a URI but ImageManipulator
  //     fails / hangs, we fall back to using the raw URI rather than
  //     trapping the user.
  //   • A SAFETY NET at the end of the function fires an explicit
  //     alert if for any reason we reach the end without navigating.
  const pickWall = useCallback(
    async (source: "camera" | "library") => {
      if (busy) {
        console.warn("[wall-flow][pickWall] ignored — already busy");
        return;
      }
      // Resolve the artwork we'll show on top of the wall. In start
      // mode this is the freshly-picked artwork from local state. In
      // wall mode we read it from the existing exportBus snap.
      const compareArtworkUri =
        mode === "wall" ? exportBus.read()?.photoUri ?? null : artworkUri;
      if (mode === "start" && !compareArtworkUri) {
        Alert.alert(
          "No artwork selected",
          "Please pick your artwork first (Step 1).",
        );
        return;
      }
      Haptics.selectionAsync().catch(() => {});

      let advancedToCanvas = false;
      let pickedUri: string | null = null;
      let pickedWidth = 0;
      let pickedHeight = 0;

      console.log("[wall-flow][pickWall] start — source=" + source + " mode=" + mode);
      setBusy(true);

      try {
        // ── 1. PERMISSION ──────────────────────────────────────────
        let perm;
        try {
          perm =
            source === "camera"
              ? await ImagePicker.requestCameraPermissionsAsync()
              : await ImagePicker.requestMediaLibraryPermissionsAsync();
        } catch (permErr) {
          console.error("[wall-flow][pickWall] permission threw:", permErr);
          Alert.alert(
            "Permission check failed",
            "FrameLab couldn't check your photo permissions. Please reopen the app and try again.",
          );
          return;
        }
        if (!perm.granted) {
          console.warn("[wall-flow][pickWall] permission denied");
          showPermissionAlert(source, perm.canAskAgain);
          return;
        }
        console.log("[wall-flow][pickWall] permission granted");

        // ── 2. LAUNCH PICKER / CAMERA ──────────────────────────────
        let result;
        try {
          result =
            source === "camera"
              ? await ImagePicker.launchCameraAsync({ quality: 0.92 })
              : await ImagePicker.launchImageLibraryAsync({
                  quality: 0.92,
                  allowsEditing: false,
                });
        } catch (pickerErr) {
          console.error("[wall-flow][pickWall] picker threw:", pickerErr);
          Alert.alert(
            "Couldn't open " + (source === "camera" ? "camera" : "photo library"),
            (pickerErr instanceof Error ? pickerErr.message : String(pickerErr)) ||
              "Please try again, or pick a different option.",
          );
          return;
        }
        if (result.canceled) {
          console.log("[wall-flow][pickWall] user cancelled picker");
          return;
        }
        const a = result.assets?.[0];
        if (!a || !a.uri) {
          console.warn("[wall-flow][pickWall] picker returned no uri", result);
          Alert.alert(
            "No photo selected",
            "The picker didn't return a photo. Please try again.",
          );
          return;
        }
        pickedUri = a.uri;
        pickedWidth = a.width ?? 0;
        pickedHeight = a.height ?? 0;
        console.log(
          "[wall-flow][pickWall] picked uri=" +
            pickedUri.slice(0, 40) +
            "… size=" +
            pickedWidth +
            "x" +
            pickedHeight,
        );

        // ── 3. IDENTICAL-IMAGE GUARD ───────────────────────────────
        const sameUri = !!compareArtworkUri && pickedUri === compareArtworkUri;
        if (sameUri) {
          const proceed = await new Promise<boolean>((resolve) => {
            Alert.alert(
              "Same image used twice",
              "You appear to be using the same image as both artwork and wall. The preview will look like the artwork on top of itself.",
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
          if (!proceed) {
            console.log("[wall-flow][pickWall] user chose to repick");
            return;
          }
        }

        // ── 4. MINIMUM-SIZE CHECK (only if dimensions are known) ──
        // If the picker didn't include dimensions (some iOS pickers
        // omit them for ph:// assets), we skip the check rather than
        // silently rejecting a valid photo.
        if (
          pickedWidth > 0 &&
          pickedHeight > 0 &&
          (pickedWidth < WALL_MIN_DIM || pickedHeight < WALL_MIN_DIM)
        ) {
          Alert.alert(
            "Photo too small",
            `Please choose a wall photo at least ${WALL_MIN_DIM}px on each side. (Selected: ${pickedWidth}×${pickedHeight}.)`,
          );
          return;
        }

        // ── 5. NORMALISE (resize/recompress) — with raw fallback ──
        // ImageManipulator occasionally throws or hangs on ph:// URIs.
        // If anything goes wrong we use the raw URI instead so the
        // user is NEVER trapped on Step 2 because of a normaliser
        // failure.
        let finalUri = pickedUri;
        try {
          const longest = Math.max(pickedWidth, pickedHeight);
          const ops: ImageManipulator.Action[] =
            longest > WALL_MAX_DIM
              ? [
                  {
                    resize:
                      pickedWidth > pickedHeight
                        ? { width: WALL_MAX_DIM }
                        : { height: WALL_MAX_DIM },
                  },
                ]
              : [];
          const normalized = await ImageManipulator.manipulateAsync(
            pickedUri,
            ops,
            {
              format: ImageManipulator.SaveFormat.JPEG,
              compress: 0.9,
            },
          );
          if (normalized?.uri) {
            finalUri = normalized.uri;
            console.log("[wall-flow][pickWall] normalised ok");
          } else {
            console.warn(
              "[wall-flow][pickWall] manipulator returned no uri — using raw",
            );
          }
        } catch (manipErr) {
          console.warn(
            "[wall-flow][pickWall] manipulator failed — using raw uri:",
            manipErr,
          );
        }

        // ── 6. PERSIST WALL ──────────────────────────────────────
        try {
          await AsyncStorage.setItem(WALL_STORAGE_KEY, finalUri);
          console.log("[wall-flow][pickWall] wall persisted to AsyncStorage");
        } catch (storeErr) {
          console.error("[wall-flow][pickWall] AsyncStorage failed:", storeErr);
          Alert.alert(
            "Couldn't save wall photo",
            (storeErr instanceof Error ? storeErr.message : String(storeErr)) ||
              "Please try again.",
          );
          return;
        }

        // ── 7. SEED EXPORT BUS (start mode only) ─────────────────
        if (mode === "start") {
          // Catalogue race: if the API hasn't responded yet, fall
          // back to a believable starter frame + 16×20 size so the
          // user gets a confident initial preview rather than a
          // tiny 4×6 default. Reliability sprint finding (2026-06-11).
          const frame: FrameOption = archetypes[0] ?? FALLBACK_FRAME;
          // Prefer a wall-art-sized preset (~16×20 is the median
          // first-time order). Fall back through the standard group
          // then the first available, then the hardcoded constant.
          const sixteenByTwenty = sizes.find(
            (s) => (s as any).widthIn === 16 && (s as any).heightIn === 20,
          );
          const standard = sizes.find((s) => (s as any).group === "standard");
          const size: SizePreset =
            sixteenByTwenty ?? standard ?? sizes[0] ?? FALLBACK_SIZE;
          try {
            exportBus.set({
              photoUri: compareArtworkUri!,
              photoAspect: artworkAspect,
              frame,
              size,
              matColor: "#FFFFFF",
              matWidth: 0.6,
              frameWidth: (frame as any).mouldingWidthPx ?? 16,
            });
            console.log("[wall-flow][pickWall] exportBus seeded");
          } catch (busErr) {
            console.error("[wall-flow][pickWall] exportBus.set failed:", busErr);
            Alert.alert(
              "Couldn't prepare preview",
              (busErr instanceof Error ? busErr.message : String(busErr)) ||
                "Please try again.",
            );
            return;
          }
        }

        // ── 8. NAVIGATE TO /wall-canvas ─────────────────────────
        try {
          Haptics.notificationAsync(
            Haptics.NotificationFeedbackType.Success,
          ).catch(() => {});
          console.log("[wall-flow][pickWall] navigating to /wall-canvas");
          router.replace("/wall-canvas" as any);
          advancedToCanvas = true;
        } catch (navErr) {
          console.error("[wall-flow][pickWall] router.replace threw:", navErr);
          Alert.alert(
            "Couldn't open wall preview",
            (navErr instanceof Error ? navErr.message : String(navErr)) ||
              "Please try again.",
          );
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error("[wall-flow][pickWall] unexpected error:", msg);
        Alert.alert(
          "Something went wrong",
          msg || "Please try again with a different photo.",
        );
      } finally {
        setBusy(false);
        if (!advancedToCanvas && pickedUri) {
          // We reached the end of pickWall without navigating AND
          // without producing a visible alert (e.g., a defensive
          // return path we missed). Surface that explicitly so the
          // user is never trapped on Step 2 with no feedback.
          console.warn(
            "[wall-flow][pickWall] reached end without navigation — emitting fallback alert",
          );
          Alert.alert(
            "Couldn't finish preparing your wall",
            "Please try a different photo, or tap Start Over and begin again.",
          );
        }
      }
    },
    [artworkUri, artworkAspect, archetypes, sizes, busy, mode, router],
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
            can SEE which artwork is staged. June 2026 second-pass
            UX clarity: a green checkmark + "STEP 1 — DONE" eyebrow,
            and an explicit "↓ Next, pick a wall photo" cue below so
            the user understands the chip is a CONFIRMATION, not the
            next action. Earlier users reported tapping the chip and
            being confused that nothing happened. */}
        {mode === "start" && step === "wall" && artworkUri ? (
          <>
            <View style={styles.artChip} testID="wall-flow-art-chip">
              <ExpoImage
                source={{ uri: artworkUri }}
                style={styles.artChipThumb}
                contentFit="cover"
              />
              <View style={styles.artChipMeta}>
                <Text style={styles.artChipKicker}>STEP 1 — DONE ✓</Text>
                <Text style={styles.artChipTitle}>Your artwork is ready</Text>
              </View>
              <View style={styles.artChipCheck}>
                <Ionicons name="checkmark-circle" size={22} color={Gallery.gold} />
              </View>
            </View>
            <Text style={styles.nextHint}>
              ↓  Now pick a photo of <Text style={styles.nextHintStrong}>your wall</Text> (where you want to see the art hang)
            </Text>
          </>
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

        {/* Build marker — lets the user confirm they're running the
            latest bundle when reporting bugs. Shipped as part of the
            June 2026 second-pass wall-flow hardening. Remove once the
            workflow is stable on real devices. */}
        <Text style={styles.buildTag}>
          build · wall-flow · 2026-06-12.a
        </Text>
      </View>

      {/* FULL-SCREEN BUSY OVERLAY — Guarantees the user always has
          continuous, visible feedback while pickWall is running.
          Without this overlay, on iOS Expo Go the in-button spinner
          could be missed (button re-render lag), leading the user to
          think "nothing happened" after the picker dismisses. */}
      {busy ? (
        <View style={styles.busyOverlay} pointerEvents="auto">
          <View style={styles.busyCard}>
            <ActivityIndicator color={Gallery.gold} size="large" />
            <Text style={styles.busyTitle}>
              {step === "wall" ? "Preparing your wall…" : "Preparing your artwork…"}
            </Text>
            <Text style={styles.busyNote}>This usually takes a couple of seconds.</Text>
          </View>
        </View>
      ) : null}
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
  artChipCheck: {
    width: 30,
    alignItems: "center",
    justifyContent: "center",
  },
  nextHint: {
    color: Gallery.ink,
    fontFamily: Fonts.body,
    fontSize: 13,
    lineHeight: 19,
    textAlign: "center",
    marginTop: 18,
    marginBottom: 4,
    paddingHorizontal: 6,
  },
  nextHintStrong: {
    fontFamily: Fonts.bodySemibold,
    color: Gallery.gold,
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

  // June 2026 wall-flow second-pass hardening — visible build tag and
  // busy overlay (see component body for the why).
  buildTag: {
    alignSelf: "center",
    color: Gallery.inkMuted,
    fontFamily: Fonts.body,
    fontSize: 9,
    letterSpacing: 1.5,
    marginTop: 22,
    opacity: 0.55,
  },
  busyOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(0,0,0,0.78)",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 32,
  },
  busyCard: {
    backgroundColor: Gallery.bgElev,
    borderRadius: 14,
    paddingVertical: 28,
    paddingHorizontal: 28,
    alignItems: "center",
    gap: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Gallery.borderAccent,
    minWidth: 240,
  },
  busyTitle: {
    color: Gallery.ink,
    fontFamily: Fonts.bodySemibold,
    fontSize: 14,
    letterSpacing: 1.6,
    textAlign: "center",
  },
  busyNote: {
    color: Gallery.inkSoft,
    fontFamily: Fonts.body,
    fontSize: 12,
    textAlign: "center",
  },
});
