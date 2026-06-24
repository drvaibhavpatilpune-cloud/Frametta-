/**
 * BeforeAfterSlider.tsx — interactive reveal slider (sprint
 * 2026-06-23-x, Phase 1 polish).
 *
 * Renders two stacked layers — a "before" image (the empty wall the
 * user uploaded) underneath an "after" composite (the wall with the
 * recommended artwork digitally hung on it). The user drags a gold
 * vertical divider left/right to peel the "after" overlay back and
 * reveal the original "before" wall.
 *
 * Implementation notes:
 *
 *  • Both layers are absolutely-positioned children of a relatively-
 *    positioned container that auto-sizes to a 4:3 aspect ratio
 *    (matches the phone-camera native ratio). The container reads
 *    its actual pixel width via `onLayout` and writes it to a
 *    `containerW` shared value so the pan gesture can clamp with
 *    zero round-trips back to the JS thread.
 *
 *  • Drag state is a single `progress` SharedValue ∈ [0, 1]. The
 *    "after" wrapper's animated `width` is derived as
 *    `progress * containerW`. Because the inner content has its own
 *    fixed `width: containerW`, the changing wrapper width acts as a
 *    pure clip — the underlying wall photo never re-flows or scales.
 *
 *  • Pan gesture uses the modern `Gesture.Pan()` (RN GH ≥ 2) +
 *    `runOnUI`-driven `useAnimatedStyle`, so the entire interaction
 *    runs on the UI thread with no JS-thread bridge crossings.
 *
 *  • Default to `progress = 0.5` so the divider lands mid-frame on
 *    first render, giving the user an immediate visual cue.
 *
 * The "after" composite is a lightweight RN overlay (wall image
 * background + framed artwork at ~28 % of wall width, black border).
 * For Phase 2 / 3 we can swap this RN overlay out for a Skia render
 * pass that uses the actual recommended frame moulding — but this
 * passes the bar for Phase-1 social-share virality.
 */
import React, { useCallback, useState } from "react";
import { View, Text, StyleSheet, Platform } from "react-native";
import { Image } from "expo-image";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  runOnJS,
} from "react-native-reanimated";
import type { PreviewFrameStyle } from "@/src/lib/framesApi";
import { CATALOG_BASELINE_MOULDING_PX } from "@/src/lib/framesApi";

// Theme tokens kept inline for the same dependency-light reasons
// noted in AIDesigner.tsx.
const GOLD = "#D6B475";
const GOLD_GLOW = "rgba(214,180,117,0.32)";
const FRAME_BLACK_FALLBACK = "#0E0F11";
const HANDLE_SIZE = 36;
const HANDLE_RING = 2;
const DIVIDER_W = 2;

/** Drop-shadow recipes per surface finish. Matte gets a soft, slightly
 *  diffuse contact shadow; satin gets a deeper "lacquered" cast;
 *  gloss gets the strongest spread to mimic the high-spec sheen
 *  bouncing light onto the wall. Single source of truth so any
 *  Phase-2 finish additions just extend this map. */
const FINISH_BOX_SHADOW: Record<
  "matte" | "satin" | "gloss",
  string
> = {
  matte: "0px 5px 12px 0px rgba(0,0,0,0.42)",
  satin: "0px 7px 16px 0px rgba(0,0,0,0.52)",
  gloss: "0px 9px 22px 0px rgba(0,0,0,0.60)",
};

export type BeforeAfterSliderProps = {
  /** URI for the "before" image — typically the empty-wall photo. */
  beforeUri: string;
  /** URI for the artwork the user wants to hang on the wall. */
  artworkUri: string;
  /**
   * Live catalogue-derived frame style. Drives the moulding colour,
   * thickness (relative to {@link CATALOG_BASELINE_MOULDING_PX}),
   * the inner liner trim, and the surface-finish drop shadow. When
   * `undefined`, the slider falls back to a sensible default matte
   * black moulding so it still renders on first paint while the
   * frame catalog is in flight.
   */
  frame?: PreviewFrameStyle;
  /**
   * Optional artwork-in-frame width as a fraction of container width.
   * Defaults to 0.28 — matches a real-world artwork that occupies
   * ~25-30 % of the wall above a sofa, per typical interior-design
   * proportion guidelines.
   */
  artworkWidthRatio?: number;
  /**
   * Vertical centering offset of the framed artwork in the "after"
   * composite, expressed as a fraction of container height. 0 = top,
   * 1 = bottom, 0.5 = centred. Defaults to 0.42 so the painting
   * lands slightly above optical centre — the eye-level rule.
   */
  artworkCenterY?: number;
  /** Container aspect ratio — width:height. Defaults to 4:3. */
  aspectRatio?: number;
  /** Optional callback fired when the divider is released. */
  onDragEnd?: (progress: number) => void;
};

