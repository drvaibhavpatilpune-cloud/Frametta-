/**
 * AIDesigner.tsx — AI Interior Designer screen (sprint 2026-06-23-x).
 *
 * Self-contained client for `POST /api/ai/designer`. The user picks
 * two photos (wall + artwork), optionally types a style hint, and
 * Gemini 3.1 Pro returns a strict-JSON recommendation set that we
 * render as three sections: Frame cards, Mat swatches, and a Layout
 * + Furniture chip row.
 *
 * Lives under `src/screens/` so the expo-router route at
 * `app/ai-designer.tsx` can import-and-re-export it without duplicating
 * markup. Keeps the screen testable + composable as the feature grows.
 */
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  TextInput,
  Platform,
  Linking,
} from "react-native";
import { useRouter } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import * as ImageManipulator from "expo-image-manipulator";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import BeforeAfterSlider from "@/src/components/BeforeAfterSlider";
import MediaSourceSheet, {
  type MediaSource,
} from "@/src/components/MediaSourceSheet";
import { api } from "@/src/lib/api";
import SizeHarmonyAdvisor from "@/src/components/SizeHarmonyAdvisor";
import GalleryWallLayout from "@/src/components/GalleryWallLayout";
import { useTransientToast } from "@/src/hooks/useTransientToast";
import {
  useFrameCatalog,
  findFrameById,
  toPreviewFrameStyle,
} from "@/src/lib/framesApi";

// ─────────────────────────────────────────────────────────────────
// Theme tokens — mirror the dark gallery palette used by the home
// shell so the AI Designer feels at home inside the same brand. We
// import them inline rather than from `theme.ts` to keep this screen
// dependency-light: it must boot even if the theme module changes.
const PALETTE = {
  bg: "#0E0F11",
  surface: "#16181B",
  surfaceHi: "#1E2125",
  border: "#2A2D32",
  text: "#F2F1EE",
  muted: "#9AA0A6",
  accent: "#D6B475", // soft brass — premium gallery accent
  accentDim: "#9C8053",
  danger: "#E26464",
  goodGreen: "#5FB37E",
} as const;

const RADIUS = 14;
const SPACING = 16;

// ─────────────────────────────────────────────────────────────────
// Wire types — kept in lockstep with /api/ai/designer.
type FrameRec = { id: string; name: string; reason: string };
type MatRec = { color_hex: string; name: string; reason: string };
// Sprint 2026-06-29 — schema expansion. All new fields optional so
// the historic wire contract still parses cleanly when Gemini omits
// them. The SizeHarmonyAdvisor / GalleryWallLayout cards branch on
// presence to decide whether to render.
type CalibratedSpecs = {
  widthInches?: number | null;
  heightInches?: number | null;
  centerlineInches?: number | null;
};
type GalleryWallSibling = {
  wInches: number;
  hInches: number;
  xInches: number;
  yInches: number;
};
type GalleryWallSpec = {
  isLayoutRecommendation: boolean;
  wallWidthInches?: number | null;
  wallHeightInches?: number | null;
  siblingCoordinates: GalleryWallSibling[];
  note?: string | null;
};
type DesignerResponse = {
  frames: FrameRec[];
  mats: MatRec[];
  layout: "single" | "gallery-wall" | "diptych" | "triptych" | string;
  furniture_style: string;
  summary: string;
  harmonyScore?: number | null;
  sizeAdvice?: string | null;
  calibratedSpecs?: CalibratedSpecs | null;
  galleryWall?: GalleryWallSpec | null;
  widthInches?: number | null;
  heightInches?: number | null;
  centerlineInches?: number | null;
  request_id: string;
  model: string;
  elapsed_ms: number;
};

type PickedImage = {
  uri: string;
  base64: string;
  width: number;
  height: number;
};

