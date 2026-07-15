/**
 * Phase 1 — Mandatory in-app artwork cropper.
 *
 * Inserted between the image picker and the Skia template canvas so
 * the user can trim away floors, sketchbook bindings, table edges,
 * or any other off-painting content before their work is warped
 * into a template frame.
 *
 * Design constraints (per directive 2026-06-12-c):
 *   * Lightweight, Expo Go compatible — uses expo-image-manipulator
 *     to perform the crop and PanResponder for the bounding-box
 *     drag (no native modules, no Reanimated worklets).
 *   * Free-form aspect ratio — the box can be any rectangle.
 *   * Mandatory step — the parent decides when to dismiss; this
 *     modal never short-circuits straight back without a cropped
 *     result.
 *
 * Geometry contract:
 *   * `cropBox` is tracked in DISPLAY coordinates (the on-screen
 *     pixels where the image is rendered).
 *   * On confirm we convert to IMAGE pixel coordinates using the
 *     fit-within scale (`displayScale`) before handing the rectangle
 *     to expo-image-manipulator.
 *   * Min crop size is 32 px on the displayed image so the corner
 *     handles never collide on tiny crops.
 */
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  PanResponder,
  type GestureResponderEvent,
  type PanResponderGestureState,
  useWindowDimensions,
  StatusBar,
  Platform,
  type ViewStyle,
} from "react-native";
import { Image } from "expo-image";
import * as ImageManipulator from "expo-image-manipulator";
import * as Haptics from "expo-haptics";
import { Ionicons } from "@expo/vector-icons";
import { SafeAreaView } from "react-native-safe-area-context";

import { Gallery } from "@/src/lib/theme";

const HOME = Gallery;

export type CropResult = {
  /** New file URI containing only the cropped pixels. */
  uri: string;
  /** Pixel dimensions of the cropped file. */
  width: number;
  height: number;
  /** Aspect ratio (width / height) of the cropped image. */
  aspect: number;
};

export type ArtworkCropperModalProps = {
  visible: boolean;
  imageUri: string | null;
  imageWidth: number | null;
  imageHeight: number | null;
  onCancel: () => void;
  onConfirm: (result: CropResult) => void;
};

// Minimum cropped extent in DISPLAY pixels — small enough to crop
// out very thin painting strips, large enough that the corner
// handles don't visually collide.
const MIN_CROP_DISPLAY_PX = 64;

// Corner handle tap target. Visible dot is 16 px; the hit-test rect
// extends to 44 px (iOS HIG minimum) via the hit-zone overlay.
const HANDLE_SIZE = 28;
const HANDLE_HIT_SIZE = 44;

type CornerKey = "tl" | "tr" | "br" | "bl";

type Box = { x: number; y: number; w: number; h: number };

