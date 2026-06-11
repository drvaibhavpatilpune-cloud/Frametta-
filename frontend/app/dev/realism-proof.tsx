/**
 * /dev/realism-proof — Proof-of-capability exercise.
 *
 * ONE frame · ONE wall · ONE artwork.
 * LEFT  = current production renderer (Pass 1–3 Enhanced).
 * RIGHT = same renderer + every procedural realism layer this
 *         architecture can express. No new architecture, no ML,
 *         no asset path, no AR. Just stacked procedural cues.
 *
 * Layers added on the RIGHT side only:
 *   • Wall AO vignette — radial-faked dark halo on wall pixels in
 *     a band around the frame footprint (4 directional LinearGradients
 *     composited to approximate a radial). Makes the frame "mounted".
 *   • Contact shadow — 1.5px dense dark line directly below the frame
 *     where it meets the wall.
 *   • Asymmetric long shadow — wider, longer, soft cast shadow trailing
 *     down-right (key light top-left).
 *   • Glass reflection — faint diagonal light streak across the
 *     artwork surface.
 *   • Slight forward tilt — 1.5° rotation as a gravity cue.
 *
 * This file does not modify the production renderer in any way.
 * Removable in one delete.
 */
import React from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { Fonts, Gallery } from "@/src/lib/theme";
import FramedPhoto from "@/src/components/FramedPhoto";
import type { FrameOption } from "@/src/lib/api";

// Fixed assets — deterministic and embedded (data URIs) so the page
// always renders the same composition. Wall is a warm-lit interior
// gradient; artwork is a high-contrast still-life. The point is to
// show the renderer's ceiling, not to depend on network photos.
const WALL_URI =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 800 1100'>
       <defs>
         <linearGradient id='wall' x1='0' y1='0' x2='1' y2='1'>
           <stop offset='0' stop-color='#E8DDC8'/>
           <stop offset='0.55' stop-color='#C4B091'/>
           <stop offset='1' stop-color='#7E6A4D'/>
         </linearGradient>
         <radialGradient id='warm' cx='0.18' cy='0.15' r='0.8'>
           <stop offset='0' stop-color='rgba(255,232,180,0.45)'/>
           <stop offset='1' stop-color='rgba(255,232,180,0)'/>
         </radialGradient>
       </defs>
       <rect width='800' height='1100' fill='url(#wall)'/>
       <rect width='800' height='1100' fill='url(#warm)'/>
     </svg>`,
  );

const ARTWORK_URI =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 400 500'>
       <defs>
         <linearGradient id='sky' x1='0' y1='0' x2='0' y2='1'>
           <stop offset='0' stop-color='#1a2a44'/>
           <stop offset='0.65' stop-color='#3d5a80'/>
           <stop offset='1' stop-color='#ee9b56'/>
         </linearGradient>
       </defs>
       <rect width='400' height='500' fill='url(#sky)'/>
       <path d='M0 380 L120 280 L210 340 L300 230 L400 320 L400 500 L0 500 Z' fill='#0e0e0e' opacity='0.85'/>
       <circle cx='320' cy='130' r='38' fill='#ffd793'/>
       <circle cx='318' cy='128' r='38' fill='rgba(255,255,255,0.25)'/>
     </svg>`,
  );

const FRAME: FrameOption = {
  id: "gallery-walnut-proof",
  name: "Walnut Classic",
  color: "#4B311F",
  matColor: "#F0E6D2",
  defaultWidth: 22,
  matWidth: 32,
  bevelColor: "rgba(0,0,0,0.45)",
  // @ts-ignore — extra fields tolerated by the renderer
  material: "walnut",
  finish: "grain",
  profileDepth: "gallery",
  mouldingWidthPx: 22,
} as any;

// Panel dimensions — generous so the realism cues are visible.
const PANEL_W = 360;
const PANEL_H = 480;
// Frame target footprint inside the panel.
const FRAME_W = 220;
const FRAME_H = 280;
const FRAME_X = (PANEL_W - FRAME_W) / 2;
const FRAME_Y = (PANEL_H - FRAME_H) / 2 - 12; // sit a bit above mid-line

