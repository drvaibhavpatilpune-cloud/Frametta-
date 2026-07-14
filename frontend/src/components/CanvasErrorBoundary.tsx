/**
 * CanvasErrorBoundary — Sprint 2026-07-09-g state machine stabilization.
 *
 * The Studio canvas (`TemplatedFramedPhoto` → `SkiaTemplateCanvas`)
 * is the single most complex render surface in the app — homography
 * warps, procedural moulding, mat bevel, shadow layers, image
 * caches. If any of these throws during a render pass, React's
 * default behaviour is to unmount the entire subtree, which leaves
 * the studio screen with a broken split-color void and — more
 * critically — can freeze parent state (tab buttons, sliders) until
 * the whole component tree is replaced.
 *
 * This boundary catches those throws, logs them once (dev-only),
 * and renders a graceful static "loading placeholder" so the rest
 * of the studio UI (Frame / Mat / Scale / Caption / Export tabs)
 * remains fully interactive. Users can pick a different template,
 * change the mat, or reload the artwork to reset the boundary.
 */
import React from "react";
import { View, Text, StyleSheet, TouchableOpacity } from "react-native";

type Props = {
  children: React.ReactNode;
  /** Optional style forwarded to the fallback container. */
  style?: React.ComponentProps<typeof View>["style"];
};

type State = {
  hasError: boolean;
  errorMessage: string;
};

export default class CanvasErrorBoundary extends React.Component<Props, State> {
  state: State = { hasError: false, errorMessage: "" };

  static getDerivedStateFromError(err: Error): State {
    return {
      hasError: true,
      errorMessage: err?.message ?? "Canvas render failed",
    };
  }

  componentDidCatch(err: Error, info: React.ErrorInfo) {
    if (__DEV__) {
      console.warn("[CanvasErrorBoundary] caught", err, info?.componentStack);
    }
  }

  handleReset = () => {
    this.setState({ hasError: false, errorMessage: "" });
  };

  render() {
    if (this.state.hasError) {
      return (
        <View
          style={[styles.fallback, this.props.style]}
          testID="canvas-error-fallback"
        >
          <Text style={styles.title}>Studio couldn&apos;t render this composition</Text>
          <Text style={styles.body}>
            Try a different frame, mat colour, or reload your artwork.
          </Text>
          <TouchableOpacity
            accessibilityRole="button"
            onPress={this.handleReset}
            style={styles.btn}
            testID="canvas-error-retry"
          >
            <Text style={styles.btnTxt}>Reset canvas</Text>
          </TouchableOpacity>
        </View>
      );
    }

    return <>{this.props.children}</>;
  }
}

const styles = StyleSheet.create({
  fallback: {
    flex: 1,
    minHeight: 200,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
    // Warm plaster gradient tone — matches the Skia canvas fallback
    // so a caught render error visually blends into the studio's
    // "gallery wall" empty state instead of a broken white panel.
    backgroundColor: "#EEE7D6",
    borderRadius: 12,
  },
  title: {
    color: "#1E1C1A",
    fontSize: 15,
    fontWeight: "600",
    textAlign: "center",
    marginBottom: 6,
  },
  body: {
    color: "#3A3A3A",
    fontSize: 12.5,
    lineHeight: 17,
    textAlign: "center",
    maxWidth: 280,
  },
  btn: {
    marginTop: 18,
    paddingVertical: 10,
    paddingHorizontal: 22,
    borderRadius: 999,
    backgroundColor: "#1E1C1A",
  },
  btnTxt: {
    color: "#EEE7D6",
    fontSize: 13,
    fontWeight: "600",
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
});
