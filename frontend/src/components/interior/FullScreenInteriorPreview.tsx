import React from "react";
import {
  Modal,
  View,
  StyleSheet,
  TouchableOpacity,
  StatusBar,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";

import InteriorPreview from "@/src/components/interior/InteriorPreview";
import type { InteriorEnvironment } from "@/src/lib/interiorEnvironments";
import type { FrameOption, SizePreset } from "@/src/lib/api";

/**
 * FullScreenInteriorPreview — INTERIOR FAILURE-REVIEW REMEDIATION.
 *
 * A distraction-free, full-viewport modal that lets the user judge
 * the realism of their framed work on the chosen interior backplate
 * WITHOUT any surrounding chrome:
 *   • No export controls
 *   • No environment picker
 *   • No bottom dock
 *   • No header
 *   • No backdrop text
 *
 * Just a single CLOSE affordance (top-left X, inside the safe area)
 * over the rendered InteriorPreview. The composite fills the viewport
 * with subtle letterboxing so the backplate's natural aspect is
 * never distorted.
 *
 * Mounted as a React Native `Modal` with a transparent backdrop so
 * the export screen's state remains intact behind it — closing simply
 * returns the user to the dock they came from with no state churn.
 */
type Props = {
  visible: boolean;
  onClose: () => void;
  environment: InteriorEnvironment;
  photoUri: string;
  photoAspect: number;
  frame: FrameOption;
  size: SizePreset;
  matColor: string;
  matWidth: number;
  frameWidth: number;
};

export default function FullScreenInteriorPreview({
  visible,
  onClose,
  environment,
  photoUri,
  photoAspect,
  frame,
  size,
  matColor,
  matWidth,
  frameWidth,
}: Props) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();

  // Letterbox-fit the backplate aspect inside the full viewport
  // — never stretch. Use generous insets so the artwork is judged
  // against a calm field, not jammed to the screen edges.
  const envAspect = environment.imageAspect;
  const usableW = width;
  const usableH = height;
  const viewportAspect = usableW / Math.max(1, usableH);
  let renderW: number;
  let renderH: number;
  if (envAspect >= viewportAspect) {
    renderW = usableW;
    renderH = usableW / envAspect;
  } else {
    renderH = usableH;
    renderW = usableH * envAspect;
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
      <View style={styles.root} testID="fullscreen-interior-preview">
        <View style={styles.stage}>
          <InteriorPreview
            environment={environment}
            photoUri={photoUri}
            photoAspect={photoAspect}
            frame={frame}
            size={size}
            matColor={matColor}
            matWidth={matWidth}
            frameWidth={frameWidth}
            containerWidth={renderW}
            zoom={1.55 /* REALISM-RECOVERY — tighter crop in fullscreen */}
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
          testID="fullscreen-interior-close"
        >
          <Ionicons name="close" size={22} color="#1A1817" />
        </TouchableOpacity>
        {/* Render the height marker so the InteriorPreview has the
            correct rendered height (we already pass containerWidth,
            but the View needs explicit dimensions for the boxShadow
            to project correctly). */}
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            width: renderW,
            height: renderH,
          }}
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    // Calm, restrained backdrop — slight off-white so the modal does
    // not feel like a "blank page" while keeping the artwork the hero.
    backgroundColor: "#EEE8DC",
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
    // Tiny shadow so the close affordance reads above the composite
    // without being heavy. Cross-platform via boxShadow.
    boxShadow: "0px 1px 4px 0px rgba(0,0,0,0.18)",
  },
});
