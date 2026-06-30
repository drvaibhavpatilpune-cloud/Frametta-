/**
 * useTransientToast — tiny hook that surfaces a short-lived inline
 * toast and self-dismisses after a configurable duration.
 *
 * Sprint 2026-06-29 — built to back the "Image uploaded
 * successfully" feedback after the hosted-upload spinner dismounts
 * on both Custom Studio and the AI Interior Designer.
 *
 * Safety contract:
 *   • Auto-dismiss is driven by a single `setTimeout`. We keep the
 *     handle in a ref and clear it on every new `show()` call AND
 *     on component unmount, so a rapid-fire upload sequence (e.g.
 *     room photo followed by artwork) never leaves a stale timer
 *     queued against an unmounted screen — that pattern is the
 *     classic source of the "Can't perform a React state update on
 *     an unmounted component" warning.
 *   • `mountedRef` gates the trailing `setVisible(false)` so the
 *     state setter is a no-op after unmount.
 *
 * Visual rendering is the caller's responsibility — the hook only
 * owns the boolean + message + lifecycle. Keeps the component flat
 * and avoids dragging styling decisions into the shared utility.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Platform, ToastAndroid } from "react-native";

export type UseTransientToast = {
  visible: boolean;
  message: string;
  show: (msg: string, durationMs?: number) => void;
  hide: () => void;
};

const DEFAULT_DURATION_MS = 2000;

export function useTransientToast(): UseTransientToast {
  const [visible, setVisible] = useState(false);
  const [message, setMessage] = useState<string>("");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef<boolean>(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      // Guard against setState-after-unmount during a flaky network
      // window — the spinner can dismount slightly after the host
      // screen if the user navigates away mid-upload.
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  const hide = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (mountedRef.current) setVisible(false);
  }, []);

  const show = useCallback(
    (msg: string, durationMs: number = DEFAULT_DURATION_MS) => {
      if (!mountedRef.current) return;
      // Android: fire the native toast as a free additive UX.
      if (Platform.OS === "android") {
        try {
          ToastAndroid.show(
            msg,
            durationMs > 2400 ? ToastAndroid.LONG : ToastAndroid.SHORT,
          );
        } catch {
          /* noop */
        }
      }
      // Clear any in-flight timer so back-to-back show() calls don't
      // collapse onto a single visual flash.
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      setMessage(msg);
      setVisible(true);
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        if (mountedRef.current) setVisible(false);
      }, durationMs);
    },
    [],
  );

  return { visible, message, show, hide };
}
