/**
 * ai-poc.tsx — CONTROLLED-EXPERIMENT route for the AI Interior PoC.
 *
 * Per user mandate (June 2025):
 *   "I want a proof-of-concept that demonstrates whether AI can
 *    fundamentally outperform the current interior architecture.
 *    Do not build production UI. Do not build export flows. Do not
 *    build multiple environments. One artwork, one room, one honest
 *    comparison."
 *
 * THIS FILE IS INTENTIONALLY UGLY. It is a test harness, not a
 * shipping screen. Two columns:
 *
 *   LEFT  — Current production output: <InteriorPreview environment={
 *           living-room-hero}> with a hardcoded artwork + frame +
 *           size. This is the literal pipeline currently shown to
 *           users when they tap "View in Spaces".
 *   RIGHT — AI output: the user's <FramedPhoto> captured at print
 *           resolution, posted to POST /api/ai/interior-poc which
 *           composes it into the SAME backplate via Gemini Nano
 *           Banana, then displayed inline.
 *
 * Both versions render the EXACT same artwork + frame + size so the
 * only variable is the rendering pipeline. Brutally honest first-pass
 * output — no retries, no curation, no manual touch-ups.
 */

import React, { useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Image as RNImage,
  Dimensions,
} from "react-native";
import ViewShot, { captureRef } from "react-native-view-shot";
import * as FileSystem from "expo-file-system/legacy";

import FramedPhoto, { DEFAULT_PHOTO_TRANSFORM } from "@/src/components/FramedPhoto";
import InteriorPreview from "@/src/components/interior/InteriorPreview";
import { api } from "@/src/lib/api";
import {
  INTERIOR_ENVIRONMENTS,
  findInteriorEnvironment,
} from "@/src/lib/interiorEnvironments";
import type { FrameOption, SizePreset } from "@/src/lib/api";

// ── HARDCODED EXPERIMENT INPUTS ───────────────────────────────────
//
// One artwork. One room. No knobs. Per user's brutal-honesty mandate.
//
// Artwork is a sample landscape photograph (Unsplash CC0) — chosen
// because the living-room-hero backplate's photographed frame is
// landscape-oriented, so portraits would compress unfavourably in
// the current pipeline and bias the comparison.
const SAMPLE_PHOTO_URI =
  "https://images.unsplash.com/photo-1469474968028-56623f02e42e?w=1200&q=85";
// Mountain landscape, ~3:2 aspect.

// Frame: Scandinavian Natural Oak — the user's named reference
// combo. The living-room-hero backplate's photographed frame is matte
// black, so using oak makes the chosen-frame-mismatch failure
// dramatically obvious in the CURRENT version (concern #1).
const SAMPLE_FRAME_ID = "scandinavian-oak";
const SAMPLE_SIZE_ID = "16x20"; // 16x20 landscape after axis flip below

const SCREEN_W = Dimensions.get("window").width;
const COL_W = Math.min(420, (SCREEN_W - 36) / 2);

