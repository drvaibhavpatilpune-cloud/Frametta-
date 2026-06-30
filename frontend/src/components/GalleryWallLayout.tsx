/**
 * GalleryWallLayout.tsx — preview card for an AI-suggested multi-
 * piece gallery wall (triptychs, salon hangs, grids).
 *
 * Sprint 2026-06-29 — created as a stable prototype so the
 * AIDesigner render tree is "wire-ready" when the orchestrator
 * starts returning gallery-wall arrays. Renders nothing if no
 * layout is supplied (zero visual cost in the live screen until
 * the AI populates the field).
 *
 * Contract:
 *   pieces: array of { wInches, hInches, xInches, yInches } — wall-
 *           coordinate placements expressed in inches relative to
 *           the wall's top-left.
 *   wallWidthInches / wallHeightInches: physical wall dimensions
 *           used to map inches → preview pixels.
 *
 * Each piece is rendered as a black rectangle (≈ frame placeholder)
 * with a thin gold border. Designer's note appears below if
 * supplied. When live data ships, swap the placeholder rectangles
 * for the actual artwork composites — no other wiring changes.
 */
import React from "react";
import { View, Text, StyleSheet, useWindowDimensions } from "react-native";
import { Ionicons } from "@expo/vector-icons";

export type GalleryWallPiece = {
  wInches: number;
  hInches: number;
  xInches: number;
  yInches: number;
};

export type GalleryWallLayoutData = {
  pieces: GalleryWallPiece[];
  wallWidthInches: number;
  wallHeightInches: number;
  note?: string | null;
};

type Props = {
  layout?: GalleryWallLayoutData | null;
};

export default function GalleryWallLayout({
  layout,
}: Props): React.ReactElement | null {
  const { width: screenW } = useWindowDimensions();
  if (
    !layout ||
    !Array.isArray(layout.pieces) ||
    layout.pieces.length === 0 ||
    !(layout.wallWidthInches > 0) ||
    !(layout.wallHeightInches > 0)
  ) {
    return null;
  }

  // Bound the preview to a sensible width — never blow past the
  // viewport or starve the rest of the screen.
  const maxW = Math.min(screenW - 32, 480);
  const aspect = layout.wallWidthInches / layout.wallHeightInches;
  const previewW = maxW;
  const previewH = previewW / aspect;
  const pxPerIn = previewW / layout.wallWidthInches;

  return (
    <View style={styles.card} testID="gallery-wall-layout">
      <View style={styles.headerRow}>
        <View style={styles.iconBubble}>
          <Ionicons name="grid" size={16} color={ACCENT} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Gallery Wall</Text>
          <Text style={styles.subtitle}>
            {layout.pieces.length} pieces · {Math.round(layout.wallWidthInches)}″
            ×{Math.round(layout.wallHeightInches)}″ wall
          </Text>
        </View>
      </View>

      <View style={[styles.wallPreview, { width: previewW, height: previewH }]}>
        {layout.pieces.map((p, idx) => {
          const left = Math.max(0, p.xInches * pxPerIn);
          const top = Math.max(0, p.yInches * pxPerIn);
          const w = Math.max(2, p.wInches * pxPerIn);
          const h = Math.max(2, p.hInches * pxPerIn);
          return (
            <View
              key={`piece-${idx}`}
              style={[
                styles.piece,
                { left, top, width: w, height: h },
              ]}
              testID={`gallery-wall-piece-${idx}`}
            >
              <View style={styles.pieceInner} />
            </View>
          );
        })}
      </View>

      {layout.note ? <Text style={styles.note}>{layout.note}</Text> : null}
    </View>
  );
}

const ACCENT = "#D6B475";
const INK = "#F2F1EE";
const MUTED = "#9AA0A6";
const SURFACE = "#16181B";
const BORDER = "#2A2D32";

const styles = StyleSheet.create({
  card: {
    backgroundColor: SURFACE,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: BORDER,
    padding: 16,
    gap: 12,
    alignItems: "stretch",
    boxShadow: "0px 6px 14px rgba(0,0,0,0.35)",
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  iconBubble: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "rgba(214,180,117,0.12)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(214,180,117,0.35)",
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    color: INK,
    fontSize: 14,
    fontWeight: "600",
    letterSpacing: 0.2,
  },
  subtitle: {
    color: MUTED,
    fontSize: 11,
    marginTop: 2,
  },
  wallPreview: {
    alignSelf: "center",
    backgroundColor: "#1E2125",
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: BORDER,
    overflow: "hidden",
  },
  piece: {
    position: "absolute",
    backgroundColor: "#0E0F10",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(214,180,117,0.55)",
    borderRadius: 2,
    padding: 2,
  },
  pieceInner: {
    flex: 1,
    backgroundColor: "#1A1B1E",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.06)",
  },
  note: {
    color: INK,
    fontSize: 12.5,
    lineHeight: 18,
    letterSpacing: 0.1,
  },
});
