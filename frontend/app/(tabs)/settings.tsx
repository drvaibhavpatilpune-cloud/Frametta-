import React, { useCallback, useState } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Alert } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import { Fonts, Gallery } from "@/src/lib/theme";
import { api, getDeviceId } from "@/src/lib/api";
import {
  useRendererMode,
  setRendererMode,
  type RendererMode,
} from "@/src/lib/rendererMode";

/**
 * Settings — Studio prefs + stats.
 *
 * Visual system: Gallery dark palette (post-Option-A pass, June
 * 2025). Stat cards and rows sit on `bgElev` so any dark icons
 * keep contrast against the gallery wall. Row dividers use the
 * shared warm-white hairline so the section feels editorial,
 * not utilitarian.
 *
 * NOTE — the "Appearance: Soft Gallery" row was a label-only stub
 * predating the dark theme. It now reads "Gallery Dark" to match
 * the live system (display-only — no setting is toggled here).
 */
export default function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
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
      "FrameLab",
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
            <Row icon="moon-outline" label="Appearance" value="Gallery Dark" />
            <Row icon="resize-outline" label="Default Units" value="Inches" />
            <Row icon="cloud-outline" label="Offline Mode" value="On" />
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionLabel}>DEVELOPER</Text>
            <RendererToggleRow />
            <TouchableOpacity
              style={styles.row}
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                router.push("/dev/realism-compare" as any);
              }}
              testID="settings-open-realism-compare"
            >
              <Ionicons name="albums-outline" size={18} color={Gallery.inkSoft} />
              <Text style={styles.rowLabel}>Side-by-Side Comparison</Text>
              <Ionicons name="chevron-forward" size={16} color={Gallery.inkMuted} />
            </TouchableOpacity>
            <Text style={styles.devNote}>
              Pass 1–3 realism evaluation. Toggle to compare the legacy
              flat renderer against the June 2026 rebate + shadow + mat
              bevel pass. This row will be removed after approval.
            </Text>
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionLabel}>SUPPORT</Text>
            <TouchableOpacity style={styles.row} onPress={showAbout} testID="settings-about">
              <Ionicons name="information-circle-outline" size={18} color={Gallery.inkSoft} />
              <Text style={styles.rowLabel}>About FrameLab</Text>
              <Ionicons name="chevron-forward" size={16} color={Gallery.inkMuted} />
            </TouchableOpacity>
            <View style={styles.row}>
              <Ionicons name="finger-print-outline" size={18} color={Gallery.inkSoft} />
              <Text style={styles.rowLabel}>Device ID</Text>
              <Text style={styles.rowValue} numberOfLines={1}>
                {deviceId.slice(0, 8)}…
              </Text>
            </View>
          </View>

          <View style={styles.footer}>
            <Text style={styles.footerTxt}>FRAMELAB · v1.0</Text>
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
      <Ionicons name={icon} size={18} color={Gallery.inkSoft} />
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue}>{value}</Text>
    </View>
  );
}

/**
 * RendererToggleRow — Pass 1–3 evaluation toggle. Lets the reviewer
 * flip between the byte-identical legacy renderer and the June 2026
 * realism pass (rebate walls + directional shadows + mat bevel) on
 * the fly. Removable once the realism pass is approved. The actual
 * mode is owned by /src/lib/rendererMode (AsyncStorage-persisted).
 */
function RendererToggleRow() {
  const mode = useRendererMode();
  const set = (m: RendererMode) => {
    if (m === mode) return;
    Haptics.selectionAsync().catch(() => {});
    setRendererMode(m).catch(() => {});
  };
  return (
    <View style={styles.toggleRow}>
      <Ionicons name="layers-outline" size={18} color={Gallery.inkSoft} />
      <Text style={styles.rowLabel}>Frame Renderer</Text>
      <View style={styles.segmented}>
        <TouchableOpacity
          onPress={() => set("legacy")}
          style={[
            styles.segment,
            mode === "legacy" && styles.segmentActive,
          ]}
          testID="renderer-toggle-legacy"
        >
          <Text
            style={[
              styles.segmentTxt,
              mode === "legacy" && styles.segmentTxtActive,
            ]}
          >
            LEGACY
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => set("enhanced")}
          style={[
            styles.segment,
            mode === "enhanced" && styles.segmentActive,
          ]}
          testID="renderer-toggle-enhanced"
        >
          <Text
            style={[
              styles.segmentTxt,
              mode === "enhanced" && styles.segmentTxtActive,
            ]}
          >
            ENHANCED
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Gallery.bg },
  header: { paddingHorizontal: 24, paddingTop: 14, paddingBottom: 16 },
  label: {
    color: Gallery.gold,
    fontFamily: Fonts.bodyMedium,
    fontSize: 10,
    letterSpacing: 3,
    marginBottom: 6,
  },
  title: { color: Gallery.ink, fontFamily: Fonts.display, fontSize: 32 },
  statsRow: { flexDirection: "row", gap: 12, paddingHorizontal: 24, marginTop: 8 },
  statCard: {
    flex: 1,
    backgroundColor: Gallery.bgElev,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Gallery.borderHairline,
    padding: 18,
  },
  statValue: { color: Gallery.gold, fontFamily: Fonts.display, fontSize: 30 },
  statLabel: {
    color: Gallery.inkMuted,
    fontFamily: Fonts.bodyMedium,
    fontSize: 9,
    letterSpacing: 1.8,
    marginTop: 4,
  },
  section: { marginTop: 30, paddingHorizontal: 24 },
  sectionLabel: {
    color: Gallery.gold,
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
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Gallery.borderHairline,
  },
  rowLabel: { color: Gallery.ink, fontFamily: Fonts.body, fontSize: 14, flex: 1 },
  rowValue: { color: Gallery.inkSoft, fontFamily: Fonts.body, fontSize: 12 },
  toggleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Gallery.borderHairline,
  },
  segmented: {
    flexDirection: "row",
    backgroundColor: Gallery.bgElev,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Gallery.borderHairline,
    overflow: "hidden",
  },
  segment: {
    paddingVertical: 7,
    paddingHorizontal: 12,
    backgroundColor: "transparent",
  },
  segmentActive: { backgroundColor: Gallery.gold },
  segmentTxt: {
    color: Gallery.inkSoft,
    fontFamily: Fonts.bodySemibold,
    fontSize: 10,
    letterSpacing: 1.8,
  },
  segmentTxtActive: { color: "#0A0A0A" },
  devNote: {
    color: Gallery.inkMuted,
    fontFamily: Fonts.body,
    fontStyle: "italic",
    fontSize: 11,
    lineHeight: 16,
    marginTop: 10,
  },
  footer: { padding: 40, alignItems: "center" },
  footerTxt: {
    color: Gallery.inkMuted,
    fontFamily: Fonts.bodySemibold,
    letterSpacing: 3,
    fontSize: 10,
  },
  footerSub: {
    color: Gallery.inkMuted,
    fontFamily: Fonts.body,
    fontStyle: "italic",
    fontSize: 11,
    marginTop: 6,
  },
});
