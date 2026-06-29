/**
 * SaveProjectSheet — name-this-project bottom modal used by
 * TemplateCanvas to persist a Designer Pro workspace.
 *
 * Sprint 2026-06-29 (P1) — pairs with the
 * `/api/designer-projects` CRUD added in `server.py`.
 *
 * Keeps the surface intentionally minimal: just a name input + a
 * "Save" CTA. The host screen owns the actual project payload
 * (template id, frame style, mat hex, canvas layout) — this sheet
 * only collects the human-readable label.
 */
import React, { useEffect, useRef, useState } from "react";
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
  KeyboardAvoidingView,
  TextInput,
  ActivityIndicator,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";

type Props = {
  visible: boolean;
  /** Pre-fills the name input — used when re-saving an existing
   *  project so the user can quickly confirm "Update" without
   *  retyping. */
  initialName?: string;
  /** When provided, the sheet shows "Update Project" in the CTA
   *  to disambiguate fresh-create from re-save. */
  isUpdate?: boolean;
  busy?: boolean;
  onSubmit: (name: string) => void;
  onClose: () => void;
};

export default function SaveProjectSheet({
  visible,
  initialName,
  isUpdate,
  busy,
  onSubmit,
  onClose,
}: Props): React.ReactElement {
  const [name, setName] = useState<string>(initialName || "");
  const anim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      setName(initialName || "");
      Animated.timing(anim, {
        toValue: 1,
        duration: 220,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    } else {
      anim.setValue(0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const trimmed = name.trim();
  const canSubmit = trimmed.length > 0 && !busy;

  const submit = () => {
    if (!canSubmit) return;
    onSubmit(trimmed);
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <Animated.View style={[styles.backdrop, { opacity: anim }]}>
          <Pressable
            accessibilityLabel="Dismiss save project"
            style={StyleSheet.absoluteFillObject}
            onPress={onClose}
          />
          <Animated.View
            style={[
              styles.sheet,
              {
                transform: [
                  {
                    translateY: anim.interpolate({
                      inputRange: [0, 1],
                      outputRange: [240, 0],
                    }),
                  },
                ],
              },
            ]}
          >
            <View style={styles.handleBar} />
            <View style={styles.titleRow}>
              <View style={styles.titleBubble}>
                <Ionicons name="bookmark" size={18} color={ACCENT} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.title}>
                  {isUpdate ? "Update project" : "Save to projects"}
                </Text>
                <Text style={styles.subtitle}>
                  Saved workspaces appear in your Projects tab — load
                  them anytime to keep iterating.
                </Text>
              </View>
            </View>

            <Text style={styles.label}>Project name</Text>
            <TextInput
              testID="save-project-name-input"
              value={name}
              onChangeText={setName}
              placeholder="e.g. Living Room Gallery"
              placeholderTextColor={MUTED}
              style={styles.input}
              maxLength={80}
              autoFocus
              returnKeyType="done"
              onSubmitEditing={submit}
              editable={!busy}
            />

            <View style={styles.btnRow}>
              <TouchableOpacity
                onPress={onClose}
                style={[styles.btn, styles.btnGhost]}
                disabled={busy}
                activeOpacity={0.85}
                testID="save-project-cancel"
              >
                <Text style={styles.btnGhostTxt}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={submit}
                style={[
                  styles.btn,
                  styles.btnPrimary,
                  !canSubmit && styles.btnDisabled,
                ]}
                disabled={!canSubmit}
                activeOpacity={0.9}
                testID="save-project-submit"
              >
                {busy ? (
                  <ActivityIndicator color="#0E0F10" size="small" />
                ) : (
                  <>
                    <Ionicons
                      name={isUpdate ? "sync" : "bookmark"}
                      size={16}
                      color="#0E0F10"
                    />
                    <Text style={styles.btnPrimaryTxt}>
                      {isUpdate ? "Update project" : "Save project"}
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </Animated.View>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const ACCENT = "#D6B475";
const INK = "#F2F1EE";
const MUTED = "#9AA0A6";
const SURFACE = "#16181B";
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
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: Platform.OS === "ios" ? 36 : 24,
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
    marginBottom: 16,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    marginBottom: 18,
  },
  titleBubble: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(214, 180, 117, 0.12)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(214, 180, 117, 0.35)",
  },
  title: {
    color: INK,
    fontSize: 16,
    fontWeight: "600",
    letterSpacing: 0.2,
  },
  subtitle: {
    color: MUTED,
    fontSize: 12,
    marginTop: 3,
    lineHeight: 16,
  },
  label: {
    color: MUTED,
    fontSize: 11,
    fontWeight: "600",
    letterSpacing: 1.2,
    textTransform: "uppercase",
    marginBottom: 8,
  },
  input: {
    backgroundColor: "#1E2125",
    color: INK,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: BORDER,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: Platform.OS === "ios" ? 14 : 10,
    fontSize: 15,
  },
  btnRow: {
    flexDirection: "row",
    gap: 12,
    marginTop: 20,
  },
  btn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 14,
    borderRadius: 12,
  },
  btnGhost: {
    backgroundColor: "transparent",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: BORDER,
  },
  btnGhostTxt: {
    color: MUTED,
    fontSize: 14,
    fontWeight: "500",
  },
  btnPrimary: {
    backgroundColor: ACCENT,
  },
  btnDisabled: {
    opacity: 0.4,
  },
  btnPrimaryTxt: {
    color: "#0E0F10",
    fontSize: 14,
    fontWeight: "700",
    letterSpacing: 0.3,
  },
});
