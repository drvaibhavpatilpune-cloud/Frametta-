/**
 * /app/frontend/app/signature-mockups.tsx
 *
 * Signature Mockups picker + composite screen.
 *
 * UX contract (frozen with the user — June 2025):
 *   Upload Artwork → Select Frame → Open Signature Mockups
 *   → Choose Template → Export.
 * Max 2 taps from entering this screen to reaching Share.
 *
 * Phase 2 — first Pro-gated feature in FrameCraft.
 *  • Templates are fetched from /api/signature-mockups/templates so
 *    the server stays the source-of-truth for catalogue + tiers.
 *  • Tapping a template:
 *      – FREE  → kicks off the render immediately
 *      – PRO + non-entitled → opens PaywallSheet; on unlock,
 *        immediately renders the template the user tapped (still
 *        a single tap from the picker, by promise-chaining).
 *  • The render endpoint returns base64 PNG; we display via a
 *    `data:image/png;base64,…` URI and surface a Share button
 *    that writes the PNG to a cache file and hands off to the
 *    native share sheet.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
  Image as RNImage,
  Platform,
  Dimensions,
} from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import * as Sharing from "expo-sharing";
import * as FileSystem from "expo-file-system/legacy";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Colors, Fonts, Spacing, Radii, Shadows } from "@/src/lib/theme";
import {
  api,
} from "@/src/lib/api";
import type {
  SignatureTemplate,
  SignatureRenderResponse,
} from "@/src/lib/api";
import { exportBus } from "@/src/lib/exportBus";
import { useProStatus } from "@/src/lib/proEntitlement";
import PaywallSheet from "@/src/components/paywall/PaywallSheet";

const WINDOW_W = Dimensions.get("window").width;
const COMPOSITE_W = Math.min(WINDOW_W - Spacing.lg * 2, 520);

// ───────────────────────────────────────────────────────────────────
// Helpers
// ───────────────────────────────────────────────────────────────────

/** Read a local image URI (or data URL) into base64 — required by the
 *  /render endpoint when the user's artwork isn't already saved to a
 *  project record. Web data URLs come back as-is; native files go
 *  through expo-file-system. */
