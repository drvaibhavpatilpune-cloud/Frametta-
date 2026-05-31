import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Dimensions,
  Alert,
  Animated,
  InteractionManager,
  Share,
  ScrollView,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import * as MediaLibrary from "expo-media-library";
import * as Sharing from "expo-sharing";
import { Ionicons } from "@expo/vector-icons";
import ViewShot, { captureRef } from "react-native-view-shot";
import * as ImageManipulator from "expo-image-manipulator";

import { Colors, Fonts } from "@/src/lib/theme";
import { exportBus, type ExportSnapshot } from "@/src/lib/exportBus";
import {
  DEFAULT_EXPORT_PRESET_ID,
  getExportPreset,
  getCanvasComposition,
  SHARE_ASPECT_DIMS,
  DEFAULT_SHARE_ASPECT,
  type ShareAspect,
  type ExportPresetId,
} from "@/src/lib/exportPresets";
import ShareAspectPill from "@/src/components/export/ShareAspectPill";
import PresentationFormatPill from "@/src/components/export/PresentationFormatPill";
import {
  DEFAULT_PRESENTATION_FORMAT,
  type PresentationFormat,
} from "@/src/lib/diptychLayout";
import ExportHeader from "@/src/components/export/ExportHeader";
import ExportModeDock from "@/src/components/export/ExportModeDock";
import CollectorCardToggle from "@/src/components/export/CollectorCardToggle";
import SaveProjectAffordance from "@/src/components/export/SaveProjectAffordance";
import ExportActionRow from "@/src/components/export/ExportActionRow";
import ExportPreviewStage from "@/src/components/export/ExportPreviewStage";
import OffScreenExportStage from "@/src/components/export/OffScreenExportStage";
import BusyOverlay from "@/src/components/export/BusyOverlay";
import MetadataSheet from "@/src/components/export/MetadataSheet";
// PREMIUM INTERIORS V2 — curated 4-environment visualization. Only
// affects the on-screen preview; the off-screen export pipeline
// stays untouched (the room is a transient preview, not part of the
// exported / shared image).
import InteriorPreview from "@/src/components/interior/InteriorPreview";
import FullScreenInteriorPreview from "@/src/components/interior/FullScreenInteriorPreview";
import FullScreenFramePreview from "@/src/components/preview/FullScreenFramePreview";
import ExportSurfaceToggle, {
  type ExportSurface,
} from "@/src/components/export/ExportSurfaceToggle";
import InteriorPicker from "@/src/components/interior/InteriorPicker";
import {
  DEFAULT_INTERIOR_ENVIRONMENT_ID,
  findInteriorEnvironment,
} from "@/src/lib/interiorEnvironments";
import {
  DEFAULT_PLACARD_METADATA,
  hasAnyPlacardMetadata,
  loadPlacardMetadata,
  savePlacardMetadata,
  normalizePlacardMetadata,
  inheritSharedDiptychFields,
  formatShareCaption,
  type PlacardMetadata,
} from "@/src/lib/placardMetadata";
import { api } from "@/src/lib/api";

const { width: SCREEN_W, height: SCREEN_H } = Dimensions.get("window");

/**
 * ExportScreen — the export composition surface.
 *
 * Modular post-refactor structure:
 *   • ExportHeader            — top chrome (close + title + HD badge)
 *   • ExportPreviewStage      — on-screen canvas (After/Before compare)
 *   • OffScreenExportStage    — hi-res replica captured by Share/Save
 *   • BusyOverlay             — cinematic busy fade during capture
 *   • ExportModeDock          — 4-preset presentation selector
 *   • ShareAspectPill         — SQUARE / PORTRAIT / LANDSCAPE toggle
 *   • CollectorCardToggle     — gallery-placard inclusion (alters export)
 *   • ExportActionRow         — Share + Save TO PHOTOS CTAs
 *
 * This file now owns ONLY the state machine + capture pipeline + layout
 * orchestration. Every visual leaf is a memo'd component in
 * /app/frontend/src/components/export/. Goals:
 *   1. Smaller surface area → easier debugging + faster iteration.
 *   2. Render isolation → each leaf re-renders only when ITS props change,
 *      not when sibling state mutates.
 *   3. Performance-friendly by design → memoization stays at the leaf,
 *      not bottlenecked in a single 1000+-line file.
 *   4. F4 OPTIMIZATION INVARIANTS PRESERVED — the eager-warmup of the
 *      off-screen tree + the exportSettledRef capture-path branching
 *      remain UNTOUCHED. This refactor is invisible to the user.
 *
 * Export rendering is decoupled from device pixel ratio: the off-screen
 * replica renders at the active share-aspect's logical points (1080² /
 * 1080×1350 / 1620×850), and iOS / Android automatically capture it at
 * native DPR (typically @3×). We never multiply the view by a DPR —
 * that was the iOS drawViewHierarchyInRect crash root cause (see RCA).
 */
