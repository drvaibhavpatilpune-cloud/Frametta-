/**
 * TEMPORARY brand preview route. Will be removed after the user
 * approves the icon + splash designs. Renders the four generated
 * brand assets so the screenshot tool can capture them for review.
 */
import React from "react";
import { View, Text, StyleSheet, Image, ScrollView } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export default function BrandPreview() {
  return (
    <SafeAreaView style={styles.root}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={styles.title}>FrameLab — Brand Asset Preview</Text>

        <Text style={styles.label}>iOS App Icon  (icon.png · 1024×1024)</Text>
        <View style={[styles.tile, styles.iosTile]}>
          <Image
            source={require("@/assets/images/icon.png")}
            style={styles.iconImg}
            resizeMode="contain"
          />
        </View>

        <Text style={styles.label}>Android Adaptive Foreground  (adaptive-icon.png · 1024×1024)</Text>
        <View style={[styles.tile, styles.androidTile]}>
          <Image
            source={require("@/assets/images/adaptive-icon.png")}
            style={styles.iconImg}
            resizeMode="contain"
          />
        </View>
        <Text style={styles.caption}>
          Foreground only — Android applies a circular/rounded mask + parallax.
          Shown here on the same black ground that&apos;s set in adaptiveIcon.backgroundColor.
        </Text>

        <Text style={styles.label}>Splash Icon  (splash-icon.png · 512×512)</Text>
        <View style={[styles.tile, styles.splashTile]}>
          <Image
            source={require("@/assets/images/splash-icon.png")}
            style={styles.iconImg}
            resizeMode="contain"
          />
        </View>
        <Text style={styles.caption}>
          Transparent ground; expo-splash-screen provides backgroundColor.
        </Text>

        <Text style={styles.label}>Wordmark Splash  (splash-image.png · 1024×634, alt)</Text>
        <View style={styles.wideTile}>
          <Image
            source={require("@/assets/images/splash-image.png")}
            style={styles.wideImg}
            resizeMode="contain"
          />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#F8F4ED" },
  scroll: { padding: 20, alignItems: "center", gap: 14 },
  title: {
    fontSize: 20,
    color: "#1A1A1A",
    marginBottom: 12,
    fontWeight: "600",
    letterSpacing: 1.4,
  },
  label: {
    color: "#6E665C",
    fontSize: 11,
    letterSpacing: 1.8,
    fontWeight: "600",
    marginTop: 18,
  },
  tile: {
    width: 220,
    height: 220,
    borderRadius: 44,  // iOS-ish corner radius for preview
    overflow: "hidden",
    backgroundColor: "#0A0A0A",
    alignItems: "center",
    justifyContent: "center",
  },
  iosTile: { borderRadius: 44 },
  androidTile: { borderRadius: 110 },  // Android circular mask preview
  splashTile: {
    width: 320,
    height: 320,
    borderRadius: 8,
    backgroundColor: "#000000",
    alignItems: "center",
    justifyContent: "center",
  },
  iconImg: { width: "100%", height: "100%" },
  caption: {
    color: "#A8A395",
    fontSize: 11,
    fontStyle: "italic",
    textAlign: "center",
    maxWidth: 320,
  },
  wideTile: {
    width: 360,
    height: 220,
    backgroundColor: "#0A0A0A",
    alignItems: "center",
    justifyContent: "center",
  },
  wideImg: { width: "100%", height: "100%" },
});
