import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  FlatList,
  TextInput,
  ActivityIndicator,
  Platform,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import { Colors, Fonts } from "@/src/lib/theme";
import {
  api,
  type FrameOption,
  type FrameCategory,
} from "@/src/lib/api";
import { materialDisplayName } from "@/src/lib/material";
import FrameCornerPreview from "@/src/components/FrameCornerPreview";
import TierBadge from "@/src/components/library/TierBadge";

/**
 * Frame Library — Scalable Catalogue v2.
 *
 * Architecture goal: this screen must remain visually stable while the
 * underlying frame count grows from 8 today to 100+ then 300+. To get
 * there it relies on:
 *   • Category-driven tabs (`/api/frames/categories`)
 *   • Server-side search & filtering (`/api/frames/search`)
 *   • Rails for Recently used, Popular, and Favorites
 *   • Tier-aware pricing pills (free / pro / luxury / exclusive)
 *
 * No frame is hardcoded here — everything is data-driven from the
 * backend catalogue.
 */

const ALL_CATEGORY_ID = "__all__";
const PILL_COMPACT = Platform.OS === "android";

type LoadState = "loading" | "ready" | "error";

export default function CatalogueScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [state, setState] = useState<LoadState>("loading");
  const [frames, setFrames] = useState<FrameOption[]>([]);
  const [categories, setCategories] = useState<FrameCategory[]>([]);
  const [popular, setPopular] = useState<FrameOption[]>([]);
  const [recommended, setRecommended] = useState<(FrameOption & { recommendationReason?: string })[]>([]);
  const [recent, setRecent] = useState<FrameOption[]>([]);
  const [favorites, setFavorites] = useState<Set<string>>(new Set());

  const [activeCat, setActiveCat] = useState<string>(ALL_CATEGORY_ID);
  const [query, setQuery] = useState("");
  const [showRails, setShowRails] = useState(true);

  const refreshAll = useCallback(async () => {
    try {
      const [framesResp, catsResp, popResp, recResp, favResp, recoResp] = await Promise.all([
        api.getFrames(),
        api.getFrameCategories(),
        api.getPopularFrames(12),
        api.getRecentFrames(12),
        api.getFavorites(),
        api.getRecommendedFrames(undefined, 8),
      ]);
      setFrames(framesResp.frames ?? []);
      setCategories(catsResp.categories ?? framesResp.categoriesV2 ?? []);
      setPopular(popResp.frames ?? []);
      setRecommended(recoResp.frames ?? []);
      setRecent(recResp.frames ?? []);
      setFavorites(new Set(favResp.favorites ?? []));
      setState("ready");
    } catch (err) {
      console.warn("[catalogue] load failed", err);
      setState("error");
    }
  }, []);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  useFocusEffect(
    useCallback(() => {
      // Refresh recent rail on every focus so it stays accurate as the
      // user bounces between editor and library.
      api
        .getRecentFrames(12)
        .then((r) => setRecent(r.frames ?? []))
        .catch(() => {});
    }, []),
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return frames.filter((f) => {
      if (activeCat !== ALL_CATEGORY_ID && f.categoryId !== activeCat) return false;
      if (!q) return true;
      const haystack = [
        f.name,
        f.frameStyle,
        f.colorFamily,
        f.designerCollection,
        (f.tags || []).join(" "),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [frames, activeCat, query]);

  const toggleFav = async (id: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    const isFav = favorites.has(id);
    const next = new Set(favorites);
    if (isFav) next.delete(id);
    else next.add(id);
    setFavorites(next);
    try {
      await api.toggleFavorite(id);
    } catch {
      // silently revert
      setFavorites(favorites);
    }
  };

  const openInEditor = (frame: FrameOption) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    api.logFrameUse(frame.id).catch(() => {});
    router.push({ pathname: "/editor", params: { frameId: frame.id } });
  };

  // ───────────────────────────────────────────────────────────────────
  //  RENDER HELPERS
  // ───────────────────────────────────────────────────────────────────

  const renderGridItem = ({ item }: { item: FrameOption }) => {
    const isFav = favorites.has(item.id);
    const label =
      item.frameStyle ?? (item as any).archetype ?? item.name;
    const materialLabel = materialDisplayName((item as any).material) ?? item.category?.toUpperCase();

    return (
      <View style={styles.gridItem} testID={`catalogue-frame-${item.id}`}>
        <TouchableOpacity activeOpacity={0.85} onPress={() => openInEditor(item)}>
          <View style={styles.previewWrap}>
            <FrameCornerPreview frame={item} size={132} />
          </View>
          <View style={styles.itemInfo}>
            <View style={styles.itemRow}>
              <Text style={styles.itemName} numberOfLines={1}>
                {label}
              </Text>
              {item.tier && item.tier !== "free" ? (
                <TierBadge tier={item.tier} compact />
              ) : null}
            </View>
            <Text style={styles.itemCat} numberOfLines={1}>
              {materialLabel}
            </Text>
          </View>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => toggleFav(item.id)}
          style={styles.heartBtn}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          testID={`catalogue-fav-${item.id}`}
        >
          <Ionicons
            name={isFav ? "heart" : "heart-outline"}
            size={16}
            color={isFav ? Colors.accent : Colors.textSecondary}
          />
        </TouchableOpacity>
      </View>
    );
  };

  const Rail = ({
    title,
    items,
    testID,
    onSeeAll,
  }: {
    title: string;
    items: FrameOption[];
    testID: string;
    onSeeAll?: () => void;
  }) => {
    if (!items.length) return null;
    return (
      <View style={styles.rail} testID={testID}>
        <View style={styles.railHeader}>
          <Text style={styles.railTitle}>{title}</Text>
          {onSeeAll ? (
            <TouchableOpacity onPress={onSeeAll} testID={`${testID}-seeall`}>
              <Text style={styles.railSeeAll}>SEE ALL</Text>
            </TouchableOpacity>
          ) : null}
        </View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.railRow}
        >
          {items.map((f) => {
            const isFav = favorites.has(f.id);
            return (
              <TouchableOpacity
                key={f.id}
                style={styles.railCard}
                activeOpacity={0.85}
                onPress={() => openInEditor(f)}
                testID={`${testID}-item-${f.id}`}
              >
                <View style={styles.railPreview}>
                  <FrameCornerPreview frame={f} size={92} />
                  {f.tier && f.tier !== "free" ? (
                    <View style={styles.railTier}>
                      <TierBadge tier={f.tier} compact />
                    </View>
                  ) : null}
                </View>
                <Text style={styles.railName} numberOfLines={1}>
                  {f.frameStyle ?? f.name}
                </Text>
                <Text style={styles.railSub} numberOfLines={1}>
                  {(f as any).colorFamily?.toUpperCase() ??
                    (materialDisplayName((f as any).material) ?? "").toUpperCase()}
                </Text>
                {isFav ? (
                  <View style={styles.railFav}>
                    <Ionicons name="heart" size={10} color={Colors.accent} />
                  </View>
                ) : null}
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>
    );
  };

  const favoriteFrames = useMemo(
    () => frames.filter((f) => favorites.has(f.id)),
    [frames, favorites],
  );

  const activeCategoryName = useMemo(() => {
    if (activeCat === ALL_CATEGORY_ID) return "All Frames";
    return categories.find((c) => c.id === activeCat)?.name ?? "Frames";
  }, [activeCat, categories]);

  // ───────────────────────────────────────────────────────────────────
  //  COMPOSITION
  // ───────────────────────────────────────────────────────────────────

  return (
    <View style={styles.root} testID="catalogue-screen">
      <SafeAreaView edges={["top"]}>
        <View style={styles.header}>
          <Text style={styles.label}>THE COLLECTION</Text>
          <Text style={styles.title}>Frame Library</Text>
          <View style={styles.search}>
            <Ionicons name="search" size={14} color={Colors.textMuted} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search style, wood, gold, minimal…"
              placeholderTextColor={Colors.textMuted}
              style={styles.searchInput}
              testID="catalogue-search"
              autoCorrect={false}
              autoCapitalize="none"
            />
            {query ? (
              <TouchableOpacity onPress={() => setQuery("")} testID="catalogue-search-clear">
                <Ionicons name="close-circle" size={14} color={Colors.textMuted} />
              </TouchableOpacity>
            ) : null}
          </View>
        </View>

        {/* ── CATEGORY TABS ─────────────────────────────────────────── */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: 24, gap: 6 }}
          style={{ marginTop: 6 }}
        >
          {[{ id: ALL_CATEGORY_ID, name: "All", tier: "free" } as FrameCategory, ...categories].map((c) => {
            const active = activeCat === c.id;
            return (
              <TouchableOpacity
                key={c.id}
                onPress={() => {
                  Haptics.selectionAsync().catch(() => {});
                  setActiveCat(c.id);
                  setShowRails(c.id === ALL_CATEGORY_ID);
                }}
                style={[styles.chip, active && styles.chipActive, PILL_COMPACT && styles.chipCompact]}
                testID={`cat-chip-${c.id}`}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>
                  {c.name.toUpperCase()}
                </Text>
                {c.tier && c.tier !== "free" ? (
                  <View style={styles.chipBadge}>
                    <Ionicons
                      name={c.tier === "exclusive" ? "lock-closed" : c.tier === "luxury" ? "diamond" : "star"}
                      size={8}
                      color={active ? Colors.accent : Colors.textMuted}
                    />
                  </View>
                ) : null}
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </SafeAreaView>

      {state === "loading" ? (
        <View style={styles.loadingWrap}>
          <ActivityIndicator color={Colors.accent} />
        </View>
      ) : state === "error" ? (
        <View style={styles.loadingWrap}>
          <Ionicons name="cloud-offline-outline" size={32} color={Colors.textMuted} />
          <Text style={styles.errorTitle}>Library unavailable</Text>
          <TouchableOpacity onPress={refreshAll} style={styles.retryBtn} testID="catalogue-retry">
            <Text style={styles.retryText}>RETRY</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(i) => i.id}
          numColumns={2}
          ListHeaderComponent={
            <View>
              {showRails && query.length === 0 && activeCat === ALL_CATEGORY_ID ? (
                <View>
                  <Rail title="RECOMMENDED FOR YOU" items={recommended} testID="rail-recommended" />
                  <Rail title="RECENTLY USED" items={recent} testID="rail-recent" />
                  <Rail title="MOST POPULAR" items={popular} testID="rail-popular" />
                  <Rail title="YOUR FAVORITES" items={favoriteFrames} testID="rail-favorites" />
                </View>
              ) : null}
              <View style={styles.gridHeader}>
                <Text style={styles.gridHeaderTitle}>{activeCategoryName.toUpperCase()}</Text>
                <Text style={styles.gridHeaderCount}>
                  {filtered.length} {filtered.length === 1 ? "frame" : "frames"}
                </Text>
              </View>
            </View>
          }
          ListEmptyComponent={
            <View style={styles.empty} testID="catalogue-empty">
              <Ionicons name="image-outline" size={28} color={Colors.textMuted} />
              <Text style={styles.emptyTitle}>No frames match</Text>
              <Text style={styles.emptySub}>
                Try a different category or refine your search.
              </Text>
            </View>
          }
          contentContainerStyle={{
            paddingHorizontal: 16,
            paddingTop: 6,
            paddingBottom: insets.bottom + 100,
          }}
          columnWrapperStyle={{ justifyContent: "space-between", marginBottom: 14 }}
          renderItem={renderGridItem}
          testID="catalogue-list"
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },
  header: { paddingHorizontal: 24, paddingTop: 14, paddingBottom: 10 },
  label: {
    color: Colors.accent,
    fontFamily: Fonts.bodyMedium,
    fontSize: 10,
    letterSpacing: 3,
    marginBottom: 6,
  },
  title: {
    color: Colors.textPrimary,
    fontFamily: Fonts.display,
    fontSize: 32,
    marginBottom: 14,
  },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
  },
  searchInput: {
    flex: 1,
    color: Colors.textPrimary,
    fontFamily: Fonts.body,
    fontSize: 13,
    paddingVertical: 0,
  },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    marginRight: 6,
  },
  chipCompact: { paddingHorizontal: 12, paddingVertical: 6 },
  chipActive: {
    borderColor: Colors.accent,
    backgroundColor: "rgba(196,162,101,0.08)",
  },
  chipText: {
    color: Colors.textSecondary,
    fontFamily: Fonts.bodyMedium,
    fontSize: 10,
    letterSpacing: 1.6,
  },
  chipTextActive: { color: Colors.accent },
  chipBadge: {
    width: 14,
    height: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  rail: {
    paddingTop: 16,
    paddingBottom: 4,
  },
  railHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 8,
    marginBottom: 10,
  },
  railTitle: {
    color: Colors.textPrimary,
    fontFamily: Fonts.bodyMedium,
    fontSize: 11,
    letterSpacing: 2.2,
  },
  railSeeAll: {
    color: Colors.accent,
    fontFamily: Fonts.bodyMedium,
    fontSize: 9,
    letterSpacing: 1.6,
  },
  railRow: { paddingHorizontal: 8, gap: 10 },
  railCard: {
    width: 116,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 10,
    position: "relative",
  },
  railPreview: { alignItems: "center", paddingVertical: 6, position: "relative" },
  railTier: {
    position: "absolute",
    top: 0,
    right: 0,
  },
  railName: {
    marginTop: 8,
    color: Colors.textPrimary,
    fontFamily: Fonts.bodyMedium,
    fontSize: 11,
  },
  railSub: {
    marginTop: 2,
    color: Colors.textMuted,
    fontFamily: Fonts.body,
    fontSize: 9,
    letterSpacing: 1.2,
  },
  railFav: {
    position: "absolute",
    top: 6,
    right: 6,
    width: 18,
    height: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.45)",
  },
  gridHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "baseline",
    paddingHorizontal: 8,
    paddingTop: 18,
    paddingBottom: 10,
  },
  gridHeaderTitle: {
    color: Colors.textPrimary,
    fontFamily: Fonts.bodyMedium,
    fontSize: 11,
    letterSpacing: 2.2,
  },
  gridHeaderCount: {
    color: Colors.textMuted,
    fontFamily: Fonts.body,
    fontSize: 11,
  },
  gridItem: {
    width: "48%",
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 14,
    position: "relative",
  },
  previewWrap: { alignItems: "center", paddingVertical: 12 },
  itemInfo: { marginTop: 10 },
  itemRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  itemName: {
    flex: 1,
    color: Colors.textPrimary,
    fontFamily: Fonts.bodyMedium,
    fontSize: 13,
  },
  itemCat: {
    color: Colors.textMuted,
    fontFamily: Fonts.body,
    fontSize: 10,
    letterSpacing: 1.6,
    marginTop: 4,
  },
  heartBtn: {
    position: "absolute",
    top: 10,
    right: 10,
    width: 28,
    height: 28,
    backgroundColor: "rgba(0,0,0,0.45)",
    alignItems: "center",
    justifyContent: "center",
  },
  loadingWrap: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12 },
  errorTitle: {
    color: Colors.textPrimary,
    fontFamily: Fonts.display,
    fontSize: 18,
  },
  retryBtn: {
    paddingHorizontal: 22,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: Colors.accent,
  },
  retryText: {
    color: Colors.accent,
    fontFamily: Fonts.bodyMedium,
    fontSize: 11,
    letterSpacing: 2,
  },
  empty: {
    alignItems: "center",
    justifyContent: "center",
    padding: 36,
    gap: 8,
  },
  emptyTitle: {
    color: Colors.textPrimary,
    fontFamily: Fonts.display,
    fontSize: 18,
    marginTop: 6,
  },
  emptySub: {
    color: Colors.textMuted,
    fontFamily: Fonts.body,
    fontSize: 12,
    textAlign: "center",
  },
});
