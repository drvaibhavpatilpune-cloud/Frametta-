import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Alert,
  TextInput,
  Animated,
  useWindowDimensions,
} from "react-native";
import { useRouter, useFocusEffect } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import * as ImageManipulator from "expo-image-manipulator";
import * as Haptics from "expo-haptics";
import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

import { Colors, Fonts, Shadows } from "@/src/lib/theme";
import { api, type FrameOption, type Project, type SizePreset } from "@/src/lib/api";
import { exportBus } from "@/src/lib/exportBus";
import FramedPhoto from "@/src/components/FramedPhoto";
import {
  normalizePlacardMetadata,
  hasAnyPlacardMetadata,
  type PlacardMetadata,
} from "@/src/lib/placardMetadata";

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
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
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
  // POST-PHASE D — TRY ON YOUR WALL home entry point.
  //
  // Decisions encoded here:
  //   • When artwork already exists (Recent Works), default to the
  //     most recent project AUTOMATICALLY. Do not prompt
  //     "Use last artwork or upload new?" — the user can change it
  //     from inside the wall canvas.
  //   • When no artwork exists, launch ImagePicker for artwork
  //     first, then seed the bus with sensible frame + size defaults
  //     so the wall canvas can render without going through /editor.
  //   • The wall canvas itself handles the wall-photo half: if no
  //     wall is stored under `framelab:wallImage:default`, it
  //     redirects to /wall-upload?returnTo=/wall-canvas.
  //
  // Seeding the export bus avoids forcing the user through /editor
  // for the wall preview; they can always reach /editor and /export
  // via the standard "Frame a Photo" path or by tapping a Recent Work.
  // ────────────────────────────────────────────────────────────────
  const tryOnYourWall = useCallback(async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    if (loadingWall) return;

    // Path A — Most recent project available. Hydrate the bus from
    // it and jump straight into the wall canvas. Zero friction.
    if (recents.length > 0) {
      const p = recents[0];
      const frame =
        archetypes.find((a) => a.id === p.frameId) ??
        archetypes[0] ??
        null;
      const size =
        sizes.find((s) => s.id === p.sizeId) ??
        sizes.find((s) => s.group === "standard") ??
        sizes[0] ??
        null;

      if (!frame || !size) {
        // Catalogue not loaded yet (offline / cold-start race). Fall
        // back to the standard framing path rather than seeding a
        // partial bus — the wall canvas would render an empty state.
        Alert.alert(
          "Still loading",
          "We're warming up the catalogue. Try again in a moment.",
        );
        return;
      }

      exportBus.set({
        photoUri: p.photoBase64,
        photoAspect: p.photoAspect,
        frame,
        size,
        matColor: p.matColor,
        matWidth: p.matWidth,
        frameWidth: p.frameWidth,
        projectId: p.id,
        matId: p.matId ?? undefined,
        presentationFormat:
          (p.presentationFormat as "single" | "diptych" | null | undefined) ??
          undefined,
      });
      router.push("/wall-canvas" as any);
      return;
    }

    // Path B — First-time user. Pick artwork, then seed bus with
    // catalogue defaults so the wall canvas can render immediately.
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert(
          "Photo Access Needed",
          "Please allow photo access to preview artwork on your wall.",
        );
        return;
      }
      setLoadingWall(true);
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        quality: 0.92,
        allowsEditing: false,
      });
      if (result.canceled || !result.assets?.[0]) return;

      const a = result.assets[0];
      const aspect = (a.width ?? 4) / (a.height ?? 5);

      // Use archetype[0] as the starter frame and the first standard
      // size as the starter mount. Users can change both later (frame
      // by going through /editor; mat width is reasonable enough at
      // the frame's own recommended default for v1).
      const frame = archetypes[0];
      const size =
        sizes.find((s) => s.group === "standard") ?? sizes[0];

      if (!frame || !size) {
        Alert.alert(
          "Still loading",
          "We're warming up the catalogue. Try again in a moment.",
        );
        return;
      }

      exportBus.set({
        photoUri: a.uri,
        photoAspect: aspect,
        frame,
        size,
        matColor: "#FFFFFF",
        matWidth: 0.6,
        frameWidth: frame.mouldingWidthPx ?? 16,
      });
      router.push("/wall-canvas" as any);
    } finally {
      setLoadingWall(false);
    }
  }, [archetypes, sizes, recents, router, loadingWall]);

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
      <SafeAreaView edges={["top"]} style={{ backgroundColor: Colors.bg }}>
        <View style={styles.heroInner}>
          <View style={styles.brandRow}>
            <Text style={styles.brand}>FRAMECRAFT</Text>
            <View style={styles.brandDot} />
            <Text style={styles.brandSub}>STUDIO</Text>
          </View>

          {/* Editorial museum-wall motif — the 3 archetypes at rest.
              No photographic background, no dramatic gradient.
              Just three quiet frames hung on a calm ivory wall. */}
          <View style={styles.archetypeRow} pointerEvents="none">
            {archetypes.slice(0, 3).map((f, i) => (
              <View
                key={f.id}
                style={[
                  styles.archetypeTile,
                  i === 1 ? styles.archetypeTileCenter : styles.archetypeTileSide,
                ]}
              >
                <FramedPhoto
                  photoUri={null}
                  frame={f}
                  containerWidth={i === 1 ? 96 : 76}
                  aspect={i === 1 ? 4 / 5 : 3 / 4}
                  showShadow
                  showGlassReflection={false}
                />
              </View>
            ))}
          </View>

          <View style={styles.heroMid}>
            <Text style={styles.tagline}>The art of framing,</Text>
            <Text style={styles.taglineEm}>elevated.</Text>
            <Text style={styles.subline}>
              Transform any photograph into a curated, gallery-grade work of art.
            </Text>
          </View>

          <View style={styles.ctaCol}>
            <TouchableOpacity
              style={styles.primaryCta}
              onPress={pickFromGallery}
              disabled={loadingPick}
              activeOpacity={0.85}
              testID="cta-frame-photo"
            >
              {loadingPick ? (
                <ActivityIndicator color={Colors.inkOn} />
              ) : (
                <>
                  <Ionicons name="images-outline" size={18} color={Colors.inkOn} />
                  <Text style={styles.primaryCtaText}>Frame a Photo</Text>
                </>
              )}
            </TouchableOpacity>

            {/* POST-PHASE D — TRY ON YOUR WALL — co-equal primary CTA.
                Same visual weight as Frame a Photo so the wall preview
                workflow is discoverable immediately from home. The
                accent-bordered treatment (rather than a second solid
                dark button) keeps the dual-primary calm and editorial
                without two identical fills competing for attention. */}
            <TouchableOpacity
              style={styles.primaryAltCta}
              onPress={tryOnYourWall}
              disabled={loadingWall}
              activeOpacity={0.85}
              testID="cta-try-on-wall"
            >
              {loadingWall ? (
                <ActivityIndicator color={Colors.accent} />
              ) : (
                <>
                  <Ionicons name="home-outline" size={18} color={Colors.accent} />
                  <Text style={styles.primaryAltCtaText}>Try on Your Wall</Text>
                </>
              )}
            </TouchableOpacity>

            {/* Capture with Camera — demoted to a tertiary text link.
                Camera was always a sub-mode of "Frame a Photo" (the
                user is picking HOW to source the artwork, not a
                different verb), so it lives below the two primaries
                as a small affordance rather than competing for the
                hero. */}
            <TouchableOpacity
              style={styles.tertiaryLink}
              onPress={captureFromCamera}
              activeOpacity={0.6}
              testID="cta-camera"
            >
              <Ionicons name="camera-outline" size={14} color={Colors.textSecondary} />
              <Text style={styles.tertiaryLinkText}>Capture with Camera</Text>
            </TouchableOpacity>
          </View>
        </View>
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
                  color={Colors.textMuted}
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
              color={Colors.textMuted}
              style={{ marginRight: 8 }}
            />
            <TextInput
              ref={searchInputRef}
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder="Search title, artist, collection, or exhibition"
              placeholderTextColor={Colors.textMuted}
              style={styles.searchInput}
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="search"
              testID="gallery-search-input"
            />
            {searchQuery.length > 0 ? (
              <TouchableOpacity onPress={() => setSearchQuery("")} hitSlop={8}>
                <Ionicons name="close-circle" size={16} color={Colors.textMuted} />
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}

        {recents.length === 0 ? (
          <View style={styles.emptyState} testID="recents-empty">
            <Ionicons name="image-outline" size={28} color={Colors.textMuted} />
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
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },
  heroInner: {
    paddingHorizontal: 28,
    paddingTop: 10,
    paddingBottom: 28,
    gap: 24,
  },
  brandRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  brand: {
    color: Colors.textPrimary,
    fontFamily: Fonts.bodySemibold,
    fontSize: 13,
    letterSpacing: 4,
  },
  brandDot: { width: 4, height: 4, backgroundColor: Colors.accent, marginHorizontal: 4 },
  brandSub: { color: Colors.accent, fontFamily: Fonts.body, fontSize: 11, letterSpacing: 3 },
  // Editorial museum-wall motif — the 3 archetypes hung on the ivory wall.
  archetypeRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 22,
    paddingVertical: 10,
    marginTop: 4,
  },
  archetypeTile: { alignItems: "center", justifyContent: "center" },
  archetypeTileSide: { opacity: 0.72, marginTop: 18 },
  archetypeTileCenter: { transform: [{ translateY: -6 }] },
  heroMid: { gap: 4 },
  tagline: {
    color: Colors.textPrimary,
    fontFamily: Fonts.display,
    fontSize: 38,
    lineHeight: 44,
  },
  taglineEm: {
    color: Colors.accent,
    fontFamily: Fonts.displayBold,
    fontSize: 42,
    lineHeight: 46,
    fontStyle: "italic",
  },
  heroDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: Colors.border,
    marginHorizontal: 28,
  },
  subline: {
    color: Colors.textSecondary,
    fontFamily: Fonts.body,
    fontSize: 14,
    marginTop: 16,
    maxWidth: 320,
    lineHeight: 22,
  },
  ctaCol: { gap: 10, paddingBottom: 24 },
  primaryCta: {
    backgroundColor: Colors.inkPrimary,
    paddingVertical: 16,
    paddingHorizontal: 22,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  primaryCtaText: {
    color: Colors.inkOn,
    fontFamily: Fonts.bodySemibold,
    fontSize: 14,
    letterSpacing: 2,
    textTransform: "uppercase",
  },
  // POST-PHASE D — Co-equal primary CTA for "Try on Your Wall".
  // Same height and padding as primaryCta so they sit as visual peers,
  // but with an accent border + transparent fill instead of a second
  // solid dark button. Two identical fills would compete; the bordered
  // pair preserves the editorial calm while elevating wall preview to
  // headline-discoverability.
  primaryAltCta: {
    backgroundColor: "transparent",
    paddingVertical: 16,
    paddingHorizontal: 22,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    borderWidth: 1.4,
    borderColor: Colors.accent,
  },
  primaryAltCtaText: {
    color: Colors.accent,
    fontFamily: Fonts.bodySemibold,
    fontSize: 14,
    letterSpacing: 2,
    textTransform: "uppercase",
  },
  // POST-PHASE D — Tertiary text link for camera capture. Demoted
  // from the previous secondaryCta (bordered box). Camera was always
  // a sub-mode of artwork-pick rather than a separate verb; placing
  // it here keeps it discoverable without competing with the two
  // headline primaries.
  tertiaryLink: {
    paddingVertical: 10,
    paddingHorizontal: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    marginTop: 2,
  },
  tertiaryLinkText: {
    color: Colors.textSecondary,
    fontFamily: Fonts.bodyMedium,
    fontSize: 12,
    letterSpacing: 1.4,
    textTransform: "uppercase",
  },
  secondaryCta: {
    paddingVertical: 14,
    paddingHorizontal: 22,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    backgroundColor: "rgba(0,0,0,0.03)",
  },
  secondaryCtaText: {
    color: Colors.textPrimary,
    fontFamily: Fonts.bodyMedium,
    fontSize: 13,
    letterSpacing: 1.6,
    textTransform: "uppercase",
  },
  recentSection: { flex: 1, paddingTop: 24 },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 28,
    marginBottom: 16,
    gap: 12,
  },
  // POST-PHASE C — narrow-device variant. Stacks the editorial heading
  // and the filter strip vertically so "Recent Works" never has to
  // share horizontal space with the long small-caps filter labels
  // (which collide on phone widths and cause letter-by-letter wrap).
  sectionHeaderStacked: {
    flexDirection: "column",
    alignItems: "stretch",
    gap: 14,
  },
  // POST-PHASE C — when stacked, the heading container drops its
  // flex:1 (now redundant in column flow) and pads top-aligned so the
  // YOUR ATELIER eyebrow + Recent Works heading retain their tight
  // editorial rhythm.
  sectionHeaderLeftStacked: {
    width: "100%",
  },
  sectionLabel: {
    color: Colors.accent,
    fontFamily: Fonts.bodyMedium,
    letterSpacing: 3,
    fontSize: 10,
    marginBottom: 6,
  },
  sectionTitle: {
    color: Colors.textPrimary,
    fontFamily: Fonts.display,
    fontSize: 28,
  },
  emptyState: {
    paddingHorizontal: 28,
    paddingVertical: 24,
    alignItems: "center",
    gap: 8,
  },
  emptyText: { color: Colors.textMuted, fontFamily: Fonts.body, fontSize: 13 },
  recentCardOuter: {
    width: 124,
    gap: 8,
  },
  recentCard: {
    width: 124,
    height: 150,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    ...Shadows.card,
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
    color: Colors.textPrimary,
    fontFamily: Fonts.display,
    fontStyle: "italic",
    fontSize: 13,
    lineHeight: 16,
  },
  // LINE 2A — EXHIBITION (small caps, secondary). Museum-label tier.
  recentSecondaryCaps: {
    color: Colors.textMuted,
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
    color: Colors.textMuted,
    fontFamily: Fonts.body,
    fontStyle: "italic",
    fontSize: 11,
    lineHeight: 14,
    opacity: 0.85,
  },
  // LINE 3A — ARTIST (small caps, tertiary muted). Slightly quieter
  // than the secondary line so the hierarchy reads top-to-bottom.
  recentArtist: {
    color: Colors.textMuted,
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
    color: Colors.textMuted,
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
    color: Colors.textPrimary,
    fontFamily: Fonts.bodyMedium,
    fontSize: 9,
    letterSpacing: 1.8,
  },
  filterChipUnderline: {
    marginTop: 3,
    width: 18,
    height: 1.2,
    backgroundColor: Colors.textPrimary,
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
    borderBottomColor: Colors.border,
  },
  searchInput: {
    flex: 1,
    color: Colors.textPrimary,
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
    color: Colors.textMuted,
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
    color: Colors.textPrimary,
    fontFamily: Fonts.display,
    fontStyle: "italic",
    fontSize: 14,
  },
  groupHairline: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
    backgroundColor: Colors.border,
    opacity: 0.6,
  },
  groupCount: {
    color: Colors.textMuted,
    fontFamily: Fonts.bodyMedium,
    fontSize: 9,
    letterSpacing: 1.8,
    textTransform: "uppercase",
    opacity: 0.7,
  },
});
