import React, { useEffect, useMemo, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  FlatList,
  TextInput,
  ActivityIndicator,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { Colors, Fonts } from "@/src/lib/theme";
import { api, type Collection, type FrameOption } from "@/src/lib/api";
import FramedPhoto from "@/src/components/FramedPhoto";
import * as Haptics from "expo-haptics";

export default function CatalogueScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [frames, setFrames] = useState<FrameOption[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [activeCat, setActiveCat] = useState<string>("All");
  const [activeCollection, setActiveCollection] = useState<string>("all");
  const [favorites, setFavorites] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const [f, fav] = await Promise.all([api.getFrames(), api.getFavorites()]);
        setFrames(f.frames ?? []);
        setCategories(["All", ...(f.categories ?? [])]);
        setCollections(f.collections ?? []);
        setFavorites(new Set(fav.favorites ?? []));
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return frames.filter((f) => {
      const matchCat = activeCat === "All" || f.category === activeCat;
      const matchCol = activeCollection === "all" || f.collection === activeCollection;
      const matchQ = !q || f.name.toLowerCase().includes(q) || f.tags.some((t) => t.includes(q));
      return matchCat && matchCol && matchQ;
    });
  }, [frames, activeCat, activeCollection, query]);

  const activeCollectionData = collections.find((c) => c.id === activeCollection);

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
      // revert silently
    }
  };

  const openInEditor = (frame: FrameOption) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    router.push({ pathname: "/editor", params: { frameId: frame.id } });
  };

  const renderItem = ({ item }: { item: FrameOption }) => {
    const isFav = favorites.has(item.id);
    return (
      <View style={styles.gridItem} testID={`catalogue-frame-${item.id}`}>
        <TouchableOpacity activeOpacity={0.85} onPress={() => openInEditor(item)}>
          <View style={styles.previewWrap}>
            <FramedPhoto
              photoUri={null}
              frame={item}
              containerWidth={130}
              aspect={4 / 5}
              showShadow={false}
              showGlassReflection={false}
            />
          </View>
          <View style={styles.itemInfo}>
            <Text style={styles.itemName} numberOfLines={1}>
              {item.name}
            </Text>
            <Text style={styles.itemCat}>{item.category.toUpperCase()}</Text>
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
        {item.isPremium && (
          <View style={styles.premiumPill}>
            <Text style={styles.premiumTxt}>PREMIUM</Text>
          </View>
        )}
      </View>
    );
  };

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
              placeholder="Search wood, gold, minimal…"
              placeholderTextColor={Colors.textMuted}
              style={styles.searchInput}
              testID="catalogue-search"
            />
          </View>
        </View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: 24, gap: 6 }}
          style={{ marginTop: 6 }}
        >
          {categories.map((c) => {
            const active = activeCat === c;
            return (
              <TouchableOpacity
                key={c}
                onPress={() => {
                  Haptics.selectionAsync().catch(() => {});
                  setActiveCat(c);
                }}
                style={[styles.chip, active && styles.chipActive]}
                testID={`cat-chip-${c}`}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>
                  {c.toUpperCase()}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* CURATED COLLECTIONS — artistic identity filter */}
        <View style={{ paddingHorizontal: 24, marginTop: 22 }}>
          <Text style={styles.label}>CURATED FOR</Text>
        </View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: 24, gap: 10, paddingTop: 4 }}
        >
          <CollectionPill
            id="all"
            name="All Frames"
            subtitle="The full curated library"
            active={activeCollection === "all"}
            onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              setActiveCollection("all");
            }}
          />
          {collections.map((c) => (
            <CollectionPill
              key={c.id}
              id={c.id}
              name={c.name}
              subtitle={c.subtitle}
              active={activeCollection === c.id}
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                setActiveCollection(c.id);
              }}
            />
          ))}
        </ScrollView>

        {activeCollectionData && (
          <View style={{ paddingHorizontal: 24, marginTop: 10 }}>
            <Text style={styles.collectionTagline}>{activeCollectionData.tagline}</Text>
          </View>
        )}
      </SafeAreaView>

      {loading ? (
        <View style={styles.loadingWrap}>
          <ActivityIndicator color={Colors.accent} />
        </View>
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(i) => i.id}
          numColumns={2}
          contentContainerStyle={{
            paddingHorizontal: 16,
            paddingTop: 12,
            paddingBottom: insets.bottom + 100,
          }}
          columnWrapperStyle={{ justifyContent: "space-between", marginBottom: 14 }}
          renderItem={renderItem}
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
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    marginRight: 6,
  },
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
  itemName: {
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
  premiumPill: {
    position: "absolute",
    top: 10,
    left: 10,
    paddingHorizontal: 6,
    paddingVertical: 3,
    backgroundColor: "rgba(196,162,101,0.18)",
    borderWidth: 1,
    borderColor: "rgba(196,162,101,0.5)",
  },
  premiumTxt: {
    color: Colors.accent,
    fontSize: 8,
    fontFamily: Fonts.bodySemibold,
    letterSpacing: 1.4,
  },
  loadingWrap: { flex: 1, alignItems: "center", justifyContent: "center" },
  collectionPill: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    minWidth: 180,
  },
  collectionPillActive: {
    borderColor: Colors.accent,
    backgroundColor: "rgba(196,162,101,0.08)",
  },
  collectionName: {
    color: Colors.textPrimary,
    fontFamily: Fonts.display,
    fontSize: 14,
  },
  collectionSubtitle: {
    color: Colors.textMuted,
    fontFamily: Fonts.body,
    fontSize: 10,
    marginTop: 3,
    letterSpacing: 0.4,
  },
  collectionTagline: {
    color: Colors.textSecondary,
    fontFamily: Fonts.body,
    fontStyle: "italic",
    fontSize: 12,
  },
});

function CollectionPill({
  id,
  name,
  subtitle,
  active,
  onPress,
}: {
  id: string;
  name: string;
  subtitle: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity
      onPress={onPress}
      style={[styles.collectionPill, active && styles.collectionPillActive]}
      testID={`collection-pill-${id}`}
      activeOpacity={0.85}
    >
      <Text style={[styles.collectionName, active && { color: Colors.accent }]}>{name}</Text>
      <Text style={styles.collectionSubtitle} numberOfLines={1}>
        {subtitle}
      </Text>
    </TouchableOpacity>
  );
}