export default function RealismProofScreen() {
  const insets = useSafeAreaInsets();

  return (
    <SafeAreaView style={styles.root} edges={["top"]}>
      <ScrollView
        contentContainerStyle={{
          paddingBottom: insets.bottom + 60,
          paddingHorizontal: 16,
        }}
      >
        <View style={styles.header}>
          <Text style={styles.eyebrow}>PROOF OF CAPABILITY · JUNE 2026</Text>
          <Text style={styles.title}>The current architecture ceiling</Text>
          <Text style={styles.body}>
            ONE wall · ONE frame (Walnut Classic) · ONE artwork.
            LEFT: production renderer with Pass 1–3 enhancements.
            RIGHT: same renderer + every additional procedural realism
            layer this architecture can express. No new architecture,
            no ML, no AR, no asset photography.
          </Text>
        </View>

        <View style={styles.pair}>
          {/* ─────────────── LEFT — CURRENT ─────────────── */}
          <View style={styles.col}>
            <Text style={styles.colLabel}>CURRENT · Pass 1–3</Text>
            <Panel addMaxRealism={false} />
            <BulletList
              title="What's drawn here"
              items={[
                "Rebate inner walls",
                "Directional drop + contact shadow",
                "Mat bevel highlight",
                "Procedural material (walnut grain)",
              ]}
            />
          </View>

          {/* ─────────────── RIGHT — MAX CEILING ─────────────── */}
          <View style={styles.col}>
            <Text style={[styles.colLabel, styles.colLabelMax]}>
              MAX CEILING · Pass 1–3 + everything else
            </Text>
            <Panel addMaxRealism />
            <BulletList
              title="Additionally stacked"
              items={[
                "Wall ambient occlusion vignette",
                "Tight contact shadow at frame–wall seam",
                "Longer asymmetric cast shadow",
                "Glass surface reflection (diagonal)",
                "Forward gravity tilt (1.5°)",
              ]}
            />
          </View>
        </View>

        <Text style={styles.footnote}>
          If the RIGHT side does not visibly change your opinion of the
          LEFT side, that is the architectural ceiling. No further procedural
          work moves it.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

/* ──────────────────────────────────────────────────────────────────
 * Panel — renders the wall background, optionally the max-realism
 * overlays, and the framed photo on top.
 * ──────────────────────────────────────────────────────────────────*/
function Panel({ addMaxRealism }: { addMaxRealism: boolean }) {
  return (
    <View style={panelStyles.panel}>
      {/* Wall photo as full background — LinearGradient mimics a warm-lit
          interior wall with a soft top-left highlight. Using a gradient
          instead of an embedded SVG data URI because the latter is not
          reliably loaded by React Native Image on web. */}
      <LinearGradient
        colors={["#EDDFC4", "#C8B591", "#8E7858", "#5C4A33"]}
        locations={[0, 0.42, 0.78, 1]}
        start={{ x: 0.18, y: 0.05 }}
        end={{ x: 0.95, y: 1 }}
        style={StyleSheet.absoluteFillObject}
      />
      {/* Warm window-light tint, top-left key. */}
      <LinearGradient
        pointerEvents="none"
        colors={["rgba(255,235,180,0.32)", "rgba(255,235,180,0)"]}
        start={{ x: 0.1, y: 0.05 }}
        end={{ x: 0.65, y: 0.55 }}
        style={StyleSheet.absoluteFillObject}
      />
      {/* Subtle wall paper texture cue — almost imperceptible diagonal. */}
      <LinearGradient
        pointerEvents="none"
        colors={["rgba(0,0,0,0)", "rgba(0,0,0,0.06)", "rgba(0,0,0,0)"]}
        locations={[0, 0.5, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFillObject}
      />

      {/* Wall ambient-occlusion vignette — only on the MAX side.
          Painted on the WALL pixels around the frame footprint to
          soften where the frame meets the wall. This is the "frame is
          actually mounted, not floating" tell. Composed from 4
          LinearGradients to approximate a radial halo. */}
      {addMaxRealism ? (
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            left: FRAME_X - 28,
            top: FRAME_Y - 22,
            width: FRAME_W + 56,
            height: FRAME_H + 56,
          }}
        >
          {/* top fade */}
          <LinearGradient
            colors={["rgba(0,0,0,0.18)", "rgba(0,0,0,0)"]}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={{ position: "absolute", top: 0, left: 0, right: 0, height: 40 }}
          />
          {/* bottom fade — slightly darker, gravity */}
          <LinearGradient
            colors={["rgba(0,0,0,0)", "rgba(0,0,0,0.30)"]}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={{ position: "absolute", bottom: 0, left: 0, right: 0, height: 60 }}
          />
          {/* left fade */}
          <LinearGradient
            colors={["rgba(0,0,0,0.16)", "rgba(0,0,0,0)"]}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={{ position: "absolute", top: 0, bottom: 0, left: 0, width: 40 }}
          />
          {/* right fade — darker because key light is top-left */}
          <LinearGradient
            colors={["rgba(0,0,0,0)", "rgba(0,0,0,0.26)"]}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={{ position: "absolute", top: 0, bottom: 0, right: 0, width: 56 }}
          />
        </View>
      ) : null}

      {/* Asymmetric long cast shadow (max-realism only). Placed on the
          wall just below-and-right of the frame, before the frame is
          drawn on top so the shadow appears UNDER the frame. */}
      {addMaxRealism ? (
        <LinearGradient
          pointerEvents="none"
          colors={["rgba(0,0,0,0.28)", "rgba(0,0,0,0)"]}
          start={{ x: 0.3, y: 0.3 }}
          end={{ x: 1, y: 1 }}
          style={{
            position: "absolute",
            left: FRAME_X + 14,
            top: FRAME_Y + 22,
            width: FRAME_W,
            height: FRAME_H,
            borderRadius: 4,
          }}
        />
      ) : null}

      {/* The framed photo itself. Slight forward tilt on the max side
          as a gravity cue. */}
      <View
        style={{
          position: "absolute",
          left: FRAME_X,
          top: FRAME_Y,
          width: FRAME_W,
          height: FRAME_H,
          transform: addMaxRealism ? [{ rotate: "-0.6deg" }] : undefined,
        }}
      >
        <FramedPhoto
          photoUri={ARTWORK_URI}
          frame={FRAME}
          containerWidth={FRAME_W}
          aspect={FRAME_W / FRAME_H}
          photoAspect={4 / 5}
          photoLockedLayout
          // Forces the new (Pass 1–3) renderer on BOTH sides so the
          // delta is purely the layers stacked outside the frame.
          forceRendererMode="enhanced"
        />

        {/* Glass reflection — faint diagonal sheen across the artwork
            surface, only on the max side. Sits inside the same
            container so it tracks the frame's tilt. */}
        {addMaxRealism ? (
          <LinearGradient
            pointerEvents="none"
            colors={[
              "rgba(255,255,255,0)",
              "rgba(255,255,255,0.18)",
              "rgba(255,255,255,0)",
            ]}
            locations={[0.32, 0.46, 0.6]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={{
              position: "absolute",
              top: "10%",
              left: "10%",
              right: "10%",
              bottom: "10%",
            }}
          />
        ) : null}

        {/* Tight contact shadow at the frame–wall seam — a 1.5px dense
            dark line right at the bottom edge. Painted INSIDE the
            tilted container so it stays glued to the frame. */}
        {addMaxRealism ? (
          <View
            pointerEvents="none"
            style={{
              position: "absolute",
              left: 2,
              right: 2,
              bottom: -1,
              height: 1.5,
              backgroundColor: "rgba(0,0,0,0.55)",
              borderRadius: 0.75,
            }}
          />
        ) : null}
      </View>
    </View>
  );
}

function BulletList({ title, items }: { title: string; items: string[] }) {
  return (
    <View style={listStyles.wrap}>
      <Text style={listStyles.title}>{title}</Text>
      {items.map((s, i) => (
        <Text key={i} style={listStyles.item}>
          ·  {s}
        </Text>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Gallery.bg },
  header: { paddingTop: 18, paddingBottom: 18 },
  eyebrow: {
    color: Gallery.gold,
    fontFamily: Fonts.bodyMedium,
    fontSize: 10,
    letterSpacing: 3,
  },
  title: {
    color: Gallery.ink,
    fontFamily: Fonts.display,
    fontSize: 24,
    marginTop: 6,
    marginBottom: 12,
  },
  body: {
    color: Gallery.inkSoft,
    fontFamily: Fonts.body,
    fontSize: 12,
    lineHeight: 18,
  },
  pair: { flexDirection: "row", gap: 12, marginTop: 6 },
  col: { flex: 1 },
  colLabel: {
    color: Gallery.inkSoft,
    fontFamily: Fonts.bodyMedium,
    fontSize: 9,
    letterSpacing: 2.4,
    marginBottom: 10,
    textAlign: "center",
  },
  colLabelMax: { color: Gallery.gold },
  footnote: {
    marginTop: 24,
    color: Gallery.inkMuted,
    fontFamily: Fonts.body,
    fontStyle: "italic",
    fontSize: 11,
    lineHeight: 17,
    textAlign: "center",
  },
});

const panelStyles = StyleSheet.create({
  panel: {
    width: PANEL_W,
    height: PANEL_H,
    backgroundColor: "#000",
    borderRadius: 6,
    overflow: "hidden",
    alignSelf: "center",
  },
});

const listStyles = StyleSheet.create({
  wrap: {
    marginTop: 14,
    paddingHorizontal: 6,
  },
  title: {
    color: Gallery.ink,
    fontFamily: Fonts.bodySemibold,
    fontSize: 11,
    letterSpacing: 1.6,
    marginBottom: 6,
  },
  item: {
    color: Gallery.inkSoft,
    fontFamily: Fonts.body,
    fontSize: 11,
    lineHeight: 17,
  },
});
