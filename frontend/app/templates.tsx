/**
 * Phase 1 — Mockup Studio template catalog browser.
 *
 * Lists the curated templates fetched from `/api/templates` and lets
 * the user tap one to enter `/template-canvas?templateId=…`.
 *
 * Behind the `templated-canvas-v1` feature flag for entry-point
 * discoverability; the route itself is always reachable by deep link
 * so QA can validate the renderer even when the Home card is hidden
 * (e.g. production builds).
 */
import React, { useEffect, useState, useCallback } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  LayoutAnimation,
  Platform,
  UIManager,
  useWindowDimensions,
  Alert,
} from "react-native";
import { useRouter, Stack } from "expo-router";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import * as Haptics from "expo-haptics";
import { resolveThumbUrl } from "@/src/utils/imageUrl";

import { Gallery } from "@/src/lib/theme";
import { templatesApi, type MockupTemplate } from "@/src/lib/templatesApi";
import PaywallModal from "@/src/components/PaywallModal";
import { DEV_PREMIUM_BYPASS } from "@/src/lib/devFlags";
import {
  useLastArtworkAspect,
  classifyAspect,
  type AspectOrientation,
} from "@/src/hooks/useLastArtworkAspect";

// Enable LayoutAnimation on Android (no-op on iOS — enabled by default).
if (
  Platform.OS === "android" &&
  UIManager.setLayoutAnimationEnabledExperimental
) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

// ── 13 freshly added rooms from Batch 3 (3) + Batch 4 (10).
//    Stamped as "NEW" until the next major release.
const NEW_ROOM_IDS = new Set<string>([
  // Batch 3
  "concrete-loft-gallery",
  "beige-sofa-gallery-wall",
  "pink-floral-boutique-lobby",
  // Batch 4 — Exhibition
  "modern-pillars-gallery",
  "minimalist-entryway-gallery",
  "high-ceiling-minimal-studio",
  // Batch 4 — Residential
  "midnight-bedroom-studio",
  "japandi-platform-bedroom",
  "bright-master-bedroom",
  // Batch 4 — Luxury
  "rose-gold-luxury-runway",
  "walnut-foyer-lounge",
  // Batch 4 — Textured
  "organic-wood-slat-spa",
  "aged-plaster-textured-wall",
  // Batch 5 Drop 1 — Exhibition
  "brutalist-dark-gallery",
  "classical-grand-museum-hall",
  // Batch 5 Drop 1 — Residential
  "japandi-entryway-console",
  "modern-executive-lounge-nook",
  "arched-plaster-nook",
  // Batch 5 Drop 2 — Textured (final 30-room push)
  "charcoal-slat-executive-suite",
  "venetian-plaster-nook",
  // Batch 5 Drop 2 — Luxury
  "marble-fireplace-penthouse",
  "boutique-fluted-lounge",
  // Batch 5 Drop 2 — Exhibition
  "brutalist-pillar-hall",
]);

const HOME = Gallery;

