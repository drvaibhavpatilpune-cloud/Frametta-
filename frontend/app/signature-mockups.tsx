/**
 * /app/frontend/app/signature-mockups.tsx
 *
 * BACKWARDS-COMPAT REDIRECT.
 *
 * The standalone "Signature Mockups" surface was retired and folded
 * into the unified Presentation Hub. Users never see the words
 * "Signature Mockups" any more — the term survives only in the
 * backend engineering name + this redirect.
 *
 * POST-PHASE D update (June 2025): the previous redirect target was
 * `?mode=visualize-room`. That mode is now `comingSoon: true` and
 * filtered out of the hub at launch. Redirect now lands on the new
 * launch default, `?mode=frame-only`, so legacy deep links resolve
 * to a real, visible mode instead of bouncing into the empty
 * "ON THE WAY" surface. The `template` query param is preserved
 * for forward-compat (no current mode consumes it, but harmless).
 */
import React, { useEffect } from "react";
import { View, ActivityIndicator, StyleSheet } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Colors } from "@/src/lib/theme";

export default function SignatureMockupsRedirect() {
  const router = useRouter();
  const params = useLocalSearchParams<{ template?: string }>();

  useEffect(() => {
    const t = params?.template;
    const query = t ? `&template=${encodeURIComponent(String(t))}` : "";
    // Use replace so the back button doesn't bounce the user
    // through this redirect screen.
    router.replace((`/presentation-hub?mode=frame-only${query}`) as any);
  }, [router, params?.template]);

  return (
    <View style={styles.root} testID="signature-mockups-redirect">
      <ActivityIndicator color={Colors.accent} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.bg,
  },
});
