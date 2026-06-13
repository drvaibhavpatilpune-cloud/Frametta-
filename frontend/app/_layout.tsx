import React, { useEffect, useState } from "react";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useFonts as usePlayfair, PlayfairDisplay_500Medium, PlayfairDisplay_700Bold } from "@expo-google-fonts/playfair-display";
import { useFonts as useOutfit, Outfit_400Regular, Outfit_500Medium, Outfit_600SemiBold } from "@expo-google-fonts/outfit";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { Colors } from "@/src/lib/theme";
import { getDeviceId } from "@/src/lib/api";
import { clearLegacyPlacardMetadata } from "@/src/lib/placardMetadata";
import { hydrateRendererMode } from "@/src/lib/rendererMode";

export default function RootLayout() {
  // Kick off font loading but don't block UI — fonts gracefully fallback to system fonts.
  usePlayfair({ PlayfairDisplay_500Medium, PlayfairDisplay_700Bold });
  useOutfit({ Outfit_400Regular, Outfit_500Medium, Outfit_600SemiBold });

  useEffect(() => {
    // Warm up device id; ignore errors silently.
    getDeviceId().catch(() => {});
    // METADATA SCOPING FIX (June 2025) — purge any placard metadata
    // persisted by pre-fix builds. The old single-slot AsyncStorage
    // key was the root cause of cross-artwork metadata leakage; we
    // now hydrate strictly per-project from the backend record.
    // This cleanup is idempotent and safe to call on every launch.
    clearLegacyPlacardMetadata().catch(() => {});
    // Hydrate the developer renderer-mode toggle (legacy / enhanced)
    // from AsyncStorage so the user's choice persists across reloads.
    // Default until hydration completes is "enhanced".
    hydrateRendererMode().catch(() => {});
  }, []);

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: Colors.bg }}>
      <SafeAreaProvider>
        <StatusBar style="light" />
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: Colors.bg },
            animation: "fade",
          }}
        >
          <Stack.Screen name="(tabs)" />
          <Stack.Screen
            name="editor"
            options={{ presentation: "modal", animation: "slide_from_bottom" }}
          />
          <Stack.Screen
            name="crop"
            options={{ presentation: "fullScreenModal", animation: "fade" }}
          />
          {/* PHASE 2 CLEANUP — `wall-preview`, `wall-flow`, and
              `wall-canvas` screens have been deleted. The procedural
              Try-On-Your-Wall surface they implemented was replaced
              by `/custom-studio`, which runs the same user-wall +
              4-corner-tap flow through the verified Skia engine.
              The new screens (`/template-canvas`, `/templates`,
              `/custom-studio`) are picked up automatically by the
              file-based router; no Stack.Screen entries needed
              unless we want non-default presentation. */}
        </Stack>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
