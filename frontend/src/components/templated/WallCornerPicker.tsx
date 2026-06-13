/**
 * Custom Studio — 4-point wall-corner picker.
 *
 * The user has already provided a photograph of their own wall.
 * This overlay lets them tap the 4 spots where the corners of the
 * artwork should hang (clockwise: TL → TR → BR → BL). The resulting
 * quad is fed directly into the same Skia 4-point homography engine
 * that renders the curated Mockup Studio templates.
 *
 * REWRITE — 2026-06-13-d. The previous implementation maintained a
 * local `pts` state mirror that was kept in sync with the parent's
 * `value` prop via `useEffect([value]) → setPts(value)`. That mirror
 * created a parent→child→parent feedback loop on every tap and drag
 * release: parent setState → re-render with new array reference →
 * useEffect fires → child setState → another render. Combined with
 * 4 PanResponders being recreated on every `pts` change, this hammered
 * the JS thread hard enough to read as an outright UI freeze on
 * physical devices once all 4 pins were placed and the drag-pan
 * handlers came online. (User-reported symptom: 4/4 lands, the
 * Next button + the corner handles all stop responding.)
 *
 * Fix: drop the local state mirror entirely. `value` is now the
 * single source of truth for placed taps. Active-drag motion uses a
 * separate `draftValue` ref-backed state that only renders while a
 * pan is in flight; on release we commit via onChange(draft) and
 * clear the draft. PanResponders are kept stable by reading the
 * current points from a ref, so they don't get recreated every time
 * the user moves a single pixel.
 *
 * UX rules (unchanged):
 *   * First 4 taps place the corners in clockwise order.
 *   * Once placed, each corner becomes a draggable handle.
 *   * A live polygon outline renders between the placed markers.
 *   * Reset clears all 4; Next is enabled only at 4/4.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  PanResponder,
  type GestureResponderEvent,
  type PanResponderGestureState,
} from "react-native";
import * as Haptics from "expo-haptics";
import { Ionicons } from "@expo/vector-icons";

import { Gallery } from "@/src/lib/theme";

const HOME = Gallery;

export type Point = { x: number; y: number };

export type WallCornerPickerProps = {
  /** Display-space bounds of the wall photograph. */
  imageX: number;
  imageY: number;
  imageW: number;
  imageH: number;
  /** Image-pixel dimensions of the source photograph. */
  imageWidth: number;
  imageHeight: number;
  /** Authoritative taps (controlled by the parent). */
  value: Point[];
  onChange: (pts: Point[]) => void;
};

const CORNER_LABELS = ["TL", "TR", "BR", "BL"];
const CORNER_GUIDANCE = [
  "Tap the TOP-LEFT corner",
  "Tap the TOP-RIGHT corner",
  "Tap the BOTTOM-RIGHT corner",
  "Tap the BOTTOM-LEFT corner",
];
const HANDLE_VISIBLE = 28;
const HANDLE_HIT = 44;

/** Sanitise a candidate point into clamped finite floats. Anything
 *  weird (NaN, ±Infinity, non-numeric) returns null so the caller
 *  can ignore the tap rather than corrupt the geometry. */