export default function TemplatesScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [templates, setTemplates] = useState<MockupTemplate[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Sprint 2026-07-16-g — LANDSCAPE / PORTRAIT GUARDRAIL.
  //   When the user has previously uploaded an artwork on the editor
  //   screen its aspect is persisted to storage. Here we read it and,
  //   if it has a strong orientation preference, RE-ORDER the visible
  //   template list to surface templates whose frame opening matches
  //   that same orientation first — a data-driven guardrail against
  //   the "landscape artwork in a narrow portrait frame" mismatch
  //   directive #2 asks us to prevent.
  //
  //   Templates whose orientation matches float to the top of their
  //   category; the remaining ones follow in their original curator
  //   sortWeight order. Nothing is HIDDEN — users can still choose
  //   any template — but the ordering nudges them toward the frame
  //   proportions their artwork will inhabit comfortably.
  const [dismissedGuardrail, setDismissedGuardrail] = useState(false);
  const lastArtworkAspect = useLastArtworkAspect();
  const artworkOrientation: AspectOrientation | null =
    classifyAspect(lastArtworkAspect);
  const guardrailActive =
    !dismissedGuardrail &&
    artworkOrientation !== null &&
    artworkOrientation !== "square";

  // Paywall sheet state — triggered when a locked template card is tapped.
  const [paywall, setPaywall] = useState<{
    visible: boolean;
    assetName?: string;
  }>({ visible: false });

  // ── Category tabs (Roadmap §1) — mirrors the frame chip tabs.
  type RoomCat =
    | "exhibition-gallery"
    | "residential-living"
    | "luxury-commercial"
    | "textured-walls";
  const ROOM_TABS: { id: RoomCat; label: string; full: string }[] = [
    { id: "exhibition-gallery",  label: "Exhibition",  full: "Exhibition & Gallery" },
    // Sprint 2026-06-27-vi — relabel "Residential" → "HOME" to avoid
    // 11-char overflow that wrapped to 2 lines inside the equal-flex
    // category tab cells. "HOME" reads cleanly on every viewport
    // width without depending on letter-spacing tuning.
    { id: "residential-living",  label: "Home",        full: "Residential Living"   },
    { id: "luxury-commercial",   label: "Luxury",      full: "Luxury & Commercial"  },
    { id: "textured-walls",      label: "Textured",    full: "Textured Walls"       },
  ];
  const [activeCat, setActiveCat] = useState<RoomCat>("exhibition-gallery");
  // ── Sprint 2026-07-03 — Batch Export multi-select mode ─────────
  //   When `batchMode === true`, template cards render a checkbox
  //   overlay and card tap toggles selection instead of opening the
  //   studio. A floating FAB at the bottom shows the current
  //   selection count + fires `handleBatchExport` when ≥ 1
  //   template is selected. Backend delivers the ZIP.
  const [batchMode, setBatchMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [batchExporting, setBatchExporting] = useState(false);
  const toggleSelected = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  const handleBatchExport = useCallback(async () => {
    if (batchExporting || selectedIds.size === 0 || !templates) return;
    setBatchExporting(true);
    try {
      const selected = templates.filter((t) => selectedIds.has(t.id));
      // MVP: use the raw room asset image as the "canvas capture"
      //   payload. A future sprint will render the current artwork
      //   across each template client-side and send THAT capture
      //   instead. This ships the full ZIP delivery chain today.
      const items = await Promise.all(
        selected.map(async (t) => {
          const url = resolveThumbUrl(t.imageUrl, t.thumbnailUrl);
          if (!url) throw new Error(`No image for template ${t.id}`);
          const res = await fetch(url);
          const blob = await res.blob();
          const b64 = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () =>
              resolve((reader.result as string).split(",")[1]);
            reader.onerror = reject;
            reader.readAsDataURL(blob);
          });
          return {
            template_id: t.id,
            template_name: t.name,
            canvas_image_base64: b64,
          };
        }),
      );
      const backend = process.env.EXPO_PUBLIC_BACKEND_URL || "";
      const resp = await fetch(`${backend}/api/export/batch`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items }),
      });
      if (!resp.ok) {
        throw new Error(`batch export failed (${resp.status})`);
      }
      const zipBlob = await resp.blob();
      const stamp = new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 14);
      const filename = `mockup-collection-${stamp}.zip`;
      if (Platform.OS === "web") {
        const blobUrl = URL.createObjectURL(zipBlob);
        const a = document.createElement("a");
        a.href = blobUrl;
        a.download = filename;
        a.rel = "noopener";
        document.body.appendChild(a);
        a.click();
        setTimeout(() => {
          document.body.removeChild(a);
          URL.revokeObjectURL(blobUrl);
        }, 1000);
      } else {
        const FileSystem = await import("expo-file-system/legacy");
        const Sharing = await import("expo-sharing");
        const arrayBuf = await zipBlob.arrayBuffer();
        const b64 = btoa(
          new Uint8Array(arrayBuf).reduce(
            (acc, byte) => acc + String.fromCharCode(byte),
            "",
          ),
        );
        const path = `${FileSystem.cacheDirectory}${filename}`;
        await FileSystem.writeAsStringAsync(path, b64, {
          encoding: FileSystem.EncodingType.Base64,
        });
        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(path, {
            mimeType: "application/zip",
            UTI: "public.zip-archive",
            dialogTitle: "Save Mockup Collection",
          });
        }
      }
      setBatchMode(false);
      setSelectedIds(new Set());
    } catch (e) {
      console.error("[templates] batch export failed:", e);
      Alert.alert("Couldn't export", "Batch ZIP generation failed. Please try again.");
    } finally {
      setBatchExporting(false);
    }
  }, [batchExporting, selectedIds, templates]);

  const cardWidth = Math.min(width - 32, 520);

  const handleCardPress = useCallback(
    (t: MockupTemplate) => {
      Haptics.selectionAsync().catch(() => {});
      // `isFreemium === true` means "this template is in the free tier".
      // Anything else (false/undefined) → premium → intercept via paywall.
      // DEV_PREMIUM_BYPASS short-circuits the gate so QA can roam the
      // full catalogue on a live Expo build.
      if (!t.isFreemium && !DEV_PREMIUM_BYPASS) {
        setPaywall({ visible: true, assetName: t.name });
        return;
      }
      router.push({
        pathname: "/template-canvas",
        params: { templateId: t.id },
      });
    },
    [router],
  );

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await templatesApi.list();
        if (alive) setTemplates(res.templates);
      } catch (e: any) {
        if (alive) setError(e?.message || "Failed to load templates");
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const exitBatchMode = useCallback(() => {
    setBatchMode(false);
    setSelectedIds(new Set());
  }, []);

  return (
    <View style={styles.root} testID="templates-screen">
      <Stack.Screen
        options={{
          headerShown: true,
          headerTitle: batchMode
            ? `Selected · ${selectedIds.size}`
            : "Mockup Studio",
          headerStyle: { backgroundColor: HOME.bg },
          headerTintColor: HOME.gold,
          headerTitleStyle: { color: HOME.ink, fontWeight: "600" },
        }}
      />
      <SafeAreaView edges={["bottom"]} style={styles.flex}>
        <ScrollView
          contentContainerStyle={{
            padding: 16,
            paddingBottom: insets.bottom + 32 + (batchMode ? 84 : 0),
            gap: 16,
          }}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.headerBlock}>
            <View style={styles.headerRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.eyebrow}>PREMIUM MOCKUP STUDIO · BETA</Text>
                <Text style={styles.headline}>Curated room interiors</Text>
              </View>
              {batchMode ? (
                <TouchableOpacity
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    exitBatchMode();
                  }}
                  style={[styles.headerBtn, styles.headerBtnGhost]}
                  testID="templates-batch-cancel"
                  accessibilityLabel="Cancel batch selection"
                >
                  <Ionicons
                    name="close"
                    size={14}
                    color={HOME.inkMuted}
                    style={{ marginRight: 4 }}
                  />
                  <Text style={styles.headerBtnTxtGhost}>Cancel</Text>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setBatchMode(true);
                  }}
                  style={styles.headerBtn}
                  testID="templates-batch-toggle"
                  accessibilityLabel="Enter batch selection mode"
                >
                  <Ionicons
                    name="checkmark-done"
                    size={14}
                    color={HOME.gold}
                    style={{ marginRight: 4 }}
                  />
                  <Text style={styles.headerBtnTxt}>Select</Text>
                </TouchableOpacity>
              )}
            </View>
            <Text style={styles.subhead}>
              {batchMode
                ? `Tap rooms to select. Currently ${selectedIds.size} chosen — tap the button below to package a ZIP.`
                : "Tap a template to place your artwork inside the framed scene with a true 4-point perspective warp."}
            </Text>
          </View>

          {/* ── Category tabs — 4-way filter (Roadmap §1) ──
              Sprint 2026-06-27-vi — wrap in a horizontal ScrollView
              because the tab cells are now content-sized (no more
              equal-flex split). On a narrow viewport the 4 tabs may
              exceed the row width; the ScrollView lets the user
              swipe to reach overflowing tabs without compressing
              any individual label into a 2-line wrap. */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.tabRow}
            style={{ width: cardWidth }}
            testID="templates-category-tabs"
          >
            {ROOM_TABS.map((t) => {
              const active = activeCat === t.id;
              const count = (templates ?? []).filter(
                (x) => (x.category ?? null) === t.id,
              ).length;
              return (
                <TouchableOpacity
                  key={t.id}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    // Spring-style cross-fade so the freshly-filtered
                    // cards glide in instead of snap-cutting.
                    LayoutAnimation.configureNext({
                      duration: 260,
                      create: {
                        type: LayoutAnimation.Types.easeInEaseOut,
                        property: LayoutAnimation.Properties.opacity,
                      },
                      update: {
                        type: LayoutAnimation.Types.easeInEaseOut,
                      },
                      delete: {
                        type: LayoutAnimation.Types.easeInEaseOut,
                        property: LayoutAnimation.Properties.opacity,
                      },
                    });
                    setActiveCat(t.id);
                  }}
                  activeOpacity={0.85}
                  style={[styles.tab, active ? styles.tabActive : null]}
                  testID={`templates-tab-${t.id}`}
                >
                  <Text
                    style={[
                      styles.tabTxt,
                      active ? styles.tabTxtActive : null,
                    ]}
                    numberOfLines={1}
                    ellipsizeMode="tail"
                  >
                    {t.label}
                  </Text>
                  {count > 0 ? (
                    <View
                      style={[
                        styles.tabBadge,
                        active ? styles.tabBadgeActive : null,
                      ]}
                    >
                      <Text
                        style={[
                          styles.tabBadgeTxt,
                          active ? styles.tabBadgeTxtActive : null,
                        ]}
                      >
                        {count}
                      </Text>
                    </View>
                  ) : null}
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {error ? (
            <View style={styles.errorBox}>
              <Ionicons name="alert-circle" size={18} color="#FF8A6B" />
              <Text style={styles.errorTxt}>{error}</Text>
            </View>
          ) : null}

          {/* Sprint 2026-07-16-g — LANDSCAPE / PORTRAIT GUARDRAIL
              CHIP. Only renders when the user has previously
              uploaded artwork with a strong orientation and hasn't
              dismissed the nudge. Non-blocking: users can still
              scroll past to any template in the category. */}
          {guardrailActive && templates ? (
            <View style={[styles.guardrailChip, { width: cardWidth }]}>
              <Ionicons
                name={
                  artworkOrientation === "landscape"
                    ? "phone-landscape-outline"
                    : "phone-portrait-outline"
                }
                size={16}
                color={HOME.gold}
              />
              <Text style={styles.guardrailChipTxt} numberOfLines={2}>
                Showing {artworkOrientation} rooms first for your{" "}
                {artworkOrientation} artwork.
              </Text>
              <TouchableOpacity
                onPress={() => setDismissedGuardrail(true)}
                hitSlop={{ top: 8, right: 8, bottom: 8, left: 8 }}
                testID="templates-guardrail-dismiss"
              >
                <Ionicons name="close" size={16} color={HOME.inkMuted} />
              </TouchableOpacity>
            </View>
          ) : null}

          {!templates && !error ? (
            <View style={styles.loadingBox}>
              <ActivityIndicator color={HOME.gold} />
              <Text style={styles.loadingTxt}>Loading templates…</Text>
            </View>
          ) : null}

          {templates?.filter((t) => (t.category ?? null) === activeCat).length === 0 &&
            templates ? (
            <View style={[styles.emptyBox, { width: cardWidth }]}>
              <Ionicons name="sparkles-outline" size={26} color={HOME.gold} />
              <Text style={styles.emptyTitle}>
                {ROOM_TABS.find((t) => t.id === activeCat)?.full} — Coming soon
              </Text>
              <Text style={styles.emptyBody}>
                We&apos;re curating premium rooms for this category. Check back
                shortly or browse another tab.
              </Text>
            </View>
          ) : null}

          {(() => {
            // Sprint 2026-07-16-g — filter by category THEN
            // reorder by orientation match so the picker surfaces
            // the templates whose frame proportions best fit the
            // user's uploaded artwork.
            const byCat = (templates ?? []).filter(
              (t) => (t.category ?? null) === activeCat,
            );
            if (!guardrailActive) return byCat;
            const templateOrientation = (t: MockupTemplate): AspectOrientation => {
              const a = t.imageWidth / Math.max(1, t.imageHeight);
              if (a > 1.15) return "landscape";
              if (a < 0.87) return "portrait";
              return "square";
            };
            // Stable partition — keep curator sortWeight order
            // within each half.
            const primary: MockupTemplate[] = [];
            const secondary: MockupTemplate[] = [];
            for (const t of byCat) {
              (templateOrientation(t) === artworkOrientation
                ? primary
                : secondary
              ).push(t);
            }
            return [...primary, ...secondary];
          })().map((t) => {
            const locked = !t.isFreemium;
            return (
              <TouchableOpacity
                key={t.id}
                style={[
                  styles.card,
                  { width: cardWidth },
                  batchMode && selectedIds.has(t.id) ? styles.cardSelected : null,
                ]}
                onPress={() =>
                  batchMode ? toggleSelected(t.id) : handleCardPress(t)
                }
                onLongPress={() => {
                  // Long-press on a card enters batch mode with
                  // that template pre-selected — natural discovery
                  // path so users don't need a toolbar hunt.
                  if (!batchMode) {
                    setBatchMode(true);
                    toggleSelected(t.id);
                  }
                }}
                activeOpacity={0.85}
                testID={`template-card-${t.id}`}
              >
                {batchMode ? (
                  <View
                    style={[
                      styles.selectPill,
                      selectedIds.has(t.id) ? styles.selectPillOn : null,
                    ]}
                    pointerEvents="none"
                    testID={`template-select-${t.id}`}
                  >
                    <Ionicons
                      name={selectedIds.has(t.id) ? "checkmark-circle" : "ellipse-outline"}
                      size={22}
                      color={selectedIds.has(t.id) ? HOME.gold : "#f5f5f5"}
                    />
                  </View>
                ) : null}
                <View style={styles.cardThumbWrap}>
                  {/* Placeholder chip renders BEHIND the Image via
                      natural DOM order (this View comes first in
                      JSX). If the network layer fails or is slow,
                      the placeholder shows through the transparent
                      Image element — thumbnails never render as
                      pure black rectangles. */}
                  <View style={styles.cardThumbFallback} pointerEvents="none">
                    <Ionicons name="image-outline" size={26} color={HOME.inkMuted} />
                  </View>
                  <Image
                    source={{ uri: resolveThumbUrl(t.thumbnailUrl, t.imageUrl) || undefined }}
                    style={[
                      styles.cardThumb,
                      locked ? styles.cardThumbDim : null,
                    ]}
                    contentFit="cover"
                    transition={200}
                    onError={(err) => {
                      console.warn(
                        "[templates] thumbnail load failed",
                        { id: t.id, url: resolveThumbUrl(t.thumbnailUrl, t.imageUrl), err },
                      );
                    }}
                  />
                  {locked ? (
                    <>
                      {/* Dim scrim so the lock badge reads cleanly
                          regardless of the room's brightness. */}
                      <View style={styles.lockScrim} pointerEvents="none" />
                      <View style={styles.premiumPill} pointerEvents="none">
                        <Ionicons
                          name="lock-closed"
                          size={11}
                          color={HOME.bg}
                        />
                        <Text style={styles.premiumPillTxt}>PREMIUM</Text>
                      </View>
                    </>
                  ) : (
                    <View style={styles.freePill} pointerEvents="none">
                      <Text style={styles.freePillTxt}>FREE</Text>
                    </View>
                  )}
                </View>
                <View style={styles.cardMeta}>
                  <View style={styles.titleRow}>
                    <Text style={styles.cardTitle}>{t.name}</Text>
                    {NEW_ROOM_IDS.has(t.id) ? (
                      <View style={styles.newPill}>
                        <View style={styles.newDot} />
                        <Text style={styles.newPillTxt}>NEW</Text>
                      </View>
                    ) : null}
                  </View>
                  <Text style={styles.cardStyle}>
                    {t.style.toUpperCase()} · {t.aspectHint || "—"}
                  </Text>
                  {t.matColorRecommendedName ? (
                    <View style={styles.matChipRow}>
                      <View
                        style={[
                          styles.matSwatch,
                          { backgroundColor: t.matColorRecommended || "#F9F9F9" },
                        ]}
                      />
                      <Text style={styles.matChipTxt}>
                        {t.matColorRecommendedName} mat
                      </Text>
                    </View>
                  ) : null}
                </View>
                <Ionicons
                  name={locked ? "lock-closed" : "chevron-forward"}
                  size={20}
                  color={HOME.gold}
                  style={styles.chev}
                />
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </SafeAreaView>

      {/* ── Batch Export FAB (sticky, appears in batch mode only) ── */}
      {batchMode ? (
        <View
          pointerEvents="box-none"
          style={[
            styles.fabWrap,
            { paddingBottom: Math.max(insets.bottom, 12) + 12 },
          ]}
        >
          <TouchableOpacity
            disabled={selectedIds.size === 0 || batchExporting}
            onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              handleBatchExport();
            }}
            style={[
              styles.fab,
              (selectedIds.size === 0 || batchExporting) && styles.fabDisabled,
            ]}
            activeOpacity={0.9}
            testID="templates-batch-export-fab"
            accessibilityLabel={
              batchExporting
                ? "Exporting selected mockups"
                : `Export ${selectedIds.size} selected mockups as ZIP`
            }
          >
            {batchExporting ? (
              <ActivityIndicator color={HOME.bg} />
            ) : (
              <Ionicons name="download" size={18} color={HOME.bg} />
            )}
            <Text style={styles.fabTxt}>
              {batchExporting
                ? "Packaging ZIP…"
                : `Export Selected (${selectedIds.size}) → ZIP`}
            </Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {/* Premium paywall — fires when a non-freemium template is tapped. */}
      <PaywallModal
        visible={paywall.visible}
        assetName={paywall.assetName}
        assetKind="template"
        onClose={() => setPaywall({ visible: false })}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: HOME.bg },
  flex: { flex: 1 },
  headerBlock: { paddingHorizontal: 4, gap: 6, marginTop: 4 },
  eyebrow: {
    color: HOME.gold,
    fontSize: 11,
    letterSpacing: 1.4,
    fontWeight: "600",
  },
  headline: { color: HOME.ink, fontSize: 24, fontWeight: "600" },
  subhead: { color: HOME.inkMuted, fontSize: 14, lineHeight: 20 },
  loadingBox: { alignItems: "center", padding: 32, gap: 12 },
  loadingTxt: {
    color: HOME.inkMuted,
    fontSize: 12,
    letterSpacing: 1.2,
    textTransform: "uppercase",
  },
  errorBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 12,
    borderRadius: 6,
    backgroundColor: "#3a1f1c",
    borderWidth: 1,
    borderColor: "#7c2d22",
  },
  errorTxt: { color: "#ffb7a3", fontSize: 13, flex: 1 },
  card: {
    alignSelf: "center",
    backgroundColor: HOME.bgElev,
    borderRadius: 12,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: HOME.borderHairline,
    position: "relative",
  },
  cardThumbWrap: {
    width: "100%",
    aspectRatio: 6 / 5,
    // Sprint 2026-07-02 — was `#0a0a0c` (near-black) which made a
    // failed CDN thumbnail look identical to the deployed-web
    // black-container bug. Matching the card body colour so a
    // load miss reads as "loading" instead of "broken".
    backgroundColor: HOME.bgElev,
    position: "relative",
  },
  cardThumb: { width: "100%", height: "100%" },
  cardThumbDim: { opacity: 0.55 },
  // Sprint 2026-07-08 — behind-the-image loading/fallback chip so a
  // failed CDN thumbnail never reads as a broken rectangle on the
  // deployed web build. Positioned first in JSX + absoluteFillObject
  // so it paints BEHIND the Image in natural DOM order; visible only
  // where the Image itself is transparent (still loading or errored).
  cardThumbFallback: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: HOME.bgElev,
  },
  // Sprint 2026-07-16-g — landscape/portrait guardrail chip.
  guardrailChip: {
    alignSelf: "center",
    marginBottom: 12,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: "rgba(212,175,55,0.10)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(212,175,55,0.35)",
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  guardrailChipTxt: {
    flex: 1,
    color: HOME.ink,
    fontSize: 13,
    lineHeight: 18,
  },
  lockScrim: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(8,8,10,0.28)",
  },
  premiumPill: {
    position: "absolute",
    top: 10,
    right: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingVertical: 4,
    paddingHorizontal: 9,
    borderRadius: 999,
    backgroundColor: HOME.gold,
    // Cross-platform shadow (sprint 2026-07-15 migration).
    ...Platform.select({
      ios: {
        shadowColor: "#000",
        shadowOpacity: 0.4,
        shadowRadius: 6,
        shadowOffset: { width: 0, height: 2 },
      },
      android: { elevation: 5 },
      default: { boxShadow: "0px 2px 6px rgba(0,0,0,0.4)" },
    }),
  },
  premiumPillTxt: {
    color: HOME.bg,
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 1.2,
  },
  freePill: {
    position: "absolute",
    top: 10,
    right: 10,
    paddingVertical: 3,
    paddingHorizontal: 9,
    borderRadius: 999,
    backgroundColor: "rgba(8,8,10,0.55)",
    borderWidth: 1,
    borderColor: "rgba(212,175,55,0.55)",
  },
  freePillTxt: {
    color: HOME.gold,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 1.2,
  },
  cardMeta: { padding: 14, gap: 4 },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexWrap: "wrap",
  },
  newPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingVertical: 2,
    paddingHorizontal: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: HOME.gold,
    backgroundColor: "rgba(212,175,55,0.12)",
  },
  newDot: {
    width: 5,
    height: 5,
    borderRadius: 5,
    backgroundColor: HOME.gold,
  },
  newPillTxt: {
    color: HOME.gold,
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 1.0,
  },
  cardTitle: { color: HOME.ink, fontSize: 17, fontWeight: "600" },
  cardStyle: {
    color: HOME.inkMuted,
    fontSize: 11,
    letterSpacing: 1.2,
    marginTop: 2,
  },
  matChipRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 6,
  },
  matSwatch: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
  },
  matChipTxt: {
    color: HOME.inkMuted,
    fontSize: 12,
    fontStyle: "italic",
  },
  chev: {
    position: "absolute",
    right: 16,
    bottom: 22,
  },
  // ── Category tab row ───────────────────────────────────────────
  tabRow: {
    alignSelf: "center",
    flexDirection: "row",
    gap: 6,
    paddingVertical: 2,
  },
  tab: {
    // Sprint 2026-06-27-vi (rev 2) — true `width: auto` containment.
    //   The previous `flex: 1` evenly split the row's 358 px among
    //   4 tabs, leaving only ~50 px for text after padding+badge,
    //   so EVERY label (Exhibition, Home, Luxury, Textured)
    //   ellipsized. Per user spec, drop `flex: 1` in favour of
    //   content-sizing — each tab hugs its label + badge with a
    //   balanced 16-px horizontal gutter and never clips. The row
    //   wrapper handles overflow by letting the content scroll
    //   horizontally on phones too narrow to fit all four.
    //
    //   `numberOfLines={1}` on the inner Text still guarantees a
    //   single-line render even if a future label exceeds the
    //   sensible 12-character range.
    flexShrink: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: HOME.borderHairline,
    backgroundColor: "transparent",
    minHeight: 38,
  },
  tabActive: {
    borderColor: HOME.gold,
    backgroundColor: HOME.goldSoft,
  },
  tabTxt: {
    color: HOME.inkSoft,
    fontSize: 11,
    fontWeight: "600",
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },
  tabTxtActive: {
    color: HOME.ink,
  },
  tabBadge: {
    minWidth: 16,
    height: 16,
    paddingHorizontal: 4,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(212,175,55,0.18)",
  },
  tabBadgeActive: {
    backgroundColor: HOME.gold,
  },
  tabBadgeTxt: {
    color: HOME.gold,
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 0.2,
  },
  tabBadgeTxtActive: {
    color: HOME.bg,
  },
  // ── Empty state placeholder ────────────────────────────────────
  emptyBox: {
    alignSelf: "center",
    alignItems: "center",
    gap: 10,
    padding: 28,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: HOME.borderHairline,
    borderStyle: "dashed",
    backgroundColor: HOME.bgElev,
    marginTop: 4,
  },
  emptyTitle: {
    color: HOME.ink,
    fontSize: 15,
    fontWeight: "700",
    letterSpacing: 0.4,
    textAlign: "center",
  },
  emptyBody: {
    color: HOME.inkMuted,
    fontSize: 12,
    lineHeight: 17,
    textAlign: "center",
    paddingHorizontal: 8,
  },
  // ── Batch Export mode — Sprint 2026-07-03 ──────────────────────
  cardSelected: {
    borderColor: HOME.gold,
    borderWidth: 2,
    backgroundColor: HOME.goldSoft,
  },
  selectPill: {
    position: "absolute",
    top: 10,
    left: 10,
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(8,8,10,0.62)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.28)",
    zIndex: 3,
    // Cross-platform shadow — legibility pill over bright rooms.
    ...Platform.select({
      ios: {
        shadowColor: "#000",
        shadowOpacity: 0.35,
        shadowRadius: 6,
        shadowOffset: { width: 0, height: 2 },
      },
      android: { elevation: 4 },
      default: { boxShadow: "0px 2px 6px rgba(0,0,0,0.35)" },
    }),
  },
  selectPillOn: {
    backgroundColor: HOME.bg,
    borderColor: HOME.gold,
  },
  // ── Header Select/Cancel button ────────────────────────────────
  headerRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
  },
  headerBtn: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: HOME.gold,
    backgroundColor: HOME.goldSoft,
    marginRight: 8,
    minHeight: 32,
  },
  headerBtnGhost: {
    backgroundColor: "transparent",
    borderColor: HOME.borderHairline,
  },
  headerBtnTxt: {
    color: HOME.gold,
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.6,
  },
  headerBtnTxtGhost: {
    color: HOME.inkMuted,
    fontSize: 12,
    fontWeight: "600",
    letterSpacing: 0.6,
  },
  // ── Floating Action Button (batch export) ──────────────────────
  fabWrap: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "flex-end",
    // Soft top fade so the FAB reads well over the last card.
    // Using a background pill on the FAB itself; the wrapper stays
    // transparent so touches pass through empty space.
  },
  fab: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    paddingVertical: 14,
    paddingHorizontal: 22,
    borderRadius: 999,
    backgroundColor: HOME.gold,
    minWidth: 260,
    minHeight: 52,
    // Cross-platform FAB drop shadow (sprint 2026-07-15 migration).
    ...Platform.select({
      ios: {
        shadowColor: "#000",
        shadowOpacity: 0.45,
        shadowRadius: 12,
        shadowOffset: { width: 0, height: 6 },
      },
      android: { elevation: 10 },
      default: { boxShadow: "0px 6px 12px rgba(0,0,0,0.45)" },
    }),
  },
  fabDisabled: {
    opacity: 0.55,
  },
  fabTxt: {
    color: HOME.bg,
    fontSize: 14,
    fontWeight: "800",
    letterSpacing: 0.6,
  },
});
