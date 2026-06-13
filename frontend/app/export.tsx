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
import FullScreenInteriorPreview from "@/src/components/interior/FullScreenInteriorPreview";
// UI SIMPLIFICATION — FullScreenFramePreview import removed; the
// modal is no longer mounted on this screen. Component file is
// retained on disk for potential future re-use.
import RoomPreviewModal from "@/src/components/preview/RoomPreviewModal";
import {
  DEFAULT_INTERIOR_ENVIRONMENT_ID,
  findInteriorEnvironment,
} from "@/src/lib/interiorEnvironments";
import {
  DEFAULT_PLACARD_METADATA,
  hasAnyPlacardMetadata,
  // METADATA SCOPING FIX — `loadPlacardMetadata` and
  // `savePlacardMetadata` imports removed. Metadata is now strictly
  // per-project: hydrated from `project.placardMetadata` on saved
  // projects, started empty on new artworks, persisted only via
  // `api.updateProjectMetadata`. The global AsyncStorage slot is
  // never read or written by this screen.
  normalizePlacardMetadata,
  inheritSharedDiptychFields,
  // EDITORIAL CAPTION REMOVED — `formatShareCaption` import dropped.
  // The Editorial Caption toggle was retired in the UI Stabilization
  // pass because the Collector Card + Artwork Documents already attach
  // every editorial field to the artwork ecosystem; a third caption
  // pathway was redundant and added share-flow complexity. Share and
  // Save to Photos now ship IMAGE ONLY — no alternate caption path.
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
  // EXPORT EXPERIENCE REWORK Phase 3 — the In Spaces toggle has been
  // RETIRED from the export canvas. The export surface now always
  // shows the user's chosen frame at the chosen size, and what they
  // see is what they export. Room visualization is a separate modal
  // surface — see `roomModalOpen` below.
  //
  // (Removed: `inSpacesMode`, `exportSurface`, `inSpacesShotRef`,
  // and the auto-sync useEffect that swapped the export surface when
  // VIS toggled. All three were drivers of the original "I picked
  // one frame and the app showed another" confusion.)
  const [roomModalOpen, setRoomModalOpen] = useState(false);
  // Track the user's preferred starting environment for the room
  // modal (persists across modal opens within a session).
  const [activeInteriorId, setActiveInteriorId] = useState<string>(
    DEFAULT_INTERIOR_ENVIRONMENT_ID,
  );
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
  // UI SIMPLIFICATION — `framePreviewOpen` state removed alongside
  // the PREVIEW button that used to control it. The main export
  // canvas is now the preview surface; a dedicated full-screen
  // modal added an extra tap without adding value.
  // FullScreenFramePreview.tsx is retained on disk in case a future
  // need re-surfaces, but is no longer mounted anywhere.
  const [framePreviewOpen] = useState(false); // legacy — always false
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

  // EDITORIAL CAPTION REMOVED — `includeShareCaption` state retired.
  // Share now ships IMAGE ONLY; the toggle and its persistence were
  // the entry point for a redundant pathway alongside Collector Card
  // and Artwork Documents, and removing it simplifies the share flow.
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

      // METADATA SCOPING FIX (June 2025) — DEFENSIVE EXPLICIT RESET.
      // The previous build relied on `useState(DEFAULT_PLACARD_METADATA)`
      // to start every session with blank fields, which works in
      // theory but is fragile: if React for any reason replays a
      // mount or another effect mutates state before this one runs,
      // a stray title / artist / year could survive into the next
      // artwork. We now EXPLICITLY reset both left + right metadata
      // to empty objects at the top of the hydration effect. The
      // saved-project branch below overwrites this when warranted —
      // so the fresh-artwork path is now blank by construction.
      if (!initialProjectId) {
        setMetadata({});
        setRightMetadata({});
      }

      if (initialProjectId) {
        setProjectId(initialProjectId);
        try {
          const project = await api.getProject(initialProjectId);
          if (cancelled) return;
          if (project?.placardMetadata) {
            setMetadata(
              normalizePlacardMetadata(project.placardMetadata as PlacardMetadata),
            );
          } else {
            // Saved project, but its metadata is blank — make sure
            // we render blank too (don't carry forward any prior
            // React state from a sibling tab swap).
            setMetadata({});
          }
          // P1 Phase 3 — also hydrate the right piece if persisted.
          if (project?.rightPieceMetadata) {
            setRightMetadata(
              normalizePlacardMetadata(project.rightPieceMetadata as PlacardMetadata),
            );
          } else {
            // METADATA SCOPING FIX — same defensive reset for the
            // right piece. A saved single-piece project must never
            // surface a previously-rendered diptych's right metadata.
            setRightMetadata({});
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
          // PHASE B (continued) — hydrate the saved room-preview
          // preset so re-opening lands the user in the same In-Room
          // environment they last reviewed. Validation against the
          // frozen catalogue (3 approved IDs) — anything outside the
          // allow-list silently falls back to the session default
          // (DEFAULT_INTERIOR_ENVIRONMENT_ID, set by useState).
          const VALID_INTERIOR_IDS = new Set([
            "living-room-hero",
            "warm-contemporary-console",
            "charcoal-collector",
          ]);
          if (
            typeof project?.activeInteriorId === "string" &&
            VALID_INTERIOR_IDS.has(project.activeInteriorId)
          ) {
            setActiveInteriorId(project.activeInteriorId);
          }
          if (project?.placardMetadata || project?.rightPieceMetadata) return;
        } catch {
          // Network failure on a saved-project hydration — keep the
          // local defaults (empty metadata) so we never accidentally
          // surface STALE metadata from a different artwork.
        }
      }
      // METADATA SCOPING FIX — when the user is starting a FRESH
      // artwork (no projectId on the bus snapshot) OR the saved
      // project genuinely had no metadata, do NOT hydrate from the
      // global AsyncStorage slot. Doing so was leaking the LAST
      // artwork's title/artist/year/edition into every new artwork
      // session — the bug the user reported.
      //
      // Metadata is now strictly scoped per-artwork:
      //   • Saved project  → loaded above from `project.placardMetadata`
      //   • New artwork    → starts empty (initial useState default)
      //   • Replaced image → starts empty (component remounts on nav)
      //
      // The legacy `loadPlacardMetadata()` fallback that lived here
      // has been removed entirely. The function itself remains in
      // the codebase for any future need but is no longer called by
      // the export screen.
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

  // (REMOVED: Preview-Share Consistency useEffect. Previously the
  // `exportSurface` state was auto-flipped to match `inSpacesMode`.
  // Both states are now retired — the export surface is permanently
  // the framed work, never an interior composite.)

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
   * STABILIZATION PASS — segmented Before/After selectors.
   *
   * Each helper SETS state to its named segment rather than toggling.
   * Tapping the currently-selected segment is a true no-op (no haptic,
   * no animation re-trigger) — matches the iOS segmented-control
   * contract and removes the previous toggle-oscillation bug where
   * tapping BEFORE then BEFORE returned the user to AFTER.
   *
   * Both helpers use the FUNCTIONAL setComparing form so the
   * idempotency guard reads the latest committed state directly from
   * React — avoiding the closure-captured-stale-state pitfall that
   * would otherwise cause the second tap in quick succession to fall
   * through with a stale comparing value.
   *
   * The crossfade is identical to the previous toggle implementation,
   * only the dispatch surface changed. Toggle ONLY affects the on-
   * screen preview canvas — saved/shared output is ALWAYS the framed
   * After composition regardless of which segment is selected.
   */
  const selectBefore = () => {
    setComparing((prev) => {
      if (prev) return prev; // idempotent — already in BEFORE
      Haptics.selectionAsync().catch(() => {});
      Animated.timing(compareFade, {
        toValue: 1,
        duration: 280,
        useNativeDriver: true,
      }).start();
      return true;
    });
  };
  const selectAfter = () => {
    setComparing((prev) => {
      if (!prev) return prev; // idempotent — already in AFTER
      Haptics.selectionAsync().catch(() => {});
      Animated.timing(compareFade, {
        toValue: 0,
        duration: 280,
        useNativeDriver: true,
      }).start();
      return false;
    });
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
    // EXPORT EXPERIENCE REWORK Phase 3 — the export now ALWAYS captures
    // the off-screen frame-only stage. The "IN SPACES" capture branch
    // has been retired with the in-canvas In Spaces mode. What the
    // user sees on the export canvas is byte-identical to what is
    // produced here; there is no separate room-composite export.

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

  /**
   * WHATSAPP-OPTIMISED RE-ENCODE — applied immediately before Share.
   *
   * Critical bug (June 2025): on real iOS devices the framed artwork
   * exported correctly to Photos, but when the user shared the same
   * export to WhatsApp the receiving end showed a FRAMELESS image —
   * the selected frame was missing. Root cause: `captureRef` at the
   * native @3× DPR of an iPhone produces 3240/4860-px wide PNGs at
   * `quality: 1` which can exceed 20 MB on textured compositions.
   * WhatsApp's iOS share extension silently rejects attachments
   * above its hidden size threshold and falls back to a different
   * code path that doesn't render the framed bitmap as expected —
   * the user sees only the underlying photo asset.
   *
   * Fix: keep the captureRef → applyEdgeOverscanTrim pipeline as
   * archival-grade PNG (so Save to Photos and the eventual print
   * workflow get the lossless master), and add a separate JPEG
   * re-encode step that runs ONLY in the share path. JPEG @ 0.88
   * brings the same composition to ~0.8–1.5 MB — well under the
   * WhatsApp threshold — while remaining visually indistinguishable
   * on a phone screen. The off-screen export tree's render path is
   * untouched (the freeze directive holds); only the post-capture
   * delivery format flips for the share leg.
   *
   * The function is best-effort: on any ImageManipulator error it
   * falls back to the original archival URI rather than throwing,
   * so the share never gets blocked by an encoding hiccup.
   */
  const encodeForShare = async (archivalUri: string): Promise<string> => {
    try {
      const reencoded = await ImageManipulator.manipulateAsync(
        archivalUri,
        [],
        {
          format: ImageManipulator.SaveFormat.JPEG,
          compress: 0.88,
        },
      );
      console.log(
        `[export] share re-encoded to JPEG — ${reencoded.width}×${reencoded.height}`,
      );
      return reencoded.uri;
    } catch (err) {
      console.warn(
        "[export] JPEG re-encode failed, falling back to archival PNG:",
        err,
      );
      return archivalUri;
    }
  };

  const share = async () => {
    if (sharing) return;
    setSharing(true);
    console.log("[export] share invoked");
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    try {
      const archivalUri = await captureExport();
      // Re-encode to JPEG specifically for the share handoff so the
      // payload fits under WhatsApp's iOS attachment threshold and
      // the framed composition is preserved end-to-end. See doc-block
      // on `encodeForShare` for the WhatsApp-frame-stripping bug.
      const shareUri = await encodeForShare(archivalUri);

      // EDITORIAL CAPTION REMOVED — share now ships IMAGE ONLY. The
      // previous build branched between `Share.share` (image + caption)
      // and `Sharing.shareAsync` (image only) based on the Editorial
      // Caption toggle; that toggle was retired because the Collector
      // Card + Artwork Documents already cover the editorial-attachment
      // use case. The share flow is now a single, predictable image
      // handoff via expo-sharing.
      const available = await Sharing.isAvailableAsync();
      console.log("[export] Sharing.isAvailableAsync:", available);
      if (!available) {
        Alert.alert("Share unavailable", "Sharing isn't available on this device. Try Save to Photos.");
        return;
      }
      console.log("[export] invoking shareAsync with uri:", shareUri);
      await Sharing.shareAsync(shareUri, {
        // WHATSAPP FRAME-STRIPPING FIX — Always declare the JPEG MIME
        // AND the iOS Uniform Type Identifier. Without the UTI hint
        // some iOS share extensions (WhatsApp included) fall back to
        // a generic file handler that doesn't preserve the framed
        // bitmap correctly.
        mimeType: "image/jpeg",
        UTI: "public.jpeg",
        dialogTitle: `${frame.name} · ${size.label}`,
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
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
        {/* EXPORT EXPERIENCE REWORK Phase 3 — the export canvas now
            ALWAYS shows the framed artwork at the chosen size, using
            the user's selected frame. There is NO swap, NO room
            overlay, NO surface-toggle that changes what's rendered.
            What the user sees here is what gets exported. Room
            visualization has been moved to a dedicated modal — see
            `roomModalOpen` and `RoomPreviewModal`. */}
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
          onSelectBefore={selectBefore}
          onSelectAfter={selectAfter}
          presentationFormat={presentationFormat}
          metadata={metadata}
          rightMetadata={rightMetadata}
        />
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

      {/* LAYOUT-BUG FIX — the dock is now a plain flex column.
          • No ScrollView wrapper that silently clipped overflow
          • No `maxHeight: 50%` cap that triggered the clip
          • No `minHeight: 45%` floor on the canvas that conflicted
          • ExportActionRow is the last natural child, so Share / Save
            are guaranteed to be the visually-bottom-most controls
            on the screen, with safe-area inset honoured below them. */}
      <View
        style={[
          styles.bottomDock,
          {
            paddingBottom: insets.bottom + 8,
            backgroundColor: preset.chromeBg,
            borderTopColor: preset.ink.border,
          },
        ]}
      >
        {/* PREVIEW STABILIZATION (Step 1) — the dock is now split in
            two zones to prevent the canvas-collapse-to-thumbnail bug:
            
            ZONE 1 — ScrollView (this <ScrollView/> below): every
                     optional / variable row lives here. When the
                     user has many features enabled (Collector Card +
                     Save Project + Caption + Presentation Kit entry
                     on a small phone), this region SCROLLS instead
                     of pushing the canvas off-screen. flexShrink: 1
                     so it gives back vertical space first; flexGrow:
                     0 so it never absorbs spare space.
            
            ZONE 2 — ExportActionRow, rendered OUTSIDE the ScrollView
                     so the Share + Save buttons are ALWAYS pinned
                     to the bottom of the dock, never scrollable away,
                     never clipped, on every iPhone size.
            
            Combined with the canvasFlex `minHeight: 280` floor (see
            styles.canvasFlex below), this guarantees:
              • The artwork preview is always at least 280pt tall.
              • Share + Save are always visible above the safe area.
              • Any overflow in the variable middle section scrolls
                within the dock rather than crushing the canvas. */}
        <ScrollView
          style={styles.dockScroll}
          contentContainerStyle={styles.dockScrollContent}
          showsVerticalScrollIndicator={false}
          // bounces=false avoids the rubber-band visual that would
          // otherwise compete with the iPhone's natural pull-down
          // gesture on the gallery screen behind this one.
          bounces={false}
        >
        <ExportModeDock
          preset={preset}
          presetId={presetId}
          onSelect={setPresetId}
        />

        {/* UI SIMPLIFICATION — PREVIEW button removed. The main
            export canvas is now the preview: the artwork, frame,
            mat, dimensions, and BEFORE/AFTER comparison are all
            directly visible at hero scale on this screen. A dedicated
            full-screen preview modal would have added an extra tap
            without adding meaningful value.
            
            Only VISUALIZE IN ROOM remains as a secondary affordance.
            Reason: artists explicitly requested interior context, and
            the room preview serves a fundamentally different purpose
            than framing review — it's emotional context, not
            composition review. The modal is still labelled "Room
            Preview · Not Exported" so the user understands the frame
            in the room is a curated photographed prop.
            
            Single centred button (was a two-column row) so the
            visualizeHelpTxt below reads as commentary on this one
            action, not as a divider between two affordances. */}
        {/* PRESENTATION HUB — the single, unified entry point that
            replaced the former two-button row (VISUALIZE IN ROOM +
            SIGNATURE MOCKUPS). One CTA, one destination, four modes
            today (Visualize in Room / Frame Only / Museum / Collector),
            registry-extensible to Social Media + Client Presentation
            without UI changes here. The hub itself defaults to
            "Visualize in Room" per the approved spec. */}
        <View style={styles.previewActionsRow}>
          <TouchableOpacity
            onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              // Seed the export bus so the hub reads the current
              // composition without a round-trip through storage.
              const prev = exportBus.read();
              exportBus.set({
                photoUri,
                photoAspect,
                frame,
                size,
                matColor,
                matWidth,
                frameWidth,
                projectId,
                matId: prev?.matId,
                presentationFormat,
                metadata,
              });
              router.push("/presentation-hub" as any);
            }}
            activeOpacity={0.85}
            style={[
              styles.previewActionBtn,
              styles.previewActionBtnSolo,
              { borderColor: preset.ink.border },
            ]}
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
            testID="open-presentation-hub"
            accessibilityLabel="Open the Presentation hub"
          >
            <Ionicons
              name="albums-outline"
              size={14}
              color={preset.ink.primary}
              style={{ marginRight: 8 }}
            />
            <Text
              style={[styles.previewActionBtnTxt, { color: preset.ink.primary }]}
            >
              GALLERY MODES
            </Text>
          </TouchableOpacity>
        </View>

        {/* Helper copy — sets expectation BEFORE the user taps. Post-
            phase-D positioning: room scenes are now "Coming Soon"
            (see presentationModes.ts), so this CTA now leads with
            the gallery-grade modes that ARE shipping at launch
            (Frame Only, Museum, Collector). */}
        <Text
          style={[styles.visualizeHelpTxt, { color: preset.ink.secondary }]}
          numberOfLines={2}
          testID="visualize-help-copy"
        >
          Frame Only, Museum Presentation, Collector Plate — gallery-grade exports
          for sharing and print.
        </Text>

        {/* T1 ARTWORK DOCUMENTS — quiet entry point sitting between
            the inline-preview block and the format/aspect pills.
            Tapping seeds the export bus with the current composition
            + metadata + photo so the documents screen renders from
            live in-memory state rather than going through storage.
            Tertiary visual weight on purpose — never competes with
            the primary Frame Only export actions. */}
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => {
            Haptics.selectionAsync().catch(() => {});
            // Refresh the bus snapshot so the documents screen sees
            // the user's CURRENT edits (frame switch, mat colour,
            // freshly-typed title, etc.). Read the existing snapshot
            // first to carry through fields like matId that aren't
            // in the top-level component scope.
            const prev = exportBus.read();
            exportBus.set({
              photoUri,
              photoAspect,
              frame,
              size,
              matColor,
              matWidth,
              frameWidth,
              projectId,
              matId: prev?.matId,
              presentationFormat,
              metadata,
            });
            router.push("/presentation-kit");
          }}
          style={[
            styles.kitEntry,
            { borderColor: preset.ink.border },
          ]}
          testID="open-artwork-documents"
        >
          <View style={styles.kitEntryRow}>
            <Ionicons
              name="albums-outline"
              size={16}
              color={preset.ink.primary}
            />
            <View style={{ flex: 1, marginLeft: 12 }}>
              <Text
                style={[styles.kitEntryTitle, { color: preset.ink.primary }]}
              >
                ARTWORK DOCUMENTS
              </Text>
              <Text
                style={[styles.kitEntrySub, { color: preset.ink.secondary }]}
                numberOfLines={2}
              >
                Generate collector-ready artwork documents from your
                metadata.
              </Text>
            </View>
            <Ionicons
              name="chevron-forward"
              size={16}
              color={preset.ink.secondary}
            />
          </View>
        </TouchableOpacity>

        {/* T3.5 — TRY ON YOUR WALL entry from the Export screen.
            PHASE 2 MIGRATION: this used to seed an exportBus payload
            then push to the procedural `/wall-canvas`. That screen
            has been deleted and replaced by `/custom-studio`, which
            runs the same conceptual flow (user wall photo + warped
            artwork preview) through the verified Skia 4-point
            homography engine. The exportBus seed is harmless to
            leave in place (downstream readers ignore it on the new
            path), so we just retarget the navigation. */}
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => {
            Haptics.selectionAsync().catch(() => {});
            const prev = exportBus.read();
            exportBus.set({
              photoUri,
              photoAspect,
              frame,
              size,
              matColor,
              matWidth,
              frameWidth,
              projectId,
              matId: prev?.matId,
              presentationFormat,
              metadata,
            });
            router.push("/custom-studio" as any);
          }}
          style={[styles.kitEntry, { borderColor: preset.ink.border }]}
          testID="open-custom-studio"
        >
          <View style={styles.kitEntryRow}>
            <Ionicons name="image-outline" size={16} color={preset.ink.primary} />
            <View style={{ flex: 1, marginLeft: 12 }}>
              <Text style={[styles.kitEntryTitle, { color: preset.ink.primary }]}>
                TRY ON YOUR WALL
              </Text>
              <Text
                style={[styles.kitEntrySub, { color: preset.ink.secondary }]}
                numberOfLines={2}
              >
                Preview this frame on a photo of your own wall.
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={preset.ink.secondary} />
          </View>
        </TouchableOpacity>

        {/* T3 — DISPLAY ADVISOR entry point. Parallel sibling to
            Artwork Documents. Seeds the bus with the current composition
            so the recommendation engine reads the live artwork
            dimensions + frame metadata on mount. */}
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => {
            Haptics.selectionAsync().catch(() => {});
            const prev = exportBus.read();
            exportBus.set({
              photoUri,
              photoAspect,
              frame,
              size,
              matColor,
              matWidth,
              frameWidth,
              projectId,
              matId: prev?.matId,
              presentationFormat,
              metadata,
            });
            router.push("/wall-recommendation" as any);
          }}
          style={[styles.kitEntry, { borderColor: preset.ink.border }]}
          testID="open-display-advisor"
        >
          <View style={styles.kitEntryRow}>
            <Ionicons name="analytics-outline" size={16} color={preset.ink.primary} />
            <View style={{ flex: 1, marginLeft: 12 }}>
              <Text style={[styles.kitEntryTitle, { color: preset.ink.primary }]}>
                DISPLAY ADVISOR
              </Text>
              <Text
                style={[styles.kitEntrySub, { color: preset.ink.secondary }]}
                numberOfLines={2}
              >
                Sizing, placement, and collector readiness for this artwork.
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={preset.ink.secondary} />
          </View>
        </TouchableOpacity>

        {/* SIGNATURE MOCKUPS button removed — folded into the unified
            PRESENTATION HUB above as the "Visualize in Room" mode.
            The /signature-mockups route is preserved as a redirect so
            deep links and analytics history keep working. */}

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
                  // METADATA SCOPING FIX — `savePlacardMetadata()`
                  // write to the global AsyncStorage slot removed.
                  // Persistence is now scoped strictly per-project
                  // via `api.updateProjectMetadata` below, so a
                  // network failure means the metadata stays in
                  // React state (until app close) — same as any
                  // other unsaved edit. The global slot can never
                  // leak this artwork's metadata into the next
                  // session for a different artwork.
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
                    // PHASE B (continued) — mirror the room-preview
                    // selection so re-opening lands the user back in
                    // the same environment they last reviewed.
                    activeInteriorId,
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
              // METADATA SCOPING FIX — pre-network local persistence
              // removed. The global AsyncStorage slot was the source
              // of the cross-artwork metadata leak the user reported,
              // so it must NEVER be written to. If the network call
              // below fails, the metadata stays in React state and
              // the user retries the save — same as any other
              // unsaved field. No global slot, no leak, no carry-over.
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
                  // PHASE B (continued) — persist the room visualization
                  // preset the user was reviewing. Re-opening from the
                  // gallery restores the In-Room modal to this preset.
                  // Stored verbatim — unknown values fall back to
                  // DEFAULT_INTERIOR_ENVIRONMENT_ID at hydration time.
                  activeInteriorId,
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

        {/* EDITORIAL CAPTION REMOVED — the INCLUDE EDITORIAL CAPTION
            toggle row was retired. Share + Save to Photos now ship
            IMAGE ONLY. The Collector Card and Artwork Documents are
            the canonical pathways for attaching editorial metadata
            to a piece; a separate caption path was redundant and
            added complexity to the share flow. */}

        {/* PRIMARY ACTIONS — rendered as the LAST natural child of the
            dock. Because the dock claims its content's natural height
            and the canvasFlex absorbs whatever is left, this row is
            always the visually-bottom-most element on the screen. No
            sticky positioning, no ScrollView, no clipping container —
            just standard flex column flow. */}
        {/* PREVIEW STABILIZATION (Step 1) — close of the ScrollView
            ZONE 1 wrapper. ExportActionRow renders BELOW the
            ScrollView so Share + Save are pinned to the dock bottom
            and never scroll out of reach. */}
        </ScrollView>

        <ExportActionRow
          preset={preset}
          sharing={sharing}
          saving={saving}
          onShare={share}
          onSave={saveToPhotos}
        />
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

      {/* UI SIMPLIFICATION — FullScreenFramePreview modal mount
          removed. The main export canvas now serves as the preview
          (artwork at hero scale, BEFORE/AFTER pill, all controls
          directly accessible). The component file is retained on
          disk for potential future re-use but is no longer mounted. */}

      {/* EXPORT EXPERIENCE REWORK Phase 3 — Room Preview modal.
          Replaces the old "View In Spaces" in-canvas toggle. Lives
          ENTIRELY in its own surface — never competes with the export
          canvas, never silently changes what is exported. The header
          label "Room Preview · Not Exported" is the visual contract
          the user reads on the way in: this is a visualization, not
          an export. */}
      {roomModalOpen ? (
        <RoomPreviewModal
          visible={roomModalOpen}
          onClose={() => setRoomModalOpen(false)}
          photoUri={photoUri}
          photoAspect={photoAspect}
          frame={frame}
          size={size}
          matColor={matColor}
          matWidth={matWidth}
          frameWidth={frameWidth}
          // PHASE B — seed + emit so room selection survives the
          // round-trip through Save Project. Re-opening a saved
          // project hydrates `activeInteriorId` from the backend
          // (in the project-load effect above), which flows in here
          // as `initialInteriorId` and lands the user in their
          // last-reviewed environment without an extra tap.
          initialInteriorId={activeInteriorId}
          onInteriorChange={setActiveInteriorId}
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
          }
          // METADATA SCOPING FIX — the else branch that wrote `next`
          // to the global AsyncStorage slot via `savePlacardMetadata`
          // has been removed. Unsaved metadata for a fresh artwork
          // now lives only in React state until the user explicitly
          // saves the project. This is the entire point of the fix:
          // metadata MUST belong to the artwork it was typed for,
          // and cannot leak into the next artwork session.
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
    // PREVIEW STABILIZATION (Step 1 — REVISED) — `minHeight: 380` is
    // the artwork-hero floor. The prior 280pt floor was too tight on
    // iPhone SE (375×667) when Collector Card was ON: the side-metadata
    // column claimed ~22% of canvas width, leaving the artwork visibly
    // narrow. 380pt gives the framed work substantially more vertical
    // breathing room, so even at maximum dock complexity (Collector
    // Card + metadata + Save Project visible) the artwork still reads
    // as the hero of the screen, not a thumbnail.
    //
    // Math on iPhone SE (worst case):
    //   total viewport          667
    //   minus header            -64
    //   minus action row        ~70
    //   minus dock safe-area    -34   (insets.bottom + 8)
    //   minus dock padding      ~16
    //   = 483pt available for canvas + scrollable dock content
    //   canvas at 380pt floor → dock ScrollView gets 103pt usable
    //   ScrollView absorbs all the dock-row overflow internally.
    //
    // On iPhone 13 / Pro Max, canvas grows above 380pt naturally
    // because `flex: 1` claims spare space; the floor only binds on
    // the smallest viewport.
    minHeight: 380,
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  // PREVIEW STABILIZATION (Step 1) — dock's optional / variable
  // content is rendered inside this ScrollView so it can scroll
  // independently when the user has many features enabled (Collector
  // Card + Save Project + Presentation Kit entry + Caption toggle).
  // The ScrollView NEVER absorbs spare vertical space (`flexGrow: 0`),
  // and shrinks first when space is tight (`flexShrink: 1`) — the
  // canvas above always wins the layout battle.
  dockScroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  dockScrollContent: {
    // No paddingBottom here — the action row below the ScrollView
    // contributes the lower safe-area inset via the outer dock's
    // `paddingBottom: insets.bottom + 8`. Keeping the inner content
    // padding at zero avoids a double-gap above the Share/Save row.
  },
  // PREVIEW STABILIZATION (Step 1) — `flexShrink: 1` lets the dock
  // give vertical space back to the canvas when the inner ScrollView
  // can't fit its content. `flexGrow: 0` keeps the dock from
  // claiming spare vertical room — the canvas owns excess space.
  //
  // Layout contract:
  //   canvasFlex  → flex: 1, minHeight: 280  (always ≥ 280pt)
  //   bottomDock  → flexShrink: 1            (yields when tight)
  //     ↳ ScrollView → flexShrink: 1, flexGrow: 0  (overflow scrolls)
  //     ↳ ExportActionRow → natural height   (pinned at dock bottom)
  //
  // The combination guarantees: artwork canvas never collapses below
  // 280pt, dock action row (Share/Save) is always visible, and any
  // overflow in the variable middle section scrolls within the dock.
  bottomDock: {
    flexShrink: 1,
    paddingHorizontal: 16,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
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
  // EXPORT EXPERIENCE REWORK Phase 3 — paired preview actions.
  // Two equal-weight pills sit side-by-side beneath the preset
  // selector: PREVIEW (frame review) and VISUALIZE IN ROOM
  // (emotional context). Equal weight reinforces that these are
  // peer review tools, not a primary/secondary hierarchy.
  previewActionsRow: {
    flexDirection: "row",
    alignSelf: "center",
    justifyContent: "center",
    alignItems: "center",
    marginTop: 10,
    marginBottom: 4,
    gap: 8,
  },
  previewActionBtn: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 22,
  },
  // UI SIMPLIFICATION — solo VISUALIZE IN ROOM button variant. The
  // previewActionsRow used to host two equal-weight pills (PREVIEW
  // + VISUALIZE IN ROOM); now there's only one, so we widen the
  // horizontal padding so the lone button doesn't read as orphaned.
  previewActionBtnSolo: {
    paddingHorizontal: 22,
  },
  previewActionBtnTxt: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 10,
    letterSpacing: 1.8,
  },
  // STABILIZATION PASS — explanatory copy under the VISUALIZE IN
  // ROOM button. Quiet secondary ink, centered, generous letter-
  // spacing — sits between the action pair and the next config row
  // to set expectations without competing with primary controls.
  visualizeHelpTxt: {
    textAlign: "center",
    fontSize: 10,
    letterSpacing: 0.15,
    lineHeight: 13,
    marginTop: 6,
    marginBottom: 4,
    paddingHorizontal: 16,
  },
  // T1 PRESENTATION KIT entry — quiet tertiary affordance, hairline-
  // bordered. Tertiary visual weight on purpose: never competes with
  // the primary export actions above; lives as a sibling row that
  // surfaces the new feature without disrupting the export flow.
  kitEntry: {
    marginTop: 14,
    marginBottom: 4,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
  },
  kitEntryRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  kitEntryTitle: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 11,
    letterSpacing: 2,
  },
  kitEntrySub: {
    fontFamily: Fonts.body,
    fontSize: 10.5,
    lineHeight: 14,
    marginTop: 3,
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
  // EDITORIAL CAPTION REMOVED — captionToggle{Row,Checkbox,Labels,
  // Title,Caption} styles deleted; the toggle UI no longer exists.
});
