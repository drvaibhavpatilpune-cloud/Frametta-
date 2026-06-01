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
  Dimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";

import { Fonts } from "@/src/lib/theme";
import { exportBus } from "@/src/lib/exportBus";
import {
  computeWallRecommendation,
  formatInchesAsFeet,
  type WallRecommendation,
  type PrintRecommendation,
  type DisplayImpactScores,
  type CollectorReadiness,
  type PlacementAdvice,
} from "@/src/lib/wallRecommendation";
import WallScaleCard from "@/src/components/recommendation/WallScaleCard";

/**
 * Display Advisor — repositioned screen (June 2025).
 *
 * Replaces the prior "Wall Recommendation" screen. The route URL
 * remains `/wall-recommendation` for navigation stability; the
 * user-facing label is "Display Advisor" throughout.
 *
 * The redesign moves from editorial-article structure (curator
 * paragraphs + arbitrary room-star ratings) to a concrete artist's
 * decision tool. Each section answers a specific question:
 *
 *   01. Display Impact — how does this artwork actually score?
 *   02. Visual Scale   — what wall sizes does it work on?
 *   03. Print Sizes    — what would scaling up unlock?
 *   04. Your Wall      — verdict for a specific wall width.
 *   05. Gallery Wall   — how could this expand into a display system?
 *   06. Placement Advice — where to hang and where to avoid.
 *   07. Collector Readiness — what documents are share-ready?
 *
 * Design language is unchanged (museum-restrained editorial, parchment
 * ground, Playfair italic display, Outfit small-caps labels).
 */
