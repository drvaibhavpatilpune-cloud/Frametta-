/**
 * /wall-upload — DEPRECATED redirect shim.
 *
 * The legacy wall-upload modal was the root of the June 2026 P0
 * launch-blocker (modal stacked on top of /wall-canvas on real iOS
 * Expo Go, with the wall photo bleeding into FramedPhoto). All wall
 * intake now flows through the unified /wall-flow screen, which
 * supports `mode=start | artwork | wall`.
 *
 * This file is kept ONLY so existing in-app navigation (e.g. cached
 * deep links, legacy hydration paths) still resolves cleanly. It
 * renders nothing visible and immediately replaces itself with the
 * unified /wall-flow route. On iOS Expo Go (our launch target) deep
 * links arrive with the Root Layout already mounted; in-app navs
 * obviously have the navigator ready. On RAW WEB deep-link entries
 * (first navigation of a session being /wall-upload itself) the
 * navigator may not yet be ready when the first useEffect fires —
 * expo-router logs a benign DEV-mode warning in that case. Either
 * way the screen never shows the old wall-upload UI.
 */
import React, { useEffect } from "react";
import { View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";

export default function WallUploadRedirect() {
  const router = useRouter();
  const params = useLocalSearchParams<{ returnTo?: string }>();

  useEffect(() => {
    const returnTo = String(params.returnTo ?? "");
    if (returnTo === "/wall-canvas") {
      router.replace({
        pathname: "/wall-flow",
        params: { mode: "wall" },
      } as any);
      return;
    }
    router.replace("/wall-flow" as any);
  }, [router, params.returnTo]);

  return <View style={{ flex: 1, backgroundColor: "#0A0A0A" }} />;
}
