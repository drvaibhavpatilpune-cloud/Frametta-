import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withTiming,
  Easing,
} from "react-native-reanimated";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Alert,
  TextInput,
  useWindowDimensions,
} from "react-native";
import { useRouter, useFocusEffect } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import * as ImageManipulator from "expo-image-manipulator";
import * as Haptics from "expo-haptics";
import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

import { Fonts, Gallery } from "@/src/lib/theme";
import { api, type FrameOption, type Project, type SizePreset } from "@/src/lib/api";
import { exportBus } from "@/src/lib/exportBus";
import FramedPhoto from "@/src/components/FramedPhoto";
import {
  normalizePlacardMetadata,
  hasAnyPlacardMetadata,
  type PlacardMetadata,
} from "@/src/lib/placardMetadata";
import { isMockupStudioEnabled } from "@/src/lib/featureFlags";

// ─────────────────────────────────────────────────────────────────────
// HOMEPAGE — Premium Gallery Aesthetic (June 2025 redesign).
// Pulls all dark tokens from the shared `Gallery` palette in
// `src/lib/theme.ts`. The (tabs)/* shell (catalogue, favorites,
// settings) was lifted onto the same palette in a follow-up pass —
// home, frames, saved, and settings now share one source of truth
// for the dark gallery system. Editor + export stay on the light
// `Colors` palette for v1.0 and will be moved in a future polish.
// ─────────────────────────────────────────────────────────────────────
const HOME = Gallery;

// Three artwork URLs for the gallery wall hero. Sourced via the
// vision expert (June 2025) as moody, monochrome fine-art photography
// suitable for matting + framing. Replace via vision_expert later
// without code changes if a future brand pass needs different mood.
const HERO_ARTWORKS: readonly string[] = [
  "https://images.unsplash.com/photo-1572304209917-cad3d3c750c2?crop=entropy&cs=srgb&fm=jpg&ixid=M3w4NjAzMzV8MHwxfHNlYXJjaHwxfHxmaW5lJTIwYXJ0JTIwbGFuZHNjYXBlfGVufDB8fHxibGFja19hbmRfd2hpdGV8MTc4MDkwMDIzMnww&ixlib=rb-4.1.0&q=85",
  "https://images.unsplash.com/photo-1658127371435-f9069aa2bd51?crop=entropy&cs=srgb&fm=jpg&ixid=M3w4NjA1NDh8MHwxfHNlYXJjaHw0fHxtb3VudGFpbiUyMGxhbmRzY2FwZXxlbnwwfHx8YmxhY2tfYW5kX3doaXRlfDE3ODA5MDAyMzJ8MA&ixlib=rb-4.1.0&q=85",
  "https://images.unsplash.com/photo-1524230572899-a752b3835840?crop=entropy&cs=srgb&fm=jpg&ixid=M3w4NjAxODF8MHwxfHNlYXJjaHwxfHxhcmNoaXRlY3R1cmUlMjBhcmNoZXN8ZW58MHx8fGJsYWNrX2FuZF93aGl0ZXwxNzgwOTAwMjMyfDA&ixlib=rb-4.1.0&q=85",
];

/** humanize a backend material slug like "natural-oak" → "Natural Oak". */
function humanizeMaterial(slug: string | undefined | null): string {
  if (!slug) return "";
  return slug
    .split("-")
    .map((s) => (s.length === 0 ? s : s[0].toUpperCase() + s.slice(1)))
    .join(" ");
}

// Downscale a picked photo to a max edge — keeps everything downstream snappy.
const MAX_EDGE = 3200;
async function downscaleIfNeeded(uri: string, w: number, h: number): Promise<{ uri: string; width: number; height: number }> {
  const longest = Math.max(w, h);
  if (longest <= MAX_EDGE) return { uri, width: w, height: h };
  const scale = MAX_EDGE / longest;
  const result = await ImageManipulator.manipulateAsync(
    uri,
    [{ resize: { width: Math.round(w * scale), height: Math.round(h * scale) } }],
    { compress: 0.88, format: ImageManipulator.SaveFormat.JPEG },
  );
  return { uri: result.uri, width: result.width, height: result.height };
}

