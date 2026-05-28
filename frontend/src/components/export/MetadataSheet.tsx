import React, { memo, useEffect, useState } from "react";
import {
  Modal,
  View,
  Text,
  TextInput,
  StyleSheet,
  TouchableOpacity,
  TouchableWithoutFeedback,
  KeyboardAvoidingView,
  Platform,
  Keyboard,
  ScrollView,
} from "react-native";

import { Fonts } from "@/src/lib/theme";
import type { ExportPreset } from "@/src/lib/exportPresets";
import type { PlacardMetadata } from "@/src/lib/placardMetadata";
import { normalizePlacardMetadata } from "@/src/lib/placardMetadata";

/**
 * MetadataSheet — quiet bottom-sheet for editing the optional editorial
 * metadata that appears on the collector placard.
 *
 * Four restrained inputs (Title, Year, Edition, Collection) — every
 * field is OPTIONAL. The sheet's tone matches the export screen's
 * museum-label aesthetic: hairline rules, small-caps labels, generous
 * breathing room, no decorative chrome.
 *
 * Pattern: TouchableWithoutFeedback dismisses the keyboard on tap-out.
 * KeyboardAvoidingView lifts the sheet on iOS focus. Done button
 * commits the values back to the parent via onSave. Cancel discards
 * the in-flight edits and closes.
 *
 * Adapts subtly to the active export preset's ink palette so the sheet
 * reads coherently on light + warm + neutral backgrounds. The sheet
 * itself sits on chromeBg, never on canvas — its job is editorial
 * authoring, not artwork presentation.
 */
type MetadataSheetProps = {
  visible: boolean;
  preset: ExportPreset;
  /** The CURRENT committed values — used to seed the inputs whenever
   *  the sheet opens. */
  value: PlacardMetadata;
  onSave: (next: PlacardMetadata) => void;
  onCancel: () => void;
};

function MetadataSheet({ visible, preset, value, onSave, onCancel }: MetadataSheetProps) {
  // Local draft state — keeps the inputs responsive without flushing
  // to the parent on every keystroke (would otherwise re-render the
  // entire export canvas + placard on every character).
  const [draft, setDraft] = useState<PlacardMetadata>(value);

  // Re-seed the draft whenever the sheet OPENS so cancelled edits
  // from a previous session don't leak into the next open.
  useEffect(() => {
    if (visible) setDraft(value);
  }, [visible, value]);

  const handleSave = () => {
    Keyboard.dismiss();
    onSave(normalizePlacardMetadata(draft));
  };

  const handleCancel = () => {
    Keyboard.dismiss();
    onCancel();
  };

  const update = (field: keyof PlacardMetadata) => (text: string) => {
    setDraft((prev) => ({ ...prev, [field]: text }));
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={handleCancel}
      statusBarTranslucent
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.scrim}
      >
        {/* Tap-out region — dismisses the sheet without saving. */}
        <TouchableWithoutFeedback onPress={handleCancel}>
          <View style={styles.scrimTouch} />
        </TouchableWithoutFeedback>

        <View
          style={[
            styles.sheet,
            {
              backgroundColor: preset.chromeBg,
              borderTopColor: preset.ink.border,
            },
          ]}
        >
          {/* Header — hairline-divided, museum-label tone. */}
          <View
            style={[
              styles.header,
              { borderBottomColor: preset.ink.border },
            ]}
          >
            <TouchableOpacity onPress={handleCancel} hitSlop={8}>
              <Text
                style={[
                  styles.actionLabel,
                  { color: preset.ink.secondary },
                ]}
              >
                CANCEL
              </Text>
            </TouchableOpacity>

            <Text style={[styles.headerTitle, { color: preset.ink.primary }]}>
              Editorial Metadata
            </Text>

            <TouchableOpacity onPress={handleSave} hitSlop={8}>
              <Text
                style={[
                  styles.actionLabel,
                  {
                    color: preset.ink.primary,
                    fontFamily: Fonts.bodySemibold,
                  },
                ]}
              >
                DONE
              </Text>
            </TouchableOpacity>
          </View>

          <ScrollView
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
          >
            <Text
              style={[
                styles.helperCaption,
                { color: preset.ink.secondary },
              ]}
            >
              All fields are optional. Leave blank for a quiet inventory
              card. Fill any of them to compose an exhibition label.
            </Text>

            <Field
              label="ARTWORK TITLE"
              hint="e.g. Light Falling on Eastern Slopes"
              value={draft.title ?? ""}
              onChangeText={update("title")}
              preset={preset}
              autoFocus
              maxLength={80}
              testID="metadata-title"
            />

            <Field
              label="YEAR"
              hint="e.g. 2024 or c. 1995"
              value={draft.year ?? ""}
              onChangeText={update("year")}
              preset={preset}
              maxLength={20}
              testID="metadata-year"
            />

            <Field
              label="EDITION"
              hint="e.g. 12 / 100 or Artist Proof"
              value={draft.edition ?? ""}
              onChangeText={update("edition")}
              preset={preset}
              maxLength={40}
              testID="metadata-edition"
            />

            <Field
              label="COLLECTION"
              hint="e.g. Carpathian Studies"
              value={draft.collection ?? ""}
              onChangeText={update("collection")}
              preset={preset}
              maxLength={60}
              testID="metadata-collection"
            />

            <View style={{ height: 24 }} />
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

type FieldProps = {
  label: string;
  hint?: string;
  value: string;
  onChangeText: (t: string) => void;
  preset: ExportPreset;
  autoFocus?: boolean;
  maxLength?: number;
  testID?: string;
};

function Field({
  label,
  hint,
  value,
  onChangeText,
  preset,
  autoFocus,
  maxLength,
  testID,
}: FieldProps) {
  return (
    <View style={styles.field}>
      <Text style={[styles.fieldLabel, { color: preset.ink.secondary }]}>
        {label}
      </Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        style={[
          styles.input,
          {
            color: preset.ink.primary,
            borderBottomColor: preset.ink.border,
          },
        ]}
        placeholder={hint}
        placeholderTextColor={preset.ink.secondary + "80"}
        autoFocus={autoFocus}
        maxLength={maxLength}
        returnKeyType="done"
        testID={testID}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  scrim: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.32)",
    justifyContent: "flex-end",
  },
  scrimTouch: {
    flex: 1,
  },
  sheet: {
    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingBottom: Platform.OS === "ios" ? 28 : 16,
    maxHeight: "82%",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 14,
    paddingHorizontal: 18,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerTitle: {
    fontFamily: Fonts.display,
    fontStyle: "italic",
    fontSize: 16,
  },
  actionLabel: {
    fontFamily: Fonts.body,
    fontSize: 11,
    letterSpacing: 2,
  },
  scrollContent: {
    paddingHorizontal: 18,
    paddingTop: 18,
  },
  helperCaption: {
    fontFamily: Fonts.body,
    fontSize: 12,
    lineHeight: 18,
    marginBottom: 22,
    opacity: 0.85,
  },
  field: {
    marginBottom: 22,
  },
  fieldLabel: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 10,
    letterSpacing: 2.4,
    marginBottom: 8,
    textTransform: "uppercase",
  },
  input: {
    fontFamily: Fonts.body,
    fontSize: 15,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});

export default memo(MetadataSheet);
