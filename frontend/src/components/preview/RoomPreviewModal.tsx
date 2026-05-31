import React, { useEffect, useState } from "react";
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Pressable,
  StatusBar,
  ScrollView,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";

import InteriorPreview from "@/src/components/interior/InteriorPreview";
import {
  INTERIOR_ENVIRONMENTS,
  DEFAULT_INTERIOR_ENVIRONMENT_ID,
  findInteriorEnvironment,
  type InteriorEnvironment,
} from "@/src/lib/interiorEnvironments";
import type { FrameOption, SizePreset } from "@/src/lib/api";

/**
 * RoomPreviewModal — EXPORT EXPERIENCE REWORK Phase 3.
 *
 * Replaces the old in-canvas "View In Spaces" toggle. The room
 * visualization is now a SEPARATE, MODAL surface — it never competes
 * for the export-canvas real-estate and never swaps the artwork the
 * user sees on the export screen.
 *
 * The product contract this modal enforces:
 *   • Main export = What You See = What Exports — always the user's
 *     selected frame. The room visualization here is decorative only.
 *   • The header label "Room Preview · Not Exported" makes this
 *     contract VISUAL — the user does not need to read explanatory
 *     paragraphs to understand why the frame in the room looks
 *     different from the frame they selected upstream.
 *   • An environment switcher inside the modal lets the user audition
 *     the work across the 3 curated rooms without leaving this
 *     screen. There is no "back to Export" detour — closing the
 *     modal returns the user to the same export state they left.
 *
 * Visual hierarchy in the modal:
 *   ┌──────────────────────────────────────────────────────────┐
 *   │  ✕                       ROOM PREVIEW · NOT EXPORTED     │
 *   │                                                          │
 *   │                                                          │
 *   │              [ FULL-SCREEN INTERIOR COMPOSITE ]          │
 *   │                                                          │
 *   │                                                          │
 *   │            ◯ Living Room  • Warm Console  ◯ Charcoal     │
 *   └──────────────────────────────────────────────────────────┘
 *
 * The composite reuses the EXACT same InteriorPreview that drove the
 * legacy in-canvas mode — same frame-replacement architecture, same
 * three approved environments, same realism standard. Only the
 * SURFACE has changed: from "embedded in export canvas" to "modal
 * overlay". The realism, the math, and the photographed-frame
 * approach are all unchanged.
 */
type Props = {
  visible: boolean;
  onClose: () => void;
  photoUri: string;
  photoAspect: number;
  frame: FrameOption;
  size: SizePreset;
  matColor: string;
  matWidth: number;
  frameWidth: number;
  /** PHASE B — controlled-by-parent room selection so the user's
   *  pick survives modal close/reopen AND is persisted into the
   *  Project record by Save Project / Update Project. Optional —
   *  when omitted, the modal manages its own internal state. */
  initialInteriorId?: string;
  /** Emits whenever the user picks a different environment inside
   *  the modal. The parent screen mirrors this into state so Save
   *  Project captures the latest choice. */
  onInteriorChange?: (id: string) => void;
};

// Only the three approved environments — same allow-list the rest of
// the app honours. Catalogue is frozen per the stabilization-pass
// directive; no new environments may appear here without explicit
// product approval.
const APPROVED_IDS = new Set([
  "living-room-hero",
  "warm-contemporary-console",
  "charcoal-collector",
]);

function approvedEnvironments(): InteriorEnvironment[] {
  // Some entries in INTERIOR_ENVIRONMENTS share an id with legacy
  // pipeline copies that lack `frameReplacement` — filter to only
  // those that carry the approved frame-replacement spec.
  return INTERIOR_ENVIRONMENTS.filter(
    (e) => APPROVED_IDS.has(e.id) && (e as any).frameReplacement,
  );
}

