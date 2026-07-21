import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Dimensions,
  Alert,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import * as Haptics from "expo-haptics";
import * as ImagePicker from "expo-image-picker";
import * as ImageManipulator from "expo-image-manipulator";
import * as FileSystem from "expo-file-system";
import ViewShot, { captureRef } from "react-native-view-shot";
import Animated, { LinearTransition } from "react-native-reanimated";

import { Colors, Fonts, Spacing, Type } from "@/src/lib/theme";
import { api, type FrameOption, type SizePreset, type MatPreset } from "@/src/lib/api";
import { materialDisplayName, frameHybridLabel } from "@/src/lib/material";
import FramedPhoto, { DEFAULT_PHOTO_TRANSFORM } from "@/src/components/FramedPhoto";
import FrameCornerPreview from "@/src/components/FrameCornerPreview";
import { cropResultBus } from "@/src/lib/cropResult";
import { cropInputBus } from "@/src/lib/cropInputBus";
import { exportBus } from "@/src/lib/exportBus";
import { normalizePhoto } from "@/src/lib/photoNormalize";

const { width: SCREEN_W } = Dimensions.get("window");

const TABS = ["FRAME", "MAT", "SIZE"] as const;
type TabKey = (typeof TABS)[number];

/**
 * Default mat archetype paired with each frame archetype.
 * Restrained, intentional defaults — the user can override via the MAT tab.
 */
const FRAME_DEFAULT_MAT: Record<string, string> = {
  // Phase 2 material-driven frames
  "gallery-minimal-aluminum": "none",
  "scandinavian-oak": "ivory",
  "scandinavian-ash": "ivory",
  "editorial-walnut": "cream",
  "museum-heritage-bronze": "cream",
  // Legacy IDs (kept for any persisted project state)
  "gallery-minimal": "none",
  "museum-heritage": "cream",
};

