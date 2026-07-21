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
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  ScrollView,
  useWindowDimensions,
  Animated,
  Easing,
  Platform,
  ToastAndroid,
  Image as RNImage,
} from "react-native";
import { useLocalSearchParams, useRouter, Stack } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import * as ImagePicker from "expo-image-picker";
import * as Haptics from "expo-haptics";
import * as Sharing from "expo-sharing";
import { captureRef } from "react-native-view-shot";import { Ionicons } from "@expo/vector-icons";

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
import { toSkiaSafeUri } from "@/src/utils/skiaUri";
import { uploadLocalAsset } from "@/src/utils/hostedUpload";
import { resolveImageUrl } from "@/src/utils/imageUrl";
import { useFrameCatalog } from "@/src/lib/framesApi";
import PaywallModal from "@/src/components/PaywallModal";
// Sprint 2026-07-09-g — state machine stabilization.
import CanvasErrorBoundary from "@/src/components/CanvasErrorBoundary";
// MediaSourceSheet was retired 2026-07-09-n — the "Add Art /
// Change" button now goes directly to the native image library
// picker without an intermediate bottom sheet.
import SaveProjectSheet from "@/src/components/SaveProjectSheet";
import { api } from "@/src/lib/api";
import * as ImageManipulator from "expo-image-manipulator";
import { DEV_PREMIUM_BYPASS } from "@/src/lib/devFlags";
import { useBatchUpload } from "@/src/lib/useBatchUpload";
import { useBatchRenderPipeline } from "@/src/lib/useBatchRenderPipeline";
import { useIsHydrated } from "@/src/hooks/useIsHydrated";
import { persistLastArtworkAspect } from "@/src/hooks/useLastArtworkAspect";
import {
  type MatSizePreset,
  MAT_SIZE_INSET_FRACTION,
  DEFAULT_MAT_SIZE,
} from "@/src/lib/matSizing";
import MatPanel, {
  MAT_OPTIONS,
  type MatOption,
} from "@/src/components/panels/MatPanel";
import ScalePanel, { clampWallScale } from "@/src/components/panels/ScalePanel";
import CaptionPanel from "@/src/components/panels/CaptionPanel";
import ExportPanel from "@/src/components/panels/ExportPanel";
import FramePanel from "@/src/components/panels/FramePanel";

const HOME = Gallery;