export default function HomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  // POST-PHASE C — Recent Works header responsive layout. The inline
  // (heading | filters + search) row needs ~520pt to render the long
  // small-caps filter labels ("COLLECTIONS", "EXHIBITIONS") next to
  // the 28pt display heading without squeezing "Recent Works" into a
  // narrow column where it would wrap letter-by-letter. Below the
  // threshold we stack the row vertically: heading first, then the
  // filter strip below it. Above the threshold the existing inline
  // layout is preserved exactly.
  const { width: viewportWidth } = useWindowDimensions();
  const isNarrowHeader = viewportWidth < 520;
  const [recents, setRecents] = useState<Project[]>([]);
  const [loadingPick, setLoadingPick] = useState(false);
  const [loadingWall, setLoadingWall] = useState(false);
  const [archetypes, setArchetypes] = useState<FrameOption[]>([]);
  const [sizes, setSizes] = useState<SizePreset[]>([]);

  // P1 — GALLERY SORTING & FILTERING. Three filter modes:
  //   • all          → flat horizontal scroll, current behaviour
  //   • collections  → grouped vertical sections, one per collection
  //                    (projects with no collection are tucked under
  //                    "Uncollected" to ensure none are hidden)
  //   • exhibitions  → grouped vertical sections, one per exhibition
  // Title search overlays whichever filter is active. The search input
  // is collapsed by default (a tiny icon in the header) and expands to
  // a hairline-underlined row below the heading so the gallery stays
  // calm in the resting state.
  type GalleryFilter = "all" | "collections" | "exhibitions";
  const [filter, setFilter] = useState<GalleryFilter>("all");
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const searchInputRef = useRef<TextInput | null>(null);

  const loadRecents = useCallback(async () => {
    try {
      const data = await api.listProjects();
      setRecents(data.projects ?? []);
    } catch {
      setRecents([]);
    }
  }, []);

  // P1 — Compute the filtered + grouped view from the current filter
  // and search query. Pure derivation; no side effects. Search is
  // case-insensitive and spans Title + Artist Name + Collection +
  // Exhibition Title (per user choice 2C — full editorial fuzzy match).
  //
  // Returns either:
  //   • { mode: "flat", projects } — for the All filter
  //   • { mode: "grouped", groups } — for Collections / Exhibitions
  //     where each group has a heading and its own project list
  const filteredView = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch = (p: Project): boolean => {
      if (!q) return true;
      const m = normalizePlacardMetadata(
        p.placardMetadata as PlacardMetadata | null | undefined,
      );
      const haystack = [
        m.title,
        m.artistName,
        m.collection,
        m.exhibitionTitle,
        // also the project title (legacy field, often the file name)
        p.title,
      ]
        .filter((s): s is string => Boolean(s))
        .join(" | ")
        .toLowerCase();
      return haystack.includes(q);
    };

    if (filter === "all") {
      return { mode: "flat" as const, projects: recents.filter(matchesSearch) };
    }

    // GROUPED mode — bucket projects by collection or exhibition. A
    // single ordered list preserves the gallery's "calm chronological"
    // feel within each group (latest first, matching the list order).
    type Group = { key: string; heading: string; projects: Project[] };
    const buckets = new Map<string, Group>();
    const UNCATEGORIZED_HEADING =
      filter === "collections" ? "Uncollected" : "No Exhibition";

    for (const p of recents) {
      if (!matchesSearch(p)) continue;
      const m = normalizePlacardMetadata(
        p.placardMetadata as PlacardMetadata | null | undefined,
      );
      const key =
        filter === "collections"
          ? (m.collection?.trim() || "__uncategorized__")
          : (m.exhibitionTitle?.trim() || "__uncategorized__");
      const heading =
        key === "__uncategorized__"
          ? UNCATEGORIZED_HEADING
          : key;
      const bucket = buckets.get(key);
      if (bucket) {
        bucket.projects.push(p);
      } else {
        buckets.set(key, { key, heading, projects: [p] });
      }
    }

    // Order: real groups first (alpha-sorted by heading), uncategorized last
    // so users see their curated work before the spillover bucket.
    const groups: Group[] = [];
    const real: Group[] = [];
    let uncategorized: Group | null = null;
    buckets.forEach((g) => {
      if (g.key === "__uncategorized__") uncategorized = g;
      else real.push(g);
    });
    real.sort((a, b) => a.heading.localeCompare(b.heading));
    groups.push(...real);
    if (uncategorized) groups.push(uncategorized);

    return { mode: "grouped" as const, groups };
  }, [recents, filter, searchQuery]);

  useEffect(() => {
    api
      .getFrames()
      .then((r) => setArchetypes(r.frames ?? []))
      .catch(() => setArchetypes([]));
    // POST-PHASE D — Wall workflow promotion. The "Try on Your Wall"
    // home CTA needs a size preset to seed the export bus when no
    // recent project exists (first-time user path). We fetch sizes
    // alongside frames on mount so the tap is instant.
    api
      .getSizes()
      .then((r) => setSizes(r.sizes ?? []))
      .catch(() => setSizes([]));
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadRecents();
    }, [loadRecents]),
  );

  const pickFromGallery = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert(
          "Photo Access Needed",
          "Please allow photo access to frame your memories.",
          [{ text: "OK" }],
        );
        return;
      }
      setLoadingPick(true);
      const result = await ImagePicker.launchImageLibraryAsync({
        // mediaTypes omitted — defaults to images. Avoids the
        // expo-image-picker 17.x deprecation (P0 picker-fail fix).
        quality: 0.92,
        allowsEditing: false,
      });
      if (!result.canceled && result.assets?.[0]) {
        const a = result.assets[0];
        const aspect = (a.width ?? 4) / (a.height ?? 5);
        // Navigate INSTANTLY with the raw URI — editor will background-downscale.
        router.push({
          pathname: "/editor",
          params: { photo: a.uri, aspect: String(aspect) },
        });
      }
    } finally {
      setLoadingPick(false);
    }
  };

  // ── REFINEMENT PASS — Premium Gallery Hero ──────────────────────
  // Cherry-pick three signature frames for the hero showcase so the
  // wall always reads as a curated trio (white + dark + warm wood)
  // rather than whatever order the catalogue happens to return.
  // Falls back to the first three archetypes if any of the named
  // frames isn't published in the current catalogue.
  const heroFrames: FrameOption[] = useMemo(() => {
    if (archetypes.length < 3) return archetypes.slice(0, 3);
    // Cherry-pick the published IDs in left/CENTER/right order.
    // `editorial-walnut` is the most premium warm-wood frame in the
    // catalogue (deeper than `dark-walnut`, less narrow than
    // `slim-walnut-photo`) so it sits in the hero centre slot.
    const HERO_IDS = ["gallery-white", "editorial-walnut", "gallery-black"];
    const byId = new Map(archetypes.map((f) => [f.id, f]));
    const picked = HERO_IDS.map((id) => byId.get(id)).filter(Boolean) as FrameOption[];
    return picked.length === 3 ? picked : archetypes.slice(0, 3);
  }, [archetypes]);

  // Slow spotlight breathing — opacity drifts gently between 0.78
  // and 1.0 over ~7s. Subtle on purpose; the hero must feel calm,
  // not animated. Respected by Reanimated's reduced-motion setting.
  const spotlightPulse = useSharedValue(0.82);
  useEffect(() => {
    spotlightPulse.value = withRepeat(
      withTiming(1.0, { duration: 7000, easing: Easing.inOut(Easing.quad) }),
      -1,
      true,
    );
  }, [spotlightPulse]);
  const spotlightStyle = useAnimatedStyle(() => ({ opacity: spotlightPulse.value }));

  // ─────────────────────────────────────────────────────────────────

  const captureFromCamera = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        Alert.alert("Camera Access Needed", "Please allow camera access to capture a photo.");
        return;
      }
      setLoadingPick(true);
      const result = await ImagePicker.launchCameraAsync({
        quality: 0.92,
      });
      if (!result.canceled && result.assets?.[0]) {
        const a = result.assets[0];
        const aspect = (a.width ?? 4) / (a.height ?? 5);
        router.push({
          pathname: "/editor",
          params: { photo: a.uri, aspect: String(aspect) },
        });
      }
    } finally {
      setLoadingPick(false);
    }
  };

  // ────────────────────────────────────────────────────────────────
  // TRY ON YOUR WALL — transparent 2-step flow.
  //
  // POST-P0 FIX (June 2025): reversed the iteration-9 "silently use
  // most recent artwork" behaviour. The hidden inheritance + double
  // ImagePicker dialogs created a navigation trap users couldn't
  // reason about ("which artwork is selected? why did another picker
  // open?"). The new contract is:
  //
  //   • TRY ON YOUR WALL always enters the explicit /wall-flow
  //     intermediary (STEP 1 of 2 → STEP 2 of 2 → /wall-canvas).
  //   • Recent project state is NEVER auto-seeded into the bus on
  //     this entry point. Users can still reach their last work via
  //     the Recent Works list or the new Featured Recent Work tile.
  //   • Canvas-side affordances (CHANGE ARTWORK, CHANGE WALL, START
  //     OVER) remain the explicit post-flow controls.
  // ────────────────────────────────────────────────────────────────
  const tryOnYourWall = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    if (loadingWall) return;
    router.push("/wall-flow" as any);
  }, [router, loadingWall]);

  // P1 — Project card renderer. Extracted from the inline JSX into
  // a closure so both the flat and grouped layouts share one canonical
  // card UI. Captures `archetypes` + `router` from the surrounding
  // scope (no prop drilling).
  //
  // PHASE A — CARD HIERARCHY REVISION (curatorial archive presentation).
  //
  // The metadata block follows a strict 3-line maximum hierarchy so
  // users can scan the gallery and instantly identify each project
  // without the card becoming a metadata list:
  //
  //   Line 1 — TITLE              (display italic, primary)
  //   Line 2 — EXHIBITION         (small caps, secondary)
  //            └─ fallback: COLLECTION (italic, secondary)
  //   Line 3 — ARTIST             (small caps, tertiary muted)
  //            └─ fallback: FRAME · MATERIAL (quieter footer tier)
  //
  // HARD CAP — when all editorial fields are populated (title +
  // exhibition + artist), the Frame · Material footer is OMITTED.
  // It only appears as a fallback when the artist line is empty.
  //
  // LEGACY / NO-METADATA PROJECTS — when the project has no editorial
  // metadata at all (hasAnyPlacardMetadata returns false), the entire
  // metadata block is suppressed and only the thumbnail renders. This
  // keeps quick-save and legacy projects visually calm and preserves
  // the artwork-as-hero hierarchy.
  const renderProjectCard = (p: Project) => {
    const meta = normalizePlacardMetadata(
      p.placardMetadata as PlacardMetadata | null | undefined,
    );
    const hasMeta = hasAnyPlacardMetadata(meta);
    const frameOption = archetypes.find((a) => a.id === p.frameId);
    const frameMaterial = humanizeMaterial(
      (frameOption as any)?.material as string | undefined,
    );
    const frameSpecLine =
      hasMeta && frameOption
        ? `${frameOption.name}${frameMaterial ? ` · ${frameMaterial}` : ""}`
        : "";

    // Resolve the three hierarchy slots. Each is either a populated
    // editorial value or null. The render below shows only non-null
    // slots — enforcing the 3-line maximum by structure.
    const secondaryText = meta.exhibitionTitle || meta.collection || "";
    const secondaryIsExhibition = !!meta.exhibitionTitle;
    // Tertiary — artist wins; frame footer is the fallback ONLY when
    // the artist field is empty. When artist is present, the frame
    // footer is intentionally omitted (hard 3-line cap).
    const tertiaryKind: "artist" | "frame" | null = meta.artistName
      ? "artist"
      : frameSpecLine
        ? "frame"
        : null;
    const tertiaryText =
      tertiaryKind === "artist"
        ? meta.artistName!
        : tertiaryKind === "frame"
          ? frameSpecLine
          : "";

    return (
      <TouchableOpacity
        key={p.id}
        style={styles.recentCardOuter}
        onPress={() =>
          router.push({
            pathname: "/editor",
            params: {
              photo: p.photoBase64,
              aspect: String(p.photoAspect),
              frameId: p.frameId,
              sizeId: p.sizeId,
              // P2 RE-OPEN STATE — pass the persisted mat selection
              // through. The editor preserves it (instead of resetting
              // to the frame's default mat) when projectId is present.
              // Older projects without a saved matId omit this param
              // and the editor falls back to the frame default.
              ...(p.matId ? { matId: p.matId } : {}),
              // P2 RE-OPEN STATE — presentation format is forwarded
              // through so the export screen can restore diptych mode
              // (the editor itself only renders single pieces).
              ...(p.presentationFormat
                ? { presentationFormat: p.presentationFormat }
                : {}),
              projectId: p.id,
            },
          })
        }
        testID={`recent-${p.id}`}
        activeOpacity={0.85}
      >
        <View style={styles.recentCard}>
          <Image
            source={{ uri: p.thumbnailBase64 ?? p.photoBase64 }}
            style={styles.recentImg}
            contentFit="cover"
          />
        </View>
        {hasMeta ? (
          <View style={styles.recentMetaBlock}>
            {/* LINE 1 — TITLE (primary, display italic). */}
            {meta.title ? (
              <Text style={styles.recentTitle} numberOfLines={1}>
                {meta.title}
              </Text>
            ) : null}

            {/* LINE 2 — EXHIBITION (small caps) | COLLECTION (italic).
                Exhibition takes precedence when present; collection is
                the fallback. Only one is ever rendered. */}
            {secondaryText ? (
              <Text
                style={
                  secondaryIsExhibition
                    ? styles.recentSecondaryCaps
                    : styles.recentSecondaryItalic
                }
                numberOfLines={1}
              >
                {secondaryText}
              </Text>
            ) : null}

            {/* LINE 3 — ARTIST (small caps) | FRAME · MATERIAL footer.
                Hard cap: when Artist is present, the frame footer is
                INTENTIONALLY omitted. The frame footer only appears
                as a fallback when the artist field is empty. */}
            {tertiaryKind === "artist" ? (
              <Text style={styles.recentArtist} numberOfLines={1}>
                {tertiaryText}
              </Text>
            ) : tertiaryKind === "frame" ? (
              <Text style={styles.recentFrameFooter} numberOfLines={1}>
                {tertiaryText}
              </Text>
            ) : null}
          </View>
        ) : null}
      </TouchableOpacity>
    );
  };

  return (
    <View style={styles.root} testID="home-screen">
      {/* P0 LAUNCH FIX (June 2026): wrap the entire home page in a
          ScrollView. Previously the home content was a fixed-height
          column that assumed everything fit on one screen — on an
          iPhone in Safari (where the system + URL bar consume
          vertical space) the "TRY ON YOUR WALL" + "CAPTURE WITH
          CAMERA" cards were rendered UNDERNEATH the bottom tab bar
          with no way to scroll. The reported symptom was "I cannot
          see Try On Your Wall on phone or laptop". This ScrollView
          makes the page scroll on any viewport while reserving
          enough bottom padding to clear the tab bar. */}
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: insets.bottom + 110 }}
        showsVerticalScrollIndicator={false}
        bounces
      >
      <SafeAreaView edges={["top"]} style={{ backgroundColor: HOME.bg }}>
        <View style={styles.heroInner}>
          <View style={styles.brandRow}>
            <Text style={styles.brand}>FRAMELAB</Text>
            <View style={styles.brandDot} />
            <Text style={styles.brandSub}>STUDIO</Text>
            <View style={{ flex: 1 }} />
            <TouchableOpacity
              onPress={() => router.push("/settings" as any)}
              hitSlop={10}
              style={styles.profileIcon}
              testID="home-profile-icon"
              accessibilityLabel="Settings"
            >
              <Ionicons name="ellipse-outline" size={20} color={HOME.gold} />
            </TouchableOpacity>
          </View>

          {/* Gallery-wall hero — three framed artworks lit by a soft
              overhead spotlight. The spotlight is a vertical
              LinearGradient with warm-white at top fading to
              transparent; it sits above the frame row and is
              non-interactive. The center frame is lifted slightly
              and gets the gold treatment (whichever frame is first
              archetype is fine — the size + lift create the
              hierarchy). Real fine-art photography (sourced via
              vision_expert) is rendered inside each frame so this
              feels like a curated gallery, not a placeholder grid. */}
          <View style={styles.galleryWall} pointerEvents="none">
            <Animated.View style={[styles.spotlightWrap, spotlightStyle]} pointerEvents="none">
              <LinearGradient
                colors={["rgba(255,247,225,0.22)", "rgba(255,247,225,0.08)", "rgba(0,0,0,0)"]}
                locations={[0, 0.45, 1]}
                style={styles.spotlight}
              />
            </Animated.View>
            <View style={styles.archetypeRow}>
              {heroFrames.map((f, i) => (
                <View
                  key={f.id}
                  style={[
                    styles.archetypeTile,
                    i === 1 ? styles.archetypeTileCenter : styles.archetypeTileSide,
                  ]}
                >
                  <FramedPhoto
                    photoUri={HERO_ARTWORKS[i] ?? null}
                    frame={f}
                    containerWidth={i === 1 ? 132 : 92}
                    aspect={i === 1 ? 4 / 3 : 3 / 4}
                    showShadow
                    showGlassReflection={false}
                  />
                </View>
              ))}
            </View>
          </View>

          <View style={styles.heroMid}>
            <Text style={styles.tagline}>The art of framing,</Text>
            <Text style={styles.taglineEm}>elevated.</Text>
            <View style={styles.headlineRule} />
            {/* Three-line value statement — replaces a generic single
                line with a concrete product description. A user
                should grasp the loop (frame → wall → export) in
                under three seconds without tapping anything. */}
            <Text style={styles.sublineStrong}>
              Preview artwork in premium frames.
            </Text>
            <Text style={styles.sublineStrong}>
              Visualize it on your own wall.
            </Text>
            <Text style={styles.sublineStrong}>
              Export gallery-grade presentations.
            </Text>
          </View>

          <View style={styles.ctaCol}>
            {/* CARD 1 — FRAME A PHOTO. Gold-outlined dark card.
                Primary call-to-action, sets the editorial tone:
                "the canonical FrameLab journey starts here." */}
            <TouchableOpacity
              style={[styles.ctaCard, styles.ctaCardOutline]}
              onPress={pickFromGallery}
              disabled={loadingPick}
              activeOpacity={0.85}
              testID="cta-frame-photo"
            >
              <View style={[styles.ctaIconWrap, styles.ctaIconWrapOutline]}>
                {loadingPick ? (
                  <ActivityIndicator color={HOME.gold} size="small" />
                ) : (
                  <Ionicons name="images-outline" size={22} color={HOME.gold} />
                )}
              </View>
              <View style={styles.ctaTextCol}>
                <Text style={styles.ctaTitle}>FRAME A PHOTO</Text>
                <Text style={styles.ctaSubtitle}>
                  Select artwork and discover the perfect frame
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={HOME.goldDim} />
            </TouchableOpacity>

            {/* CARD 2 — TRY ON YOUR WALL. Highlighted cream card —
                the visual hero of the CTA stack. This is FrameLab's
                headline value proposition, so it gets the loudest
                treatment in the trio: warm-cream fill, dark ink,
                gold icon, gold chevron. Refinement-pass additions:
                gold ring on the icon wrap + a "MOST POPULAR" gold
                pill anchored top-right to mark this as the
                recommended path. */}
            <TouchableOpacity
              style={[styles.ctaCard, styles.ctaCardFilled]}
              onPress={tryOnYourWall}
              disabled={loadingWall}
              activeOpacity={0.9}
              testID="cta-try-on-wall"
            >
              <View style={styles.popularBadge}>
                <Text style={styles.popularBadgeTxt}>MOST POPULAR</Text>
              </View>
              <View style={[styles.ctaIconWrap, styles.ctaIconWrapFilled]}>
                {loadingWall ? (
                  <ActivityIndicator color={HOME.gold} size="small" />
                ) : (
                  <Ionicons name="home-outline" size={22} color={HOME.gold} />
                )}
              </View>
              <View style={styles.ctaTextCol}>
                <Text style={[styles.ctaTitle, styles.ctaTitleOnLight]}>TRY ON YOUR WALL</Text>
                <Text style={[styles.ctaSubtitle, styles.ctaSubtitleOnLight]}>
                  See your artwork in your own space
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={HOME.gold} />
            </TouchableOpacity>

            {/* CARD 3 — CAPTURE WITH CAMERA. Quiet dark card.
                Tertiary: a path into Frame a Photo via camera
                instead of library — kept visible for users coming
                in with no prior artwork. */}
            <TouchableOpacity
              style={[styles.ctaCard, styles.ctaCardMuted]}
              onPress={captureFromCamera}
              activeOpacity={0.85}
              testID="cta-camera"
            >
              <View style={[styles.ctaIconWrap, styles.ctaIconWrapMuted]}>
                <Ionicons name="camera-outline" size={22} color={HOME.gold} />
              </View>
              <View style={styles.ctaTextCol}>
                <Text style={styles.ctaTitle}>CAPTURE WITH CAMERA</Text>
                <Text style={styles.ctaSubtitle}>
                  Start with a new photograph
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={HOME.inkMuted} />
            </TouchableOpacity>

            {/* CARD 4 — TRY MOCKUP STUDIO (BETA). Gated behind the
                `templated-canvas-v1` feature flag so it only appears
                during internal testing. Routes to /template-canvas
                where a single curated room photo is composited with
                the user's artwork via a true Skia 4-point perspective
                warp. Visually distinct from the procedural CTAs
                (gold-bordered with a "BETA" pill) so testers can
                identify the new pipeline at a glance. */}
            {isMockupStudioEnabled() ? (
              <TouchableOpacity
                style={[styles.ctaCard, styles.ctaCardBeta]}
                onPress={() => {
                  Haptics.selectionAsync().catch(() => {});
                  router.push("/template-canvas" as any);
                }}
                activeOpacity={0.85}
                testID="cta-mockup-studio-beta"
              >
                <View style={styles.betaBadge}>
                  <Text style={styles.betaBadgeTxt}>BETA</Text>
                </View>
                <View style={[styles.ctaIconWrap, styles.ctaIconWrapOutline]}>
                  <Ionicons name="flask" size={22} color={HOME.gold} />
                </View>
                <View style={styles.ctaTextCol}>
                  <Text style={styles.ctaTitle}>TRY MOCKUP STUDIO</Text>
                  <Text style={styles.ctaSubtitle}>
                    Premium curated room photography
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={HOME.gold} />
              </TouchableOpacity>
            ) : null}
          </View>
        </View>

        {/* PRIORITY 4 — FEATURED RECENT WORK above-the-fold.
            Single horizontal tile featuring the user's most recent
            project. Compact (~120pt total) so primary CTAs stay in
            view; hidden entirely when there's no work to show
            (rather than rendering a placeholder, which would defeat
            the social-proof goal). Provides product demonstration +
            social proof BEFORE the user scrolls. */}
        {recents.length > 0 ? (
          <View style={styles.featuredWrap}>
            <View style={styles.featuredHeaderRow}>
              <Text style={styles.featuredEyebrow}>YOUR LATEST</Text>
              <View style={styles.featuredEyebrowRule} />
            </View>
            <TouchableOpacity
              activeOpacity={0.86}
              testID="featured-recent-work"
              style={styles.featuredCard}
              onPress={() => {
                const p = recents[0];
                Haptics.selectionAsync().catch(() => {});
                router.push({
                  pathname: "/editor",
                  params: {
                    photo: p.photoBase64,
                    aspect: String(p.photoAspect),
                    frameId: p.frameId,
                    sizeId: p.sizeId,
                    ...(p.matId ? { matId: p.matId } : {}),
                    ...(p.presentationFormat
                      ? { presentationFormat: p.presentationFormat }
                      : {}),
                    projectId: p.id,
                  },
                });
              }}
            >
              <View style={styles.featuredThumbWrap}>
                <Image
                  source={{ uri: recents[0].thumbnailBase64 ?? recents[0].photoBase64 }}
                  style={styles.featuredThumb}
                  contentFit="cover"
                />
              </View>
              <View style={styles.featuredMeta}>
                {(() => {
                  const p = recents[0];
                  const meta = normalizePlacardMetadata(
                    p.placardMetadata ?? null,
                  );
                  const fopt = archetypes.find((a) => a.id === p.frameId);
                  const title = meta.title || fopt?.name || "Untitled work";
                  const subtitleParts: string[] = [];
                  if (fopt?.name) subtitleParts.push(fopt.name);
                  const mat = humanizeMaterial(
                    (fopt as any)?.material as string | undefined,
                  );
                  if (mat) subtitleParts.push(mat);
                  const subtitle = subtitleParts.join(" · ");
                  return (
                    <>
                      <Text style={styles.featuredKicker}>RECENT FRAMING</Text>
                      <Text style={styles.featuredTitle} numberOfLines={1}>
                        {title}
                      </Text>
                      {subtitle ? (
                        <Text style={styles.featuredSubtitle} numberOfLines={1}>
                          {subtitle}
                        </Text>
                      ) : null}
                    </>
                  );
                })()}
              </View>
              <Ionicons name="chevron-forward" size={16} color={HOME.goldDim} />
            </TouchableOpacity>
          </View>
        ) : null}
      </SafeAreaView>

      <View style={styles.heroDivider} />

      <View style={[styles.recentSection, { paddingBottom: insets.bottom + 90 }]}>
        <View
          style={[
            styles.sectionHeader,
            isNarrowHeader && styles.sectionHeaderStacked,
          ]}
        >
          <View style={isNarrowHeader ? styles.sectionHeaderLeftStacked : { flex: 1 }}>
            <Text style={styles.sectionLabel}>YOUR ATELIER</Text>
            <Text style={styles.sectionTitle}>Recent Works</Text>
          </View>
          {/* P1 — Inline filter controls. Three quiet small-caps chips
              with thin underline on the active one + a tap-to-expand
              search icon. No pills, no rounded buttons — keeps the
              header editorial rather than UI-heavy. Renders only when
              we have at least one project, so the empty state stays
              uncluttered.

              POST-PHASE C — on narrow devices the entire row drops
              below the heading. Chips + search stay clustered on the
              left of the new row (same gap, same visual rhythm),
              never colliding with the 28pt display heading. */}
          {recents.length > 0 ? (
            <View
              style={[
                styles.filterControls,
                isNarrowHeader && styles.filterControlsStacked,
              ]}
            >
              {(["all", "collections", "exhibitions"] as const).map((id) => {
                const isActive = filter === id;
                const label =
                  id === "all" ? "ALL" : id === "collections" ? "COLLECTIONS" : "EXHIBITIONS";
                return (
                  <TouchableOpacity
                    key={id}
                    onPress={() => {
                      Haptics.selectionAsync().catch(() => {});
                      setFilter(id);
                    }}
                    style={styles.filterChip}
                    activeOpacity={0.7}
                    testID={`gallery-filter-${id}`}
                  >
                    <Text
                      style={[
                        styles.filterChipLabel,
                        { opacity: isActive ? 1 : 0.55 },
                      ]}
                    >
                      {label}
                    </Text>
                    <View
                      style={[
                        styles.filterChipUnderline,
                        { opacity: isActive ? 0.85 : 0 },
                      ]}
                    />
                  </TouchableOpacity>
                );
              })}
              <TouchableOpacity
                onPress={() => {
                  const next = !searchOpen;
                  setSearchOpen(next);
                  if (!next) setSearchQuery("");
                  // Defer focus until the input is mounted so iOS
                  // raises the keyboard reliably.
                  if (next) setTimeout(() => searchInputRef.current?.focus(), 50);
                }}
                style={styles.filterSearchIcon}
                hitSlop={6}
                testID="gallery-search-toggle"
              >
                <Ionicons
                  name={searchOpen ? "close" : "search-outline"}
                  size={16}
                  color={HOME.inkMuted}
                />
              </TouchableOpacity>
            </View>
          ) : null}
        </View>

        {/* P1 — Inline search row. Hairline-underlined TextInput,
            collapsed by default to keep the gallery calm. Filters in
            real time across Title / Artist / Collection / Exhibition. */}
        {searchOpen && recents.length > 0 ? (
          <View style={styles.searchRow}>
            <Ionicons
              name="search-outline"
              size={14}
              color={HOME.inkMuted}
              style={{ marginRight: 8 }}
            />
            <TextInput
              ref={searchInputRef}
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder="Search title, artist, collection, or exhibition"
              placeholderTextColor={HOME.inkMuted}
              style={styles.searchInput}
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="search"
              testID="gallery-search-input"
            />
            {searchQuery.length > 0 ? (
              <TouchableOpacity onPress={() => setSearchQuery("")} hitSlop={8}>
                <Ionicons name="close-circle" size={16} color={HOME.inkMuted} />
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}

        {recents.length === 0 ? (
          <View style={styles.emptyState} testID="recents-empty">
            <Ionicons name="image-outline" size={28} color={HOME.inkMuted} />
            <Text style={styles.emptyText}>Your framed pieces will appear here.</Text>
          </View>
        ) : filteredView.mode === "flat" ? (
          filteredView.projects.length === 0 ? (
            <View style={styles.emptyFilterState}>
              <Text style={styles.emptyFilterText}>
                No projects match your search.
              </Text>
            </View>
          ) : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ paddingHorizontal: 24, gap: 12 }}
            >
              {filteredView.projects.map((p) => renderProjectCard(p))}
            </ScrollView>
          )
        ) : (
          // GROUPED mode — vertical sections, one per collection /
          // exhibition. Each section gets a quiet italic heading and
          // its own horizontal scroll of cards.
          filteredView.groups.length === 0 ? (
            <View style={styles.emptyFilterState} testID="recents-empty-filter">
              <Text style={styles.emptyFilterText}>
                {filter === "collections"
                  ? "No projects in collections yet · add a Collection in any project's metadata"
                  : "No projects in exhibitions yet · add an Exhibition Title in any project's metadata"}
              </Text>
            </View>
          ) : (
            <View style={{ gap: 22 }}>
              {filteredView.groups.map((g) => (
                <View key={g.key}>
                  <View style={styles.groupHeaderRow}>
                    <Text style={styles.groupHeading}>{g.heading}</Text>
                    <View style={styles.groupHairline} />
                    <Text style={styles.groupCount}>
                      {g.projects.length} {g.projects.length === 1 ? "work" : "works"}
                    </Text>
                  </View>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{ paddingHorizontal: 24, gap: 12 }}
                  >
                    {g.projects.map((p) => renderProjectCard(p))}
                  </ScrollView>
                </View>
              ))}
            </View>
          )
        )}
      </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: HOME.bg },

  // ── HERO ──────────────────────────────────────────────────────────
  heroInner: {
    paddingHorizontal: 28,
    paddingTop: 10,
    paddingBottom: 16,
    gap: 18,
  },
  brandRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  brand: {
    color: HOME.ink,
    fontFamily: Fonts.bodySemibold,
    fontSize: 13,
    letterSpacing: 5,
  },
  brandDot: {
    width: 4,
    height: 4,
    backgroundColor: HOME.gold,
    marginHorizontal: 6,
    borderRadius: 2,
  },
  brandSub: {
    color: HOME.gold,
    fontFamily: Fonts.body,
    fontSize: 11,
    letterSpacing: 4,
  },
  profileIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: HOME.borderHairline,
    backgroundColor: HOME.bgElev,
  },

  // ── GALLERY WALL — spotlight + 3 framed artworks ─────────────────
  galleryWall: {
    position: "relative",
    paddingVertical: 16,
    marginHorizontal: -8,
  },
  // Wrap that hosts the animated spotlight pulse. The breathing
  // opacity sits on this wrapper so the underlying LinearGradient
  // doesn't need to re-render its color stops every frame.
  spotlightWrap: {
    position: "absolute",
    top: -8,
    left: "10%",
    right: "10%",
    height: 180,
  },
  spotlight: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 999,
  },
  archetypeRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 18,
    paddingVertical: 8,
  },
  archetypeTile: { alignItems: "center", justifyContent: "center" },
  archetypeTileSide: { opacity: 0.92, marginTop: 22 },
  archetypeTileCenter: { transform: [{ translateY: -8 }], zIndex: 2 },

  // ── HEADLINE TYPOGRAPHY ──────────────────────────────────────────
  heroMid: { gap: 2, paddingTop: 4 },
  tagline: {
    color: HOME.ink,
    fontFamily: Fonts.display,
    fontSize: 40,
    lineHeight: 46,
  },
  taglineEm: {
    color: HOME.gold,
    fontFamily: Fonts.displayBold,
    fontSize: 44,
    lineHeight: 50,
    fontStyle: "italic",
  },
  headlineRule: {
    width: 56,
    height: 1.4,
    backgroundColor: HOME.gold,
    marginTop: 10,
    marginBottom: 12,
    opacity: 0.85,
  },
  subline: {
    color: HOME.inkSoft,
    fontFamily: Fonts.body,
    fontSize: 14,
    lineHeight: 22,
    maxWidth: 340,
  },
  // Refinement-pass stronger product statement — three short lines
  // that telegraph the FrameLab loop (frame → wall → export) at a
  // glance. Heavier weight + tighter line-height than the legacy
  // single-line subline above so the trio reads as a single
  // editorial block, not a paragraph.
  sublineStrong: {
    color: HOME.ink,
    fontFamily: Fonts.body,
    fontSize: 14.5,
    lineHeight: 22,
    maxWidth: 340,
    letterSpacing: 0.2,
  },
  heroDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: HOME.borderHairline,
    marginHorizontal: 28,
  },

  // ── CTA CARDS — three premium layered cards ──────────────────────
  ctaCol: { gap: 12, paddingTop: 10, paddingBottom: 16 },
  ctaCard: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 14,
    gap: 14,
    minHeight: 72,
  },
  ctaCardOutline: {
    backgroundColor: HOME.bgElev,
    borderWidth: 1.2,
    borderColor: HOME.borderAccent,
  },
  ctaCardFilled: {
    backgroundColor: HOME.cream,
    // gentle premium lift — matches the reference screenshot
    shadowColor: "#000",
    shadowOpacity: 0.55,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 10 },
    elevation: 8,
    // Refinement-pass — gold-tinted hairline so the cream card
    // reads as the highlighted hero rather than just "another
    // light surface." Pairs with the MOST POPULAR badge to mark
    // Try on Your Wall as the recommended path.
    borderWidth: 1,
    borderColor: "rgba(196,162,101,0.55)",
  },
  // Tiny gold pill anchored top-right of the highlighted CTA.
  // Communicates "this is the path most users want" without
  // shouting; the dark text on champagne gold reads as a luxury
  // catalogue indicator (think "EDITOR'S PICK" in a print magazine).
  popularBadge: {
    position: "absolute",
    top: -8,
    right: 14,
    backgroundColor: HOME.gold,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    zIndex: 2,
  },
  popularBadgeTxt: {
    color: "#1A1815",
    fontFamily: Fonts.bodySemibold,
    fontSize: 9,
    letterSpacing: 1.6,
  },
  ctaCardMuted: {
    backgroundColor: HOME.bgElev,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: HOME.borderHairline,
  },
  // Phase 1 beta card — dotted-gold border + dark fill so QA can spot
  // the new pipeline at a glance without disturbing the established
  // visual hierarchy of the three production CTAs.
  ctaCardBeta: {
    backgroundColor: HOME.bgElev2,
    borderWidth: 1,
    borderColor: HOME.borderAccent,
    borderStyle: "dashed",
  },
  betaBadge: {
    position: "absolute",
    top: -8,
    right: 14,
    backgroundColor: HOME.bg,
    borderWidth: 1,
    borderColor: HOME.gold,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
    zIndex: 2,
  },
  betaBadgeTxt: {
    color: HOME.gold,
    fontFamily: Fonts.bodySemibold,
    fontSize: 9,
    letterSpacing: 1.6,
  },
  ctaIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: StyleSheet.hairlineWidth,
  },
  ctaIconWrapOutline: {
    backgroundColor: "rgba(196,162,101,0.06)",
    borderColor: HOME.goldDim,
  },
  ctaIconWrapFilled: {
    backgroundColor: "rgba(196,162,101,0.10)",
    borderColor: HOME.goldDim,
  },
  ctaIconWrapMuted: {
    backgroundColor: "rgba(244,237,224,0.04)",
    borderColor: HOME.borderHairline,
  },
  ctaTextCol: { flex: 1, gap: 3 },
  ctaTitle: {
    color: HOME.ink,
    fontFamily: Fonts.bodySemibold,
    fontSize: 13.5,
    letterSpacing: 2.2,
  },
  ctaTitleOnLight: {
    color: "#1A1815",
  },
  ctaSubtitle: {
    color: HOME.inkSoft,
    fontFamily: Fonts.body,
    fontSize: 12,
    lineHeight: 16,
  },
  ctaSubtitleOnLight: {
    color: "rgba(26,24,21,0.62)",
  },

  // ── FEATURED RECENT WORK (Priority 4 — above-the-fold) ──────────
  // Compact horizontal tile rendered immediately below the CTA stack.
  // Purpose: social proof + product demonstration before any scroll.
  // Hidden entirely when the user has no recent project.
  featuredWrap: {
    marginTop: 4,
    paddingTop: 6,
    gap: 12,
  },
  featuredHeaderRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  featuredEyebrow: {
    color: HOME.gold,
    fontFamily: Fonts.bodyMedium,
    fontSize: 10,
    letterSpacing: 2.6,
  },
  featuredEyebrowRule: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
    backgroundColor: HOME.borderHairline,
  },
  featuredCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: HOME.bgElev,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: HOME.borderHairline,
    padding: 10,
    gap: 14,
    minHeight: 96,
  },
  featuredThumbWrap: {
    width: 78,
    height: 78,
    borderRadius: 6,
    overflow: "hidden",
    backgroundColor: "#000",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: HOME.goldDim,
  },
  featuredThumb: { width: "100%", height: "100%" },
  featuredMeta: { flex: 1, gap: 3 },
  featuredKicker: {
    color: HOME.inkMuted,
    fontFamily: Fonts.bodyMedium,
    fontSize: 9,
    letterSpacing: 2,
  },
  featuredTitle: {
    color: HOME.ink,
    fontFamily: Fonts.display,
    fontStyle: "italic",
    fontSize: 19,
    marginTop: 1,
  },
  featuredSubtitle: {
    color: HOME.inkSoft,
    fontFamily: Fonts.body,
    fontSize: 12,
    marginTop: 1,
  },


  primaryCta: { display: "none" },
  primaryCtaText: { display: "none" },
  primaryAltCta: { display: "none" },
  primaryAltCtaText: { display: "none" },
  tertiaryLink: { display: "none" },
  tertiaryLinkText: { display: "none" },
  secondaryCta: { display: "none" },
  secondaryCtaText: { display: "none" },

  // ── RECENT WORKS ─────────────────────────────────────────────────
  recentSection: { flex: 1, paddingTop: 28, backgroundColor: HOME.bg },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 28,
    marginBottom: 18,
    gap: 12,
  },
  sectionHeaderStacked: {
    flexDirection: "column",
    alignItems: "stretch",
    gap: 14,
  },
  sectionHeaderLeftStacked: {
    width: "100%",
  },
  sectionLabel: {
    color: HOME.gold,
    fontFamily: Fonts.bodyMedium,
    letterSpacing: 3,
    fontSize: 10,
    marginBottom: 6,
  },
  sectionTitle: {
    color: HOME.ink,
    fontFamily: Fonts.display,
    fontSize: 28,
  },
  emptyState: {
    paddingHorizontal: 28,
    paddingVertical: 24,
    alignItems: "center",
    gap: 8,
  },
  emptyText: { color: HOME.inkMuted, fontFamily: Fonts.body, fontSize: 13 },
  recentCardOuter: {
    width: 168,
    gap: 8,
  },
  recentCard: {
    width: 168,
    height: 202,
    backgroundColor: HOME.bgElev,
    borderRadius: 10,
    overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: HOME.borderHairline,
    shadowColor: "#000",
    shadowOpacity: 0.45,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  recentImg: { width: "100%", height: "100%" },
  // PHASE A — CARD HIERARCHY REVISION.
  //
  // Curatorial archive presentation. The metadata block follows a
  // strict 3-line maximum so users can scan the gallery and identify
  // projects instantly without the card becoming metadata-heavy.
  //
  // The typography ladder mirrors the in-export InventoryCard placard
  // language at gallery scale: title is the editorial primary (display
  // italic), the secondary line carries exhibition (small caps) or
  // collection (italic, museum convention), the tertiary line carries
  // either the artist (small caps muted) or — only when the artist is
  // absent — the frame · material as a quieter archival footer.
  recentMetaBlock: {
    paddingHorizontal: 2,
    gap: 3,
  },
  // LINE 1 — TITLE (display italic, primary). Restrained at 13pt so
  // the thumbnail remains the visual hero. No oversized typography.
  recentTitle: {
    color: HOME.ink,
    fontFamily: Fonts.display,
    fontStyle: "italic",
    fontSize: 13,
    lineHeight: 16,
  },
  // LINE 2A — EXHIBITION (small caps, secondary). Museum-label tier.
  recentSecondaryCaps: {
    color: HOME.inkMuted,
    fontFamily: Fonts.bodyMedium,
    fontSize: 10,
    letterSpacing: 1.8,
    textTransform: "uppercase",
    opacity: 0.85,
  },
  // LINE 2B — COLLECTION (italic, secondary). Museum convention —
  // collections render in book-italic on auction catalogues; this
  // mirrors that language at gallery scale.
  recentSecondaryItalic: {
    color: HOME.inkMuted,
    fontFamily: Fonts.body,
    fontStyle: "italic",
    fontSize: 11,
    lineHeight: 14,
    opacity: 0.85,
  },
  // LINE 3A — ARTIST (small caps, tertiary muted). Slightly quieter
  // than the secondary line so the hierarchy reads top-to-bottom.
  recentArtist: {
    color: HOME.inkMuted,
    fontFamily: Fonts.bodyMedium,
    fontSize: 9,
    letterSpacing: 1.6,
    textTransform: "uppercase",
    opacity: 0.78,
  },
  // LINE 3B (fallback) — FRAME · MATERIAL footer. Smaller, lower
  // contrast, and less spaced than the artist tier — archival footer
  // language. Appears ONLY when the artist line is empty so we never
  // exceed the 3-line maximum.
  recentFrameFooter: {
    color: HOME.inkMuted,
    fontFamily: Fonts.body,
    fontSize: 8,
    letterSpacing: 0.4,
    opacity: 0.55,
  },
  // P1 — Gallery filter controls (inline with section header).
  filterControls: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  // POST-PHASE C — when the header is stacked (narrow viewport), the
  // filter row spans the full content width and the search icon is
  // pushed to the right edge via space-between, keeping it
  // discoverable without collapsing the chip cluster. Chips remain
  // left-aligned in their own natural-width group via a nested
  // wrapper rendered by the parent JSX. We achieve the right-push by
  // making the search icon's marginLeft auto in flex row.
  filterControlsStacked: {
    width: "100%",
    justifyContent: "flex-start",
  },
  filterChip: {
    alignItems: "center",
    paddingVertical: 4,
  },
  filterChipLabel: {
    color: HOME.ink,
    fontFamily: Fonts.bodyMedium,
    fontSize: 9,
    letterSpacing: 1.8,
  },
  filterChipUnderline: {
    marginTop: 3,
    width: 18,
    height: 1.2,
    backgroundColor: HOME.ink,
  },
  filterSearchIcon: {
    marginLeft: 4,
    padding: 4,
  },
  searchRow: {
    flexDirection: "row",
    alignItems: "center",
    marginHorizontal: 24,
    marginBottom: 14,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: HOME.borderHairline,
  },
  searchInput: {
    flex: 1,
    color: HOME.ink,
    fontFamily: Fonts.body,
    fontSize: 13,
    paddingVertical: 0,
  },
  emptyFilterState: {
    paddingHorizontal: 32,
    paddingVertical: 28,
    alignItems: "center",
  },
  emptyFilterText: {
    color: HOME.inkMuted,
    fontFamily: Fonts.body,
    fontStyle: "italic",
    fontSize: 13,
    textAlign: "center",
    lineHeight: 19,
    opacity: 0.85,
  },
  groupHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 24,
    marginBottom: 10,
    gap: 12,
  },
  groupHeading: {
    color: HOME.ink,
    fontFamily: Fonts.display,
    fontStyle: "italic",
    fontSize: 14,
  },
  groupHairline: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
    backgroundColor: HOME.borderHairline,
    opacity: 0.6,
  },
  groupCount: {
    color: HOME.inkMuted,
    fontFamily: Fonts.bodyMedium,
    fontSize: 9,
    letterSpacing: 1.8,
    textTransform: "uppercase",
    opacity: 0.7,
  },
});
