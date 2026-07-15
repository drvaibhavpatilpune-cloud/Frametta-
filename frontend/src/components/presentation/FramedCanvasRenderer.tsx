/**
 * FramedCanvasRenderer — Presentation Hub mode renderer for
 * `engine: "framed-canvas"`. Powers three modes:
 *
 *   • Frame Only             — clean archival composition
 *   • Museum Presentation    — gallery-grade lighting/spacing,
 *                              non-destructive "museum mat" toggle
 *   • Collector Presentation — auction-house plate + collector card
 *
 * All three modes share the same engine and reuse the existing
 * `FramedPhoto` renderer. Only the surrounding "canvas" (background,
 * margins, optional plaque / collector card) changes per mode.
 *
 * Non-destructive contract (per user spec):
 *   The user's persisted frame, mat width, and artwork proportions
 *   are NEVER mutated by this renderer. Museum mode's "Apply Museum
 *   Recommended Mat" is a preview-only override held in local state
 *   — the original mat width is restored when the user exits the
 *   hub or unticks the toggle.
 */
import React, { useMemo, useState, useRef, useCallback } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Dimensions,
  Platform,
  Alert,
  ActivityIndicator,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { captureRef } from "react-native-view-shot";

import { Colors, Fonts } from "@/src/lib/theme";
import { exportBus } from "@/src/lib/exportBus";
import FramedPhoto from "@/src/components/FramedPhoto";
import PinchableStage from "@/src/components/presentation/PinchableStage";

export type FramedCanvasMode = "frame-only" | "museum" | "collector";

type ModeSpec = {
  canvas: string;
  ink: string;
  inkSubtle: string;
  marginScale: number;
  showPlaque: boolean;
  showCollectorCard: boolean;
  museumMatMultiplier: number;
};

const MODE_SPECS: Record<FramedCanvasMode, ModeSpec> = {
  "frame-only": {
    canvas: "#F4EFE6",
    ink: "#2A2926",
    inkSubtle: "#7A766E",
    marginScale: 1.0,
    showPlaque: false,
    showCollectorCard: false,
    museumMatMultiplier: 1.0,
  },
  museum: {
    canvas: "#E9E5DA",
    ink: "#1F1E1B",
    inkSubtle: "#6E6A60",
    marginScale: 1.10,
    showPlaque: true,
    showCollectorCard: false,
    museumMatMultiplier: 1.4,
  },
  collector: {
    canvas: "#D8D4CC",
    ink: "#2E2D29",
    inkSubtle: "#7A766E",
    marginScale: 1.04,
    showPlaque: false,
    showCollectorCard: true,
    museumMatMultiplier: 1.0,
  },
};

const WINDOW_W = Dimensions.get("window").width;
const HERO_W = Math.min(WINDOW_W - 32, 560);
// Unified hub hero ratio — see matching constant in RoomSceneRenderer.
const HERO_RATIO = 1.20;
const HERO_H = Math.round(HERO_W * HERO_RATIO);

/**
 * ── Multi-tiered bevel palettes (Sprint 2026-06-29) ────────────────
 *
 * Point-3 realism upgrade — three flagship materials now paint a
 * distinct **top highlight** and **bottom bevel** strip on top of
 * the existing `FramedPhoto` band so the frame reads with physical
 * depth (top-light key, gravity-anchored underside) instead of a
 * single flat band.
 *
 * The palette values are hand-tuned against the base moulding colour:
 *   • `topHighlight`   — 8-12% lighter, low-alpha rgba so the underlying
 *                        band colour still reads through the strip.
 *   • `bottomBevel`    — 20-25% darker, higher-alpha so the "grounded"
 *                        edge line is unmistakable.
 *
 * We accept the underscored aliases (`natural_oak`, `brushed_gold`,
 * `gallery_white_canvas`) that the design spec used AND the actual
 * catalogue hyphenated slugs (`natural-oak`, `brushed-gold`,
 * `gallery-white-canvas`). Anything else falls through to `null`,
 * which means the enhancement is a no-op for other materials.
 */
type BevelPalette = {
  topHighlight: string;
  bottomBevel: string;
  /** Strip thickness in px. Sized to be visible on the ~14-22 px
   *  catalogue moulding widths without overwhelming the face. */
  stripPx: number;
};

