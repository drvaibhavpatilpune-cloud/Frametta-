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
  TextInput,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  ScrollView,
  Switch,
  useWindowDimensions,
} from "react-native";
import Slider from "@react-native-community/slider";
import { useLocalSearchParams, useRouter, Stack } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import * as ImagePicker from "expo-image-picker";
import * as Haptics from "expo-haptics";
import * as Sharing from "expo-sharing";
import { captureRef } from "react-native-view-shot";
import { Ionicons } from "@expo/vector-icons";

import { Gallery } from "@/src/lib/theme";
import { templatesApi, type MockupTemplate } from "@/src/lib/templatesApi";
import TemplatedFramedPhoto, {
  type PlacementTransform,
  IDENTITY_PLACEMENT,
} from "@/src/components/templated/TemplatedFramedPhoto";
import CaptionOverlay, {
  type CaptionData,
  type CaptionPosition,
  type CaptionPreset,
} from "@/src/components/templated/CaptionOverlay";
import FineTuneOverlay from "@/src/components/templated/FineTuneOverlay";
import ArtworkCropperModal, {
  type CropResult,
} from "@/src/components/templated/ArtworkCropperModal";
import { downscaleAsset } from "@/src/utils/imageResize";
import { useFrameCatalog } from "@/src/lib/framesApi";
import PaywallModal from "@/src/components/PaywallModal";
import { DEV_PREMIUM_BYPASS } from "@/src/lib/devFlags";
import BatchModeTray from "@/src/components/templated/BatchModeTray";
import { useBatchUpload } from "@/src/lib/useBatchUpload";
import { useBatchRenderPipeline } from "@/src/lib/useBatchRenderPipeline";
import {
  type MatSizePreset,
  MAT_SIZE_INSET_FRACTION,
  MAT_SIZE_PRESETS_VISIBLE,
  MAT_SIZE_SHORT,
  MAT_SIZE_LABELS,
  DEFAULT_MAT_SIZE,
} from "@/src/lib/matSizing";

const HOME = Gallery;

