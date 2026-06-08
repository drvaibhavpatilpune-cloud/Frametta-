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
          <Stack.Screen
            name="wall-preview"
            options={{ presentation: "modal", animation: "slide_from_bottom" }}
          />
          {/* /wall-upload is a deprecated redirect shim — render it
              as a plain pushed screen so it never stacks a modal on
              top of /wall-canvas. P0 launch-blocker root cause was
              this screen being modal-presented and bleeding through. */}
          <Stack.Screen
            name="wall-upload"
            options={{ animation: "none" }}
          />
          {/* wall-flow + wall-canvas are PUSHED screens (NOT modal).
              P0 launch-blocker fix (June 2025): when both were
              registered as modal presentations, router.replace
              between them stacked the second modal on top of the
              first on iOS — the user saw Step 2's UI bleeding
              through behind the canvas, with the wall image
              appearing inside the frame because two ExpoImage
              layers were rendering simultaneously. Plain push
              presentation lets Stack manage them as a normal
              sequence: only one screen is rendered at a time. */}
          <Stack.Screen
            name="wall-flow"
            options={{ animation: "slide_from_right" }}
          />
          <Stack.Screen
            name="wall-canvas"
            options={{ animation: "fade" }}
          />
        </Stack>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
