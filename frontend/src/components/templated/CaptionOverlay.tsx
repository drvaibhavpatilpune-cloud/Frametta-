/**
 * CaptionOverlay — Roadmap §P2 (Caption Engine UI Layout Layer)
 *
 * Elegant gallery-grade "sales sheet" caption baked into the curated
 * Mockup Studio canvas. Rendered INSIDE the `canvasShotRef` View so
 * `react-native-view-shot` captures it natively when the user taps
 * "Share to Socials".
 *
 * ── P2 Caption Engine extension ─────────────────────────────────────
 * The original overlay was a single fixed bottom-left "Studio Sale"
 * placard. This pass adds two orthogonal selection axes without
 * breaking the existing call sites:
 *
 *   • CaptionPosition  → BL | BR | TL | TR
 *       Anchors the placard to any of the four canvas corners with
 *       a 18 pt safe inset; auto-wraps long lines via `maxWidth = 62%`
 *       so an Auction-preset line never bleeds off the edge.
 *
 *   • CaptionPreset    → Minimal | Auction | Studio Sale
 *       Three editorial variants the user can cycle from the tray:
 *         · Minimal      — italic title + year, single line, hairline
 *         · Auction      — long catalog strip with bold LOT #
 *         · Studio Sale  — DEFAULT (existing dark placard with gold
 *                          rule + price). Preserves visual brand.
 *
 * ── Backward compatibility ─────────────────────────────────────────
 * The `data: CaptionData` + `canvasWidth` props are unchanged. The
 * new `position` and `preset` props are optional and default to
 * `'BL'` / `'Studio Sale'` — matching the previous behaviour exactly.
 * `artist`, `year`, `lotNumber` are optional additions to the data
 * shape, used only by the Minimal + Auction presets.
 */
import React from "react";
import { View, Text, StyleSheet, Platform } from "react-native";

import { Gallery as HOME } from "@/src/lib/theme";
import { shadowStyle } from "@/src/lib/shadowStyle";

export type CaptionPosition = "BL" | "BR" | "TL" | "TR";
export type CaptionPreset = "Minimal" | "Auction" | "Studio Sale";

export type CaptionData = {
  /** Title — used by all three presets. */
  title: string;
  /** Dimensions like 24" × 36" — used by Studio Sale + Auction. */
  dimensions: string;
  /** Medium like "Oil on linen" — used by Studio Sale + Auction. */
  medium: string;
  /** Price string — used by Studio Sale. */
  price: string;
  /** Artist name — used by Auction. Optional. */
  artist?: string;
  /** 4-char year like "2026" — used by Minimal + Auction. Optional. */
  year?: string;
  /** Auction lot number — used by Auction only. Optional. */
  lotNumber?: string;
};

export type CaptionOverlayProps = {
  data: CaptionData;
  /** Canvas width (px). Caption max-width = 62% of canvas. */
  canvasWidth: number;
  /** Anchor corner. Defaults to 'BL' (legacy behaviour). */
  position?: CaptionPosition;
  /** Editorial preset. Defaults to 'Studio Sale' (legacy look). */
  preset?: CaptionPreset;
  testID?: string;
};

const SERIF_FAMILY = Platform.select({
  ios: "Georgia",
  android: "serif",
  default: "serif",
});

const SAFE_INSET = 18;

/** Position-anchored container style. Same 18 pt inset on all 4 sides
 *  so the placard never crowds a frame moulding edge. */
function positionStyle(pos: CaptionPosition) {
  switch (pos) {
    case "TL":
      return { top: SAFE_INSET, left: SAFE_INSET, alignItems: "flex-start" as const };
    case "TR":
      return { top: SAFE_INSET, right: SAFE_INSET, alignItems: "flex-end" as const };
    case "BR":
      return { bottom: SAFE_INSET, right: SAFE_INSET, alignItems: "flex-end" as const };
    case "BL":
    default:
      return { bottom: SAFE_INSET, left: SAFE_INSET, alignItems: "flex-start" as const };
  }
}

export default function CaptionOverlay({
  data,
  canvasWidth,
  position = "BL",
  preset = "Studio Sale",
  testID,
}: CaptionOverlayProps) {
  const title = data.title.trim();
  const dimensions = data.dimensions.trim();
  const medium = data.medium.trim();
  const price = data.price.trim();
  const artist = (data.artist || "").trim();
  const year = (data.year || "").trim();
  const lotNumber = (data.lotNumber || "").trim();

  // Compute "has any field that this preset would render". If a user
  // toggles the overlay on but hasn't filled anything in yet, render
  // nothing rather than a blank card.
  let hasAny = false;
  if (preset === "Minimal") {
    hasAny = !!(title || year);
  } else if (preset === "Auction") {
    hasAny = !!(title || artist || medium || dimensions || year || lotNumber);
  } else {
    hasAny = !!(title || dimensions || medium || price);
  }
  if (!hasAny) return null;

  const maxWidth = Math.round(canvasWidth * 0.62);

  return (
    <View
      style={[styles.wrapper, positionStyle(position)]}
      pointerEvents="none"
      testID={testID || "canvas-caption-overlay"}
    >
      {preset === "Minimal" ? (
        <MinimalCard
          title={title}
          year={year}
          maxWidth={maxWidth}
        />
      ) : preset === "Auction" ? (
        <AuctionCard
          title={title}
          artist={artist}
          medium={medium}
          dimensions={dimensions}
          year={year}
          lotNumber={lotNumber}
          maxWidth={maxWidth}
        />
      ) : (
        <StudioSaleCard
          title={title}
          dimensions={dimensions}
          medium={medium}
          price={price}
          maxWidth={maxWidth}
        />
      )}
    </View>
  );
}