// ─────────────────────────────────────────────────────────────────
// Image picker helper — resizes to a sane bound + JPEG-encodes to
// base64. Avoids hitting the FastAPI body-size cap on huge phone
// camera shots and keeps Gemini latency reasonable.
async function pickAndCompress(
  source: "camera" | "library" = "library",
): Promise<PickedImage | null> {
  // Sprint 2026-06-29 — dual-source picker. We branch on `source`
  // so the same compression pipeline serves both fresh live
  // captures (Take Photo) and existing camera-roll assets.
  if (source === "camera") {
    // Permission gate — camera. We honour `canAskAgain` so a hard
    // "Don't Allow" rolls into the Settings deep-link path on the
    // very next attempt (per <handle_permissions_contract>).
    const camPerm = await ImagePicker.requestCameraPermissionsAsync();
    if (!camPerm.granted) {
      Alert.alert(
        "Camera access needed",
        "Allow camera access in Settings so you can capture a fresh wall photo.",
        [
          { text: "Cancel", style: "cancel" },
          {
            text: camPerm.canAskAgain ? "OK" : "Open Settings",
            onPress: () => {
              if (!camPerm.canAskAgain && Platform.OS !== "web") {
                Linking.openSettings();
              }
            },
          },
        ],
      );
      return null;
    }
    const captured = await ImagePicker.launchCameraAsync({
      mediaTypes: "images",
      quality: 0.9,
      allowsEditing: false,
      base64: false,
    });
    if (captured.canceled || !captured.assets || !captured.assets[0]) {
      return null;
    }
    const asset = captured.assets[0];
    const manipulated = await ImageManipulator.manipulateAsync(
      asset.uri,
      [{ resize: { width: 1400 } }],
      {
        base64: true,
        compress: 0.82,
        format: ImageManipulator.SaveFormat.JPEG,
      },
    );
    if (!manipulated.base64) return null;
    return {
      uri: manipulated.uri,
      base64: manipulated.base64,
      width: manipulated.width,
      height: manipulated.height,
    };
  }
  // Library path — original behaviour.
  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) {
    Alert.alert(
      "Photo library access needed",
      "Grant access in Settings so AI Designer can read your wall or artwork photo.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Open Settings",
          onPress: () => {
            if (Platform.OS !== "web") Linking.openSettings();
          },
        },
      ],
    );
    return null;
  }
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: "images",
    quality: 0.9,
    allowsMultipleSelection: false,
    base64: false,
  });
  if (result.canceled || !result.assets || !result.assets[0]) return null;
  const asset = result.assets[0];
  // Resize so the longest edge ≤ 1400px, encode JPEG @ 0.82 — well
  // below Gemini's image cap while preserving texture cues.
  const manipulated = await ImageManipulator.manipulateAsync(
    asset.uri,
    [{ resize: { width: 1400 } }],
    {
      base64: true,
      compress: 0.82,
      format: ImageManipulator.SaveFormat.JPEG,
    },
  );
  if (!manipulated.base64) return null;
  return {
    uri: manipulated.uri,
    base64: manipulated.base64,
    width: manipulated.width,
    height: manipulated.height,
  };
}

// ─────────────────────────────────────────────────────────────────
// Layout label helper — maps the enum to a friendly chip caption.
function layoutLabel(layout: string): { label: string; icon: keyof typeof Ionicons.glyphMap } {
  switch (layout) {
    case "gallery-wall":
      return { label: "Gallery Wall", icon: "grid" };
    case "diptych":
      return { label: "Diptych (2-up)", icon: "copy" };
    case "triptych":
      return { label: "Triptych (3-up)", icon: "albums" };
    case "single":
    default:
      return { label: "Single Statement", icon: "square" };
  }
}