export default function TemplateCanvasScreen() {
  const router = useRouter();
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

  // ── Roadmap §Fine-Tune — Manual placement transform ────────────
  // Tapping the Fine-Tune toolbar button enters an isolated
  // adjustment state where the artwork + mat + frame moulding are
  // grouped into a single logical layer that pans (1-finger drag)
  // and pinches (2-finger uniform zoom) atop the room photograph.
  // The transform is centroid-anchored + uniform, so the artwork's
  // aspect ratio is mathematically preserved (no skew, no shear).
  // Persisted in component state so it survives re-renders, frame
  // swaps, and mat changes; baked straight into `captureRef`
  // exports because the transform IS the render.
  const [fineTuneMode, setFineTuneMode] = useState(false);
  // ── Batch Mode — P1 Multi-Artwork Quick Upload Arrays ─────
  // The screen has TWO render modes inside the curated template:
  //  • "single"  → the v1 single-artwork canvas + picker (default)
  //  • "batch"   → the multi-artwork staging tray that pre-loads up
  //                to 25 artworks and renders each against the
  //                current frame/mat/template, then ZIPs the
  //                outputs for one share-sheet prompt.
  // The render-and-ZIP pipeline is wired in the next sprint slice;
  // this commit ships the foundational STATE + PICKER + QUEUE
  // surfaces so artists can already build their batches.
  const [mode, setMode] = useState<"single" | "batch">("single");
  const batch = useBatchUpload();
  const batchRender = useBatchRenderPipeline();
  // Snapshot of the artist's pre-batch artwork so we restore it
  // after a batch run finishes (the run loop will have swapped
  // it through every staged asset).
  const artworkUriBeforeBatchRef = useRef<string | null>(null);
  const artworkAspectBeforeBatchRef = useRef<number | null>(null);
  const [placement, setPlacement] = useState<PlacementTransform>(
    IDENTITY_PLACEMENT,
  );

  const placementIsDirty =
    placement.tx !== 0 || placement.ty !== 0 || placement.scale !== 1;

  const handleEnterFineTune = useCallback(() => {
    Haptics.selectionAsync().catch(() => {});
    setFineTuneMode(true);
  }, []);

  const handleExitFineTune = useCallback(() => {
    Haptics.selectionAsync().catch(() => {});
    setFineTuneMode(false);
  }, []);

  const handleResetPlacement = useCallback(() => {
    setPlacement(IDENTITY_PLACEMENT);
  }, []);

  // ── Roadmap §P2 — Sales-sheet caption overlay ─────────────────
  // Four editable fields, a toggle, and a paywall gate. The overlay
  // is rendered inside the `canvasShotRef` View so `captureRef`
  // bakes it cleanly into the exported high-res PNG.
  const [caption, setCaption] = useState<CaptionData>({
    title: "",
    dimensions: "",
    medium: "",
    price: "",
    artist: "",
    year: "",
    lotNumber: "",
  });
  const [captionVisible, setCaptionVisible] = useState(false);
  const [captionPanelOpen, setCaptionPanelOpen] = useState(false);
  // P2 Caption Engine — position + preset selectors. Defaults match
  // the legacy hard-coded layout (BL anchor, dark Studio Sale placard)
  // so existing exports look identical until the user changes them.
  const [captionPosition, setCaptionPosition] = useState<CaptionPosition>("BL");
  const [captionPreset, setCaptionPreset] = useState<CaptionPreset>("Studio Sale");

  // P2 Premium Watermarking — production binding is `!isPremium`, which
  // with `DEV_PREMIUM_BYPASS=true` means the watermark is OFF in local
  // dev. A dev-only preview toggle in the studio toolbar lets QA force
  // it ON so the diagonal grid can be visually verified without
  // flipping the bypass flag.
  const [watermarkDevPreview, setWatermarkDevPreview] = useState(false);
  const showWatermark = !DEV_PREMIUM_BYPASS || watermarkDevPreview;

  const handleCaptionToggleTap = useCallback(() => {
    Haptics.selectionAsync().catch(() => {});
    // Sales-sheet caption is a premium-exclusive feature. Tapping the
    // toggle when the bypass is OFF must intercept through the
    // PaywallModal (same UX contract as premium frames/templates).
    if (!DEV_PREMIUM_BYPASS && !captionVisible) {
      setPaywall({
        visible: true,
        assetName: "Sales-Sheet Caption Overlay",
        assetKind: "feature",
      });
      return;
    }
    setCaptionVisible((v) => !v);
  }, [captionVisible]);

  const handleCaptionPanelTap = useCallback(() => {
    Haptics.selectionAsync().catch(() => {});
    if (!DEV_PREMIUM_BYPASS && !captionPanelOpen) {
      setPaywall({
        visible: true,
        assetName: "Sales-Sheet Caption Overlay",
        assetKind: "feature",
      });
      return;
    }
    setCaptionPanelOpen((v) => !v);
  }, [captionPanelOpen]);

  // 43-frame catalog — chip-tray selection drives the procedural
  // moulding overlay on the curated template.
  const { frames, selectedFrame, setSelectedFrame } = useFrameCatalog();

  // ── Frame category tabs (Roadmap §1) ──
  type FrameCat =
    | "modern-minimalist"
    | "classic-wooden"
    | "luxury-metal"
    | "ornate-vintage";
  const FRAME_TABS: { id: FrameCat; label: string }[] = [
    { id: "modern-minimalist", label: "Modern" },
    { id: "classic-wooden", label: "Wooden" },
    { id: "luxury-metal", label: "Metal" },
    { id: "ornate-vintage", label: "Ornate" },
  ];
  const [activeFrameCat, setActiveFrameCat] = useState<FrameCat>("modern-minimalist");
  const visibleFrames = useMemo(
    () => frames.filter((f) => (f as any).category === activeFrameCat),
    [frames, activeFrameCat],  );

  // ── Paywall state ──
  const [paywall, setPaywall] = useState<{
    visible: boolean;
    assetName?: string;
    assetKind?: "frame" | "template" | "feature" | "studio";
  }>({ visible: false });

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
  // ── Mat size preset (Thin / Standard / Museum) — 2026-06-15-h ──
  // Drives the artwork inset fraction inside the painted opening,
  // letting artists eyeball thin-mat vs. museum-mat layouts on the
  // fly. Disabled when the "No Mat" color chip is active because
  // that already produces an edge-to-edge composite.
  const [matSize, setMatSize] = useState<MatSizePreset>(DEFAULT_MAT_SIZE);

  // ── Artwork Size Scale slider (sprint 2026-06-16-ii) ─────────────
  //   Manual override layered on top of the verified-symmetric mat
  //   layout. 1.0 = aspect-fit baseline. <1 shrinks the artwork
  //   inside the mat (mat visually thickens). >1 enlarges the
  //   artwork past the mat baseline — overshoot is clipped at the
  //   opening edge by a source-space Skia clip group, so the
  //   artwork crops cleanly against the frame rebate instead of
  //   leaking onto the moulding. Symmetry is preserved at every
  //   scale (uniform shrink/grow about the artRect centre).
  const [artworkSizeScale, setArtworkSizeScale] = useState<number>(1.0);
  // ── Wall Scale — unified scale slider (sprint 2026-06-22-i) ─────
  //   Replaces the previous in-mat "Artwork Size" slider with a true
  //   linked scaler: when the user drags this, the destQuad on the
  //   wall scales uniformly around its centroid, which means the
  //   artwork, mat band, AND procedural frame moulding all shrink/
  //   grow together — preserving the frame-to-art ratio while
  //   resizing the framed piece relative to the room. The art-side
  //   `artworkSizeScale` stays fixed at 1.0 (its source-space clip
  //   logic is still wired through `TemplatedFramedPhoto` for
  //   compatibility; only the slider UI was replaced).
  const [wallScale, setWallScale] = useState<number>(1.0);
  // ── Bottom Sheet — tabbed control surface (sprint 2026-06-22-i) ─
  //   The studio canvas now occupies the full top viewport so the
  //   Skia frame textures (lacquer gloss, walnut recess, silver
  //   liners) render at perceptually-meaningful size. All controls
  //   (Frame catalog, Mat color/width, Scale, Caption, Export) live
  //   inside a tabbed overlay sheet that the user can expand to
  //   browse OR collapse back to just the tab bar when they want a
  //   clean canvas view.
  type SheetTab = "frame" | "mat" | "scale" | "caption" | "export";
  const [activeSheetTab, setActiveSheetTab] = useState<SheetTab>("frame");
  const [sheetExpanded, setSheetExpanded] = useState<boolean>(true);
  const { height: windowHeight } = useWindowDimensions();
  const SHEET_COLLAPSED_H = 64;
  const SHEET_EXPANDED_H = Math.max(280, Math.min(windowHeight * 0.46, 460));
  const sheetHeight = sheetExpanded ? SHEET_EXPANDED_H : SHEET_COLLAPSED_H;
  const isNoMat = selectedMat.color === null;
  const artworkInsetFraction = useMemo(() => {
    if (isNoMat) return 0;
    return MAT_SIZE_INSET_FRACTION[matSize];
  }, [matSize, isNoMat]);

  const handleShare = useCallback(async () => {
    if (sharing) return;
    setSharing(true);
    try {
      Haptics.selectionAsync().catch(() => {});

      // 1. Capture the exact canvas state via viewShot reference.
      const capturedUri = await captureRef(canvasShotRef, {
        format: "jpg",
        quality: 0.95,
      });

      if (!capturedUri) {
        throw new Error("Canvas snapshot generation failed");
      }
      // eslint-disable-next-line no-console
      console.log("[template-canvas] share snapshot ready:", capturedUri);

      // 2. Dispatch directly to native device OS share sheet.
      const sharingAvailable = await Sharing.isAvailableAsync();
      if (sharingAvailable) {
        await Sharing.shareAsync(capturedUri, {
          dialogTitle: "Share Your Framed Masterpiece",
          mimeType: "image/jpeg",
          UTI: "public.jpeg",
        });
      } else {
        // eslint-disable-next-line no-console
        console.warn(
          "Sharing API is unavailable on this device configuration",
        );
        Alert.alert(
          "Sharing unavailable",
          "Native sharing isn't available on this device.",
        );
      }
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error("Critical sharing thread failure:", err);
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
  //   Maximizes the canvas inside the visible "canvas zone" above
  //   the bottom-sheet. Dimensions are fitted to whichever axis is
  //   the tighter constraint (width on tall portrait phones,
  //   height-by-aspect on short / landscape viewports) so the
  //   Skia frame textures always render at the largest possible
  //   physical size on the user's screen.
  //
  //   Sprint 2026-06-22-i.2 — Iteration 23 testing agent noted that
  //   on a 390-wide viewport the previous 24 px gutter + 620 px cap
  //   produced a 366 px width that always bound BEFORE the vertical
  //   axis. Result: collapsing the bottom sheet didn't enlarge the
  //   canvas — it only added empty whitespace beneath. Fix below:
  //     • Tighter horizontal gutter (4 px each side instead of 12)
  //     • Raised cap to 720 so wide tablets actually use the room
  //     • Tighter chrome reservation so vertical budget tracks the
  //       sheet state more aggressively
  //   For landscape-aspect templates on portrait phones, width
  //   still binds — there is no physically larger canvas axis to
  //   exploit — but the extra ~16 px now arrived from gutter
  //   reduction visibly enlarges the frame textures. For
  //   portrait/square templates collapsing the sheet now produces
  //   the dramatic canvas growth the spec calls for.
  const displayWidth = useMemo(() => {
    const horizontal = Math.min(width - 8, 720);
    if (!template) return Math.max(280, horizontal);
    const ratio = template.imageHeight / template.imageWidth;
    const chromeReservation = sheetExpanded ? 165 : 145;
    const vertical = Math.max(
      200,
      windowHeight - sheetHeight - chromeReservation,
    );
    const byHeight = vertical / Math.max(0.1, ratio);
    return Math.max(260, Math.min(horizontal, byHeight));
  }, [width, windowHeight, sheetHeight, sheetExpanded, template]);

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
  // Sheet tab metadata — drives the tab bar render.
  const SHEET_TABS: { id: SheetTab; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
    { id: "frame", label: "Frame", icon: "easel" },
    { id: "mat", label: "Mat", icon: "square-outline" },
    { id: "scale", label: "Scale", icon: "resize" },
    { id: "caption", label: "Caption", icon: "pricetag" },
    { id: "export", label: "Export", icon: "share-social" },
  ];
  const openSheetTab = (id: SheetTab) => {
    Haptics.selectionAsync().catch(() => {});
    setActiveSheetTab(id);
    if (!sheetExpanded) setSheetExpanded(true);
  };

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
        {/* ═══════════════ CANVAS ZONE (top, maximised) ═══════════════ */}
        <View
          style={[styles.canvasZone, { paddingBottom: sheetHeight + 8 }]}
          testID="canvas-zone"
        >
          {/* Compact top bar — single line headline + dev pill. */}
          <View style={styles.topBar}>
            <Text style={styles.headlineCompact} numberOfLines={1}>
              {template?.name || "Loading template…"}
            </Text>
            {DEV_PREMIUM_BYPASS ? (
              <View style={styles.devPill} testID="dev-mode-banner">
                <Ionicons name="construct" size={10} color="#FFD66A" />
                <Text style={styles.devPillTxt}>DEV</Text>
              </View>
            ) : null}
          </View>

          {/* Mode tabs (Single / Batch). */}
          {template ? (
            <View style={styles.modeTabsRow} testID="mode-tabs">
              <TouchableOpacity
                style={[
                  styles.modeTab,
                  mode === "single" ? styles.modeTabActive : null,
                ]}
                onPress={() => {
                  Haptics.selectionAsync().catch(() => {});
                  setMode("single");
                }}
                activeOpacity={0.85}
                testID="mode-tab-single"
              >
                <Ionicons
                  name="image"
                  size={13}
                  color={mode === "single" ? HOME.bg : HOME.gold}
                />
                <Text
                  style={[
                    styles.modeTabTxt,
                    mode === "single" ? styles.modeTabTxtActive : null,
                  ]}
                >
                  SINGLE
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.modeTab,
                  mode === "batch" ? styles.modeTabActive : null,
                ]}
                onPress={() => {
                  Haptics.selectionAsync().catch(() => {});
                  setMode("batch");
                }}
                activeOpacity={0.85}
                testID="mode-tab-batch"
              >
                <Ionicons
                  name="albums"
                  size={13}
                  color={mode === "batch" ? HOME.bg : HOME.gold}
                />
                <Text
                  style={[
                    styles.modeTabTxt,
                    mode === "batch" ? styles.modeTabTxtActive : null,
                  ]}
                >
                  BATCH
                </Text>
                {batch.assets.length > 0 ? (
                  <View style={styles.modeTabBadge}>
                    <Text style={styles.modeTabBadgeTxt}>
                      {batch.assets.length}
                    </Text>
                  </View>
                ) : null}
              </TouchableOpacity>
            </View>
          ) : null}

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

          {/* Canvas + Fine-Tune overlay. Centered horizontally, occupies
              the remaining vertical space inside the canvas zone. */}
          {template ? (
            <View style={styles.canvasWrap}>
              <FineTuneOverlay
                active={fineTuneMode}
                canvasW={displayWidth}
                canvasH={
                  displayWidth *
                  (template.imageHeight / template.imageWidth)
                }
                value={placement}
                onChange={setPlacement}
                onReset={handleResetPlacement}
                onDone={handleExitFineTune}
              >
                <View ref={canvasShotRef} collapsable={false}>
                  <TemplatedFramedPhoto
                    template={template}
                    artworkUri={artworkUri}
                    artworkAspect={artworkAspect}
                    displayWidth={displayWidth}
                    frame={selectedFrame}
                    matColorOverride={selectedMat.color}
                    noMat={selectedMat.color === null}
                    artworkInsetFraction={artworkInsetFraction}
                    artworkSizeScale={artworkSizeScale}
                    wallScale={wallScale}
                    placementTransform={placement}
                    showWatermark={showWatermark}
                    testID="templated-framed-photo"
                  />
                  {captionVisible ? (
                    <CaptionOverlay
                      data={caption}
                      canvasWidth={displayWidth}
                      position={captionPosition}
                      preset={captionPreset}
                      testID="canvas-caption-overlay"
                    />
                  ) : null}
                </View>
              </FineTuneOverlay>
            </View>
          ) : null}

          {/* Mini toolbar — Fine-Tune toggle + Choose-Artwork CTA. */}
          {template ? (
            <View style={styles.miniToolbar}>
              <TouchableOpacity
                style={[
                  styles.miniBtn,
                  fineTuneMode ? styles.miniBtnActive : null,
                ]}
                onPress={
                  fineTuneMode ? handleExitFineTune : handleEnterFineTune
                }
                activeOpacity={0.85}
                testID="fine-tune-toggle"
              >
                <Ionicons
                  name={fineTuneMode ? "checkmark-circle" : "options"}
                  size={14}
                  color={fineTuneMode ? HOME.bg : HOME.gold}
                />
                <Text
                  style={[
                    styles.miniBtnTxt,
                    fineTuneMode ? styles.miniBtnTxtActive : null,
                  ]}
                >
                  {fineTuneMode ? "Done" : "Fine-Tune"}
                </Text>
                {placementIsDirty && !fineTuneMode ? (
                  <View style={styles.toolbarDirtyDot} />
                ) : null}
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.miniBtnPrimary, picking ? { opacity: 0.6 } : null]}
                onPress={pickArtwork}
                disabled={picking}
                activeOpacity={0.85}
                testID="template-pick-artwork"
              >
                {picking ? (
                  <ActivityIndicator color={HOME.bg} size="small" />
                ) : (
                  <>
                    <Ionicons
                      name={artworkUri ? "swap-horizontal" : "images"}
                      size={14}
                      color={HOME.bg}
                    />
                    <Text style={styles.miniBtnPrimaryTxt}>
                      {artworkUri ? "Change" : "Add Art"}
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          ) : null}
        </View>

        {/* ═══════════════ BOTTOM SHEET (tabbed controls) ═══════════════ */}
        {template ? (
          <View
            style={[styles.sheet, { height: sheetHeight }]}
            testID="studio-bottom-sheet"
          >
            {/* Drag-handle / collapse toggle. */}
            <TouchableOpacity
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                setSheetExpanded((s) => !s);
              }}
              activeOpacity={0.7}
              style={styles.sheetHandleWrap}
              hitSlop={{ top: 6, bottom: 6, left: 40, right: 40 }}
              testID="sheet-collapse-toggle"
            >
              <View style={styles.sheetHandleBar} />
            </TouchableOpacity>

            {/* Tab bar — 5 segments. */}
            <View style={styles.sheetTabBar}>
              {SHEET_TABS.map((t) => {
                const active = activeSheetTab === t.id && sheetExpanded;
                return (
                  <TouchableOpacity
                    key={t.id}
                    style={[
                      styles.sheetTab,
                      active ? styles.sheetTabActive : null,
                    ]}
                    onPress={() => openSheetTab(t.id)}
                    activeOpacity={0.8}
                    testID={`sheet-tab-${t.id}`}
                  >
                    <Ionicons
                      name={t.icon}
                      size={16}
                      color={active ? HOME.gold : HOME.inkSoft}
                    />
                    <Text
                      style={[
                        styles.sheetTabTxt,
                        active ? styles.sheetTabTxtActive : null,
                      ]}
                    >
                      {t.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Tab content — only mounted when sheet is expanded. */}
            {sheetExpanded ? (
              <ScrollView
                style={styles.sheetBody}
                contentContainerStyle={styles.sheetBodyContent}
                showsVerticalScrollIndicator={false}
                testID={`sheet-body-${activeSheetTab}`}
              >
                {/* ────────── FRAME PANEL ────────── */}
                {activeSheetTab === "frame" && frames.length ? (
                  <View style={styles.panel}>
                    <Text style={styles.panelLabel}>
                      FRAME · {selectedFrame?.name ?? "—"}
                    </Text>
                    <View style={styles.frameTabRow}>
                      {FRAME_TABS.map((t) => {
                        const active = activeFrameCat === t.id;
                        return (
                          <TouchableOpacity
                            key={t.id}
                            onPress={() => {
                              Haptics.selectionAsync().catch(() => {});
                              setActiveFrameCat(t.id);
                            }}
                            style={[
                              styles.frameTab,
                              active ? styles.frameTabActive : null,
                            ]}
                            activeOpacity={0.85}
                            testID={`mockup-frame-tab-${t.id}`}
                          >
                            <Text
                              style={[
                                styles.frameTabTxt,
                                active ? styles.frameTabTxtActive : null,
                              ]}
                            >
                              {t.label}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.frameTrayRow}
                    >
                      {visibleFrames.map((f) => {
                        const fAny = f as any;
                        const isPremium = !!fAny.isPremium;
                        const spec = {
                          id: f.id,
                          name: f.name,
                          colorHex:
                            f.colorHex || (f as any).color || "#1a1a1a",
                          mouldingWidthPx:
                            f.mouldingWidthPx ??
                            (f as any).defaultWidth ??
                            12,
                          bevelColor:
                            f.bevelColor ?? "rgba(255,255,255,0.08)",
                          finish: (f as any).finish ?? null,
                          linerColor: (f as any).linerColor ?? null,
                          linerWidth: (f as any).linerWidth ?? 0,
                          floatGap: (f as any).floatGap ?? 0,
                          accentTone: (f as any).accentTone ?? null,
                        };
                        const active = selectedFrame?.id === spec.id;
                        return (
                          <TouchableOpacity
                            key={f.id}
                            onPress={() => {
                              Haptics.selectionAsync().catch(() => {});
                              if (isPremium && !DEV_PREMIUM_BYPASS) {
                                setPaywall({
                                  visible: true,
                                  assetName: f.name,
                                  assetKind: "frame",
                                });
                                return;
                              }
                              setSelectedFrame(spec);
                            }}
                            activeOpacity={0.85}
                            style={[
                              styles.frameChip,
                              active ? styles.frameChipActive : null,
                            ]}
                            testID={`mockup-frame-chip-${f.id}`}
                          >
                            <View style={{ position: "relative" }}>
                              <View
                                style={[
                                  styles.frameSwatch,
                                  { backgroundColor: spec.colorHex },
                                  isPremium ? { opacity: 0.55 } : null,
                                ]}
                              />
                              {isPremium ? (
                                <View style={styles.lockBadgeMini}>
                                  <Ionicons
                                    name="lock-closed"
                                    size={9}
                                    color={HOME.bg}
                                  />
                                </View>
                              ) : null}
                            </View>
                            <Text
                              style={[
                                styles.frameChipTxt,
                                active ? styles.frameChipTxtActive : null,
                                isPremium ? { opacity: 0.7 } : null,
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

                {/* ────────── MAT PANEL ────────── */}
                {activeSheetTab === "mat" ? (
                  <View style={styles.panel} testID="mockup-mat-selector">
                    <Text style={styles.panelLabel}>
                      MAT BOARD · {selectedMat.label}
                    </Text>
                    <View style={styles.matSelectorRow}>
                      {MAT_OPTIONS.map((m) => {
                        const active = selectedMatId === m.id;
                        const noMat = m.color === null;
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
                            testID={`mockup-mat-chip-${m.id}`}
                          >
                            <View
                              style={[
                                styles.matSwatch,
                                noMat
                                  ? styles.matSwatchNoMat
                                  : { backgroundColor: m.color! },
                              ]}
                            >
                              {noMat ? (
                                <Ionicons name="close" size={14} color="#666" />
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

                    <View
                      style={styles.matSizeRow}
                      testID="mockup-mat-size-row"
                    >
                      <Text style={styles.matSizeKicker}>WIDTH</Text>
                      {MAT_SIZE_PRESETS_VISIBLE.map((sz) => {
                        const active = matSize === sz && !isNoMat;
                        return (
                          <TouchableOpacity
                            key={sz}
                            onPress={() => {
                              if (isNoMat) return;
                              Haptics.selectionAsync().catch(() => {});
                              setMatSize(sz);
                            }}
                            disabled={isNoMat}
                            activeOpacity={0.85}
                            style={[
                              styles.matSizeChip,
                              active ? styles.matSizeChipActive : null,
                              isNoMat ? styles.matSizeChipDisabled : null,
                            ]}
                            testID={`mockup-mat-size-chip-${sz}`}
                            accessibilityLabel={`Set mat width to ${MAT_SIZE_LABELS[sz]}`}
                          >
                            <Text
                              style={[
                                styles.matSizeChipTxt,
                                active ? styles.matSizeChipTxtActive : null,
                                isNoMat ? styles.matSizeChipTxtDisabled : null,
                              ]}
                            >
                              {MAT_SIZE_SHORT[sz]}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                      {isNoMat ? (
                        <Text style={styles.matSizeFootnote}>
                          Edge-to-edge — width n/a
                        </Text>
                      ) : null}
                    </View>
                  </View>
                ) : null}

                {/* ────────── SCALE PANEL — unified linked slider ────────── */}
                {activeSheetTab === "scale" ? (
                  <View style={styles.panel} testID="scale-panel">
                    <View style={styles.artScaleHeader}>
                      <Text style={styles.panelLabel}>SCALE</Text>
                      <TouchableOpacity
                        onPress={() => {
                          Haptics.selectionAsync().catch(() => {});
                          setWallScale(1.0);
                        }}
                        hitSlop={{ top: 6, bottom: 6, left: 8, right: 8 }}
                        testID="mockup-wall-scale-reset"
                      >
                        <Text
                          style={[
                            styles.artScaleValue,
                            Math.abs(wallScale - 1.0) < 0.001
                              ? styles.artScaleValueDefault
                              : null,
                          ]}
                        >
                          {Math.round(wallScale * 100)}%
                        </Text>
                      </TouchableOpacity>
                    </View>
                    <Slider
                      style={styles.artScaleSlider}
                      minimumValue={0.4}
                      maximumValue={1.6}
                      step={0.02}
                      value={wallScale}
                      onValueChange={(v) => setWallScale(v)}
                      minimumTrackTintColor={HOME.gold}
                      maximumTrackTintColor={HOME.borderHairline}
                      thumbTintColor={HOME.gold}
                      testID="mockup-wall-scale-slider"
                    />
                    <Text style={styles.scaleHelp}>
                      Scales the framed piece — artwork &amp; frame stay locked
                      together — relative to the wall.
                    </Text>
                  </View>
                ) : null}

                {/* ────────── CAPTION PANEL ────────── */}
                {activeSheetTab === "caption" ? (
                  <View style={styles.panel} testID="caption-panel">
                    <View style={styles.captionHeader}>
                      <View style={styles.captionHeaderLeft}>
                        <Text style={styles.panelLabel}>SALES SHEET CAPTION</Text>
                        {!DEV_PREMIUM_BYPASS ? (
                          <View style={styles.captionLockPill}>
                            <Ionicons
                              name="lock-closed"
                              size={9}
                              color={HOME.bg}
                            />
                            <Text style={styles.captionLockPillTxt}>PRO</Text>
                          </View>
                        ) : null}
                      </View>
                      <Switch
                        value={captionVisible}
                        onValueChange={handleCaptionToggleTap}
                        trackColor={{ false: "#2a2a2e", true: HOME.gold }}
                        thumbColor={captionVisible ? "#FAF8F2" : "#cfcfcf"}
                        ios_backgroundColor="#2a2a2e"
                        testID="caption-visibility-switch"
                      />
                    </View>

                    <Text style={[styles.captionLabel, { marginBottom: 6 }]}>
                      PRESET
                    </Text>
                    <View style={styles.captionPresetRow}>
                      {(["Minimal", "Auction", "Studio Sale"] as CaptionPreset[]).map(
                        (p) => {
                          const active = captionPreset === p;
                          return (
                            <TouchableOpacity
                              key={p}
                              style={[
                                styles.captionPresetChip,
                                active ? styles.captionPresetChipActive : null,
                              ]}
                              onPress={() => {
                                Haptics.selectionAsync().catch(() => {});
                                setCaptionPreset(p);
                              }}
                              activeOpacity={0.85}
                              testID={`caption-preset-${p
                                .replace(" ", "-")
                                .toLowerCase()}`}
                            >
                              <Text
                                style={[
                                  styles.captionPresetChipTxt,
                                  active ? styles.captionPresetChipTxtActive : null,
                                ]}
                              >
                                {p}
                              </Text>
                            </TouchableOpacity>
                          );
                        },
                      )}
                    </View>

                    <Text style={[styles.captionLabel, { marginTop: 4, marginBottom: 6 }]}>
                      POSITION
                    </Text>
                    <View style={styles.captionPositionGrid}>
                      {(
                        [
                          ["TL", "TR"],
                          ["BL", "BR"],
                        ] as CaptionPosition[][]
                      ).map((row, ri) => (
                        <View key={ri} style={styles.captionPositionRow}>
                          {row.map((pos) => {
                            const active = captionPosition === pos;
                            return (
                              <TouchableOpacity
                                key={pos}
                                style={[
                                  styles.captionPositionSquare,
                                  active ? styles.captionPositionSquareActive : null,
                                ]}
                                onPress={() => {
                                  Haptics.selectionAsync().catch(() => {});
                                  setCaptionPosition(pos);
                                }}
                                activeOpacity={0.85}
                                testID={`caption-position-${pos.toLowerCase()}`}
                              >
                                <Text
                                  style={[
                                    styles.captionPositionTxt,
                                    active ? styles.captionPositionTxtActive : null,
                                  ]}
                                >
                                  {pos}
                                </Text>
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                      ))}
                    </View>

                    <View style={styles.captionDivider} />

                    <View style={styles.captionRow}>
                      <Text style={styles.captionLabel}>TITLE</Text>
                      <TextInput
                        value={caption.title}
                        onChangeText={(t) =>
                          setCaption((c) => ({ ...c, title: t }))
                        }
                        placeholder="Untitled, No. 7"
                        placeholderTextColor="rgba(212,212,210,0.35)"
                        style={styles.captionInput}
                        maxLength={60}
                        testID="caption-input-title"
                      />
                    </View>

                    {captionPreset === "Auction" ? (
                      <View style={styles.captionRowSplit}>
                        <View style={[styles.captionRow, { flex: 1.4 }]}>
                          <Text style={styles.captionLabel}>ARTIST</Text>
                          <TextInput
                            value={caption.artist}
                            onChangeText={(t) =>
                              setCaption((c) => ({ ...c, artist: t }))
                            }
                            placeholder="Jane Doe"
                            placeholderTextColor="rgba(212,212,210,0.35)"
                            style={styles.captionInput}
                            maxLength={40}
                            testID="caption-input-artist"
                          />
                        </View>
                        <View style={[styles.captionRow, { flex: 1 }]}>
                          <Text style={styles.captionLabel}>LOT #</Text>
                          <TextInput
                            value={caption.lotNumber}
                            onChangeText={(t) =>
                              setCaption((c) => ({ ...c, lotNumber: t }))
                            }
                            placeholder="042"
                            placeholderTextColor="rgba(212,212,210,0.35)"
                            style={styles.captionInput}
                            maxLength={6}
                            testID="caption-input-lot"
                          />
                        </View>
                      </View>
                    ) : null}

                    {captionPreset !== "Minimal" ? (
                      <View style={styles.captionRowSplit}>
                        <View style={[styles.captionRow, { flex: 1 }]}>
                          <Text style={styles.captionLabel}>SIZE</Text>
                          <TextInput
                            value={caption.dimensions}
                            onChangeText={(t) =>
                              setCaption((c) => ({ ...c, dimensions: t }))
                            }
                            placeholder={'24" × 36"'}
                            placeholderTextColor="rgba(212,212,210,0.35)"
                            style={styles.captionInput}
                            maxLength={30}
                            testID="caption-input-dimensions"
                          />
                        </View>
                        <View style={[styles.captionRow, { flex: 1 }]}>
                          <Text style={styles.captionLabel}>MEDIUM</Text>
                          <TextInput
                            value={caption.medium}
                            onChangeText={(t) =>
                              setCaption((c) => ({ ...c, medium: t }))
                            }
                            placeholder="Oil on linen"
                            placeholderTextColor="rgba(212,212,210,0.35)"
                            style={styles.captionInput}
                            maxLength={30}
                            testID="caption-input-medium"
                          />
                        </View>
                      </View>
                    ) : null}

                    {captionPreset !== "Studio Sale" ? (
                      <View style={styles.captionRow}>
                        <Text style={styles.captionLabel}>YEAR</Text>
                        <TextInput
                          value={caption.year}
                          onChangeText={(t) =>
                            setCaption((c) => ({ ...c, year: t }))
                          }
                          placeholder="2026"
                          placeholderTextColor="rgba(212,212,210,0.35)"
                          style={styles.captionInput}
                          maxLength={4}
                          keyboardType="number-pad"
                          testID="caption-input-year"
                        />
                      </View>
                    ) : null}

                    {captionPreset === "Studio Sale" ? (
                      <View style={styles.captionRow}>
                        <Text style={styles.captionLabel}>PRICE</Text>
                        <TextInput
                          value={caption.price}
                          onChangeText={(t) =>
                            setCaption((c) => ({ ...c, price: t }))
                          }
                          placeholder="$2,400"
                          placeholderTextColor="rgba(212,212,210,0.35)"
                          style={styles.captionInput}
                          maxLength={20}
                          testID="caption-input-price"
                        />
                      </View>
                    ) : null}

                    <Text style={styles.captionHint}>
                      Caption bakes into the{" "}
                      {captionPosition === "TL"
                        ? "top-left"
                        : captionPosition === "TR"
                          ? "top-right"
                          : captionPosition === "BR"
                            ? "bottom-right"
                            : "bottom-left"}{" "}
                      of your exported PNG. Empty fields are auto-hidden.
                    </Text>
                  </View>
                ) : null}

                {/* ────────── EXPORT PANEL ────────── */}
                {activeSheetTab === "export" ? (
                  <View style={styles.panel} testID="export-panel">
                    <Text style={styles.panelLabel}>EXPORT &amp; SHARE</Text>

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

                    <TouchableOpacity
                      style={styles.secondaryBtn}
                      onPress={swapTemplate}
                      activeOpacity={0.85}
                      testID="template-swap-template"
                    >
                      <Ionicons
                        name="grid-outline"
                        size={16}
                        color={HOME.gold}
                      />
                      <Text style={styles.secondaryBtnTxt}>
                        Browse Templates
                      </Text>
                    </TouchableOpacity>

                    {__DEV__ ? (
                      <TouchableOpacity
                        onPress={() => {
                          Haptics.selectionAsync().catch(() => {});
                          setWatermarkDevPreview((v) => !v);
                        }}
                        style={[
                          styles.watermarkDevPill,
                          watermarkDevPreview
                            ? styles.watermarkDevPillActive
                            : null,
                        ]}
                        activeOpacity={0.85}
                        testID="watermark-dev-preview-toggle"
                      >
                        <Ionicons
                          name={
                            watermarkDevPreview ? "eye" : "eye-off-outline"
                          }
                          size={11}
                          color={
                            watermarkDevPreview ? HOME.gold : HOME.inkSoft
                          }
                        />
                        <Text
                          style={[
                            styles.watermarkDevPillTxt,
                            watermarkDevPreview
                              ? styles.watermarkDevPillTxtActive
                              : null,
                          ]}
                        >
                          {watermarkDevPreview
                            ? "WATERMARK ON (DEV)"
                            : "WATERMARK PREVIEW"}
                        </Text>
                      </TouchableOpacity>
                    ) : null}

                    {mode === "batch" ? (
                      <BatchModeTray
                        assets={batch.assets}
                        remainingSlots={batch.remainingSlots}
                        isProcessing={batch.isProcessing}
                        isFull={batch.isFull}
                        successCount={batch.summary.success}
                        failedCount={batch.summary.failed}
                        onPickArtworks={async () => {
                          await batch.pickArtworks();
                        }}
                        onRemoveAsset={batch.removeAsset}
                        onClearAll={batch.clearAll}
                        onRenderBatch={async () => {
                          Haptics.selectionAsync().catch(() => {});
                          artworkUriBeforeBatchRef.current = artworkUri;
                          artworkAspectBeforeBatchRef.current = artworkAspect;
                          await batchRender.run({
                            canvasRef: canvasShotRef,
                            assets: batch.assets,
                            setArtworkUri: (uri: string) => setArtworkUri(uri),
                            setArtworkAspect: (aspect: number) =>
                              setArtworkAspect(aspect),
                            updateAsset: batch.updateAsset,
                            templateName: template?.name,
                            settleMs: 320,
                          });
                          setArtworkUri(artworkUriBeforeBatchRef.current);
                          setArtworkAspect(artworkAspectBeforeBatchRef.current);
                        }}
                        isRendering={batchRender.isRendering}
                      />
                    ) : null}

                    <View style={styles.devNote}>
                      <Ionicons
                        name="flask-outline"
                        size={14}
                        color={HOME.gold}
                      />
                      <Text style={styles.devNoteTxt}>
                        Beta · templated-canvas-v1 — Skia-driven perspective
                        warp, baked watermark, ZIP-batch export ready.
                      </Text>
                    </View>
                  </View>
                ) : null}
              </ScrollView>
            ) : null}
          </View>
        ) : null}
      </SafeAreaView>

      <ArtworkCropperModal
        visible={!!pendingCrop}
        imageUri={pendingCrop?.uri ?? null}
        imageWidth={pendingCrop?.width ?? null}
        imageHeight={pendingCrop?.height ?? null}
        onCancel={handleCropCancel}
        onConfirm={handleCropConfirm}
      />

      <PaywallModal
        visible={paywall.visible}
        assetName={paywall.assetName}
        assetKind={paywall.assetKind}
        onClose={() => setPaywall({ visible: false })}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  /* ── Layout shell ── */
  root: { flex: 1, backgroundColor: HOME.bg },
  flex: { flex: 1 },
  canvasZone: {
    flex: 1,
    paddingHorizontal: 0,
    paddingTop: 8,
    alignItems: "center",
  },
  canvasWrap: {
    flex: 1,
    width: "100%",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 4,
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingBottom: 4,
    width: "100%",
  },
  headlineCompact: {
    color: HOME.ink,
    fontSize: 16,
    fontWeight: "600",
    textAlign: "center",
    flexShrink: 1,
    maxWidth: "78%",
  },
  devPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingVertical: 2,
    paddingHorizontal: 7,
    borderRadius: 999,
    backgroundColor: "rgba(255,214,106,0.12)",
    borderWidth: 1,
    borderColor: "rgba(255,214,106,0.45)",
  },
  devPillTxt: {
    color: "#FFD66A",
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 1.1,
  },
  /* ── Mini toolbar above the bottom sheet ── */
  miniToolbar: {
    flexDirection: "row",
    gap: 8,
    paddingHorizontal: 4,
    paddingVertical: 6,
    width: "100%",
    maxWidth: 620,
    alignSelf: "center",
  },
  miniBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: HOME.gold,
    backgroundColor: "transparent",
    minHeight: 36,
  },
  miniBtnActive: { backgroundColor: HOME.gold },
  miniBtnTxt: {
    color: HOME.gold,
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.6,
  },
  miniBtnTxtActive: { color: HOME.bg },
  miniBtnPrimary: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: HOME.gold,
    minHeight: 36,
  },
  miniBtnPrimaryTxt: {
    color: HOME.bg,
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },
  /* ── Bottom Sheet container ── */
  sheet: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: HOME.bgElev,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderTopWidth: 1,
    borderTopColor: HOME.borderHairline,
    shadowColor: "#000",
    shadowOpacity: 0.35,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: -4 },
    elevation: 12,
  },
  sheetHandleWrap: {
    alignItems: "center",
    paddingVertical: 8,
  },
  sheetHandleBar: {
    width: 44,
    height: 4,
    borderRadius: 2,
    backgroundColor: "rgba(212,175,55,0.35)",
  },
  sheetTabBar: {
    flexDirection: "row",
    paddingHorizontal: 8,
    paddingBottom: 6,
    gap: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: HOME.borderHairline,
  },
  sheetTab: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 6,
    paddingHorizontal: 2,
    borderRadius: 8,
    gap: 2,
  },
  sheetTabActive: {
    backgroundColor: "rgba(212,175,55,0.12)",
  },
  sheetTabTxt: {
    color: HOME.inkSoft,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 0.6,
  },
  sheetTabTxtActive: { color: HOME.gold },
  sheetBody: {
    flex: 1,
  },
  sheetBodyContent: {
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 28,
    gap: 10,
  },
  /* ── Generic panel inside sheet ── */
  panel: {
    backgroundColor: HOME.bg,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: HOME.borderHairline,
    paddingVertical: 10,
    paddingHorizontal: 12,
    gap: 10,
  },
  panelLabel: {
    color: HOME.gold,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 1.4,
  },
  scaleHelp: {
    color: HOME.inkMuted,
    fontSize: 11,
    fontStyle: "italic",
    lineHeight: 14,
  },
  /* ── Mode tabs (Single / Batch) — P1 Multi-Artwork Arrays ─── */
  modeTabsRow: {
    flexDirection: "row",
    alignSelf: "center",
    gap: 6,
    padding: 4,
    backgroundColor: HOME.bgElev,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: HOME.borderHairline,
    marginTop: 6,
  },
  modeTab: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 7,
    backgroundColor: "transparent",
    minHeight: 40,
  },
  modeTabActive: { backgroundColor: HOME.gold },
  modeTabTxt: {
    color: HOME.gold,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 1.2,
  },
  modeTabTxtActive: { color: HOME.bg },
  modeTabBadge: {
    marginLeft: 2,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 999,
    backgroundColor: HOME.bg,
    borderWidth: 1,
    borderColor: HOME.gold,
    minWidth: 18,
    alignItems: "center",
  },
  modeTabBadgeTxt: {
    color: HOME.gold,
    fontSize: 9,
    fontWeight: "700",
  },

  /* ── Mat WIDTH selector (Thin / Standard / Museum) ──────────── */
  matSizeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: HOME.borderHairline,
  },
  matSizeKicker: {
    color: HOME.gold,
    fontSize: 9,
    fontWeight: "700",
    letterSpacing: 1.4,
    marginRight: 2,
  },
  matSizeChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: HOME.borderHairline,
    minWidth: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  matSizeChipActive: {
    borderColor: HOME.gold,
    backgroundColor: HOME.goldSoft,
  },
  matSizeChipDisabled: { opacity: 0.4 },
  matSizeChipTxt: {
    color: HOME.inkSoft,
    fontSize: 12,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  matSizeChipTxtActive: { color: HOME.gold, fontWeight: "700" },
  matSizeChipTxtDisabled: { color: HOME.inkMuted },
  matSizeFootnote: {
    color: HOME.inkMuted,
    fontSize: 10,
    fontStyle: "italic",
    marginLeft: 6,
  },
  // ── Artwork Size Scale slider row (sprint 2026-06-16-ii) ────────
  artScaleRow: {
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: HOME.borderHairline,
    gap: 2,
  },
  artScaleHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  artScaleValue: {
    color: HOME.gold,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.6,
    fontVariant: ["tabular-nums"],
  },
  artScaleValueDefault: {
    color: HOME.inkMuted,
    fontWeight: "500",
  },
  artScaleSlider: {
    width: "100%",
    height: 32,
  },
  headerBlock: { gap: 6, alignItems: "center" },
  eyebrow: {
    color: HOME.gold,
    fontSize: 11,
    letterSpacing: 1.4,
    fontWeight: "600",
  },
  headline: { color: HOME.ink, fontSize: 22, fontWeight: "600", textAlign: "center" },
  subhead: { color: HOME.inkMuted, fontSize: 13, fontStyle: "italic" },
  devModeBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 4,
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 999,
    backgroundColor: "rgba(255,214,106,0.12)",
    borderWidth: 1,
    borderColor: "rgba(255,214,106,0.45)",
  },
  devModeTxt: {
    color: "#FFD66A",
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 1.2,
  },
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
  // ── Studio toolbar (Fine-Tune Placement entry-point) ─────────
  studioToolbar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  toolbarBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: HOME.gold,
    backgroundColor: "transparent",
    minHeight: 40,
  },
  toolbarBtnActive: {
    backgroundColor: HOME.gold,
  },
  toolbarBtnTxt: {
    color: HOME.gold,
    fontSize: 12.5,
    fontWeight: "700",
    letterSpacing: 1,
    textTransform: "uppercase",
  },
  toolbarBtnTxtActive: {
    color: HOME.bg,
  },
  toolbarDirtyDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: HOME.gold,
    marginLeft: 4,
  },
  toolbarResetBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: HOME.borderHairline,
    backgroundColor: HOME.bgElev,
  },
  toolbarResetTxt: {
    color: HOME.gold,
    fontSize: 11,
    fontWeight: "600",
    letterSpacing: 0.6,
    textTransform: "uppercase",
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
  // ── Frame category sub-tabs ──
  frameTabRow: {
    flexDirection: "row",
    gap: 6,
    paddingVertical: 2,
  },
  frameTab: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: HOME.borderHairline,
    backgroundColor: "transparent",
    alignItems: "center",
  },
  frameTabActive: {
    borderColor: HOME.gold,
    backgroundColor: HOME.goldSoft,
  },
  frameTabTxt: {
    color: HOME.inkSoft,
    fontSize: 11,
    fontWeight: "600",
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },
  frameTabTxtActive: {
    color: HOME.ink,
  },
  // ── Premium lock mini-badge on chips ──
  lockBadgeMini: {
    position: "absolute",
    bottom: -3,
    right: -3,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: HOME.gold,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: HOME.bg,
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
  // ── Roadmap §P2 — Sales-sheet caption panel ─────────────────
  captionWrap: {
    alignSelf: "center",
    marginTop: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: HOME.borderHairline,
    backgroundColor: HOME.bgElev,
    overflow: "hidden",
  },
  captionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  captionHeaderLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  captionHeaderTxt: {
    color: HOME.gold,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1.4,
  },
  captionLockPill: {
    marginLeft: 4,
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingVertical: 2,
    paddingHorizontal: 6,
    borderRadius: 999,
    backgroundColor: HOME.gold,
  },
  captionLockPillTxt: {
    color: HOME.bg,
    fontSize: 8.5,
    fontWeight: "800",
    letterSpacing: 0.8,
  },
  captionBody: {
    paddingHorizontal: 14,
    paddingBottom: 14,
    paddingTop: 4,
    gap: 10,
  },
  captionRow: { gap: 5 },
  captionRowSplit: {
    flexDirection: "row",
    gap: 10,
  },
  captionLabel: {
    color: HOME.inkSoft,
    fontSize: 9.5,
    fontWeight: "700",
    letterSpacing: 1.2,
  },
  captionInput: {
    color: HOME.ink,
    fontSize: 14,
    fontWeight: "500",
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: HOME.borderHairline,
    backgroundColor: HOME.bg,
  },
  captionHint: {
    marginTop: 4,
    color: HOME.inkMuted,
    fontSize: 10.5,
    fontStyle: "italic",
    lineHeight: 14,
  },
  // ── P2 Caption Engine — preset chip row ─────────────────────────
  captionPresetRow: {
    flexDirection: "row",
    gap: 8,
    flexWrap: "wrap",
  },
  captionPresetChip: {
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: HOME.borderHairline,
    backgroundColor: HOME.bg,
  },
  captionPresetChipActive: {
    borderColor: HOME.gold,
    backgroundColor: "rgba(212,175,55,0.12)",
  },
  captionPresetChipTxt: {
    color: HOME.inkSoft,
    fontSize: 11,
    fontWeight: "600",
    letterSpacing: 0.6,
  },
  captionPresetChipTxtActive: {
    color: HOME.gold,
    fontWeight: "700",
  },
  // ── P2 Caption Engine — 2×2 position grid ───────────────────────
  captionPositionGrid: {
    gap: 6,
  },
  captionPositionRow: {
    flexDirection: "row",
    gap: 6,
  },
  captionPositionSquare: {
    flex: 1,
    aspectRatio: 2.2,
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: HOME.borderHairline,
    backgroundColor: HOME.bg,
    alignItems: "center",
    justifyContent: "center",
  },
  captionPositionSquareActive: {
    borderColor: HOME.gold,
    backgroundColor: "rgba(212,175,55,0.12)",
  },
  captionPositionTxt: {
    color: HOME.inkSoft,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1.2,
  },
  captionPositionTxtActive: {
    color: HOME.gold,
  },
  captionDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: HOME.borderHairline,
    marginVertical: 4,
  },
  // ── P2 Watermark dev-preview pill (visible only in dev) ─────────
  watermarkDevPill: {
    alignSelf: "flex-end",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: HOME.borderHairline,
    backgroundColor: HOME.bg,
    marginTop: 10,
  },
  watermarkDevPillActive: {
    borderColor: HOME.gold,
    backgroundColor: "rgba(212,175,55,0.12)",
  },
  watermarkDevPillTxt: {
    color: HOME.inkSoft,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 1.0,
  },
  watermarkDevPillTxtActive: {
    color: HOME.gold,
  },
});