export default function DisplayAdvisorScreen() {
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
      metadata: snap.metadata ?? null,
      userWallIn,
    });
  }, [snap?.frame, snap?.size, snap?.metadata, userWallFt]);

  if (!recommendation) {
    return (
      <View style={[styles.root, { paddingTop: insets.top + 24 }]}>
        <Text style={styles.emptyTitle}>No artwork loaded</Text>
        <Text style={styles.emptyBody}>
          Compose an artwork in Export, then return here for placement
          and presentation guidance.
        </Text>
        <TouchableOpacity onPress={() => router.back()} style={styles.emptyBackBtn}>
          <Text style={styles.emptyBackTxt}>BACK</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const r = recommendation;
  const aw = r.artworkWidthIn;
  const ah = r.artworkHeightIn;

  const goToDocs = () => {
    Haptics.selectionAsync().catch(() => {});
    router.push("/presentation-kit" as any);
  };

  // Diptych is a real toggle on the export screen; tapping the
  // diptych tile here returns the user to Export with a hint to
  // switch the presentation format. Triptych / Gallery Wall /
  // Salon are roadmapped (Phase T4) so they render as "Coming soon".
  const goToExport = () => {
    Haptics.selectionAsync().catch(() => {});
    router.back();
  };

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
        showsVerticalScrollIndicator={false}
      >
        {/* HEADER */}
        <View style={styles.headerRow}>
          <TouchableOpacity onPress={() => router.back()} hitSlop={8} testID="advisor-back">
            <Ionicons name="chevron-back" size={22} color="#1A1817" />
          </TouchableOpacity>
          <Text style={styles.headerKicker}>DISPLAY ADVISOR</Text>
          <View style={{ width: 22 }} />
        </View>

        {/* SUMMARY BLOCK — tier + current artwork size + visual presence + ideal wall */}
        <View style={styles.summaryBlock}>
          <Text style={styles.summaryBadge}>{r.tierLabel.toUpperCase()} SCALE</Text>
          <View style={styles.summaryGrid}>
            <SummaryCell label="Current Size" value={`${aw} × ${ah} in`} />
            <SummaryCell label="Visual Presence" value={r.visualPresence} />
            <SummaryCell
              label="Ideal Wall Width"
              value={`${Math.round(r.wallFit.minIn)}–${Math.round(r.wallFit.maxIn)} in`}
            />
          </View>
        </View>

        {/* 01 DISPLAY IMPACT */}
        <Section number="01" title="Display Impact">
          <Text style={styles.sectionIntro}>
            A professional assessment of how this composition reads on a wall.
          </Text>
          <View style={styles.impactList}>
            <ImpactRow label="Artwork Scale" score={r.impact.artworkScale} />
            <ImpactRow label="Frame Presence" score={r.impact.framePresence} />
            <ImpactRow label="Mat Balance" score={r.impact.matBalance} />
            <ImpactRow label="Wall Readiness" score={r.impact.wallReadiness} />
          </View>
          <View style={styles.overallRow}>
            <Text style={styles.overallLabel}>OVERALL</Text>
            <Text style={styles.overallScore}>{r.impact.overall}</Text>
          </View>
        </Section>

        {/* 02 VISUAL SCALE */}
        <Section number="02" title="Visual Scale">
          <Text style={styles.sectionIntro}>
            How the artwork reads against three reference walls.
          </Text>
          <View style={styles.scaleRow}>
            <WallScaleCard
              width={(SCREEN_W - 32 - 16) / 3}
              label="Small wall"
              verdict="too-small"
              verdictLabel="Too small"
              wallWidthIn={r.wallFit.minIn * 0.7}
              artworkWidthIn={r.framedWidthIn}
              artworkHeightIn={r.framedHeightIn}
            />
            <WallScaleCard
              width={(SCREEN_W - 32 - 16) / 3}
              label="Balanced scale"
              verdict="recommended"
              verdictLabel="Recommended"
              wallWidthIn={r.wallFit.idealIn}
              artworkWidthIn={r.framedWidthIn}
              artworkHeightIn={r.framedHeightIn}
            />
            <WallScaleCard
              width={(SCREEN_W - 32 - 16) / 3}
              label="Oversized wall"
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

        {/* 03 RECOMMENDED PRINT SIZES */}
        {r.printLadder.length > 0 ? (
          <Section number="03" title="Recommended Print Sizes">
            <Text style={styles.sectionIntro}>
              Larger editions of this artwork that keep the same aspect ratio.
              Each unlocks a different kind of wall presence.
            </Text>
            <View style={styles.currentSizeRow}>
              <Text style={styles.currentSizeLabel}>CURRENT</Text>
              <Text style={styles.currentSizeValue}>{aw} × {ah} in</Text>
            </View>
            <View style={styles.ladderList}>
              {r.printLadder.map((rec, i) => (
                <PrintLadderRow key={`${rec.widthIn}x${rec.heightIn}`} rec={rec} />
              ))}
            </View>
          </Section>
        ) : null}

        {/* 04 YOUR WALL */}
        <Section number="04" title="Your Wall">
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

        {/* 05 GALLERY WALL OPTIONS */}
        <Section number="05" title="Gallery Wall Options">
          <Text style={styles.sectionIntro}>
            Ways this artwork could expand into a larger display system.
          </Text>
          <View style={styles.galleryGrid}>
            <GalleryTile
              kind="single"
              title="Single Work"
              caption="The current composition."
              active
              onPress={goToExport}
            />
            <GalleryTile
              kind="diptych"
              title="Diptych"
              caption="Pair with a companion. Live in Export."
              active
              onPress={goToExport}
            />
            <GalleryTile
              kind="triptych"
              title="Triptych"
              caption="Three-panel arrangement."
              comingSoon
            />
            <GalleryTile
              kind="grid"
              title="Gallery Wall"
              caption="Curated cluster of works."
              comingSoon
            />
            <GalleryTile
              kind="salon"
              title="Salon"
              caption="Floor-to-ceiling salon hang."
              comingSoon
            />
          </View>
        </Section>

        {/* 06 PLACEMENT ADVICE */}
        <Section number="06" title="Placement Advice">
          <Text style={styles.sectionIntro}>
            Concrete guidance for hanging this piece.
          </Text>

          <AdviceBlock
            heading="Best Use"
            items={r.placementAdvice.bestUse}
            tone="positive"
          />
          <AdviceBlock
            heading="Avoid"
            items={r.placementAdvice.avoid}
            tone="warning"
          />
          {r.placementAdvice.increase.length > 0 ? (
            <AdviceBlock
              heading="To Increase Presence"
              items={r.placementAdvice.increase}
              tone="neutral"
            />
          ) : null}
        </Section>

        {/* 07 COLLECTOR READINESS */}
        <Section number="07" title="Collector Readiness">
          <Text style={styles.sectionIntro}>
            Documentation status for sharing, archiving, and exhibiting.
          </Text>

          <View style={styles.readinessList}>
            {r.collectorReadiness.items.map((item, i) => (
              <View key={i} style={styles.readinessRow}>
                <Ionicons
                  name={item.ok ? "checkmark-circle" : "ellipse-outline"}
                  size={18}
                  color={item.ok ? "#3D5128" : "#B0A99C"}
                />
                <Text
                  style={[
                    styles.readinessLabel,
                    !item.ok && styles.readinessLabelMuted,
                  ]}
                >
                  {item.label}
                </Text>
              </View>
            ))}
          </View>

          <View style={styles.readinessScoreRow}>
            <Text style={styles.readinessScoreLabel}>OVERALL READINESS</Text>
            <Text style={styles.readinessScoreValue}>
              {r.collectorReadiness.score}
              <Text style={styles.readinessScoreOf}>/100</Text>
            </Text>
          </View>

          <View style={styles.readinessActions}>
            <TouchableOpacity
              style={styles.readinessBtn}
              onPress={goToDocs}
              activeOpacity={0.8}
              testID="advisor-open-docs"
            >
              <Ionicons name="document-text-outline" size={14} color="#F8F4ED" />
              <Text style={styles.readinessBtnTxt}>OPEN ARTWORK DOCUMENTS</Text>
            </TouchableOpacity>
            <Text style={styles.readinessHint}>
              Generate Certificate, Exhibition Label, Information Sheet, and the
              Collector Package archive.
            </Text>
          </View>
        </Section>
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

function SummaryCell({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.summaryCell}>
      <Text style={styles.summaryLabel}>{label.toUpperCase()}</Text>
      <Text style={styles.summaryValue} numberOfLines={2}>
        {value}
      </Text>
    </View>
  );
}

/** Score row with a horizontal bar visualisation. */
function ImpactRow({ label, score }: { label: string; score: number }) {
  return (
    <View style={styles.impactRow}>
      <View style={styles.impactRowTop}>
        <Text style={styles.impactLabel}>{label}</Text>
        <Text style={styles.impactScore}>{score}</Text>
      </View>
      <View style={styles.impactBarTrack}>
        <View
          style={[
            styles.impactBarFill,
            { width: `${Math.min(100, Math.max(0, score))}%` },
          ]}
        />
      </View>
    </View>
  );
}

function PrintLadderRow({ rec }: { rec: PrintRecommendation }) {
  return (
    <View style={styles.ladderRow}>
      <View style={styles.ladderRowHead}>
        <Text style={styles.ladderSize}>{rec.label}</Text>
        <View style={styles.ladderStars}>
          <StaticStars rating={rec.stars} />
        </View>
      </View>
      <Text style={styles.ladderImpact}>{rec.impactLabel.toUpperCase()}</Text>
      <Text style={styles.ladderDesc}>{rec.description}</Text>
    </View>
  );
}

function StaticStars({ rating }: { rating: number }) {
  const items: ("full" | "empty")[] = [];
  for (let i = 0; i < 5; i++) {
    items.push(rating - i >= 1 ? "full" : "empty");
  }
  return (
    <View style={{ flexDirection: "row", gap: 2 }}>
      {items.map((k, i) => (
        <Ionicons
          key={i}
          name={k === "full" ? "star" : "star-outline"}
          size={12}
          color={k === "empty" ? "#C5BFB3" : "#7A5A35"}
        />
      ))}
    </View>
  );
}

function GalleryTile({
  kind,
  title,
  caption,
  active,
  comingSoon,
  onPress,
}: {
  kind: "single" | "diptych" | "triptych" | "grid" | "salon";
  title: string;
  caption: string;
  active?: boolean;
  comingSoon?: boolean;
  onPress?: () => void;
}) {
  const content = (
    <View style={[styles.galleryTile, comingSoon && styles.galleryTileMuted]}>
      <View style={styles.galleryDiagram}>
        <GalleryDiagram kind={kind} muted={!!comingSoon} />
      </View>
      <Text style={[styles.galleryTitle, comingSoon && styles.galleryTitleMuted]}>
        {title}
      </Text>
      <Text
        style={[styles.galleryCaption, comingSoon && styles.galleryCaptionMuted]}
        numberOfLines={2}
      >
        {caption}
      </Text>
      {comingSoon ? (
        <View style={styles.galleryBadge}>
          <Text style={styles.galleryBadgeTxt}>COMING SOON</Text>
        </View>
      ) : active ? (
        <View style={styles.galleryBadgeLive}>
          <Ionicons name="checkmark" size={10} color="#3D5128" />
          <Text style={styles.galleryBadgeLiveTxt}>LIVE</Text>
        </View>
      ) : null}
    </View>
  );
  if (comingSoon || !onPress) return content;
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.8}>
      {content}
    </TouchableOpacity>
  );
}

