/**
 * ai-poc.tsx — STAGE 2 controlled-experiment harness.
 *
 * Side-by-side comparison for BOTH shipping envs:
 *
 *   ┌──── WHITE GALLERY ────┐    ┌──── CONCRETE GALLERY ────┐
 *   │ CURRENT │ AI          │    │ CURRENT │ AI             │
 *   │ (synth) │ (gemini)    │    │ (synth) │ (gemini)       │
 *   └─────────┴─────────────┘    └─────────┴────────────────┘
 *
 * Per user mandate (STAGE 2 scope):
 *   IN:  2 envs, side-by-side, timing, cache, simple loading, errors
 *   OUT: production architecture, regenerate UX, multi-image batch,
 *        AR, gating, subscriptions, sharing
 *
 * Each env has its own GENERATE button so the comparison can be
 * evaluated independently. After generation the result is cached
 * server-side (MongoDB) so subsequent views of the same combo
 * return instantly. Generation time + cache hit/miss + per-render
 * cost are surfaced under each AI panel so the test data the user
 * asked for is visible without leaving the screen.
 */

import React, { useEffect, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Image as RNImage,
} from "react-native";

import FramedPhoto from "@/src/components/FramedPhoto";
import InteriorPreview from "@/src/components/interior/InteriorPreview";
import { api } from "@/src/lib/api";
import { findInteriorEnvironment } from "@/src/lib/interiorEnvironments";
import type { FrameOption, SizePreset } from "@/src/lib/api";

// ── Hardcoded experiment inputs ──────────────────────────────────
// One artwork — landscape mountain photograph (~3:2 aspect).
const SAMPLE_PHOTO_URI =
  "https://images.unsplash.com/photo-1469474968028-56623f02e42e?w=1200&q=85";
const SAMPLE_FRAME_ID = "scandinavian-oak";
const SAMPLE_SIZE_ID = "16x20";

// Per-env state for the comparison.
type AiResult = {
  png: string;
  rawPng?: string | null;
  maskOverlayPng?: string | null;
  maskRect?: number[] | null;
  elapsedMs: number;
  cacheHit: boolean;
  costUsd: number;
  text?: string | null;
};

type ViewMode = "masked" | "raw" | "mask";

type EnvState = {
  busy: boolean;
  result: AiResult | null;
  error: string | null;
  view: ViewMode;
};

const INITIAL_ENV_STATE: EnvState = { busy: false, result: null, error: null, view: "masked" };

const ENV_IDS = ["white-gallery", "concrete-gallery"] as const;
type EnvId = (typeof ENV_IDS)[number];

const TILE_W = 320;

