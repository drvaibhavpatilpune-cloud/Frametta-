/**
 * Home tab — auto-redirect to Mockup Studio catalog.
 *
 * ARCHITECTURAL CONSOLIDATION 2026-07-09-i.
 * The multi-card CTA layout (Mockup Studio / Custom Studio / AI
 * Interior Designer) has been retired. The app now streamlines
 * around Mockup Studio as its sole commercial feature, so the
 * home tab silently forwards the user to `/templates` — the
 * Mockup Studio catalog — on mount. First-tap experience is now:
 *   launch → templates → studio, in ≤ 2 taps end-to-end.
 *
 * Design intent:
 *   • `router.replace` (not `push`) so the redirect does NOT push
 *     an entry onto the router stack. Users tapping "Studio" in the
 *     bottom tab bar go straight to /templates without a back-arrow
 *     appearing on the catalog screen.
 *   • Warm plaster splash (matches the Skia canvas fallback
 *     backdrop) so the momentary transition reads as an intentional
 *     gallery loading beat, not a blank flash.
 *   • Focus-effect based redirect so re-entering the "Studio" tab
 *     from another tab always re-routes to /templates even if the
 *     component was memoized.
 */
import React, { useCallback } from "react";
import { View, ActivityIndicator, StyleSheet } from "react-native";
import { useRouter, useFocusEffect } from "expo-router";

const HOME_REDIRECT_TARGET = "/templates" as const;

export default function StudioHomeRedirect(): React.ReactElement {
  const router = useRouter();

  useFocusEffect(
    useCallback(() => {
      // `replace` so the redirect isn't stackable — the user cannot
      // "back" into an empty home. Runs on every focus, which
      // covers cold boot AND tab re-selection.
      router.replace(HOME_REDIRECT_TARGET);
    }, [router]),
  );

  return (
    <View style={styles.splash} testID="studio-home-redirect">
      <ActivityIndicator size="small" color="#7A6E56" />
    </View>
  );
}

const styles = StyleSheet.create({
  splash: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    // Warm plaster tone — matches the SkiaTemplateCanvas fallback
    // (#EEE7D6 → #E4DBC9) so the momentary redirect never flashes
    // an empty dark void or a bright white blank.
    backgroundColor: "#EEE7D6",
  },
});
