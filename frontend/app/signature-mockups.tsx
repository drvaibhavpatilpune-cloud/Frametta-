/**
 * /app/frontend/app/signature-mockups.tsx
 *
 * BACKWARDS-COMPAT REDIRECT.
 *
 * The standalone "Signature Mockups" surface was retired and folded
 * into the unified Presentation Hub as the "Visualize in Room" mode.
 * Users never see the words "Signature Mockups" any more — the term
 * survives only in the backend engineering name + this redirect.
 *
 * This file forwards anyone arriving at /signature-mockups (deep links,
 * old shortcuts, in-flight share-target stubs, analytics back-buttons)
 * to /presentation-hub?mode=visualize-room with the same `template`
 * query param preserved.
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
    router.replace((`/presentation-hub?mode=visualize-room${query}`) as any);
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
