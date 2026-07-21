/**
 * CaptionPanel — sprint 2026-06-22-ii extraction.
 *
 * Sales-sheet caption controls: visibility switch, preset chips,
 * 2×2 position grid, and the conditional input fields. Caption data
 * shape is owned by `CaptionOverlay` (single source of truth for
 * positions/presets) and threaded through the parent screen.
 *
 * The Premium lock-pill is rendered when `isPremium` is true (i.e.,
 * `DEV_PREMIUM_BYPASS = false`); tapping the visibility switch in
 * that state should trigger the parent's paywall.
 */
import React from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Switch,
  StyleSheet,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";

import {
  type CaptionData,
  type CaptionPosition,
  type CaptionPreset,
} from "@/src/components/templated/CaptionOverlay";
import { HOME, commonPanelStyles } from "./panelStyles";
import { Spacing, Type, ControlSize } from "@/src/lib/theme";

export interface CaptionPanelProps {
  caption: CaptionData;
  setCaption: React.Dispatch<React.SetStateAction<CaptionData>>;
  captionPreset: CaptionPreset;
  setCaptionPreset: (p: CaptionPreset) => void;
  captionPosition: CaptionPosition;
  setCaptionPosition: (p: CaptionPosition) => void;
  captionVisible: boolean;
  /** Handler the parent owns — may trigger paywall before toggling. */
  onToggleVisible: () => void;
  /** True → show the PRO lock-pill (paywall enforcement on). */
  isPremium: boolean;
  /** Optional root testID override. Default "caption-panel". */
  testID?: string;
}

const PRESETS: CaptionPreset[] = ["Minimal", "Auction", "Studio Sale"];
const POSITION_ROWS: CaptionPosition[][] = [
  ["TL", "TR"],
  ["BL", "BR"],
];

const POSITION_LABEL: Record<CaptionPosition, string> = {
  TL: "top-left",
  TR: "top-right",
  BL: "bottom-left",
  BR: "bottom-right",
};

