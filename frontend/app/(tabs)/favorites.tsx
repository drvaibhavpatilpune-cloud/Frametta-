import React, { useCallback, useState } from "react";
import { View, Text, StyleSheet, FlatList, TouchableOpacity, ActivityIndicator } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import FramedPhoto from "@/src/components/FramedPhoto";
import { Colors, Fonts } from "@/src/lib/theme";
import { api, type FrameOption } from "@/src/lib/api";

export default function FavoritesScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [loading, setLoading] = useState(true);
  const [favFrames, setFavFrames] = useState<FrameOption[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [framesResp, favResp] = await Promise.all([api.getFrames(), api.getFavorites()]);
      const favSet = new Set(favResp.favorites ?? []);
      setFavFrames((framesResp.frames ?? []).filter((f) => favSet.has(f.id)));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const removeFav = async (id: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setFavFrames((prev) => prev.filter((f) => f.id !== id));
    try {
      await api.toggleFavorite(id);
    } catch {}
  };

  return (
    <View style={styles.root} testID="favorites-screen">
      <SafeAreaView edges={["top"]}>
        <View style={styles.header}>
          <Text style={styles.label}>YOUR SELECTIONS</Text>
          <Text style={styles.title}>Saved Frames</Text>
        </View>
      </SafeAreaView>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={Colors.accent} />
        </View>
      ) : favFrames.length === 0 ? (
        <View style={styles.center} testID="favorites-empty">
          <Ionicons name="heart-outline" size={32} color={Colors.textMuted} />
          <Text style={styles.emptyTitle}>No favorites yet</Text>
          <Text style={styles.emptySub}>Tap the heart icon on any frame to save it here.</Text>
        </View>
      ) : (
        <FlatList
          data={favFrames}
          keyExtractor={(i) => i.id}
          numColumns={2}
          contentContainerStyle={{
            paddingHorizontal: 16,
            paddingTop: 12,
            paddingBottom: insets.bottom + 100,
          }}
          columnWrapperStyle={{ justifyContent: "space-between", marginBottom: 14 }}
          renderItem={({ item }) => (
            <View style={styles.gridItem}>
              <TouchableOpacity
                onPress={() => router.push({ pathname: "/editor", params: { frameId: item.id } })}
                activeOpacity={0.85}
                testID={`fav-item-${item.id}`}
              >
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
                <Text style={styles.itemName} numberOfLines={1}>
                  {item.name}
                </Text>
                <Text style={styles.itemCat}>{item.category.toUpperCase()}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => removeFav(item.id)}
                style={styles.heartBtn}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                testID={`fav-remove-${item.id}`}
              >
                <Ionicons name="heart" size={16} color={Colors.accent} />
              </TouchableOpacity>
            </View>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },
  header: { paddingHorizontal: 24, paddingTop: 14, paddingBottom: 16 },
  label: {
    color: Colors.accent,
    fontFamily: Fonts.bodyMedium,
    fontSize: 10,
    letterSpacing: 3,
    marginBottom: 6,
  },
  title: { color: Colors.textPrimary, fontFamily: Fonts.display, fontSize: 32 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 32, gap: 8 },
  emptyTitle: {
    color: Colors.textPrimary,
    fontFamily: Fonts.display,
    fontSize: 20,
    marginTop: 8,
  },
  emptySub: {
    color: Colors.textMuted,
    fontFamily: Fonts.body,
    fontSize: 13,
    textAlign: "center",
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
  itemName: {
    color: Colors.textPrimary,
    fontFamily: Fonts.bodyMedium,
    fontSize: 13,
    marginTop: 10,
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
});