export default function EditorScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const params = useLocalSearchParams<{
    photo?: string;
    aspect?: string;
    frameId?: string;
    sizeId?: string;
    /** P1 Phase 2 — when this editor session is for a SAVED project
     *  (reopened from the gallery), the projectId is forwarded so the
     *  downstream export screen can hydrate / persist placardMetadata
     *  against the backend record instead of the local last-used slot. */
    projectId?: string;
    /** P2 RE-OPEN STATE — preserved mat preset id. When present, the
     *  editor honours this selection instead of falling back to the
     *  frame's default mat (the freshly-picked-photo behaviour). */
    matId?: string;
    /** P2 RE-OPEN STATE — presentation format the project was saved
     *  with. The editor itself only renders single pieces; this value
     *  is forwarded through exportBus so the export screen can restore
     *  diptych mode for a re-opened diptych project. */
    presentationFormat?: "single" | "diptych";
  }>();

  const [photoUri, setPhotoUri] = useState<string | null>(params.photo ?? null);
  const [photoAspect, setPhotoAspect] = useState<number>(
    params.aspect ? parseFloat(params.aspect) : 4 / 5,
  );

  const [frames, setFrames] = useState<FrameOption[]>([]);
  const [sizes, setSizes] = useState<SizePreset[]>([]);
  const [mats, setMats] = useState<MatPreset[]>([]);

  const [activeFrameId, setActiveFrameId] = useState<string>(params.frameId ?? "gallery-minimal-aluminum");
  const [activeSizeId, setActiveSizeId] = useState<string>(params.sizeId ?? "8x10");
  // P2 RE-OPEN STATE — seed from the persisted matId when the user is
  // re-opening a saved project. The frame-default override below is
  // suppressed in that case so the user's choice is honoured.
  const [activeMatId, setActiveMatId] = useState<string>(params.matId ?? "none");
  const [tab, setTab] = useState<TabKey>("FRAME");

  const [saving, setSaving] = useState(false);
  const viewShotRef = useRef<ViewShot>(null);

  // Load frames / sizes / mats once.
  useEffect(() => {
    (async () => {
      const [f, s, m] = await Promise.all([api.getFrames(), api.getSizes(), api.getMats()]);
      setFrames(f.frames ?? []);
      setSizes(s.sizes ?? []);
      setMats(m.mats ?? []);

      // If the originally requested frame id doesn't exist, gracefully fall
      // back to the first archetype.
      const def = (f.frames ?? []).find((x) => x.id === activeFrameId) ?? (f.frames ?? [])[0];
      if (def) {
        if (def.id !== activeFrameId) setActiveFrameId(def.id);
        // Pair the right default mat for the chosen frame archetype —
        // BUT only for fresh sessions. When the user is re-opening a
        // saved project (projectId present), their persisted matId
        // takes precedence; we never override it. This preserves the
        // mat choice round-trip through gallery → editor → export.
        // Older projects without a saved matId still receive the
        // frame-default fallback (graceful migration).
        if (!params.projectId || !params.matId) {
          const defaultMat = FRAME_DEFAULT_MAT[def.id] ?? "none";
          setActiveMatId(defaultMat);
        }
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Downscale + auto-trim incoming photo (route param path).
  useEffect(() => {
    if (!params.photo) return;
    let cancelled = false;
    (async () => {
      try {
        let uri = params.photo!;
        let aspect = params.aspect ? parseFloat(params.aspect) : photoAspect;
        if (!uri.startsWith("data:")) {
          const r = await ImageManipulator.manipulateAsync(
            uri,
            [{ resize: { width: 3200 } }],
            { compress: 0.9, format: ImageManipulator.SaveFormat.JPEG },
          );
          uri = r.uri;
          aspect = r.width / r.height;
        }
        if (cancelled) return;
        setBusy("normalizing");
        const norm = await normalizePhoto(uri, aspect);
        if (cancelled) return;
        setPhotoUri(norm.uri);
        setPhotoAspect(norm.aspect);
      } catch {}
      finally {
        if (!cancelled) setBusy(null);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const frame = useMemo(
    () => frames.find((f) => f.id === activeFrameId),
    [frames, activeFrameId],
  );
  const size = useMemo(() => sizes.find((s) => s.id === activeSizeId), [sizes, activeSizeId]);
  const mat = useMemo(() => mats.find((m) => m.id === activeMatId), [mats, activeMatId]);

  // When the user switches frame, pair its recommended default mat (only if
  // they haven't deliberately picked one yet).
  const userPickedMatRef = useRef(false);
  useEffect(() => {
    if (!frame || userPickedMatRef.current) return;
    const def = FRAME_DEFAULT_MAT[frame.id];
    if (def && def !== activeMatId) setActiveMatId(def);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeFrameId]);

  const sizeAspect = size ? size.width / size.height : 4 / 5;
  // STABLE preview budget — never depends on frame width / mat width / style.
  // Frame & mat are added OUTSIDE the photo (photo-locked layout), then the
  // composition is uniformly scaled to fit this budget.
  const previewBudgetW = SCREEN_W - 48;
  const previewBudgetH = 380;

  const [busy, setBusy] = useState<"normalizing" | null>(null);

  const pickPhoto = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert("Photo Access Needed", "Please allow photo access to choose an image.");
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: undefined,
      quality: 0.92,
    });
    if (result.canceled || !result.assets?.[0]) return;
    const a = result.assets[0];
    const intrinsicAspect = (a.width ?? 4) / (a.height ?? 5);

    setBusy("normalizing");
    try {
      // 1. Downscale to ≤3200 edge — premium-grade source resolution for
      //    hi-res print exports (16×20 / 24×36 retain detail) while still
      //    keeping the editor snappy.
      let uri = a.uri;
      let aspect = intrinsicAspect;
      if (Math.max(a.width ?? 0, a.height ?? 0) > 3200) {
        const w = a.width ?? 4;
        const h = a.height ?? 5;
        const scale = 3200 / Math.max(w, h);
        const r = await ImageManipulator.manipulateAsync(
          a.uri,
          [{ resize: { width: Math.round(w * scale), height: Math.round(h * scale) } }],
          { compress: 0.9, format: ImageManipulator.SaveFormat.JPEG },
        );
        uri = r.uri;
        aspect = r.width / r.height;
      }
      // 2. Auto-trim any uniform white / transparent borders. This is the
      //    "Ensure crop state updates BEFORE frame + mat rendering so old
      //    padding is not reintroduced" requirement from the brief.
      const norm = await normalizePhoto(uri, aspect);
      setPhotoUri(norm.uri);
      setPhotoAspect(norm.aspect);
    } finally {
      setBusy(null);
    }
  };

  const cropPhoto = () => {
    if (!photoUri) {
      Alert.alert("Add a Photo", "Please choose a photo first.");
      return;
    }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    cropInputBus.set({
      photoUri,
      photoAspect,
      frameAspect: sizeAspect,
    });
    router.push("/crop");
  };

  useFocusEffect(
    useCallback(() => {
      const r = cropResultBus.consume();
      if (r) {
        // Re-normalize the cropped result — the user may have left blank
        // strips at the edges of their crop selection, and we never want
        // those reaching the frame renderer.
        (async () => {
          setBusy("normalizing");
          try {
            const norm = await normalizePhoto(r.uri, r.aspect);
            setPhotoUri(norm.uri);
            setPhotoAspect(norm.aspect);
          } finally {
            setBusy(null);
          }
        })();
      }
    }, []),
  );

  const saveProject = async () => {
    if (!photoUri || !frame || !size) {
      Alert.alert("Add a Photo", "Please choose a photo first.");
      return;
    }
    setSaving(true);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    try {
      let photoBase64 = photoUri;
      if (!photoUri.startsWith("data:")) {
        try {
          const b64 = await FileSystem.readAsStringAsync(photoUri, { encoding: "base64" });
          photoBase64 = `data:image/jpeg;base64,${b64}`;
        } catch {}
      }
      let thumbBase64: string | undefined;
      try {
        const captured = await captureRef(viewShotRef, {
          format: "jpg",
          quality: 0.7,
          result: "base64",
        });
        thumbBase64 = `data:image/jpeg;base64,${captured}`;
      } catch {}
      const matColor = mat?.color ?? frame.matColor;
      const matWidth = mat?.width ?? 0;
      await api.createProject({
        title: frame.name,
        photoBase64,
        photoAspect,
        frameId: frame.id,
        sizeId: size.id,
        matWidth,
        matColor,
        frameWidth: frame.defaultWidth,
        frameColorOverride: null,
        thumbnailBase64: thumbBase64,
        // P2 RE-OPEN STATE — persist the mat selection and presentation
        // format so a future re-open from the gallery restores the
        // exact composition the user saved.
        matId: activeMatId,
        presentationFormat: params.presentationFormat ?? "single",
      });
      Alert.alert("Saved", "Your framed work is in the Studio gallery.");
    } catch {
      Alert.alert("Could not save", "Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const exportToGallery = async () => {
    if (!photoUri || !frame || !size) {
      Alert.alert("Add a Photo", "Please choose a photo first.");
      return;
    }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    const matColorResolved = mat?.color ?? frame.matColor;
    const matWidthResolved = mat?.width ?? 0;
    exportBus.set({
      photoUri,
      photoAspect,
      frame,
      size,
      matColor: matColorResolved,
      matWidth: matWidthResolved,
      frameWidth: frame.defaultWidth,
      // P1 Phase 2 — forward the projectId so the export screen knows
      // to hydrate/persist metadata against this saved project (vs.
      // falling back to the local "last used" slot for fresh sessions).
      projectId: params.projectId,
      // P2 RE-OPEN STATE — pass through the mat selection and the
      // presentation format so the export screen can restore diptych
      // mode (the editor doesn't render it) and the persistence path
      // can store these fields when the user creates the project via
      // the SaveProjectAffordance.
      matId: activeMatId,
      presentationFormat: params.presentationFormat,
    });
    router.push("/export" as any);
  };

  if (!frame || !size) {
    return (
      <View style={[styles.root, styles.center]}>
        <ActivityIndicator color={Colors.accent} />
      </View>
    );
  }

  const matColor = mat?.color ?? frame.matColor;
  const matWidth = mat?.width ?? 0;

  return (
    <View style={styles.root} testID="editor-screen">
      <SafeAreaView edges={["top"]} style={{ backgroundColor: Colors.bg }}>
        <View style={styles.topBar}>
          <TouchableOpacity onPress={() => router.back()} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} testID="editor-close">
            <Ionicons name="close" size={22} color={Colors.textPrimary} />
          </TouchableOpacity>
          <View>
            <Text style={styles.topLabel}>STUDIO</Text>
            <Text style={styles.topTitle} numberOfLines={1}>{frameHybridLabel(frame)}</Text>
          </View>
          <TouchableOpacity
            onPress={cropPhoto}
            style={styles.iconBtn}
            testID="editor-crop"
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons name="crop-outline" size={18} color={Colors.textPrimary} />
          </TouchableOpacity>
        </View>
      </SafeAreaView>

      <View style={styles.previewArea}>
        {/* Calm gallery-wall gradient — never pitch black */}
        <LinearGradient
          colors={["#F8F4ED", "#EBE4D4"]}
          style={StyleSheet.absoluteFill}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
        />
        {!photoUri ? (
          (() => {
            // Size-aware placeholder — uses the SAME calm curve as
            // FramedPhoto (exponent 0.35) so the empty state correctly
            // previews the chosen print size at a restrained, gallery-like
            // scale. A simulated 14% border surrounds the photo window to
            // approximate the framed outer footprint.
            const longest = size ? Math.max(size.width, size.height) : 20;
            const norm = Math.min(1, Math.max(0.1, longest) / 36);
            const sizeScale = Math.pow(norm, 0.35);
            const aspectVal = size ? size.width / size.height : 4 / 5;
            const refLongest = Math.min(previewBudgetW, previewBudgetH) * 0.78;
            const photoLongest = refLongest * sizeScale;
            // 14% added on each side simulates a typical frame+mat stack
            // so the placeholder feels close to the eventual framed outer.
            const outerLongest = photoLongest * 1.14;
            let phW: number;
            let phH: number;
            if (aspectVal >= 1) {
              phW = outerLongest;
              phH = outerLongest / aspectVal;
            } else {
              phH = outerLongest;
              phW = outerLongest * aspectVal;
            }
            return (
              <Animated.View
                layout={LinearTransition.duration(320)}
                style={[styles.pickEmpty, { width: phW, height: phH }]}
              >
                <TouchableOpacity
                  style={styles.pickEmptyInner}
                  onPress={pickPhoto}
                  testID="editor-pick-empty"
                  activeOpacity={0.85}
                >
                  <Ionicons name="images-outline" size={28} color={Colors.accent} />
                  <Text style={styles.pickEmptyTitle}>Add a Photograph</Text>
                  <Text style={styles.pickEmptySub}>
                    {size ? `${size.label} • ${size.group.toUpperCase()}` : "Choose from your gallery to begin."}
                  </Text>
                </TouchableOpacity>
              </Animated.View>
            );
          })()
        ) : (
          <Animated.View
            layout={LinearTransition.duration(320)}
            style={{ alignItems: "center", justifyContent: "center" }}
          >
            <ViewShot
              ref={viewShotRef}
              options={{ format: "png", quality: 1 }}
              style={{ alignItems: "center", justifyContent: "center" }}
            >
              <FramedPhoto
                photoUri={photoUri}
                frame={frame}
                containerWidth={previewBudgetW}
                containerHeight={previewBudgetH}
                aspect={sizeAspect}
                matWidth={matWidth}
                matColor={matColor}
                frameWidth={frame.defaultWidth}
                photoTransform={DEFAULT_PHOTO_TRANSFORM}
                photoAspect={photoAspect}
                photoLockedLayout
                printDimensions={{ width: size.width, height: size.height }}
                showShadow
              />
            </ViewShot>
          </Animated.View>
        )}
        {photoUri && (
          <TouchableOpacity
            onPress={pickPhoto}
            style={styles.changePhotoBtn}
            testID="editor-change-photo"
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
          >
            <Ionicons name="refresh" size={12} color={Colors.textPrimary} />
            <Text style={styles.changePhotoTxt}>CHANGE PHOTO</Text>
          </TouchableOpacity>
        )}

        {/* Calm normalize overlay — appears for ~300–700 ms while we
            auto-trim intrinsic white borders. The user is never blocked
            by trim errors (silent fallback). */}
        {busy === "normalizing" && (
          <View pointerEvents="auto" style={styles.normalizeOverlay}>
            <View style={styles.normalizePill}>
              <ActivityIndicator color={Colors.inkPrimary} size="small" />
              <Text style={styles.normalizePillTxt}>PREPARING ARTWORK</Text>
            </View>
          </View>
        )}
      </View>

      <View style={[styles.panel, { paddingBottom: insets.bottom + 8 }]}>
        <View style={styles.tabRow}>
          {TABS.map((t) => (
            <TouchableOpacity
              key={t}
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                setTab(t);
              }}
              style={[styles.tabBtn, tab === t && styles.tabBtnActive]}
              testID={`editor-tab-${t}`}
            >
              <Text style={[styles.tabTxt, tab === t && styles.tabTxtActive]}>{t}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {tab === "FRAME" && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ paddingHorizontal: 18, gap: 14 }}
          >
            {frames.map((f) => (
              <ArchetypeCard
                key={f.id}
                frame={f}
                selected={f.id === activeFrameId}
                onPress={() => {
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                  setActiveFrameId(f.id);
                  // v2 Scalable Catalogue — log frame use so the "Recently
                  // used" rail in the Library tab is fresh. Fire-and-forget.
                  api.logFrameUse(f.id).catch(() => {});
                }}
              />
            ))}
          </ScrollView>
        )}

        {tab === "MAT" && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ paddingHorizontal: 18, gap: 10 }}
          >
            {mats.map((m) => (
              <MatChip
                key={m.id}
                mat={m}
                selected={m.id === activeMatId}
                onPress={() => {
                  Haptics.selectionAsync().catch(() => {});
                  userPickedMatRef.current = true;
                  setActiveMatId(m.id);
                }}
              />
            ))}
          </ScrollView>
        )}

        {tab === "SIZE" && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ paddingHorizontal: 18, gap: 10, alignItems: "flex-end" }}
          >
            {sizes.map((s) => {
              const active = s.id === activeSizeId;
              const longest = Math.max(s.width, s.height);
              // Proportional chip preview — small prints render tiny, large
              // prints render larger, so the SIZE tab itself communicates
              // the relative scale at a glance.
              const chipMaxEdge = 22 + ((Math.min(longest, 59) - 6) / 53) * 28;
              const sAspect = s.width / s.height;
              const tileW = sAspect >= 1 ? chipMaxEdge : chipMaxEdge * sAspect;
              const tileH = sAspect >= 1 ? chipMaxEdge / sAspect : chipMaxEdge;
              return (
                <TouchableOpacity
                  key={s.id}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setActiveSizeId(s.id);
                  }}
                  style={[styles.sizeOpt, active && styles.sizeOptActive]}
                  testID={`editor-size-${s.id}`}
                >
                  <View style={[styles.sizeShape, { width: tileW, height: tileH }]} />
                  <Text style={[styles.sizeLabel, active && styles.sizeLabelActive]}>
                    {s.label}
                  </Text>
                  <Text style={styles.sizeGroup}>{s.group.toUpperCase()}</Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        )}

        <View style={styles.actionRow}>
          <TouchableOpacity
            onPress={exportToGallery}
            style={[styles.actionBtn, styles.actionSecondary]}
            testID="editor-export"
          >
            <Ionicons name="download-outline" size={14} color={Colors.textPrimary} />
            <Text style={styles.actionSecondaryTxt}>EXPORT</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={saveProject}
            disabled={saving}
            style={[styles.actionBtn, styles.actionPrimary]}
            testID="editor-save"
          >
            {saving ? (
              <ActivityIndicator color={Colors.inkOn} size="small" />
            ) : (
              <>
                <Ionicons name="bookmark" size={14} color={Colors.inkOn} />
                <Text style={styles.actionPrimaryTxt}>SAVE TO STUDIO</Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

// ───────────────────────────────────────────────────────────────────────────
// Frame archetype card — calmer, larger than the previous swatches.
// Shows the frame around a quiet placeholder so its identity reads instantly.
// ───────────────────────────────────────────────────────────────────────────
const ArchetypeCard = React.memo(function ArchetypeCard({
  frame,
  selected,
  onPress,
}: {
  frame: FrameOption;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity
      onPress={onPress}
      style={[styles.archetypeCard, selected && styles.archetypeCardActive]}
      testID={`editor-frame-${frame.id}`}
      activeOpacity={0.85}
    >
      <View style={styles.archetypeFrameBox}>
        <FrameCornerPreview frame={frame} size={96} selected={selected} />
      </View>
      <Text style={[styles.archetypeName, selected && { color: Colors.accent }]} numberOfLines={1}>
        {(frame as any).archetype ?? frame.name}
      </Text>
      <Text style={styles.archetypeCategory} numberOfLines={1}>
        {materialDisplayName((frame as any).material) ?? frame.category.toUpperCase()}
      </Text>
    </TouchableOpacity>
  );
});

// ───────────────────────────────────────────────────────────────────────────
// Mat preset chip — the entire selector for the Mat tab.
// ───────────────────────────────────────────────────────────────────────────
function MatChip({
  mat,
  selected,
  onPress,
}: {
  mat: MatPreset;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity
      onPress={onPress}
      style={[styles.matChip, selected && styles.matChipActive]}
      testID={`editor-mat-${mat.id}`}
      activeOpacity={0.85}
    >
      <View
        style={[
          styles.matSwatch,
          {
            backgroundColor: mat.color ?? "#D8CFC0",
            borderStyle: mat.color ? "solid" : "dashed",
          },
        ]}
      />
      <Text style={[styles.matName, selected && { color: Colors.accent }]} numberOfLines={1}>
        {mat.name}
      </Text>
      {mat.tagline ? (
        <Text style={styles.matTagline} numberOfLines={1}>
          {mat.tagline}
        </Text>
      ) : null}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },
  center: { alignItems: "center", justifyContent: "center" },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: Spacing.lg - 2,
    paddingVertical: Spacing.md - 2,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  },
  topLabel: {
    color: Colors.accent,
    fontFamily: Fonts.bodyMedium,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 2.4,
    textAlign: "center",
  },
  topTitle: {
    color: Colors.textPrimary,
    fontFamily: Fonts.display,
    fontSize: 18,
    fontWeight: "700",
    textAlign: "center",
    marginTop: 2,
  },
  iconBtn: {
    // Sprint 2026-07-17 — 44 px min touch target for iOS accessibility.
    padding: Spacing.sm + 2,
    minWidth: 44,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 8,
    backgroundColor: "rgba(0,0,0,0.04)",
    borderWidth: 1,
    borderColor: Colors.border,
  },
  previewArea: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md + 2,
  },
  pickEmpty: {
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.sm,
    padding: Spacing.md,
    borderRadius: 12,
  },
  pickEmptyInner: {
    flex: 1,
    alignSelf: "stretch",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.sm,
  },
  pickEmptyTitle: {
    color: Colors.textPrimary,
    fontFamily: Fonts.display,
    fontSize: 22,
    fontWeight: "700",
    marginTop: Spacing.xs + 2,
  },
  pickEmptySub: {
    color: Colors.textMuted,
    fontFamily: Fonts.body,
    ...Type.body,
    fontSize: 13,
  },
  changePhotoBtn: {
    // Sprint 2026-07-17 — canonical chip footprint (34 min-height,
    // sm+2 horizontal padding).
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.xs + 2,
    paddingHorizontal: Spacing.md - 4,
    paddingVertical: Spacing.sm,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.78)",
    borderWidth: 1,
    borderColor: Colors.border,
    marginTop: Spacing.md,
    minHeight: 34,
  },
  changePhotoTxt: {
    color: Colors.textPrimary,
    fontFamily: Fonts.bodyMedium,
    ...Type.chipLabel,
    fontSize: 11,
    letterSpacing: 1.6,
  },
  normalizeOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(244,239,230,0.65)",
  },
  normalizePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: Colors.bg,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
  },
  normalizePillTxt: {
    color: Colors.textPrimary,
    fontFamily: Fonts.bodyMedium,
    fontSize: 11,
    letterSpacing: 1.8,
  },
  panel: {
    backgroundColor: Colors.surface,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    paddingTop: Spacing.sm + 2,
  },
  tabRow: {
    flexDirection: "row",
    justifyContent: "space-around",
    paddingHorizontal: Spacing.md - 2,
    paddingBottom: Spacing.sm + 2,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
    marginBottom: Spacing.md - 2,
  },
  tabBtn: {
    // Sprint 2026-07-17 — 44 px min touch target.
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.sm,
    minHeight: 44,
    justifyContent: "center",
  },
  tabBtnActive: { borderBottomWidth: 2, borderBottomColor: Colors.accent },
  tabTxt: {
    color: Colors.textSecondary,
    fontFamily: Fonts.bodyMedium,
    ...Type.tab,
    fontSize: 11,
    letterSpacing: 2,
    textTransform: "uppercase",
  },
  tabTxtActive: { color: Colors.accent, fontWeight: "700" },
  // archetype card
  archetypeCard: {
    width: 124,
    padding: Spacing.sm + 4,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.bg,
    alignItems: "center",
  },
  archetypeCardActive: { borderColor: Colors.accent, borderWidth: 2 },
  archetypeFrameBox: {
    width: 96,
    height: 96,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: Spacing.sm + 2,
  },
  archetypeName: {
    color: Colors.textPrimary,
    fontFamily: Fonts.bodyMedium,
    ...Type.chipLabel,
    fontSize: 12,
    letterSpacing: 0.4,
  },
  archetypeCategory: {
    color: Colors.textMuted,
    fontFamily: Fonts.body,
    ...Type.caption,
    fontSize: 10,
    letterSpacing: 1.6,
    marginTop: 2,
    textTransform: "uppercase",
  },
  // mat chip
  matChip: {
    minWidth: 132,
    padding: Spacing.sm + 4,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.bg,
    alignItems: "center",
    gap: Spacing.xs + 2,
  },
  matChipActive: { borderColor: Colors.accent, borderWidth: 2 },
  matSwatch: {
    width: 64,
    height: 40,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
  },
  matName: {
    color: Colors.textPrimary,
    fontFamily: Fonts.bodyMedium,
    ...Type.chipLabel,
    fontSize: 11,
    letterSpacing: 0.4,
  },
  matTagline: {
    color: Colors.textMuted,
    fontFamily: Fonts.body,
    ...Type.caption,
    fontSize: 10,
    letterSpacing: 0.4,
    textAlign: "center",
  },
  // size card
  sizeOpt: {
    minWidth: 78,
    padding: Spacing.sm + 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: "center",
    backgroundColor: Colors.bg,
  },
  sizeOptActive: { borderColor: Colors.accent },
  sizeShape: { borderWidth: 1, borderColor: Colors.borderStrong, marginBottom: 8 },
  sizeLabel: {
    color: Colors.textSecondary,
    fontFamily: Fonts.bodyMedium,
    fontSize: 11,
  },
  sizeLabelActive: { color: Colors.accent },
  sizeGroup: {
    color: Colors.textMuted,
    fontFamily: Fonts.body,
    fontSize: 8,
    letterSpacing: 1.4,
    marginTop: 2,
  },
  // action row
  actionRow: {
    flexDirection: "row",
    gap: 10,
    paddingHorizontal: 18,
    paddingTop: 14,
  },
  actionBtn: {
    flex: 1,
    paddingVertical: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  actionPrimary: { backgroundColor: Colors.inkPrimary },
  actionPrimaryTxt: {
    color: Colors.inkOn,
    fontFamily: Fonts.bodySemibold,
    fontSize: 11,
    letterSpacing: 2,
  },
  actionSecondary: {
    backgroundColor: "transparent",
    borderWidth: 1,
    borderColor: Colors.borderStrong,
  },
  actionSecondaryTxt: {
    color: Colors.textPrimary,
    fontFamily: Fonts.bodyMedium,
    fontSize: 11,
    letterSpacing: 2,
  },
});
