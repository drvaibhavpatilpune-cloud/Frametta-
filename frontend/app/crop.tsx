import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Dimensions,
  PanResponder,
  ActivityIndicator,
  Alert,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import * as ImageManipulator from "expo-image-manipulator";
import * as FileSystem from "expo-file-system";
import * as Haptics from "expo-haptics";
import { PinchGestureHandler, TapGestureHandler, State } from "react-native-gesture-handler";

import { Colors, Fonts } from "@/src/lib/theme";
import { cropResultBus } from "@/src/lib/cropResult";
import { cropInputBus } from "@/src/lib/cropInputBus";
import { api } from "@/src/lib/api";

const { width: SCREEN_W, height: SCREEN_H } = Dimensions.get("window");
const HEADER_H = 86;
const FOOTER_H = 200;
const MIN_BOX = 64;
const HANDLE_HIT = 32;
// Breathing room around the photo inside the stage — guarantees that crop
// edge/corner handles never sit on the absolute screen edge regardless of
// artwork orientation (panoramic, tall portrait, square).
const STAGE_PAD = 14;
// Pinch-to-zoom limits
const MIN_SCALE = 1;
const MAX_SCALE = 6;

type Rect = { x: number; y: number; w: number; h: number };

/**
 * Fit photo into the stage with consistent padding so corner/edge handles
 * always have room to live. Works for ANY aspect — panoramic, tall portrait,
 * square — without clipping.
 */
function fitToStage(photoAspect: number, stageW: number, stageH: number): Rect {
  const innerW = Math.max(1, stageW - STAGE_PAD * 2);
  const innerH = Math.max(1, stageH - STAGE_PAD * 2);
  let dispW = innerW;
  let dispH = innerW / photoAspect;
  if (dispH > innerH) {
    dispH = innerH;
    dispW = innerH * photoAspect;
  }
  return {
    x: STAGE_PAD + (innerW - dispW) / 2,
    y: STAGE_PAD + (innerH - dispH) / 2,
    w: dispW,
    h: dispH,
  };
}

function constrainToAspect(r: Rect, aspect: number | null): Rect {
  if (!aspect) return r;
  let w = r.w;
  let h = r.h;
  if (w / h > aspect) w = h * aspect;
  else h = w / aspect;
  return { x: r.x + (r.w - w) / 2, y: r.y + (r.h - h) / 2, w, h };
}

const ASPECT_PRESETS = [
  { id: "free", label: "FREE" },
  { id: "frame", label: "FRAME" },
  { id: "1:1", label: "1:1", aspect: 1 },
  { id: "4:5", label: "4:5", aspect: 4 / 5 },
  { id: "3:4", label: "3:4", aspect: 3 / 4 },
  { id: "2:3", label: "2:3", aspect: 2 / 3 },
  { id: "16:9", label: "16:9", aspect: 16 / 9 },
];

