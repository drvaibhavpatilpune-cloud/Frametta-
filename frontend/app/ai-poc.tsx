/**
 * ai-poc.tsx — ARCHIVED AI INTERIOR EXPERIMENT (June 2025)
 *
 * ╔══════════════════════════════════════════════════════════════╗
 * ║  STATUS: ARCHIVED — NOT IN PRODUCTION                        ║
 * ║  This route exists only at /ai-poc and is NOT linked from    ║
 * ║  any user-facing navigation. It is preserved as historical   ║
 * ║  evidence of the AI Interior evaluation.                     ║
 * ╚══════════════════════════════════════════════════════════════╝
 *
 * What this proved:
 *   • Gemini Nano Banana: refuses to fill the mask, draws polite
 *     small frames regardless of geometry/prompt. ~70% gap to bench.
 *   • Flux Fill Pro: respects the mask geometry natively, but
 *     mat fidelity / frame style / editorial composition gaps
 *     remain → still ~50% gap to benchmark.
 *   • Editorial backplate swap helped (~20pt improvement) but did
 *     not close the aspirational gap on its own.
 *   • Verdict: SUNSET — generic inpainting cannot produce
 *     magazine-grade editorial mockups; the category that solves
 *     this is curated mockup template libraries (Path C in the
 *     next-strategy roadmap).
 *
 * Why we kept it (not deleted):
 *   • Prompt engineering, mask geometries, env catalogue, and
 *     comparison harness are valuable reference if model quality
 *     evolves (e.g. next-gen Flux, GPT-5-Image, Gemini 3).
 *   • Frontend default now sends `model_id: "gemini"` so a stray
 *     URL visit does NOT incur the $0.05/image Flux cost.
 *   • Re-enable Flux by changing model_id back to "flux-fill" in
 *     the runAi() body.
 *
 * Original docstring follows for context:
 *   Side-by-side comparison harness. Per user mandate, each env has
 *   its own GENERATE button. Results cached server-side (MongoDB)
 *   so subsequent views return instantly. Generation time + cache
 *   hit/miss + per-render cost surfaced under each AI panel.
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

import { api } from "@/src/lib/api";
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

// v7 — EDITORIAL WALL-CROP backplates. The two original room
// envs (white-gallery, concrete-gallery) are intentionally retired
// from the POC view: the side-by-side analysis vs Benchmark #1
// proved that the limitation is the *choice of backplate*, not the
// AI prompt. These three editorial wall-crops are the final
// backplate-validation experiment.
const ENV_IDS = [
  "editorial-neutral",
  "editorial-warm",
  "editorial-saturated",
] as const;
type EnvId = (typeof ENV_IDS)[number];

// Local metadata for the editorial backplates. We do NOT route
// these through `interiorEnvironments.ts` because they aren't
// designed for the synthetic-compositing pipeline (no
// framePlacement / shadowProfile etc.). The synthetic preview is
// replaced in the LEFT column by the BENCHMARK #1 reference image.
type EnvMeta = {
  name: string;
  caption: string;
  backplateUri: string;
};
const ENV_META: Record<EnvId, EnvMeta> = {
  "editorial-neutral": {
    name: "Editorial Neutral",
    caption: "Warm white plaster, soft daylight",
    backplateUri:
      "https://images.unsplash.com/photo-1528731708534-816fe59f90cb?w=2000&q=85",
  },
  "editorial-warm": {
    name: "Editorial Warm",
    caption: "Soft beige limestone, collector-home",
    backplateUri:
      "https://images.unsplash.com/photo-1565419672978-6ba05e8859d5?w=2000&q=85",
  },
  "editorial-saturated": {
    name: "Editorial Saturated",
    caption: "Deep terracotta/oxblood, benchmark-inspired",
    backplateUri:
      "https://images.unsplash.com/photo-1537204319452-fdbd29e2ccc7?w=2000&q=85",
  },
};

// North-star reference image — the chosen aspirational benchmark.
// Shown alongside every AI render so the gap is unambiguous.
const BENCHMARK_REFERENCE_URI =
  "https://images.unsplash.com/photo-1610565463065-62a684aea256?crop=entropy&cs=srgb&fm=jpg&q=85";

const TILE_W = 320;

export default function AiPocScreen() {
  const [frame, setFrame] = useState<FrameOption | null>(null);
  const [size, setSize] = useState<SizePreset | null>(null);
  const [envState, setEnvState] = useState<Record<EnvId, EnvState>>({
    "editorial-neutral": { ...INITIAL_ENV_STATE },
    "editorial-warm": { ...INITIAL_ENV_STATE },
    "editorial-saturated": { ...INITIAL_ENV_STATE },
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
        // ARCHIVED — defaulting back to gemini (free via Emergent
        // LLM key) so stray visits to this URL don't cost $0.05/each
        // through Flux Fill Pro. The Flux path remains wired and
        // accessible for future revisits via explicit model_id.
        body: JSON.stringify({ env_id: envId, model_id: "gemini" }),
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
      <View style={styles.archivedBanner}>
        <Text style={styles.archivedTitle}>ARCHIVED EXPERIMENT</Text>
        <Text style={styles.archivedBody}>
          AI Interior was sunset in June 2025 after a rigorous Gemini
          → Flux Fill Pro evaluation. Both models failed the
          “would-an-artist-post-this BECAUSE-of-the-artwork” test.{"\n"}
          The next interior strategy is a curated mockup template
          library (not AI generation). This route is preserved as
          reference; it is not linked from production navigation.
        </Text>
      </View>

      <Text style={styles.h1}>AI Interior — Final Model Evaluation (Flux Fill Pro)</Text>
      <Text style={styles.sub}>
        Final test: mask-respecting Flux Fill Pro vs Benchmark #1.{"\n"}
        LEFT column = BENCHMARK #1 (north-star target).{" "}
        RIGHT column = Flux Fill Pro render.{"\n"}
        Does a model that natively respects masks close the gap?
      </Text>

      {ENV_IDS.map((envId) => {
        const meta = ENV_META[envId];
        const state = envState[envId];
        return (
          <EnvComparison
            key={envId}
            envId={envId}
            envName={meta.name}
            envCaption={meta.caption}
            backplateUri={meta.backplateUri}
            state={state}
            onGenerate={() => runAi(envId)}
            onSetView={(v) => setView(envId, v)}
          />
        );
      })}

      <Text style={styles.criteria}>
        Score each AI render vs benchmark on: 1. Artwork wall occupancy ·
        2. Visual hierarchy (artwork-first) · 3. Frame visibility ·
        4. Mat visibility · 5. Editorial mood
      </Text>
    </ScrollView>
  );
}

// ── Per-env side-by-side block ──────────────────────────────────

function EnvComparison({
  envId,
  envName,
  envCaption,
  backplateUri,
  state,
  onGenerate,
  onSetView,
}: {
  envId: EnvId;
  envName: string;
  envCaption: string;
  backplateUri: string;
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

      {/* Backplate preview strip — shows what the AI receives as the
          starting canvas. Critical to verify the source material
          really is a tight wall crop with no room context. */}
      <View style={styles.backplateRow}>
        <Text style={styles.backplateLabel}>BACKPLATE INPUT →</Text>
        <RNImage
          source={{ uri: backplateUri }}
          style={styles.backplateThumb}
          resizeMode="cover"
        />
      </View>

      <View style={styles.row}>
        {/* LEFT — BENCHMARK #1 north-star reference */}
        <View style={styles.col}>
          <Text style={styles.colLabel}>BENCHMARK #1 · The bar we are reproducing</Text>
          <View
            style={{
              width: TILE_W,
              aspectRatio: 0.8,
              backgroundColor: "#222",
            }}
          >
            <RNImage
              source={{ uri: BENCHMARK_REFERENCE_URI }}
              style={{ width: "100%", height: "100%" }}
              resizeMode="cover"
            />
          </View>
          <Text style={styles.note}>
            Aspirational target. Single artwork is unambiguously the hero.
            Editorial, share-worthy. Note: artwork wall occupancy, mat
            visibility, intentional negative space.
          </Text>
        </View>

        {/* RIGHT — AI render against the editorial backplate */}
        <View style={styles.col}>
          <Text style={styles.colLabel}>FLUX FILL PRO · Native mask-respecting inpainting</Text>
          <View
            style={{
              width: TILE_W,
              aspectRatio: 0.8,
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

          {/* MASKED / RAW / MASK debug toggle. */}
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
  archivedBanner: {
    backgroundColor: "#3A2A28",
    borderRadius: 6,
    paddingVertical: 14,
    paddingHorizontal: 18,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: "#7A5A35",
  },
  archivedTitle: {
    fontSize: 11,
    letterSpacing: 2.4,
    fontWeight: "700",
    color: "#E8C794",
    marginBottom: 6,
  },
  archivedBody: {
    fontSize: 11,
    lineHeight: 17,
    color: "#F0E0C8",
  },
  backplateRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 12,
    paddingHorizontal: 4,
  },
  backplateLabel: {
    fontSize: 9,
    letterSpacing: 1.4,
    color: "#7A5A35",
    fontWeight: "600",
  },
  backplateThumb: {
    width: 140,
    height: 60,
    borderRadius: 3,
    backgroundColor: "#222",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#D4CCBC",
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
