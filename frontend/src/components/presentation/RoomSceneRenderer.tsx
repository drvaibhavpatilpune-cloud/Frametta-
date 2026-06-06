/**
 * RoomSceneRenderer — Presentation Hub mode renderer for
 * `engine: "room-scene"` (the v1 "Visualize in Room" mode).
 *
 * Powers the unified hub experience that replaced the old standalone
 * "Signature Mockups" route. The backend pipeline is unchanged — we
 * continue to call /api/signature-mockups/render. The internal name
 * "Signature Mockups" survives only as the engineering label; users
 * never see it.
 *
 * UX contract:
 *   • Auto-renders the first available template on mount.
 *   • Tapping a sub-option chip kicks off a new render and keeps the
 *     hero canvas locked while the next composite arrives (avoids the
 *     "blank flash" that mid-tier mockup tools have).
 *   • Pro templates open the PaywallSheet; on unlock the pending
 *     template renders without an extra tap.
 *   • Share writes a PNG to the cache and routes through the native
 *     share sheet (or web download anchor).
 *
 * This file owns NO new types — it consumes shapes already exported
 * by `lib/api`.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Image as RNImage,
  Platform,
  Dimensions,
  Alert,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";

import { Colors, Fonts, Spacing } from "@/src/lib/theme";
import { api, type SignatureTemplate, type SignatureRenderResponse } from "@/src/lib/api";
import { exportBus } from "@/src/lib/exportBus";
import { useProStatus } from "@/src/lib/proEntitlement";
import PaywallSheet from "@/src/components/paywall/PaywallSheet";
import PinchableStage from "@/src/components/presentation/PinchableStage";
import {
  fingerprintPhotoUri,
  getCachedComposite,
  setCachedComposite,
  getRoomCompositeCacheStats,
} from "@/src/lib/roomCompositeCache";

const WINDOW_W = Dimensions.get("window").width;
const HERO_W = Math.min(WINDOW_W - 32, 560);
// Unified hub hero ratio (locked 2026-06-06). Both engine renderers
// share the same hero footprint so the Hub feels like one product
// across Visualize-in-Room ↔ Frame Only ↔ Museum ↔ Collector.
const HERO_RATIO = 1.20;
const HERO_H = Math.round(HERO_W * HERO_RATIO);

async function uriToBase64(uri: string): Promise<string> {
  if (uri.startsWith("data:image")) {
    const idx = uri.indexOf("base64,");
    return idx >= 0 ? uri.slice(idx + 7) : uri;
  }
  if (Platform.OS === "web") {
    const res = await fetch(uri);
    const blob = await res.blob();
    return await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onerror = () => reject(r.error);
      r.onload = () => {
        const s = String(r.result || "");
        const idx = s.indexOf("base64,");
        resolve(idx >= 0 ? s.slice(idx + 7) : "");
      };
      r.readAsDataURL(blob);
    });
  }
  return FileSystem.readAsStringAsync(uri, {
    encoding: FileSystem.EncodingType.Base64,
  });
}

const isApproxSquare = (a: number) => a > 0.95 && a < 1.05;

function frameThicknessFracFor(defaultWidth: number | undefined): number {
  if (!defaultWidth || defaultWidth <= 0) return 0.045;
  if (defaultWidth <= 18) return 0.028;
  if (defaultWidth <= 28) return 0.045;
  if (defaultWidth <= 40) return 0.06;
  return 0.075;
}

export type RoomSceneRendererProps = {
  /** Sub-option (= signature template id) requested by the hub URL or
   *  the chip strip below. If `undefined`, auto-pick the first free. */
  selectedTemplateId?: string;
  onTemplateChange?: (id: string) => void;
};

