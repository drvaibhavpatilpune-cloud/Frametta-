/**
 * ai-poc-benchmark.tsx — ARCHIVED (June 2025)
 *
 * ╔══════════════════════════════════════════════════════════════╗
 * ║  STATUS: ARCHIVED — NOT IN PRODUCTION                        ║
 * ║  AI Interior was sunset after Flux Fill Pro evaluation.      ║
 * ║  This route is preserved for reference; not linked from      ║
 * ║  any user-facing navigation.                                 ║
 * ╚══════════════════════════════════════════════════════════════╝
 *
 * Benchmark-image selection harness used during the AI Interior
 * evaluation. Candidate #1 (dune photo on deep green wall) was
 * chosen as the north-star benchmark. Both Gemini Nano Banana and
 * Flux Fill Pro failed to reproduce its editorial quality, leading
 * to the sunset decision. Kept as reference if model quality
 * evolves and the experiment is revisited.
 */

import React from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Image as RNImage,
  TouchableOpacity,
  Linking,
} from "react-native";

type Candidate = {
  id: number;
  url: string;
  note: string;
};

const CANDIDATES: Candidate[] = [
  {
    id: 1,
    url: "https://images.unsplash.com/photo-1610565463065-62a684aea256?crop=entropy&cs=srgb&fm=jpg&q=85",
    note: "Single framed artwork on rich green wall — frame & mat clearly visible, artwork dominates the composition, editorial presentation.",
  },
  {
    id: 2,
    url: "https://images.unsplash.com/photo-1672860044506-e3ec09653e82?crop=entropy&cs=srgb&fm=jpg&q=85",
    note: "Vibrant artwork above fireplace in collector living room — risk: fireplace could compete as a focal point.",
  },
  {
    id: 3,
    url: "https://images.unsplash.com/photo-1722995469996-a24ba7c8a833?crop=entropy&cs=srgb&fm=jpg&q=85",
    note: "Single framed picture in living room — clean presentation, visible frame and mat, calm restrained palette.",
  },
  {
    id: 4,
    url: "https://images.unsplash.com/photo-1632258521940-b29d7d2ae9f5?crop=entropy&cs=srgb&fm=jpg&q=85",
    note: "Single floral artwork on wall — frame and mat clearly visible, artwork-first composition.",
  },
  {
    id: 5,
    url: "https://images.unsplash.com/photo-1676107981869-2521b9c407ad?crop=entropy&cs=srgb&fm=jpg&q=85",
    note: "Minimalist single framed picture on white wall — gallery-style display, clean & aspirational.",
  },
  {
    id: 6,
    url: "https://images.pexels.com/photos/16799045/pexels-photo-16799045.jpeg?auto=compress&cs=tinysrgb&dpr=2&h=650&w=940",
    note: "Artistic room with framed art as hero — premium editorial feel, collector-grade aesthetic.",
  },
  {
    id: 7,
    url: "https://images.unsplash.com/photo-1575909699392-49857a8e854e?crop=entropy&cs=srgb&fm=jpg&q=85",
    note: "Orange cat painting with white frame — close-up artwork focus, frame and mat prominent. Risk: too tight, more product-shot than room-shot.",
  },
  {
    id: 8,
    url: "https://images.unsplash.com/photo-1656274904167-733006f526ea?crop=entropy&cs=srgb&fm=jpg&q=85",
    note: "Single painting on wall — simple clean presentation, artwork is the clear subject.",
  },
];

export default function BenchmarkScreen() {
  return (
    <ScrollView contentContainerStyle={styles.scroll}>
      <Text style={styles.h1}>AI Interior — Aspirational Benchmark Picker</Text>
      <Text style={styles.sub}>
        Pick the ONE candidate that nails:{"\n"}
        “Would an artist stop scrolling and post this BECAUSE of the
        artwork?”{"\n\n"}
        If the answer is “because the room is beautiful” → REJECT.{"\n"}
        If the answer is “because my artwork looks amazing” → KEEP.
      </Text>

      {CANDIDATES.map((c) => (
        <View key={c.id} style={styles.card}>
          <View style={styles.cardHead}>
            <Text style={styles.idTxt}>CANDIDATE #{c.id}</Text>
            <TouchableOpacity onPress={() => Linking.openURL(c.url)}>
              <Text style={styles.linkTxt}>OPEN FULL ↗</Text>
            </TouchableOpacity>
          </View>
          <RNImage
            source={{ uri: c.url }}
            style={styles.thumb}
            resizeMode="cover"
          />
          <Text style={styles.note}>{c.note}</Text>
        </View>
      ))}

      <Text style={styles.foot}>
        Reply to the chat with the candidate number you pick (or “none — try
        again with these adjustments…”).
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    backgroundColor: "#F8F4ED",
    padding: 18,
    paddingTop: 40,
    paddingBottom: 80,
  },
  h1: {
    fontSize: 18,
    fontWeight: "600",
    color: "#1A1817",
    textAlign: "center",
    marginBottom: 8,
  },
  sub: {
    fontSize: 12,
    color: "#6E665C",
    textAlign: "center",
    lineHeight: 17,
    marginBottom: 22,
    fontStyle: "italic",
  },
  card: {
    backgroundColor: "#FBF7EE",
    padding: 14,
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#D4CCBC",
    marginBottom: 16,
  },
  cardHead: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 10,
  },
  idTxt: {
    fontSize: 11,
    letterSpacing: 1.8,
    color: "#7A5A35",
    fontWeight: "700",
  },
  linkTxt: {
    fontSize: 10,
    letterSpacing: 1.4,
    color: "#1A1817",
    fontWeight: "600",
  },
  thumb: {
    width: "100%",
    aspectRatio: 1.4,
    borderRadius: 4,
    backgroundColor: "#222",
    marginBottom: 10,
  },
  note: {
    fontSize: 12,
    color: "#3C342B",
    lineHeight: 17,
  },
  foot: {
    marginTop: 12,
    fontSize: 11,
    color: "#6E665C",
    textAlign: "center",
    fontStyle: "italic",
  },
});
