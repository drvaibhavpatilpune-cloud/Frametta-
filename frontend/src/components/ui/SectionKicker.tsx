/**
 * SectionKicker — canonical gold ALL-CAPS section headline.
 * Sprint 2026-07-17 visual polish pass.
 *
 * Every panel opens with a small tracked-out gold headline of the
 * form `FRAME · Satin Silver`. This component enforces the exact
 * type + colour + tracking so every panel matches pixel-for-pixel.
 * Previously each panel hand-rolled its own combination of
 * fontSize 10 / 11, weight 600 / 700, letterSpacing 0.8 / 1.4 →
 * they visually drifted in the sheet.
 */
import React from "react";
import { StyleSheet, Text } from "react-native";
import { Gallery, Spacing, Type } from "@/src/lib/theme";

export interface SectionKickerProps {
  /** The category label, e.g. "FRAME". Will be uppercased. */
  label: string;
  /** Optional selected-value suffix rendered after a middle-dot. */
  value?: string;
  testID?: string;
}

export function SectionKicker({ label, value, testID }: SectionKickerProps) {
  return (
    <Text style={styles.txt} testID={testID} numberOfLines={2}>
      <Text style={styles.brand}>{label.toUpperCase()}</Text>
      {value ? (
        <>
          <Text style={styles.dot}>{"  ·  "}</Text>
          <Text style={styles.value}>{value}</Text>
        </>
      ) : null}
    </Text>
  );
}

const styles = StyleSheet.create({
  txt: {
    ...Type.sectionKicker,
    marginBottom: Spacing.xs,
  },
  brand: {
    color: Gallery.gold,
  },
  dot: {
    color: Gallery.inkDim,
    fontWeight: "400",
    letterSpacing: 0,
  },
  value: {
    color: Gallery.inkSoft,
    fontWeight: "600",
    letterSpacing: 0.6,
  },
});
