import React, { useEffect, useRef, useState } from "react";
import { View, Text, StyleSheet, ActivityIndicator, Animated, Easing } from "react-native";

import { Fonts } from "@/src/lib/theme";
import type { ExportPreset } from "@/src/lib/exportPresets";

/**
 * BusyOverlay — Phase F2 cinematic fade for the export busy state.
 *
 * Replaces an abrupt-snap `{cond && <View/>}` pattern with a graceful
 * 240ms fade-in + 320ms fade-out using Animated.Value. Keeps the
 * overlay mounted briefly during the fade-out so the user sees the
 * indicator gently dissolve rather than vanish.
 *
 * The asymmetric timing (slightly slower fade-out than fade-in) is the
 * same rhythm Apple Photos uses for its "Saving…" overlay — the
 * vanishing motion feels deliberate, the appearance feels responsive.
 *
 * Extracted from /app/frontend/app/export.tsx during the export.tsx
 * modular cleanup. Pure architecture move — byte-identical behaviour.
 */
export default function BusyOverlay({
  visible,
  preset,
}: {
  visible: boolean;
  preset: ExportPreset;
}) {
  const fade = useRef(new Animated.Value(0)).current;
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    if (visible) {
      setMounted(true);
      Animated.timing(fade, {
        toValue: 1,
        duration: 240,
        easing: Easing.bezier(0.22, 1, 0.36, 1),
        useNativeDriver: true,
      }).start();
    } else if (mounted) {
      Animated.timing(fade, {
        toValue: 0,
        duration: 320,
        easing: Easing.bezier(0.22, 1, 0.36, 1),
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) setMounted(false);
      });
    }
  }, [visible, fade, mounted]);

  if (!mounted) return null;
  return (
    <Animated.View
      pointerEvents={visible ? "auto" : "none"}
      style={[
        styles.busyOverlay,
        {
          backgroundColor:
            preset.tone === "dark" ? "rgba(28,28,26,0.65)" : "rgba(244,239,230,0.55)",
          opacity: fade,
        },
      ]}
    >
      <View
        style={[
          styles.busyPill,
          { backgroundColor: preset.chromeBg, borderColor: preset.ink.border },
        ]}
      >
        <ActivityIndicator color={preset.ink.primary} size="small" />
        <Text style={[styles.busyTxt, { color: preset.ink.primary }]}>
          PREPARING HI-RES EXPORT
        </Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  busyOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
  },
  busyPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderWidth: 1,
  },
  busyTxt: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 11,
    letterSpacing: 1.8,
  },
});
