import React from "react";
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  StatusBar,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";

import FramedPhoto, { DEFAULT_PHOTO_TRANSFORM } from "@/src/components/FramedPhoto";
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
 * Sister modal to FullScreenInteriorPreview:
 *   • Frame Only mode → this component (artwork on preset chrome)
 *   • In Spaces mode  → FullScreenInteriorPreview (artwork on backplate)
 *
 * Both modals share the same:
 *   • Top-left close affordance
 *   • Calm backdrop convention
 *   • Letterboxed, generously-inset stage
 *
 * The user explicitly asked for swipe-between-modes to NOT be built;
 * each modal is opened independently from its corresponding dock
 * affordance. Closing returns to the dock with no state churn.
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

  // Generous inset so the artwork reads against a calm field, not the
  // screen edges. We letterbox to the size's natural aspect (the print
  // aspect, w/h) inside the available viewport (minus top safe-area
  // for the close button + a comfortable bottom rim).
  const TOP_RIM = insets.top + 60;
  const BOT_RIM = insets.bottom + 40;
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

        <View
          style={[styles.stage, { width: stageW, height: stageH }]}
          testID="fullscreen-frame-stage"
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