// ───────────────────────────────────────────────────────────────────
// PRESET — STUDIO SALE (default; preserves the legacy dark placard).
// ───────────────────────────────────────────────────────────────────
function StudioSaleCard({
  title,
  dimensions,
  medium,
  price,
  maxWidth,
}: {
  title: string;
  dimensions: string;
  medium: string;
  price: string;
  maxWidth: number;
}) {
  const metaSegments = [dimensions, medium].filter(Boolean);
  const metaLine = metaSegments.join("  ·  ");
  return (
    <View style={[styles.studioCard, { maxWidth }]}>
      {title ? (
        <Text
          style={[styles.studioTitle, { fontFamily: SERIF_FAMILY }]}
          numberOfLines={2}
        >
          {title}
        </Text>
      ) : null}

      {metaLine ? (
        <Text style={styles.studioMeta} numberOfLines={1}>
          {metaLine}
        </Text>
      ) : null}

      {price ? (
        <View style={styles.studioPriceRow}>
          <View style={styles.studioGoldRule} />
          <Text style={styles.studioPrice}>{price}</Text>
        </View>
      ) : null}
    </View>
  );
}

// ───────────────────────────────────────────────────────────────────
// PRESET — MINIMAL (hairline single-line italic, very low-key).
// ───────────────────────────────────────────────────────────────────
function MinimalCard({
  title,
  year,
  maxWidth,
}: {
  title: string;
  year: string;
  maxWidth: number;
}) {
  const shownTitle = title || "Untitled";
  const shownYear = year ? `, ${year}` : "";
  return (
    <View style={[styles.minimalCard, { maxWidth }]}>
      <Text
        style={[styles.minimalText, { fontFamily: SERIF_FAMILY }]}
        numberOfLines={2}
      >
        {shownTitle}
        <Text style={styles.minimalYear}>{shownYear}</Text>
      </Text>
    </View>
  );
}

// ───────────────────────────────────────────────────────────────────
// PRESET — AUCTION (catalog strip with bold LOT # and small-caps body).
// ───────────────────────────────────────────────────────────────────
function AuctionCard({
  title,
  artist,
  medium,
  dimensions,
  year,
  lotNumber,
  maxWidth,
}: {
  title: string;
  artist: string;
  medium: string;
  dimensions: string;
  year: string;
  lotNumber: string;
  maxWidth: number;
}) {
  // Filter out empty fragments so the separator dots never appear
  // double or as leading/trailing punctuation.
  const tail = [artist, title, medium, dimensions, year]
    .filter(Boolean)
    .join("  ·  ");
  return (
    <View style={[styles.auctionCard, { maxWidth }]}>
      <Text style={styles.auctionText} numberOfLines={3}>
        {lotNumber ? (
          <Text style={styles.auctionLot}>{`LOT ${lotNumber}`}</Text>
        ) : null}
        {lotNumber && tail ? (
          <Text style={styles.auctionBody}>{`  ·  `}</Text>
        ) : null}
        <Text style={styles.auctionBody}>{tail}</Text>
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  // Wrapper is the absolute-positioned anchor; the actual card sits
  // inside so per-corner `alignItems` can flush a right-anchored card
  // to its right edge without dragging the whole wrap layout.
  wrapper: {
    position: "absolute",
    zIndex: 30,
    // Hard cap on the wrapper too, so right/left anchored auction
    // strips don't try to span > 62% of the canvas before alignItems
    // can flush them to their corner.
    maxWidth: "62%",
  },

  // ── STUDIO SALE (legacy / default) ───────────────────────────────
  studioCard: {
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 6,
    backgroundColor: "rgba(8,8,10,0.78)",
    borderLeftWidth: 2,
    borderLeftColor: HOME.gold,
    // Cross-platform card shadow (sprint 2026-07-15 migration).
    ...shadowStyle({
      color: "#000",
      opacity: 0.35,
      radius: 10,
      offsetY: 4,
      elevation: 6,
    }),
  },
  studioTitle: {
    color: "#FAF8F2",
    fontSize: 16,
    fontWeight: "600",
    lineHeight: 20,
    letterSpacing: 0.2,
  },
  studioMeta: {
    marginTop: 4,
    color: "rgba(250,248,242,0.78)",
    fontSize: 10,
    fontWeight: "500",
    letterSpacing: 1.4,
    textTransform: "uppercase",
  },
  studioPriceRow: {
    marginTop: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  studioGoldRule: {
    width: 16,
    height: 1.2,
    backgroundColor: HOME.gold,
    opacity: 0.85,
  },
  studioPrice: {
    color: HOME.gold,
    fontSize: 13,
    fontWeight: "700",
    letterSpacing: 0.6,
    fontVariant: ["tabular-nums"],
  },

  // ── MINIMAL (hairline italic single line) ────────────────────────
  minimalCard: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 3,
    backgroundColor: "rgba(8,8,10,0.55)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(212,175,55,0.45)", // soft gold hairline
  },
  minimalText: {
    color: "#FAF8F2",
    fontSize: 13,
    fontStyle: "italic",
    lineHeight: 17,
    letterSpacing: 0.2,
  },
  minimalYear: {
    fontStyle: "normal",
    color: "rgba(250,248,242,0.75)",
  },

  // ── AUCTION (catalog strip, small-caps with bold LOT #) ──────────
  auctionCard: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 2,
    backgroundColor: "rgba(8,8,10,0.82)",
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: HOME.gold,
  },
  auctionText: {
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 1.2,
    textTransform: "uppercase",
  },
  auctionLot: {
    color: HOME.gold,
    fontWeight: "800",
  },
  auctionBody: {
    color: "rgba(250,248,242,0.92)",
    fontWeight: "500",
  },
});
