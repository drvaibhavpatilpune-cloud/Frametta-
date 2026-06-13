/**
 * Custom Studio — Path B of the new twin-path menu.
 *
 * Lets the user supply their OWN wall photograph (camera or library),
 * tap the 4 corners where their painting should hang, drop in an
 * artwork (mandatory cropper pass), and render the result through the
 * exact same Skia 4-point homography + drop-shadow + ambient-light +
 * glass-glare pipeline that drives the curated Mockup Studio. The
 * custom photo is fed in as an ad-hoc `MockupTemplate` so the
 * downstream renderer doesn't even know it's looking at a user wall
 * instead of a curated room.
 *
 * Stages (linear, single screen):
 *   1. pick-wall    → image picker (gallery or camera) → next
 *   2. tap-corners  → WallCornerPicker (4 taps clockwise + drag fine-tune) → next
 *   3. pick-art     → image picker → cropper modal → next
 *   4. render       → TemplatedFramedPhoto with the synthesised template
 *
 * Each stage offers a back/edit action so the user can fix any
 * earlier choice without restarting.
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
import { Stack } from "expo-router";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import * as ImagePicker from "expo-image-picker";
import * as Haptics from "expo-haptics";
import { Image as ExpoImage } from "expo-image";
import { Ionicons } from "@expo/vector-icons";

import { Gallery } from "@/src/lib/theme";
import type { MockupTemplate } from "@/src/lib/templatesApi";
import TemplatedFramedPhoto from "@/src/components/templated/TemplatedFramedPhoto";
import type { FrameSpec } from "@/src/components/templated/SkiaTemplateCanvas";
import ArtworkCropperModal, {
  type CropResult,
} from "@/src/components/templated/ArtworkCropperModal";
import WallCornerPicker, {
  cornersToSourcePixels,
  type Point,
} from "@/src/components/templated/WallCornerPicker";
import { downscaleAsset } from "@/src/utils/imageResize";

const HOME = Gallery;

// Backend frame catalog row → minimal FrameSpec the renderer needs.
type CatalogFrame = {
  id: string;
  name: string;
  colorHex?: string;
  color?: string;
  mouldingWidthPx?: number;
  defaultWidth?: number;
  bevelColor?: string | null;
  material?: string;
  finish?: string;
};
function toFrameSpec(f: CatalogFrame): FrameSpec {
  return {
    id: f.id,
    name: f.name,
    colorHex: f.colorHex || f.color || "#1a1a1a",
    mouldingWidthPx: f.mouldingWidthPx ?? f.defaultWidth ?? 12,
    bevelColor: f.bevelColor ?? "rgba(255,255,255,0.08)",
  };
}

type Stage = "pick-wall" | "tap-corners" | "pick-art" | "render";

type WallImage = {
  uri: string;
  width: number;
  height: number;
};

export default function CustomStudioScreen() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();

  // ── State machine ────────────────────────────────────────────
  const [stage, setStage] = useState<Stage>("pick-wall");
  const [wall, setWall] = useState<WallImage | null>(null);
  const [corners, setCorners] = useState<Point[]>([]);
  const [artworkUri, setArtworkUri] = useState<string | null>(null);
  const [artworkAspect, setArtworkAspect] = useState<number | null>(null);
  const [pendingCrop, setPendingCrop] = useState<{
    uri: string;
    width: number;
    height: number;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  // ── Frame catalog (43 frames) ───────────────────────────────
  const [frames, setFrames] = useState<CatalogFrame[]>([]);
  const [selectedFrame, setSelectedFrame] = useState<FrameSpec | null>(null);
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const base = process.env.EXPO_PUBLIC_BACKEND_URL;
        const res = await fetch(`${base}/api/frames`);
        if (!res.ok) return;
        const data = await res.json();
        const items: CatalogFrame[] = Array.isArray(data) ? data : data?.frames ?? [];
        if (alive && items.length) {
          setFrames(items);
          setSelectedFrame(toFrameSpec(items[0]));
        }
      } catch {
        /* swallow — picker just won't populate */
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  // ── Picker helpers ───────────────────────────────────────────
  const pickWall = useCallback(
    async (source: "library" | "camera") => {
      if (busy) return;
      setBusy(true);
      try {
        Haptics.selectionAsync().catch(() => {});
        let perm;
        if (source === "camera") {
          perm = await ImagePicker.requestCameraPermissionsAsync();
        } else {
          perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        }
        if (!perm.granted) {
          Alert.alert(
            source === "camera" ? "Camera access needed" : "Photo access needed",
            "Allow access to use your own wall photograph.",
          );
          return;
        }
        const result =
          source === "camera"
            ? await ImagePicker.launchCameraAsync({
                quality: 0.92,
                mediaTypes: "images",
              })
            : await ImagePicker.launchImageLibraryAsync({
                quality: 0.92,
                mediaTypes: "images",
              });
        if (!result.canceled && result.assets?.[0]) {
          const a = result.assets[0];
          // ─ Downscale to ≤1200 px longest edge BEFORE the URI
          //   reaches state. Camera output (12-48 MP) would
          //   otherwise bloat Skia's texture memory and crash the
          //   JS thread on mid-range devices.
          const resized = await downscaleAsset(
            a.uri,
            a.width || 1200,
            a.height || 1200,
          );
          setWall({
            uri: resized.uri,
            width: resized.width,
            height: resized.height,
          });
          setCorners([]); // reset corners — they were for the old wall
          setStage("tap-corners");
        }
      } finally {
        setBusy(false);
      }
    },
    [busy],
  );

  const pickArt = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      Haptics.selectionAsync().catch(() => {});
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert("Photo access needed", "Allow access to pick your artwork.");
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        quality: 0.92,
        mediaTypes: "images",
      });
      if (!result.canceled && result.assets?.[0]) {
        const a = result.assets[0];
        // ─ CRITICAL: downscale BEFORE handing to the cropper.
        //   The cropper modal loads the URI into an Image and
        //   reads pixel data — passing a 12-48 MP JPEG straight
        //   in OOM-crashes mid-range devices the instant the
        //   picker callback fires (user-reported home-screen
        //   eject). Capping the source at 1000 px wide cuts
        //   memory ~80% and lets the cropper's gesture mesh
        //   work smoothly. (Per user directive 2026-06-13-m.)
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
      setBusy(false);
    }
  }, [busy]);

  const handleCropConfirm = useCallback(async (res: CropResult) => {
    try {
      // Cropper output can still be >1200 px if the user picked a
      // huge source — downscale before handing the URI to the Skia
      // resolver so we don't OOM the JS bridge.
      const w = Math.max(1, Math.round(res.aspect >= 1 ? 1200 : 1200 * res.aspect));
      const h = Math.max(1, Math.round(res.aspect >= 1 ? 1200 / res.aspect : 1200));
      const resized = await downscaleAsset(res.uri, w, h);
      setArtworkUri(resized.uri);
      setArtworkAspect(res.aspect);
      setPendingCrop(null);
      setStage("render");
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error("[custom-studio] handleCropConfirm threw:", err);
      // Fall back to the original cropper URI so the user still
      // sees their crop instead of being stuck on the cropper.
      setArtworkUri(res.uri);
      setArtworkAspect(res.aspect);
      setPendingCrop(null);
      setStage("render");
    }
  }, []);

  const handleCropCancel = useCallback(() => {
    setPendingCrop(null);
  }, []);

  // ── Stage display geometry (wall photo on screen) ────────────
  // We size the wall photo to fit a stage region inside the screen.
  // The same numbers drive both the WallCornerPicker overlay and the
  // tap→source-pixel conversion on confirm.
  const stageDims = useMemo(() => {
    const stageMaxW = Math.min(width - 32, 560);
    if (!wall) return { displayW: stageMaxW, displayH: stageMaxW * 0.75 };
    const ratio = wall.height / wall.width;
    return { displayW: stageMaxW, displayH: stageMaxW * ratio };
  }, [width, wall]);

  // ── Synthesised template for the Skia renderer ───────────────
  // Once corners + wall are committed, we wrap them in a
  // MockupTemplate-shaped object and hand it to the same renderer
  // that draws the curated templates. Mat colour defaults to the
  // strict #F9F9F9 fallback (rendered as the empty-state backdrop;
  // when an artwork is loaded it's fully occluded anyway).
  const synthTemplate: MockupTemplate | null = useMemo(() => {
    try {
      if (!wall || corners.length !== 4) return null;
      const fo = cornersToSourcePixels(
        corners,
        stageDims.displayW,
        stageDims.displayH,
        wall.width,
        wall.height,
      );
      if (!fo) {
        console.warn(
          "[custom-studio] cornersToSourcePixels returned null — bad geometry, skipping synthesis",
          { corners, stage: stageDims, wall: { w: wall.width, h: wall.height } },
        );
        return null;
      }
      return {
        id: "custom-studio:adhoc",
        name: "Your Wall",
        style: "custom",
        imageUrl: wall.uri,
        imageWidth: wall.width,
        imageHeight: wall.height,
        frameOpening: fo,
        matColorRecommended: "#FFFDF9",
        matColorRecommendedName: "Off-White (Museum Board)",
        aspectHint: null,
        thumbnailUrl: null,
        isFreemium: true,
        sortWeight: 0,
      };
    } catch (err) {
      console.error("[custom-studio] synthTemplate build threw:", err);
      return null;
    }
  }, [wall, corners, stageDims.displayW, stageDims.displayH]);

  // Progress automatically to the render stage once we have the
  // four corners AND a cropped artwork.
  useEffect(() => {
    if (stage === "pick-art" && artworkUri && synthTemplate) {
      setStage("render");
    }
  }, [stage, artworkUri, synthTemplate]);

  // ── Render ───────────────────────────────────────────────────
  return (
    <View style={styles.root} testID="custom-studio">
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
          contentContainerStyle={{
            padding: 16,
            paddingBottom: insets.bottom + 32,
            gap: 16,
            alignItems: "center",
          }}
          showsVerticalScrollIndicator={false}
        >
          {/* Stage header */}
          <StageHeader stage={stage} />

          {/* — Stage 1: pick a wall photograph — */}
          {stage === "pick-wall" ? (
            <View style={[styles.pickerCard, { width: Math.min(width - 32, 560) }]}>
              <Ionicons name="image-outline" size={42} color={HOME.gold} />
              <Text style={styles.pickerTitle}>
                Use a photo of your own wall
              </Text>
              <Text style={styles.pickerSub}>
                We&apos;ll guide you through tapping the 4 corners where the
                painting should hang — then warp your artwork into that
                exact spot using the same renderer as our curated rooms.
              </Text>
              <View style={styles.pickerBtnRow}>
                <TouchableOpacity
                  onPress={() => pickWall("camera")}
                  style={styles.pickerBtn}
                  activeOpacity={0.85}
                  disabled={busy}
                  testID="custom-pick-camera"
                >
                  <Ionicons name="camera" size={18} color={HOME.bg} />
                  <Text style={styles.pickerBtnTxt}>Take Photo</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => pickWall("library")}
                  style={[styles.pickerBtn, styles.pickerBtnAlt]}
                  activeOpacity={0.85}
                  disabled={busy}
                  testID="custom-pick-library"
                >
                  <Ionicons name="images" size={18} color={HOME.gold} />
                  <Text style={styles.pickerBtnAltTxt}>Choose Photo</Text>
                </TouchableOpacity>
              </View>
              {busy ? <ActivityIndicator color={HOME.gold} /> : null}
            </View>
          ) : null}

          {/* — Stage 2 / 3 / 4: wall stage with stage-strict overlay —
                STRICT STATE SEGREGATION (user directive 2026-06-13-e):
                ─────────────────────────────────────────────────────
                Previously the WallCornerPicker was mounted at BOTH
                "tap-corners" AND "pick-art" stages (only the render
                stage swapped it out). That meant when the user hit
                "Next: Artwork", state DID advance to "pick-art" —
                but the yellow numbered corner handles + the gold
                polygon outline stayed visibly on top of the wall
                photo, reading as "the screen never transitioned"
                even though it had.
                
                Fix: explicit per-stage branch.
                  - tap-corners → wall photo + WallCornerPicker overlay
                  - pick-art    → wall photo ONLY (zero handles, zero lines)
                  - render      → SkiaTemplateCanvas (no wall image,
                                  no handles; the homography preserves
                                  the 4 pinned coordinates via the
                                  parent `corners` state which is NOT
                                  reset on stage flip).
              */}
          {(stage === "tap-corners" || stage === "pick-art" || stage === "render") &&
          wall ? (
            <View
              style={[
                styles.wallStage,
                { width: stageDims.displayW, height: stageDims.displayH },
              ]}
              testID="wall-stage"
            >
              {stage === "render" && synthTemplate ? (
                <TemplatedFramedPhoto
                  template={synthTemplate}
                  artworkUri={artworkUri}
                  artworkAspect={artworkAspect}
                  displayWidth={stageDims.displayW}
                  frame={selectedFrame}
                  testID="custom-render"
                />
              ) : stage === "tap-corners" ? (
                <>
                  <ExpoImage
                    source={{ uri: wall.uri }}
                    style={StyleSheet.absoluteFill}
                    contentFit="fill"
                  />
                  <WallCornerPicker
                    imageX={0}
                    imageY={0}
                    imageW={stageDims.displayW}
                    imageH={stageDims.displayH}
                    imageWidth={wall.width}
                    imageHeight={wall.height}
                    value={corners}
                    onChange={setCorners}
                  />
                </>
              ) : (
                // stage === "pick-art" — wall only, ZERO overlay.
                // The corners array is preserved in parent state so
                // the homography matrix at render stage uses the
                // exact 4 coordinates the user locked in earlier.
                <ExpoImage
                  source={{ uri: wall.uri }}
                  style={StyleSheet.absoluteFill}
                  contentFit="fill"
                />
              )}
            </View>
          ) : null}

          {/* — Action bar — */}
          {stage === "tap-corners" ? (
            <View
              style={{
                width: stageDims.displayW,
                gap: 12,
                // High z-index so phantom touch capture from any
                // other layer can't swallow our buttons.
                zIndex: 50,
                elevation: 50,
              }}
            >
              {/* — Callout: clear guidance after the 4th pin lands.
                    Without this, the user reaches 4/4 and is left
                    staring at the wall photo wondering what to do —
                    the gold "NEXT: ARTWORK" button doesn't read as
                    a CTA without an inline prompt naming it. */}
              {corners.length === 4 ? (
                <View style={styles.callout4of4} testID="custom-callout-4of4">
                  <Ionicons
                    name="checkmark-circle"
                    size={18}
                    color={HOME.gold}
                  />
                  <Text style={styles.callout4of4Txt}>
                    <Text style={styles.callout4of4Strong}>All 4 corners locked.</Text>
                    {"  "}Drag handles to fine-tune, or tap{" "}
                    <Text style={styles.callout4of4Strong}>NEXT: ARTWORK</Text>{" "}
                    below to continue.
                  </Text>
                </View>
              ) : null}

              <View style={styles.actionRow}>
                <TouchableOpacity
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setCorners([]);
                  }}
                  style={styles.secondaryBtn}
                  activeOpacity={0.85}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  testID="custom-reset-corners"
                >
                  <Ionicons name="refresh" size={18} color={HOME.gold} />
                  <Text style={styles.secondaryBtnTxt}>Reset</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => {
                    // Belt-and-braces guards. If somehow corners is
                    // ever short, abort the transition rather than
                    // ship null geometry into the homography.
                    try {
                      Haptics.notificationAsync(
                        Haptics.NotificationFeedbackType.Success,
                      ).catch(() => {});
                      if (corners.length !== 4) {
                        // eslint-disable-next-line no-console
                        console.warn(
                          "[custom-studio] Next:Artwork tapped with <4 corners — ignoring",
                          { count: corners.length },
                        );
                        return;
                      }
                      // eslint-disable-next-line no-console
                      console.log(
                        "[custom-studio] advancing tap-corners → pick-art",
                        { corners },
                      );
                      setStage("pick-art");
                    } catch (err) {
                      // eslint-disable-next-line no-console
                      console.error(
                        "[custom-studio] Next:Artwork onPress threw:",
                        err,
                      );
                    }
                  }}
                  style={[
                    styles.primaryBtn,
                    corners.length < 4 ? { opacity: 0.45 } : null,
                    corners.length === 4 ? styles.primaryBtnReady : null,
                  ]}
                  activeOpacity={0.85}
                  disabled={corners.length < 4}
                  hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                  testID="custom-confirm-corners"
                >
                  <Ionicons name="checkmark" size={18} color={HOME.bg} />
                  <Text style={styles.primaryBtnTxt}>Next: Artwork</Text>
                  <Ionicons
                    name="arrow-forward"
                    size={18}
                    color={HOME.bg}
                  />
                </TouchableOpacity>
              </View>
            </View>
          ) : null}

          {stage === "pick-art" ? (
            <View style={[styles.actionRow, { width: stageDims.displayW }]}>
              <TouchableOpacity
                onPress={() => setStage("tap-corners")}
                style={styles.secondaryBtn}
                activeOpacity={0.85}
              >
                <Ionicons name="arrow-back" size={18} color={HOME.gold} />
                <Text style={styles.secondaryBtnTxt}>Back</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={pickArt}
                style={styles.primaryBtn}
                activeOpacity={0.85}
                disabled={busy}
                testID="custom-pick-art"
              >
                {busy ? (
                  <ActivityIndicator color={HOME.bg} />
                ) : (
                  <>
                    <Ionicons name="images" size={18} color={HOME.bg} />
                    <Text style={styles.primaryBtnTxt}>Choose Artwork</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          ) : null}

          {stage === "render" ? (
            <View style={{ width: stageDims.displayW, gap: 12 }}>
              {/* — Frame picker tray — 43-frame catalog */}
              {frames.length ? (
                <View style={styles.frameTrayWrap} testID="frame-picker-tray">
                  <Text style={styles.frameTrayLabel}>
                    FRAME · {selectedFrame?.name ?? "—"}
                  </Text>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.frameTrayRow}
                  >
                    {frames.map((f) => {
                      const spec = toFrameSpec(f);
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
                          testID={`frame-chip-${f.id}`}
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

              <View style={styles.actionRow}>
                <TouchableOpacity
                  onPress={pickArt}
                  style={styles.secondaryBtn}
                  activeOpacity={0.85}
                  testID="custom-change-art"
                >
                  <Ionicons name="swap-horizontal" size={18} color={HOME.gold} />
                  <Text style={styles.secondaryBtnTxt}>Change Artwork</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => setStage("tap-corners")}
                  style={styles.secondaryBtn}
                  activeOpacity={0.85}
                  testID="custom-edit-corners"
                >
                  <Ionicons name="git-pull-request" size={18} color={HOME.gold} />
                  <Text style={styles.secondaryBtnTxt}>Adjust Corners</Text>
                </TouchableOpacity>
              </View>
              <TouchableOpacity
                onPress={() => {
                  setStage("pick-wall");
                  setWall(null);
                  setCorners([]);
                  setArtworkUri(null);
                  setArtworkAspect(null);
                }}
                style={styles.tertiaryBtn}
                activeOpacity={0.85}
                testID="custom-restart"
              >
                <Ionicons name="reload" size={16} color={HOME.inkMuted} />
                <Text style={styles.tertiaryBtnTxt}>Start Over (New Wall)</Text>
              </TouchableOpacity>
            </View>
          ) : null}
        </ScrollView>
      </SafeAreaView>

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

// ── Header ─────────────────────────────────────────────────────
function StageHeader({ stage }: { stage: Stage }) {
  const labels: Record<Stage, { eyebrow: string; head: string; sub: string }> = {
    "pick-wall": {
      eyebrow: "STEP 1 OF 3",
      head: "Pick your wall",
      sub: "Take or upload a photo of the wall you want to see the artwork on.",
    },
    "tap-corners": {
      eyebrow: "STEP 2 OF 3",
      head: "Mark the corners",
      sub: "Tap the four corners where the artwork should hang — clockwise from the top-left.",
    },
    "pick-art": {
      eyebrow: "STEP 3 OF 3",
      head: "Choose your artwork",
      sub: "You'll be able to crop out backgrounds and paper edges before it warps in.",
    },
    render: {
      eyebrow: "PREVIEW · CUSTOM STUDIO",
      head: "Your artwork, on your wall",
      sub: "Same renderer as the curated Mockup Studio — corner-locked 4-point Skia warp.",
    },
  };
  const t = labels[stage];
  return (
    <View style={styles.headerBlock}>
      <Text style={styles.eyebrow}>{t.eyebrow}</Text>
      <Text style={styles.headline}>{t.head}</Text>
      <Text style={styles.subhead}>{t.sub}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: HOME.bg },
  headerBlock: { alignItems: "center", gap: 6, paddingHorizontal: 4 },
  eyebrow: {
    color: HOME.gold,
    fontSize: 11,
    letterSpacing: 1.4,
    fontWeight: "600",
  },
  headline: {
    color: HOME.ink,
    fontSize: 22,
    fontWeight: "600",
    textAlign: "center",
  },
  subhead: {
    color: HOME.inkMuted,
    fontSize: 13,
    lineHeight: 18,
    textAlign: "center",
  },
  pickerCard: {
    alignItems: "center",
    gap: 14,
    padding: 24,
    backgroundColor: HOME.bgElev,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: HOME.borderHairline,
  },
  pickerTitle: { color: HOME.ink, fontSize: 17, fontWeight: "600", textAlign: "center" },
  pickerSub: {
    color: HOME.inkMuted,
    fontSize: 13,
    lineHeight: 18,
    textAlign: "center",
    marginHorizontal: 4,
  },
  pickerBtnRow: { flexDirection: "row", gap: 10, alignSelf: "stretch", marginTop: 4 },
  pickerBtn: {
    flex: 1,
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 14,
    borderRadius: 8,
    backgroundColor: HOME.gold,
    minHeight: 48,
  },
  pickerBtnAlt: {
    backgroundColor: "transparent",
    borderWidth: 1,
    borderColor: HOME.gold,
  },
  pickerBtnTxt: {
    color: HOME.bg,
    fontWeight: "700",
    fontSize: 13,
    letterSpacing: 1.0,
    textTransform: "uppercase",
  },
  pickerBtnAltTxt: {
    color: HOME.gold,
    fontWeight: "700",
    fontSize: 13,
    letterSpacing: 1.0,
    textTransform: "uppercase",
  },
  wallStage: {
    backgroundColor: "#0a0a0c",
    borderRadius: 4,
    overflow: "hidden",
    position: "relative",
  },
  actionRow: {
    flexDirection: "row",
    gap: 12,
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
  primaryBtnReady: {
    // When 4/4 corners are placed, give the Next button a pulse-y
    // gold halo so the user clearly reads it as the CTA.
    shadowColor: HOME.gold,
    shadowOpacity: 0.55,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 0 },
    elevation: 8,
  },
  callout4of4: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: HOME.goldSoft,
    borderWidth: 1,
    borderColor: HOME.gold,
  },
  callout4of4Txt: {
    flex: 1,
    color: HOME.ink,
    fontSize: 12,
    lineHeight: 17,
    letterSpacing: 0.2,
  },
  callout4of4Strong: {
    color: HOME.gold,
    fontWeight: "700",
    letterSpacing: 0.4,
  },
  primaryBtnTxt: {
    color: HOME.bg,
    fontWeight: "700",
    fontSize: 13,
    letterSpacing: 1.0,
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
    borderWidth: 1,
    borderColor: HOME.gold,
    minHeight: 48,
  },
  secondaryBtnTxt: {
    color: HOME.gold,
    fontWeight: "700",
    fontSize: 13,
    letterSpacing: 1.0,
    textTransform: "uppercase",
  },
  tertiaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 10,
  },
  tertiaryBtnTxt: {
    color: HOME.inkMuted,
    fontSize: 12,
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },
  // ── Frame picker tray ────────────────────────────────────────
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
});
