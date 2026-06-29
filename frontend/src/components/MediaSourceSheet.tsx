/**
 * MediaSourceSheet — gallery-themed bottom-sheet that asks the
 * user where the next image should come from. Renders the
 * "Launch Camera" tile FIRST (index 0) above the gallery card so
 * a live wall capture is always one tap away, then falls back to
 * the device library for previously-shot photos.
 *
 * Used by:
 *   • AI Interior Designer  (`src/screens/AIDesigner.tsx`)
 *   • Custom Studio         (`app/custom-studio.tsx`)
 *
 * Design intent:
 *   The host screen tells us what "asset kind" is being picked
 *   (Wall / Artwork / Room) so we can theme the copy without the
 *   sheet needing to know about the caller's domain.
 */
import React, { useEffect, useRef } from "react";
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Animated,
  Easing,
  Pressable,
  Platform,
  StatusBar,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";

export type MediaSource = "camera" | "library";

type Props = {
  visible: boolean;
  /** Headline that describes the asset (e.g. "Wall photo", "Artwork"). */
  assetLabel: string;
  /** Optional one-line caption shown under the headline. */
  assetHint?: string;
  onSelect: (source: MediaSource) => void;
  onClose: () => void;
};

export default function MediaSourceSheet({
  visible,
  assetLabel,
  assetHint,
  onSelect,
  onClose,
}: Props): React.ReactElement {
  // Slide + fade animation. We treat the modal mount as the entry
  // point so the underlying screen never freezes on a black panel.
  const anim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      Animated.timing(anim, {
        toValue: 1,
        duration: 220,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    } else {
      anim.setValue(0);
    }
  }, [visible, anim]);

  const handleSelect = (source: MediaSource) => {
    // Animate out, then dispatch. Keeps the sheet feeling responsive
    // when the next native dialog (camera / picker) takes a beat.
    Animated.timing(anim, {
      toValue: 0,
      duration: 160,
      useNativeDriver: true,
    }).start(() => onSelect(source));
  };

  const handleClose = () => {
    Animated.timing(anim, {
      toValue: 0,
      duration: 160,
      useNativeDriver: true,
    }).start(() => onClose());
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={handleClose}
    >
      <StatusBar barStyle="light-content" />
      <Animated.View
        style={[
          styles.backdrop,
          { opacity: anim },
        ]}
      >
        <Pressable
          accessibilityLabel="Dismiss media picker"
          style={StyleSheet.absoluteFillObject}
          onPress={handleClose}
        />
        <Animated.View
          style={[
            styles.sheet,
            {
              transform: [
                {
                  translateY: anim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [320, 0],
                  }),
                },
              ],
            },
          ]}
        >
          <View style={styles.handleBar} />
          <Text style={styles.title}>{assetLabel}</Text>
          {assetHint ? <Text style={styles.subtitle}>{assetHint}</Text> : null}

          {/* ── Action grid: Launch Camera FIRST, then Library ── */}
          <View style={styles.grid}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Launch Camera"
              onPress={() => handleSelect("camera")}
              activeOpacity={0.85}
              style={[styles.tile, styles.tileCamera]}
              testID="media-source-camera"
            >
              <View style={styles.iconBubble}>
                <Ionicons name="camera" size={26} color={ACCENT} />
              </View>
              <Text style={styles.tileTitle}>Launch Camera</Text>
              <Text style={styles.tileBody}>
                Capture a fresh shot of your wall in true-to-life lighting.
              </Text>
              <View style={styles.tilePill}>
                <Ionicons name="flash" size={12} color={ACCENT} />
                <Text style={styles.tilePillTxt}>Live shutter</Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Choose from Library"
              onPress={() => handleSelect("library")}
              activeOpacity={0.85}
              style={[styles.tile, styles.tileLibrary]}
              testID="media-source-library"
            >
              <View style={styles.iconBubble}>
                <Ionicons name="images" size={26} color={ACCENT} />
              </View>
              <Text style={styles.tileTitle}>Choose from Library</Text>
              <Text style={styles.tileBody}>
                Pick an existing photo from your camera roll or albums.
              </Text>
              <View style={styles.tilePill}>
                <Ionicons name="folder-open" size={12} color={ACCENT} />
                <Text style={styles.tilePillTxt}>Gallery</Text>
              </View>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Cancel"
            onPress={handleClose}
            style={styles.cancelBtn}
            testID="media-source-cancel"
          >
            <Text style={styles.cancelTxt}>Cancel</Text>
          </TouchableOpacity>
        </Animated.View>
      </Animated.View>
    </Modal>
  );
}

const ACCENT = "#D6B475";
const INK = "#F2F1EE";
const MUTED = "#9AA0A6";
const SURFACE = "#16181B";
const SURFACE_HI = "#1E2125";
const BORDER = "#2A2D32";

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.62)",
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: SURFACE,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: Platform.OS === "ios" ? 32 : 22,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: BORDER,
    boxShadow: "0 -12px 32px rgba(0,0,0,0.45)",
  },
  handleBar: {
    alignSelf: "center",
    width: 44,
    height: 4,
    borderRadius: 2,
    backgroundColor: "#3A3D43",
    marginBottom: 12,
  },
  title: {
    color: INK,
    fontSize: 17,
    fontWeight: "600",
    textAlign: "center",
    letterSpacing: 0.2,
  },
  subtitle: {
    color: MUTED,
    fontSize: 12,
    textAlign: "center",
    marginTop: 4,
    marginBottom: 18,
  },
  grid: {
    flexDirection: "row",
    gap: 12,
    marginTop: 6,
  },
  tile: {
    flex: 1,
    minHeight: 168,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: BORDER,
    backgroundColor: SURFACE_HI,
    justifyContent: "space-between",
  },
  tileCamera: {
    // Premium translucent treatment — golden inner ring + subtle
    // glow so the camera tile reads as the lead action.
    borderColor: "rgba(214, 180, 117, 0.55)",
    backgroundColor: "rgba(214, 180, 117, 0.08)",
    boxShadow: "0 4px 18px rgba(214, 180, 117, 0.18)",
  },
  tileLibrary: {
    backgroundColor: SURFACE_HI,
  },
  iconBubble: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(214, 180, 117, 0.12)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(214, 180, 117, 0.35)",
  },
  tileTitle: {
    color: INK,
    fontSize: 15,
    fontWeight: "600",
    marginTop: 14,
  },
  tileBody: {
    color: MUTED,
    fontSize: 11.5,
    lineHeight: 16,
    marginTop: 4,
  },
  tilePill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(214, 180, 117, 0.12)",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    marginTop: 10,
  },
  tilePillTxt: {
    color: ACCENT,
    fontSize: 10.5,
    fontWeight: "600",
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  cancelBtn: {
    marginTop: 18,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: "center",
    backgroundColor: "transparent",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: BORDER,
  },
  cancelTxt: {
    color: MUTED,
    fontSize: 14,
    fontWeight: "500",
  },
});
