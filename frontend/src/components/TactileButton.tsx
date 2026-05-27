import React, { useRef } from "react";
import {
  Animated,
  Pressable,
  StyleProp,
  ViewStyle,
  PressableProps,
  Easing,
} from "react-native";
import * as Haptics from "expo-haptics";

/**
 * TactileButton — Phase F2 premium press-feedback wrapper.
 *
 * Reads as a luxury physical button rather than a generic touchable.
 * On press-in the entire content gently scales to 0.97 and dips to 0.85
 * opacity over a fast 90ms cinematic ease-out, then springs back to
 * 1.0 / 1.0 over a slower 220ms ease-out on release. The asymmetric
 * timing (faster press-in than release) mirrors the felt rhythm of a
 * physical button — quick depression, slower mechanical return.
 *
 * Optional light selection haptic on press-in for "tactile" feel.
 *
 * Design philosophy (per F2 brief): "slow-confidence premium".
 * Avoid: aggressive spring physics, oversized scale (>0.95), abrupt
 * snapping. The motion should be felt subliminally, never read as
 * an animation in itself.
 */
type TactileButtonProps = PressableProps & {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  /** When true, fires a light selection haptic on press-in. */
  haptic?: boolean;
  /** Press-in scale floor — default 0.97. Lower = more depression
   *  feedback. Do NOT go below 0.94 (becomes playful, not premium). */
  scaleTo?: number;
  /** Press-in opacity floor — default 0.85. */
  opacityTo?: number;
  /** Disable the press feedback entirely (e.g., when the button is
   *  in a loading state). */
  disableFeedback?: boolean;
};

export default function TactileButton({
  children,
  style,
  haptic = true,
  scaleTo = 0.97,
  opacityTo = 0.85,
  disableFeedback = false,
  onPressIn,
  onPressOut,
  disabled,
  ...rest
}: TactileButtonProps) {
  const scale = useRef(new Animated.Value(1)).current;
  const opacity = useRef(new Animated.Value(1)).current;

  // Cinematic ease-out curve — fast start, very gentle tail. Mirrors
  // Apple Wallet's button feedback and the F2 "slow-confidence
  // premium" direction. NOT a spring (springs read as playful).
  const EASE_CINEMATIC = Easing.bezier(0.22, 1, 0.36, 1);

  const handlePressIn = (e: any) => {
    if (!disableFeedback && !disabled) {
      Animated.parallel([
        Animated.timing(scale, {
          toValue: scaleTo,
          duration: 90,
          easing: EASE_CINEMATIC,
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: opacityTo,
          duration: 90,
          easing: EASE_CINEMATIC,
          useNativeDriver: true,
        }),
      ]).start();
      if (haptic) {
        Haptics.selectionAsync().catch(() => {});
      }
    }
    onPressIn?.(e);
  };

  const handlePressOut = (e: any) => {
    if (!disableFeedback && !disabled) {
      Animated.parallel([
        Animated.timing(scale, {
          toValue: 1,
          duration: 220,
          easing: EASE_CINEMATIC,
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 1,
          duration: 220,
          easing: EASE_CINEMATIC,
          useNativeDriver: true,
        }),
      ]).start();
    }
    onPressOut?.(e);
  };

  return (
    <Animated.View style={[{ transform: [{ scale }], opacity }, style]}>
      <Pressable
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        disabled={disabled}
        // Prevent the default Pressable's android_ripple / opacity
        // overlay — our Animated values are the single source of
        // truth for the feedback.
        android_ripple={null}
        {...rest}
      >
        {children}
      </Pressable>
    </Animated.View>
  );
}
