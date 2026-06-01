import React, { useMemo, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { Fonts } from "@/src/lib/theme";
import { exportBus } from "@/src/lib/exportBus";
import {
  computeWallRecommendation,
  formatInchesAsFeet,
  type WallRecommendation,
} from "@/src/lib/wallRecommendation";
import WallScaleCard from "@/src/components/recommendation/WallScaleCard";

/**
 * Wall Size Recommendation screen — Phase T3.
 *
 * Reads the current artwork snapshot from the exportBus and surfaces
 * the recommendation engine's output as editorial curator-grade
 * guidance. Lives parallel to the Artwork Documents flow and reuses
 * the same bus handoff pattern (seed bus on Export → push route).
 *
 * Layout, top to bottom:
 *   1. Header with title + tier badge ("Gallery scale", "Statement…").
 *   2. Curator notes — editorial paragraph block.
 *   3. Wall scale cards — Small / Ideal / Large elevation sketches.
 *   4. Optional wall-width input + inline verdict.
 *   5. Room suitability list with star ratings.
 *   6. Upgrade suggestions (only for XS / S tiers).
 *
 * Design language: museum-restrained editorial. Numbers exist but
 * are never the headline — copy carries the recommendation.
 */
export default function WallRecommendationScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const snap = exportBus.read();
  const [userWallFt, setUserWallFt] = useState<string>("");

  const recommendation: WallRecommendation | null = useMemo(() => {
    if (!snap?.frame || !snap?.size) return null;
    const userWallIn = parseUserWall(userWallFt);
    return computeWallRecommendation({
      artworkSize: snap.size,
      frame: snap.frame,
      userWallIn,
    });
  }, [snap?.frame, snap?.size, userWallFt]);

  if (!recommendation) {
    return (
      <View style={[styles.root, { paddingTop: insets.top + 24 }]}>
        <Text style={styles.emptyTitle}>No artwork loaded</Text>
        <Text style={styles.emptyBody}>
          Compose an artwork in Export, then return here to see the
          recommendation.
        </Text>
        <TouchableOpacity onPress={() => router.back()} style={styles.emptyBackBtn}>
          <Text style={styles.emptyBackTxt}>BACK</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const r = recommendation;
  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: "#F8F4ED" }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView
        contentContainerStyle={[
          styles.scrollPad,
          { paddingTop: insets.top + 14, paddingBottom: insets.bottom + 60 },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        {/* HEADER */}
        <View style={styles.headerRow}>
          <TouchableOpacity onPress={() => router.back()} hitSlop={8}>
            <Ionicons name="chevron-back" size={22} color="#1A1817" />
          </TouchableOpacity>
          <Text style={styles.headerKicker}>WALL RECOMMENDATION</Text>
          <View style={{ width: 22 }} />
        </View>

        {/* TIER BADGE + DIMENSIONS LINE */}
        <View style={styles.tierBlock}>
          <Text style={styles.tierBadge}>{r.tierLabel.toUpperCase()} SCALE</Text>
          <Text style={styles.tierBody}>
            {r.tierLabel} is the editorial register this piece sits in. The
            curator notes below describe where it lives most beautifully.
          </Text>
        </View>

        {/* CURATOR NOTES */}
        <Section number="01" title="Curator notes">
          {r.curatorNotes.map((line, i) => (
            <Text key={i} style={styles.noteLine}>
              {line}
            </Text>
          ))}
        </Section>

        {/* WALL SCALE CARDS */}
        <Section number="02" title="Visual scale">
          <Text style={styles.sectionIntro}>
            How the artwork reads against three reference walls.
          </Text>
          <View style={styles.scaleRow}>
            <WallScaleCard
              width={(SCREEN_W - 32 - 16) / 3}
              label="Tight wall"
              verdict="too-small"
              verdictLabel="Too small"
              wallWidthIn={r.wallFit.minIn * 0.7}
              artworkWidthIn={r.framedWidthIn}
              artworkHeightIn={r.framedHeightIn}
            />
            <WallScaleCard
              width={(SCREEN_W - 32 - 16) / 3}
              label="Ideal wall"
              verdict="recommended"
              verdictLabel="Recommended"
              wallWidthIn={r.wallFit.idealIn}
              artworkWidthIn={r.framedWidthIn}
              artworkHeightIn={r.framedHeightIn}
            />
            <WallScaleCard
              width={(SCREEN_W - 32 - 16) / 3}
              label="Open wall"
              verdict="oversized"
              verdictLabel="Oversized"
              wallWidthIn={r.wallFit.maxIn * 1.4}
              artworkWidthIn={r.framedWidthIn}
              artworkHeightIn={r.framedHeightIn}
            />
          </View>
          <Text style={styles.fitRange}>
            Works on walls from{" "}
            <Text style={styles.fitRangeAccent}>
              {formatInchesAsFeet(r.wallFit.minIn)}
            </Text>{" "}
            to{" "}
            <Text style={styles.fitRangeAccent}>
              {formatInchesAsFeet(r.wallFit.maxIn)}
            </Text>
            . The conversation lands at{" "}
            <Text style={styles.fitRangeAccent}>
              {formatInchesAsFeet(r.wallFit.idealIn)}
            </Text>
            .
          </Text>
        </Section>

        {/* USER WALL INPUT */}
        <Section number="03" title="Your wall">
          <Text style={styles.sectionIntro}>
            Enter your wall width (feet) for a personalised verdict.
          </Text>
          <View style={styles.wallInputRow}>
            <TextInput
              value={userWallFt}
              onChangeText={setUserWallFt}
              placeholder="—"
              placeholderTextColor="#B0A99C"
              keyboardType="decimal-pad"
              returnKeyType="done"
              style={styles.wallInput}
              testID="wall-width-input"
              maxLength={5}
            />
            <Text style={styles.wallInputUnit}>FT</Text>
          </View>
          {r.userWallFeedback ? (
            <View
              style={[
                styles.feedbackPill,
                FEEDBACK_TONE[r.userWallFeedback.verdict],
              ]}
            >
              <Text
                style={[
                  styles.feedbackVerdict,
                  { color: FEEDBACK_TONE[r.userWallFeedback.verdict].fg },
                ]}
              >
                {r.userWallFeedback.verdict.toUpperCase().replace(/-/g, " ")}
              </Text>
              <Text style={styles.feedbackCopy}>
                {r.userWallFeedback.copy}
              </Text>
            </View>
          ) : null}
        </Section>

        {/* ROOM SUITABILITY */}
        <Section number="04" title="Room suitability">
          <Text style={styles.sectionIntro}>
            Where this piece earns its place.
          </Text>
          <View style={styles.roomList}>
            {r.roomConfidence.map((entry) => (
              <View key={entry.room} style={styles.roomRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.roomName}>{entry.room}</Text>
                  {entry.note ? (
                    <Text style={styles.roomNote}>{entry.note}</Text>
                  ) : null}
                </View>
                <Stars rating={entry.stars} />
              </View>
            ))}
          </View>
        </Section>

        {/* UPGRADE SUGGESTIONS */}
        {r.upgradeSuggestions.length > 0 ? (
          <Section number="05" title="If you'd like more presence">
            <Text style={styles.sectionIntro}>
              Three quiet ways to lend this piece additional weight on the
              wall.
            </Text>
            {r.upgradeSuggestions.map((line, i) => (
              <View key={i} style={styles.upgradeRow}>
                <View style={styles.upgradeBullet} />
                <Text style={styles.upgradeTxt}>{line}</Text>
              </View>
            ))}
          </Section>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

// ── Subcomponents ──────────────────────────────────────────────────

function Section({
  number,
  title,
  children,
}: {
  number: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHead}>
        <Text style={styles.sectionNumber}>{number}</Text>
        <Text style={styles.sectionTitle}>{title}</Text>
      </View>
      <View style={styles.sectionBody}>{children}</View>
    </View>
  );
}

function Stars({ rating }: { rating: number }) {
  // 0–5 with half-star awareness.
  const items: ("full" | "half" | "empty")[] = [];
  for (let i = 0; i < 5; i++) {
    const v = rating - i;
    items.push(v >= 1 ? "full" : v >= 0.5 ? "half" : "empty");
  }
  return (
    <View style={{ flexDirection: "row", gap: 2 }}>
      {items.map((k, i) => (
        <Ionicons
          key={i}
          name={k === "full" ? "star" : k === "half" ? "star-half" : "star-outline"}
          size={13}
          color={k === "empty" ? "#C5BFB3" : "#7A5A35"}
        />
      ))}
    </View>
  );
}

// ── Helpers ────────────────────────────────────────────────────────

function parseUserWall(ft: string): number | undefined {
  const n = parseFloat(ft);
  if (!isFinite(n) || n <= 0) return undefined;
  return n * 12;
}

import { Dimensions } from "react-native";
const SCREEN_W = Dimensions.get("window").width;

// ── Styles ─────────────────────────────────────────────────────────

const FEEDBACK_TONE: Record<
  "ideal" | "small-works" | "overscaled" | "tight",
  { backgroundColor: string; borderColor: string; fg: string }
> = {
  ideal: { backgroundColor: "#E8EDE3", borderColor: "#B7C5A6", fg: "#3D5128" },
  "small-works": { backgroundColor: "#EDE6DA", borderColor: "#C7B898", fg: "#6E5A2E" },
  overscaled: { backgroundColor: "#EDE6DA", borderColor: "#C7B898", fg: "#6E5A2E" },
  tight: { backgroundColor: "#F5E9E2", borderColor: "#E0C4B0", fg: "#7A3B1F" },
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "#F8F4ED",
    paddingHorizontal: 24,
  },
  scrollPad: {
    paddingHorizontal: 16,
  },
  emptyTitle: {
    fontFamily: Fonts.display,
    fontStyle: "italic",
    fontSize: 22,
    color: "#1A1817",
    textAlign: "center",
    marginTop: 80,
  },
  emptyBody: {
    fontFamily: Fonts.body,
    fontSize: 14,
    lineHeight: 21,
    color: "#6E665C",
    textAlign: "center",
    marginTop: 14,
  },
  emptyBackBtn: {
    alignSelf: "center",
    marginTop: 26,
    paddingHorizontal: 22,
    paddingVertical: 11,
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#1A1817",
  },
  emptyBackTxt: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 11,
    letterSpacing: 2,
    color: "#1A1817",
  },

  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 4,
    marginBottom: 18,
  },
  headerKicker: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 10,
    letterSpacing: 3,
    color: "#1A1817",
  },

  tierBlock: {
    backgroundColor: "#FBF7EE",
    borderRadius: 4,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#D4CCBC",
    padding: 20,
    marginBottom: 22,
  },
  tierBadge: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 11,
    letterSpacing: 3.2,
    color: "#7A5A35",
    marginBottom: 8,
  },
  tierBody: {
    fontFamily: Fonts.body,
    fontSize: 13,
    lineHeight: 20,
    color: "#1A1817",
    fontStyle: "italic",
  },

  section: {
    marginBottom: 28,
  },
  sectionHead: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 12,
    marginBottom: 12,
    paddingBottom: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#D4CCBC",
  },
  sectionNumber: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 11,
    letterSpacing: 2,
    color: "#8A8378",
  },
  sectionTitle: {
    fontFamily: Fonts.display,
    fontStyle: "italic",
    fontSize: 19,
    color: "#1A1817",
  },
  sectionBody: {
    paddingHorizontal: 2,
  },
  sectionIntro: {
    fontFamily: Fonts.body,
    fontSize: 12,
    lineHeight: 18,
    color: "#6E665C",
    marginBottom: 12,
  },

  noteLine: {
    fontFamily: Fonts.body,
    fontSize: 13,
    lineHeight: 20,
    color: "#1A1817",
    marginBottom: 8,
  },

  scaleRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 8,
    marginBottom: 12,
  },
  fitRange: {
    fontFamily: Fonts.body,
    fontStyle: "italic",
    fontSize: 12,
    lineHeight: 18,
    color: "#1A1817",
    marginTop: 6,
  },
  fitRangeAccent: {
    fontFamily: Fonts.bodySemibold,
    fontStyle: "normal",
    color: "#7A5A35",
  },

  wallInputRow: {
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: 0.5,
    borderBottomColor: "#1A1817",
    paddingBottom: 8,
    gap: 10,
    marginBottom: 12,
  },
  wallInput: {
    flex: 1,
    fontFamily: Fonts.display,
    fontStyle: "italic",
    fontSize: 28,
    color: "#1A1817",
    paddingVertical: 4,
  },
  wallInputUnit: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 11,
    letterSpacing: 2.2,
    color: "#8A8378",
  },
  feedbackPill: {
    borderRadius: 4,
    padding: 14,
    borderWidth: StyleSheet.hairlineWidth,
    marginTop: 4,
  },
  feedbackVerdict: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 10,
    letterSpacing: 2,
    marginBottom: 5,
  },
  feedbackCopy: {
    fontFamily: Fonts.body,
    fontSize: 12.5,
    lineHeight: 19,
    color: "#1A1817",
  },

  roomList: {
    gap: 2,
  },
  roomRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#E5DDCD",
    gap: 12,
  },
  roomName: {
    fontFamily: Fonts.body,
    fontSize: 13,
    color: "#1A1817",
  },
  roomNote: {
    fontFamily: Fonts.body,
    fontStyle: "italic",
    fontSize: 11,
    color: "#8A8378",
    marginTop: 2,
  },

  upgradeRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    paddingVertical: 6,
  },
  upgradeBullet: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: "#7A5A35",
    marginTop: 8,
  },
  upgradeTxt: {
    flex: 1,
    fontFamily: Fonts.body,
    fontSize: 13,
    lineHeight: 20,
    color: "#1A1817",
  },
});