export default function ArtworkCropperModal(props: ArtworkCropperModalProps) {
  const { visible, imageUri, imageWidth, imageHeight, onCancel, onConfirm } =
    props;

  const { width: winW, height: winH } = useWindowDimensions();
  const [processing, setProcessing] = useState(false);

  // ── Layout: fit the image into the available stage area. ──────
  // Stage = window minus header, footer, tip text, and safe-area
  // allowances. We use a smaller floor (140) so the footer with the
  // primary "Use This Crop" button is ALWAYS visible — the previous
  // 280-px floor would overflow on viewport heights below ~530 px
  // (Emergent App Preview iframe, landscape phones, small tablets),
  // pushing the footer beneath the viewport edge so the user could
  // see the cropper but had no way to confirm. Reported sprint
  // 2026-06-21-i.
  const headerH = 56;
  const footerH = 112;
  const tipH = 60;
  const stageW = winW - 24;
  const stageH = Math.max(140, winH - headerH - footerH - tipH - 40);

  const imgAspect =
    imageWidth && imageHeight && imageHeight > 0
      ? imageWidth / imageHeight
      : 1;

  const imageDisplay = useMemo(() => {
    // Fit-within: preserve aspect, no crop.
    let w = stageW;
    let h = w / imgAspect;
    if (h > stageH) {
      h = stageH;
      w = h * imgAspect;
    }
    // Centre the image inside the stage.
    const left = (stageW - w) / 2;
    const top = (stageH - h) / 2;
    return { w, h, left, top };
  }, [stageW, stageH, imgAspect]);

  // Display-pixel → image-pixel scale. We crop using image-pixel
  // rectangles in expo-image-manipulator so the output preserves
  // the source resolution.
  const displayScale =
    imageWidth && imageDisplay.w > 0 ? imageWidth / imageDisplay.w : 1;

  // ── Crop box state, in DISPLAY coords relative to the image's
  //    top-left corner (not the stage). ──────────────────────────
  const [box, setBox] = useState<Box>(() => ({
    x: 0,
    y: 0,
    w: imageDisplay.w,
    h: imageDisplay.h,
  }));

  // Reset the box whenever a new image is loaded (visible flips on
  // OR imageUri changes).
  useEffect(() => {
    if (!visible || !imageUri) return;
    // Start with an 86%-inset box so the corner handles are clearly
    // grabbable without the user having to drag first.
    const inset = 0.07;
    setBox({
      x: imageDisplay.w * inset,
      y: imageDisplay.h * inset,
      w: imageDisplay.w * (1 - inset * 2),
      h: imageDisplay.h * (1 - inset * 2),
    });
  }, [visible, imageUri, imageDisplay.w, imageDisplay.h]);

  // ── Pan responders ────────────────────────────────────────────
  // We snapshot the box at gesture start so movement deltas are
  // applied to a stable starting point (not the running state, which
  // would compound + drift).
  const startBoxRef = useRef<Box>(box);
  useEffect(() => {
    startBoxRef.current = box;
  }, [box]);

  const clampBox = useCallback(
    (b: Box): Box => {
      const maxX = imageDisplay.w;
      const maxY = imageDisplay.h;
      // 1) Enforce minimum extent.
      let w = Math.max(MIN_CROP_DISPLAY_PX, b.w);
      let h = Math.max(MIN_CROP_DISPLAY_PX, b.h);
      // 2) Constrain inside the image rectangle.
      let x = Math.max(0, Math.min(b.x, maxX - w));
      let y = Math.max(0, Math.min(b.y, maxY - h));
      // 3) Cap extent to remaining image area in case of overflow.
      if (x + w > maxX) w = maxX - x;
      if (y + h > maxY) h = maxY - y;
      return { x, y, w, h };
    },
    [imageDisplay.w, imageDisplay.h],
  );

  // -- Body pan (drag whole rectangle) --
  const bodyPan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: () => {
          startBoxRef.current = { ...box };
          Haptics.selectionAsync().catch(() => {});
        },
        onPanResponderMove: (
          _evt: GestureResponderEvent,
          g: PanResponderGestureState,
        ) => {
          const s = startBoxRef.current;
          setBox(clampBox({ x: s.x + g.dx, y: s.y + g.dy, w: s.w, h: s.h }));
        },
      }),
    [box, clampBox],
  );

  // -- Corner pan factory --
  // Each corner adjusts one or two edges. We keep TL/TR/BR/BL
  // separated for readability rather than parameterising one
  // formula across all four (which makes the math hard to audit).
  const makeCornerPan = useCallback(
    (corner: CornerKey) =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: () => {
          startBoxRef.current = { ...box };
          Haptics.selectionAsync().catch(() => {});
        },
        onPanResponderMove: (
          _evt: GestureResponderEvent,
          g: PanResponderGestureState,
        ) => {
          const s = startBoxRef.current;
          let nx = s.x;
          let ny = s.y;
          let nw = s.w;
          let nh = s.h;
          if (corner === "tl") {
            nx = s.x + g.dx;
            ny = s.y + g.dy;
            nw = s.w - g.dx;
            nh = s.h - g.dy;
          } else if (corner === "tr") {
            ny = s.y + g.dy;
            nw = s.w + g.dx;
            nh = s.h - g.dy;
          } else if (corner === "br") {
            nw = s.w + g.dx;
            nh = s.h + g.dy;
          } else if (corner === "bl") {
            nx = s.x + g.dx;
            nw = s.w - g.dx;
            nh = s.h + g.dy;
          }
          // Keep the OPPOSITE edge fixed when the user shrinks below
          // the minimum — i.e. don't let a TL drag push the
          // bottom-right corner upward. This is what `clampBox`
          // does after we collapse out negative widths.
          if (nw < MIN_CROP_DISPLAY_PX) {
            if (corner === "tl" || corner === "bl")
              nx = s.x + s.w - MIN_CROP_DISPLAY_PX;
            nw = MIN_CROP_DISPLAY_PX;
          }
          if (nh < MIN_CROP_DISPLAY_PX) {
            if (corner === "tl" || corner === "tr")
              ny = s.y + s.h - MIN_CROP_DISPLAY_PX;
            nh = MIN_CROP_DISPLAY_PX;
          }
          setBox(clampBox({ x: nx, y: ny, w: nw, h: nh }));
        },
      }),
    [box, clampBox],
  );

  const tlPan = useMemo(() => makeCornerPan("tl"), [makeCornerPan]);
  const trPan = useMemo(() => makeCornerPan("tr"), [makeCornerPan]);
  const brPan = useMemo(() => makeCornerPan("br"), [makeCornerPan]);
  const blPan = useMemo(() => makeCornerPan("bl"), [makeCornerPan]);

  // ── Actions ──────────────────────────────────────────────────
  const handleReset = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setBox({ x: 0, y: 0, w: imageDisplay.w, h: imageDisplay.h });
  }, [imageDisplay.w, imageDisplay.h]);

  const handleConfirm = useCallback(async () => {
    if (!imageUri || !imageWidth || !imageHeight || processing) return;
    // Sprint 2026-07-02 bugfix — paint the ActivityIndicator BEFORE
    // the synchronous ImageManipulator work kicks off. Setting the
    // state alone isn't enough on lower-end devices; the JS thread
    // runs the manipulate pipeline immediately in the same tick and
    // the button appears to "freeze". Deferring the heavy call via
    // `requestAnimationFrame` yields one frame to React so the
    // spinner mounts, then the crop proceeds normally.
    setProcessing(true);
    await new Promise<void>((resolve) => {
      if (typeof requestAnimationFrame === "function") {
        requestAnimationFrame(() => resolve());
      } else {
        setTimeout(resolve, 0);
      }
    });
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});

      // Convert display-coord crop box → source-pixel crop region.
      // We round outward because rounding inward could clip a real
      // brushstroke edge; rounding outward at worst includes one
      // extra pixel of background.
      const originX = Math.max(0, Math.floor(box.x * displayScale));
      const originY = Math.max(0, Math.floor(box.y * displayScale));
      const cropW = Math.min(
        imageWidth - originX,
        Math.ceil(box.w * displayScale),
      );
      const cropH = Math.min(
        imageHeight - originY,
        Math.ceil(box.h * displayScale),
      );

      const ctx = ImageManipulator.ImageManipulator.manipulate(imageUri);
      ctx.crop({ originX, originY, width: cropW, height: cropH });
      const rendered = await ctx.renderAsync();
      const result = await rendered.saveAsync({
        compress: 0.95,
        format: ImageManipulator.SaveFormat.JPEG,
      });

      const outW = result.width ?? cropW;
      const outH = result.height ?? cropH;
      onConfirm({
        uri: result.uri,
        width: outW,
        height: outH,
        aspect: outW / Math.max(1, outH),
      });
    } catch (e) {
      // ImageManipulator on web can fail for several reasons (CORS,
      // canvas taint, unsupported MIME, etc). Previously this left
      // the modal open with no recovery — the user reported "cropping
      // cannot be completed, further action not possible". Sprint
      // 2026-06-21-iii: when the manipulate pipeline fails, fall
      // back to the ORIGINAL uri + dims so the flow always completes
      // (user can re-crop later via Fine-Tune Placement, or re-pick).
      // eslint-disable-next-line no-console
      console.warn(
        "[cropper] manipulate failed — falling back to full image:",
        e,
      );
      onConfirm({
        uri: imageUri,
        width: imageWidth,
        height: imageHeight,
        aspect: imageWidth / Math.max(1, imageHeight),
      });
    } finally {
      setProcessing(false);
    }
  }, [box, displayScale, imageUri, imageWidth, imageHeight, onConfirm, processing]);

  /**
   * Sprint 2026-06-21-iii — explicit "USE FULL IMAGE" bypass.
   * Committed without any ImageManipulator pass so it works even if
   * the manipulate pipeline is broken on the user's platform (web
   * canvas taint, missing Canvas2D, etc). Also useful for users who
   * don't want to crop and just want their full image loaded.
   */
  const handleUseFullImage = useCallback(() => {
    if (!imageUri || !imageWidth || !imageHeight) return;
    // Sprint 2026-07-02 bugfix — do NOT gate on `processing`.
    // Using the full image is a zero-work commit path (no
    // ImageManipulator round-trip) so it should always be firable
    // regardless of whether the crop pipeline is mid-run. Also
    // reset the local crop box so a re-open of the modal doesn't
    // remember a stale drag state.
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setBox({ x: 0, y: 0, w: imageDisplay.w, h: imageDisplay.h });
    onConfirm({
      uri: imageUri,
      width: imageWidth,
      height: imageHeight,
      aspect: imageWidth / Math.max(1, imageHeight),
    });
  }, [imageUri, imageWidth, imageHeight, imageDisplay.w, imageDisplay.h, onConfirm]);

  // ── Render ───────────────────────────────────────────────────
  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onCancel}
      statusBarTranslucent
    >
      <View style={styles.root}>
        <StatusBar barStyle="light-content" />
        <SafeAreaView edges={["top"]} style={styles.headerSafe}>
          <View style={styles.header}>
            <TouchableOpacity
              onPress={onCancel}
              style={styles.headerBtn}
              activeOpacity={0.7}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              testID="cropper-cancel"
            >
              <Ionicons name="close" size={26} color={HOME.ink} />
            </TouchableOpacity>
            <Text style={styles.headerTitle}>Crop Artwork</Text>
            <View style={styles.headerBtn} />
          </View>
        </SafeAreaView>

        {/* Stage */}
        <View style={[styles.stage, { width: stageW, height: stageH }]}>
          {imageUri ? (
            <View
              style={{
                position: "absolute",
                left: imageDisplay.left,
                top: imageDisplay.top,
                width: imageDisplay.w,
                height: imageDisplay.h,
              }}
            >
              <Image
                source={{ uri: imageUri }}
                style={styles.fill}
                contentFit="fill"
              />
              {/* Outside-box dim — four rectangles covering the
                  area outside the crop box. We avoid one giant
                  overlay with a hole because RN can't reliably
                  cut shapes; instead we draw four edge bands. */}
              <View
                style={[
                  styles.dim,
                  { left: 0, top: 0, width: imageDisplay.w, height: box.y },
                ]}
                pointerEvents="none"
              />
              <View
                style={[
                  styles.dim,
                  {
                    left: 0,
                    top: box.y + box.h,
                    width: imageDisplay.w,
                    height: Math.max(0, imageDisplay.h - (box.y + box.h)),
                  },
                ]}
                pointerEvents="none"
              />
              <View
                style={[
                  styles.dim,
                  { left: 0, top: box.y, width: box.x, height: box.h },
                ]}
                pointerEvents="none"
              />
              <View
                style={[
                  styles.dim,
                  {
                    left: box.x + box.w,
                    top: box.y,
                    width: Math.max(0, imageDisplay.w - (box.x + box.w)),
                    height: box.h,
                  },
                ]}
                pointerEvents="none"
              />

              {/* Crop box body — draggable to move whole rect. */}
              <View
                style={[
                  styles.boxBody,
                  { left: box.x, top: box.y, width: box.w, height: box.h },
                ]}
                {...bodyPan.panHandlers}
                testID="cropper-box"
              >
                {/* Thirds grid lines for compositional aid. */}
                <View style={[styles.gridV, { left: box.w / 3 }]} />
                <View style={[styles.gridV, { left: (box.w * 2) / 3 }]} />
                <View style={[styles.gridH, { top: box.h / 3 }]} />
                <View style={[styles.gridH, { top: (box.h * 2) / 3 }]} />
              </View>

              {/* Corner handles — rendered AFTER the body so they're
                  always on top and grabbable. */}
              <CornerHandle
                left={box.x}
                top={box.y}
                pan={tlPan}
                testID="cropper-handle-tl"
              />
              <CornerHandle
                left={box.x + box.w}
                top={box.y}
                pan={trPan}
                testID="cropper-handle-tr"
              />
              <CornerHandle
                left={box.x + box.w}
                top={box.y + box.h}
                pan={brPan}
                testID="cropper-handle-br"
              />
              <CornerHandle
                left={box.x}
                top={box.y + box.h}
                pan={blPan}
                testID="cropper-handle-bl"
              />
            </View>
          ) : (
            <ActivityIndicator color={HOME.gold} />
          )}
        </View>

        <Text style={styles.tipTxt}>
          Drag the corners to trim background, paper edges, or
          sketchbook bindings. Aspect ratio is free.
        </Text>

        {/* Bottom action row */}
        <SafeAreaView edges={["bottom"]} style={styles.footerSafe}>
          <View style={styles.footer}>
            <TouchableOpacity
              onPress={handleReset}
              style={styles.resetBtn}
              activeOpacity={0.7}
              testID="cropper-reset"
            >
              <Ionicons name="refresh" size={18} color={HOME.gold} />
              <Text style={styles.resetTxt}>Reset</Text>
            </TouchableOpacity>
            {/* Sprint 2026-06-21-iii — escape hatch. If the user
                can't get the drag handles to work (PanResponder web
                quirks, broken touch device, just doesn't want to
                crop), this commits the full image directly. Skips
                the ImageManipulator pipeline so it always succeeds. */}
            <TouchableOpacity
              onPress={handleUseFullImage}
              style={styles.skipBtn}
              activeOpacity={0.7}
              testID="cropper-skip"
            >
              <Text style={styles.skipTxt}>Use Full Image</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={handleConfirm}
              disabled={processing}
              style={[
                styles.confirmBtn,
                processing ? { opacity: 0.6 } : null,
              ]}
              activeOpacity={0.85}
              testID="cropper-confirm"
            >
              {processing ? (
                <ActivityIndicator color={HOME.bg} />
              ) : (
                <>
                  <Ionicons name="checkmark" size={20} color={HOME.bg} />
                  <Text style={styles.confirmTxt}>Use This Crop</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

// ── Corner handle ───────────────────────────────────────────────
function CornerHandle({
  left,
  top,
  pan,
  testID,
}: {
  left: number;
  top: number;
  pan: ReturnType<typeof PanResponder.create>;
  testID?: string;
}) {
  // Larger hit zone than the visible dot so the handle is finger-
  // friendly on iOS HIG terms (44 pt minimum).
  return (
    <View
      style={{
        position: "absolute",
        left: left - HANDLE_HIT_SIZE / 2,
        top: top - HANDLE_HIT_SIZE / 2,
        width: HANDLE_HIT_SIZE,
        height: HANDLE_HIT_SIZE,
        alignItems: "center",
        justifyContent: "center",
      }}
      {...pan.panHandlers}
      testID={testID}
    >
      <View style={styles.handleVisible} />
    </View>
  );
}

// ── Styles ──────────────────────────────────────────────────────
const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: HOME.bg,
    alignItems: "center",
  },
  fill: { width: "100%", height: "100%" },
  headerSafe: { alignSelf: "stretch" },
  header: {
    height: 56,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
  },
  headerBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  headerTitle: { color: HOME.ink, fontSize: 17, fontWeight: "600", letterSpacing: 0.4 },
  stage: {
    alignSelf: "center",
    backgroundColor: "#0a0a0c",
    borderRadius: 4,
    overflow: "hidden",
  },
  dim: {
    position: "absolute",
    backgroundColor: "rgba(0,0,0,0.55)",
  },
  boxBody: {
    position: "absolute",
    borderWidth: 1.5,
    borderColor: HOME.gold,
    backgroundColor: "transparent",
  },
  gridV: {
    position: "absolute",
    top: 0,
    bottom: 0,
    width: StyleSheet.hairlineWidth,
    backgroundColor: "rgba(255,255,255,0.35)",
  },
  gridH: {
    position: "absolute",
    left: 0,
    right: 0,
    height: StyleSheet.hairlineWidth,
    backgroundColor: "rgba(255,255,255,0.35)",
  },
  handleVisible: {
    width: HANDLE_SIZE,
    height: HANDLE_SIZE,
    borderRadius: HANDLE_SIZE / 2,
    backgroundColor: HOME.gold,
    borderWidth: 2,
    borderColor: HOME.bg,
  },
  tipTxt: {
    marginTop: 16,
    marginHorizontal: 24,
    color: HOME.inkMuted,
    fontSize: 12,
    lineHeight: 17,
    textAlign: "center",
    letterSpacing: 0.2,
  },
  footerSafe: { alignSelf: "stretch", marginTop: "auto" },
  footer: {
    flexDirection: "row",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 16,
  },
  resetBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: HOME.gold,
    minHeight: 48,
  },
  resetTxt: {
    color: HOME.gold,
    fontSize: 13,
    fontWeight: "700",
    letterSpacing: 1.1,
    textTransform: "uppercase",
  },
  confirmBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 14,
    borderRadius: 8,
    backgroundColor: HOME.gold,
    minHeight: 48,
    // Subtle drop shadow on the primary CTA — Platform.select fork:
    //   iOS: native shadow props
    //   Android: elevation
    //   Web: CSS boxShadow (RN-Web ignores elevation)
    ...Platform.select({
      ios: {
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.2,
        shadowRadius: 6,
      },
      android: { elevation: 3 },
      default: {
        boxShadow: "0px 2px 6px rgba(0,0,0,0.2)",
      } as ViewStyle,
    }),
  },
  confirmTxt: {
    color: HOME.bg,
    fontSize: 14,
    fontWeight: "700",
    letterSpacing: 1.1,
    textTransform: "uppercase",
  },
  /* Sprint 2026-06-21-iii — bypass button. Mid-priority visual
     weight: thicker than no-affordance text, lighter than the
     primary gold confirm CTA. Sits between Reset and Use This Crop. */
  skipBtn: {
    paddingHorizontal: 12,
    paddingVertical: 14,
    borderRadius: 8,
    minHeight: 48,
    justifyContent: "center",
  },
  skipTxt: {
    color: HOME.inkSoft,
    fontSize: 12,
    fontWeight: "600",
    letterSpacing: 0.8,
    textDecorationLine: "underline",
  },
});