/** Tiny schematic diagram for each arrangement kind. */
function GalleryDiagram({
  kind,
  muted,
}: {
  kind: "single" | "diptych" | "triptych" | "grid" | "salon";
  muted: boolean;
}) {
  const ink = muted ? "#B0A99C" : "#1A1817";
  const fill = muted ? "#E5DDCD" : "#D4CCBC";
  const W = 88;
  const H = 50;
  // Wall outline behind every diagram for context.
  const wall = (
    <View
      style={{
        position: "absolute",
        left: 4,
        right: 4,
        top: 4,
        bottom: 4,
        borderWidth: 0.5,
        borderColor: ink,
        borderRadius: 1,
        opacity: 0.35,
      }}
    />
  );
  // Helpers
  const tile = (style: any) => (
    <View
      style={[
        {
          backgroundColor: fill,
          borderWidth: 0.5,
          borderColor: ink,
        },
        style,
      ]}
    />
  );
  return (
    <View style={{ width: W, height: H, position: "relative", alignItems: "center", justifyContent: "center" }}>
      {wall}
      {kind === "single" && tile({ width: 22, height: 28 })}
      {kind === "diptych" && (
        <View style={{ flexDirection: "row", gap: 6 }}>
          {tile({ width: 18, height: 24 })}
          {tile({ width: 18, height: 24 })}
        </View>
      )}
      {kind === "triptych" && (
        <View style={{ flexDirection: "row", gap: 5 }}>
          {tile({ width: 14, height: 26 })}
          {tile({ width: 14, height: 26 })}
          {tile({ width: 14, height: 26 })}
        </View>
      )}
      {kind === "grid" && (
        <View style={{ gap: 4 }}>
          <View style={{ flexDirection: "row", gap: 4 }}>
            {tile({ width: 14, height: 14 })}
            {tile({ width: 14, height: 14 })}
            {tile({ width: 14, height: 14 })}
          </View>
          <View style={{ flexDirection: "row", gap: 4 }}>
            {tile({ width: 14, height: 14 })}
            {tile({ width: 14, height: 14 })}
            {tile({ width: 14, height: 14 })}
          </View>
        </View>
      )}
      {kind === "salon" && (
        <View style={{ position: "relative", width: 72, height: 38 }}>
          {/* Asymmetric salon-style cluster */}
          <View style={{ position: "absolute", left: 2, top: 0 }}>
            {tile({ width: 22, height: 16 })}
          </View>
          <View style={{ position: "absolute", left: 28, top: 4 }}>
            {tile({ width: 14, height: 22 })}
          </View>
          <View style={{ position: "absolute", left: 46, top: 0 }}>
            {tile({ width: 18, height: 12 })}
          </View>
          <View style={{ position: "absolute", left: 4, top: 22 }}>
            {tile({ width: 18, height: 14 })}
          </View>
          <View style={{ position: "absolute", left: 50, top: 18 }}>
            {tile({ width: 14, height: 18 })}
          </View>
        </View>
      )}
    </View>
  );
}