function sanitisePoint(
  raw: { x: unknown; y: unknown },
  maxW: number,
  maxH: number,
): Point | null {
  const x = Number(raw.x);
  const y = Number(raw.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return {
    x: Math.max(0, Math.min(maxW, x)),
    y: Math.max(0, Math.min(maxH, y)),
  };
}

export default function WallCornerPicker(props: WallCornerPickerProps) {
  const { imageX, imageY, imageW, imageH, value, onChange } = props;

  // Live "draft" used only while a finger is down on a handle.
  // Lives in both state (for re-renders) and a ref (so callbacks
  // read it without needing it in their deps array — that's what
  // prevented the PanResponders from being recreated mid-drag,
  // which had the side effect of detaching the touch responder
  // and making the handles look "frozen").
  const [draft, setDraft] = useState<Point[] | null>(null);
  const draftRef = useRef<Point[] | null>(null);
  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);
  const valueRef = useRef<Point[]>(value);
  useEffect(() => {
    valueRef.current = value;
  }, [value]);

  // The rendered set is (during drag) the draft, otherwise the
  // authoritative parent value.
  const pts = draft ?? value;

  // ── First-pass placement (tap-to-place) ──────────────────────
  // We don't keep a local mirror anymore — we just compute the
  // next array and hand it straight to the parent. The parent
  // re-renders, sends us back the new `value`, and we re-render
  // ONCE. No feedback loop.
  const handleStageTap = useCallback(
    (e: GestureResponderEvent) => {
      try {
        const v = valueRef.current;
        if (v.length >= 4) return; // drag mode owns subsequent gestures
        const p = sanitisePoint(
          {
            x: e.nativeEvent.locationX,
            y: e.nativeEvent.locationY,
          },
          imageW,
          imageH,
        );
        if (!p) {
          // eslint-disable-next-line no-console
          console.warn(
            "[WallCornerPicker] discarded malformed tap coords",
            e.nativeEvent,
          );
          return;
        }
        Haptics.selectionAsync().catch(() => {});
        onChange([...v, p]);
      } catch (err) {
        // eslint-disable-next-line no-console
        console.error("[WallCornerPicker] tap handler threw:", err);
      }
    },
    [imageW, imageH, onChange],
  );

  // ── Drag-to-adjust (active after all 4 placed) ───────────────
  // Stable PanResponders. They read the current `value` via the
  // ref so we don't have to recreate them on every parent update.
  const dragStartRef = useRef<Point | null>(null);
  const draggingIdxRef = useRef<number>(-1);

  const makeDragPan = useCallback(
    (i: number) =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onStartShouldSetPanResponderCapture: () => false,
        onMoveShouldSetPanResponderCapture: () => false,
        onPanResponderGrant: () => {
          try {
            const v = valueRef.current;
            dragStartRef.current = v[i] ?? null;
            draggingIdxRef.current = i;
            setDraft(v.slice());
            Haptics.selectionAsync().catch(() => {});
          } catch (err) {
            // eslint-disable-next-line no-console
            console.error("[WallCornerPicker] drag grant threw:", err);
          }
        },
        onPanResponderMove: (
          _evt: GestureResponderEvent,
          g: PanResponderGestureState,
        ) => {
          try {
            const s = dragStartRef.current;
            if (!s) return;
            const next = sanitisePoint(
              { x: s.x + g.dx, y: s.y + g.dy },
              imageW,
              imageH,
            );
            if (!next) return;
            setDraft((prev) => {
              const base = prev ?? valueRef.current.slice();
              const copy = base.slice();
              copy[i] = next;
              return copy;
            });
          } catch (err) {
            // eslint-disable-next-line no-console
            console.error("[WallCornerPicker] drag move threw:", err);
          }
        },
        onPanResponderRelease: () => {
          try {
            const finalDraft = draftRef.current ?? valueRef.current;
            onChange(finalDraft.slice());
          } catch (err) {
            // eslint-disable-next-line no-console
            console.error("[WallCornerPicker] drag release threw:", err);
          } finally {
            setDraft(null);
            dragStartRef.current = null;
            draggingIdxRef.current = -1;
          }
        },
        onPanResponderTerminate: () => {
          // Recover from a system-cancelled gesture without leaving
          // a stale draft that would block taps.
          setDraft(null);
          dragStartRef.current = null;
          draggingIdxRef.current = -1;
        },
      }),
    // IMPORTANT: do NOT depend on `value`, `pts`, or `draft` here.
    // The responders read from `valueRef.current` / `draftRef.current`
    // so they stay stable across re-renders. Earlier versions kept
    // `draft` in the dep list, which meant a fresh PanResponder was
    // built on every drag-move event — that detached the active
    // touch responder mid-gesture and made the handles look
    // "frozen". This is the canonical React Native PanResponder
    // stability pattern.
    [imageW, imageH, onChange],
  );
  const pan0 = useMemo(() => makeDragPan(0), [makeDragPan]);
  const pan1 = useMemo(() => makeDragPan(1), [makeDragPan]);
  const pan2 = useMemo(() => makeDragPan(2), [makeDragPan]);
  const pan3 = useMemo(() => makeDragPan(3), [makeDragPan]);
  const pans = [pan0, pan1, pan2, pan3];

  // ── Polygon edges between placed markers ─────────────────────
  const edges = useMemo(() => {
    const out: Array<{
      left: number;
      top: number;
      width: number;
      angle: number;
    }> = [];
    if (pts.length < 2) return out;
    const N = pts.length;
    const closeIdx = N === 4 ? N : N - 1;
    for (let i = 0; i < closeIdx; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % N];
      if (!a || !b) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.sqrt(dx * dx + dy * dy);
      if (!Number.isFinite(len) || len < 1) continue;
      const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
      out.push({ left: a.x, top: a.y, width: len, angle });
    }
    return out;
  }, [pts]);

  const allFour = pts.length === 4;

  return (
    <View
      style={[
        {
          position: "absolute",
          left: imageX,
          top: imageY,
          width: imageW,
          height: imageH,
          // Use style.pointerEvents (new RN API) instead of the
          // deprecated props.pointerEvents. Once 4 corners are
          // placed, the overlay stops capturing taps so the corner
          // handles (children) own subsequent touches and the
          // OUTER 'Next: Artwork' button stays reachable.
          pointerEvents: allFour ? ("box-none" as const) : ("auto" as const),
        },
      ]}
      onStartShouldSetResponder={() => !allFour}
      onResponderRelease={handleStageTap}
      testID="wall-corner-picker"
    >
      {/* Polygon edges. */}
      {edges.map((e, idx) => (
        <View
          key={idx}
          style={[
            styles.edge,
            {
              left: e.left,
              top: e.top - 1,
              width: e.width,
              transform: [{ rotate: `${e.angle}deg` }],
              pointerEvents: "none" as const,
            },
          ]}
        />
      ))}

      {/* Numbered corner markers. */}
      {pts.map((p, i) => (
        <View
          key={i}
          style={{
            position: "absolute",
            left: p.x - HANDLE_HIT / 2,
            top: p.y - HANDLE_HIT / 2,
            width: HANDLE_HIT,
            height: HANDLE_HIT,
            alignItems: "center",
            justifyContent: "center",
          }}
          {...(allFour ? pans[i].panHandlers : {})}
          testID={`wall-corner-${CORNER_LABELS[i]}`}
        >
          <View style={styles.handle}>
            <Text style={styles.handleTxt}>{i + 1}</Text>
          </View>
        </View>
      ))}

      {/* Guidance overlay. */}
      <View style={[styles.guidance, { pointerEvents: "none" as const }]}>
        <View style={styles.guidanceBox}>
          {allFour ? (
            <>
              <Ionicons name="checkmark-circle" size={16} color={HOME.gold} />
              <Text style={styles.guidanceTxt}>Drag handles to fine-tune</Text>
              <Text style={styles.guidanceCount}>4/4</Text>
            </>
          ) : (
            <>
              <Ionicons name="hand-left-outline" size={16} color={HOME.gold} />
              <Text style={styles.guidanceTxt}>
                {CORNER_GUIDANCE[pts.length]}
              </Text>
              <Text style={styles.guidanceCount}>{pts.length}/4</Text>
            </>
          )}
        </View>
      </View>
    </View>
  );
}

