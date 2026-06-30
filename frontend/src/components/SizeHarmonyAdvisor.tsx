/**
 * SizeHarmonyAdvisor.tsx — display-only card that surfaces the
 * AI's size-and-harmony reasoning when the Gemini orchestration
 * returns one.
 *
 * Sprint 2026-06-29 — created as a stable prototype so the AI
 * Designer screen's render tree is "wire-ready". The component
 * accepts the full advisor payload but renders a tasteful
 * placeholder when fields are missing, so plugging in live data
 * later is a 1-line change in AIDesigner.
 *
 * Contract (intentionally permissive — every field optional):
 *   harmonyScore?: 0–100 numeric "harmony" rating
 *   sizeAdvice?:   short prose paragraph e.g. "Aim for 60–72" wide"
 *   widthInches?:  recommended width in inches
 *   heightInches?: recommended height in inches
 *   centerlineInches?: floor-to-centre measurement
 *
 * Rendering rules:
 *   • If every advisor field is empty, the component returns null
 *     so the host screen doesn't paint a blank slot.
 *   • Otherwise renders a single card with the harmony score badge,
 *     advice paragraph, and a row of size/centerline measurements.
 */
import React from "react";
import { View, Text, StyleSheet, Platform } from "react-native";
import { Ionicons } from "@expo/vector-icons";

export type SizeHarmonyAdvice = {
  harmonyScore?: number | null;
  sizeAdvice?: string | null;
  widthInches?: number | null;
  heightInches?: number | null;
  centerlineInches?: number | null;
};

type Props = SizeHarmonyAdvice;

export default function SizeHarmonyAdvisor(
  props: Props,
): React.ReactElement | null {
  const {
    harmonyScore,
    sizeAdvice,
    widthInches,
    heightInches,
    centerlineInches,
  } = props;

  // Empty-state pruning — host screen renders nothing when no
  // advisor data is present. Cleaner than rendering a "no data"
  // card the user has to scroll past.
  const hasAny =
    typeof harmonyScore === "number" ||
    (typeof sizeAdvice === "string" && sizeAdvice.length > 0) ||
    typeof widthInches === "number" ||
    typeof heightInches === "number" ||
    typeof centerlineInches === "number";
  if (!hasAny) return null;

  const scorePct =
    typeof harmonyScore === "number"
      ? Math.max(0, Math.min(100, Math.round(harmonyScore)))
      : null;

  return (
    <View style={styles.card} testID="size-harmony-advisor">
      <View style={styles.headerRow}>
        <View style={styles.iconBubble}>
          <Ionicons name="resize-outline" size={16} color={ACCENT} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Size & Harmony</Text>
          <Text style={styles.subtitle}>
            Designer-tuned scale + proportion for this wall.
          </Text>
        </View>
        {scorePct !== null ? (
          <View style={styles.scorePill}>
            <Text style={styles.scoreVal}>{scorePct}</Text>
            <Text style={styles.scoreLabel}>HARMONY</Text>
          </View>
        ) : null}
      </View>

      {typeof sizeAdvice === "string" && sizeAdvice.length > 0 ? (
        <Text style={styles.advice}>{sizeAdvice}</Text>
      ) : null}

      <View style={styles.metricsRow}>
        {typeof widthInches === "number" ? (
          <Metric label="Width" value={`${Math.round(widthInches)}″`} />
        ) : null}
        {typeof heightInches === "number" ? (
          <Metric label="Height" value={`${Math.round(heightInches)}″`} />
        ) : null}
        {typeof centerlineInches === "number" ? (
          <Metric
            label="Centerline"
            value={`${Math.round(centerlineInches)}″`}
          />
        ) : null}
      </View>
    </View>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.metric}>
      <Text style={styles.metricVal}>{value}</Text>
      <Text style={styles.metricLabel}>{label}</Text>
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
    ...(Platform.OS !== "web"
      ? { boxShadow: "0px 6px 14px rgba(0,0,0,0.35)" }
      : { boxShadow: "0px 6px 14px rgba(0,0,0,0.35)" }),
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
  scorePill: {
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
    backgroundColor: "rgba(214,180,117,0.12)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(214,180,117,0.35)",
  },
  scoreVal: {
    color: ACCENT,
    fontSize: 18,
    fontWeight: "800",
    lineHeight: 20,
  },
  scoreLabel: {
    color: ACCENT,
    fontSize: 8,
    fontWeight: "700",
    letterSpacing: 1.0,
    marginTop: 1,
  },
  advice: {
    color: INK,
    fontSize: 12.5,
    lineHeight: 18,
    letterSpacing: 0.1,
  },
  metricsRow: {
    flexDirection: "row",
    gap: 10,
  },
  metric: {
    flex: 1,
    backgroundColor: "#1E2125",
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: "center",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: BORDER,
  },
  metricVal: {
    color: INK,
    fontSize: 16,
    fontWeight: "700",
    letterSpacing: 0.3,
  },
  metricLabel: {
    color: MUTED,
    fontSize: 9.5,
    fontWeight: "600",
    letterSpacing: 1.0,
    marginTop: 3,
    textTransform: "uppercase",
  },
});