// ─────────────────────────────────────────────────────────────────
// Designer screen.
export default function AIDesigner(): React.ReactElement {
  const insets = useSafeAreaInsets();
  const router = useRouter();

  // Live frame catalog (43 entries from /api/frames). Wired here so
  // the Before/After slider's #1-recommended frame can drive the
  // preview moulding's colour, thickness, finish, and liner — pulled
  // straight from the canonical catalog row, not heuristic-guessed
  // from the frame id substring.
  const { frames: catalogFrames } = useFrameCatalog();

  const [wallImage, setWallImage] = useState<PickedImage | null>(null);
  const [artworkImage, setArtworkImage] = useState<PickedImage | null>(null);
  const [styleHint, setStyleHint] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<DesignerResponse | null>(null);

  // Sprint 2026-06-29 — media-source sheet. We surface a "Launch
  // Camera" tile FIRST every time the user wants to seed an asset
  // so a live wall capture is always one tap away.
  const [pickerTarget, setPickerTarget] = useState<
    null | "wall" | "artwork"
  >(null);
  // Hosted-upload loading state — covers the window between
  // picker-resolve and the hosted HTTPS URL coming back. Drives
  // the translucent ActivityIndicator overlay so the user never
  // wonders whether the app froze on a slow connection.
  const [isUploadingAsset, setIsUploadingAsset] = useState<
    null | "wall" | "artwork"
  >(null);
  // Transient success toast — surfaces "Image uploaded
  // successfully" the instant the spinner dismounts. The hook owns
  // auto-dismiss + unmount safety so a rapid double-upload, or the
  // user navigating away mid-upload, can't queue a stale setState.
  const uploadToast = useTransientToast();
  // Unmount sentinel — gates the post-await `setIsUploadingAsset`
  // calls in `handleMediaSourceSelect` so a slow upload that lands
  // after the screen has been left behind doesn't try to mutate
  // unmounted state. Strict-mode-safe: every effect runs through
  // the cleanup before re-mounting in dev.
  const mountedRef = useRef<boolean>(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Resolve the AI's top recommendation against the catalog. When the
  // catalog hasn't arrived yet, or the AI returned an id that the
  // catalog doesn't recognise, this falls back to `null` and the
  // slider renders with its default matte black moulding.
  const previewFrameStyle = React.useMemo(() => {
    const topId = result?.frames?.[0]?.id;
    if (!topId) return undefined;
    const matched = findFrameById(catalogFrames, topId);
    return matched ? toPreviewFrameStyle(matched) : undefined;
  }, [catalogFrames, result?.frames]);

  const pickWall = useCallback(async () => {
    setPickerTarget("wall");
  }, []);

  const pickArtwork = useCallback(async () => {
    setPickerTarget("artwork");
  }, []);

  const handleMediaSourceSelect = useCallback(
    async (source: MediaSource) => {
      const target = pickerTarget;
      setPickerTarget(null);
      if (!target) return;
      const img = await pickAndCompress(source);
      if (!img) return;
      // Spinner on — covers the upload window so the user gets
      // immediate feedback the instant the picker resolves.
      setIsUploadingAsset(target);
      let hostedUri = img.uri;
      let uploadOk = false;
      try {
        const upload = await api.uploadImageBase64(img.base64, "jpg");
        hostedUri = upload.url;
        uploadOk = true;
      } catch (err) {
        console.warn(
          "[ai-designer] hosted upload failed — falling back to local URI",
          err,
        );
      } finally {
        // Unmount-safe — never reach into state if the screen left
        // the tree while we were waiting on the network.
        if (mountedRef.current) setIsUploadingAsset(null);
      }
      if (!mountedRef.current) return;
      const promoted: PickedImage = { ...img, uri: hostedUri };
      if (target === "wall") setWallImage(promoted);
      else setArtworkImage(promoted);
      setError(null);
      // Surface the success toast right as the spinner dismounts.
      // The hook auto-hides after 2s and self-cancels on unmount.
      if (uploadOk) {
        uploadToast.show("Image uploaded successfully", 2000);
      }
    },
    [pickerTarget, uploadToast],
  );

  const analyze = useCallback(async () => {
    if (!wallImage || !artworkImage) {
      setError("Pick both a wall photo and an artwork before analysing.");
      return;
    }
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const backendUrl =
        process.env.EXPO_PUBLIC_BACKEND_URL ?? "";
      // Endpoint is `/api/...` — when EXPO_PUBLIC_BACKEND_URL is
      // unset (web preview / ingress mode) we fall back to a same-
      // origin relative URL, which the kubernetes ingress already
      // routes to port 8001.
      const url = backendUrl
        ? `${backendUrl.replace(/\/$/, "")}/api/ai/designer`
        : "/api/ai/designer";
      const resp = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          wall_image_base64: wallImage.base64,
          artwork_image_base64: artworkImage.base64,
          style_hint: styleHint.trim() || undefined,
        }),
      });
      if (!resp.ok) {
        const txt = await resp.text();
        let detail = txt;
        try {
          const parsed = JSON.parse(txt);
          detail = parsed.detail ?? txt;
        } catch {
          /* leave detail as raw text */
        }
        throw new Error(`HTTP ${resp.status}: ${String(detail).slice(0, 300)}`);
      }
      const data: DesignerResponse = await resp.json();
      setResult(data);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(msg);
    } finally {
      setBusy(false);
    }
  }, [wallImage, artworkImage, styleHint]);

  const resetAll = useCallback(() => {
    setWallImage(null);
    setArtworkImage(null);
    setStyleHint("");
    setResult(null);
    setError(null);
  }, []);

  const canAnalyze = !!wallImage && !!artworkImage && !busy;

  return (
    <SafeAreaView style={[styles.safe, { paddingTop: insets.top * 0.2 }]}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={() => router.back()}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          style={styles.headerBtn}
        >
          <Ionicons name="chevron-back" size={22} color={PALETTE.text} />
        </TouchableOpacity>
        <View style={{ flex: 1, alignItems: "center" }}>
          <Text style={styles.headerTitle}>AI Interior Designer</Text>
          <Text style={styles.headerSubtitle}>Powered by Gemini 3 Pro</Text>
        </View>
        {result || wallImage || artworkImage ? (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Reset"
            onPress={resetAll}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            style={styles.headerBtn}
          >
            <Ionicons name="refresh" size={20} color={PALETTE.muted} />
          </TouchableOpacity>
        ) : (
          <View style={styles.headerBtn} />
        )}
      </View>

      <ScrollView
        contentContainerStyle={{ paddingBottom: insets.bottom + 80 }}
        showsVerticalScrollIndicator={false}
      >
        {/* Hero copy */}
        <View style={styles.hero}>
          <Text style={styles.heroTitle}>
            Snap your wall &mdash; we&apos;ll style it.
          </Text>
          <Text style={styles.heroBody}>
            Upload a photo of your empty wall and the artwork you want to
            hang. Our designer recommends three frame styles, three mat
            colors, the ideal hanging layout, and a furniture pairing —
            tuned to YOUR room.
          </Text>
        </View>

        {/* Image picker cards */}
        <View style={styles.pickerRow}>
          <ImagePickerCard
            label="Wall photo"
            icon="image-outline"
            picked={wallImage}
            onPress={pickWall}
            disabled={busy}
          />
          <ImagePickerCard
            label="Artwork"
            icon="color-palette-outline"
            picked={artworkImage}
            onPress={pickArtwork}
            disabled={busy}
          />
        </View>

        {/* Optional style hint */}
        <View style={styles.hintWrap}>
          <Text style={styles.hintLabel}>
            Style hint <Text style={styles.hintLabelMuted}>(optional)</Text>
          </Text>
          <TextInput
            value={styleHint}
            onChangeText={setStyleHint}
            placeholder="e.g. minimalist, boho, mid-century modern…"
            placeholderTextColor={PALETTE.muted}
            style={styles.hintInput}
            maxLength={120}
            editable={!busy}
          />
        </View>

        {/* Analyse CTA */}
        <TouchableOpacity
          onPress={analyze}
          disabled={!canAnalyze}
          accessibilityRole="button"
          accessibilityState={{ disabled: !canAnalyze }}
          style={[
            styles.ctaBtn,
            !canAnalyze && styles.ctaBtnDisabled,
          ]}
        >
          {busy ? (
            <ActivityIndicator color="#0E0F11" />
          ) : (
            <>
              <Ionicons name="sparkles" size={18} color="#0E0F11" />
              <Text style={styles.ctaBtnText}>Design my wall</Text>
            </>
          )}
        </TouchableOpacity>

        {/* Inline busy hint */}
        {busy ? (
          <View style={styles.busyHint}>
            <Text style={styles.busyText}>
              Studying your wall and artwork… typically 8 – 25 seconds.
            </Text>
          </View>
        ) : null}

        {/* Error */}
        {error ? (
          <View style={styles.errorCard}>
            <Ionicons name="warning" size={16} color={PALETTE.danger} />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        {/* Results */}
        {result ? (
          <View style={styles.resultsWrap}>
            {/* ── Before / After interactive preview ──
                Sprint 2026-06-23-x — Phase 1 polish. Renders the
                user's wall photo with their artwork composited at
                wall-eye-level, gated behind a draggable gold
                divider. Provides instant "this is what your wall
                will look like" gratification before the user even
                reads the recommendation cards — the highest social-
                share-virality moment in the flow. */}
            {wallImage && artworkImage ? (
              <View style={styles.sliderWrap}>
                <SectionHeader
                  title="Before · After"
                  subtitle="Drag the gold handle to preview your art on this wall."
                />
                <View style={styles.sliderContainer}>
                  <BeforeAfterSlider
                    beforeUri={wallImage.uri}
                    artworkUri={artworkImage.uri}
                    frame={previewFrameStyle}
                    // Sprint 2026-06-29 P2 — bind the AI's first
                    // recommended mat hex directly into the slider
                    // so the mat band repaints in lockstep with the
                    // designer's suggestion. Falls back to the
                    // frame's catalogue mat otherwise.
                    matHex={result.mats?.[0]?.color_hex ?? null}
                  />
                </View>
              </View>
            ) : null}

            {/* ── Size & Harmony Advisor — stable prototype, renders
                  only when the orchestrator returns advisor data.
                  Decoupled from any specific API field so live
                  wiring is a 1-line change once the AI starts
                  populating these values. */}
            <SizeHarmonyAdvisor
              harmonyScore={result.harmonyScore ?? null}
              sizeAdvice={result.sizeAdvice ?? null}
              widthInches={
                result.widthInches ??
                result.calibratedSpecs?.widthInches ??
                null
              }
              heightInches={
                result.heightInches ??
                result.calibratedSpecs?.heightInches ??
                null
              }
              centerlineInches={
                result.centerlineInches ??
                result.calibratedSpecs?.centerlineInches ??
                null
              }
            />

            {/* ── Gallery Wall preview — renders nothing until the
                  AI returns a `galleryWall` array. Zero visual cost
                  in the live screen until the field is populated. */}
            <GalleryWallLayout
              layout={
                result.galleryWall &&
                result.galleryWall.isLayoutRecommendation &&
                result.galleryWall.siblingCoordinates?.length &&
                result.galleryWall.wallWidthInches &&
                result.galleryWall.wallHeightInches
                  ? {
                      pieces: result.galleryWall.siblingCoordinates,
                      wallWidthInches: result.galleryWall.wallWidthInches,
                      wallHeightInches: result.galleryWall.wallHeightInches,
                      note: result.galleryWall.note ?? null,
                    }
                  : null
              }
            />

            {/* Summary paragraph */}
            {result.summary ? (
              <View style={styles.summaryCard}>
                <Text style={styles.summaryLabel}>Designer&apos;s note</Text>
                <Text style={styles.summaryBody}>{result.summary}</Text>
              </View>
            ) : null}

            {/* Layout chip + furniture row */}
            <View style={styles.metaRow}>
              <LayoutChip layout={result.layout} />
              <FurnitureChip text={result.furniture_style} />
            </View>

            {/* Recommended frames */}
            <SectionHeader title="Recommended frames" subtitle="Tap a card to launch Mockup Studio with that frame preselected." />
            <View style={styles.frameList}>
              {result.frames.map((frame, idx) => (
                <FrameCard
                  key={`${frame.id}-${idx}`}
                  frame={frame}
                  index={idx}
                  onPress={() =>
                    router.push({
                      pathname: "/template-canvas",
                      params: { frameId: frame.id },
                    })
                  }
                />
              ))}
            </View>

            {/* Recommended mats */}
            <SectionHeader title="Recommended mats" />
            <View style={styles.matList}>
              {result.mats.map((mat, idx) => (
                <MatCard key={`${mat.color_hex}-${idx}`} mat={mat} />
              ))}
            </View>

            {/* Diagnostic footer */}
            <View style={styles.footer}>
              <Text style={styles.footerText}>
                {result.model} · {(result.elapsed_ms / 1000).toFixed(1)}s ·
                {" "}#{result.request_id}
              </Text>
            </View>
          </View>
        ) : null}
      </ScrollView>

      {/* ── Media-source bottom sheet (Camera / Library) ── */}
      <MediaSourceSheet
        visible={pickerTarget !== null}
        assetLabel={
          pickerTarget === "wall"
            ? "Add your wall photo"
            : "Add your artwork"
        }
        assetHint={
          pickerTarget === "wall"
            ? "Capture or pick the empty wall you want to style."
            : "Capture or pick the artwork you want to hang."
        }
        onSelect={handleMediaSourceSelect}
        onClose={() => setPickerTarget(null)}
      />

      {/* ── Hosted-upload spinner overlay ── Sprint 2026-06-29
          Covers the gap between picker-resolve and the hosted
          HTTPS URL coming back from `/api/uploads/image`. Centred
          translucent scrim + ActivityIndicator so the user gets
          immediate feedback the moment they confirm a photo. */}
      {isUploadingAsset ? (
        <View style={styles.uploadOverlay} testID="ai-upload-overlay">
          <View style={styles.uploadCard}>
            <ActivityIndicator color={PALETTE.accent} size="large" />
            <Text style={styles.uploadCardTitle}>
              {isUploadingAsset === "wall"
                ? "Uploading wall photo…"
                : "Uploading artwork…"}
            </Text>
            <Text style={styles.uploadCardBody}>
              Securing your image on our hosted gallery so your saved
              projects survive any reinstall.
            </Text>
          </View>
        </View>
      ) : null}

      {/* ── Upload-success toast ── Sprint 2026-06-29
          Surfaces "Image uploaded successfully" for ~2s the instant
          the spinner above dismounts. The host hook owns auto-hide
          + unmount cleanup so this never leaks across navigations.
          Anchored to the bottom of the screen with `pointerEvents`
          off so it can't intercept canvas taps. */}
      {uploadToast.visible ? (
        <View
          pointerEvents="none"
          style={styles.uploadToastOverlay}
          testID="ai-upload-toast"
        >
          <View style={styles.uploadToastPill}>
            <Ionicons name="checkmark-circle" size={16} color={PALETTE.accent} />
            <Text style={styles.uploadToastTxt} numberOfLines={2}>
              {uploadToast.message}
            </Text>
          </View>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

// ─────────────────────────────────────────────────────────────────
// Sub-components

function ImagePickerCard({
  label,
  icon,
  picked,
  onPress,
  disabled,
}: {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  picked: PickedImage | null;
  onPress: () => void;
  disabled?: boolean;
}): React.ReactElement {
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={`Pick ${label}`}
      style={[styles.pickerCard, picked && styles.pickerCardActive]}
    >
      {picked ? (
        <Image
          source={{ uri: picked.uri }}
          style={styles.pickerImage}
          contentFit="cover"
          transition={200}
        />
      ) : (
        <View style={styles.pickerEmpty}>
          <Ionicons name={icon} size={28} color={PALETTE.muted} />
        </View>
      )}
      <View style={styles.pickerLabelRow}>
        <Text style={styles.pickerLabel}>{label}</Text>
        {picked ? (
          <Ionicons name="checkmark-circle" size={16} color={PALETTE.goodGreen} />
        ) : (
          <Ionicons name="add-circle-outline" size={16} color={PALETTE.muted} />
        )}
      </View>
    </TouchableOpacity>
  );
}

function SectionHeader({
  title,
  subtitle,
}: {
  title: string;
  subtitle?: string;
}): React.ReactElement {
  return (
    <View style={styles.sectionHeader}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {subtitle ? <Text style={styles.sectionSubtitle}>{subtitle}</Text> : null}
    </View>
  );
}

function LayoutChip({ layout }: { layout: string }): React.ReactElement {
  const { label, icon } = layoutLabel(layout);
  return (
    <View style={styles.layoutChip}>
      <Ionicons name={icon} size={14} color={PALETTE.accent} />
      <Text style={styles.layoutChipText}>{label}</Text>
    </View>
  );
}

function FurnitureChip({ text }: { text: string }): React.ReactElement {
  const search = encodeURIComponent(text);
  return (
    <TouchableOpacity
      accessibilityRole="link"
      accessibilityLabel={`Search Google Shopping for ${text}`}
      onPress={() => {
        const url = `https://www.google.com/search?q=${search}&tbm=shop`;
        if (Platform.OS === "web") {
          if (typeof window !== "undefined") window.open(url, "_blank");
        } else {
          Linking.openURL(url).catch(() => undefined);
        }
      }}
      style={styles.furnitureChip}
    >
      <Ionicons name="search" size={14} color={PALETTE.text} />
      <Text style={styles.furnitureChipText} numberOfLines={1}>
        {text}
      </Text>
      <Ionicons name="open-outline" size={14} color={PALETTE.muted} />
    </TouchableOpacity>
  );
}

function FrameCard({
  frame,
  index,
  onPress,
}: {
  frame: FrameRec;
  index: number;
  onPress: () => void;
}): React.ReactElement {
  return (
    <TouchableOpacity
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Try ${frame.name} in Mockup Studio`}
      style={styles.frameCard}
    >
      <View style={styles.frameRank}>
        <Text style={styles.frameRankText}>{index + 1}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.frameName}>{frame.name}</Text>
        <Text style={styles.frameId}>{frame.id}</Text>
        {frame.reason ? (
          <Text style={styles.frameReason}>{frame.reason}</Text>
        ) : null}
      </View>
      <Ionicons name="arrow-forward" size={18} color={PALETTE.muted} />
    </TouchableOpacity>
  );
}

function MatCard({ mat }: { mat: MatRec }): React.ReactElement {
  return (
    <View style={styles.matCard}>
      <View
        style={[styles.matSwatch, { backgroundColor: mat.color_hex }]}
        accessibilityLabel={`Mat color ${mat.color_hex}`}
      />
      <View style={{ flex: 1 }}>
        <View style={styles.matRow}>
          <Text style={styles.matName}>{mat.name}</Text>
          <Text style={styles.matHex}>{mat.color_hex}</Text>
        </View>
        {mat.reason ? <Text style={styles.matReason}>{mat.reason}</Text> : null}
      </View>
    </View>
  );
}

// ─────────────────────────────────────────────────────────────────
// Styles
const styles = StyleSheet.create({
  // ── Upload spinner overlay (sprint 2026-06-29) ──
  // Translucent scrim + centred card with ActivityIndicator. Fully
  // blocks touch input so the user can't double-tap into a stale
  // upload while the hosted-URL round-trip is still in flight.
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
    backgroundColor: "#16181B",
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
    color: "#F2F1EE",
    fontSize: 14,
    fontWeight: "600",
    letterSpacing: 0.2,
    marginTop: 4,
  },
  uploadCardBody: {
    color: "#9AA0A6",
    fontSize: 11.5,
    lineHeight: 16,
    textAlign: "center",
    letterSpacing: 0.1,
  },
  // ── Upload-success toast (sprint 2026-06-29) ──
  // Pinned to the bottom of the screen with a gold-accented pill so
  // it reads as positive confirmation. `pointerEvents="none"` on
  // the parent stops it from blocking taps on the canvas below.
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
    color: "#F2F1EE",
    fontSize: 13,
    fontWeight: "500",
    flexShrink: 1,
  },
  safe: {
    flex: 1,
    backgroundColor: PALETTE.bg,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: SPACING,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: PALETTE.border,
  },
  headerBtn: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 18,
  },
  headerTitle: {
    color: PALETTE.text,
    fontSize: 16,
    fontWeight: "600",
    letterSpacing: 0.3,
  },
  headerSubtitle: {
    color: PALETTE.muted,
    fontSize: 11,
    marginTop: 2,
    letterSpacing: 0.4,
  },
  hero: {
    paddingHorizontal: SPACING,
    paddingTop: SPACING * 1.25,
    paddingBottom: SPACING,
  },
  heroTitle: {
    color: PALETTE.text,
    fontSize: 22,
    fontWeight: "700",
    letterSpacing: 0.2,
    marginBottom: 6,
  },
  heroBody: {
    color: PALETTE.muted,
    fontSize: 13,
    lineHeight: 20,
  },
  pickerRow: {
    flexDirection: "row",
    paddingHorizontal: SPACING,
    gap: 12,
    marginBottom: 16,
  },
  pickerCard: {
    flex: 1,
    backgroundColor: PALETTE.surface,
    borderRadius: RADIUS,
    borderWidth: 1,
    borderColor: PALETTE.border,
    overflow: "hidden",
    aspectRatio: 1,
  },
  pickerCardActive: {
    borderColor: PALETTE.accent,
  },
  pickerImage: {
    width: "100%",
    height: "78%",
    backgroundColor: PALETTE.surfaceHi,
  },
  pickerEmpty: {
    height: "78%",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: PALETTE.surfaceHi,
  },
  pickerLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  pickerLabel: {
    color: PALETTE.text,
    fontSize: 12,
    fontWeight: "600",
    letterSpacing: 0.3,
  },
  hintWrap: {
    paddingHorizontal: SPACING,
    marginBottom: 16,
  },
  hintLabel: {
    color: PALETTE.text,
    fontSize: 12,
    fontWeight: "600",
    letterSpacing: 0.4,
    marginBottom: 6,
  },
  hintLabelMuted: {
    color: PALETTE.muted,
    fontWeight: "400",
  },
  hintInput: {
    backgroundColor: PALETTE.surface,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: PALETTE.border,
    paddingHorizontal: 14,
    paddingVertical: Platform.OS === "ios" ? 12 : 10,
    color: PALETTE.text,
    fontSize: 14,
    minHeight: 44,
  },
  ctaBtn: {
    marginHorizontal: SPACING,
    backgroundColor: PALETTE.accent,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 14,
    gap: 8,
    minHeight: 48,
  },
  ctaBtnDisabled: {
    backgroundColor: PALETTE.accentDim,
    opacity: 0.65,
  },
  ctaBtnText: {
    color: "#0E0F11",
    fontSize: 15,
    fontWeight: "700",
    letterSpacing: 0.4,
  },
  busyHint: {
    paddingHorizontal: SPACING,
    paddingTop: 12,
  },
  busyText: {
    color: PALETTE.muted,
    fontSize: 12,
    textAlign: "center",
  },
  errorCard: {
    marginHorizontal: SPACING,
    marginTop: 14,
    backgroundColor: "rgba(226,100,100,0.08)",
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "rgba(226,100,100,0.3)",
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: "row",
    gap: 8,
    alignItems: "flex-start",
  },
  errorText: {
    color: PALETTE.danger,
    fontSize: 12,
    lineHeight: 18,
    flex: 1,
  },
  resultsWrap: {
    paddingTop: 24,
  },
  sliderWrap: {
    marginBottom: 22,
  },
  sliderContainer: {
    paddingHorizontal: SPACING,
    marginTop: 4,
  },
  summaryCard: {
    marginHorizontal: SPACING,
    backgroundColor: PALETTE.surface,
    borderRadius: RADIUS,
    borderWidth: 1,
    borderColor: PALETTE.border,
    padding: 14,
    marginBottom: 14,
  },
  summaryLabel: {
    color: PALETTE.accent,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1.1,
    textTransform: "uppercase",
    marginBottom: 6,
  },
  summaryBody: {
    color: PALETTE.text,
    fontSize: 13,
    lineHeight: 20,
  },
  metaRow: {
    flexDirection: "row",
    paddingHorizontal: SPACING,
    gap: 8,
    marginBottom: 18,
    flexWrap: "wrap",
  },
  layoutChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(214,180,117,0.12)",
    borderColor: PALETTE.accent,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
  },
  layoutChipText: {
    color: PALETTE.accent,
    fontSize: 12,
    fontWeight: "600",
    letterSpacing: 0.4,
  },
  furnitureChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: PALETTE.surfaceHi,
    borderColor: PALETTE.border,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    flexShrink: 1,
    maxWidth: "70%",
  },
  furnitureChipText: {
    color: PALETTE.text,
    fontSize: 12,
    fontWeight: "500",
    letterSpacing: 0.2,
    flexShrink: 1,
  },
  sectionHeader: {
    paddingHorizontal: SPACING,
    marginBottom: 10,
  },
  sectionTitle: {
    color: PALETTE.text,
    fontSize: 14,
    fontWeight: "700",
    letterSpacing: 0.4,
  },
  sectionSubtitle: {
    color: PALETTE.muted,
    fontSize: 11,
    marginTop: 3,
  },
  frameList: {
    paddingHorizontal: SPACING,
    gap: 10,
    marginBottom: 22,
  },
  frameCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: PALETTE.surface,
    borderRadius: RADIUS,
    borderWidth: 1,
    borderColor: PALETTE.border,
    padding: 12,
  },
  frameRank: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: PALETTE.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  frameRankText: {
    color: "#0E0F11",
    fontSize: 13,
    fontWeight: "700",
  },
  frameName: {
    color: PALETTE.text,
    fontSize: 14,
    fontWeight: "600",
    letterSpacing: 0.2,
  },
  frameId: {
    color: PALETTE.muted,
    fontSize: 10,
    fontFamily: Platform.select({ ios: "Menlo", android: "monospace", default: "monospace" }),
    marginTop: 2,
  },
  frameReason: {
    color: PALETTE.muted,
    fontSize: 12,
    marginTop: 4,
    lineHeight: 17,
  },
  matList: {
    paddingHorizontal: SPACING,
    gap: 10,
    marginBottom: 16,
  },
  matCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    backgroundColor: PALETTE.surface,
    borderRadius: RADIUS,
    borderWidth: 1,
    borderColor: PALETTE.border,
    padding: 12,
  },
  matSwatch: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: PALETTE.border,
  },
  matRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  matName: {
    color: PALETTE.text,
    fontSize: 14,
    fontWeight: "600",
  },
  matHex: {
    color: PALETTE.muted,
    fontSize: 11,
    fontFamily: Platform.select({ ios: "Menlo", android: "monospace", default: "monospace" }),
  },
  matReason: {
    color: PALETTE.muted,
    fontSize: 12,
    marginTop: 4,
    lineHeight: 17,
  },
  footer: {
    paddingHorizontal: SPACING,
    paddingVertical: 14,
    alignItems: "center",
  },
  footerText: {
    color: PALETTE.muted,
    fontSize: 10,
    letterSpacing: 0.6,
    fontFamily: Platform.select({ ios: "Menlo", android: "monospace", default: "monospace" }),
  },
});