function computeBevelPalette(
  materialRaw: string | null | undefined,
): BevelPalette | null {
  if (!materialRaw) return null;
  // Normalise both underscored + hyphenated forms.
  const material = materialRaw.toLowerCase().replace(/_/g, "-");
  switch (material) {
    case "natural-oak":
      // Warm honey moulding — top pale-cream highlight, bottom
      // grounded coffee bevel.
      return {
        topHighlight: "rgba(255, 240, 210, 0.55)",
        bottomBevel: "rgba(70, 45, 20, 0.55)",
        stripPx: 3,
      };
    case "brushed-gold":
      // Cool antique gold — top champagne shimmer, bottom bronze
      // shadow to keep the metallic feel from flattening.
      return {
        topHighlight: "rgba(255, 240, 195, 0.65)",
        bottomBevel: "rgba(90, 60, 15, 0.60)",
        stripPx: 3,
      };
    case "gallery-white-canvas":
      // Pure gallery white — top warm-white highlight, bottom
      // soft-grey bevel so the moulding still holds a silhouette
      // against a cream-toned wall photo.
      return {
        topHighlight: "rgba(255, 255, 255, 0.85)",
        bottomBevel: "rgba(20, 20, 24, 0.30)",
        stripPx: 3,
      };
    case "dark-walnut":
      // Deep espresso-brown moulding — top highlight is a warm
      // caramel so the light-source cue still registers against
      // the dark bass; bottom bevel drops toward near-black so
      // the underside reads with satisfying gravity.
      return {
        topHighlight: "rgba(210, 155, 95, 0.50)",
        bottomBevel: "rgba(10, 6, 3, 0.65)",
        stripPx: 3,
      };
    // ── Bug fix 2026-07-02 ────────────────────────────────────
    //   `matte-black` and `matte-charcoal` used to receive the
    //   bevel-strip treatment too. Gallery Black + Charcoal Black
    //   are intentionally crisp minimalist mouldings — layering
    //   graphite/black highlight+bevel strips on top produced
    //   muddy dark bands that bled inward over the composition.
    //   These are now explicit `null` returns so the strips are
    //   never painted for black-family frames; the material's
    //   own Skia satin/matte overlay in SkiaTemplateCanvas keeps
    //   the frame reading clean.
    case "matte-black":
    case "matte-charcoal":
      return null;
    case "polished-silver":
      // Cool chrome — high-specular top highlight (bright cool
      // white with a whisper of blue) so the moulding reads as
      // reflective, plus a steel-grey bottom bevel that avoids
      // flat black (which would kill the metallic vibe).
      return {
        topHighlight: "rgba(240, 248, 255, 0.75)",
        bottomBevel: "rgba(40, 45, 55, 0.55)",
        stripPx: 3,
      };
    default:
      return null;
  }
}

/**
 * Calibrated drop-shadow spec from the sprint brief. Declared once so
 * the same physical-lift feel is applied consistently and can be
 * grep-audited if design ever revisits the number.
 *
 *   shadowOffset:  { width: 2, height: 4 }
 *   shadowOpacity: 0.35
 *   shadowRadius:  6
 *
 * On iOS the four `shadow*` props are honoured natively. On Android
 * we pair them with `elevation` so the material compositor draws the
 * matching layer shadow. On web (RN-Web) we emit a `boxShadow` mirror
 * that reproduces the same visual weight without triggering the
 * deprecated-`shadow*` console warning.
 */