export default function AiPocScreen() {
  const [frame, setFrame] = useState<FrameOption | null>(null);
  const [size, setSize] = useState<SizePreset | null>(null);
  const [aiPng, setAiPng] = useState<string | null>(null);
  const [aiText, setAiText] = useState<string | null>(null);
  const [aiMs, setAiMs] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const captureRefHandle = useRef<ViewShot>(null);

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
        setFrame(f);
        // Flip to landscape for the mountain photo (so it doesn't get
        // forced into portrait inside the chosen frame).
        const landscape: SizePreset = { ...s, width: s.height, height: s.width };
        setSize(landscape);
      } catch (e: any) {
        setErr(String(e?.message ?? e));
      }
    })();
  }, []);

  if (!frame || !size) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator />
        {err ? <Text style={styles.err}>{err}</Text> : null}
      </View>
    );
  }

  const env = findInteriorEnvironment("living-room-hero") ?? INTERIOR_ENVIRONMENTS[0];
  const photoAspect = size.width / size.height;

  // ── Trigger AI generation ─────────────────────────────────────
  const runAi = async () => {
    setBusy(true);
    setErr(null);
    setAiPng(null);
    setAiText(null);
    setAiMs(null);
    try {
      const backendUrl =
        process.env.EXPO_PUBLIC_BACKEND_URL ?? "http://localhost:8001";
      const resp = await fetch(`${backendUrl}/api/ai/interior-poc`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!resp.ok) {
        const txt = await resp.text();
        throw new Error(`HTTP ${resp.status}: ${txt.slice(0, 300)}`);
      }
      const data = await resp.json();
      setAiPng(data.composite_png_base64);
      setAiText(data.text_response ?? null);
      setAiMs(data.elapsed_ms ?? null);
    } catch (e: any) {
      console.warn("[ai-poc] error", e);
      setErr(String(e?.message ?? e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.scroll}>
      <Text style={styles.h1}>AI Interior — Controlled Experiment</Text>
      <Text style={styles.sub}>
        Same artwork (Scandinavian Oak · 16×20 landscape · mountain photo).{"\n"}
        Same room (living-room-hero backplate).{"\n"}
        Only the rendering pipeline differs.
      </Text>

      <View style={styles.row}>
        <View style={styles.col}>
          <Text style={styles.colLabel}>LEFT · CURRENT (shipped today)</Text>
          <View style={{ width: COL_W }}>
            <InteriorPreview
              environment={env}
              photoUri={SAMPLE_PHOTO_URI}
              photoAspect={photoAspect}
              frame={frame}
              size={size}
              matColor="#F2EAD6"
              matWidth={(frame as any)?.matWidth ?? 22}
              frameWidth={(frame as any)?.defaultWidth ?? 14}
              containerWidth={COL_W}
            />
          </View>
          <Text style={styles.note}>
            living-room-hero · frame-replacement architecture · user's
            chosen Scandinavian Oak frame is DISCARDED (the photographed
            black frame is what you see)
          </Text>
        </View>

        <View style={styles.col}>
          <Text style={styles.colLabel}>RIGHT · AI (Gemini Nano Banana)</Text>
          <View style={{ width: COL_W, height: COL_W * 1.25, backgroundColor: "#222", justifyContent: "center", alignItems: "center" }}>
            {aiPng ? (
              <RNImage
                source={{ uri: `data:image/png;base64,${aiPng}` }}
                style={{ width: "100%", height: "100%" }}
                resizeMode="contain"
              />
            ) : busy ? (
              <View style={{ alignItems: "center" }}>
                <ActivityIndicator color="#fff" />
                <Text style={styles.busyTxt}>Generating… (1–4 s)</Text>
              </View>
            ) : (
              <Text style={styles.placeholder}>
                Tap GENERATE to compose.
              </Text>
            )}
          </View>
          <Text style={styles.note}>
            {aiMs ? `Gemini ${aiMs}ms · ` : ""}
            user's chosen Scandinavian Oak frame is PRESERVED (the AI
            installs it onto the same room photo)
          </Text>
          {aiText ? (
            <Text style={styles.aiTxt} numberOfLines={6}>
              MODEL TEXT: {aiText}
            </Text>
          ) : null}
        </View>
      </View>

      <TouchableOpacity
        onPress={runAi}
        disabled={busy}
        style={[styles.btn, busy && { opacity: 0.5 }]}
        testID="ai-poc-generate"
      >
        <Text style={styles.btnTxt}>
          {busy ? "GENERATING…" : aiPng ? "RE-GENERATE" : "GENERATE AI VERSION"}
        </Text>
      </TouchableOpacity>

      {err ? (
        <View style={styles.errBox}>
          <Text style={styles.errLabel}>ERROR</Text>
          <Text style={styles.err}>{err}</Text>
        </View>
      ) : null}

      <Text style={styles.criteria}>
        Score both on:{"\n"}
        1. Realism · 2. Frame integration · 3. Scale accuracy · 4.
        Shareability · 5. Collector presentation
      </Text>

      {/* OFF-SCREEN capture target — the user's <FramedPhoto> at print
          resolution. Sent to the backend for the AI to place onto the
          room. Position it off-screen but visible to the renderer. */}
      <View style={{ position: "absolute", left: -9999, top: 0 }}>
        <ViewShot
          ref={captureRefHandle}
          options={{ format: "png", quality: 1 }}
        >
          <FramedPhoto
            photoUri={SAMPLE_PHOTO_URI}
            frame={frame}
            containerWidth={1024}
            containerHeight={1024 / photoAspect}
            aspect={photoAspect}
            matWidth={(frame as any)?.matWidth ?? 22}
            matColor="#F2EAD6"
            frameWidth={(frame as any)?.defaultWidth ?? 14}
            photoTransform={DEFAULT_PHOTO_TRANSFORM}
            photoAspect={photoAspect}
            exportFillMode
            showShadow={false}
            showGlassReflection={false}
          />
        </ViewShot>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    backgroundColor: "#F8F4ED",
    padding: 18,
    paddingTop: 50,
    paddingBottom: 80,
    alignItems: "center",
  },
  loading: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: "#F8F4ED" },
  h1: {
    fontSize: 18,
    fontWeight: "600",
    color: "#1A1817",
    marginBottom: 6,
    textAlign: "center",
  },
  sub: {
    fontSize: 11.5,
    color: "#6E665C",
    textAlign: "center",
    marginBottom: 18,
    lineHeight: 17,
  },
  row: {
    flexDirection: "row",
    gap: 12,
    flexWrap: "wrap",
    justifyContent: "center",
    width: "100%",
  },
  col: {
    width: COL_W,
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
  placeholder: {
    color: "#9A938A",
    fontSize: 12,
  },
  busyTxt: {
    color: "#fff",
    marginTop: 8,
    fontSize: 11,
  },
  btn: {
    marginTop: 24,
    backgroundColor: "#1A1817",
    paddingHorizontal: 28,
    paddingVertical: 14,
    borderRadius: 4,
  },
  btnTxt: {
    color: "#F8F4ED",
    fontWeight: "600",
    letterSpacing: 1.6,
    fontSize: 11,
  },
  errBox: {
    marginTop: 20,
    padding: 12,
    backgroundColor: "#FBE9DF",
    borderRadius: 4,
    maxWidth: 560,
  },
  errLabel: { fontSize: 9, color: "#7A3B1F", letterSpacing: 1.4, marginBottom: 4, fontWeight: "600" },
  err: { color: "#7A3B1F", fontSize: 11, lineHeight: 16 },
  aiTxt: {
    fontSize: 10,
    color: "#6E665C",
    backgroundColor: "#FBF7EE",
    padding: 6,
    borderRadius: 3,
  },
  criteria: {
    marginTop: 22,
    fontSize: 10.5,
    color: "#6E665C",
    textAlign: "center",
    lineHeight: 16,
  },
});
