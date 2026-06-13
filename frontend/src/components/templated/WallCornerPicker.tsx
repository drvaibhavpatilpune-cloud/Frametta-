/**
 * Custom Studio — 4-point wall-corner picker.
 *
 * The user has already provided a photograph of their own wall.
 * This overlay lets them tap the 4 spots where the corners of the
 * artwork should hang (clockwise: TL → TR → BR → BL). The resulting
 * quad is fed directly into the same Skia 4-point homography engine
 * that renders the curated Mockup Studio templates, so a "Custom"
 * canvas runs through the exact same code path as a "Damask
 * Wallpaper Interior" canvas.
 *
 * UX rules:
 *   * First 4 taps place the corners in clockwise order.
 *   * Once placed, each corner becomes a draggable handle so the
 *     user can fine-tune position without restarting.
 *   * A live polygon outline + diagonals render between the placed
 *     markers so the user can preview the framing before confirming.
 *   * `Reset` clears all 4 markers; `Done` is enabled only once all
 *     four corners are placed.
 *
 * Geometry contract: the caller supplies the on-screen image bounds
 * (`imageX`, `imageY`, `imageW`, `imageH`) and the source image
 * dimensions. Tapped points are tracked in DISPLAY coords relative to
 * the image's top-left. On confirm we convert to SOURCE-pixel coords
 * via the same fit scale (`imageWidth / imageW`) the Skia renderer
 * uses, so the quad lands precisely where the user tapped.
 */
import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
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
  /** Existing taps (so the caller can persist them between renders). */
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

export default function WallCornerPicker(props: WallCornerPickerProps) {
  const {
    imageX,
    imageY,
    imageW,
    imageH,
    value,
    onChange,
  } = props;

  // Working copy held in state so drag-updates don't churn the
  // parent on every frame. We commit to the parent on gesture end.
  const [pts, setPts] = useState<Point[]>(value);
  // Keep state in sync with parent value when the caller resets.
  React.useEffect(() => {
    setPts(value);
  }, [value]);

  // ── First-pass placement (tap-to-place) ──────────────────────
  const handleStageTap = useCallback(
    (e: GestureResponderEvent) => {
      if (pts.length >= 4) return; // drag-to-edit takes over after 4
      const { locationX, locationY } = e.nativeEvent;
      Haptics.selectionAsync().catch(() => {});
      const next = [...pts, { x: locationX, y: locationY }];
      setPts(next);
      onChange(next);
    },
    [pts, onChange],
  );

  // ── Drag-to-adjust (active after all 4 placed) ───────────────
  const dragStartRef = useRef<Point | null>(null);
  const makeDragPan = useCallback(
    (i: number) =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: () => {
          dragStartRef.current = pts[i];
          Haptics.selectionAsync().catch(() => {});
        },
        onPanResponderMove: (
          _evt: GestureResponderEvent,
          g: PanResponderGestureState,
        ) => {
          const s = dragStartRef.current;
          if (!s) return;
          // Clamp inside the image bounds so the user can't drag
          // a corner off the photograph (would warp to invalid
          // coords on the Skia side).
          const nx = Math.max(0, Math.min(imageW, s.x + g.dx));
          const ny = Math.max(0, Math.min(imageH, s.y + g.dy));
          const copy = pts.slice();
          copy[i] = { x: nx, y: ny };
          setPts(copy);
        },
        onPanResponderRelease: () => {
          onChange(pts);
        },
      }),
    [pts, imageW, imageH, onChange],
  );
  // Memoise the four pan responders.
  const pan0 = useMemo(() => makeDragPan(0), [makeDragPan]);
  const pan1 = useMemo(() => makeDragPan(1), [makeDragPan]);
  const pan2 = useMemo(() => makeDragPan(2), [makeDragPan]);
  const pan3 = useMemo(() => makeDragPan(3), [makeDragPan]);
  const pans = [pan0, pan1, pan2, pan3];

  // ── Polygon edges between placed markers ─────────────────────
  // We render edges using thin rotated <View>s so we don't need to
  // pull in svg/skia for this overlay — the corner picker stays
  // purely RN-DOM-friendly.
  const edges = useMemo(() => {
    const out: Array<{
      left: number;
      top: number;
      width: number;
      angle: number;
    }> = [];
    if (pts.length < 2) return out;
    const N = pts.length;
    // Close the polygon only when all 4 are placed; before that we
    // just connect the existing run so the user sees progress.
    const closeIdx = N === 4 ? N : N - 1;
    for (let i = 0; i < closeIdx; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % N];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.sqrt(dx * dx + dy * dy);
      if (len < 1) continue;
      const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
      out.push({ left: a.x, top: a.y, width: len, angle });
    }
    return out;
  }, [pts]);

  return (
    <View
      style={{
        position: "absolute",
        left: imageX,
        top: imageY,
        width: imageW,
        height: imageH,
      }}
      // Tap-to-place layer covers the whole image while we're still
      // collecting points; once all 4 are placed, this layer becomes
      // pointer-transparent so the corner handles get the gestures.
      pointerEvents={pts.length < 4 ? "auto" : "box-none"}
      onStartShouldSetResponder={() => pts.length < 4}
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
            },
          ]}
          pointerEvents="none"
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
          {...(pts.length === 4 ? pans[i].panHandlers : {})}
          testID={`wall-corner-${CORNER_LABELS[i]}`}
        >
          <View style={styles.handle}>
            <Text style={styles.handleTxt}>{i + 1}</Text>
          </View>
        </View>
      ))}

      {/* Guidance overlay — visible while still tapping. */}
      {pts.length < 4 ? (
        <View style={styles.guidance} pointerEvents="none">
          <View style={styles.guidanceBox}>
            <Ionicons name="hand-left-outline" size={16} color={HOME.gold} />
            <Text style={styles.guidanceTxt}>
              {CORNER_GUIDANCE[pts.length]}
            </Text>
            <Text style={styles.guidanceCount}>
              {pts.length}/4
            </Text>
          </View>
        </View>
      ) : (
        <View style={styles.guidance} pointerEvents="none">
          <View style={styles.guidanceBox}>
            <Ionicons name="checkmark-circle" size={16} color={HOME.gold} />
            <Text style={styles.guidanceTxt}>
              Drag handles to fine-tune
            </Text>
            <Text style={styles.guidanceCount}>4/4</Text>
          </View>
        </View>
      )}
    </View>
  );
}

/**
 * Reset helper used by the parent. Kept here so the corner-counting
 * logic and CORNER_LABELS stay collocated.
 */
export function emptyCorners(): Point[] {
  return [];
}

/**
 * Convert display-coord corners into source-pixel coords for the
 * Skia template manifest. The caller passes the same image bounds
 * + source dims used by the picker.
 */
export function cornersToSourcePixels(
  pts: Point[],
  imageDisplayW: number,
  imageDisplayH: number,
  imageW: number,
  imageH: number,
): { topLeft: [number, number]; topRight: [number, number]; bottomRight: [number, number]; bottomLeft: [number, number] } | null {
  if (pts.length !== 4) return null;
  const sx = imageW / Math.max(1, imageDisplayW);
  const sy = imageH / Math.max(1, imageDisplayH);
  const toSrc = (p: Point): [number, number] => [
    Math.round(p.x * sx),
    Math.round(p.y * sy),
  ];
  return {
    topLeft: toSrc(pts[0]),
    topRight: toSrc(pts[1]),
    bottomRight: toSrc(pts[2]),
    bottomLeft: toSrc(pts[3]),
  };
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
