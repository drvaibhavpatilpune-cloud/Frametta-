import React, { useCallback, useState } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Alert } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect } from "expo-router";
import { Colors, Fonts } from "@/src/lib/theme";
import { api, getDeviceId } from "@/src/lib/api";

export default function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const [deviceId, setDeviceId] = useState("");
  const [projCount, setProjCount] = useState(0);
  const [favCount, setFavCount] = useState(0);

  useFocusEffect(
    useCallback(() => {
      (async () => {
        const id = await getDeviceId();
        setDeviceId(id);
        try {
          const p = await api.listProjects();
          setProjCount(p.projects?.length ?? 0);
          const f = await api.getFavorites();
          setFavCount(f.favorites?.length ?? 0);
        } catch {}
      })();
    }, []),
  );

  const showAbout = () => {
    Alert.alert(
      "FrameCraft",
      "A calm framing studio in your pocket.\n\nv1.0 — gallery-inspired, artwork-first.",
    );
  };

  return (
    <View style={styles.root} testID="settings-screen">
      <SafeAreaView edges={["top"]} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 100 }}>
          <View style={styles.header}>
            <Text style={styles.label}>STUDIO</Text>
            <Text style={styles.title}>Settings</Text>
          </View>

          <View style={styles.statsRow}>
            <View style={styles.statCard}>
              <Text style={styles.statValue}>{projCount}</Text>
              <Text style={styles.statLabel}>FRAMED WORKS</Text>
            </View>
            <View style={styles.statCard}>
              <Text style={styles.statValue}>{favCount}</Text>
              <Text style={styles.statLabel}>SAVED FRAMES</Text>
            </View>
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionLabel}>PREFERENCES</Text>
            <Row icon="sunny-outline" label="Appearance" value="Soft Gallery" />
            <Row icon="resize-outline" label="Default Units" value="Inches" />
            <Row icon="cloud-outline" label="Offline Mode" value="On" />
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionLabel}>SUPPORT</Text>
            <TouchableOpacity style={styles.row} onPress={showAbout} testID="settings-about">
              <Ionicons name="information-circle-outline" size={18} color={Colors.textSecondary} />
              <Text style={styles.rowLabel}>About FrameCraft</Text>
              <Ionicons name="chevron-forward" size={16} color={Colors.textMuted} />
            </TouchableOpacity>
            <View style={styles.row}>
              <Ionicons name="finger-print-outline" size={18} color={Colors.textSecondary} />
              <Text style={styles.rowLabel}>Device ID</Text>
              <Text style={styles.rowValue} numberOfLines={1}>
                {deviceId.slice(0, 8)}…
              </Text>
            </View>
          </View>

          <View style={styles.footer}>
            <Text style={styles.footerTxt}>FRAMECRAFT · v1.0</Text>
            <Text style={styles.footerSub}>The art of framing, elevated.</Text>
          </View>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

function Row({ icon, label, value }: { icon: any; label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Ionicons name={icon} size={18} color={Colors.textSecondary} />
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue}>{value}</Text>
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
  statsRow: { flexDirection: "row", gap: 12, paddingHorizontal: 24, marginTop: 8 },
  statCard: {
    flex: 1,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 18,
  },
  statValue: { color: Colors.accent, fontFamily: Fonts.display, fontSize: 30 },
  statLabel: {
    color: Colors.textMuted,
    fontFamily: Fonts.bodyMedium,
    fontSize: 9,
    letterSpacing: 1.8,
    marginTop: 4,
  },
  section: { marginTop: 30, paddingHorizontal: 24 },
  sectionLabel: {
    color: Colors.textMuted,
    fontFamily: Fonts.bodyMedium,
    fontSize: 10,
    letterSpacing: 2.2,
    marginBottom: 10,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  rowLabel: { color: Colors.textPrimary, fontFamily: Fonts.body, fontSize: 14, flex: 1 },
  rowValue: { color: Colors.textSecondary, fontFamily: Fonts.body, fontSize: 12 },
  footer: { padding: 40, alignItems: "center" },
  footerTxt: {
    color: Colors.textMuted,
    fontFamily: Fonts.bodySemibold,
    letterSpacing: 3,
    fontSize: 10,
  },
  footerSub: {
    color: Colors.textMuted,
    fontFamily: Fonts.body,
    fontStyle: "italic",
    fontSize: 11,
    marginTop: 6,
  },
});