const CaptionPanel: React.FC<CaptionPanelProps> = ({
  caption,
  setCaption,
  captionPreset,
  setCaptionPreset,
  captionPosition,
  setCaptionPosition,
  captionVisible,
  onToggleVisible,
  isPremium,
  testID = "caption-panel",
}) => {
  return (
    <View style={commonPanelStyles.panel} testID={testID}>
      {/* Header --------------------------------------------------- */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <Text style={commonPanelStyles.panelLabel}>SALES SHEET CAPTION</Text>
          {isPremium ? (
            <View style={styles.lockPill}>
              <Ionicons name="lock-closed" size={9} color={HOME.bg} />
              <Text style={styles.lockPillTxt}>PRO</Text>
            </View>
          ) : null}
        </View>
        <Switch
          value={captionVisible}
          onValueChange={onToggleVisible}
          trackColor={{ false: "#2a2a2e", true: HOME.gold }}
          thumbColor={captionVisible ? "#FAF8F2" : "#cfcfcf"}
          ios_backgroundColor="#2a2a2e"
          testID="caption-visibility-switch"
        />
      </View>

      {/* Preset chips -------------------------------------------- */}
      <Text style={[styles.label, { marginBottom: 6 }]}>PRESET</Text>
      <View style={styles.presetRow}>
        {PRESETS.map((p) => {
          const active = captionPreset === p;
          return (
            <TouchableOpacity
              key={p}
              style={[
                styles.presetChip,
                active ? styles.presetChipActive : null,
              ]}
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                setCaptionPreset(p);
              }}
              activeOpacity={0.85}
              testID={`caption-preset-${p.replace(" ", "-").toLowerCase()}`}
            >
              <Text
                style={[
                  styles.presetChipTxt,
                  active ? styles.presetChipTxtActive : null,
                ]}
              >
                {p}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Position grid ------------------------------------------- */}
      <Text style={[styles.label, { marginTop: 4, marginBottom: 6 }]}>
        POSITION
      </Text>
      <View style={styles.positionGrid}>
        {POSITION_ROWS.map((row, ri) => (
          <View key={ri} style={styles.positionRow}>
            {row.map((pos) => {
              const active = captionPosition === pos;
              return (
                <TouchableOpacity
                  key={pos}
                  style={[
                    styles.positionSquare,
                    active ? styles.positionSquareActive : null,
                  ]}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setCaptionPosition(pos);
                  }}
                  activeOpacity={0.85}
                  testID={`caption-position-${pos.toLowerCase()}`}
                >
                  <Text
                    style={[
                      styles.positionTxt,
                      active ? styles.positionTxtActive : null,
                    ]}
                  >
                    {pos}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        ))}
      </View>

      <View style={styles.divider} />

      {/* Fields -------------------------------------------------- */}
      <View style={styles.row}>
        <Text style={styles.label}>TITLE</Text>
        <TextInput
          value={caption.title}
          onChangeText={(t) => setCaption((c) => ({ ...c, title: t }))}
          placeholder="Untitled, No. 7"
          placeholderTextColor="rgba(212,212,210,0.35)"
          style={styles.input}
          maxLength={60}
          testID="caption-input-title"
        />
      </View>

      {captionPreset === "Auction" ? (
        <View style={styles.rowSplit}>
          <View style={[styles.row, { flex: 1.4 }]}>
            <Text style={styles.label}>ARTIST</Text>
            <TextInput
              value={caption.artist}
              onChangeText={(t) => setCaption((c) => ({ ...c, artist: t }))}
              placeholder="Jane Doe"
              placeholderTextColor="rgba(212,212,210,0.35)"
              style={styles.input}
              maxLength={40}
              testID="caption-input-artist"
            />
          </View>
          <View style={[styles.row, { flex: 1 }]}>
            <Text style={styles.label}>LOT #</Text>
            <TextInput
              value={caption.lotNumber}
              onChangeText={(t) =>
                setCaption((c) => ({ ...c, lotNumber: t }))
              }
              placeholder="042"
              placeholderTextColor="rgba(212,212,210,0.35)"
              style={styles.input}
              maxLength={6}
              testID="caption-input-lot"
            />
          </View>
        </View>
      ) : null}

      {captionPreset !== "Minimal" ? (
        <View style={styles.rowSplit}>
          <View style={[styles.row, { flex: 1 }]}>
            <Text style={styles.label}>SIZE</Text>
            <TextInput
              value={caption.dimensions}
              onChangeText={(t) =>
                setCaption((c) => ({ ...c, dimensions: t }))
              }
              placeholder={'24" × 36"'}
              placeholderTextColor="rgba(212,212,210,0.35)"
              style={styles.input}
              maxLength={30}
              testID="caption-input-dimensions"
            />
          </View>
          <View style={[styles.row, { flex: 1 }]}>
            <Text style={styles.label}>MEDIUM</Text>
            <TextInput
              value={caption.medium}
              onChangeText={(t) => setCaption((c) => ({ ...c, medium: t }))}
              placeholder="Oil on linen"
              placeholderTextColor="rgba(212,212,210,0.35)"
              style={styles.input}
              maxLength={30}
              testID="caption-input-medium"
            />
          </View>
        </View>
      ) : null}

      {captionPreset !== "Studio Sale" ? (
        <View style={styles.row}>
          <Text style={styles.label}>YEAR</Text>
          <TextInput
            value={caption.year}
            onChangeText={(t) => setCaption((c) => ({ ...c, year: t }))}
            placeholder="2026"
            placeholderTextColor="rgba(212,212,210,0.35)"
            style={styles.input}
            maxLength={4}
            keyboardType="number-pad"
            testID="caption-input-year"
          />
        </View>
      ) : null}

      {captionPreset === "Studio Sale" ? (
        <View style={styles.row}>
          <Text style={styles.label}>PRICE</Text>
          <TextInput
            value={caption.price}
            onChangeText={(t) => setCaption((c) => ({ ...c, price: t }))}
            placeholder="$2,400"
            placeholderTextColor="rgba(212,212,210,0.35)"
            style={styles.input}
            maxLength={20}
            testID="caption-input-price"
          />
        </View>
      ) : null}

      <Text style={styles.hint}>
        Caption bakes into the {POSITION_LABEL[captionPosition]} of your
        exported PNG. Empty fields are auto-hidden.
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  headerLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  lockPill: {
    marginLeft: 4,
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingVertical: 2,
    paddingHorizontal: 6,
    borderRadius: 999,
    backgroundColor: HOME.gold,
  },
  lockPillTxt: {
    color: HOME.bg,
    fontSize: 8.5,
    fontWeight: "800",
    letterSpacing: 0.8,
  },
  presetRow: {
    flexDirection: "row",
    gap: Spacing.sm,
    flexWrap: "wrap",
  },
  presetChip: {
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md - 2,
    borderRadius: ControlSize.radiusPill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: HOME.borderHairline,
    backgroundColor: HOME.bg,
    minHeight: ControlSize.chipStandard,
    justifyContent: "center",
  },
  presetChipActive: {
    borderColor: HOME.gold,
    backgroundColor: HOME.goldSoft,
  },
  presetChipTxt: {
    ...Type.chipLabel,
    color: HOME.inkSoft,
  },
  presetChipTxtActive: {
    color: HOME.gold,
    fontWeight: "700",
  },
  positionGrid: { gap: Spacing.xs + 2 },
  positionRow: { flexDirection: "row", gap: Spacing.xs + 2 },
  positionSquare: {
    flex: 1,
    aspectRatio: 2.2,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: HOME.borderHairline,
    backgroundColor: HOME.bg,
    alignItems: "center",
    justifyContent: "center",
    minHeight: ControlSize.chipStandard,
  },
  positionSquareActive: {
    borderColor: HOME.gold,
    backgroundColor: HOME.goldSoft,
  },
  positionTxt: {
    ...Type.chipLabel,
    color: HOME.inkSoft,
    letterSpacing: 1.2,
  },
  positionTxtActive: {
    color: HOME.gold,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: HOME.borderHairline,
    marginVertical: Spacing.xs,
  },
  row: { gap: Spacing.xs + 1 },
  rowSplit: { flexDirection: "row", gap: Spacing.sm + 2 },
  label: {
    ...Type.sectionKicker,
    color: HOME.inkSoft,
  },
  input: {
    ...Type.body,
    color: HOME.ink,
    fontWeight: "500",
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.sm + 2,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: HOME.borderHairline,
    backgroundColor: HOME.bg,
  },
  hint: {
    ...Type.caption,
    marginTop: Spacing.xs,
    color: HOME.inkMuted,
    fontStyle: "italic",
  },
});

export default CaptionPanel;