export default function BeforeAfterSlider({
  beforeUri,
  artworkUri,
  frame,
  artworkWidthRatio = 0.28,
  artworkCenterY = 0.42,
  aspectRatio = 4 / 3,
  onDragEnd,
}: BeforeAfterSliderProps): React.ReactElement {
  // Container width sourced from layout; we keep both a JS copy
  // (for non-animated children that need pixel maths) and a UI-thread
  // shared value (for the gesture handler).
  const [containerWPx, setContainerWPx] = useState(0);
  const containerW = useSharedValue(0);

  // Drag state. `progress` is the visible reveal — 0 = "before"
  // fully revealed, 1 = "after" fully revealed.
  const progress = useSharedValue(0.5);
  // Snapshot of `progress` at the start of each pan, used to derive
  // an absolute target inside `onUpdate` without losing precision.
  const startProgress = useSharedValue(0.5);

  const onLayout = useCallback(
    (e: { nativeEvent: { layout: { width: number } } }) => {
      const w = e.nativeEvent.layout.width;
      if (w > 0) {
        setContainerWPx(w);
        containerW.value = w;
      }
    },
    [containerW],
  );

  // Pan gesture — runs entirely on the UI thread.
  const pan = Gesture.Pan()
    .onBegin(() => {
      "worklet";
      startProgress.value = progress.value;
    })
    .onUpdate((e) => {
      "worklet";
      if (containerW.value <= 0) return;
      const delta = e.translationX / containerW.value;
      const next = startProgress.value + delta;
      // Clamp [0.04, 0.96] so the user can never push the divider
      // fully off-screen and lose the handle.
      progress.value = Math.max(0.04, Math.min(0.96, next));
    })
    .onEnd(() => {
      "worklet";
      // Soft spring re-snap on release if the user lands very close
      // to either edge, so the divider rests on a clean position.
      if (progress.value < 0.08) {
        progress.value = withSpring(0.08, { damping: 18, stiffness: 200 });
      } else if (progress.value > 0.92) {
        progress.value = withSpring(0.92, { damping: 18, stiffness: 200 });
      }
      if (onDragEnd) runOnJS(onDragEnd)(progress.value);
    });

  // Animated styles. All derived on the UI thread.
  const afterClipStyle = useAnimatedStyle(() => {
    return {
      width: progress.value * containerW.value,
    };
  });
  const dividerStyle = useAnimatedStyle(() => {
    return {
      left: progress.value * containerW.value - DIVIDER_W / 2,
    };
  });
  const handleStyle = useAnimatedStyle(() => {
    return {
      left: progress.value * containerW.value - HANDLE_SIZE / 2,
    };
  });

  // Compute static layout for the framed artwork inside the
  // "after" composite. Done in JS once `containerWPx` is known so
  // we don't recompute per-frame. Math happens once per layout.
  const ready = containerWPx > 0;
  const containerH = containerWPx / aspectRatio;
  const artW = containerWPx * artworkWidthRatio;
  // We don't know the artwork's true aspect ratio without measuring
  // it — assume 4:5 portrait (common print aspect). When real ratio
  // is known (post-pickAndCompress), pass it in via a future prop.
  const artH = artW * 1.25;
  const artLeft = (containerWPx - artW) / 2;
  const artTop = artworkCenterY * containerH - artH / 2;

  // ── Catalogue-driven frame styling. Every visual property below
  //    is derived from the live `/api/frames` row, so swapping the
  //    AI-recommended frame swaps the preview render in lockstep
  //    with the canonical catalog. Fall-backs only apply when the
  //    catalog is still loading or returned no match.
  const frameColor = frame?.colorHex ?? FRAME_BLACK_FALLBACK;
  // Convert catalog mouldingWidthPx → preview stroke thickness.
  // A 14 px (baseline) moulding renders at ~`artW * 0.045` which
  // is the visually-balanced thickness for a 4:3 wall preview;
  // wider mouldings (gallery-black-wide @ 22 px) scale up
  // proportionally; thin floats (≤ 8 px) scale down. Math clamped
  // to a 4-px floor so even pencil-thin mouldings remain crisp.
  const baseThickness = artW * 0.045;
  const widthRatio =
    (frame?.mouldingWidthPx ?? CATALOG_BASELINE_MOULDING_PX) /
    CATALOG_BASELINE_MOULDING_PX;
  const frameThickness = Math.max(4, baseThickness * widthRatio);
  // Inner liner: only render when the catalog says so (linerWidth > 0).
  const linerThickness =
    frame && frame.linerWidth > 0 && frame.linerColor
      ? Math.max(1, baseThickness * (frame.linerWidth / CATALOG_BASELINE_MOULDING_PX))
      : 0;
  // Float-frame air gap — visible breathing room between moulding
  // and artwork. Catalog stores in catalog-px; scale identically.
  const floatGap =
    frame && frame.floatGap > 0
      ? Math.max(2, baseThickness * (frame.floatGap / CATALOG_BASELINE_MOULDING_PX))
      : 0;
  // Drop shadow keyed by surface finish.
  const finishShadow = FINISH_BOX_SHADOW[frame?.finish ?? "matte"];

  return (
    <View style={styles.outer}>
      {/* The clamping container that gives both layers a shared
          pixel width / height. Aspect-ratio CSS keeps us responsive
          to phone widths from 320 → 480 px. */}
      <View
        onLayout={onLayout}
        style={[styles.container, { aspectRatio }]}
        accessibilityLabel="Before and after wall preview slider"
      >
        {/* ─── "Before" layer (empty wall photo) ─── */}
        <Image
          source={{ uri: beforeUri }}
          style={StyleSheet.absoluteFillObject}
          contentFit="cover"
          transition={120}
        />
        {/* "BEFORE" badge in the bottom-left of the before layer. */}
        <View style={[styles.badge, styles.badgeBefore]}>
          <Text style={styles.badgeText}>BEFORE</Text>
        </View>

        {/* ─── "After" layer — width-animated wrapper that clips
                a full-size composite. The wrapper's `width` shrinks
                or grows based on `progress`; the inner content has
                its own fixed width so the underlying composite
                never reflows/scales. */}
        {ready ? (
          <Animated.View
            style={[
              StyleSheet.absoluteFillObject,
              styles.afterClip,
              afterClipStyle,
            ]}
            pointerEvents="none"
          >
            <View
              style={{
                width: containerWPx,
                height: containerH,
                position: "absolute",
                left: 0,
                top: 0,
              }}
            >
              <Image
                source={{ uri: beforeUri }}
                style={StyleSheet.absoluteFillObject}
                contentFit="cover"
                transition={120}
              />
              {/* ── Framed artwork overlay. Stack from outside in:
                    1. outer moulding (border + finish-driven shadow)
                    2. inner liner trim (catalog-conditional)
                    3. mat / float gap (only when floatGap > 0)
                    4. artwork image
                    Every layer is catalog-driven; absent fields
                    collapse cleanly to nothing. */}
              <View
                style={[
                  styles.frame,
                  {
                    width: artW,
                    height: artH,
                    left: artLeft,
                    top: artTop,
                    borderWidth: frameThickness,
                    borderColor: frameColor,
                    boxShadow: finishShadow,
                  },
                ]}
              >
                <View
                  style={{
                    flex: 1,
                    // Inner liner trim — only when catalog says so.
                    borderWidth: linerThickness,
                    borderColor: frame?.linerColor ?? "transparent",
                    // Float-frame breathing room: when > 0, the
                    // artwork floats inside the moulding with a
                    // visible mat gap. Backed by the canonical
                    // catalogue `matColor` placeholder for now —
                    // Phase 2 will swap to the AI-suggested mat hex.
                    padding: floatGap,
                    backgroundColor:
                      floatGap > 0
                        ? "#F5F2E9"
                        : "transparent",
                  }}
                >
                  <Image
                    source={{ uri: artworkUri }}
                    style={StyleSheet.absoluteFillObject}
                    contentFit="cover"
                    transition={120}
                  />
                </View>
              </View>
              {/* "AFTER" badge */}
              <View style={[styles.badge, styles.badgeAfter]}>
                <Text style={styles.badgeText}>AFTER</Text>
              </View>
            </View>
          </Animated.View>
        ) : null}

        {/* ─── Divider line + drag handle. Both are gesture-driven
                via the shared progress; both sit above both image
                layers so the user can grab the handle anywhere. */}
        {ready ? (
          <>
            <Animated.View
              style={[styles.divider, dividerStyle]}
              pointerEvents="none"
            />
            <GestureDetector gesture={pan}>
              <Animated.View style={[styles.handleHit, handleStyle]}>
                <View style={styles.handle}>
                  <Text style={styles.handleArrows}>‹ ›</Text>
                </View>
              </Animated.View>
            </GestureDetector>
          </>
        ) : null}
      </View>

      {/* Caption — surface the live frame name + tone so users see
          which catalog row is driving the render. */}
      <Text style={styles.hint}>
        {frame
          ? `Previewing in ${frame.name} · ${frame.finish}`
          : "Drag the gold handle to reveal"}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: {
    width: "100%",
  },
  container: {
    width: "100%",
    backgroundColor: "#1A1B1E",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#2A2D32",
    overflow: "hidden",
    position: "relative",
  },
  afterClip: {
    overflow: "hidden",
    // The wrapper itself has zero `left/right`; only its `width`
    // animates. Children render full-size and get clipped here.
    left: 0,
    top: 0,
    height: "100%",
  },
  frame: {
    position: "absolute",
    backgroundColor: "#F5F2E9",
    // Finish-driven drop shadow is now applied INLINE per-render
    // via `FINISH_BOX_SHADOW[frame.finish]`, so the moulding's
    // surface treatment (matte/satin/gloss) authentically shifts the
    // shadow strength. Keep this entry empty to avoid a static
    // shadow stacking on top of the dynamic one.
  },
  divider: {
    position: "absolute",
    top: 0,
    bottom: 0,
    width: DIVIDER_W,
    backgroundColor: GOLD,
    boxShadow: `0px 0px 8px 0px ${GOLD_GLOW}`,
  },
  handleHit: {
    position: "absolute",
    top: "50%",
    width: HANDLE_SIZE,
    height: HANDLE_SIZE,
    marginTop: -HANDLE_SIZE / 2,
    alignItems: "center",
    justifyContent: "center",
    // Increase tappable area without enlarging the visible handle.
    transform: [{ scale: 1 }],
  },
  handle: {
    width: HANDLE_SIZE,
    height: HANDLE_SIZE,
    borderRadius: HANDLE_SIZE / 2,
    backgroundColor: GOLD,
    borderWidth: HANDLE_RING,
    borderColor: "#FFF8E7",
    alignItems: "center",
    justifyContent: "center",
    boxShadow: "0px 4px 10px 0px rgba(0,0,0,0.55)",
  },
  handleArrows: {
    color: "#0E0F11",
    fontSize: 14,
    fontWeight: "900",
    letterSpacing: 1.5,
    marginTop: Platform.OS === "ios" ? -1 : 0,
  },
  badge: {
    position: "absolute",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
    backgroundColor: "rgba(14,15,17,0.78)",
  },
  badgeBefore: {
    bottom: 10,
    left: 10,
  },
  badgeAfter: {
    bottom: 10,
    right: 10,
    backgroundColor: "rgba(214,180,117,0.95)",
  },
  badgeText: {
    color: "#F2F1EE",
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 1.4,
  },
  hint: {
    color: "#9AA0A6",
    fontSize: 11,
    textAlign: "center",
    marginTop: 8,
    letterSpacing: 0.4,
  },
});
