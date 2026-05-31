import React, { useEffect, useRef, useState } from "react";
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  StatusBar,
  Animated,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";

import FramedPhoto, { DEFAULT_PHOTO_TRANSFORM } from "@/src/components/FramedPhoto";
import CompareTogglePill from "@/src/components/export/CompareTogglePill";
import OriginalPreview from "@/src/components/export/OriginalPreview";
import type { ExportPreset } from "@/src/lib/exportPresets";
import type { FrameOption, SizePreset } from "@/src/lib/api";
import type { PhotoTransform } from "@/src/components/FramedPhoto";

/**
 * FullScreenFramePreview — EXPORT EXPERIENCE REWORK companion to
 * FullScreenInteriorPreview. Renders just the framed artwork on a
 * clean preset background — no interior context, no chrome — so the
 * user can judge frame realism, scale, and crop at maximum visual
 * clarity on a phone.
 *
 * STABILIZATION PASS — added BEFORE/AFTER segmented control inside
 * the modal so users can audition their source photo against the
 * framed composition at full-screen scale. The visual contract is
 * identical to the export screen's on-canvas toggle:
 *   • AFTER  → framed presentation (FramedPhoto over preset chrome)
 *   • BEFORE → bare source photo at natural aspect (OriginalPreview)
 *
 * The toggle is preview-only and does NOT affect what gets exported;
 * the framed AFTER composition is the source of truth for share/save
 * regardless of which segment is selected here.
 *
 * Sister modal to FullScreenInteriorPreview:
 *   • Frame Only mode → this component (artwork on preset chrome)
 *   • In Spaces mode  → FullScreenInteriorPreview (artwork on backplate)
 */
type Props = {
  visible: boolean;
  onClose: () => void;
  /** The active export preset — drives backdrop colour + ink tones. */
  preset: ExportPreset;
  photoUri: string;
  photoAspect: number;
  frame: FrameOption;
  size: SizePreset;
  matColor: string;
  matWidth: number;
  frameWidth: number;
  /** User's editor crop / pan / zoom — preserved in the fullscreen. */
  photoTransform?: PhotoTransform;
};