export default function RoomPreviewModal({
  visible,
  onClose,
  photoUri,
  photoAspect,
  frame,
  size,
  matColor,
  matWidth,
  frameWidth,
  initialInteriorId,
  onInteriorChange,
}: Props) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  // PHASE B — seeded from the parent (export.tsx) so the room
  // selection persists across modal close/reopen AND survives the
  // round-trip through Save Project. Falls back to the default if
  // the parent didn't pass one OR the supplied ID is outside the
  // approved catalogue.
  const [activeId, setActiveId] = useState<string>(
    initialInteriorId && APPROVED_IDS.has(initialInteriorId)
      ? initialInteriorId
      : DEFAULT_INTERIOR_ENVIRONMENT_ID,
  );
  // Keep internal state in lockstep when the parent's seed changes
  // (e.g. project hydration completes after the modal first mounted).
  useEffect(() => {
    if (initialInteriorId && APPROVED_IDS.has(initialInteriorId)) {
      setActiveId(initialInteriorId);
    }
  }, [initialInteriorId]);
  // Wrapped setter that mirrors selection back to the parent so
  // Save Project can capture the latest pick without subscribing
  // to internal modal state.
  const selectInterior = (id: string) => {
    setActiveId(id);
    onInteriorChange?.(id);
  };
  const envs = approvedEnvironments();
  const env = findInteriorEnvironment(activeId) ?? envs[0];
  if (!env) return null;

  // Stage sizing — the room composite is letterboxed inside the
  // available viewport, leaving room for the header (top) and
  // environment switcher (bottom). Generous side gutters keep the
  // composite from touching the screen edges.
  const HEADER_H = insets.top + 56;
  const SWITCHER_H = insets.bottom + 96;
  const SIDE_RIM = 16;
  const usableW = width - SIDE_RIM * 2;
  const usableH = height - HEADER_H - SWITCHER_H;
  const envAspect = env.imageAspect;
  const viewportAspect = usableW / Math.max(1, usableH);
  let stageW: number;
  let stageH: number;
  if (envAspect >= viewportAspect) {
    stageW = usableW;
    stageH = usableW / envAspect;
  } else {
    stageH = usableH;
    stageW = usableH * envAspect;
  }

  return (
    <Modal
      visible={visible}
      animationType="fade"
      transparent={false}
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <StatusBar barStyle="light-content" />
      <View style={[styles.root]} testID="room-preview-modal">
        {/* HEADER — the "Not Exported" label is the user's anchor for
            understanding what this surface is. Letter-spaced editorial
            sans, restrained ink so it never competes with the work. */}
        <View
          style={[
            styles.header,
            { paddingTop: insets.top + 12, paddingHorizontal: 16 },
          ]}
        >
          <TouchableOpacity
            onPress={onClose}
            activeOpacity={0.85}
            style={styles.closeBtn}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            accessibilityLabel="Close room preview"
            testID="room-preview-close"
          >
            <Ionicons name="close" size={22} color="#FFFFFF" />
          </TouchableOpacity>
          <View style={styles.headerLabelCol}>
            <Text style={styles.headerKicker}>ROOM PREVIEW</Text>
            <Text style={styles.headerCaption}>Not exported</Text>
          </View>
          {/* Spacer to balance the close button visually. */}
          <View style={{ width: 36 }} />
        </View>

        {/* STAGE — the room composite. */}
        <View style={styles.stageWrap}>
          <View
            style={{
              width: stageW,
              height: stageH,
              overflow: "hidden",
            }}
            testID="room-preview-stage"
          >
            <InteriorPreview
              environment={env}
              photoUri={photoUri}
              photoAspect={photoAspect}
              frame={frame}
              size={size}
              matColor={matColor}
              matWidth={matWidth}
              frameWidth={frameWidth}
              containerWidth={stageW}
            />
          </View>
        </View>

        {/* ENVIRONMENT SWITCHER — three approved rooms, equal pills.
            The active room is filled; inactive rooms are outlined.
            Same visual language as ExportModeDock — predictable for
            anyone who has used the export surface. */}
        <View
          style={[
            styles.switcher,
            { paddingBottom: insets.bottom + 12 },
          ]}
        >
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.switcherContent}
          >
            {envs.map((e) => {
              const active = e.id === env.id;
              return (
                <Pressable
                  key={e.id}
                  onPress={() => selectInterior(e.id)}
                  style={[
                    styles.envChip,
                    {
                      backgroundColor: active ? "#FFFFFF" : "transparent",
                      borderColor: active
                        ? "#FFFFFF"
                        : "rgba(255,255,255,0.35)",
                    },
                  ]}
                  testID={`room-env-${e.id}`}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                >
                  <Text
                    style={[
                      styles.envChipTxt,
                      { color: active ? "#161614" : "#E8E2D6" },
                    ]}
                  >
                    {e.name}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  // Calm near-black backdrop — keeps focus on the artwork and the
  // room context. Slightly warmer than pure black so the modal reads
  // as a gallery viewing room, not an OS overlay.
  root: {
    flex: 1,
    backgroundColor: "#15140F",
  },
  header: {
    height: undefined,
    paddingBottom: 8,
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
  },
  headerLabelCol: {
    flex: 1,
    alignItems: "center",
  },
  headerKicker: {
    color: "#E8E2D6",
    fontSize: 11,
    letterSpacing: 2.6,
    textTransform: "uppercase",
  },
  headerCaption: {
    color: "rgba(232,226,214,0.62)",
    fontSize: 10,
    letterSpacing: 1.6,
    marginTop: 2,
    textTransform: "uppercase",
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.10)",
  },
  stageWrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  switcher: {
    paddingTop: 16,
  },
  switcherContent: {
    paddingHorizontal: 16,
    flexDirection: "row",
    gap: 10,
    alignItems: "center",
  },
  envChip: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  envChipTxt: {
    fontSize: 12,
    letterSpacing: 0.4,
  },
});