export default function CropScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const STAGE_W = SCREEN_W;
  const STAGE_H = useMemo(
    () => Math.max(240, SCREEN_H - HEADER_H - FOOTER_H - insets.bottom - insets.top - 16),
    [insets.bottom, insets.top],
  );

  const input = useMemo(() => cropInputBus.read(), []);
  // We accept the photoUri as INITIAL state so the trim feature can swap it
  // with a borders-removed version without round-tripping through the bus.
  const [photoUri, setPhotoUri] = useState<string | null>(input?.photoUri ?? null);
  const initialPhotoAspect = input?.photoAspect ?? 1;
  const frameAspect = input?.frameAspect ?? 4 / 5;
  const [trimming, setTrimming] = useState(false);

  const initialPhotoBox = useMemo(
    () => fitToStage(initialPhotoAspect, STAGE_W, STAGE_H),
    [initialPhotoAspect, STAGE_W, STAGE_H],
  );

  const [crop, setCropState] = useState<Rect>(initialPhotoBox);
  const [photoAspect, setPhotoAspect] = useState(initialPhotoAspect);
  const [rotation, setRotation] = useState(0);
  const [lockAspect, setLockAspect] = useState<number | null>(null);
  const [activeAspectId, setActiveAspectId] = useState<string>("free");
  const [busy, setBusy] = useState(false);
  const [imgT, setImgTState] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [imgScale, setImgScaleState] = useState(1);
  const [zoomHint, setZoomHint] = useState(false);

  // Refs (responders read latest via refs)
  const cropRef = useRef<Rect>(initialPhotoBox);
  const startRef = useRef<Rect>(initialPhotoBox);
  const lockAspectRef = useRef<number | null>(null);
  const photoBoxRef = useRef<Rect>(initialPhotoBox);
  const rafRef = useRef<number | null>(null);
  const imgTRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const imgTStartRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const imgRafRef = useRef<number | null>(null);
  const imgScaleRef = useRef(1);
  const imgScaleBaseRef = useRef(1);
  const imgScaleRafRef = useRef<number | null>(null);
  const zoomHintTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Refs mirroring state values used by the history snapshot — so we can
  // capture the latest snapshot synchronously from event handlers without
  // worrying about React batched setState timing.
  const rotationRef = useRef(0);
  const photoAspectRef = useRef(initialPhotoAspect);
  const activeAspectIdRef = useRef<string>("free");

  // ──────────────────────────────────────────────────────────────────────
  // HISTORY — undo / redo
  // ──────────────────────────────────────────────────────────────────────
  type Snapshot = {
    crop: Rect;
    imgT: { x: number; y: number };
    imgScale: number;
    rotation: number;
    photoAspect: number;
    lockAspect: number | null;
    activeAspectId: string;
  };
  const HISTORY_MAX = 30;
  const initialSnapshot = useMemo<Snapshot>(
    () => ({
      crop: { ...initialPhotoBox },
      imgT: { x: 0, y: 0 },
      imgScale: 1,
      rotation: 0,
      photoAspect: initialPhotoAspect,
      lockAspect: null,
      activeAspectId: "free",
    }),
    [initialPhotoBox, initialPhotoAspect],
  );
  const historyRef = useRef<{ stack: Snapshot[]; idx: number }>({
    stack: [initialSnapshot],
    idx: 0,
  });
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  const snapEq = (a: Snapshot, b: Snapshot) =>
    Math.abs(a.crop.x - b.crop.x) < 0.5 &&
    Math.abs(a.crop.y - b.crop.y) < 0.5 &&
    Math.abs(a.crop.w - b.crop.w) < 0.5 &&
    Math.abs(a.crop.h - b.crop.h) < 0.5 &&
    Math.abs(a.imgT.x - b.imgT.x) < 0.5 &&
    Math.abs(a.imgT.y - b.imgT.y) < 0.5 &&
    Math.abs(a.imgScale - b.imgScale) < 0.005 &&
    a.rotation === b.rotation &&
    Math.abs(a.photoAspect - b.photoAspect) < 0.001 &&
    a.lockAspect === b.lockAspect &&
    a.activeAspectId === b.activeAspectId;

  const captureSnapshot = (): Snapshot => ({
    crop: { ...cropRef.current },
    imgT: { ...imgTRef.current },
    imgScale: imgScaleRef.current,
    rotation: rotationRef.current,
    photoAspect: photoAspectRef.current,
    lockAspect: lockAspectRef.current,
    activeAspectId: activeAspectIdRef.current,
  });

  const updateUndoRedoFlags = () => {
    const h = historyRef.current;
    setCanUndo(h.idx > 0);
    setCanRedo(h.idx < h.stack.length - 1);
  };

  const pushHistory = () => {
    const snap = captureSnapshot();
    const h = historyRef.current;
    const top = h.stack[h.idx];
    if (top && snapEq(top, snap)) return;
    const next = h.stack.slice(0, h.idx + 1);
    next.push(snap);
    if (next.length > HISTORY_MAX) next.shift();
    h.stack = next;
    h.idx = next.length - 1;
    updateUndoRedoFlags();
  };

  const applySnapshot = (s: Snapshot) => {
    cropRef.current = { ...s.crop };
    imgTRef.current = { ...s.imgT };
    imgScaleRef.current = s.imgScale;
    imgScaleBaseRef.current = s.imgScale;
    rotationRef.current = s.rotation;
    photoAspectRef.current = s.photoAspect;
    lockAspectRef.current = s.lockAspect;
    activeAspectIdRef.current = s.activeAspectId;
    setCropState(cropRef.current);
    setImgTState(imgTRef.current);
    setImgScaleState(imgScaleRef.current);
    setRotation(s.rotation);
    setPhotoAspect(s.photoAspect);
    setLockAspect(s.lockAspect);
    setActiveAspectId(s.activeAspectId);
  };

  const undo = () => {
    const h = historyRef.current;
    if (h.idx <= 0) return;
    h.idx -= 1;
    applySnapshot(h.stack[h.idx]);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    updateUndoRedoFlags();
  };

  const redo = () => {
    const h = historyRef.current;
    if (h.idx >= h.stack.length - 1) return;
    h.idx += 1;
    applySnapshot(h.stack[h.idx]);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    updateUndoRedoFlags();
  };

  useEffect(() => {
    lockAspectRef.current = lockAspect;
  }, [lockAspect]);
  useEffect(() => {
    rotationRef.current = rotation;
  }, [rotation]);
  useEffect(() => {
    photoAspectRef.current = photoAspect;
  }, [photoAspect]);
  useEffect(() => {
    activeAspectIdRef.current = activeAspectId;
  }, [activeAspectId]);

  // Gesture handler refs (composition: tap + pinch simultaneous)
  const pinchHandlerRef = useRef(null);
  const doubleTapHandlerRef = useRef(null);

  const photoBox = useMemo(
    () => fitToStage(photoAspect, STAGE_W, STAGE_H),
    [photoAspect, STAGE_W, STAGE_H],
  );
  useEffect(() => {
    photoBoxRef.current = photoBox;
  }, [photoBox]);

  const setCrop = (next: Rect) => {
    cropRef.current = next;
    if (rafRef.current != null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      setCropState(cropRef.current);
    });
  };
  const setImgT = (t: { x: number; y: number }) => {
    imgTRef.current = t;
    if (imgRafRef.current != null) return;
    imgRafRef.current = requestAnimationFrame(() => {
      imgRafRef.current = null;
      setImgTState(imgTRef.current);
    });
  };
  const setImgScale = (s: number) => {
    imgScaleRef.current = s;
    if (imgScaleRafRef.current != null) return;
    imgScaleRafRef.current = requestAnimationFrame(() => {
      imgScaleRafRef.current = null;
      setImgScaleState(imgScaleRef.current);
    });
  };

  useEffect(() => {
    return () => {
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
      if (imgRafRef.current != null) cancelAnimationFrame(imgRafRef.current);
      if (imgScaleRafRef.current != null) cancelAnimationFrame(imgScaleRafRef.current);
      if (zoomHintTimerRef.current) clearTimeout(zoomHintTimerRef.current);
    };
  }, []);

  // Scale-aware clamp: image is rendered at (pb.x + t.x, pb.y + t.y) with
  // base size (pb.w × pb.h) then scaled about its center by `s`. The crop
  // window must always stay inside the SCALED image bounds.
  const clampImgT = (t: { x: number; y: number }): { x: number; y: number } => {
    const pb = photoBoxRef.current;
    const c = cropRef.current;
    const s = imgScaleRef.current;
    const halfW = (pb.w * (s - 1)) / 2;
    const halfH = (pb.h * (s - 1)) / 2;
    const maxTX = c.x - pb.x + halfW;
    const minTX = c.x + c.w - pb.x - pb.w - halfW;
    const maxTY = c.y - pb.y + halfH;
    const minTY = c.y + c.h - pb.y - pb.h - halfH;
    return {
      x: Math.max(Math.min(minTX, maxTX), Math.min(Math.max(minTX, maxTX), t.x)),
      y: Math.max(Math.min(minTY, maxTY), Math.min(Math.max(minTY, maxTY), t.y)),
    };
  };

  // When resizing/moving the crop box, clamp it to the SCALED image bounds
  // (not just the unscaled photoBox) so the user can crop against zoomed area.
  const clampToPhoto = (r: Rect): Rect => {
    const pb = photoBoxRef.current;
    const s = imgScaleRef.current;
    const t = imgTRef.current;
    const left = pb.x + t.x + (pb.w * (1 - s)) / 2;
    const top = pb.y + t.y + (pb.h * (1 - s)) / 2;
    const right = left + pb.w * s;
    const bottom = top + pb.h * s;
    // But never let the crop escape the visible stage either.
    const minX = Math.max(left, STAGE_PAD);
    const minY = Math.max(top, STAGE_PAD);
    const maxX = Math.min(right, STAGE_W - STAGE_PAD);
    const maxY = Math.min(bottom, STAGE_H - STAGE_PAD);
    let { x, y, w, h } = r;
    w = Math.max(MIN_BOX, Math.min(w, maxX - minX));
    h = Math.max(MIN_BOX, Math.min(h, maxY - minY));
    x = Math.max(minX, Math.min(x, maxX - w));
    y = Math.max(minY, Math.min(y, maxY - h));
    return { x, y, w, h };
  };

  const applyLock = (
    next: Rect,
    anchor: "tl" | "tr" | "bl" | "br" | "center",
  ): Rect => {
    const lock = lockAspectRef.current;
    if (!lock) return next;
    const s = startRef.current;
    let w = next.w;
    let h = next.h;
    if (Math.abs(next.w - s.w) >= Math.abs(next.h - s.h)) {
      h = w / lock;
    } else {
      w = h * lock;
    }
    let { x, y } = next;
    if (anchor === "tl") {
      x = next.x + next.w - w;
      y = next.y + next.h - h;
    } else if (anchor === "tr") {
      y = next.y + next.h - h;
    } else if (anchor === "bl") {
      x = next.x + next.w - w;
    }
    return { x, y, w, h };
  };

  // Pan handlers built ONCE — read latest state via refs.
  const handles = useMemo(() => {
    const make = (
      anchor: "tl" | "tr" | "bl" | "br" | "t" | "b" | "l" | "r" | "inside",
    ) =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_, g) => {
          // Defer to PinchGestureHandler when 2+ fingers are down.
          if ((g as any).numberActiveTouches >= 2) return false;
          return true;
        },
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          startRef.current = { ...cropRef.current };
          imgTStartRef.current = { ...imgTRef.current };
          Haptics.selectionAsync().catch(() => {});
        },
        onPanResponderMove: (_, g) => {
          if ((g as any).numberActiveTouches >= 2) return; // pinch in progress
          if (anchor === "inside") {
            const next = clampImgT({
              x: imgTStartRef.current.x + g.dx,
              y: imgTStartRef.current.y + g.dy,
            });
            setImgT(next);
            return;
          }
          const s = startRef.current;
          const lock = lockAspectRef.current;
          let next: Rect = { ...s };
          switch (anchor) {
            case "tl":
              next = { x: s.x + g.dx, y: s.y + g.dy, w: s.w - g.dx, h: s.h - g.dy };
              next = applyLock(next, "br");
              break;
            case "tr":
              next = { x: s.x, y: s.y + g.dy, w: s.w + g.dx, h: s.h - g.dy };
              next = applyLock(next, "bl");
              break;
            case "bl":
              next = { x: s.x + g.dx, y: s.y, w: s.w - g.dx, h: s.h + g.dy };
              next = applyLock(next, "tr");
              break;
            case "br":
              next = { x: s.x, y: s.y, w: s.w + g.dx, h: s.h + g.dy };
              next = applyLock(next, "tl");
              break;
            case "t":
              next = { x: s.x, y: s.y + g.dy, w: s.w, h: s.h - g.dy };
              if (lock) {
                const w = next.h * lock;
                next = { x: s.x + (s.w - w) / 2, y: next.y, w, h: next.h };
              }
              break;
            case "b":
              next = { x: s.x, y: s.y, w: s.w, h: s.h + g.dy };
              if (lock) {
                const w = next.h * lock;
                next = { x: s.x + (s.w - w) / 2, y: s.y, w, h: next.h };
              }
              break;
            case "l":
              next = { x: s.x + g.dx, y: s.y, w: s.w - g.dx, h: s.h };
              if (lock) {
                const h = next.w / lock;
                next = { x: next.x, y: s.y + (s.h - h) / 2, w: next.w, h };
              }
              break;
            case "r":
              next = { x: s.x, y: s.y, w: s.w + g.dx, h: s.h };
              if (lock) {
                const h = next.w / lock;
                next = { x: s.x, y: s.y + (s.h - h) / 2, w: next.w, h };
              }
              break;
          }
          if (next.w < MIN_BOX) next = { ...next, w: MIN_BOX };
          if (next.h < MIN_BOX) next = { ...next, h: MIN_BOX };
          setCrop(clampToPhoto(next));
          setImgT(clampImgT(imgTRef.current));
        },
        onPanResponderRelease: () => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
          pushHistory();
        },
      });
    return {
      tl: make("tl"),
      tr: make("tr"),
      bl: make("bl"),
      br: make("br"),
      t: make("t"),
      b: make("b"),
      l: make("l"),
      r: make("r"),
      inside: make("inside"),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // PINCH-TO-ZOOM — multiplies the image about its center. Native 2-finger
  // gesture handler so it composes cleanly with the PanResponders above.
  const flashZoomHint = () => {
    setZoomHint(true);
    if (zoomHintTimerRef.current) clearTimeout(zoomHintTimerRef.current);
    zoomHintTimerRef.current = setTimeout(() => setZoomHint(false), 900);
  };
  const onPinchEvent = (e: any) => {
    const next = imgScaleBaseRef.current * (e.nativeEvent.scale ?? 1);
    const clamped = Math.max(MIN_SCALE, Math.min(MAX_SCALE, next));
    setImgScale(clamped);
    // re-clamp image translation as scale changes
    setImgT(clampImgT(imgTRef.current));
    flashZoomHint();
  };
  const onPinchStateChange = (e: any) => {
    if (e.nativeEvent.state === State.BEGAN) {
      imgScaleBaseRef.current = imgScaleRef.current;
      Haptics.selectionAsync().catch(() => {});
    } else if (
      e.nativeEvent.oldState === State.ACTIVE ||
      e.nativeEvent.state === State.END ||
      e.nativeEvent.state === State.CANCELLED
    ) {
      imgScaleBaseRef.current = imgScaleRef.current;
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      pushHistory();
    }
  };

  // Double-tap to reset zoom (and recenter) — keeps the user's crop box.
  const onDoubleTap = (e: any) => {
    if (e.nativeEvent.state !== State.ACTIVE) return;
    if (imgScaleRef.current === 1 && imgTRef.current.x === 0 && imgTRef.current.y === 0) {
      // Already neutral — no-op (avoid noise on history stack).
      return;
    }
    setImgScale(1);
    imgScaleBaseRef.current = 1;
    setImgT({ x: 0, y: 0 });
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    pushHistory();
  };

  const resetCrop = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setImgScale(1);
    imgScaleBaseRef.current = 1;
    setImgT({ x: 0, y: 0 });
    setCrop(constrainToAspect(photoBoxRef.current, lockAspectRef.current));
    pushHistory();
  };

  const rotate = (deg: 90 | -90) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    const newRot = (rotation + (deg === 90 ? 90 : 270)) % 360;
    setRotation(newRot);
    rotationRef.current = newRot;
    const newPhotoAspect = 1 / photoAspect;
    setPhotoAspect(newPhotoAspect);
    photoAspectRef.current = newPhotoAspect;
    const newBox = fitToStage(newPhotoAspect, STAGE_W, STAGE_H);
    photoBoxRef.current = newBox;
    setImgT({ x: 0, y: 0 });
    setImgScale(1);
    imgScaleBaseRef.current = 1;
    setCrop(constrainToAspect(newBox, lockAspectRef.current));
    pushHistory();
  };

  const selectAspect = (id: string) => {
    Haptics.selectionAsync().catch(() => {});
    setActiveAspectId(id);
    activeAspectIdRef.current = id;
    let a: number | null;
    if (id === "free") a = null;
    else if (id === "frame") a = frameAspect;
    else a = ASPECT_PRESETS.find((p) => p.id === id)?.aspect ?? null;
    setLockAspect(a);
    lockAspectRef.current = a;
    setCrop(constrainToAspect(cropRef.current, a));
    pushHistory();
  };

  /**
   * Auto-trim — detect & strip uniform near-white / transparent borders.
   * Runs server-side via Pillow (more accurate than a JS heuristic). On
   * success, the photo is replaced in-place, the stage refits, the crop
   * box re-fits to the new bounds, and a snapshot is pushed so the user
   * can undo.
   */
  const trimBorders = async () => {
    if (!photoUri || trimming) return;
    setTrimming(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    try {
      let b64: string;
      if (photoUri.startsWith("data:")) {
        b64 = photoUri;
      } else {
        // Downscale first so the round-trip stays fast — 3200 edge
        // preserves print-grade detail for hi-res export.
        const small = await ImageManipulator.manipulateAsync(
          photoUri,
          [{ resize: { width: 3200 } }],
          { compress: 0.9, format: ImageManipulator.SaveFormat.JPEG },
        );
        const enc = await FileSystem.readAsStringAsync(small.uri, { encoding: "base64" });
        b64 = `data:image/jpeg;base64,${enc}`;
      }
      const res = await api.trimPhotoBorders({ imageBase64: b64 });
      if (!res.trimmed) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
        Alert.alert(
          "No borders detected",
          "Your artwork already fills its canvas. Nothing to trim.",
        );
        return;
      }
      // Persist new photo + aspect; refit stage + crop box.
      setPhotoUri(res.imageBase64);
      const newAspect = res.aspect;
      setPhotoAspect(newAspect);
      photoAspectRef.current = newAspect;
      const newBox = fitToStage(newAspect, STAGE_W, STAGE_H);
      photoBoxRef.current = newBox;
      setImgT({ x: 0, y: 0 });
      setImgScale(1);
      imgScaleBaseRef.current = 1;
      setCrop(constrainToAspect(newBox, lockAspectRef.current));
      pushHistory();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch {
      Alert.alert("Trim failed", "Please try again.");
    } finally {
      setTrimming(false);
    }
  };

  const doneCrop = async () => {
    if (!photoUri) {
      router.back();
      return;
    }
    setBusy(true);
    try {
      const actions: ImageManipulator.Action[] = [];
      if (rotation !== 0) actions.push({ rotate: rotation });
      const probe = await ImageManipulator.manipulateAsync(photoUri, actions, {
        compress: 1,
        format: ImageManipulator.SaveFormat.JPEG,
      });
      const srcW = probe.width;
      const srcH = probe.height;
      const pb = photoBoxRef.current;
      const c = cropRef.current;
      const t = imgTRef.current;
      const s = imgScaleRef.current;
      // Scaled image bounds on screen:
      const scaledLeft = pb.x + t.x + (pb.w * (1 - s)) / 2;
      const scaledTop = pb.y + t.y + (pb.h * (1 - s)) / 2;
      const scaledW = pb.w * s;
      const scaledH = pb.h * s;
      // Crop window mapped to source image space:
      const relX = (c.x - scaledLeft) / scaledW;
      const relY = (c.y - scaledTop) / scaledH;
      const relW = c.w / scaledW;
      const relH = c.h / scaledH;
      const result = await ImageManipulator.manipulateAsync(
        probe.uri,
        [
          {
            crop: {
              originX: Math.max(0, Math.min(srcW - 1, Math.round(relX * srcW))),
              originY: Math.max(0, Math.min(srcH - 1, Math.round(relY * srcH))),
              width: Math.max(1, Math.min(srcW, Math.round(relW * srcW))),
              height: Math.max(1, Math.min(srcH, Math.round(relH * srcH))),
            },
          },
        ],
        { compress: 0.92, format: ImageManipulator.SaveFormat.JPEG },
      );
      const aspect = result.width / result.height;
      cropResultBus.set({ uri: result.uri, aspect });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      cropInputBus.clear();
      router.back();
    } catch {
      Alert.alert("Crop failed", "Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const cancel = () => {
    cropInputBus.clear();
    router.back();
  };

  if (!photoUri) {
    return (
      <View style={[styles.root, { alignItems: "center", justifyContent: "center" }]}>
        <Text style={{ color: Colors.textPrimary, fontFamily: Fonts.body }}>No photo to crop.</Text>
        <TouchableOpacity onPress={cancel} style={{ marginTop: 16 }}>
          <Text style={{ color: Colors.accent, fontFamily: Fonts.bodyMedium }}>Close</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={styles.root} testID="crop-screen">
      <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
        <TouchableOpacity
          onPress={cancel}
          style={styles.headerCancel}
          testID="crop-cancel-top"
          hitSlop={{ top: 16, bottom: 16, left: 16, right: 16 }}
          activeOpacity={0.7}
        >
          <Ionicons name="close" size={22} color={Colors.textPrimary} />
        </TouchableOpacity>
        <View>
          <Text style={styles.topLabel}>EDIT</Text>
          <Text style={styles.topTitle}>Crop</Text>
        </View>
        <TouchableOpacity
          onPress={doneCrop}
          disabled={busy}
          style={styles.headerDoneTop}
          testID="crop-done-top"
          hitSlop={{ top: 16, bottom: 16, left: 16, right: 16 }}
          activeOpacity={0.7}
        >
          {busy ? (
            <ActivityIndicator color={Colors.inkOn} size="small" />
          ) : (
            <Ionicons name="checkmark" size={22} color={Colors.inkOn} />
          )}
        </TouchableOpacity>
      </View>

      <TapGestureHandler
        ref={doubleTapHandlerRef}
        numberOfTaps={2}
        maxDelayMs={260}
        maxDist={20}
        simultaneousHandlers={pinchHandlerRef}
        onHandlerStateChange={onDoubleTap}
      >
        <PinchGestureHandler
          ref={pinchHandlerRef}
          simultaneousHandlers={doubleTapHandlerRef}
          onGestureEvent={onPinchEvent}
          onHandlerStateChange={onPinchStateChange}
        >
          <View style={[styles.stage, { width: STAGE_W, height: STAGE_H }]}>
          <Image
            source={{ uri: photoUri }}
            style={{
              position: "absolute",
              left: photoBox.x,
              top: photoBox.y,
              width: photoBox.w,
              height: photoBox.h,
              transform: [
                { translateX: imgT.x },
                { translateY: imgT.y },
                { scale: imgScale },
                { rotate: `${rotation}deg` },
              ],
            }}
            contentFit="cover"
            cachePolicy="memory-disk"
            recyclingKey="crop-photo"
          />

          {/* Mask — darken outside the crop window */}
          <View pointerEvents="none" style={[styles.mask, { left: 0, top: 0, width: STAGE_W, height: crop.y }]} />
          <View
            pointerEvents="none"
            style={[styles.mask, { left: 0, top: crop.y + crop.h, width: STAGE_W, height: STAGE_H - (crop.y + crop.h) }]}
          />
          <View
            pointerEvents="none"
            style={[styles.mask, { left: 0, top: crop.y, width: crop.x, height: crop.h }]}
          />
          <View
            pointerEvents="none"
            style={[styles.mask, { left: crop.x + crop.w, top: crop.y, width: STAGE_W - (crop.x + crop.w), height: crop.h }]}
          />

          {/* Crop box (inside-drag) */}
          <View
            style={[styles.cropBox, { left: crop.x, top: crop.y, width: crop.w, height: crop.h }]}
            {...handles.inside.panHandlers}
            testID="crop-box-inside"
          >
            <View pointerEvents="none" style={[styles.gridLineV, { left: crop.w / 3 }]} />
            <View pointerEvents="none" style={[styles.gridLineV, { left: (crop.w * 2) / 3 }]} />
            <View pointerEvents="none" style={[styles.gridLineH, { top: crop.h / 3 }]} />
            <View pointerEvents="none" style={[styles.gridLineH, { top: (crop.h * 2) / 3 }]} />
            <View pointerEvents="none" style={styles.centerH} />
            <View pointerEvents="none" style={styles.centerV} />
            <View pointerEvents="none" style={[styles.corner, styles.cornerTL]} />
            <View pointerEvents="none" style={[styles.corner, styles.cornerTR]} />
            <View pointerEvents="none" style={[styles.corner, styles.cornerBL]} />
            <View pointerEvents="none" style={[styles.corner, styles.cornerBR]} />
          </View>

          {/* Edge handles */}
          <View
            style={[styles.edgeT, { left: crop.x + crop.w / 2 - 24, top: crop.y - HANDLE_HIT / 2, width: 48, height: HANDLE_HIT }]}
            {...handles.t.panHandlers}
            testID="crop-edge-top"
          >
            <View style={styles.edgeBar} />
          </View>
          <View
            style={[styles.edgeT, { left: crop.x + crop.w / 2 - 24, top: crop.y + crop.h - HANDLE_HIT / 2, width: 48, height: HANDLE_HIT }]}
            {...handles.b.panHandlers}
            testID="crop-edge-bottom"
          >
            <View style={styles.edgeBar} />
          </View>
          <View
            style={[styles.edgeL, { left: crop.x - HANDLE_HIT / 2, top: crop.y + crop.h / 2 - 24, width: HANDLE_HIT, height: 48 }]}
            {...handles.l.panHandlers}
            testID="crop-edge-left"
          >
            <View style={styles.edgeBarV} />
          </View>
          <View
            style={[styles.edgeL, { left: crop.x + crop.w - HANDLE_HIT / 2, top: crop.y + crop.h / 2 - 24, width: HANDLE_HIT, height: 48 }]}
            {...handles.r.panHandlers}
            testID="crop-edge-right"
          >
            <View style={styles.edgeBarV} />
          </View>

          {/* Corner hit pads */}
          <View
            style={[styles.cornerHit, { left: crop.x - HANDLE_HIT / 2, top: crop.y - HANDLE_HIT / 2 }]}
            {...handles.tl.panHandlers}
            testID="crop-corner-tl"
          />
          <View
            style={[styles.cornerHit, { left: crop.x + crop.w - HANDLE_HIT / 2, top: crop.y - HANDLE_HIT / 2 }]}
            {...handles.tr.panHandlers}
            testID="crop-corner-tr"
          />
          <View
            style={[styles.cornerHit, { left: crop.x - HANDLE_HIT / 2, top: crop.y + crop.h - HANDLE_HIT / 2 }]}
            {...handles.bl.panHandlers}
            testID="crop-corner-bl"
          />
          <View
            style={[styles.cornerHit, { left: crop.x + crop.w - HANDLE_HIT / 2, top: crop.y + crop.h - HANDLE_HIT / 2 }]}
            {...handles.br.panHandlers}
            testID="crop-corner-br"
          />

          {/* Zoom hint pill — appears briefly while pinching */}
          {zoomHint && (
            <View pointerEvents="none" style={styles.zoomHint}>
              <Ionicons name="search" size={12} color={Colors.inkOn} />
              <Text style={styles.zoomHintTxt}>{imgScale.toFixed(2)}×</Text>
            </View>
          )}
        </View>
      </PinchGestureHandler>
      </TapGestureHandler>

      <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
        <View style={styles.aspectRow}>
          {ASPECT_PRESETS.map((p) => {
            const active = activeAspectId === p.id;
            return (
              <TouchableOpacity
                key={p.id}
                onPress={() => selectAspect(p.id)}
                style={[styles.aspectChip, active && styles.aspectChipActive]}
                testID={`crop-aspect-${p.id}`}
              >
                <Text style={[styles.aspectChipTxt, active && { color: Colors.accent }]}>
                  {p.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
        <View style={styles.actionsRow}>
          <FooterAction
            icon="arrow-undo-outline"
            label="UNDO"
            onPress={undo}
            disabled={!canUndo}
            testID="crop-undo"
          />
          <FooterAction
            icon="arrow-redo-outline"
            label="REDO"
            onPress={redo}
            disabled={!canRedo}
            testID="crop-redo"
          />
          <FooterAction
            icon="cut-outline"
            label={trimming ? "…" : "TRIM"}
            onPress={trimBorders}
            disabled={trimming || !photoUri}
            testID="crop-trim"
          />
          <FooterAction icon="refresh-outline" label="RESET" onPress={resetCrop} testID="crop-reset" />
          <FooterAction icon="return-up-back-outline" label="ROT −90°" onPress={() => rotate(-90)} testID="crop-rotate-l" />
          <FooterAction icon="return-up-forward-outline" label="ROT +90°" onPress={() => rotate(90)} testID="crop-rotate-r" />
          <FooterAction
            icon={lockAspect ? "lock-closed-outline" : "lock-open-outline"}
            label={lockAspect ? "LOCKED" : "FREE"}
            onPress={() => selectAspect(lockAspect ? "free" : "frame")}
            active={!!lockAspect}
            testID="crop-lock"
          />
        </View>

        <View style={styles.primaryBar}>
          <TouchableOpacity
            onPress={cancel}
            style={styles.primaryCancel}
            testID="crop-cancel"
            activeOpacity={0.85}
          >
            <Ionicons name="close" size={18} color={Colors.textPrimary} />
            <Text style={styles.primaryCancelTxt}>CANCEL</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={doneCrop}
            disabled={busy}
            style={styles.primaryDone}
            testID="crop-done"
            activeOpacity={0.85}
          >
            {busy ? (
              <ActivityIndicator color={Colors.inkOn} size="small" />
            ) : (
              <>
                <Ionicons name="checkmark" size={18} color={Colors.inkOn} />
                <Text style={styles.primaryDoneTxt}>APPLY CROP</Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

function FooterAction({
  icon,
  label,
  onPress,
  active,
  disabled,
  testID,
}: {
  icon: any;
  label: string;
  onPress: () => void;
  active?: boolean;
  disabled?: boolean;
  testID?: string;
}) {
  const color = disabled
    ? Colors.textMuted
    : active
      ? Colors.accent
      : Colors.textPrimary;
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      style={[styles.footerAction, disabled && { opacity: 0.4 }]}
      testID={testID}
      activeOpacity={0.8}
    >
      <Ionicons name={icon} size={18} color={color} />
      <Text
        style={[
          styles.footerActionTxt,
          disabled && { color: Colors.textMuted },
          !disabled && active && { color: Colors.accent },
        ]}
      >
        {label}
      </Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingBottom: 12,
    backgroundColor: Colors.bg,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  },
  headerCancel: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    backgroundColor: "rgba(0,0,0,0.03)",
  },
  headerDoneTop: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.inkPrimary,
  },
  topLabel: {
    color: Colors.accent,
    fontFamily: Fonts.bodyMedium,
    fontSize: 9,
    letterSpacing: 2.4,
    textAlign: "center",
  },
  topTitle: {
    color: Colors.textPrimary,
    fontFamily: Fonts.display,
    fontSize: 18,
    textAlign: "center",
    marginTop: 2,
  },
  stage: { backgroundColor: Colors.surface, position: "relative", overflow: "hidden" },
  // Mat-soft mask — dims the area outside the crop box without going dramatic.
  mask: { position: "absolute", backgroundColor: "rgba(244,239,230,0.78)" },
  cropBox: {
    position: "absolute",
    borderWidth: 1,
    borderColor: "rgba(26,24,21,0.85)",
  },
  gridLineV: {
    position: "absolute",
    top: 0,
    bottom: 0,
    width: StyleSheet.hairlineWidth,
    backgroundColor: "rgba(26,24,21,0.30)",
  },
  gridLineH: {
    position: "absolute",
    left: 0,
    right: 0,
    height: StyleSheet.hairlineWidth,
    backgroundColor: "rgba(26,24,21,0.30)",
  },
  centerH: {
    position: "absolute",
    left: "50%",
    top: "50%",
    width: 14,
    height: 1,
    marginLeft: -7,
    backgroundColor: Colors.accent,
  },
  centerV: {
    position: "absolute",
    left: "50%",
    top: "50%",
    width: 1,
    height: 14,
    marginTop: -7,
    backgroundColor: Colors.accent,
  },
  corner: {
    position: "absolute",
    width: 18,
    height: 18,
    borderColor: Colors.inkPrimary,
  },
  cornerTL: { top: -2, left: -2, borderTopWidth: 3, borderLeftWidth: 3 },
  cornerTR: { top: -2, right: -2, borderTopWidth: 3, borderRightWidth: 3 },
  cornerBL: { bottom: -2, left: -2, borderBottomWidth: 3, borderLeftWidth: 3 },
  cornerBR: { bottom: -2, right: -2, borderBottomWidth: 3, borderRightWidth: 3 },
  edgeT: { position: "absolute", alignItems: "center", justifyContent: "center" },
  edgeL: { position: "absolute", alignItems: "center", justifyContent: "center" },
  edgeBar: { width: 28, height: 3, backgroundColor: Colors.inkPrimary },
  edgeBarV: { width: 3, height: 28, backgroundColor: Colors.inkPrimary },
  cornerHit: { position: "absolute", width: HANDLE_HIT, height: HANDLE_HIT },
  zoomHint: {
    position: "absolute",
    top: 16,
    alignSelf: "center",
    left: 0,
    right: 0,
    marginHorizontal: "auto",
    backgroundColor: Colors.inkPrimary,
    paddingHorizontal: 12,
    paddingVertical: 6,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    width: 80,
    justifyContent: "center",
  },
  zoomHintTxt: {
    color: Colors.inkOn,
    fontFamily: Fonts.bodySemibold,
    fontSize: 11,
    letterSpacing: 1.4,
  },
  footer: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: Colors.bg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.border,
    paddingTop: 10,
  },
  aspectRow: {
    flexDirection: "row",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 12,
    marginBottom: 10,
    flexWrap: "wrap",
  },
  aspectChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  aspectChipActive: { borderColor: Colors.accent, backgroundColor: "rgba(140,110,66,0.10)" },
  aspectChipTxt: {
    color: Colors.textSecondary,
    fontFamily: Fonts.bodyMedium,
    fontSize: 10,
    letterSpacing: 1.4,
  },
  actionsRow: {
    flexDirection: "row",
    justifyContent: "space-around",
    paddingHorizontal: 12,
  },
  footerAction: { alignItems: "center", gap: 4, paddingVertical: 6, paddingHorizontal: 4 },
  footerActionTxt: {
    color: Colors.textSecondary,
    fontFamily: Fonts.bodyMedium,
    fontSize: 9,
    letterSpacing: 1.4,
  },
  primaryBar: {
    flexDirection: "row",
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.border,
    marginTop: 8,
  },
  primaryCancel: {
    flex: 1,
    paddingVertical: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    backgroundColor: "rgba(0,0,0,0.03)",
  },
  primaryCancelTxt: {
    color: Colors.textPrimary,
    fontFamily: Fonts.bodySemibold,
    fontSize: 12,
    letterSpacing: 2,
  },
  primaryDone: {
    flex: 1.4,
    paddingVertical: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: Colors.inkPrimary,
  },
  primaryDoneTxt: {
    color: Colors.inkOn,
    fontFamily: Fonts.bodySemibold,
    fontSize: 12,
    letterSpacing: 2,
  },
});