export default function AiPocScreen() {
  const [frame, setFrame] = useState<FrameOption | null>(null);
  const [size, setSize] = useState<SizePreset | null>(null);
  const [envState, setEnvState] = useState<Record<EnvId, EnvState>>({
    "white-gallery": { ...INITIAL_ENV_STATE },
    "concrete-gallery": { ...INITIAL_ENV_STATE },
  });

  useEffect(() => {
    (async () => {
      try {
        const [framesRes, sizesRes] = await Promise.all([
          api.getFrames(),
          api.getSizes(),
        ]);
        const f =
          framesRes.frames.find((x) => x.id === SAMPLE_FRAME_ID) ??
          framesRes.frames[0];
        const s =
          sizesRes.sizes.find((x) => x.id === SAMPLE_SIZE_ID) ??
          sizesRes.sizes[0];
        const landscape: SizePreset = { ...s, width: s.height, height: s.width };
        setFrame(f);
        setSize(landscape);
      } catch (e: any) {
        console.warn("[ai-poc] init failed", e);
      }
    })();
  }, []);

  if (!frame || !size) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator />
      </View>
    );
  }

  const photoAspect = size.width / size.height;

  // Trigger AI generation for a specific env.
  const runAi = async (envId: EnvId) => {
    setEnvState((prev) => ({
      ...prev,
      [envId]: { ...prev[envId], busy: true, result: null, error: null },
    }));
    try {
      const backendUrl =
        process.env.EXPO_PUBLIC_BACKEND_URL ?? "http://localhost:8001";
      const resp = await fetch(`${backendUrl}/api/ai/interior-poc`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ env_id: envId }),
      });
      if (!resp.ok) {
        const txt = await resp.text();
        throw new Error(`HTTP ${resp.status}: ${txt.slice(0, 200)}`);
      }
      const data = await resp.json();
      setEnvState((prev) => ({
        ...prev,
        [envId]: {
          ...prev[envId],
          busy: false,
          result: {
            png: data.composite_png_base64,
            rawPng: data.raw_ai_png_base64 ?? null,
            maskOverlayPng: data.mask_overlay_png_base64 ?? null,
            maskRect: data.mask_rect ?? null,
            elapsedMs: data.elapsed_ms,
            cacheHit: data.cache_hit,
            costUsd: data.cost_usd,
            text: data.text_response,
          },
          error: null,
        },
      }));
    } catch (e: any) {
      console.warn(`[ai-poc] ${envId} error`, e);
      setEnvState((prev) => ({
        ...prev,
        [envId]: {
          ...prev[envId],
          busy: false,
          result: null,
          error: String(e?.message ?? e),
        },
      }));
    }
  };

  const setView = (envId: EnvId, view: ViewMode) => {
    setEnvState((prev) => ({
      ...prev,
      [envId]: { ...prev[envId], view },
    }));
  };

  return (
    <ScrollView contentContainerStyle={styles.scroll}>
      <Text style={styles.h1}>AI Interior — Controlled Experiment (STAGE 2)</Text>
      <Text style={styles.sub}>
        Masked AI inpainting — Gemini may dream the whole image, but only
        the WALL REGION inside the EDIT ZONE is kept; everything outside
        is pixel-restored from the original room.{"\n"}
        First fire = ~10–15 s. Subsequent views = cached, instant.
      </Text>

      {ENV_IDS.map((envId) => {
        const env = findInteriorEnvironment(envId);
        if (!env) return null;
        const state = envState[envId];
        return (
          <EnvComparison
            key={envId}
            envId={envId}
            envName={env.name}
            envCaption={env.caption}
            frame={frame}
            size={size}
            photoAspect={photoAspect}
            photoUri={SAMPLE_PHOTO_URI}
            envObj={env}
            state={state}
            onGenerate={() => runAi(envId)}
            onSetView={(v) => setView(envId, v)}
          />
        );
      })}

      <Text style={styles.criteria}>
        Score both versions on: 1. Realism · 2. Frame integration · 3. Wall
        presence · 4. Shareability · 5. Collector appeal
      </Text>
    </ScrollView>
  );
}

// ── Per-env side-by-side block ──────────────────────────────────