/**
 * Reset helper used by the parent.
 */
export function emptyCorners(): Point[] {
  return [];
}

/**
 * Convert display-coord corners into source-pixel coords for the
 * Skia template manifest. Returns null if the input is malformed
 * so the caller doesn't propagate invalid geometry into Skia.
 */
export function cornersToSourcePixels(
  pts: Point[],
  imageDisplayW: number,
  imageDisplayH: number,
  imageW: number,
  imageH: number,
): {
  topLeft: [number, number];
  topRight: [number, number];
  bottomRight: [number, number];
  bottomLeft: [number, number];
} | null {
  try {
    if (!Array.isArray(pts) || pts.length !== 4) return null;
    const sx = imageW / Math.max(1, imageDisplayW);
    const sy = imageH / Math.max(1, imageDisplayH);
    if (!Number.isFinite(sx) || !Number.isFinite(sy)) return null;
    const toSrc = (p: Point): [number, number] | null => {
      const x = Number(p?.x);
      const y = Number(p?.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
      return [Math.round(x * sx), Math.round(y * sy)];
    };
    const tl = toSrc(pts[0]);
    const tr = toSrc(pts[1]);
    const br = toSrc(pts[2]);
    const bl = toSrc(pts[3]);
    if (!tl || !tr || !br || !bl) return null;
    return {
      topLeft: tl,
      topRight: tr,
      bottomRight: br,
      bottomLeft: bl,
    };
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error("[cornersToSourcePixels] threw:", err);
    return null;
  }
}

const styles = StyleSheet.create({
  handle: {
    width: HANDLE_VISIBLE,
    height: HANDLE_VISIBLE,
    borderRadius: HANDLE_VISIBLE / 2,
    backgroundColor: HOME.gold,
    borderWidth: 2,
    borderColor: HOME.bg,
    alignItems: "center",
    justifyContent: "center",
  },
  handleTxt: {
    color: HOME.bg,
    fontWeight: "700",
    fontSize: 13,
    letterSpacing: 0.2,
  },
  edge: {
    position: "absolute",
    height: 2,
    backgroundColor: HOME.gold,
    transformOrigin: "0 50%",
    opacity: 0.9,
  },
  guidance: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 12,
    alignItems: "center",
  },
  guidanceBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
    backgroundColor: "rgba(0,0,0,0.78)",
    borderWidth: 1,
    borderColor: HOME.gold,
  },
  guidanceTxt: {
    color: "#fff",
    fontSize: 13,
    letterSpacing: 0.6,
  },
  guidanceCount: {
    color: HOME.gold,
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.8,
    marginLeft: 4,
  },
});
