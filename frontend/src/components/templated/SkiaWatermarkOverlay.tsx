/**
 * SkiaWatermarkOverlay — Roadmap §P2 (Premium Watermarking)
 *
 * Lightweight repeating diagonal watermark grid drawn directly inside
 * the Skia canvas tree so it bakes into the high-res view-shot export
 * without any post-processing pass. Used as the client-side
 * screenshot-protection layer for FREE accounts:
 *
 *   • Premium  → rendered with `visible={false}` — no watermark.
 *   • Free     → rendered with `visible={true}`  — diagonal grid of
 *                low-alpha brand text repeated across the entire
 *                canvas rect, so any export or in-app screen capture
 *                always carries the brand stamp.
 *
 * The grid is rotated -30° around the canvas centre. The point grid
 * extends from -50% to +150% of the canvas extents so that even after
 * rotation, the entire visible rect is covered (the rotation pulls
 * corner cells in/out diagonally). The single shared font handle and
 * the flat-text fill keep the per-frame cost negligible.
 *
 * The font is sized in `pt`; on the curated 320 pt canvas the default
 * 14 pt text reads as a quiet but unmistakable mark of authorship.
 */
import React, { useMemo } from "react";
import {
  Group,
  Text as SkiaText,
  useFont,
} from "@shopify/react-native-skia";

export type SkiaWatermarkOverlayProps = {
  /** Canvas display width in pt. Drives the grid extent. */
  width: number;
  /** Canvas display height in pt. */
  height: number;
  /** Render gate. When false the component returns null. */
  visible: boolean;
  /** Override the stamp text. Defaults to the brand line. */
  watermarkText?: string;
  /** Optional override of the diagonal-cell horizontal stride (pt). */
  stepX?: number;
  /** Optional override of the diagonal-cell vertical stride (pt). */
  stepY?: number;
};

const DEFAULT_TEXT = "FRAMELAB · PREVIEW";
const DEFAULT_FONT_SIZE = 14;
const DEFAULT_COLOR = "rgba(255,255,255,0.14)"; // brand-quiet alpha

// We don't ship Helvetica-Bold in this build; SpaceMono-Regular is the
// only font already bundled under /assets/fonts and works with Skia's
// useFont(). The diagonal stamp doesn't require a specific typeface to
// read as a watermark — monospaced actually reads as a "preview only"
// dev-stamp affordance.
//
// NOTE on Metro require: paths are resolved at bundle-time so we must
// hand a literal string to require(); a dynamic name would break the
// asset graph.
const WATERMARK_FONT = require("../../../assets/fonts/SpaceMono-Regular.ttf");

export default function SkiaWatermarkOverlay({
  width,
  height,
  visible,
  watermarkText = DEFAULT_TEXT,
  stepX = 220,
  stepY = 90,
}: SkiaWatermarkOverlayProps) {
  // `useFont` returns null until the typeface has been loaded into the
  // Skia runtime. Hook must run unconditionally (rules of hooks); the
  // early-return on visibility happens AFTER it.
  const font = useFont(WATERMARK_FONT, DEFAULT_FONT_SIZE);

  // Precompute the grid of point origins. The grid extends past the
  // visible rect on every side so the -30° rotation can't expose a
  // diagonal corner gap.
  const points = useMemo(() => {
    if (width <= 0 || height <= 0) return [] as { x: number; y: number }[];
    const arr: { x: number; y: number }[] = [];
    const minX = -width * 0.5;
    const maxX = width * 1.5;
    const minY = -height * 0.5;
    const maxY = height * 1.5;
    for (let x = minX; x < maxX; x += stepX) {
      for (let y = minY; y < maxY; y += stepY) {
        arr.push({ x, y });
      }
    }
    return arr;
  }, [width, height, stepX, stepY]);

  if (!visible) return null;
  if (!font) return null;

  return (
    <Group
      origin={{ x: width / 2, y: height / 2 }}
      transform={[{ rotate: -Math.PI / 6 }]}
    >
      {points.map((pt, idx) => (
        <SkiaText
          key={`skia-wm-${idx}`}
          x={pt.x}
          y={pt.y}
          text={watermarkText}
          font={font}
          color={DEFAULT_COLOR}
        />
      ))}
    </Group>
  );
}