function EnvComparison({
  envId,
  envName,
  envCaption,
  frame,
  size,
  photoAspect,
  photoUri,
  envObj,
  state,
  onGenerate,
  onSetView,
}: {
  envId: EnvId;
  envName: string;
  envCaption: string;
  frame: FrameOption;
  size: SizePreset;
  photoAspect: number;
  photoUri: string;
  envObj: any;
  state: EnvState;
  onGenerate: () => void;
  onSetView: (v: ViewMode) => void;
}) {
  // Pick which image to show based on the active toggle. Falls back
  // to MASKED if a debug companion isn't returned for this run.
  const aiSrc = (() => {
    if (!state.result) return null;
    if (state.view === "raw" && state.result.rawPng) return state.result.rawPng;
    if (state.view === "mask" && state.result.maskOverlayPng) return state.result.maskOverlayPng;
    return state.result.png;
  })();

  return (
    <View style={styles.envBlock}>
      <View style={styles.envHead}>
        <Text style={styles.envName}>{envName.toUpperCase()}</Text>
        <Text style={styles.envCaption}>· {envCaption}</Text>
      </View>

      <View style={styles.row}>
        {/* LEFT — current synthetic render */}
        <View style={styles.col}>
          <Text style={styles.colLabel}>CURRENT · Synthetic compositing</Text>
          <View style={{ width: TILE_W }}>
            <InteriorPreview
              environment={envObj}
              photoUri={photoUri}
              photoAspect={photoAspect}
              frame={frame}
              size={size}
              matColor="#F2EAD6"
              matWidth={(frame as any)?.matWidth ?? 22}
              frameWidth={(frame as any)?.defaultWidth ?? 14}
              containerWidth={TILE_W}
            />
          </View>
          <Text style={styles.note}>
            User's chosen Scandinavian Oak frame · rendered via
            &lt;FramedPhoto&gt; on the env backplate
          </Text>
        </View>

        {/* RIGHT — AI render */}
        <View style={styles.col}>
          <Text style={styles.colLabel}>AI · Gemini Nano Banana (masked)</Text>
          <View
            style={{
              width: TILE_W,
              height: TILE_W * (1 / photoAspect),
              backgroundColor: "#222",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {aiSrc ? (
              <RNImage
                source={{ uri: `data:image/png;base64,${aiSrc}` }}
                style={{ width: "100%", height: "100%" }}
                resizeMode="contain"
              />
            ) : state.busy ? (
              <View style={{ alignItems: "center", padding: 16 }}>
                <ActivityIndicator color="#fff" />
                <Text style={styles.busyTxt}>Generating…</Text>
                <Text style={styles.busyHint}>~10–15 s first time</Text>
              </View>
            ) : state.error ? (
              <View style={{ alignItems: "center", padding: 16 }}>
                <Text style={styles.errLabel}>GENERATION FAILED</Text>
                <Text style={styles.err} numberOfLines={4}>
                  {state.error}
                </Text>
              </View>
            ) : (
              <Text style={styles.placeholder}>
                Tap GENERATE to compose.
              </Text>
            )}
          </View>

          {/* MASKED / RAW / MASK debug toggle. Only enabled after a
              fresh generation has returned debug companions; cached
              hits also persist them so the toggle keeps working on
              reload. */}
          {state.result ? (
            <View style={styles.viewToggle}>
              <ViewTab
                label="MASKED"
                active={state.view === "masked"}
                onPress={() => onSetView("masked")}
              />
              <ViewTab
                label="RAW AI"
                active={state.view === "raw"}
                disabled={!state.result.rawPng}
                onPress={() => onSetView("raw")}
              />
              <ViewTab
                label="EDIT ZONE"
                active={state.view === "mask"}
                disabled={!state.result.maskOverlayPng}
                onPress={() => onSetView("mask")}
              />
            </View>
          ) : null}

          {/* Per-render diagnostic block */}
          <View style={styles.diagRow}>
            {state.result ? (
              <Text style={styles.diag}>
                {state.result.cacheHit ? "CACHE HIT" : "FRESH"} ·{" "}
                {state.result.elapsedMs}ms ·{" "}
                {state.result.cacheHit
                  ? "$0.000"
                  : `$${state.result.costUsd.toFixed(3)}`}
                {state.result.maskRect
                  ? `  ·  rect [${state.result.maskRect.map((n) => n.toFixed(2)).join(", ")}]`
                  : ""}
              </Text>
            ) : (
              <Text style={styles.diagDim}>
                {state.busy ? "in flight…" : state.error ? "no data" : "no result yet"}
              </Text>
            )}
          </View>

          <TouchableOpacity
            onPress={onGenerate}
            disabled={state.busy}
            style={[styles.btn, state.busy && { opacity: 0.5 }]}
            testID={`ai-poc-generate-${envId}`}
          >
            <Text style={styles.btnTxt}>
              {state.busy
                ? "GENERATING…"
                : state.error
                  ? "TRY AGAIN"
                  : state.result
                    ? "REGENERATE"
                    : "GENERATE AI VERSION"}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

function ViewTab({
  label,
  active,
  onPress,
  disabled,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      style={[
        styles.viewTab,
        active && styles.viewTabActive,
        disabled && { opacity: 0.35 },
      ]}
    >
      <Text style={[styles.viewTabTxt, active && styles.viewTabTxtActive]}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  scroll: {
    backgroundColor: "#F8F4ED",
    padding: 18,
    paddingTop: 40,
    paddingBottom: 80,
    alignItems: "center",
    gap: 28,
  },
  loading: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#F8F4ED",
  },
  h1: {
    fontSize: 18,
    fontWeight: "600",
    color: "#1A1817",
    textAlign: "center",
  },
  sub: {
    fontSize: 12,
    color: "#6E665C",
    textAlign: "center",
    lineHeight: 17,
    marginBottom: 4,
  },
  envBlock: {
    backgroundColor: "#FBF7EE",
    padding: 16,
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#D4CCBC",
    alignItems: "center",
  },
  envHead: {
    flexDirection: "row",
    alignItems: "baseline",
    marginBottom: 14,
    gap: 8,
  },
  envName: {
    fontSize: 13,
    fontWeight: "700",
    letterSpacing: 2,
    color: "#1A1817",
  },
  envCaption: {
    fontSize: 11,
    color: "#6E665C",
    fontStyle: "italic",
  },
  row: {
    flexDirection: "row",
    gap: 12,
    flexWrap: "wrap",
    justifyContent: "center",
  },
  col: {
    width: TILE_W,
    gap: 8,
  },
  colLabel: {
    fontSize: 9.5,
    letterSpacing: 1.6,
    color: "#7A5A35",
    fontWeight: "600",
    textTransform: "uppercase",
  },
  note: {
    fontSize: 10,
    color: "#8A8378",
    lineHeight: 14,
    fontStyle: "italic",
  },
  placeholder: { color: "#9A938A", fontSize: 12 },
  busyTxt: { color: "#fff", marginTop: 8, fontSize: 11 },
  busyHint: { color: "#bbb", marginTop: 4, fontSize: 10 },
  diagRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 4,
  },
  diag: {
    fontSize: 10,
    color: "#3D5128",
    fontFamily: "monospace",
    letterSpacing: 0.8,
  },
  diagDim: {
    fontSize: 10,
    color: "#8A8378",
    fontStyle: "italic",
  },
  viewToggle: {
    flexDirection: "row",
    gap: 4,
    paddingVertical: 4,
  },
  viewTab: {
    flex: 1,
    paddingVertical: 6,
    paddingHorizontal: 4,
    borderRadius: 3,
    backgroundColor: "#EEE6D2",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#D4CCBC",
    alignItems: "center",
  },
  viewTabActive: {
    backgroundColor: "#1A1817",
    borderColor: "#1A1817",
  },
  viewTabTxt: {
    fontSize: 9,
    letterSpacing: 1.2,
    fontWeight: "600",
    color: "#6E665C",
  },
  viewTabTxtActive: {
    color: "#F8F4ED",
  },
  btn: {
    marginTop: 4,
    backgroundColor: "#1A1817",
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 4,
    alignItems: "center",
  },
  btnTxt: {
    color: "#F8F4ED",
    fontWeight: "600",
    letterSpacing: 1.4,
    fontSize: 10.5,
  },
  errLabel: {
    fontSize: 9.5,
    color: "#FBE9DF",
    letterSpacing: 1.6,
    marginBottom: 6,
    fontWeight: "600",
  },
  err: {
    color: "#FFD0BB",
    fontSize: 10,
    lineHeight: 14,
    textAlign: "center",
  },
  criteria: {
    marginTop: 8,
    fontSize: 10.5,
    color: "#6E665C",
    textAlign: "center",
    lineHeight: 16,
  },
});