export default function ExportScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [presetId, setPresetId] = useState<ExportPresetId>(DEFAULT_EXPORT_PRESET_ID);
  const [saving, setSaving] = useState(false);
  const [sharing, setSharing] = useState(false);
  // PREMIUM INTERIORS V2 — Phase 1 transient preview state. The user
  // toggles VIEW IN SPACES on/off in the dock; this controls whether
  // the on-screen preview shows the framed art on a curated interior
  // backplate or the standard ExportPreviewStage. The off-screen
  // export replica (which generates the shared image) is unaffected
  // — the interior visualization is a transient preview only and
  // never persists with the project per the agreed UX contract.
  const [inSpacesMode, setInSpacesMode] = useState<boolean>(false);
  const [activeInteriorId, setActiveInteriorId] = useState<string>(
    DEFAULT_INTERIOR_ENVIRONMENT_ID,
  );
  // PREVIEW-SHARE CONSISTENCY (Option 1 approved).
  // `exportSurface` controls WHAT gets captured when the user taps
  // SHARE or SAVE. It defaults to "frame" but auto-follows the
  // VIEW IN SPACES toggle (sync below in a useEffect): turning VIS
  // ON flips the default to "spaces" so the user shares what they
  // see; turning VIS OFF flips it back. The pill in the bottom dock
  // is the source of truth — the active mode is always visible and
  // a single tap overrides the default. No silent mode changes.
  const [exportSurface, setExportSurface] = useState<ExportSurface>("frame");
  // INTERIOR FAILURE-REVIEW REMEDIATION — full-screen preview modal
  // toggle. Lets the user judge the interior composite in isolation
  // (no export controls, no dock, no picker, no chrome) so realism
  // can be evaluated without surrounding UI clutter on a phone.
  const [previewOpen, setPreviewOpen] = useState(false);
  // EXPORT EXPERIENCE REWORK — sister modal for Frame Only mode.
  // Shows just the framed artwork on a clean preset background, so
  // the user can evaluate frame realism, scale, and crop without
  // dock chrome. Per the user's brief, swipe-between-modes is NOT
  // built; each modal is opened from its corresponding affordance.
  const [framePreviewOpen, setFramePreviewOpen] = useState(false);
  // ViewShot wrapping the on-screen InteriorPreview so we can capture
  // it when `exportSurface === "spaces"`. Lives alongside the existing
  // off-screen frame-only export ref (`exportShotRef`).
  const inSpacesShotRef = useRef<ViewShot>(null);
  // Phase E2 — BEFORE/AFTER preview comparison. `comparing` flips the
  // canvas to render the user's original (unframed) photo in place of
  // the framed presentation. This affects ONLY the on-screen preview;
  // the off-screen ExportCanvas always renders the framed "After"
  // composition, so saved/shared files are unchanged regardless of
  // which side the user is currently inspecting.
  const [comparing, setComparing] = useState(false);
  const compareFade = useRef(new Animated.Value(0)).current; // 0=After, 1=Before
  // Phase E3 — COLLECTOR CARD. When enabled the export composition
  // reserves a strip below the artwork for a gallery-placard with the
  // frame archetype, material, and print size. UNLIKE the Before/After
  // toggle, this DOES alter the exported file.
  const [collectorCard, setCollectorCard] = useState(false);
  // F3 P0-3 — SHARE-ASPECT toggle. Three canvas geometries one per
  // social target family: square (universal-safe), portrait (default
  // — IG / WhatsApp / iMessage), landscape (Twitter / FB link card).
  const [shareAspect, setShareAspect] = useState<ShareAspect>(DEFAULT_SHARE_ASPECT);
  // Phase I-1 Diptych Foundation — top-level presentation format. Single
  // (default) renders one framed piece; Diptych renders two MIRRORED
  // pieces in an exhibition pairing. Mirror-first MVP — the second
  // piece carries the same artwork, frame, mat, size, preset, share
  // aspect, and collector card as the first. Per-piece independent
  // selection ships in a follow-up phase.
  //
  // P2 RE-OPEN STATE — when the user is re-opening a saved project,
  // the editor forwards the persisted presentationFormat through the
  // exportBus snapshot. We seed our initial state from it (read once
  // synchronously here so the very first render is correct — no flash
  // of "single" on a re-opened diptych project).
  const [presentationFormat, setPresentationFormat] = useState<PresentationFormat>(
    () => {
      const snap = exportBus.read();
      return snap?.presentationFormat ?? DEFAULT_PRESENTATION_FORMAT;
    },
  );
  // P1 — Optional Editorial Metadata. In-memory per session. The
  // placard renders its existing 3-line layout when this is all-blank
  // (default state) so the no-metadata experience is byte-identical to
  // the previous build. metadataSheetOpen drives the modal sheet.
  const [metadata, setMetadata] = useState<PlacardMetadata>(DEFAULT_PLACARD_METADATA);
  // P1 Phase 3 — Right-piece metadata for diptych projects. Only edited
  // through the LEFT/RIGHT tabs in MetadataSheet when presentationFormat
  // is "diptych". For "single" projects this stays empty and is not sent.
  const [rightMetadata, setRightMetadata] = useState<PlacardMetadata>(DEFAULT_PLACARD_METADATA);
  const [metadataSheetOpen, setMetadataSheetOpen] = useState(false);
  const hasMetadata = useMemo(() => hasAnyPlacardMetadata(metadata), [metadata]);

  // P1 Phase 2 — Per-project metadata persistence with explicit save.
  //
  // Project lifecycle: the user is NEVER auto-promoted into a saved
  // project. A small "SAVE PROJECT" affordance appears in the export
  // dock only when editorial metadata is present AND the current
  // session has no projectId — tapping it explicitly creates the
  // project on the backend and switches the metadata save path from
  // local AsyncStorage to authenticated PATCH calls.
  //
  // Hydration priority (one-shot on mount):
  //   1. If exportBus snapshot has projectId → fetch project, hydrate
  //      from project.placardMetadata (the source of truth).
  //   2. Else fall back to AsyncStorage "last used" slot so the user
  //      doesn't lose their work-in-progress between sessions.
  //
  // After hydration, every metadata edit:
  //   • If projectId set → PATCH /api/projects/{id}.
  //   • Else            → save to local "last used" slot.
  //
  // When the user taps "Save Project" we capture the returned project id
  // and switch into the backend-persistence regime for subsequent edits.
  const [projectId, setProjectId] = useState<string | undefined>(undefined);
  const [savingProject, setSavingProject] = useState(false);
  // P1 Phase 4 — trust-building failure state. When createProject
  // throws (offline, server error, etc.), we keep the metadata in
  // local AsyncStorage AND surface a calm retry caption inside the
  // affordance. Resets to false the moment the user taps retry.
  const [saveProjectErrored, setSaveProjectErrored] = useState(false);

  // P1 Phase 4 — share-with-caption toggle. Defaults to true so the
  // first-time share is editorial by default; the user can flip it off
  // per-share if they want a clean image-only handoff. State lives only
  // on the export screen — every export session re-decides.
  const [includeShareCaption, setIncludeShareCaption] = useState(true);
  const metadataHydratedRef = useRef(false);
  useEffect(() => {
    if (metadataHydratedRef.current) return;
    metadataHydratedRef.current = true;
    let cancelled = false;
    (async () => {
      // The exportBus snapshot is set by the editor BEFORE navigating
      // here. Read it once at mount-time to learn whether we're working
      // with a saved project or a fresh session.
      const snap = exportBus.read();
      const initialProjectId = snap?.projectId;
      if (initialProjectId) {
        setProjectId(initialProjectId);
        try {
          const project = await api.getProject(initialProjectId);
          if (cancelled) return;
          if (project?.placardMetadata) {
            setMetadata(
              normalizePlacardMetadata(project.placardMetadata as PlacardMetadata),
            );
          }
          // P1 Phase 3 — also hydrate the right piece if persisted.
          if (project?.rightPieceMetadata) {
            setRightMetadata(
              normalizePlacardMetadata(project.rightPieceMetadata as PlacardMetadata),
            );
          }
          // P2 RE-OPEN STATE — defensive: if the bus snapshot didn't
          // carry presentationFormat (e.g. arriving here from an older
          // editor path), trust the backend record as source of truth.
          if (
            project?.presentationFormat === "diptych" ||
            project?.presentationFormat === "single"
          ) {
            setPresentationFormat(project.presentationFormat);
          }
          // PHASE B — EXPORT ENVIRONMENT RESTORE. Hydrate the three
          // presentation-environment fields the user saved with so
          // re-opening the project lands them back in the same export
          // setup. Legacy projects (created before this shipped) omit
          // these fields → we leave the local defaults intact, which
          // matches the spec's "gallery-white / portrait / disabled"
          // fallback contract. Each field is validated against its
          // discrete value set so a corrupted/foreign value can never
          // crash the screen.
          const VALID_PRESETS: ExportPresetId[] = [
            "gallery-white",
            "warm-paper",
            "charcoal-studio",
            "collector-neutral",
          ];
          if (
            typeof project?.exportPresetId === "string" &&
            VALID_PRESETS.includes(project.exportPresetId as ExportPresetId)
          ) {
            setPresetId(project.exportPresetId as ExportPresetId);
          }
          const VALID_ASPECTS: ShareAspect[] = ["square", "portrait", "landscape"];
          if (
            typeof project?.shareAspect === "string" &&
            VALID_ASPECTS.includes(project.shareAspect as ShareAspect)
          ) {
            setShareAspect(project.shareAspect as ShareAspect);
          }
          if (typeof project?.collectorCardEnabled === "boolean") {
            setCollectorCard(project.collectorCardEnabled);
          }
          if (project?.placardMetadata || project?.rightPieceMetadata) return;
        } catch {
          // Network failure — fall through to local hydration so the
          // user still has SOMETHING pre-filled.
        }
      }
      // Fresh session OR project had no metadata yet — use local slot.
      const loaded = await loadPlacardMetadata();
      if (cancelled) return;
      if (hasAnyPlacardMetadata(loaded)) setMetadata(loaded);
    })();
    return () => { cancelled = true; };
  }, []);

  // P1 Phase 3 — Smart inheritance for diptych first-entry. When the
  // user toggles into diptych mode and the right piece is still empty
  // BUT the left piece has any editorial fields, auto-seed the right
  // with ONLY the shared museum-pairing fields (artist, exhibition,
  // collection, archival reference). Title/year/edition stay blank so
  // each piece carries its own distinguishing identity — the museum
  // convention for catalogued pairs. Idempotent: re-firing after the
  // user has customized the right is a no-op (the "still empty" guard
  // ensures we never overwrite intentional edits).
  useEffect(() => {
    if (presentationFormat !== "diptych") return;
    if (hasAnyPlacardMetadata(rightMetadata)) return;
    if (!hasAnyPlacardMetadata(metadata)) return;
    const seeded = inheritSharedDiptychFields(metadata);
    if (hasAnyPlacardMetadata(seeded)) {
      setRightMetadata(seeded);
    }
  }, [presentationFormat, metadata, rightMetadata]);

  // PREVIEW-SHARE CONSISTENCY — auto-default the export surface to
  // match the on-screen mode. Rules (Option 1 approved):
  //   • VIEW IN SPACES toggled ON  → default export surface = SPACES
  //   • VIEW IN SPACES toggled OFF → default export surface = FRAME
  // The pill in the bottom dock is the source of truth; the user can
  // always override with one tap. We sync only on the *transition*
  // of `inSpacesMode` so a deliberate manual override is never
  // silently undone (e.g. user turns VIS on, picks IN SPACES, then
  // taps FRAME ONLY — they remain on FRAME ONLY until they re-toggle
  // VIS off and on again).
  useEffect(() => {
    setExportSurface(inSpacesMode ? "spaces" : "frame");
  }, [inSpacesMode]);

  const shareDims = SHARE_ASPECT_DIMS[shareAspect];
  const canvasAspect = shareDims.h / shareDims.w;
  const shotRef = useRef<ViewShot>(null);
  const exportShotRef = useRef<ViewShot>(null);

  // ─── DEV REFRESH HOOK ───────────────────────────────────────────────
  // Lets Playwright verification harnesses + in-browser console seeding
  // populate the export bus and force a snapshot re-read without a full
  // page reload (which would reset the module-level _snapshot). No-op
  // in production — nothing in shipping code calls this.
  const [seedTick, setSeedTick] = useState(0);
  // F4 perf — eager-mount flag for the off-screen replica. See the long
  // comment block on the warmup useEffect below for the full rationale.
  const [exportMounted, setExportMounted] = useState(false);
  // F4 perf — tracks whether the warmed off-screen tree has at least
  // one settled paint frame for the CURRENT prop set. captureExport
  // uses this to decide whether to wait for a RAF or fire immediately.
  const exportSettledRef = useRef(false);
  useEffect(() => {
    if (typeof window === "undefined") return;
    (window as any).__exportRefresh = () => setSeedTick((t) => t + 1);
    return () => { delete (window as any).__exportRefresh; };
  }, []);

  // F4 perf — EAGER OFF-SCREEN MOUNT.
  //
  // Mount the 1080-pt off-screen export tree on idle once a snapshot
  // is available. By the time the user taps Share/Save the tree is
  // already laid out, the wood-grain texture is decoded, and any
  // Reanimated transitions have settled. Capture becomes a near-
  // instantaneous snapshot of a static tree.
  //
  // InteractionManager.runAfterInteractions defers the mount until the
  // navigation-arrival animation has completed, so the warmup itself
  // never hitches the screen transition into export.
  const snapshotReady = exportBus.read() != null;
  useEffect(() => {
    if (!snapshotReady) return;
    const handle = InteractionManager.runAfterInteractions(() => {
      setExportMounted(true);
      // The tree just mounted — give it a couple of paint frames
      // before flagging it as "settled" so the FIRST capture still
      // waits a single RAF if the user is exceptionally fast.
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          exportSettledRef.current = true;
        });
      });
    });
    return () => {
      // @ts-ignore — runAfterInteractions returns a Cancellable
      if (handle && typeof handle.cancel === "function") handle.cancel();
    };
  }, [snapshotReady]);

  const snapshot = useMemo<ExportSnapshot | null>(
    () => exportBus.read(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [seedTick],
  );

  const preset = useMemo(() => getExportPreset(presetId), [presetId]);

  // F4 perf — when any prop that affects the off-screen tree's layout
  // changes, mark it as un-settled so the next captureExport call
  // waits a single paint frame before snapshotting. Without this,
  // mode-switch → immediate Share would capture a stale tree.
  useEffect(() => {
    exportSettledRef.current = false;
    const r1 = requestAnimationFrame(() => {
      const r2 = requestAnimationFrame(() => {
        exportSettledRef.current = true;
      });
      // Cleanup of nested handle is intentionally fire-and-forget —
      // it resolves on the next paint regardless of parent unmount.
      void r2;
    });
    return () => cancelAnimationFrame(r1);
  }, [presetId, shareAspect, collectorCard, presentationFormat, metadata, rightMetadata]);

  // Hooks that depend on the snapshot must run BEFORE the early return
  // (Rules of Hooks). When snapshot is null we feed safe placeholder
  // inputs so the memos still execute and we keep a stable hook count.
  //
  // ─── ARTWORK ASPECT — Phase E8 fix ──────────────────────────────────
  // CRITICAL: the artwork's bounding box uses the PHOTO's aspect ratio,
  // NOT the print-size aspect. Earlier builds used the print aspect
  // (size.width / size.height), which made the frame opening a different
  // shape than the photo and forced FramedPhoto to cover-crop the photo
  // — the left side of the artwork was being silently chopped off in
  // shared exports. The print size's `label` ("8 × 10 in") remains shown
  // on the inventory card for reference, but no longer dictates the
  // artwork's bounding shape.
  const artworkAspect = snapshot && snapshot.photoAspect && snapshot.photoAspect > 0
    ? snapshot.photoAspect
    : 1;
  const sizeAspect = artworkAspect;
  const profileDepth = snapshot
    ? ((snapshot.frame as any).profileDepth as
        | "slim"
        | "medium"
        | "gallery"
        | undefined)
    : undefined;

  // Canvas footprint — locked to the ACTIVE SHARE ASPECT. We measure
  // the canvasFlex region via onLayout and fit an aspect-matched box
  // inside it (width-bound on tablets, height-bound on most phones).
  const [canvasFlex, setCanvasFlex] = useState({ w: SCREEN_W, h: Math.round(SCREEN_H * 0.45) });
  const { w: canvasW, h: canvasH } = useMemo(() => {
    const targetAspect = canvasAspect;
    let h = canvasFlex.h;
    let w = h / targetAspect;
    if (w > canvasFlex.w) {
      w = canvasFlex.w;
      h = w * targetAspect;
    }
    return { w: Math.round(w), h: Math.round(h) };
  }, [canvasFlex.w, canvasFlex.h, canvasAspect]);

  // Smart composition for the on-screen PREVIEW only — preview keeps
  // its spacious gallery feel. Export composition is calculated inside
  // ExportCanvas at render time from getExportComposition(). The two
  // pipelines are intentionally decoupled.
  const composition = useMemo(
    () =>
      getCanvasComposition({
        preset,
        canvasW,
        canvasH,
        sizeAspect,
        profileDepth,
        scale: 1,
        withCollectorCard: collectorCard,
      }),
    [preset, canvasW, canvasH, sizeAspect, profileDepth, collectorCard],
  );

  if (!snapshot) {
    return (
      <View style={[styles.root, styles.center]}>
        <Text style={[styles.fallbackTxt, { color: Colors.textPrimary }]}>
          Nothing to export.
        </Text>
        <TouchableOpacity onPress={() => router.back()} style={{ marginTop: 16 }}>
          <Text
            style={{
              color: Colors.accent,
              fontFamily: Fonts.bodyMedium,
              letterSpacing: 2,
            }}
          >
            CLOSE
          </Text>
        </TouchableOpacity>
      </View>
    );
  }

  const { photoUri, photoAspect, frame, size, matColor, matWidth, frameWidth } = snapshot;

  const close = () => {
    exportBus.clear();
    router.back();
  };

  /**
   * Phase E2 — toggle between the framed "After" composition and the
   * original "Before" photo in the preview canvas. Uses an opacity
   * crossfade (no layout shift). Toggle does NOT mutate the export
   * pipeline — saved/shared output is always the framed presentation.
   */
  const toggleCompare = () => {
    Haptics.selectionAsync().catch(() => {});
    const next = !comparing;
    setComparing(next);
    Animated.timing(compareFade, {
      toValue: next ? 1 : 0,
      duration: 280,
      useNativeDriver: true,
    }).start();
  };

  /**
   * EXPORT-EDGE SAFETY TRIM — post-capture inward crop.
   *
   * Bug observed on real device (Editor/Preview look correct; once
   * exported and re-shared through WhatsApp, a thin light border —
   * the chrome/wall colour — appears near the artwork edge, most
   * visibly along the lower edge).
   *
   * Root cause: native `captureRef` snapshots a View tree at the
   * device's display DPR. When the frame/photo node's edge lands at a
   * fractional pixel, the rasteriser blends a sub-pixel slice with
   * the surrounding chrome. JPEG chroma sub-sampling in WhatsApp's
   * recompression amplifies those few mis-coloured edge pixels into a
   * readable border.
   *
   * Fix: after captureRef, inset-crop the returned PNG by a small
   * fixed margin (3 px per side) before saving / sharing. Anti-
   * aliased sub-pixel rows live in the outermost 1–2 px; 3 px is the
   * smallest defensible safety value while still hiding the
   * artifact. We use `format: PNG, compress: 1` to preserve the
   * lossless capture quality through the trim step — the next
   * compression event happens downstream (Photos / WhatsApp), not
   * here.
   *
   * Applied to BOTH capture paths (FRAME ONLY and IN SPACES) — the
   * artifact is a function of the captureRef rasteriser, not the
   * surface being captured.
   */
  const EDGE_OVERSCAN_PX = 3;
  const applyEdgeOverscanTrim = async (
    uri: string,
    label: "frame-only" | "in-spaces",
  ): Promise<string> => {
    try {
      // First pass: a no-op manipulate gets us the canonical width/
      // height (ImageManipulator returns dimensions for every result).
      // We then crop in a second pass once dimensions are known.
      const probe = await ImageManipulator.manipulateAsync(uri, [], {
        format: ImageManipulator.SaveFormat.PNG,
        compress: 1,
      });
      const W = probe.width;
      const H = probe.height;
      const m = EDGE_OVERSCAN_PX;
      // Defensive — if the image is somehow smaller than the trim,
      // skip the crop entirely rather than producing a broken result.
      if (W <= m * 2 + 1 || H <= m * 2 + 1) {
        console.warn(
          `[export] overscan-trim skipped — captured image too small ` +
            `(${W}×${H}) for ${m}px inset`,
        );
        return uri;
      }
      const trimmed = await ImageManipulator.manipulateAsync(
        probe.uri,
        [
          {
            crop: {
              originX: m,
              originY: m,
              width: W - m * 2,
              height: H - m * 2,
            },
          },
        ],
        {
          format: ImageManipulator.SaveFormat.PNG,
          compress: 1,
        },
      );
      console.log(
        `[export] overscan-trim ${label} — ${W}×${H} → ${trimmed.width}×${trimmed.height} ` +
          `(${m}px inset all sides)`,
      );
      return trimmed.uri;
    } catch (err) {
      // Trim must never break export — fall back to the un-trimmed
      // capture if manipulation fails for any reason.
      console.warn("[export] overscan-trim failed, returning raw capture:", err);
      return uri;
    }
  };

  /**
   * Capture the off-screen export composition.
   *
   * F4 perf — capture path branches on `exportSettledRef`:
   *   • Settled (common case — user paused on this preset for > 2
   *     frames): skip mount, skip RAFs, fire captureRef immediately.
   *     Total setup time ≈ 0–8 ms.
   *   • Not settled (cold path — user tapped Export immediately after
   *     swiping a preset chip): wait a single RAF for the layout
   *     commit, then capture. Total setup ≈ 16 ms.
   *   • Not mounted (cold-cold path — user tapped before the post-
   *     navigation idle warmup completed; rare): full mount + 2-RAF
   *     wait. Total setup ≈ 32 ms.
   */
  const captureExport = async (): Promise<string> => {
    // PREVIEW-SHARE CONSISTENCY — when the user has selected
    // "IN SPACES" as the export surface, capture the on-screen
    // interior composite instead of the off-screen frame-only
    // export. This guarantees the user shares EXACTLY what they
    // see. Falls back to the frame-only path if the in-spaces node
    // is not currently mounted (defensive — the toggle pill
    // disables IN SPACES when VIEW IN SPACES has never been
    // opened, but a race during the very first toggle is possible).
    if (exportSurface === "spaces" && inSpacesShotRef.current) {
      console.log("[export] captureExport — in-spaces branch");
      const tStart = Date.now();
      // COLOR-CONSISTENCY FIX — wait two animation frames before the
      // captureRef fires so that:
      //   1. expo-image has fully decoded both the backplate and the
      //      user's photo into their final pixel state (no mid-decode
      //      alpha-blend that would mix wall chroma into the photo);
      //   2. any pending layout commit (e.g. user just toggled VIS
      //      seconds ago and is hitting Share immediately) has
      //      flushed to the rendered tree.
      // Without this guarantee, the snapshot can be taken while the
      // photo is still mid-fade, causing the exported colors to
      // appear cooler than the preview (the wall behind is cream,
      // partial-alpha photo blends warm into cool → cool reading).
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
      const uri = await captureRef(inSpacesShotRef, {
        format: "png",
        quality: 1,
      });
      const tTotal = Date.now() - tStart;
      console.log(
        `[export] in-spaces captureRef=${tTotal}ms — uri:`,
        uri,
      );
      if (!uri || typeof uri !== "string") {
        throw new Error("in-spaces captureRef returned invalid URI");
      }
      // EDGE OVERSCAN TRIM — strip the outermost 3 px on all sides
      // so sub-pixel anti-aliasing artifacts can't bleed through
      // downstream JPEG recompression (e.g. WhatsApp).
      const trimmed = await applyEdgeOverscanTrim(uri, "in-spaces");
      return trimmed;
    }

    console.log("[export] captureExport start — preset:", preset.id);
    const tStart = Date.now();

    let pathTaken: "warm" | "warming" | "cold" = "warm";
    if (!exportMounted) {
      pathTaken = "cold";
      setExportMounted(true);
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
    } else if (!exportSettledRef.current) {
      pathTaken = "warming";
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    }
    exportSettledRef.current = true;
    const tSetup = Date.now() - tStart;

    if (!exportShotRef.current) {
      throw new Error("export capture node not mounted");
    }
    let uri: string;
    const tCaptureStart = Date.now();
    try {
      uri = await captureRef(exportShotRef, { format: "png", quality: 1 });
      const tCapture = Date.now() - tCaptureStart;
      const tTotal = Date.now() - tStart;
      console.log(
        `[export] F4 timing — total=${tTotal}ms  ` +
        `setup=${tSetup}ms (path=${pathTaken})  ` +
        `captureRef=${tCapture}ms  ` +
        `(native DPR) — uri:`,
        uri,
      );
    } catch (nativeErr) {
      console.warn("[export] native-DPR capture failed, forcing share-aspect dims:", nativeErr);
      uri = await captureRef(exportShotRef, {
        format: "png",
        quality: 1,
        width: shareDims.w,
        height: shareDims.h,
      });
      const tCapture = Date.now() - tCaptureStart;
      const tTotal = Date.now() - tStart;
      console.log(
        `[export] F4 timing — total=${tTotal}ms  ` +
        `setup=${tSetup}ms (path=${pathTaken})  ` +
        `captureRef=${tCapture}ms  ` +
        `(forced ${shareDims.w}×${shareDims.h}) — uri:`,
        uri,
      );
    }
    if (!uri || typeof uri !== "string") {
      throw new Error("captureRef returned invalid URI");
    }
    // EDGE OVERSCAN TRIM — see helper docstring. Applied to the
    // off-screen FRAME ONLY capture path as well as IN SPACES,
    // because the sub-pixel artifact is a function of the
    // rasteriser, not the surface.
    const trimmed = await applyEdgeOverscanTrim(uri, "frame-only");
    // Leaving the off-screen tree mounted between captures is the
    // entire point of the warmup optimization. It's torn down on
    // screen unmount.
    return trimmed;
  };

  const saveToPhotos = async () => {
    if (saving) return;
    setSaving(true);
    console.log("[export] saveToPhotos invoked");
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    try {
      const perm = await MediaLibrary.requestPermissionsAsync();
      console.log("[export] media perm:", perm.status, "granted:", perm.granted);
      if (!perm.granted) {
        Alert.alert("Permission Needed", "Allow media library access to save the image.");
        return;
      }
      const uri = await captureExport();
      console.log("[export] saving uri to library:", uri);
      const asset = await MediaLibrary.saveToLibraryAsync(uri);
      console.log("[export] saveToLibraryAsync result:", asset);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      Alert.alert("Saved", "Your composition is in your photo library.");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error("[export] saveToPhotos failed:", msg, err);
      Alert.alert("Export failed", msg || "Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const share = async () => {
    if (sharing) return;
    setSharing(true);
    console.log("[export] share invoked");
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    try {
      const uri = await captureExport();

      // P1 Phase 4 — when the user has metadata AND chose to include
      // the caption, build the editorial accompanying text and use the
      // native React Native Share API (which supports both `url` and
      // `message` together — iOS passes both to the share sheet,
      // Android passes whichever the receiving app accepts). When the
      // toggle is off OR no metadata exists, fall back to the legacy
      // expo-sharing flow which is image-only.
      const caption =
        includeShareCaption && hasMetadata
          ? formatShareCaption(
              metadata,
              { name: frame.name, material: (frame as any).material },
              {
                label: size.label,
                width: size.width,
                height: size.height,
                unit: (size as any).unit,
              },
            )
          : "";

      if (caption) {
        console.log("[export] sharing with editorial caption");
        await Share.share(
          {
            url: uri,
            message: caption,
            title: metadata.title ?? `${frame.name} · ${size.label}`,
          },
          { dialogTitle: metadata.title ?? `${frame.name} · ${size.label}` },
        );
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      } else {
        const available = await Sharing.isAvailableAsync();
        console.log("[export] Sharing.isAvailableAsync:", available);
        if (!available) {
          Alert.alert("Share unavailable", "Sharing isn't available on this device. Try Save to Photos.");
          return;
        }
        console.log("[export] invoking shareAsync with uri:", uri);
        await Sharing.shareAsync(uri, {
          mimeType: "image/png",
          dialogTitle: `${frame.name} · ${size.label}`,
        });
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
      console.log("[export] share flow resolved");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes("cancel") || msg.toLowerCase().includes("dismiss")) {
        console.log("[export] share cancelled by user");
      } else {
        console.error("[export] share failed:", msg, err);
        Alert.alert("Share failed", msg || "Please try again.");
      }
    } finally {
      setSharing(false);
    }
  };

  return (
    <View
      style={[styles.root, { backgroundColor: preset.chromeBg }]}
      testID="export-screen"
    >
      {/* Header — chrome adapts to the active preset so the mood reads
          coherently from the top of the screen through to the canvas. */}
      <ExportHeader
        preset={preset}
        frameName={frame.name}
        sizeLabel={size.label}
        insetsTop={insets.top}
        onClose={close}
      />

      {/* CANVAS REGION — flex-fills the space between the header and
          the dock. onLayout measures the actual size so the composition
          math reads pixel-accurate values. This guarantees the dock
          (and its critical Share/Save buttons) is always visible on
          every iPhone (incl. SE) without scrolling, regardless of
          screen height. */}
      <View
        style={styles.canvasFlex}
        onLayout={(e) => {
          const { width, height } = e.nativeEvent.layout;
          if (width !== canvasFlex.w || height !== canvasFlex.h) {
            setCanvasFlex({ w: Math.round(width), h: Math.round(height) });
          }
        }}
      >
        {inSpacesMode ? (
          // PREMIUM INTERIORS V2 — when the user toggles VIEW IN SPACES
          // on, the on-screen preview swaps to the curated interior
          // composite (their frame placed on a real wall). The
          // off-screen export stage continues running unchanged in
          // the background — so SHARE / SAVE always produces the
          // standard framed-art export. Transient preview only.
          (() => {
            const env = findInteriorEnvironment(activeInteriorId);
            if (!env) return null;
            // Fit the env's natural aspect inside (canvasW, canvasH),
            // letterbox-centered. We never stretch the backplate.
            const envAspect = env.imageAspect;
            const canvasAspect = canvasW / Math.max(1, canvasH);
            let renderW: number;
            let renderH: number;
            // STABILIZATION PASS — claim more of the available canvas
            // so the in-spaces preview is large enough to evaluate
            // artwork scale / frame realism / placement. Previously
            // 0.92 / 0.86 multipliers left an unnecessary atmospheric
            // rim around the preview, on top of the wall-context margin
            // already provided by the InteriorPreview's MARGIN crop.
            if (envAspect >= canvasAspect) {
              renderW = canvasW * 0.98;
              renderH = renderW / envAspect;
            } else {
              renderH = canvasH * 0.96;
              renderW = renderH * envAspect;
            }
            return (
              <View
                style={{
                  flex: 1,
                  alignItems: "center",
                  justifyContent: "center",
                }}
                testID="interior-stage"
              >
                {/* Wrapped in a ViewShot so the SHARE / SAVE flow can
                    capture this exact composite when the user selects
                    the "IN SPACES" export surface. ViewShot's options
                    here mirror the off-screen export node — PNG, max
                    quality. The capture happens against the rendered
                    on-screen pixel dimensions (renderW × renderH),
                    which on a high-DPR phone yields ~1100–1400px wide
                    output — sufficient for IG / iMessage / WhatsApp.
                    For ultra-high-res printable interior composites a
                    dedicated off-screen replica would be a follow-up. */}
                <ViewShot
                  ref={inSpacesShotRef}
                  options={{ format: "png", quality: 1 }}
                  style={{ width: renderW, height: renderH }}
                >
                  <InteriorPreview
                    environment={env}
                    photoUri={photoUri}
                    photoAspect={photoAspect}
                    frame={frame}
                    size={size}
                    matColor={matColor}
                    matWidth={matWidth}
                    frameWidth={frameWidth}
                    containerWidth={renderW}
                  />
                </ViewShot>
              </View>
            );
          })()
        ) : (
          <ExportPreviewStage
            ref={shotRef}
            preset={preset}
            canvasW={canvasW}
            canvasH={canvasH}
            composition={composition}
            photoUri={photoUri}
            frame={frame}
            size={size}
            sizeAspect={sizeAspect}
            matWidth={matWidth}
            matColor={matColor}
            frameWidth={frameWidth}
            photoAspect={photoAspect}
            withCollectorCard={collectorCard}
            compareFade={compareFade}
            comparing={comparing}
            onToggleCompare={toggleCompare}
            presentationFormat={presentationFormat}
            metadata={metadata}
            rightMetadata={rightMetadata}
          />
        )}
      </View>

      {/* EXPORT OFF-SCREEN REPLICA — F4 eager-mounted, kept alive
          between captures so the Share/Save action is instant. iOS &
          Android capture at native DPR (typically @3×) producing
          3240/4860-px wide PNGs without rendering a 3240-point view
          (which was the drawViewHierarchyInRect crash root cause). */}
      <OffScreenExportStage
        ref={exportShotRef}
        mounted={exportMounted}
        preset={preset}
        shareDims={shareDims}
        sizeAspect={sizeAspect}
        photoUri={photoUri}
        frame={frame}
        size={size}
        matWidth={matWidth}
        matColor={matColor}
        frameWidth={frameWidth}
        photoAspect={photoAspect}
        withCollectorCard={collectorCard}
        shareAspect={shareAspect}
        presentationFormat={presentationFormat}
        metadata={metadata}
        rightMetadata={rightMetadata}
      />

      {/* F2 — Quiet busy overlay with cinematic fade (240ms in, 320ms out). */}
      <BusyOverlay visible={saving || sharing} preset={preset} />

      {/* BOTTOM DOCK — EXPORT EXPERIENCE REWORK. The dock is now a
          ScrollView capped at ~50% of screen height. The canvas above
          owns ≥45% of the screen and the dock never squeezes it —
          users scroll within the dock if controls overflow. Visual
          hierarchy: ARTWORK first, controls second. */}
      <View
        style={[
          styles.bottomDock,
          {
            backgroundColor: preset.chromeBg,
            borderTopColor: preset.ink.border,
          },
        ]}
      >
        <ScrollView
          style={{ flexGrow: 0 }}
          contentContainerStyle={[
            styles.bottomDockContent,
            { paddingBottom: insets.bottom + 8 },
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
        <ExportModeDock
          preset={preset}
          presetId={presetId}
          onSelect={setPresetId}
        />

        {/* PREMIUM INTERIORS V2 — VIEW IN SPACES toggle row. Sits
            directly beneath the preset selector. Tap to flip the
            on-screen preview to the curated 4-environment composite;
            picker appears beneath when ON. Transient preview only —
            does NOT alter the exported / shared image. */}
        <TouchableOpacity
          onPress={() => {
            Haptics.selectionAsync().catch(() => {});
            setInSpacesMode((v) => !v);
          }}
          activeOpacity={0.85}
          style={[styles.spacesToggleRow, { borderColor: preset.ink.border }]}
          testID="view-in-spaces-toggle"
        >
          <Ionicons
            name={inSpacesMode ? "albums" : "albums-outline"}
            size={14}
            color={preset.ink.secondary}
            style={{ marginRight: 10 }}
          />
          <View style={{ flex: 1 }}>
            <Text
              style={[styles.spacesToggleTitle, { color: preset.ink.primary }]}
            >
              VIEW IN SPACES
            </Text>
            <Text
              style={[
                styles.spacesToggleCaption,
                { color: preset.ink.secondary },
              ]}
            >
              {inSpacesMode
                ? "Preview only · share/save still exports the framed work"
                : "See this work hung in a curated interior"}
            </Text>
          </View>
          <View
            style={[
              styles.spacesToggleDot,
              {
                borderColor: preset.ink.secondary,
                backgroundColor: inSpacesMode ? preset.ink.primary : "transparent",
              },
            ]}
          />
        </TouchableOpacity>

        {/* Environment picker — only mounted when VIEW IN SPACES is
            active. Mount/unmount (rather than always-mount + hide)
            keeps the dock layout calm and avoids unnecessary image
            downloads when the user never opens the feature. */}
        {inSpacesMode ? (
          <>
            <InteriorPicker
              preset={preset}
              activeId={activeInteriorId}
              onSelect={(env) => setActiveInteriorId(env.id)}
            />
            {/* CURATED-FRAME CLARIFICATION — when VIEW IN SPACES is
                active, the photographed frame in the backplate is the
                hero (not the digital frame material selected upstream).
                Per the catalogue UX rule, the frame material picker is
                intentionally absent on this surface, replaced with a
                small archival label so the user is never misled into
                expecting their selected wood/metal material to override
                the photographed installation. The label is purposefully
                quiet — single line, secondary ink, restrained
                letter-spacing — to match the dock's editorial register. */}
            <Text
              style={[
                styles.curatedFrameLabel,
                { color: preset.ink.secondary },
              ]}
              numberOfLines={2}
              testID="curated-frame-label"
            >
              Preview your work in a curated interior. Curated photographed
              frames are used — your selected frame is preserved in Frame
              Only mode.
            </Text>
          </>
        ) : null}

        {/* EXPORT EXPERIENCE REWORK — PREVIEW button.
            Always visible regardless of export surface. Tapping
            enters a distraction-free full-screen view of the work:
              • Frame Only mode → FullScreenFramePreview (artwork on
                preset chrome, no interior context).
              • In Spaces mode  → FullScreenInteriorPreview (artwork
                on chosen interior backplate).
            This lets the user judge realism (frame choice, scale,
            crop, interior placement) at maximum visual clarity on a
            phone, without dock controls competing for attention.
            The button is the user's primary affordance to "see the
            finished artwork" — controls are secondary. */}
        <TouchableOpacity
          onPress={() => {
            Haptics.selectionAsync().catch(() => {});
            if (inSpacesMode) {
              setPreviewOpen(true);
            } else {
              setFramePreviewOpen(true);
            }
          }}
          activeOpacity={0.85}
          style={[
            styles.previewBtn,
            { borderColor: preset.ink.border },
          ]}
          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
          testID="open-fullscreen-preview"
          accessibilityLabel={
            inSpacesMode
              ? "Open full-screen interior preview"
              : "Open full-screen frame preview"
          }
        >
          <Ionicons
            name="eye-outline"
            size={14}
            color={preset.ink.primary}
            style={{ marginRight: 8 }}
          />
          <Text
            style={[styles.previewBtnTxt, { color: preset.ink.primary }]}
          >
            PREVIEW
          </Text>
          <Ionicons
            name="expand-outline"
            size={13}
            color={preset.ink.secondary}
            style={{ marginLeft: 8 }}
          />
        </TouchableOpacity>

        {/* PREVIEW-SHARE CONSISTENCY — Export Surface toggle. Always
            mounted in the dock so the user can SEE the active export
            mode at all times. The IN SPACES segment is disabled until
            the user has at least once opened VIEW IN SPACES (which
            sets `inSpacesMode` true and primes the activeInteriorId).
            Tapping a segment overrides the VIS-driven default until
            the user toggles VIS again, at which point the default
            re-syncs. No silent mode changes — the active segment is
            always visible. */}
        <ExportSurfaceToggle
          preset={preset}
          value={exportSurface}
          spacesAvailable={inSpacesMode}
          onChange={(next) => {
            Haptics.selectionAsync().catch(() => {});
            setExportSurface(next);
          }}
        />

        <PresentationFormatPill
          preset={preset}
          value={presentationFormat}
          onChange={(next) => {
            Haptics.selectionAsync().catch(() => {});
            setPresentationFormat(next);
          }}
        />

        <ShareAspectPill
          preset={preset}
          value={shareAspect}
          onChange={(next) => {
            Haptics.selectionAsync().catch(() => {});
            setShareAspect(next);
          }}
        />

        <CollectorCardToggle
          preset={preset}
          value={collectorCard}
          onChange={setCollectorCard}
          onEditMetadata={() => setMetadataSheetOpen(true)}
          hasMetadata={hasMetadata}
        />

        {/* P1 Phase 2 + UPDATE PROJECT — SAVE / UPDATE affordance.
            Two modes (driven by whether the session is already a
            saved project):
              • "save"   → shown when there is metadata AND no
                projectId yet. Tap explicitly creates a backend
                record from the current composition + environment.
              • "update" → shown whenever the session IS a saved
                project (projectId set). Tap PATCHes the stored
                record with the current curatorial intent — metadata,
                presentation format, mat selection, and the full
                export environment (preset / shareAspect / collector
                card). Idempotent — tapping when nothing has changed
                simply rewrites the same values, never destructive.
            Unsaved session edits are never auto-PATCHed — only this
            explicit affordance updates the archival snapshot. */}
        {snapshot && (projectId || hasMetadata) ? (
          <SaveProjectAffordance
            preset={preset}
            busy={savingProject}
            mode={projectId ? "update" : "save"}
            errored={saveProjectErrored}
            onPress={async () => {
              if (savingProject || !snapshot) return;
              // Clear any prior error state the moment the user retries.
              setSaveProjectErrored(false);
              setSavingProject(true);

              // ─── UPDATE branch (re-opened project) ──────────────
              if (projectId) {
                try {
                  // Persist metadata locally too so a network failure
                  // never loses the user's editorial work.
                  try {
                    await savePlacardMetadata(metadata);
                  } catch {
                    /* local storage failure is silent */
                  }
                  const updated = await api.updateProjectMetadata(projectId, {
                    placardMetadata: normalizePlacardMetadata(
                      metadata,
                    ) as Record<string, unknown>,
                    // Diptych → carry the right piece; Single → CLEAR
                    // any previously-stored right metadata so the
                    // stored snapshot matches the current composition.
                    rightPieceMetadata:
                      presentationFormat === "diptych" &&
                      hasAnyPlacardMetadata(rightMetadata)
                        ? (normalizePlacardMetadata(
                            rightMetadata,
                          ) as Record<string, unknown>)
                        : null,
                    matId: snapshot.matId ?? null,
                    presentationFormat,
                    exportPresetId: presetId,
                    shareAspect,
                    collectorCardEnabled: collectorCard,
                  });
                  if (updated?.id) {
                    Haptics.notificationAsync(
                      Haptics.NotificationFeedbackType.Success,
                    ).catch(() => {});
                  } else {
                    setSaveProjectErrored(true);
                    Haptics.notificationAsync(
                      Haptics.NotificationFeedbackType.Warning,
                    ).catch(() => {});
                  }
                } catch {
                  setSaveProjectErrored(true);
                  Haptics.notificationAsync(
                    Haptics.NotificationFeedbackType.Warning,
                  ).catch(() => {});
                } finally {
                  setSavingProject(false);
                }
                return;
              }

              // ─── SAVE branch (fresh promotion) ──────────────────
              // P1 Phase 4 — TRUST FIRST. Persist metadata locally
              // BEFORE the network attempt so a failure can never lose
              // user edits. The local slot is the resilience floor.
              try {
                await savePlacardMetadata(metadata);
              } catch {
                // Storage failure is silent; we still attempt the network.
              }
              try {
                const created = await api.createProject({
                  title: metadata.title ?? null,
                  photoBase64: snapshot.photoUri,
                  photoAspect: snapshot.photoAspect,
                  frameId: (snapshot.frame as any).id,
                  sizeId: (snapshot.size as any).id,
                  matWidth: snapshot.matWidth,
                  matColor: snapshot.matColor,
                  frameWidth: snapshot.frameWidth,
                  thumbnailBase64: null,
                  placardMetadata: normalizePlacardMetadata(metadata) as Record<string, unknown>,
                  // P1 Phase 3 — include right-piece metadata when the
                  // composition is currently a diptych and the right
                  // piece carries any editorial fields. Omitted (null)
                  // for single-piece projects so the backend doesn't
                  // store useless empty objects.
                  rightPieceMetadata:
                    presentationFormat === "diptych" && hasAnyPlacardMetadata(rightMetadata)
                      ? (normalizePlacardMetadata(rightMetadata) as Record<string, unknown>)
                      : null,
                  // P2 RE-OPEN STATE — persist the composition shape so
                  // a future re-open from the gallery restores the
                  // exact mat preset and presentation format. matId
                  // comes from the editor via the exportBus snapshot.
                  matId: snapshot.matId ?? null,
                  presentationFormat,
                  // PHASE B — EXPORT ENVIRONMENT SNAPSHOT. Capture the
                  // user's current presentation environment at save
                  // time so the next re-open lands them back in the
                  // same export setup. Same archival-snapshot model
                  // as matId / presentationFormat — captured here,
                  // never auto-patched by session changes.
                  exportPresetId: presetId,
                  shareAspect,
                  collectorCardEnabled: collectorCard,
                });
                if (created?.id) {
                  setProjectId(created.id);
                  // Update the exportBus snapshot so a "Re-export" round-
                  // trip from this same session continues to know it's
                  // associated with the new project.
                  exportBus.set({ ...snapshot, projectId: created.id });
                  Haptics.notificationAsync(
                    Haptics.NotificationFeedbackType.Success,
                  ).catch(() => {});
                } else {
                  // 200 OK but no id returned — treat as failure so the
                  // user can retry instead of being silently stuck.
                  setSaveProjectErrored(true);
                  Haptics.notificationAsync(
                    Haptics.NotificationFeedbackType.Warning,
                  ).catch(() => {});
                }
              } catch {
                // Network / server failure — calm retry state. The
                // metadata is already cached locally above, so the
                // user's editorial work is preserved regardless.
                setSaveProjectErrored(true);
                Haptics.notificationAsync(
                  Haptics.NotificationFeedbackType.Warning,
                ).catch(() => {});
              } finally {
                setSavingProject(false);
              }
            }}
          />
        ) : null}

        {/* P1 Phase 4 — Share-with-caption toggle. Shows only when
            metadata is present (no caption means no toggle reason).
            Defaults ON, defaults to attaching an editorial caption to
            the share — the user can flip off per-share for clean
            image-only handoffs. Quiet hairline row matching the
            CollectorCard toggle pattern. */}
        {hasMetadata ? (
          <TouchableOpacity
            onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              setIncludeShareCaption((v) => !v);
            }}
            activeOpacity={0.85}
            style={[styles.captionToggleRow, { borderColor: preset.ink.border }]}
            testID="export-include-caption"
          >
            <View
              style={[
                styles.captionToggleCheckbox,
                {
                  borderColor: includeShareCaption ? preset.ink.primary : preset.ink.border,
                  backgroundColor: includeShareCaption ? preset.ink.primary : "transparent",
                },
              ]}
            >
              {includeShareCaption ? (
                <Ionicons name="checkmark" size={11} color={preset.ink.onPrimaryBtn} />
              ) : null}
            </View>
            <View style={styles.captionToggleLabels}>
              <Text style={[styles.captionToggleTitle, { color: preset.ink.primary }]}>
                INCLUDE EDITORIAL CAPTION
              </Text>
              <Text style={[styles.captionToggleCaption, { color: preset.ink.secondary }]}>
                {includeShareCaption
                  ? "Share will attach Title, Year, Edition · Collection · Frame · Size"
                  : "Share will attach the image only"}
              </Text>
            </View>
          </TouchableOpacity>
        ) : null}

        <ExportActionRow
          preset={preset}
          sharing={sharing}
          saving={saving}
          onShare={share}
          onSave={saveToPhotos}
        />
        </ScrollView>
      </View>

      {/* INTERIOR FAILURE-REVIEW REMEDIATION — full-screen interior
          preview modal. Only rendered when the user actually opens
          it (cheap mount/unmount keeps the export tree calm) AND we
          can resolve the chosen environment. The composite reuses the
          same InteriorPreview that drives the in-dock preview, so
          what the user sees here is byte-identical to what gets
          captured in the IN SPACES export branch. */}
      {previewOpen
        ? (() => {
            const env = findInteriorEnvironment(activeInteriorId);
            if (!env) return null;
            return (
              <FullScreenInteriorPreview
                visible={previewOpen}
                onClose={() => setPreviewOpen(false)}
                environment={env}
                photoUri={photoUri}
                photoAspect={photoAspect}
                frame={frame}
                size={size}
                matColor={matColor}
                matWidth={matWidth}
                frameWidth={frameWidth}
              />
            );
          })()
        : null}

      {/* EXPORT EXPERIENCE REWORK — Frame Only full-screen preview.
          Sister modal to the interior preview above. Renders just the
          framed artwork on the active preset's chrome background — no
          interior context, no dock — so the user can judge frame
          realism, scale, and crop at maximum visual clarity. */}
      {framePreviewOpen && snapshot ? (
        <FullScreenFramePreview
          visible={framePreviewOpen}
          onClose={() => setFramePreviewOpen(false)}
          preset={preset}
          photoUri={photoUri}
          photoAspect={photoAspect}
          frame={frame}
          size={size}
          matColor={matColor}
          matWidth={matWidth}
          frameWidth={frameWidth}
        />
      ) : null}

      {/* P1 — Editorial metadata sheet. Lives outside the bottom dock
          (as a Modal portal so it renders above the canvas with its
          own backdrop) and only shows when explicitly opened by the
          EDIT METADATA affordance inside CollectorCardToggle. */}
      <MetadataSheet
        visible={metadataSheetOpen}
        preset={preset}
        value={metadata}
        diptychMode={presentationFormat === "diptych"}
        rightValue={rightMetadata}
        onSave={(next) => {
          setMetadata(next);
          setMetadataSheetOpen(false);
          // P1 Phase 2/3 — project-aware persistence. When projectId is
          // set, PATCH the placardMetadata (LEFT piece). Otherwise save
          // to local "last used" slot. Right-piece save is handled by
          // the diptych-mode onSaveRight callback.
          if (projectId) {
            void api.updateProjectMetadata(projectId, {
              placardMetadata: next as Record<string, unknown>,
            });
          } else {
            void savePlacardMetadata(next);
          }
        }}
        onSaveRight={(next) => {
          setRightMetadata(next);
          // P1 Phase 3 — persist right-piece independently. Only meaningful
          // for saved diptych projects (single-piece projects don't carry
          // a right piece). Local fallback intentionally NOT used for the
          // right piece — without a project association we have no key.
          if (projectId) {
            void api.updateProjectMetadata(projectId, {
              rightPieceMetadata: next as Record<string, unknown>,
            });
          }
        }}
        onCancel={() => setMetadataSheetOpen(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  center: { alignItems: "center", justifyContent: "center" },
  fallbackTxt: { fontFamily: Fonts.body, fontSize: 14 },
  canvasFlex: {
    // EXPORT EXPERIENCE REWORK — the preview is the HERO of this
    // screen. Guarantee it claims at least 45% of the screen height,
    // no matter how tall the dock content becomes. The dock below
    // is wrapped in a ScrollView so controls can never push the
    // canvas below this floor; if the dock overflows, the user
    // scrolls — the artwork preview stays where it is.
    flex: 1,
    minHeight: Math.round(SCREEN_H * 0.45),
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  // BOTTOM DOCK: scrollable, capped at ~50% of screen height. The
  // canvasFlex region above gets first claim on the remaining
  // vertical space — the dock takes only what's left, and any
  // overflow scrolls within the dock. This guarantees the artwork
  // preview is always the visual hero on every device.
  bottomDock: {
    maxHeight: Math.round(SCREEN_H * 0.5),
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  bottomDockContent: {
    paddingTop: 8,
    paddingHorizontal: 16,
  },
  // PREMIUM INTERIORS V2 — VIEW IN SPACES toggle row. Visual language
  // mirrors the existing CollectorCardToggle / SaveProjectAffordance
  // rows: hairline-bordered, small-caps label + restrained body
  // caption, with a tiny circular indicator at the right edge
  // (outlined = OFF, filled = ON). No pills, no oversized switches.
  spacesToggleRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 9,
    paddingHorizontal: 12,
    marginTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  spacesToggleTitle: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 11,
    letterSpacing: 2,
  },
  spacesToggleCaption: {
    fontFamily: Fonts.body,
    fontSize: 10,
    letterSpacing: 0.3,
    opacity: 0.85,
    marginTop: 2,
  },
  spacesToggleDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 1.2,
    marginLeft: 10,
  },
  // INTERIOR FAILURE-REVIEW REMEDIATION — full-screen preview opener.
  // A small pill below the InteriorPicker that opens the distraction-
  // free modal. Visual weight matches `spacesToggleRow` but is more
  // compact, since it is a sub-action of VIEW IN SPACES.
  previewBtn: {
    flexDirection: "row",
    alignSelf: "center",
    alignItems: "center",
    paddingVertical: 7,
    paddingHorizontal: 16,
    marginTop: 8,
    marginBottom: 2,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 22,
  },
  previewBtnTxt: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 10,
    letterSpacing: 2,
  },
  // CURATED-FRAME LABEL — single quiet line shown under the
  // InteriorPicker when VIEW IN SPACES is on. Replaces the frame
  // material picker in this mode so the user understands the
  // photographed frame is fixed by the chosen backplate.
  curatedFrameLabel: {
    fontFamily: Fonts.body,
    fontSize: 10,
    letterSpacing: 0.4,
    lineHeight: 14,
    textAlign: "center",
    marginTop: 10,
    paddingHorizontal: 24,
    opacity: 0.85,
    fontStyle: "italic",
  },
  // P1 Phase 4 — share caption toggle.
  captionToggleRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 9,
    paddingHorizontal: 12,
    marginTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  captionToggleCheckbox: {
    width: 18,
    height: 18,
    borderWidth: 1.4,
    alignItems: "center",
    justifyContent: "center",
  },
  captionToggleLabels: {
    flex: 1,
    flexDirection: "column",
    gap: 2,
  },
  captionToggleTitle: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 11,
    letterSpacing: 2,
  },
  captionToggleCaption: {
    fontFamily: Fonts.body,
    fontSize: 10,
    letterSpacing: 0.3,
    opacity: 0.85,
  },
});