export default function FullScreenFramePreview({
  visible,
  onClose,
  preset,
  photoUri,
  photoAspect,
  frame,
  size,
  matColor,
  matWidth,
  frameWidth,
  photoTransform,
}: Props) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();

  // ─── Before/After toggle state ───────────────────────────────────
  // Mirrors the on-canvas pill on the export screen. Defaults to
  // AFTER (comparing=false) every time the modal opens — closing
  // and reopening re-orients the user to the framed view first.
  const [comparing, setComparing] = useState(false);
  const compareFade = useRef(new Animated.Value(0)).current; // 0=After, 1=Before

  useEffect(() => {
    // Reset to AFTER whenever the modal becomes visible so the user
    // always lands on the framed composition first. Without this, a
    // user who left the modal in BEFORE mode would re-enter still in
    // BEFORE — confusing on what is fundamentally a "review the
    // framed work" surface.
    if (visible) {
      setComparing(false);
      compareFade.setValue(0);
    }
  }, [visible, compareFade]);

  const selectBefore = () => {
    setComparing((prev) => {
      if (prev) return prev;
      Animated.timing(compareFade, {
        toValue: 1,
        duration: 280,
        useNativeDriver: true,
      }).start();
      return true;
    });
  };
  const selectAfter = () => {
    setComparing((prev) => {
      if (!prev) return prev;
      Animated.timing(compareFade, {
        toValue: 0,
        duration: 280,
        useNativeDriver: true,
      }).start();
      return false;
    });
  };

  // Generous inset so the artwork reads against a calm field, not the
  // screen edges. We letterbox to the size's natural aspect (the print
  // aspect, w/h) inside the available viewport (minus top safe-area
  // for the close button + a comfortable bottom rim).
  // STABILIZATION PASS — bottom rim bumped from 40 → 80 so the new
  // CompareTogglePill (rendered at the bottom of the stage) sits in
  // breathing space rather than clipping the artwork's footprint.
  const TOP_RIM = insets.top + 60;
  const BOT_RIM = insets.bottom + 80;
  const SIDE_RIM = 24;
  const usableW = width - SIDE_RIM * 2;
  const usableH = height - TOP_RIM - BOT_RIM;
  const sizeAspect = (size.width ?? 1) / Math.max(0.01, size.height ?? 1);

  // Fit the framed work inside (usableW, usableH) preserving sizeAspect.
  let stageW: number;
  let stageH: number;
  const viewportAspect = usableW / Math.max(1, usableH);
  if (sizeAspect >= viewportAspect) {
    stageW = usableW;
    stageH = usableW / sizeAspect;
  } else {
    stageH = usableH;
    stageW = usableH * sizeAspect;
  }

  // Soft shadow shape matched to the export-screen preview so the
  // OriginalPreview's lightened shadow reads consistently here too.
  const shadow = {
    color: "#000",
    opacity: 0.16,
    radius: 18,
    offsetY: 8,
  };

  return (
    <Modal
      visible={visible}
      animationType="fade"
      transparent={false}
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <StatusBar barStyle="dark-content" />
      <View
        style={[styles.root, { backgroundColor: preset.chromeBg }]}
        testID="fullscreen-frame-preview"
      >
        {/* Title — quietly orients the user without competing with the
            artwork. Echoes the export header's editorial typography. */}
        <View
          style={[
            styles.topLabel,
            { top: insets.top + 18 },
          ]}
          pointerEvents="none"
        >
          <Text style={[styles.topLabelKicker, { color: preset.ink.secondary }]}>
            PREVIEW
          </Text>
          <Text style={[styles.topLabelTitle, { color: preset.ink.primary }]} numberOfLines={1}>
            {frame.name}
            {size.label ? `  ·  ${size.label}` : ""}
          </Text>
        </View>

        {/* STAGE — two absolutely-positioned layers cross-fading via
            opacity. AFTER (framed) is the default; BEFORE (bare
            photo) appears when the user taps the segmented control.
            Both layers occupy the SAME stageW × stageH bounds so the
            crossfade reads as "lifting the frame off the photo"
            rather than a layout swap. */}
        <View
          style={[styles.stage, { width: stageW, height: stageH }]}
          testID="fullscreen-frame-stage"
        >
          {/* AFTER — framed composition. Fades OUT to 0 when BEFORE
              is selected. pointerEvents=none so touches always reach
              the pill below regardless of which layer is on top. */}
          <Animated.View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFillObject,
              {
                opacity: compareFade.interpolate({
                  inputRange: [0, 1],
                  outputRange: [1, 0],
                }),
              },
            ]}
            testID="fullscreen-frame-after-layer"
          >
            <FramedPhoto
              photoUri={photoUri}
              frame={frame}
              containerWidth={stageW}
              containerHeight={stageH}
              aspect={sizeAspect}
              matWidth={matWidth}
              matColor={matColor}
              frameWidth={frameWidth}
              photoAspect={photoAspect}
              photoTransform={photoTransform ?? DEFAULT_PHOTO_TRANSFORM}
              photoLockedLayout
              showShadow
              showGlassReflection
            />
          </Animated.View>

          {/* BEFORE — bare source photo at natural aspect on the
              preset chrome. Same OriginalPreview component the export
              screen uses for its on-canvas BEFORE layer so visual
              language is identical across both surfaces. */}
          <Animated.View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFillObject,
              { opacity: compareFade },
            ]}
            testID="fullscreen-frame-before-layer"
          >
            <OriginalPreview
              preset={preset}
              budgetW={stageW}
              budgetH={stageH}
              shadow={shadow}
              photoUri={photoUri}
              photoAspect={photoAspect}
            />
          </Animated.View>
        </View>

        {/* SEGMENTED CONTROL — same component the export screen uses,
            sized to sit centered above the bottom safe-area inset.
            The pill itself is absolutely positioned by its own
            wrapper; we render a sized View here for layout-only
            reservation so the stage above doesn't overflow into it.
            
            STABILIZATION PASS — Independent state + idempotent
            select* helpers (matching the export screen's
            functional-setter contract) so tapping the same segment
            twice is a true no-op, never a state oscillation. */}
        <View
          style={[
            styles.pillDock,
            { bottom: insets.bottom + 18 },
          ]}
          pointerEvents="box-none"
        >
          <CompareTogglePill
            preset={preset}
            comparing={comparing}
            onSelectBefore={selectBefore}
            onSelectAfter={selectAfter}
          />
        </View>

        <TouchableOpacity
          onPress={onClose}
          activeOpacity={0.85}
          style={[
            styles.closeBtn,
            { top: insets.top + 12, left: 14 },
          ]}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          accessibilityLabel="Close preview"
          testID="fullscreen-frame-close"
        >
          <Ionicons name="close" size={22} color="#1A1817" />
        </TouchableOpacity>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  stage: {
    alignItems: "center",
    justifyContent: "center",
  },
  // CompareTogglePill positions itself absolutely via its own wrap
  // (bottom:14, left:0, right:0). We render a relative dock at the
  // intended y-position so safe-area math is applied here in the
  // modal, and the pill renders normally on top.
  pillDock: {
    position: "absolute",
    left: 0,
    right: 0,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  closeBtn: {
    position: "absolute",
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.92)",
    boxShadow: "0px 1px 4px 0px rgba(0,0,0,0.18)",
  },
  topLabel: {
    position: "absolute",
    alignSelf: "center",
    alignItems: "center",
  },
  topLabelKicker: {
    fontSize: 10,
    letterSpacing: 2.4,
    marginBottom: 2,
  },
  topLabelTitle: {
    fontSize: 14,
    letterSpacing: 0.3,
  },
});