const CALIBRATED_FRAME_SHADOW = Platform.select({
  ios: {
    shadowColor: "#000",
    shadowOffset: { width: 2, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 6,
  },
  android: {
    // Android ignores shadow* props (deprecated on this platform).
    // `elevation` is the sole channel that produces a real shadow.
    elevation: 10,
  },
  default: {
    // RN-Web accepts CSS boxShadow — mirrors the shadow* pixel weight.
    // Cast through unknown so the RN typedef doesn't reject boxShadow
    // (the property IS accepted by react-native-web at runtime).
    boxShadow: "2px 4px 6px rgba(0,0,0,0.35)",
  },
}) as object;


export type FramedCanvasRendererProps = {
  mode: FramedCanvasMode;
};

export default function FramedCanvasRenderer({ mode }: FramedCanvasRendererProps) {
  const snapshot = exportBus.read();
  const spec = MODE_SPECS[mode];

  // Museum-only — non-destructive preview override of the mat width.
  // ALWAYS resets to original when the user leaves the mode.
  const [museumMatPreview, setMuseumMatPreview] = useState(false);
  const [sharing, setSharing] = useState(false);

  const stageRef = useRef<View | null>(null);
  // Outer ref that wraps the hero stage AND the collector plate
  // when present. captureRef points at this so the shared PNG
  // includes the metadata that lives below the stage. For frame-
  // only and museum modes, the inner stage is the only child so
  // the captured area equals the stage.
  const captureGroupRef = useRef<View | null>(null);

  // Mat width override — preview-only. Falls back to user's
  // persisted mat width when the toggle is off.
  const effectiveMatWidth = useMemo(() => {
    if (!snapshot) return 0;
    const base = snapshot.matWidth ?? snapshot.frame?.matWidth ?? 0;
    if (mode === "museum" && museumMatPreview) {
      return Math.round(base * spec.museumMatMultiplier);
    }
    return base;
  }, [snapshot, mode, museumMatPreview, spec.museumMatMultiplier]);

  const onShare = useCallback(async () => {
    if (!stageRef.current || sharing) return;
    setSharing(true);
    Haptics.selectionAsync().catch(() => {});
    try {
      const uri = await captureRef(captureGroupRef, {
        format: "png",
        quality: 1,
        result: Platform.OS === "web" ? "data-uri" : "tmpfile",
      });
      const stamp = Date.now();
      const stem = `framelab-${mode}-${stamp}`;
      if (Platform.OS === "web") {
        if (typeof document !== "undefined") {
          const a = document.createElement("a");
          a.href = uri as string;
          a.download = `${stem}.png`;
          document.body.appendChild(a);
          a.click();
          a.remove();
        }
      } else {
        const target = `${FileSystem.cacheDirectory}${stem}.png`;
        try {
          await FileSystem.moveAsync({ from: uri as string, to: target });
        } catch {
          // Fall back to copy if move is unsupported on the platform.
          await FileSystem.copyAsync({ from: uri as string, to: target });
        }
        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(target, {
            mimeType: "image/png",
            UTI: "public.png",
            dialogTitle:
              mode === "museum"
                ? "Share Museum Presentation"
                : mode === "collector"
                ? "Share Collector Plate"
                : "Share Frame Only",
          });
        }
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch (e: any) {
      Alert.alert("Couldn't share", e?.message || "Please try again.");
    } finally {
      setSharing(false);
    }
  }, [mode, sharing]);

  if (!snapshot) {
    return (
      <View style={styles.empty}>
        <Text style={styles.emptyTxt}>No artwork in session. Return to the editor.</Text>
      </View>
    );
  }

  const title = snapshot.metadata?.title?.trim();
  const artist = snapshot.metadata?.artist?.trim();
  const year = snapshot.metadata?.year?.toString().trim();
  const medium = snapshot.metadata?.medium?.trim();
  // Dimensions: prefer the free-form `dimensions` field when set,
  // otherwise compose from the SizePreset (width/height with unit
  // labelled — see SizePreset.unit). Falls back to null when no
  // size context exists.
  const dims =
    snapshot.metadata?.dimensions?.trim() ??
    (snapshot.size
      ? `${Math.round(snapshot.size.width || 0)}×${Math.round(snapshot.size.height || 0)} ${snapshot.size.unit ?? "mm"}`
      : null);

  // Sprint 2026-06-29 Point 3 — resolve the multi-tiered bevel
  // palette from the ACTIVE frame's material. Non-target materials
  // return `null` so the enhancement is a zero-cost no-op on the
  // rest of the catalogue. `bevelActive` is the render gate.
  const bevelPalette = computeBevelPalette(
    (snapshot.frame as unknown as { material?: string | null })?.material,
  );
  const bevelActive = bevelPalette !== null;

  return (
    <View style={styles.root}>
      {/* MODE EYEBROW — unified hub signature (matches RoomScene). */}
      <Text style={styles.modeEyebrow}>
        {mode === "frame-only"
          ? "FRAME ONLY · CLEAN COMPOSITION"
          : mode === "museum"
          ? "MUSEUM PRESENTATION · GALLERY LIGHTING"
          : "COLLECTOR PRESENTATION · ARCHIVAL PLATE"}
      </Text>
      {/* CAPTURE GROUP — wraps the stage AND, in collector mode,
          the plate below it. captureRef() renders this whole tree
          into the share PNG. */}
      <View ref={captureGroupRef as any} collapsable={false} style={styles.captureGroup}>
      {/* HERO STAGE — captured for share.
          Layout contract per user spec (2026-06):
            • Frame Only / Museum / Collector all use the same
              fixed HERO_W × HERO_H stage so the captured PNG has
              a deterministic size across modes.
            • Frame is wrapped in PinchableStage. Scale persists
              across mode switches within the presentation session.
            • Collector metadata is OUTSIDE the stage (flow layout
              below) per "metadata must never overlap artwork".
            • Museum plaque stays INSIDE the stage (museum-label
              aesthetic) but PinchableStage caps museum scale at
              1.20 so the frame can't collide with it. */}
      <View
        ref={stageRef as any}
        collapsable={false}
        style={[
          styles.stage,
          { width: HERO_W, height: HERO_H, backgroundColor: spec.canvas },
        ]}
        testID={`framed-canvas-stage-${mode}`}
      >
        <PinchableStage modeId={mode} style={styles.frameWrap}>
          {/* ── Point-3 realism wrapper ────────────────────────────
              Multi-tiered nested containers + calibrated drop
              shadow. Outer wrapper carries the shadow so the frame
              physically lifts off the wall photo. Inner absolutely-
              positioned strips paint the top highlight + bottom
              bevel on top of `FramedPhoto`'s existing band, without
              touching FramedPhoto's own layout. */}
          <View
            style={[styles.calibratedFrame, CALIBRATED_FRAME_SHADOW]}
            testID={`framed-canvas-shadow-${mode}`}
          >
            <FramedPhoto
              photoUri={snapshot.photoUri}
              frame={snapshot.frame}
              containerWidth={Math.round(HERO_W * 0.66)}
              aspect={snapshot.photoAspect || 1}
              matWidth={effectiveMatWidth}
              matColor={snapshot.matColor}
              frameWidth={snapshot.frameWidth}
              photoAspect={snapshot.photoAspect}
              showShadow={false}
              showGlassReflection={false}
            />
            {/* Bevel strips are pointer-events transparent so any
                pinch / drag gestures propagate to PinchableStage. */}
            {bevelActive && bevelPalette ? (
              <>
                <View
                  pointerEvents="none"
                  testID={`framed-canvas-bevel-top-${mode}`}
                  style={[
                    styles.bevelStrip,
                    styles.bevelStripTop,
                    {
                      height: bevelPalette.stripPx,
                      backgroundColor: bevelPalette.topHighlight,
                    },
                  ]}
                />
                <View
                  pointerEvents="none"
                  testID={`framed-canvas-bevel-bottom-${mode}`}
                  style={[
                    styles.bevelStrip,
                    styles.bevelStripBottom,
                    {
                      height: bevelPalette.stripPx,
                      backgroundColor: bevelPalette.bottomBevel,
                    },
                  ]}
                />
              </>
            ) : null}
          </View>
        </PinchableStage>

        {/* Museum plaque (mode-specific). Stays inside the stage
            by design — PinchableStage caps museum scale at 1.20
            so the frame can never collide with the plaque. */}
        {spec.showPlaque ? (
          <View style={[styles.plaque, { borderColor: "rgba(0,0,0,0.18)" }]}>
            <Text style={[styles.plaqueTitle, { color: spec.ink }]} numberOfLines={1}>
              {title || "Untitled"}
            </Text>
            {artist ? (
              <Text style={[styles.plaqueArtist, { color: spec.inkSubtle }]} numberOfLines={1}>
                {artist}
                {year ? ` · ${year}` : ""}
              </Text>
            ) : null}
            {medium ? (
              <Text style={[styles.plaqueMedium, { color: spec.inkSubtle }]} numberOfLines={1}>
                {medium}
                {dims ? ` · ${dims}` : ""}
              </Text>
            ) : null}
          </View>
        ) : null}
      </View>

      {/* COLLECTOR PLATE — flow layout BELOW the stage (no overlap
          with frame/artwork allowed per spec). Captured along
          with the stage by the share path because the ref wraps
          both stage and plate in stageBoxRef. */}
      {spec.showCollectorCard ? (
        <View style={[styles.collectorCardOutside, { borderColor: "rgba(0,0,0,0.22)" }]}>
          <Text style={[styles.collectorEyebrow, { color: spec.inkSubtle }]}>
            COLLECTOR PLATE
          </Text>
          <Text style={[styles.collectorTitle, { color: spec.ink }]} numberOfLines={2}>
            {title || "Untitled"}
          </Text>
          <View style={styles.collectorRow}>
            <Text style={[styles.collectorMeta, { color: spec.inkSubtle }]}>ARTIST</Text>
            <Text style={[styles.collectorVal, { color: spec.ink }]} numberOfLines={1}>
              {artist || "—"}
            </Text>
          </View>
          <View style={styles.collectorRow}>
            <Text style={[styles.collectorMeta, { color: spec.inkSubtle }]}>YEAR</Text>
            <Text style={[styles.collectorVal, { color: spec.ink }]} numberOfLines={1}>
              {year || "—"}
            </Text>
          </View>
          <View style={styles.collectorRow}>
            <Text style={[styles.collectorMeta, { color: spec.inkSubtle }]}>MEDIUM</Text>
            <Text style={[styles.collectorVal, { color: spec.ink }]} numberOfLines={1}>
              {medium || "—"}
            </Text>
          </View>
          <View style={styles.collectorRow}>
            <Text style={[styles.collectorMeta, { color: spec.inkSubtle }]}>DIMENSIONS</Text>
            <Text style={[styles.collectorVal, { color: spec.ink }]} numberOfLines={1}>
              {dims || "—"}
            </Text>
          </View>
        </View>
      ) : null}
      </View>
      {/* END capture group */}

      {/* MUSEUM-ONLY — non-destructive mat width toggle. */}
      {mode === "museum" ? (
        <TouchableOpacity
          onPress={() => {
            Haptics.selectionAsync().catch(() => {});
            setMuseumMatPreview((p) => !p);
          }}
          style={[
            styles.museumToggle,
            museumMatPreview && styles.museumToggleActive,
          ]}
          activeOpacity={0.85}
          testID="museum-mat-toggle"
        >
          <Ionicons
            name={museumMatPreview ? "checkbox" : "square-outline"}
            size={14}
            color={museumMatPreview ? Colors.accent : Colors.textSecondary}
          />
          <Text
            style={[
              styles.museumToggleText,
              museumMatPreview && { color: Colors.accent },
            ]}
          >
            APPLY MUSEUM RECOMMENDED MAT
          </Text>
        </TouchableOpacity>
      ) : null}

      {/* Mode-specific helper copy. */}
      <Text style={styles.helperCopy}>
        {mode === "frame-only"
          ? "Pure framing preview. Your exact frame and mat — preserved."
          : mode === "museum"
          ? museumMatPreview
            ? "Museum mat is a preview-only override. Your saved mat is unchanged."
            : "Gallery-grade lighting and spacing. Frame and mat preserved."
          : "Auction-house plate with artist, title, year, medium, dimensions."}
      </Text>

      {/* SHARE — primary CTA. */}
      <View style={styles.actionRow}>
        <TouchableOpacity
          onPress={onShare}
          disabled={sharing}
          style={[styles.shareBtn, sharing && styles.shareBtnDisabled]}
          activeOpacity={0.85}
          testID={`framed-canvas-share-${mode}`}
        >
          {sharing ? (
            <ActivityIndicator color="#1A1612" />
          ) : (
            <Ionicons name="share-outline" size={14} color="#1A1612" />
          )}
          <Text style={styles.shareBtnText}>{sharing ? "PREPARING" : "SHARE"}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { alignItems: "center", paddingBottom: 24 },
  modeEyebrow: {
    color: Colors.accent,
    fontFamily: Fonts.bodyMedium,
    fontSize: 9,
    letterSpacing: 2.6,
    marginBottom: 10,
    marginTop: 2,
  },
  stage: {
    borderRadius: 4,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 18,
    overflow: "hidden",
  },
  frameWrap: {
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 8,
  },
  // ── Point-3 realism styles (sprint 2026-06-29) ──
  // The calibrated wrapper carries the outer drop shadow declared
  // in CALIBRATED_FRAME_SHADOW. Kept as a bare block so both the
  // FramedPhoto and the bevel strips share the same rounded footprint
  // when the moulding uses a radius (currently 0 for archival crop
  // but future-proof).
  calibratedFrame: {
    position: "relative",
    alignItems: "center",
    justifyContent: "center",
  },
  // Bevel strip base — pointer-events transparent so the strip
  // decorates the moulding without swallowing pinch/drag gestures.
  bevelStrip: {
    position: "absolute",
    left: 0,
    right: 0,
    zIndex: 3,
  },
  // Top strip: pinned to the top edge of the calibrated frame
  // wrapper. Because FramedPhoto lays out inside the wrapper with
  // zero padding of its own, this sits directly over the top face
  // of the moulding.
  bevelStripTop: {
    top: 0,
  },
  // Bottom strip: mirror of the top strip, pinned to the bottom.
  bevelStripBottom: {
    bottom: 0,
  },
  plaque: {
    position: "absolute",
    bottom: 18,
    left: "12%",
    right: "12%",
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: "rgba(255,255,255,0.65)",
    borderWidth: 1,
  },
  plaqueTitle: {
    fontFamily: Fonts.display,
    fontSize: 13,
    letterSpacing: 0.4,
    textAlign: "center",
  },
  plaqueArtist: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 9,
    letterSpacing: 1.6,
    textAlign: "center",
    marginTop: 3,
  },
  plaqueMedium: {
    fontFamily: Fonts.body,
    fontSize: 9,
    textAlign: "center",
    marginTop: 1,
  },
  collectorCardOutside: {
    // BELOW the stage (flow layout). Width matches the stage so
    // the captured PNG reads as a unified frame+plate composition.
    width: HERO_W,
    marginTop: 14,
    padding: 14,
    backgroundColor: "rgba(255,255,255,0.92)",
    borderWidth: 1,
  },
  captureGroup: {
    alignItems: "center",
    marginBottom: 18,
  },
  collectorEyebrow: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 8,
    letterSpacing: 1.8,
    marginBottom: 6,
  },
  collectorTitle: {
    fontFamily: Fonts.display,
    fontSize: 12,
    marginBottom: 8,
  },
  collectorRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: 2,
    gap: 6,
  },
  collectorMeta: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 8,
    letterSpacing: 1.4,
  },
  collectorVal: {
    flex: 1,
    fontFamily: Fonts.body,
    fontSize: 9,
    textAlign: "right",
  },
  museumToggle: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    marginBottom: 12,
  },
  museumToggleActive: {
    borderColor: Colors.accent,
    backgroundColor: "rgba(196,162,101,0.08)",
  },
  museumToggleText: {
    color: Colors.textSecondary,
    fontFamily: Fonts.bodyMedium,
    fontSize: 10,
    letterSpacing: 1.8,
  },
  helperCopy: {
    color: Colors.textMuted,
    fontFamily: Fonts.body,
    fontSize: 11,
    textAlign: "center",
    paddingHorizontal: 32,
    marginBottom: 14,
  },
  actionRow: { flexDirection: "row", gap: 12 },
  shareBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    minWidth: 200,
    paddingHorizontal: 26,
    paddingVertical: 12,
    backgroundColor: Colors.accent,
  },
  shareBtnDisabled: { opacity: 0.5 },
  shareBtnText: {
    color: "#1A1612",
    fontFamily: Fonts.bodyMedium,
    fontSize: 11,
    letterSpacing: 2.2,
  },
  empty: { padding: 48, alignItems: "center" },
  emptyTxt: { color: Colors.textMuted, fontFamily: Fonts.body, fontSize: 13 },
});