export default function TemplateCanvasScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    templateId?: string;
    photo?: string;
    aspect?: string;
    projectId?: string;
  }>();
  const { width } = useWindowDimensions();

  const [template, setTemplate] = useState<MockupTemplate | null>(null);
  const [error, setError] = useState<string | null>(null);
  // ── Room-asset load gate (sprint 2026-07-02) ─────────────────
  //   Sprint 2026-07-02 (image_13 follow-up): the Scale slider was
  //   letting users drag the framed piece around while the room
  //   template texture was still loading — visually, the room read
  //   as an empty black void with a mysterious slider on top.
  //   `roomAssetLoaded` tracks whether the template's `imageUrl`
  //   has been successfully cached by the RN image loader (mirrors
  //   the Skia `useImage` hook's own load state, but hoisted up to
  //   the parent so we can gate the Scale panel render). Flips
  //   back to `false` whenever `template.imageUrl` changes so a
  //   template swap re-enters the loading state.
  const [roomAssetLoaded, setRoomAssetLoaded] = useState(false);
  // ── Room-asset canvas-safe URL + error state (sprint 2026-07-02) ─
  //   The deployed web build was rendering all mockup studio
  //   backgrounds as solid black containers because Skia's
  //   `useImage` on web loads external CDN URLs without
  //   `crossOrigin="anonymous"`, which TAINTS the WebGL canvas.
  //   `safeTemplateUrl` is the origin-normalised (see
  //   `resolveImageUrl`) + CORS-safe (see `toCanvasSafeUrl`) URL
  //   that we hand to the renderer instead of the raw manifest
  //   value. `roomAssetError` surfaces a graceful inline error so
  //   the slider math doesn't run on top of a phantom 0×0 canvas.
  const [safeTemplateUrl, setSafeTemplateUrl] = useState<string | null>(null);
  const [roomAssetError, setRoomAssetError] = useState<string | null>(null);
  // Sprint 2026-07-15 (React #418 hydration fix) — initial state
  // must NOT peek at URL query params, which are empty during
  // static export but populated on the client. We start with null
  // (matches SSR) and hydrate from `params.photo` / `params.aspect`
  // after mount via the effect below.
  const [artworkUri, setArtworkUri] = useState<string | null>(null);
  const [artworkAspect, setArtworkAspect] = useState<number | null>(null);
  // Ref used to snapshot the rendered Skia canvas for native share.
  const canvasShotRef = useRef<View>(null);
  const [sharing, setSharing] = useState(false);
  // Sprint 2026-07-03 — Print-ready PDF export flow.
  //   Own in-flight flag (separate from `sharing`) because generating
  //   the spec sheet involves a ~200-500ms round-trip to
  //   `POST /api/export/pdf` — the button should stay disabled with
  //   its own spinner independent of the JPEG share button.
  const [exportingPdf, setExportingPdf] = useState(false);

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
    // visibility toggle while paywalls are enforced raises the
    // paywall instead of mutating state.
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

  // 43-frame catalog — chip-tray selection drives the procedural
  // moulding overlay on the curated template.
  const { frames, selectedFrame, setSelectedFrame } = useFrameCatalog();

  // Frame category state + selection rendering live inside
  // `panels/FramePanel.tsx` (sprint 2026-06-22-iii extraction).

  // ── Paywall state ──
  const [paywall, setPaywall] = useState<{
    visible: boolean;
    assetName?: string;
    assetKind?: "frame" | "template" | "feature" | "studio";
  }>({ visible: false });

  // ── Mat board selection state ──
  //   The catalogue + UI live in `components/panels/MatPanel.tsx`
  //   (re-exported `MAT_OPTIONS` + `MatOption`). The parent screen
  //   only owns the selected-id state and resolves the colour via
  //   `selectedMat.color` to feed Skia's `matColorOverride`.
  const [selectedMatId, setSelectedMatId] = useState<string>("warm-cream");
  const selectedMat: MatOption = useMemo(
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
  // `artworkSizeScale` is kept pinned to 1.0 (sprint 2026-06-22-i):
  // the user-facing slider was replaced by Wall Scale, but the
  // source-space clip logic inside TemplatedFramedPhoto still reads
  // this prop. Hard-coded constant — no setter needed.
  const artworkSizeScale = 1.0;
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
  //   Sprint 2026-07-09-f — bumped from 1.0 → 1.10 so the frame
  //   presents a proportionally larger silhouette on initial view
  //   (10 %). This is the safe, per-piece equivalent of the
  //   retired 2026-07-09-d CAMERA_ZOOM canvas transform — it
  //   scales the destQuad projection alone (frame + mat + art),
  //   NOT the room bytes, so the outer frame moulding is never
  //   clipped by the canvas viewport. Users can still slide down
  //   to WALL_SCALE_MIN (0.85) or up to 1.60 as needed.
  const [wallScale, setWallScale] = useState<number>(1.1);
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
  // Sprint 2026-06-29 — when the user lands without an artwork
  // (no `photo` param), keep the bottom sheet COLLAPSED so the
  // empty mat reads as the hero. The first artwork pick will
  // auto-expand the sheet so they can dial in the frame/mat
  // immediately afterwards.
  //
  // Sprint 2026-07-15 (React #418 hydration fix) — the initial
  // state used to peek at `params.photo` (URL query param),
  // which is EMPTY during expo-router static export and
  // POPULATED during client hydration. That mismatch made the
  // static HTML render the sheet collapsed while the client
  // wanted it expanded, throwing React error #418. Now we
  // always initialize collapsed (matching the SSR payload) and
  // expand via a post-hydration effect once the params are
  // available on the client.
  const [sheetExpanded, setSheetExpanded] = useState<boolean>(false);
  const hydrated = useIsHydrated();
  // Sprint 2026-07-15 — post-hydration seed from URL query params.
  //   `params.photo` / `params.aspect` are undefined during static
  //   export but populated on the client. Reading them into the
  //   initial `useState` would fork the DOM between SSR + CSR and
  //   trip React #418. Instead we let the initial render match the
  //   static export payload (null artwork, sheet collapsed) and
  //   swap in the URL-seeded values once `hydrated === true`.
  useEffect(() => {
    if (!hydrated) return;
    if (typeof params.photo === "string" && params.photo.length > 0) {
      setArtworkUri(params.photo);
    }
    if (typeof params.aspect === "string") {
      const n = parseFloat(params.aspect);
      if (Number.isFinite(n) && n > 0) setArtworkAspect(n);
    }
  }, [hydrated, params.photo, params.aspect]);
  useEffect(() => {
    if (
      hydrated &&
      typeof params.photo === "string" &&
      params.photo.length > 0
    ) {
      setSheetExpanded(true);
    }
  }, [hydrated, params.photo]);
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

      // ── WEB PLATFORM — sprint 2026-07-03 hotfix v2 ────────────────
      //   `react-native-view-shot`'s `captureRef` on web relies on
      //   `findNodeHandle`, which throws on RN-Web ("findNodeHandle
      //   is not supported on web"). We can't use it. Instead we
      //   locate the Skia-produced `<canvas>` element directly in
      //   the DOM (the parent `View` carries `nativeID="canvas-
      //   shot-target"` → renders as `<div id="canvas-shot-target">`
      //   on web) and call the standard `HTMLCanvasElement.toBlob`
      //   API. Result is a same-origin `image/jpeg` blob that
      //   downloads via a hidden `<a download>` — industry-standard
      //   web export pattern (Figma / Canva / Excalidraw).
      if (Platform.OS === "web") {
        const target = document.getElementById("canvas-shot-target");
        if (!target) {
          throw new Error("canvas-shot-target not found in DOM");
        }
        const canvasEl = target.querySelector("canvas") as
          | HTMLCanvasElement
          | null;
        if (!canvasEl) {
          throw new Error("Skia <canvas> not found inside shot target");
        }
        const filename = `mockup-${template?.id ?? "untitled"}-${Date.now()}.jpg`;
        // Skia's underlying canvas is a WebGL context — toBlob works
        // as long as we didn't taint it with cross-origin textures.
        // The room-asset load is same-origin (customer-assets CDN
        // ships proper CORS headers), so untainted → toBlob succeeds.
        const blob: Blob | null = await new Promise((resolve) => {
          try {
            canvasEl.toBlob(
              (b) => resolve(b),
              "image/jpeg",
              0.95,
            );
          } catch {
            resolve(null);
          }
        });
        if (!blob) {
          // Fallback path — canvas may be tainted or the browser
          //   might reject toBlob. Try `toDataURL` which sometimes
          //   works in the same scenarios that break toBlob. We
          //   still throw if BOTH fail so the outer catch surfaces
          //   a user-facing alert.
          let dataUrl: string;
          try {
            dataUrl = canvasEl.toDataURL("image/jpeg", 0.95);
          } catch (e) {
            throw new Error(
              `Both toBlob() and toDataURL() rejected: ${(e as Error).message ?? "unknown"}`,
            );
          }
          const anchor = document.createElement("a");
          anchor.href = dataUrl;
          anchor.download = filename;
          anchor.rel = "noopener";
          document.body.appendChild(anchor);
          anchor.click();
          setTimeout(() => document.body.removeChild(anchor), 1000);
        } else {
          const blobUrl = URL.createObjectURL(blob);
          const anchor = document.createElement("a");
          anchor.href = blobUrl;
          anchor.download = filename;
          anchor.rel = "noopener";
          document.body.appendChild(anchor);
          anchor.click();
          setTimeout(() => {
            document.body.removeChild(anchor);
            URL.revokeObjectURL(blobUrl);
          }, 1000);
        }
        // eslint-disable-next-line no-console
        console.log("[template-canvas] web download dispatched:", filename);
        return;
      }

      // ── NATIVE PLATFORM — original captureRef → Sharing path ──────
      const capturedUri = await captureRef(canvasShotRef, {
        format: "jpg",
        quality: 0.95,
      });
      if (!capturedUri) {
        throw new Error("Canvas snapshot generation failed");
      }
      // eslint-disable-next-line no-console
      console.log("[template-canvas] share snapshot ready:", capturedUri);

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
        Platform.OS === "web"
          ? "Couldn't save the mockup. Try right-clicking the canvas and choosing 'Save image as…' as a fallback."
          : "Something went wrong capturing the canvas. Please try again.",
      );
    } finally {
      setSharing(false);
    }
  }, [sharing, template?.id]);

  // ── Sprint 2026-07-03 — Print-ready PDF export handler ─────────
  //   1. Capture the current canvas as a JPEG (same web/native
  //      branch pattern as `handleShare` — bypass captureRef on
  //      web, use it on native).
  //   2. POST the base64 + frame/mat/artwork metadata to
  //      `/api/export/pdf`; backend composes the letter-size spec
  //      sheet via ReportLab.
  //   3. Trigger the platform-appropriate download: hidden
  //      `<a download>` on web, `Sharing.shareAsync` on native
  //      (after persisting the blob to a cache file so the OS
  //      share sheet has a real file URI to hand out).
  const handleExportPdf = useCallback(async () => {
    if (exportingPdf) return;
    setExportingPdf(true);
    try {
      Haptics.selectionAsync().catch(() => {});

      // 1. Capture the canvas bytes.
      let canvasB64: string;
      if (Platform.OS === "web") {
        const target = document.getElementById("canvas-shot-target");
        const canvasEl = target?.querySelector("canvas") as HTMLCanvasElement | null;
        if (!canvasEl) throw new Error("Skia canvas not found in DOM");
        canvasB64 = canvasEl.toDataURL("image/jpeg", 0.92);
      } else {
        const uri = await captureRef(canvasShotRef, {
          format: "jpg",
          quality: 0.92,
          result: "base64",
        });
        canvasB64 = uri.startsWith("data:") ? uri : `data:image/jpeg;base64,${uri}`;
      }

      // 2. POST to backend PDF composer.
      const backend = process.env.EXPO_PUBLIC_BACKEND_URL || "";
      // Look up the richer catalog entry so we can surface metadata
      //   the FrameSpec projection strips. CatalogFrame's TS surface
      //   is intentionally strict; the manifests carry additional
      //   optional fields (`frameStyle`, `renderConfig`) that aren't
      //   in the type — safe-cast via a loose record shape for the
      //   PDF payload only. If a field is absent the backend model
      //   accepts null.
      const catalogFrame = frames.find((f) => f.id === selectedFrame?.id) as
        | (typeof frames[number] & {
            frameStyle?: string;
            renderConfig?: {
              material?: string;
              finish?: string;
              media?: string;
            };
          })
        | undefined;
      const body = {
        canvas_image_base64: canvasB64,
        template_name: template?.name ?? "Untitled Room",
        template_id: template?.id ?? "untitled",
        frame: {
          id: selectedFrame?.id ?? "no-frame",
          name:
            catalogFrame?.frameStyle ??
            catalogFrame?.name ??
            selectedFrame?.name ??
            selectedFrame?.id ??
            "None",
          material: (catalogFrame?.renderConfig?.material as string | undefined) ?? null,
          finish:
            (catalogFrame?.renderConfig?.finish as string | undefined) ??
            selectedFrame?.finish ??
            null,
          moulding_width_px: selectedFrame?.mouldingWidthPx ?? null,
          color_hex: selectedFrame?.colorHex ?? null,
          media:
            (catalogFrame?.renderConfig?.media as string | undefined) ??
            (selectedFrame?.id === "gallery-canvas-floater" ? "canvas" : "paper"),
        },
        mat: {
          color_hex: selectedMat.color,
          color_name: selectedMat.label,
          width_inches: 2.5,
        },
        artwork: {
          width_inches: 24,
          height_inches: artworkAspect ? Math.round(24 / artworkAspect) : 32,
        },
        hanging: { centerline_inches: 57 },
      };
      const resp = await fetch(`${backend}/api/export/pdf`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!resp.ok) {
        const errText = await resp.text();
        throw new Error(`PDF export failed (${resp.status}): ${errText.slice(0, 200)}`);
      }
      const pdfBlob = await resp.blob();

      // 3. Deliver to user via platform-appropriate channel.
      const filename = `mockup-${template?.id ?? "untitled"}-spec.pdf`;
      if (Platform.OS === "web") {
        const blobUrl = URL.createObjectURL(pdfBlob);
        const anchor = document.createElement("a");
        anchor.href = blobUrl;
        anchor.download = filename;
        anchor.rel = "noopener";
        document.body.appendChild(anchor);
        anchor.click();
        setTimeout(() => {
          document.body.removeChild(anchor);
          URL.revokeObjectURL(blobUrl);
        }, 1000);
        // eslint-disable-next-line no-console
        console.log("[template-canvas] PDF download dispatched:", filename);
      } else {
        // Native: persist to cache dir, then hand to Sharing sheet
        //   so the user can save to Files / send via message.
        const FileSystem = await import("expo-file-system/legacy");
        const arrayBuf = await pdfBlob.arrayBuffer();
        const b64 = btoa(
          new Uint8Array(arrayBuf)
            .reduce((acc, byte) => acc + String.fromCharCode(byte), ""),
        );
        const path = `${FileSystem.cacheDirectory}${filename}`;
        await FileSystem.writeAsStringAsync(path, b64, {
          encoding: FileSystem.EncodingType.Base64,
        });
        const canShare = await Sharing.isAvailableAsync();
        if (canShare) {
          await Sharing.shareAsync(path, {
            mimeType: "application/pdf",
            UTI: "com.adobe.pdf",
            dialogTitle: "Save Print-Ready Spec Sheet",
          });
        } else {
          Alert.alert("Saved", `PDF written to ${path}`);
        }
      }
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error("[template-canvas] PDF export failed:", err);
      Alert.alert(
        "Couldn't create PDF",
        Platform.OS === "web"
          ? "Try again in a moment — the spec-sheet compositor briefly failed."
          : "Something went wrong composing the PDF spec sheet. Please try again.",
      );
    } finally {
      setExportingPdf(false);
    }
  }, [exportingPdf, template, selectedFrame, selectedMat, artworkAspect, frames]);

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

  // ── Toast-forward ref (sprint 2026-07-08) ─────────────────────
  //   `handleCropConfirm` (declared below) fires a background
  //   upload that may fail — we want to surface a subtle toast in
  //   that case. But `showInlineToast` itself is declared ~250
  //   lines down (next to its animation state). Rather than hoist
  //   all that state up here, we forward the callback via a ref
  //   that we sync once with `useEffect` after `showInlineToast`
  //   is defined. On stable-callback captures the ref never
  //   thrashes.
  const showInlineToastRef = useRef<(msg: string) => void>(() => {});

  const handleCropConfirm = useCallback(async (result: CropResult) => {
    // ── Optimistic UI (sprint 2026-07-08) ─────────────────────────
    //   User just tapped "Confirm" on the cropper. The result URI
    //   is a local `file://` (native) or `blob:` (web) that Expo's
    //   `ImageManipulator` produced. Skia's `useImage` on web does
    //   NOT paint `blob:` URIs — it silently returns null and the
    //   frame renders empty (bug hit on the sprint 2026-07-08
    //   optimistic-UI refactor, previously masked because the
    //   blocking upload always beat the user's eyes to the paint).
    //
    //   Fix: run the cropper output through `toSkiaSafeUri` which
    //   returns as-is when the URI is already Skia-compatible
    //   (`data:` / `http(s):` / native `file:`) or fast-path
    //   converts `blob:` → `data:image/…;base64,…` on web
    //   (typically ≤ 30 ms for a ~500 KB cropper output).
    //
    //   PREVIOUSLY (regression through sprint 2026-06-29):
    //     await downscaleAsset(...)   // ~300 ms redundant work
    //     await uploadLocalAsset(...) // ~1-2 s network round-trip
    //     THEN setArtworkUri(finalUri) — cropper modal froze the
    //     whole time, users double-tapped in confusion.
    //
    //   NOW: URI is normalized once (~30 ms), state flips
    //   immediately; the cloud upload runs off the critical path.
    const safeUri = await toSkiaSafeUri(result.uri);
    setArtworkUri(safeUri);
    setArtworkAspect(result.aspect);
    setPendingCrop(null);

    // Sprint 2026-07-16-g — persist the aspect for the picker
    // grid's landscape guardrail. Fire-and-forget; storage
    // helpers never throw.
    void persistLastArtworkAspect(result.aspect);

    // ── Background upload (fire-and-forget) ───────────────────────
    //   `uploadLocalAsset` already does its OWN 1200 px downscale +
    //   JPEG re-encode + base64 POST internally, so the previous
    //   `downscaleAsset` call up front here was pure redundant CPU
    //   work on the JS thread (~200-500 ms per change). Removed.
    //
    //   We feed it `result.uri` (the raw cropper output) NOT
    //   `safeUri` — the manipulator's `manipulateAsync` accepts
    //   `blob:` as input just fine, and skipping the extra
    //   `data:` → `Blob` round-trip inside the manipulator saves
    //   ~50 ms of throw-away encoding work.
    //
    //   On success:  seamless swap to the hosted SHA-256 URL so
    //                the artwork survives OS file purges and shows
    //                up correctly in saved Designer Projects. The
    //                bytes are identical to the local URI, so
    //                `useCachedSkiaImage` handles the swap with no
    //                visible paint flicker.
    //
    //   On failure:  keep the local URI painting (already happened
    //                synchronously above), plus a subtle toast so
    //                the user knows cloud persistence didn't stick.
    (async () => {
      try {
        const up = await uploadLocalAsset(result.uri, { maxWidth: 1200 });
        // ── Preload the hosted URL into the Skia LRU BEFORE the
        //   state flip (sprint 2026-07-17-b). The hook's cache-hit
        //   fast-path (`touch(url)`) will then return the decoded
        //   `SkImage` on the very first render of the new URL, so
        //   the paint never sees `useImage()` in its `null` phase
        //   → no ~20-100 ms flash of an empty artwork rect at the
        //   moment the URI swaps from local `data:` to hosted
        //   `https://`. `preloadSkiaImage` never throws (all errors
        //   are swallowed to `null`), so a decode/network failure
        //   here degrades gracefully to the pre-preload behaviour
        //   (identical to shipping code) rather than blocking the
        //   swap outright.
        await preloadSkiaImage(up.url);
        setArtworkUri(up.url);
      } catch (err) {
        console.warn(
          "[template-canvas] background upload failed — keeping local URI",
          err,
        );
        showInlineToastRef.current(
          "Cloud sync failed. Artwork is saved locally only.",
        );
      }
    })();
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

  // ── Resolve room-asset texture (sprint 2026-07-03 hotfix) ───────
  //   PREVIOUS ATTEMPT (iter_43) was actively broken: piped every
  //   template URL through `toCanvasSafeUrl` which produced a
  //   `blob:` URL. Skia's `useImage()` on web does NOT support
  //   blob URLs — it silently returned null, so the room texture
  //   never painted and every studio background rendered as a
  //   solid black rectangle. The Playwright specs missed this
  //   because they asserted bounding-box only, not pixel content.
  //
  //   Correct approach: the `customer-assets.emergentagent.com`
  //   CDN already returns `access-control-allow-origin: *`, so
  //   Skia can consume the resolved HTTPS URL directly. We keep
  //   the `resolveImageUrl` normalisation (so relative `/api/…`
  //   paths still work) but skip the blob shim entirely.
  useEffect(() => {
    const rawUrl = template?.imageUrl;
    const resolved = resolveImageUrl(rawUrl);
    if (!resolved) {
      setSafeTemplateUrl(null);
      setRoomAssetLoaded(false);
      setRoomAssetError(null);
      return;
    }
    setSafeTemplateUrl(resolved);
    setRoomAssetError(null);
    // Warm the RN image cache best-effort so paired `Image`
    // consumers (previews, thumbnails) light up instantly. This
    // is independent of Skia's own texture upload path.
    let cancelled = false;
    RNImage.prefetch(resolved)
      .then(() => {
        if (!cancelled) setRoomAssetLoaded(true);
      })
      .catch((e) => {
        // eslint-disable-next-line no-console
        console.warn(
          "[template-canvas] RNImage.prefetch failed (Skia still tries directly):",
          e,
        );
        // Fail-open: Skia's own loader is independent of this cache
        // warm, so we still hand it the resolved URL and let it try.
        if (!cancelled) setRoomAssetLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [template?.imageUrl]);

  // ----- canvas display size — measured via onLayout (sprint 2026-06-22-vi) -----
  //   Previous implementation hand-counted every chrome row above
  //   and below the canvas (Stack header, mode tabs, paddingTop,
  //   miniToolbar, sheetHeight, etc.). When ANY of those values
  //   drifted (font scaling, safe-area changes, removed rows), the
  //   canvas overflowed its container and the user saw buttons
  //   visually overlapping the canvas edge.
  //
  //   The strict-column flex layout now lets the browser allocate
  //   vertical space deterministically; we simply MEASURE the
  //   canvas wrapper's available rect via `onLayout` and aspect-fit
  //   inside it. This is bullet-proof against future chrome changes.
  const [canvasArea, setCanvasArea] = useState({ w: 0, h: 0 });
  // Sprint 2026-07-16-g — SYNCHRONOUS RENDER GATE.
  //   The canvas wrapper is measured via `getBoundingClientRect`
  //   inside a `useLayoutEffect` (runs after DOM mutation but
  //   BEFORE the browser paints), so the very first Skia commit
  //   already has real pixel bounds. Without this the first
  //   render was gated on the async `onLayout` fallback, which
  //   fires AFTER paint on web → a 1-frame flash of the default
  //   width before the correct size lands. On native platforms
  //   `getBoundingClientRect` is unavailable → the effect no-ops
  //   and the existing `onLayout` handler carries all the state.
  const canvasWrapRef = useRef<View | null>(null);
  useLayoutEffect(() => {
    if (Platform.OS !== "web") return;
    const node = canvasWrapRef.current as unknown as HTMLElement | null;
    if (!node || typeof node.getBoundingClientRect !== "function") return;
    const rect = node.getBoundingClientRect();
    const w = rect.width || 0;
    const h = rect.height || 0;
    if (w <= 0 || h <= 0) return; // wait for onLayout on the next frame
    setCanvasArea((prev) =>
      Math.abs(prev.w - w) < 0.5 && Math.abs(prev.h - h) < 0.5
        ? prev
        : { w, h },
    );
    // Empty dep array: measure once synchronously on first mount.
    // Subsequent viewport resize deltas are still captured by the
    // React Native `onLayout` handler on the same wrapper.
  }, []);
  // ── Resolved template — swaps the raw manifest imageUrl for the
  //   canvas-safe blob/HTTPS URL prepared by the effect above.
  //   Downstream Skia/TemplatedFramedPhoto reads
  //   `template.imageUrl` directly, so patching the object here
  //   keeps the whole render pipeline unaware of the CORS shim.
  const resolvedTemplate: MockupTemplate | null = useMemo(() => {
    if (!template) return null;
    if (!safeTemplateUrl) return null; // canvas gated until URL settled
    if (template.imageUrl === safeTemplateUrl) return template;
    return { ...template, imageUrl: safeTemplateUrl };
  }, [template, safeTemplateUrl]);

  // ── Template-type constraint flag (sprint 2026-07-08) ─────────
  //   `hasBakedFrame` = true whenever the template's room bitmap
  //   already contains a photographed picture frame (wooden,
  //   metal, ornate — any style). On such templates the studio
  //   locks TWO controls:
  //
  //     (a) Scale slider — you can't independently shrink a
  //         pixel that lives inside the background bitmap.
  //         Dragging the slider would only scale the artwork
  //         (and any procedural moulding) leaving the baked
  //         wooden frame at 100%, producing the visual
  //         mismatch reported in `image_5.png`.
  //
  //     (b) Frame Panel — overlaying a procedural moulding on
  //         top of a photographed one is the same class of
  //         double-frame split as (a), just at 100% scale.
  //
  //   The derivation ORs the explicit `hasBakedFrame` manifest
  //   flag with the legacy `isFramelessTemplate` render flag so
  //   pre-existing frameless-donor manifests inherit the new UX
  //   constraints for free.
  const hasBakedFrame = !!(
    resolvedTemplate?.hasBakedFrame || resolvedTemplate?.isFramelessTemplate
  );

  // Auto-force the two constrained state slots whenever the user
  // navigates to a baked-frame template (or reloads the studio
  // with one). The effect fires once per template flip; the
  // Scale slider and Frame Panel still render disabled after
  // this reset so the user has visual feedback about WHY the
  // controls aren't interactive (see JSX below).
  useEffect(() => {
    if (!hasBakedFrame) return;
    // Reset only if diverged from lock — avoids a redundant
    // render loop when the flag stays true across template
    // swaps within the same baked-frame category.
    setWallScale((prev) => (Math.abs(prev - 1.0) < 1e-6 ? prev : 1.0));
    setSelectedFrame((prev) => (prev === null ? prev : null));
  }, [hasBakedFrame, setSelectedFrame]);
  // Slider math + canvas geometry are only trustworthy after both
  // the layout has measured AND the room asset has resolved to a
  // canvas-safe URL. Consolidated here so every consumer checks
  // the same predicate.
  const canvasReady =
    !!resolvedTemplate &&
    roomAssetLoaded &&
    canvasArea.w > 0 &&
    canvasArea.h > 0;
  const displayWidth = useMemo(() => {
    const horizontal = Math.min(width - 8, 720);
    if (!template) return Math.max(280, horizontal);
    const ratio = template.imageHeight / template.imageWidth;
    if (canvasArea.w <= 0 || canvasArea.h <= 0) {
      // First render — fall back to a sane default until onLayout
      // fires. Width is fully known; height defaults to viewport-
      // proportional so the very first paint isn't tiny.
      return Math.max(180, Math.min(horizontal, windowHeight * 0.35 / ratio));
    }
    const byWidth = Math.min(canvasArea.w - 8, horizontal);
    const byHeight = (canvasArea.h - 8) / Math.max(0.1, ratio);
    return Math.max(140, Math.min(byWidth, byHeight));
  }, [width, windowHeight, canvasArea, template]);

  // ----- artwork picker -----
  //
  // Sprint 2026-07-09-n — DIRECT LIBRARY PICKER (no bottom sheet).
  // The MediaSourceSheet intermediate modal has been retired per
  // user directive: it created a two-step "pick a picker" trap on
  // web where the native browser file input appeared right after
  // the sheet, effectively showing two dialogs. Tapping "Add Art"
  // or "Change" now goes STRAIGHT to the OS photo library. On
  // mobile browsers the file input still supports capture via
  // `capture="environment"` on the underlying <input>, so users
  // can still snap a fresh photo from within their library dialog.
  //
  // `pickerInflightRef` remains as the atomic latch to prevent
  // double-tap-in-quick-succession from queueing two dialogs.
  const pickerInflightRef = useRef(false);

  const pickArtwork = useCallback(async () => {
    if (picking || pickerInflightRef.current) return;
    pickerInflightRef.current = true;
    setPicking(true);
    try {
      Haptics.selectionAsync().catch(() => {});
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert(
          "Photo access needed",
          perm.canAskAgain
            ? "Allow photo library access to pick your artwork."
            : "Enable photo access in Settings to pick your artwork.",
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
      pickerInflightRef.current = false;
    }
  }, [picking]);

  const swapTemplate = useCallback(() => {
    router.push("/templates" as any);
  }, [router]);

  // ── Batch render orchestration (sprint 2026-06-22-ii) ──────────
  //   Extracted from the inline ExportPanel JSX so the panel stays
  //   render-only. Captures the pre-batch artwork URI + aspect refs
  //   so we can restore the user's original artwork after the
  //   pipeline finishes iterating through every staged asset.
  const handleRenderBatch = useCallback(async () => {
    Haptics.selectionAsync().catch(() => {});
    artworkUriBeforeBatchRef.current = artworkUri;
    artworkAspectBeforeBatchRef.current = artworkAspect;
    await batchRender.run({
      canvasRef: canvasShotRef,
      assets: batch.assets,
      setArtworkUri: (uri: string) => setArtworkUri(uri),
      setArtworkAspect: (aspect: number) => setArtworkAspect(aspect),
      updateAsset: batch.updateAsset,
      templateName: template?.name,
      frameStyle: selectedFrame?.id ?? "noframe",
      settleMs: 320,
    });
    setArtworkUri(artworkUriBeforeBatchRef.current);
    setArtworkAspect(artworkAspectBeforeBatchRef.current);
  }, [artworkUri, artworkAspect, batch, batchRender, template?.name, selectedFrame?.id]);

  // ----- render -----
  // Sheet tab metadata — drives the tab bar render.
  const SHEET_TABS: { id: SheetTab; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
    { id: "frame", label: "Frame", icon: "easel" },
    { id: "mat", label: "Mat", icon: "square-outline" },
    { id: "scale", label: "Scale", icon: "resize" },
    { id: "caption", label: "Caption", icon: "pricetag" },
    { id: "export", label: "Export", icon: "share-social" },
  ];
  // ─────────────────────────────────────────────────────────────
  // Empty-state toast — Sprint 2026-06-29
  // When the user taps Frame/Mat/Scale before adding artwork, we
  // surface a gentle slide-up prompt instead of silently freezing
  // on a panel that can't operate without an image. On Android we
  // additionally fire the native ToastAndroid (so it persists even
  // if the user looks away from the screen).
  // ─────────────────────────────────────────────────────────────
  const [toastVisible, setToastVisible] = useState(false);
  const [toastMessage, setToastMessage] = useState<string>("");
  const toastAnim = useRef(new Animated.Value(0)).current;
  const toastHideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showInlineToast = useCallback(
    (msg: string) => {
      // Android: also surface the system toast (free, additive UX).
      if (Platform.OS === "android") {
        try {
          ToastAndroid.show(msg, ToastAndroid.SHORT);
        } catch {
          /* noop */
        }
      }
      setToastMessage(msg);
      setToastVisible(true);
      if (toastHideTimer.current) clearTimeout(toastHideTimer.current);
      Animated.timing(toastAnim, {
        toValue: 1,
        duration: 220,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
      toastHideTimer.current = setTimeout(() => {
        Animated.timing(toastAnim, {
          toValue: 0,
          duration: 220,
          easing: Easing.in(Easing.cubic),
          useNativeDriver: true,
        }).start(() => setToastVisible(false));
      }, 2200);
    },
    [toastAnim],
  );

  useEffect(() => {
    return () => {
      if (toastHideTimer.current) clearTimeout(toastHideTimer.current);
    };
  }, []);

  // Sync the top-of-file forward ref (see comment near
  // `showInlineToastRef` declaration). `showInlineToast` is stable
  // because its own dep array is `[toastAnim]` (a `useRef` value),
  // so this effect fires once at mount.
  useEffect(() => {
    showInlineToastRef.current = showInlineToast;
  }, [showInlineToast]);

  // Sprint 2026-06-29 — auto-expand the bottom sheet the first
  // time an artwork is added so the user is invited straight into
  // Frame/Mat/Scale customisation. The screen lands collapsed when
  // no artwork is present (see `sheetExpanded` initialiser).
  const firstArtworkSeen = useRef<boolean>(!!artworkUri);
  useEffect(() => {
    if (artworkUri && !firstArtworkSeen.current) {
      firstArtworkSeen.current = true;
      setSheetExpanded(true);
    }
  }, [artworkUri]);

  // ─────────────────────────────────────────────────────────────
  //  Designer Projects — save/load (Sprint 2026-06-29 P1)
  //  Captures the current workspace snapshot — template, artwork,
  //  frame, mat, wall scale, caption — and persists it through the
  //  /api/designer-projects CRUD. Loading is param-driven: a
  //  `?projectId=…` query hydrates ALL state on mount.
  // ─────────────────────────────────────────────────────────────
  const [saveSheetVisible, setSaveSheetVisible] = useState(false);
  const [savingProject, setSavingProject] = useState(false);
  const [loadedProjectId, setLoadedProjectId] = useState<string | null>(null);
  const [loadedProjectName, setLoadedProjectName] = useState<string>("");
  // Sprint 2026-07-15 — hydrate `loadedProjectId` from URL params
  //   AFTER the client mount so the initial render matches SSR.
  useEffect(() => {
    if (!hydrated) return;
    if (typeof params.projectId === "string" && params.projectId.length > 0) {
      setLoadedProjectId(params.projectId);
    }
  }, [hydrated, params.projectId]);
  // Track whether the project hydration ran so subsequent edits
  // don't clobber the saved snapshot during the initial load race.
  const projectHydratedRef = useRef<boolean>(false);

  // Hydrate from /api/designer-projects/{id} when a projectId is
  // supplied. Order matters: we set template/frame/mat hints first
  // and let the existing effects pick them up.
  useEffect(() => {
    const pid =
      typeof params.projectId === "string" ? params.projectId : null;
    if (!pid || projectHydratedRef.current) return;
    projectHydratedRef.current = true;
    (async () => {
      try {
        const doc = await api.getDesignerProject(pid);
        if (!doc) return;
        setLoadedProjectName(doc.name || "");
        if (doc.artworkUri) {
          setArtworkUri(doc.artworkUri);
          firstArtworkSeen.current = true;
          setSheetExpanded(true);
        }
        if (typeof doc.matHex === "string") {
          // Best-effort mat hydration — match by hex against the
          // catalogue. Falls back to the default if no match.
          // `opt.color` is nullable on some legacy mat rows so we
          // null-coalesce before lowercasing.
          const m = MAT_OPTIONS.find(
            (opt) =>
              (opt.color || "").toLowerCase() ===
              (doc.matHex || "").toLowerCase(),
          );
          if (m) setSelectedMatId(m.id);
        }
        if (doc.canvasLayout) {
          const cl = doc.canvasLayout;
          if (typeof cl.scale === "number" && cl.scale > 0) {
            // Clamp hydrated project scale to the safe premium
            // range — legacy projects saved under the 0.40 min
            // would otherwise reopen at a broken shrunken size.
            setWallScale(clampWallScale(cl.scale));
          }
        }
      } catch (e) {
        // eslint-disable-next-line no-console
        console.warn("[template-canvas] designer project load failed", e);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.projectId]);

  // Hydrate frameStyle once frames catalogue is ready — has to
  // run AFTER `useFrameCatalog` finishes its initial fetch so
  // `setSelectedFrame` actually matches an entry.
  useEffect(() => {
    const pid =
      typeof params.projectId === "string" ? params.projectId : null;
    if (!pid || !frames || frames.length === 0) return;
    (async () => {
      try {
        const doc = await api.getDesignerProject(pid);
        if (!doc?.frameStyle) return;
        const f = frames.find((fr) => fr.id === doc.frameStyle);
        // `setSelectedFrame` expects FrameSpec | null. CatalogFrame
        // is structurally compatible at runtime but TS only sees
        // overlap, so we explicitly narrow via `as unknown as
        // FrameSpec` here. The setter is read-only on the project
        // load path; no further mutation of `f` happens.
        if (f) setSelectedFrame(f as unknown as Parameters<typeof setSelectedFrame>[0]);
      } catch {
        /* noop */
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frames?.length, params.projectId]);

  const buildWallThumb = useCallback(
    async (uri: string | null): Promise<string | null> => {
      if (!uri) return null;
      try {
        const out = await ImageManipulator.manipulateAsync(
          uri,
          [{ resize: { width: 120 } }],
          {
            base64: true,
            compress: 0.6,
            format: ImageManipulator.SaveFormat.JPEG,
          },
        );
        return out.base64 ? `data:image/jpeg;base64,${out.base64}` : null;
      } catch {
        return null;
      }
    },
    [],
  );

  const handleSaveProject = useCallback(
    async (projectName: string) => {
      setSavingProject(true);
      try {
        Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Success,
        ).catch(() => {});
        const artworkThumb = await buildWallThumb(artworkUri);
        const tmplId =
          typeof params.templateId === "string" ? params.templateId : null;
        const payload = {
          name: projectName,
          templateId: tmplId,
          artworkUri: artworkUri,
          artworkThumbB64: artworkThumb,
          frameStyle: selectedFrame?.id ?? null,
          matHex: selectedMat?.color ?? null,
          calibratedWallInches: null,
          canvasLayout: {
            offsetX: placement.tx,
            offsetY: placement.ty,
            scale: wallScale,
            rotation: 0,
            matWidth: null,
            caption: null,
          },
        };
        let saved;
        if (loadedProjectId) {
          saved = await api.patchDesignerProject(loadedProjectId, payload);
        } else {
          saved = await api.createDesignerProject(payload);
          if (saved?.id) setLoadedProjectId(saved.id);
        }
        if (saved) {
          setLoadedProjectName(saved.name || projectName);
          showInlineToast(
            loadedProjectId
              ? "Project updated"
              : "Project saved to your collection",
          );
        }
        setSaveSheetVisible(false);
      } catch (e) {
        // eslint-disable-next-line no-console
        console.warn("[template-canvas] save project failed", e);
        showInlineToast("Could not save — please try again.");
      } finally {
        setSavingProject(false);
      }
    },
    [
      artworkUri,
      buildWallThumb,
      loadedProjectId,
      params.templateId,
      placement.tx,
      placement.ty,
      selectedFrame,
      selectedMat,
      showInlineToast,
      wallScale,
    ],
  );

  const TABS_REQUIRING_ARTWORK: SheetTab[] = ["frame", "mat", "scale"];

  const openSheetTab = (id: SheetTab) => {
    // Block customization tabs until the user adds an artwork — they
    // operate on the framed photo and would otherwise show an empty
    // mat with no actionable feedback.
    if (!artworkUri && TABS_REQUIRING_ARTWORK.includes(id)) {
      Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Warning,
      ).catch(() => {});
      showInlineToast("Please add an artwork first to customize your frame!");
      return;
    }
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
        {/* Sprint 2026-07-04 — 70/30 split overhaul.
            The canvas zone now holds ≥ 65 % of the viewport height
            by giving the sheet a hard `maxHeight` cap (see
            `sheetSizing` below) and letting `flex: 1` on the zone
            claim every remaining pixel. The old `miniToolbar` band
            of double-stacked "Fine-Tune" + "Change" buttons was
            deleted from this zone — those actions moved into the
            compact `topBar` chip row above the canvas so no
            vertical real-estate below the artwork is spent on
            oversized action buttons. */}
        <View
          style={styles.canvasZone}
          testID="canvas-zone"
        >
          {/* Compact top bar — single line headline + inline
              action chips (Save / Fine-Tune / Add Art). All three
              actions live here now so the canvas below can claim
              the full 65-70 % vertical slice. */}
          <View style={styles.topBar}>
            <Text style={styles.headlineCompact} numberOfLines={1}>
              {loadedProjectName || template?.name || "Loading template…"}
            </Text>
            {DEV_PREMIUM_BYPASS ? (
              <View style={styles.devPill} testID="dev-mode-banner">
                <Ionicons name="construct" size={10} color="#FFD66A" />
                <Text style={styles.devPillTxt}>DEV</Text>
              </View>
            ) : null}
            {/* Fine-Tune — tiny icon chip. Was previously a full-
                width button in the miniToolbar (deleted). */}
            {template ? (
              <TouchableOpacity
                accessibilityLabel={
                  fineTuneMode ? "Exit fine-tune mode" : "Enter fine-tune mode"
                }
                testID="fine-tune-toggle"
                onPress={
                  fineTuneMode ? handleExitFineTune : handleEnterFineTune
                }
                activeOpacity={0.85}
                style={[
                  styles.topChip,
                  fineTuneMode ? styles.topChipActive : null,
                ]}
              >
                <Ionicons
                  name={fineTuneMode ? "checkmark-circle" : "options"}
                  size={13}
                  color={fineTuneMode ? HOME.bg : HOME.gold}
                />
                <Text
                  style={[
                    styles.topChipTxt,
                    fineTuneMode ? styles.topChipTxtActive : null,
                  ]}
                  numberOfLines={1}
                >
                  {fineTuneMode ? "Done" : "Tune"}
                </Text>
                {placementIsDirty && !fineTuneMode ? (
                  <View style={styles.topChipDirtyDot} />
                ) : null}
              </TouchableOpacity>
            ) : null}
            {/* Add / Change Artwork — primary compact chip. Was
                previously the full-width gold `ADD ART` button in
                the miniToolbar (deleted). */}
            {template ? (
              <TouchableOpacity
                accessibilityLabel={
                  artworkUri ? "Change artwork" : "Add artwork"
                }
                testID="template-pick-artwork"
                onPress={pickArtwork}
                disabled={picking}
                activeOpacity={0.85}
                style={[
                  styles.topChipPrimary,
                  picking ? { opacity: 0.6 } : null,
                ]}
              >
                {picking ? (
                  <ActivityIndicator color={HOME.bg} size="small" />
                ) : (
                  <>
                    <Ionicons
                      name={artworkUri ? "swap-horizontal" : "images"}
                      size={13}
                      color={HOME.bg}
                    />
                    <Text style={styles.topChipPrimaryTxt} numberOfLines={1}>
                      {artworkUri ? "Change" : "Add Art"}
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity
              accessibilityLabel={
                loadedProjectId ? "Update project" : "Save project"
              }
              testID="save-project-btn"
              activeOpacity={0.85}
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                setSaveSheetVisible(true);
              }}
              style={styles.savePill}
            >
              <Ionicons
                name={loadedProjectId ? "sync" : "bookmark-outline"}
                size={13}
                color={HOME.gold}
              />
              <Text style={styles.savePillTxt}>
                {loadedProjectId ? "Update" : "Save"}
              </Text>
            </TouchableOpacity>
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

          {/* Canvas + Fine-Tune overlay. Centered horizontally, occupies
              the remaining vertical space inside the canvas zone.
              Sprint 2026-07-02 — mounted against `resolvedTemplate`
              (post-CORS-shim) instead of the raw manifest so Skia
              never receives a canvas-tainting cross-origin URL. */}
          {resolvedTemplate ? (
            <View
              style={styles.canvasWrap}
              ref={canvasWrapRef}
              // Sprint 2026-07-16-g — SYNCHRONOUS RENDER GATE.
              //   `onLayout` alone was async (fires after the
              //   first paint on web), so the initial commit
              //   passed `canvasArea = {w:0, h:0}` down to the
              //   Skia canvas → 1-frame flash of the fallback
              //   default width before onLayout catches up.
              //   The `useLayoutEffect` above measures this
              //   wrapper via `getBoundingClientRect` synchronously
              //   BEFORE paint on web, so the very first Skia
              //   commit already has real pixel bounds. `onLayout`
              //   stays for native + subsequent resize deltas.
              onLayout={(e) => {
                const { width: w, height: h } = e.nativeEvent.layout;
                setCanvasArea((prev) =>
                  Math.abs(prev.w - w) < 0.5 && Math.abs(prev.h - h) < 0.5
                    ? prev
                    : { w, h },
                );
              }}
            >
              {!canvasReady ? (
                <View style={styles.canvasLoadingOverlay} testID="canvas-loading-overlay">
                  <ActivityIndicator color={HOME.gold} />
                  <Text style={styles.canvasLoadingTxt}>
                    {roomAssetError
                      ? "Falling back to lightweight preview…"
                      : "Preparing the room…"}
                  </Text>
                </View>
              ) : null}
              <FineTuneOverlay
                active={fineTuneMode}
                canvasW={displayWidth}
                canvasH={
                  displayWidth *
                  (resolvedTemplate.imageHeight / resolvedTemplate.imageWidth)
                }
                value={placement}
                onChange={setPlacement}
                onReset={handleResetPlacement}
                onDone={handleExitFineTune}
              >
                <View
                  ref={canvasShotRef}
                  collapsable={false}
                  // Sprint 2026-07-03 — nativeID lets us find the
                  //   canvas via `document.getElementById` on web
                  //   (since RN Web's `findNodeHandle` isn't
                  //   supported, breaking `captureRef`).
                  nativeID="canvas-shot-target"
                >
                  {/* Sprint 2026-07-09-g — CanvasErrorBoundary
                      catches any Skia render throw (image cache
                      race, homography degenerate case, mat calc
                      overflow) and falls back to a static "reset
                      canvas" panel instead of unmounting the
                      whole studio. Keeps the parent tab buttons
                      (Frame/Mat/Scale/Caption/Export) responsive
                      even in the worst-case crash. */}
                  <CanvasErrorBoundary>
                    <TemplatedFramedPhoto
                      template={resolvedTemplate}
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
                  </CanvasErrorBoundary>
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

          {/* Mini toolbar removed — Sprint 2026-07-04.
              Fine-Tune + Add Art moved to the compact chip row in
              `topBar` above the canvas. This frees ~54 px of
              vertical space that used to be spent below the
              artwork on double-stacked full-width action buttons,
              enforcing the 65-70/30-35 viewport split. */}
        </View>

        {/* ═══════════════ BOTTOM SHEET (tabbed controls) ═══════════════ */}
        {/* Sprint 2026-06-27-iii — native parity fix.
            Previously the sheet still stretched on Android devices
            despite the web fix. ROOT CAUSE: `flex: 1` (expanded) and
            `flexShrink: 0` (collapsed) both implicitly told the
            container to consume any extra parent space on native
            yoga. Force explicit `flexGrow: 0, flexShrink: 1` so the
            sheet ONLY ever sizes to its own content — no min-height,
            no max-height, no flex grow. The freed pixels flow back
            to the canvas zone above, which is now declared with an
            explicit `flex: 1, width: '100%'`. */}
        {template ? (
          <View
            style={[
              styles.sheet,
              styles.sheetSizing,
              // Sprint 2026-07-04 — inline sheet cap at 35% of the
              // viewport so the canvas above always gets ≥ 65%.
              // Computed at render time because `windowHeight` is
              // a hook value (useWindowDimensions) and can't live
              // in the static StyleSheet block.
              { maxHeight: Math.round(windowHeight * 0.35) },
            ]}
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

            {/* Tab content — only mounted when sheet is expanded.
                Sprint 2026-07-02 bugfix — explicit `maxHeight` on
                the ScrollView so the sheet body ACTUALLY scrolls
                when its content overflows. The sheet wrapper is
                content-sized (flexGrow:0, flexShrink:1) so without
                a max the ScrollView just grew to fit and pushed the
                bottom chips off-screen. Capped at 46% of the window
                — leaves the canvas the top half at all breakpoints. */}
            {sheetExpanded ? (
              <ScrollView
                style={[
                  styles.sheetBody,
                  // Sprint 2026-07-04 — body cap now derives from
                  // the sheet's 35% max: handle (~12px) + tab bar
                  // (~40px) leaves ~26% of viewport for the ribbon
                  // itself. Was 46% pre-overhaul which visibly
                  // starved the artwork zone.
                  { maxHeight: Math.max(160, windowHeight * 0.26) },
                ]}
                contentContainerStyle={styles.sheetBodyContent}
                showsVerticalScrollIndicator={true}
                nestedScrollEnabled
                testID={`sheet-body-${activeSheetTab}`}
              >
                {/* ────────── FRAME PANEL ────────── */}
                {/* Sprint 2026-07-08 — templates with a baked-in
                    photographed frame (hasBakedFrame flag) lock the
                    Frame Panel to "No Frame" so the user can't
                    overlay a procedural moulding on top of a
                    photographic one. Auto-force effect above already
                    nulled `selectedFrame`; this render swap just
                    surfaces the WHY to the user instead of showing
                    a live chip list they can't interact with. */}
                {activeSheetTab === "frame" ? (
                  hasBakedFrame ? (
                    <View
                      style={styles.lockedPanel}
                      testID="frame-panel-locked-baked"
                    >
                      <Ionicons
                        name="lock-closed"
                        size={16}
                        color={HOME.gold}
                      />
                      <Text style={styles.lockedPanelTitle}>
                        Frame is part of this template
                      </Text>
                      <Text style={styles.lockedPanelBody}>
                        This room ships with a photographed frame, so
                        overlaying a second procedural moulding would
                        double-frame the artwork. Pick a different
                        template if you want to choose the moulding.
                      </Text>
                    </View>
                  ) : (
                    <FramePanel
                      frames={frames}
                      selectedFrame={selectedFrame}
                      onSelectFrame={setSelectedFrame}
                      onPremiumLock={(frameName) =>
                        setPaywall({
                          visible: true,
                          assetName: frameName,
                          assetKind: "frame",
                        })
                      }
                      premiumBypass={DEV_PREMIUM_BYPASS}
                    />
                  )
                ) : null}


                {/* ────────── MAT PANEL ────────── */}
                {activeSheetTab === "mat" ? (
                  <MatPanel
                    selectedMatId={selectedMatId}
                    onSelectMat={setSelectedMatId}
                    matSize={matSize}
                    onSelectMatSize={setMatSize}
                  />
                ) : null}

                {/* ────────── SCALE PANEL — unified linked slider ────────── */}
                {/* Gated on `roomAssetLoaded` — prevents users from
                    dragging the slider while the room template
                    texture is still loading (which would render a
                    black void behind a live control). Shows a
                    branded spinner + status text until the RN
                    image cache confirms the texture is warm.

                    Sprint 2026-07-08 — additionally locked when
                    the template has a baked-in photographed frame
                    (`hasBakedFrame`). Scaling would only shrink
                    the artwork+procedural moulding, leaving the
                    baked wood frame at 100% and producing the
                    visual mismatch reported in image_5.png. */}
                {activeSheetTab === "scale" ? (
                  hasBakedFrame ? (
                    <View
                      style={styles.lockedPanel}
                      testID="scale-panel-locked-baked"
                    >
                      <Ionicons
                        name="lock-closed"
                        size={16}
                        color={HOME.gold}
                      />
                      <Text style={styles.lockedPanelTitle}>
                        Scale is locked at 100%
                      </Text>
                      <Text style={styles.lockedPanelBody}>
                        This room&apos;s frame is baked into the
                        photograph — shrinking the artwork would
                        leave the wood at full size. Pick an
                        open-wall template to unlock scaling.
                      </Text>
                    </View>
                  ) : roomAssetLoaded ? (
                    <ScalePanel
                      wallScale={wallScale}
                      onChange={setWallScale}
                      onReset={() => setWallScale(1.1)}
                    />
                  ) : (
                    <View
                      style={styles.scaleLoadingBox}
                      testID="scale-panel-loading"
                    >
                      <ActivityIndicator color={HOME.gold} />
                      <Text style={styles.scaleLoadingTxt}>
                        Loading room preview…
                      </Text>
                    </View>
                  )
                ) : null}

                {/* ────────── CAPTION PANEL ────────── */}
                {activeSheetTab === "caption" ? (
                  <CaptionPanel
                    caption={caption}
                    setCaption={setCaption}
                    captionPreset={captionPreset}
                    setCaptionPreset={setCaptionPreset}
                    captionPosition={captionPosition}
                    setCaptionPosition={setCaptionPosition}
                    captionVisible={captionVisible}
                    onToggleVisible={handleCaptionToggleTap}
                    isPremium={!DEV_PREMIUM_BYPASS}
                  />
                ) : null}


                {/* ────────── EXPORT PANEL ────────── */}
                {activeSheetTab === "export" ? (
                  <ExportPanel
                    sharing={sharing}
                    onShare={handleShare}
                    exportingPdf={exportingPdf}
                    onExportPdf={handleExportPdf}
                    onSwapTemplate={swapTemplate}
                    watermarkDevPreview={watermarkDevPreview}
                    onToggleWatermarkPreview={() =>
                      setWatermarkDevPreview((v) => !v)
                    }
                    mode={mode}
                    onModeChange={setMode}
                    batch={batch as never}
                    onRenderBatch={handleRenderBatch}
                    isBatchRendering={batchRender.isRendering}
                    batchRenderedCount={batchRender.renderedCount}
                    batchRenderedTotal={batchRender.renderedTotal}
                    batchRenderProgress={batchRender.renderProgress}
                    onAbortBatch={batchRender.abort}
                    onResetBatch={batchRender.reset}
                    batchCancelSummary={batchRender.cancelSummary}
                  />
                ) : null}

              </ScrollView>
            ) : null}
          </View>
        ) : null}

        {/* ─────────── Empty-state toast banner ───────────
            Slides up from above the bottom sheet when the user
            taps a customization tab without an artwork. Tappable
            to dismiss early; auto-hides after ~2.2s. */}
        {toastVisible ? (
          <Animated.View
            pointerEvents="box-none"
            style={[
              styles.toastOverlay,
              {
                opacity: toastAnim,
                transform: [
                  {
                    translateY: toastAnim.interpolate({
                      inputRange: [0, 1],
                      outputRange: [24, 0],
                    }),
                  },
                ],
              },
            ]}
          >
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => {
                if (toastHideTimer.current) clearTimeout(toastHideTimer.current);
                Animated.timing(toastAnim, {
                  toValue: 0,
                  duration: 180,
                  useNativeDriver: true,
                }).start(() => setToastVisible(false));
              }}
              style={styles.toastPill}
              testID="empty-state-toast"
            >
              <Ionicons name="image-outline" size={16} color={HOME.gold} />
              <Text style={styles.toastTxt} numberOfLines={2}>
                {toastMessage}
              </Text>
            </TouchableOpacity>
          </Animated.View>
        ) : null}

        {/* ── Designer Projects — Save sheet (P1) ── */}
        <SaveProjectSheet
          visible={saveSheetVisible}
          initialName={loadedProjectName}
          isUpdate={!!loadedProjectId}
          busy={savingProject}
          onSubmit={handleSaveProject}
          onClose={() => setSaveSheetVisible(false)}
        />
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

      {/* MediaSourceSheet retired 2026-07-09-n — the artwork
          picker now goes directly to the OS photo library from
          `pickArtwork` (no intermediate bottom sheet). */}
    </View>
  );
}


/**
 * StyleSheet — sprint 2026-06-22-iii cleanup.
 *
 * Pruned to the 35 styles actually referenced by the screen shell
 * (canvas zone, top bar, mode tabs, mini toolbar, bottom sheet
 * chrome). All panel-internal styling lives next to its component in
 * `src/components/panels/*` so the parent file stays a thin
 * controller. If you add a new control surface, prefer creating /
 * editing the relevant panel module over growing this sheet.
 */
const styles = StyleSheet.create({
  /* ── Layout shell ── */
  /*
   * Sprint 2026-07-08 — studio workspace surface tokens.
   *
   * `STUDIO_SURFACE` is a deliberately *warmer* charcoal than the
   * near-black `HOME.bg` (#0A0A0A) that the rest of the Gallery
   * theme uses. When a wide-landscape template (e.g. `Gallery
   * Spotlight Hall`, 1500×1043) letterboxes inside a portrait
   * phone viewport, the vertical slack above and below the small
   * Skia canvas would previously read as an unrendered "black
   * hole" — indistinguishable from the OS status bar or a broken
   * canvas. The lighter, warmer charcoal frames the canvas as
   * *deliberate application chrome* instead.
   *
   * `CANVAS_EDGE` is a soft warm-gold hairline drawn as an
   * inset border on `canvasWrap` so the room bytes have a
   * visible boundary against the letterbox surface. It reads as
   * a gallery-frame outline without competing with the
   * artwork's own frame.
   */
  root: { flex: 1, backgroundColor: "#1E1C1A" },
  flex: { flex: 1 },
  canvasZone: {
    // Sprint 2026-06-27-iii — explicit native-parity sizing.
    // `flex: 1` lets the zone claim every pixel the bottom sheet
    // doesn't need; `width: "100%"` guarantees the inner canvas
    // wrap measures a full-width rect via onLayout so the Skia
    // displayWidth memo computes against the true viewport width
    // (was occasionally collapsing on Android until the second
    // layout pass).
    flex: 1,
    width: "100%",
    paddingHorizontal: 0,
    paddingTop: 8,
    alignItems: "center",
    // Inherit the studio surface tint (matches `root`) so the
    // canvas wrap is embedded in a single continuous field even
    // when parent components force their own background.
    backgroundColor: "#1E1C1A",
  },
  // Sprint 2026-07-04 — hard cap the bottom sheet at 35 % of the
  // window height (was previously content-sized with no cap). The
  // canvas zone claims `flex: 1` above, so this cap ensures the
  // preview always gets ≥ 65 % of the viewport — the 70/30 split
  // the user asked for in image_5.png. The `maxHeight` itself is
  // applied inline in the JSX (see `sheet` render site) because
  // it derives from the responsive `useWindowDimensions()` hook
  // and can't live in a static `StyleSheet.create()` block.
  sheetSizing: {
    flexGrow: 0,
    flexShrink: 1,
    alignSelf: "stretch",
  },
  canvasWrap: {
    // Sprint 2026-06-27 — vertically centre the canvas inside its
    // wrap. The Skia canvas aspect-fits within `canvasArea`, so on
    // a portrait phone with a landscape template (e.g. Gallery
    // Spotlight Hall) the byWidth dimension caps the render and any
    // unavoidable letterbox slack splits evenly above and below the
    // artwork rather than pooling into a single dark void. The
    // bottom-sheet fix already reclaimed ~150 px back from the
    // sheet, so the canvas itself reads significantly larger.
    flex: 1,
    width: "100%",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 4,
    // Sprint 2026-06-22-v overlap fix — clip the Skia canvas to its
    // wrapper so a tall portrait template can never bleed under the
    // mini toolbar row.
    overflow: "hidden",
    // Sprint 2026-07-08 — subtle warm-gold hairline so the room
    // bytes have a visible edge against the letterbox surface.
    // A single 1 px inset border is chosen over a shadow because
    // `overflow: hidden` above would clip any outer shadow ring.
    // The alpha (~18 %) keeps the outline whisper-quiet so it
    // reads as a curated gallery-frame edge without competing
    // with the artwork's own moulding.
    borderWidth: 1,
    borderColor: "rgba(212, 175, 55, 0.18)",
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
  // ── Save pill (Designer Projects P1) ──
  // Compact secondary action — fades into the top bar so it never
  // competes with the template headline, but is one tap away to
  // bookmark the current workspace into the Projects tab.
  savePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 999,
    backgroundColor: "rgba(214, 180, 117, 0.12)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(214, 180, 117, 0.45)",
    marginLeft: "auto",
  },
  savePillTxt: {
    color: HOME.gold,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.6,
  },
  /* ── Error / loading boxes ── */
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
  /* ── Compact chip row on the top-bar (Sprint 2026-07-04) ──
     Fine-Tune + Add-Art moved here from the deleted `miniToolbar`
     band. Height caps at 28 px so they read as inline actions
     next to the headline, never as competing full-width buttons. */
  topChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: HOME.gold,
    backgroundColor: "rgba(212,175,55,0.08)",
    minHeight: 28,
  },
  topChipActive: {
    backgroundColor: HOME.gold,
    borderColor: HOME.gold,
  },
  topChipTxt: {
    color: HOME.gold,
    fontSize: 10.5,
    fontWeight: "700",
    letterSpacing: 0.5,
  },
  topChipTxtActive: { color: HOME.bg },
  topChipPrimary: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 999,
    backgroundColor: HOME.gold,
    minHeight: 28,
  },
  topChipPrimaryTxt: {
    color: HOME.bg,
    fontSize: 10.5,
    fontWeight: "800",
    letterSpacing: 0.6,
  },
  topChipDirtyDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: HOME.gold,
    marginLeft: 2,
  },

  /* ── Bottom Sheet container — flex column, NOT absolute (sprint 2026-06-22-vi)
   *
   * Sprint 2026-06-27-v — Android touch-routing hardening.
   * `zIndex` + `elevation: 20` puts the sheet (and therefore its
   * tab bar children) UNAMBIGUOUSLY on top of any sibling overlay
   * that might render with `position: absolute` and overflow into
   * the sheet's bounds (e.g. the FineTuneOverlay action bar at
   * `bottom: 10`). On native Android, sibling z-order without an
   * explicit `elevation` is undefined — declaring 20 here pins the
   * sheet above the default canvas-zone children (elevation 0). */
  sheet: {
    backgroundColor: HOME.bgElev,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderTopWidth: 1,
    borderTopColor: HOME.borderHairline,
    zIndex: 20,
    elevation: 20,
  },
  sheetHandleWrap: {
    // Sprint 2026-07-04 — was `paddingVertical: 8` (16px total).
    // Trimmed to 4/4 = 8px total so the sheet chrome contributes
    // less to the 35% budget, leaving more room for the actual
    // panel content ribbon.
    alignItems: "center",
    paddingVertical: 4,
  },
  sheetHandleBar: {
    width: 36,
    height: 3,
    borderRadius: 2,
    backgroundColor: "rgba(212,175,55,0.35)",
  },
  sheetTabBar: {
    flexDirection: "row",
    // Sprint 2026-07-04 — compressed padding + gap so the tab
    // strip (Frame, Mat, Scale, Caption, Export) sits inside a
    // ~40 px band instead of ~56 px. Combined with the smaller
    // icon + text below, the whole strip drops ≈ 16 px, which
    // flows back into the canvas zone up top.
    paddingHorizontal: 6,
    paddingBottom: 4,
    gap: 2,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: HOME.borderHairline,
    // Sprint 2026-06-27-v — Android touch-routing belt+braces.
    // Explicit `zIndex: 99 + elevation: 99` keeps the tab row
    // unambiguously above ALL siblings inside the sheet, even
    // future panel content that might use absolute positioning.
    // Combined with `pointerEvents: 'auto'` this guarantees taps
    // on Frame / Mat / Scale / Caption / Export reach the
    // TouchableOpacity handlers on every supported platform.
    zIndex: 99,
    elevation: 99,
    pointerEvents: "auto",
  },
  sheetTab: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    // Sprint 2026-07-04 — was 6/2 (14 px tap height). Now 4/2
    // for a leaner ~30 px total tab height. Still comfortably
    // above the 44×44 accessibility minimum thanks to the tab
    // stretching flex:1 across the row and the parent tap
    // target extending into the sheet handle.
    paddingVertical: 4,
    paddingHorizontal: 2,
    borderRadius: 6,
    gap: 1,
  },
  sheetTabActive: {
    backgroundColor: "rgba(212,175,55,0.12)",
  },
  sheetTabTxt: {
    color: HOME.inkSoft,
    // Sprint 2026-07-04 — was 10 px. Bumped down to 9 px to match
    // the tightened compact layout without sacrificing legibility
    // (still above the 8-pt mobile minimum).
    fontSize: 9,
    fontWeight: "700",
    letterSpacing: 0.5,
  },
  sheetTabTxtActive: { color: HOME.gold },
  sheetBody: {
    flex: 1,
  },
  sheetBodyContent: {
    // Sprint 2026-07-04 — tightened horizontal + vertical padding
    // so the ribbon of frame / mat / scale chips uses as much of
    // the 35 % sheet cap as possible for actual swatch content
    // rather than dead margin.
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 14,
    gap: 8,
  },

  /* ── Empty-state toast ── */
  // Sprint 2026-06-29 — sits above the bottom sheet, centred, with
  // a subtle pill design that matches the gallery gold accent. The
  // overlay is non-blocking (box-none) so the rest of the canvas
  // and bottom sheet remain interactive while the toast is shown.
  toastOverlay: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 88,
    alignItems: "center",
    paddingHorizontal: 24,
    zIndex: 20,
  },
  toastPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "rgba(20, 20, 22, 0.96)",
    borderColor: HOME.borderHairline,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 999,
    maxWidth: 360,
    boxShadow: "0 8px 24px rgba(0,0,0,0.45)",
  },
  toastTxt: {
    color: HOME.ink,
    fontSize: 13,
    fontWeight: "500",
    flexShrink: 1,
  },
  // ── Scale panel load gate (sprint 2026-07-02) ──
  // Replaces the ScalePanel body until the room-asset texture has
  // been prefetched. Sized to match the panel's natural footprint
  // (~120px tall) so switching to Scale doesn't collapse the sheet
  // vertically once the image resolves.
  scaleLoadingBox: {
    minHeight: 120,
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    paddingVertical: 24,
  },
  scaleLoadingTxt: {
    color: HOME.inkMuted,
    fontSize: 12,
    fontWeight: "500",
    letterSpacing: 0.4,
  },
  // ── Locked-panel card (sprint 2026-07-08) ──
  //   Shown in place of ScalePanel or FramePanel when the current
  //   template ships with a baked-in photographed frame
  //   (`hasBakedFrame` flag). Communicates *why* the control is
  //   locked so the user doesn't think the app is broken. Same
  //   footprint as the loading box above so tab-switching doesn't
  //   visually collapse the bottom sheet.
  lockedPanel: {
    minHeight: 120,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 20,
    paddingHorizontal: 24,
  },
  lockedPanelTitle: {
    color: HOME.gold,
    fontSize: 13,
    fontWeight: "700",
    letterSpacing: 0.5,
    marginTop: 4,
    textAlign: "center",
  },
  lockedPanelBody: {
    color: HOME.inkMuted,
    fontSize: 11,
    fontWeight: "500",
    letterSpacing: 0.3,
    lineHeight: 15,
    textAlign: "center",
    maxWidth: 340,
  },
  // ── Canvas load overlay (sprint 2026-07-02) ──
  // Sits ON TOP of the (possibly not-yet-ready) Skia canvas so the
  // user sees a warm loading affordance instead of a black void
  // while `resolveImageUrl` + `toCanvasSafeUrl` prepare the room
  // asset. pointerEvents:'none' lets the underlying canvas still
  // measure via onLayout so `canvasArea` populates. Absolute so
  // the canvas's own aspect-fit layout isn't disturbed.
  canvasLoadingOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    backgroundColor: "rgba(20,20,22,0.65)",
    zIndex: 10,
    borderRadius: 6,
  },
  canvasLoadingTxt: {
    color: HOME.inkMuted,
    fontSize: 12,
    fontWeight: "500",
    letterSpacing: 0.4,
  },
});