export default function RoomSceneRenderer({
  selectedTemplateId,
  onTemplateChange,
}: RoomSceneRendererProps) {
  const { isPro } = useProStatus();
  const snapshot = exportBus.read();

  const [templates, setTemplates] = useState<SignatureTemplate[]>([]);
  const [loadingCatalogue, setLoadingCatalogue] = useState(true);
  const [composite, setComposite] = useState<SignatureRenderResponse | null>(null);
  const [activeId, setActiveId] = useState<string | null>(selectedTemplateId ?? null);
  const [rendering, setRendering] = useState(false);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);

  const [paywallVisible, setPaywallVisible] = useState(false);
  const [pendingTemplateId, setPendingTemplateId] = useState<string | null>(null);

  const requestId = useRef(0);
  // PERFORMANCE (R1, 2026-06): memoize the photo's base64 so we
  // don't re-encode it on every template switch. Each encode is
  // 200-500ms on a phone for a typical user photo; caching makes
  // chip-strip navigation feel instant after the first encode.
  const photoBase64Ref = useRef<{ uri: string; b64: string } | null>(null);
  const photoFp = useMemo(
    () => fingerprintPhotoUri(snapshot?.photoUri || ""),
    [snapshot?.photoUri],
  );

  // ── Catalogue ──────────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { templates } = await api.getSignatureTemplates();
        if (!cancelled) setTemplates(templates);
      } catch (e: any) {
        if (!cancelled) setRenderError(e?.message || "Couldn't load room templates.");
      } finally {
        if (!cancelled) setLoadingCatalogue(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const renderTemplate = useCallback(
    async (tpl: SignatureTemplate) => {
      if (!snapshot) {
        setRenderError("No artwork found. Return to the editor.");
        return;
      }
      const myReq = ++requestId.current;
      setActiveId(tpl.id);
      onTemplateChange?.(tpl.id);
      Haptics.selectionAsync().catch(() => {});

      const isSquare = isApproxSquare(snapshot.photoAspect);
      const frameThicknessFrac = frameThicknessFracFor(
        snapshot.frame.defaultWidth,
      );

      // ── R1 PERFORMANCE: CACHE HIT — instant template switch ──
      const cacheKey = {
        templateId: tpl.id,
        photoFingerprint: photoFp,
        frameColor: snapshot.frame.color,
        matColor: snapshot.matColor,
        isSquare,
        frameThicknessFrac,
      };
      const cached = getCachedComposite(cacheKey);
      if (cached) {
        // Synchronous swap — no flicker, no loading state.
        if (__DEV__) {
          const stats = getRoomCompositeCacheStats();
          console.log(
            `[RoomScene] CACHE HIT for ${tpl.id} (cache ${stats.size}/${stats.max})`,
          );
        }
        setComposite(cached);
        setRenderError(null);
        setRendering(false);
        return;
      }

      // ── CACHE MISS: render path ──
      setRendering(true);
      setRenderError(null);

      try {
        // Memoize the photo base64 across template switches so we
        // pay the encode cost ONCE per artwork (per session).
        let photo_base64 = photoBase64Ref.current?.b64;
        if (
          !photo_base64 ||
          photoBase64Ref.current?.uri !== snapshot.photoUri
        ) {
          const t0 = Date.now();
          photo_base64 = await uriToBase64(snapshot.photoUri);
          if (__DEV__) {
            console.log(
              `[RoomScene] photo encode took ${Date.now() - t0}ms`,
            );
          }
          photoBase64Ref.current = { uri: snapshot.photoUri, b64: photo_base64 };
        }

        const t0 = Date.now();
        const resp = await api.renderSignatureMockup({
          template_id: tpl.id,
          photo_base64,
          frame_color: snapshot.frame.color,
          mat_color: snapshot.matColor,
          is_square: isSquare,
          frame_thickness_frac: frameThicknessFrac,
        });
        if (myReq !== requestId.current) return;
        if (__DEV__) {
          console.log(
            `[RoomScene] backend render ${tpl.id} took ${Date.now() - t0}ms`,
          );
        }
        setCachedComposite(cacheKey, resp);
        setComposite(resp);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      } catch (e: any) {
        if (myReq !== requestId.current) return;
        setRenderError(e?.message || "Couldn't render this scene.");
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      } finally {
        if (myReq === requestId.current) setRendering(false);
      }
    },
    [snapshot, onTemplateChange, photoFp],
  );

  const onChipPress = useCallback(
    (tpl: SignatureTemplate) => {
      if (tpl.isPro && !isPro) {
        setPendingTemplateId(tpl.id);
        setPaywallVisible(true);
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        return;
      }
      void renderTemplate(tpl);
    },
    [isPro, renderTemplate],
  );

  const onPaywallUnlocked = useCallback(() => {
    const id = pendingTemplateId;
    setPendingTemplateId(null);
    if (!id) return;
    const tpl = templates.find((t) => t.id === id);
    if (tpl) void renderTemplate(tpl);
  }, [pendingTemplateId, templates, renderTemplate]);

  const onShare = useCallback(async () => {
    if (!composite || sharing) return;
    setSharing(true);
    Haptics.selectionAsync().catch(() => {});
    try {
      const stamp = Date.now();
      const stem = `framecraft-room-${activeId || "scene"}-${stamp}`;
      if (Platform.OS === "web") {
        const dataUrl = `data:image/png;base64,${composite.composite_png_base64}`;
        if (typeof document !== "undefined") {
          const a = document.createElement("a");
          a.href = dataUrl;
          a.download = `${stem}.png`;
          document.body.appendChild(a);
          a.click();
          a.remove();
        }
      } else {
        const path = `${FileSystem.cacheDirectory}${stem}.png`;
        await FileSystem.writeAsStringAsync(path, composite.composite_png_base64, {
          encoding: FileSystem.EncodingType.Base64,
        });
        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(path, {
            mimeType: "image/png",
            UTI: "public.png",
            dialogTitle: "Share Room Visualization",
          });
        }
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch (e: any) {
      Alert.alert("Couldn't share", e?.message || "Please try again.");
    } finally {
      setSharing(false);
    }
  }, [composite, sharing, activeId]);

  // Auto-pick the first free template on mount.
  const autoStartedRef = useRef(false);
  useEffect(() => {
    if (
      !autoStartedRef.current &&
      !loadingCatalogue &&
      templates.length > 0 &&
      snapshot &&
      !activeId
    ) {
      autoStartedRef.current = true;
      const preferred = selectedTemplateId
        ? templates.find((t) => t.id === selectedTemplateId)
        : undefined;
      const first = preferred ?? templates.find((t) => !t.isPro) ?? templates[0];
      if (first) void renderTemplate(first);
    }
  }, [
    loadingCatalogue,
    templates,
    snapshot,
    activeId,
    renderTemplate,
    selectedTemplateId,
  ]);

  return (
    <View style={styles.root} testID="room-scene-renderer">
      {/* MODE EYEBROW — unified hub signature (matches FramedCanvas). */}
      <Text style={styles.modeEyebrow}>VISUALIZE IN ROOM · ROOM SCENE</Text>
      {/* HERO — composite image OR loading placeholder. Wrapped in
          PinchableStage so the artwork is pinch-to-scalable. The
          inner Image renders at HERO_W × HERO_H; the wrapper
          applies transform.scale only. */}
      <View
        style={[
          styles.hero,
          { width: HERO_W, height: HERO_H },
        ]}
      >
        <PinchableStage modeId="visualize-room" style={StyleSheet.absoluteFill}>
          {composite ? (
            <RNImage
              source={{
                // Backend now ships JPEG (was PNG) for ~50× faster
                // renders. The response field name kept for API
                // back-compat — bytes are JPEG q88.
                uri: `data:image/jpeg;base64,${composite.composite_png_base64}`,
              }}
              style={{ width: HERO_W, height: HERO_H }}
              resizeMode="cover"
            />
          ) : (
            <View style={[styles.heroPlaceholder, { width: HERO_W, height: HERO_H }]}>
              <ActivityIndicator color={Colors.accent} />
              <Text style={styles.heroLabel}>RENDERING SCENE</Text>
            </View>
          )}
        </PinchableStage>
        {rendering && composite ? (
          <View style={styles.renderOverlay}>
            <ActivityIndicator color={Colors.accent} />
          </View>
        ) : null}
      </View>

      {/* SUB-OPTION CHIPS — room templates (4 today, scales to 20+). */}
      {loadingCatalogue ? null : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipRow}
        >
          {templates.map((t) => {
            const active = t.id === activeId;
            const locked = t.isPro && !isPro;
            return (
              <TouchableOpacity
                key={t.id}
                onPress={() => onChipPress(t)}
                activeOpacity={0.85}
                style={[styles.chip, active && styles.chipActive]}
                testID={`room-chip-${t.id}`}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>
                  {(t.name || t.id).toUpperCase()}
                </Text>
                {locked ? (
                  <Ionicons
                    name="lock-closed"
                    size={9}
                    color={active ? Colors.accent : Colors.textSecondary}
                  />
                ) : null}
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      )}

      {renderError ? (
        <Text style={styles.errorText} testID="room-scene-error">
          {renderError}
        </Text>
      ) : null}

      {/* SHARE — primary CTA. Save is currently identical to share on
          web/native (PNG to share sheet / download anchor). */}
      <View style={styles.actionRow}>
        <TouchableOpacity
          onPress={onShare}
          disabled={!composite || sharing}
          style={[
            styles.shareBtn,
            (!composite || sharing) && styles.shareBtnDisabled,
          ]}
          activeOpacity={0.85}
          testID="room-scene-share"
        >
          {sharing ? (
            <ActivityIndicator color="#1A1612" />
          ) : (
            <Ionicons name="share-outline" size={14} color="#1A1612" />
          )}
          <Text style={styles.shareBtnText}>{sharing ? "PREPARING" : "SHARE"}</Text>
        </TouchableOpacity>
      </View>

      <PaywallSheet
        visible={paywallVisible}
        onClose={() => setPaywallVisible(false)}
        onUnlocked={onPaywallUnlocked}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { alignItems: "center", paddingBottom: Spacing.lg },
  modeEyebrow: {
    color: Colors.accent,
    fontFamily: Fonts.bodyMedium,
    fontSize: 9,
    letterSpacing: 2.6,
    marginBottom: 10,
    marginTop: 2,
  },
  hero: {
    // backgroundColor removed (was '#0E0E10' producing a heavy
    // black letterbox frame). Letterbox bars from aspect-mismatch
    // now fall through to the page background (warm cream), which
    // reads as part of the presentation surface. (2026-06)
    backgroundColor: "transparent",
    borderRadius: 4,
    overflow: "hidden",
    marginBottom: 18,
  },
  heroPlaceholder: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 14,
  },
  heroLabel: {
    color: Colors.textMuted,
    fontFamily: Fonts.bodyMedium,
    fontSize: 10,
    letterSpacing: 2.6,
  },
  renderOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(0,0,0,0.30)",
    alignItems: "center",
    justifyContent: "center",
  },
  chipRow: { paddingHorizontal: 16, gap: 8, marginBottom: 18 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    marginRight: 8,
  },
  chipActive: {
    borderColor: Colors.accent,
    backgroundColor: "rgba(196,162,101,0.08)",
  },
  chipText: {
    color: Colors.textSecondary,
    fontFamily: Fonts.bodyMedium,
    fontSize: 10,
    letterSpacing: 1.8,
  },
  chipTextActive: { color: Colors.accent },
  errorText: {
    color: "#D87575",
    fontFamily: Fonts.body,
    fontSize: 12,
    textAlign: "center",
    paddingHorizontal: 24,
    marginBottom: 14,
  },
  actionRow: { flexDirection: "row", gap: 12, marginTop: 6 },
  shareBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    minWidth: 200,
    paddingHorizontal: 26,
    paddingVertical: 12,
    backgroundColor: Colors.accent,
  },
  shareBtnDisabled: { opacity: 0.5 },
  shareBtnText: {
    color: "#1A1612",
    fontFamily: Fonts.bodyMedium,
    fontSize: 11,
    letterSpacing: 2.2,
  },
});
