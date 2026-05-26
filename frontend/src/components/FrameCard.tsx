import React from "react";
import { View, Text, StyleSheet, TouchableOpacity } from "react-native";
import * as Haptics from "expo-haptics";
import { Ionicons } from "@expo/vector-icons";
import FramedPhoto from "./FramedPhoto";
import { Colors, Fonts } from "@/src/lib/theme";
import type { FrameOption } from "@/src/lib/api";
import { materialDisplayName } from "@/src/lib/material";

type Props = {
  frame: FrameOption;
  selected?: boolean;
  favorited?: boolean;
  onPress: () => void;
  onFavorite?: () => void;
  size?: number;
};

export default function FrameCard({
  frame,
  selected,
  favorited,
  onPress,
  onFavorite,
  size = 84,
}: Props) {
  const handlePress = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    onPress();
  };
  const handleFav = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    onFavorite?.();
  };

  return (
    <TouchableOpacity
      activeOpacity={0.85}
      onPress={handlePress}
      style={[styles.wrap, selected && styles.wrapSelected]}
      testID={`frame-card-${frame.id}`}
    >
      <View style={styles.preview}>
        <FramedPhoto
          photoUri={null}
          frame={frame}
          containerWidth={size}
          aspect={1}
          showShadow={false}
          showGlassReflection={false}
        />
      </View>
      <View style={styles.meta}>
        <Text style={styles.name} numberOfLines={1}>
          {(frame as any).archetype ?? frame.name}
        </Text>
        <Text style={styles.cat} numberOfLines={1}>
          {materialDisplayName((frame as any).material) ?? frame.category.toUpperCase()}
        </Text>
      </View>
      {onFavorite && (
        <TouchableOpacity
          onPress={handleFav}
          style={styles.favBtn}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          testID={`frame-fav-${frame.id}`}
        >
          <Ionicons
            name={favorited ? "heart" : "heart-outline"}
            size={14}
            color={favorited ? Colors.accent : Colors.textSecondary}
          />
        </TouchableOpacity>
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  wrap: {
    width: 116,
    padding: 10,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    marginRight: 10,
    position: "relative",
  },
  wrapSelected: {
    borderColor: Colors.accent,
  },
  preview: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 6,
  },
  meta: {
    marginTop: 8,
  },
  name: {
    color: Colors.textPrimary,
    fontFamily: Fonts.bodyMedium,
    fontSize: 12,
  },
  cat: {
    color: Colors.textMuted,
    fontFamily: Fonts.body,
    fontSize: 9,
    letterSpacing: 1.4,
    marginTop: 2,
  },
  favBtn: {
    position: "absolute",
    top: 6,
    right: 6,
    width: 22,
    height: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.45)",
  },
});