function AdviceBlock({
  heading,
  items,
  tone,
}: {
  heading: string;
  items: string[];
  tone: "positive" | "warning" | "neutral";
}) {
  if (items.length === 0) return null;
  const palette = ADVICE_TONE[tone];
  const iconName: any =
    tone === "positive" ? "checkmark" : tone === "warning" ? "close" : "ellipse";
  return (
    <View style={styles.adviceBlock}>
      <Text style={[styles.adviceHeading, { color: palette.fg }]}>
        {heading.toUpperCase()}
      </Text>
      {items.map((line, i) => (
        <View key={i} style={styles.adviceRow}>
          <View style={[styles.adviceIcon, { backgroundColor: palette.bg, borderColor: palette.border }]}>
            <Ionicons name={iconName} size={9} color={palette.fg} />
          </View>
          <Text style={styles.adviceTxt}>{line}</Text>
        </View>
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

const ADVICE_TONE: Record<
  "positive" | "warning" | "neutral",
  { bg: string; border: string; fg: string }
> = {
  positive: { bg: "#E8EDE3", border: "#B7C5A6", fg: "#3D5128" },
  warning: { bg: "#F5E9E2", border: "#E0C4B0", fg: "#7A3B1F" },
  neutral: { bg: "#EDE6DA", border: "#C7B898", fg: "#6E5A2E" },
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

  // ── Summary block ─────────────────────────────────────────────
  summaryBlock: {
    backgroundColor: "#FBF7EE",
    borderRadius: 4,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#D4CCBC",
    padding: 18,
    marginBottom: 24,
  },
  summaryBadge: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 11,
    letterSpacing: 3.2,
    color: "#7A5A35",
    marginBottom: 14,
  },
  summaryGrid: {
    flexDirection: "row",
    gap: 14,
  },
  summaryCell: {
    flex: 1,
  },
  summaryLabel: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 8.5,
    letterSpacing: 1.8,
    color: "#8A8378",
    marginBottom: 5,
  },
  summaryValue: {
    fontFamily: Fonts.display,
    fontStyle: "italic",
    fontSize: 15,
    lineHeight: 19,
    color: "#1A1817",
  },

  // ── Section ───────────────────────────────────────────────────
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
    fontSize: 12.5,
    lineHeight: 18,
    color: "#6E665C",
    marginBottom: 14,
  },

  // ── Impact ─────────────────────────────────────────────────────
  impactList: {
    gap: 14,
  },
  impactRow: {},
  impactRowTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "baseline",
    marginBottom: 5,
  },
  impactLabel: {
    fontFamily: Fonts.body,
    fontSize: 13,
    color: "#1A1817",
  },
  impactScore: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 15,
    color: "#1A1817",
  },
  impactBarTrack: {
    height: 4,
    backgroundColor: "#E5DDCD",
    borderRadius: 2,
    overflow: "hidden",
  },
  impactBarFill: {
    height: "100%",
    backgroundColor: "#7A5A35",
  },
  overallRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "baseline",
    marginTop: 18,
    paddingTop: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#D4CCBC",
  },
  overallLabel: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 11,
    letterSpacing: 2.4,
    color: "#1A1817",
  },
  overallScore: {
    fontFamily: Fonts.display,
    fontStyle: "italic",
    fontSize: 28,
    color: "#1A1817",
  },

  // ── Visual scale ──────────────────────────────────────────────
  scaleRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 8,
    marginBottom: 14,
  },
  fitRange: {
    fontFamily: Fonts.body,
    fontStyle: "italic",
    fontSize: 12.5,
    lineHeight: 18,
    color: "#1A1817",
    marginTop: 6,
  },
  fitRangeAccent: {
    fontFamily: Fonts.bodySemibold,
    fontStyle: "normal",
    color: "#7A5A35",
  },

  // ── Print ladder ──────────────────────────────────────────────
  currentSizeRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 12,
    paddingHorizontal: 4,
    paddingVertical: 10,
    marginBottom: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#E5DDCD",
  },
  currentSizeLabel: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 9,
    letterSpacing: 2,
    color: "#8A8378",
  },
  currentSizeValue: {
    fontFamily: Fonts.body,
    fontSize: 13,
    color: "#1A1817",
  },
  ladderList: {
    gap: 6,
  },
  ladderRow: {
    backgroundColor: "#FBF7EE",
    borderRadius: 4,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#E5DDCD",
    padding: 14,
  },
  ladderRowHead: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 6,
  },
  ladderSize: {
    fontFamily: Fonts.display,
    fontStyle: "italic",
    fontSize: 17,
    color: "#1A1817",
  },
  ladderStars: {},
  ladderImpact: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 9.5,
    letterSpacing: 2,
    color: "#7A5A35",
    marginBottom: 4,
  },
  ladderDesc: {
    fontFamily: Fonts.body,
    fontSize: 12,
    lineHeight: 17,
    color: "#6E665C",
  },

  // ── Wall input ────────────────────────────────────────────────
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

  // ── Gallery options ──────────────────────────────────────────
  galleryGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 2,
  },
  galleryTile: {
    width: (SCREEN_W - 32 - 8) / 2 - 4,
    backgroundColor: "#FBF7EE",
    borderRadius: 4,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#D4CCBC",
    paddingHorizontal: 12,
    paddingTop: 14,
    paddingBottom: 12,
    minHeight: 132,
  },
  galleryTileMuted: {
    backgroundColor: "#F2EDDE",
    opacity: 0.78,
  },
  galleryDiagram: {
    height: 56,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 8,
  },
  galleryTitle: {
    fontFamily: Fonts.display,
    fontStyle: "italic",
    fontSize: 15,
    color: "#1A1817",
    marginBottom: 4,
  },
  galleryTitleMuted: {
    color: "#7A6F60",
  },
  galleryCaption: {
    fontFamily: Fonts.body,
    fontSize: 11,
    lineHeight: 15,
    color: "#6E665C",
  },
  galleryCaptionMuted: {
    color: "#8A8378",
  },
  galleryBadge: {
    alignSelf: "flex-start",
    backgroundColor: "transparent",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#B0A99C",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 2,
    marginTop: 8,
  },
  galleryBadgeTxt: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 8,
    letterSpacing: 1.4,
    color: "#8A8378",
  },
  galleryBadgeLive: {
    alignSelf: "flex-start",
    backgroundColor: "#E8EDE3",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#B7C5A6",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 2,
    marginTop: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
  },
  galleryBadgeLiveTxt: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 8,
    letterSpacing: 1.4,
    color: "#3D5128",
  },

  // ── Placement advice ──────────────────────────────────────────
  adviceBlock: {
    marginBottom: 14,
  },
  adviceHeading: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 9.5,
    letterSpacing: 2.2,
    marginBottom: 8,
  },
  adviceRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    paddingVertical: 4,
  },
  adviceIcon: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 0.5,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 2,
  },
  adviceTxt: {
    flex: 1,
    fontFamily: Fonts.body,
    fontSize: 13,
    lineHeight: 18,
    color: "#1A1817",
  },

  // ── Collector readiness ──────────────────────────────────────
  readinessList: {
    gap: 4,
    marginBottom: 14,
  },
  readinessRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 6,
  },
  readinessLabel: {
    flex: 1,
    fontFamily: Fonts.body,
    fontSize: 13,
    color: "#1A1817",
  },
  readinessLabelMuted: {
    color: "#8A8378",
  },
  readinessScoreRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "baseline",
    marginTop: 4,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#D4CCBC",
    marginBottom: 16,
  },
  readinessScoreLabel: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 10.5,
    letterSpacing: 2.2,
    color: "#1A1817",
  },
  readinessScoreValue: {
    fontFamily: Fonts.display,
    fontStyle: "italic",
    fontSize: 28,
    color: "#1A1817",
  },
  readinessScoreOf: {
    fontFamily: Fonts.body,
    fontStyle: "italic",
    fontSize: 14,
    color: "#8A8378",
  },
  readinessActions: {
    gap: 8,
  },
  readinessBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#1A1817",
    paddingHorizontal: 18,
    paddingVertical: 13,
    borderRadius: 4,
    gap: 8,
  },
  readinessBtnTxt: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 11,
    letterSpacing: 2.2,
    color: "#F8F4ED",
  },
  readinessHint: {
    fontFamily: Fonts.body,
    fontStyle: "italic",
    fontSize: 11.5,
    lineHeight: 17,
    color: "#8A8378",
    textAlign: "center",
    marginTop: 2,
  },
});
