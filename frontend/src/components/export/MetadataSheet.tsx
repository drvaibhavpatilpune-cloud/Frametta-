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
import { Ionicons } from "@expo/vector-icons";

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
  // ── P1 Phase 3 — Diptych mode props ─────────────────────────────
  /** When `true`, the sheet shows a LEFT · RIGHT tab header above the
   *  inputs. Each tab swaps the visible draft + Done target to the
   *  appropriate piece. When omitted/false, the sheet renders the
   *  legacy single-piece UI (zero regression). */
  diptychMode?: boolean;
  /** Right-piece metadata. Required when diptychMode is true. */
  rightValue?: PlacardMetadata;
  /** Save handler for the right-piece. Required when diptychMode is
   *  true. Called only when the right tab's Done is tapped (or when
   *  switching tabs commits the draft of the previously active tab). */
  onSaveRight?: (next: PlacardMetadata) => void;
};

function MetadataSheet({
  visible,
  preset,
  value,
  onSave,
  onCancel,
  diptychMode,
  rightValue,
  onSaveRight,
}: MetadataSheetProps) {
  // P1 Phase 3 — When diptych mode is on, we maintain TWO drafts (one
  // per piece) and switch between them via tab. Both drafts are
  // committed together on Done so a single tap saves the pair.
  const [leftDraft, setLeftDraft] = useState<PlacardMetadata>(value);
  const [rightDraft, setRightDraft] = useState<PlacardMetadata>(rightValue ?? {});
  const [activeTab, setActiveTab] = useState<"left" | "right">("left");

  // Layer-2 expansion state. The 3 additional editorial fields
  // (Artist Name, Exhibition Title, Archival Reference) live under a
  // quiet "ADDITIONAL EDITORIAL FIELDS" hairline header that the user
  // can expand on demand. Default = collapsed so the sheet stays calm.
  // Auto-expands if EITHER draft has any layer-2 fields populated.
  const [layer2Open, setLayer2Open] = useState(false);

  // Re-seed both drafts whenever the sheet OPENS so cancelled edits
  // from a previous session don't leak into the next open.
  useEffect(() => {
    if (visible) {
      setLeftDraft(value);
      setRightDraft(rightValue ?? {});
      setActiveTab("left");
      const allMeta = [value, rightValue ?? {}];
      const hasLayer2 = allMeta.some(
        (m) => Boolean(m.artistName || m.exhibitionTitle || m.archivalReference),
      );
      setLayer2Open(hasLayer2);
    }
  }, [visible, value, rightValue]);

  // The draft + setter currently bound to the inputs depends on which
  // tab is active. In single-piece mode we always edit the left draft.
  const isRight = diptychMode && activeTab === "right";
  const draft = isRight ? rightDraft : leftDraft;
  const setDraft = isRight ? setRightDraft : setLeftDraft;

  const handleSave = () => {
    Keyboard.dismiss();
    // Commit both drafts on Done. In single-piece mode, onSaveRight is
    // never called.
    onSave(normalizePlacardMetadata(leftDraft));
    if (diptychMode && onSaveRight) {
      onSaveRight(normalizePlacardMetadata(rightDraft));
    }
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
            {/* P1 Phase 3 — Diptych LEFT/RIGHT tab row. Only renders
                in diptychMode. Each tab is a quiet small-caps label
                with an underline indicator beneath the active one —
                no chips, no pills, no rounded buttons. The pair must
                feel like ONE exhibition pairing, not two competing
                records. */}
            {diptychMode ? (
              <View
                style={[
                  styles.diptychTabRow,
                  { borderBottomColor: preset.ink.border },
                ]}
              >
                {(["left", "right"] as const).map((piece) => {
                  const isActive = activeTab === piece;
                  return (
                    <TouchableOpacity
                      key={piece}
                      onPress={() => {
                        Keyboard.dismiss();
                        setActiveTab(piece);
                      }}
                      activeOpacity={0.7}
                      style={styles.diptychTab}
                      testID={`metadata-tab-${piece}`}
                    >
                      <Text
                        style={[
                          styles.diptychTabLabel,
                          {
                            color: isActive
                              ? preset.ink.primary
                              : preset.ink.secondary,
                            opacity: isActive ? 1 : 0.6,
                          },
                        ]}
                      >
                        {piece === "left" ? "LEFT PIECE" : "RIGHT PIECE"}
                      </Text>
                      <View
                        style={[
                          styles.diptychTabUnderline,
                          {
                            backgroundColor: preset.ink.primary,
                            opacity: isActive ? 0.8 : 0,
                          },
                        ]}
                      />
                    </TouchableOpacity>
                  );
                })}
              </View>
            ) : null}

            <Text
              style={[
                styles.helperCaption,
                { color: preset.ink.secondary },
              ]}
            >
              {diptychMode
                ? "All fields are optional. Shared fields (artist, exhibition, collection, archival reference) typically describe the pairing; title, year, and edition distinguish each piece."
                : "All fields are optional. Leave blank for a quiet inventory card. Fill any of them to compose an exhibition label."}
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

            {/* ─── LAYER-2 EDITORIAL FIELDS ───────────────────────
                Quiet expandable section — collapsed by default so the
                base sheet stays calm. Tap the header to reveal Artist
                Name, Exhibition Title, and Archival Reference inputs.
                Auto-expands if any of those fields already carry data
                so a returning user sees their values without an extra
                tap. */}
            <TouchableOpacity
              onPress={() => {
                Keyboard.dismiss();
                setLayer2Open((v) => !v);
              }}
              activeOpacity={0.7}
              style={[
                styles.layer2Header,
                { borderTopColor: preset.ink.border },
              ]}
              testID="metadata-layer2-toggle"
            >
              <Text
                style={[
                  styles.layer2HeaderLabel,
                  { color: preset.ink.secondary },
                ]}
              >
                ADDITIONAL EDITORIAL FIELDS
              </Text>
              <Ionicons
                name={layer2Open ? "chevron-up" : "chevron-down"}
                size={16}
                color={preset.ink.secondary}
              />
            </TouchableOpacity>

            {layer2Open ? (
              <View style={styles.layer2Body}>
                <Field
                  label="ARTIST NAME"
                  hint="e.g. Liam Kolodny"
                  value={draft.artistName ?? ""}
                  onChangeText={update("artistName")}
                  preset={preset}
                  maxLength={60}
                  testID="metadata-artist"
                />

                <Field
                  label="EXHIBITION TITLE"
                  hint="e.g. Spring Selections, 2024"
                  value={draft.exhibitionTitle ?? ""}
                  onChangeText={update("exhibitionTitle")}
                  preset={preset}
                  maxLength={80}
                  testID="metadata-exhibition"
                />

                <Field
                  label="ARCHIVAL REFERENCE"
                  hint="e.g. Inv. KOL-2024-014"
                  value={draft.archivalReference ?? ""}
                  onChangeText={update("archivalReference")}
                  preset={preset}
                  maxLength={50}
                  testID="metadata-archival"
                />
              </View>
            ) : null}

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
  layer2Header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 14,
    marginTop: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  layer2HeaderLabel: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 10,
    letterSpacing: 2.4,
  },
  layer2Body: {
    paddingTop: 18,
  },
  diptychTabRow: {
    flexDirection: "row",
    alignItems: "stretch",
    marginBottom: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  diptychTab: {
    flex: 1,
    paddingVertical: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  diptychTabLabel: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 10,
    letterSpacing: 2.4,
  },
  diptychTabUnderline: {
    marginTop: 6,
    width: 28,
    height: 1.5,
  },
});

export default memo(MetadataSheet);