async function uriToBase64(uri: string): Promise<string> {
  if (uri.startsWith("data:image")) {
    const idx = uri.indexOf("base64,");
    return idx >= 0 ? uri.slice(idx + 7) : uri;
  }
  if (Platform.OS === "web") {
    // Fallback for web — fetch and convert via FileReader.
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
  return await FileSystem.readAsStringAsync(uri, {
    encoding: FileSystem.EncodingType.Base64,
  });
}

/** True if the artwork is square within 5% — drives the server-side
 *  square_boost so 1:1 frames don't read as floating in the mask. */
function isApproxSquare(aspect: number): boolean {
  return aspect > 0.95 && aspect < 1.05;
}

/** Map a frame's defaultWidth (in mm or app units) to a render
 *  frame_thickness_frac. Defaults sit in the 2.5–7.5% range that the
 *  validation matrix covered. */
function frameThicknessFracFor(defaultWidth: number | undefined): number {
  if (!defaultWidth || defaultWidth <= 0) return 0.045;
  if (defaultWidth <= 18) return 0.028;
  if (defaultWidth <= 28) return 0.045;
  if (defaultWidth <= 40) return 0.06;
  return 0.075;
}

// ───────────────────────────────────────────────────────────────────
// Screen
// ───────────────────────────────────────────────────────────────────

export default function SignatureMockupsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { isPro } = useProStatus();

  const snapshot = exportBus.read();

  const [templates, setTemplates] = useState<SignatureTemplate[]>([]);
  const [loadingCatalogue, setLoadingCatalogue] = useState(true);

  // Currently-active template (which the user tapped). Composite
  // is rendered for it, displayed prominently, and is exportable.
  const [activeId, setActiveId] = useState<string | null>(null);
  const [composite, setComposite] = useState<SignatureRenderResponse | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [rendering, setRendering] = useState(false);
  const [sharing, setSharing] = useState(false);

  // Paywall control. `pendingTemplateId` records the template the
  // user tapped while gated; on successful unlock we render it
  // immediately so the user doesn't need to tap a second time.
  const [paywallVisible, setPaywallVisible] = useState(false);
  const [pendingTemplateId, setPendingTemplateId] = useState<string | null>(null);

  // Prevents stale renders from overwriting newer ones if the user
  // taps multiple templates in quick succession.
  const requestId = useRef(0);

  // ── Catalogue ─────────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { templates } = await api.getSignatureTemplates();
        if (!cancelled) setTemplates(templates);
      } catch (e: any) {
        if (!cancelled) {
          setRenderError(e?.message || "Couldn't load templates.");
        }
      } finally {
        if (!cancelled) setLoadingCatalogue(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // ── Render one template ───────────────────────────────────────
  const renderTemplate = useCallback(
    async (tpl: SignatureTemplate) => {
      if (!snapshot) {
        setRenderError("No artwork found. Start from the editor.");
        return;
      }
      const myReq = ++requestId.current;
      setActiveId(tpl.id);
      setRendering(true);
      setRenderError(null);
      setComposite(null);
      Haptics.selectionAsync().catch(() => {});

      try {
        const photo_base64 = await uriToBase64(snapshot.photoUri);
        const resp = await api.renderSignatureMockup({
          template_id: tpl.id,
          photo_base64,
          frame_color: snapshot.frame.color,
          mat_color: snapshot.matColor,
          is_square: isApproxSquare(snapshot.photoAspect),
          frame_thickness_frac: frameThicknessFracFor(snapshot.frame.defaultWidth),
        });
        if (myReq !== requestId.current) return; // stale
        setComposite(resp);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      } catch (e: any) {
        if (myReq !== requestId.current) return;
        setRenderError(e?.message || "Couldn't render this template.");
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      } finally {
        if (myReq === requestId.current) setRendering(false);
      }
    },
    [snapshot],
  );

  // ── Template tap ──────────────────────────────────────────────
  const onTemplatePress = useCallback(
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

  // ── Paywall unlock → auto-render pending template ─────────────
  const onPaywallUnlocked = useCallback(() => {
    const id = pendingTemplateId;
    setPendingTemplateId(null);
    if (!id) return;
    const tpl = templates.find((t) => t.id === id);
    if (tpl) void renderTemplate(tpl);
  }, [pendingTemplateId, templates, renderTemplate]);

  // ── Share / Export ────────────────────────────────────────────
  const onShare = useCallback(async () => {
    if (!composite || sharing) return;
    setSharing(true);
    Haptics.selectionAsync().catch(() => {});
    try {
      const activeTpl = templates.find((t) => t.id === activeId);
      const stamp = Date.now();
      const stem = `framecraft-signature-${activeTpl?.id || "mockup"}-${stamp}`;

      if (Platform.OS === "web") {
        // Web: trigger a download via an anchor.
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
            dialogTitle: "Share Signature Mockup",
          });
        }
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch (e: any) {
      Alert.alert("Couldn't share", e?.message || "Please try again.");
    } finally {
      setSharing(false);
    }
  }, [composite, sharing, templates, activeId]);

  // ── Auto-pick the first FREE template once catalogue loads ───
  // (Counts as ZERO taps from the user — gives the screen instant
  // visual content so the user lands on a fully-composited preview.)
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
      const first = templates.find((t) => !t.isPro) ?? templates[0];
      if (first) void renderTemplate(first);
    }
  }, [loadingCatalogue, templates, snapshot, activeId, renderTemplate]);

  // ───────────────────────────────────────────────────────────────
  // Render
  // ───────────────────────────────────────────────────────────────
  const activeTpl = useMemo(
    () => templates.find((t) => t.id === activeId) || null,
    [templates, activeId],
  );

  const hasSnapshot = !!snapshot;
  const proCount = templates.filter((t) => t.isPro).length;
  const freeCount = templates.length - proCount;

  return (
    <View style={styles.root} testID="signature-mockups-screen">
      {/* Header */}
      <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
        <TouchableOpacity
          onPress={() => router.back()}
          style={styles.backBtn}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          testID="signature-mockups-back"
        >
          <Ionicons name="chevron-back" size={22} color={Colors.textPrimary} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.eyebrow}>SIGNATURE MOCKUPS</Text>
          <Text style={styles.title}>Editorial walls for your work</Text>
        </View>
        {isPro ? (
          <View style={styles.proBadgeSmall}>
            <Text style={styles.proBadgeSmallText}>PRO</Text>
          </View>
        ) : null}
      </View>

      <ScrollView
        contentContainerStyle={{
          paddingBottom: Math.max(insets.bottom + Spacing.xl, Spacing.xxl),
        }}
        showsVerticalScrollIndicator={false}
      >
        {/* No-snapshot fail-safe */}
        {!hasSnapshot && !loadingCatalogue ? (
          <View style={styles.emptyBlock}>
            <Ionicons name="image-outline" size={32} color={Colors.textMuted} />
            <Text style={styles.emptyTitle}>No artwork in the session</Text>
            <Text style={styles.emptyBody}>
              Open your composition from the editor first, then re-enter Signature
              Mockups from the Export Hub.
            </Text>
            <TouchableOpacity
              onPress={() => router.replace("/(tabs)" as any)}
              style={styles.emptyCta}
            >
              <Text style={styles.emptyCtaText}>BACK TO CATALOGUE</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {/* Active composite preview */}
        {hasSnapshot ? (
          <View style={styles.compositeBlock}>
            <View
              style={[
                styles.compositeFrame,
                { width: COMPOSITE_W, minHeight: COMPOSITE_W * 0.72 },
              ]}
            >
              {rendering ? (
                <View style={styles.compositeLoading}>
                  <ActivityIndicator color={Colors.textSecondary} />
                  <Text style={styles.compositeLoadingText}>
                    Composing on {activeTpl?.name || "the wall"}…
                  </Text>
                </View>
              ) : composite ? (
                <RNImage
                  source={{ uri: `data:image/png;base64,${composite.composite_png_base64}` }}
                  style={styles.compositeImage}
                  resizeMode="contain"
                />
              ) : renderError ? (
                <View style={styles.compositeLoading}>
                  <Ionicons name="alert-circle-outline" size={24} color={Colors.danger} />
                  <Text style={[styles.compositeLoadingText, { color: Colors.danger }]}>
                    {renderError}
                  </Text>
                </View>
              ) : (
                <View style={styles.compositeLoading}>
                  <Ionicons name="albums-outline" size={26} color={Colors.textMuted} />
                  <Text style={styles.compositeLoadingText}>
                    Choose a template below to see your work on a curated wall.
                  </Text>
                </View>
              )}
            </View>

            {activeTpl ? (
              <Text style={styles.compositeCaption} numberOfLines={2}>
                {activeTpl.name} · {activeTpl.caption}
              </Text>
            ) : null}

            {/* Share — the SECOND tap from picker → export. */}
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={onShare}
              disabled={!composite || sharing}
              style={[
                styles.shareCta,
                (!composite || sharing) && { opacity: 0.4 },
              ]}
              testID="signature-mockups-share"
            >
              {sharing ? (
                <ActivityIndicator color={Colors.inkOn} />
              ) : (
                <>
                  <Ionicons
                    name={Platform.OS === "web" ? "download-outline" : "share-outline"}
                    size={16}
                    color={Colors.inkOn}
                  />
                  <Text style={styles.shareCtaText}>
                    {Platform.OS === "web" ? "DOWNLOAD MOCKUP" : "SHARE MOCKUP"}
                  </Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        ) : null}

        {/* Template picker — server-driven catalogue, 2 FREE + 2 PRO. */}
        {hasSnapshot ? (
          <View style={styles.pickerBlock}>
            <View style={styles.pickerHeader}>
              <Text style={styles.pickerEyebrow}>CURATED WALLS</Text>
              <Text style={styles.pickerSub}>
                {freeCount} free · {proCount} pro {isPro ? "· unlocked" : ""}
              </Text>
            </View>

            {loadingCatalogue ? (
              <View style={styles.pickerLoading}>
                <ActivityIndicator color={Colors.textSecondary} />
              </View>
            ) : (
              <View style={styles.pickerGrid}>
                {templates.map((tpl) => {
                  const isActive = tpl.id === activeId;
                  const locked = tpl.isPro && !isPro;
                  return (
                    <TouchableOpacity
                      key={tpl.id}
                      activeOpacity={0.85}
                      onPress={() => onTemplatePress(tpl)}
                      style={[
                        styles.tplCard,
                        isActive && styles.tplCardActive,
                      ]}
                      testID={`signature-template-${tpl.id}`}
                    >
                      <View style={styles.tplThumbWrap}>
                        <RNImage
                          source={{ uri: api.backplateUrl(tpl.id, 480) }}
                          style={styles.tplThumb}
                          resizeMode="cover"
                        />
                        {locked ? (
                          <View style={styles.tplLockOverlay}>
                            <View style={styles.tplLockBadge}>
                              <Ionicons name="lock-closed" size={11} color={Colors.inkOn} />
                              <Text style={styles.tplLockBadgeText}>PRO</Text>
                            </View>
                          </View>
                        ) : tpl.isPro ? (
                          <View style={styles.tplProBadge}>
                            <Text style={styles.tplProBadgeText}>PRO</Text>
                          </View>
                        ) : null}
                      </View>
                      <Text style={styles.tplName} numberOfLines={1}>
                        {tpl.name}
                      </Text>
                      <Text style={styles.tplCaption} numberOfLines={2}>
                        {tpl.caption}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}
          </View>
        ) : null}

        {/* Footer note */}
        {hasSnapshot && !loadingCatalogue ? (
          <Text style={styles.footerNote}>
            Composites are deterministic — your photograph, frame, and mat are
            preserved pixel-exact. No AI is involved.
          </Text>
        ) : null}
      </ScrollView>

      <PaywallSheet
        visible={paywallVisible}
        onClose={() => {
          setPaywallVisible(false);
          setPendingTemplateId(null);
        }}
        onUnlocked={onPaywallUnlocked}
        headline="Unlock every Signature Mockup."
        subheadline="Two curated walls are included with your account. Pro unlocks the saturated and collector environments — and every editorial wall added in future updates."
      />
    </View>
  );
}

const TPL_GAP = Spacing.md;

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.md,
    gap: Spacing.md,
  },
  backBtn: {
    width: 32,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 16,
  },
  eyebrow: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 10,
    letterSpacing: 1.6,
    color: Colors.textMuted,
    marginBottom: 2,
  },
  title: {
    fontFamily: Fonts.display,
    fontSize: 20,
    color: Colors.textPrimary,
  },
  proBadgeSmall: {
    backgroundColor: Colors.inkPrimary,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radii.sm,
  },
  proBadgeSmallText: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 9,
    letterSpacing: 1.4,
    color: Colors.inkOn,
  },

  // ─── Composite preview ───
  compositeBlock: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
    alignItems: "center",
  },
  compositeFrame: {
    backgroundColor: Colors.surface,
    borderRadius: Radii.sm,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    ...(Shadows.card as object),
  },
  compositeImage: {
    width: "100%",
    aspectRatio: 1.4,
  },
  compositeLoading: {
    paddingVertical: Spacing.xxl,
    paddingHorizontal: Spacing.lg,
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.sm,
  },
  compositeLoadingText: {
    fontFamily: Fonts.body,
    fontSize: 13,
    color: Colors.textSecondary,
    textAlign: "center",
  },
  compositeCaption: {
    marginTop: Spacing.md,
    fontFamily: Fonts.body,
    fontSize: 12.5,
    color: Colors.textSecondary,
    textAlign: "center",
    paddingHorizontal: Spacing.lg,
    letterSpacing: 0.3,
  },
  shareCta: {
    marginTop: Spacing.lg,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.sm,
    backgroundColor: Colors.inkPrimary,
    paddingHorizontal: Spacing.xl,
    paddingVertical: 14,
    borderRadius: Radii.sm,
    minWidth: 240,
    minHeight: 48,
  },
  shareCtaText: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 12,
    letterSpacing: 1.8,
    color: Colors.inkOn,
  },

  // ─── Picker ───
  pickerBlock: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.xl,
  },
  pickerHeader: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    marginBottom: Spacing.md,
  },
  pickerEyebrow: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 10,
    letterSpacing: 1.6,
    color: Colors.textMuted,
  },
  pickerSub: {
    fontFamily: Fonts.body,
    fontSize: 11,
    color: Colors.textSecondary,
    letterSpacing: 0.3,
  },
  pickerLoading: {
    paddingVertical: Spacing.xl,
    alignItems: "center",
  },
  pickerGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    marginHorizontal: -TPL_GAP / 2,
  },
  tplCard: {
    width: "50%",
    paddingHorizontal: TPL_GAP / 2,
    marginBottom: Spacing.lg,
  },
  tplCardActive: {
    // Active state communicated by a thin ink ring on the thumb.
  },
  tplThumbWrap: {
    position: "relative",
    backgroundColor: Colors.surface,
    borderRadius: Radii.sm,
    overflow: "hidden",
    aspectRatio: 1.1,
    marginBottom: Spacing.sm,
    ...(Shadows.card as object),
  },
  tplThumb: { width: "100%", height: "100%" },
  tplLockOverlay: {
    position: "absolute",
    inset: 0,
    backgroundColor: "rgba(20,18,16,0.32)",
    alignItems: "center",
    justifyContent: "center",
  },
  tplLockBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: Colors.inkPrimary,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: Radii.sm,
  },
  tplLockBadgeText: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 10,
    letterSpacing: 1.4,
    color: Colors.inkOn,
  },
  tplProBadge: {
    position: "absolute",
    top: 8,
    right: 8,
    backgroundColor: Colors.inkPrimary,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: Radii.sm,
  },
  tplProBadgeText: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 9,
    letterSpacing: 1.4,
    color: Colors.inkOn,
  },
  tplName: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 13,
    color: Colors.textPrimary,
    marginBottom: 2,
  },
  tplCaption: {
    fontFamily: Fonts.body,
    fontSize: 11.5,
    lineHeight: 16,
    color: Colors.textSecondary,
  },

  // ─── Empty / footer ───
  emptyBlock: {
    padding: Spacing.xl,
    margin: Spacing.lg,
    backgroundColor: Colors.surface,
    borderRadius: Radii.sm,
    alignItems: "center",
    gap: Spacing.sm,
  },
  emptyTitle: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 15,
    color: Colors.textPrimary,
    marginTop: Spacing.xs,
  },
  emptyBody: {
    fontFamily: Fonts.body,
    fontSize: 12.5,
    lineHeight: 18,
    color: Colors.textSecondary,
    textAlign: "center",
  },
  emptyCta: {
    marginTop: Spacing.md,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
    borderColor: Colors.borderStrong,
    borderWidth: 1,
    borderRadius: Radii.sm,
  },
  emptyCtaText: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 11,
    letterSpacing: 1.4,
    color: Colors.textPrimary,
  },
  footerNote: {
    fontFamily: Fonts.body,
    fontSize: 11,
    lineHeight: 16,
    color: Colors.textMuted,
    textAlign: "center",
    paddingHorizontal: Spacing.xl,
    marginTop: Spacing.lg,
    letterSpacing: 0.2,
  },
});
