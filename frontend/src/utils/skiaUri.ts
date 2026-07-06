/**
 * skiaUri.ts — helpers that turn any local/remote URI into a
 * form Skia's `useImage` can actually paint on the web.
 *
 * ┌───────────────────────────────────────────────────────────┐
 * │ Why this exists                                           │
 * │                                                           │
 * │ Skia's `@shopify/react-native-skia` web build uses        │
 * │ CanvasKit under the hood. CanvasKit's texture loader      │
 * │ accepts:                                                  │
 * │   • `data:image/…;base64,…` URIs                          │
 * │   • Same-origin `http(s)://` URIs                         │
 * │   • Cross-origin `http(s)://` URIs when the server sends  │
 * │     `Access-Control-Allow-Origin: *`                      │
 * │                                                           │
 * │ It does NOT accept:                                       │
 * │   • `blob:` URIs (silently returns null image → the       │
 * │     Skia canvas paints an empty rectangle)                │
 * │   • `file:` URIs on web (these only work on native)       │
 * │                                                           │
 * │ Unfortunately Expo's `ImageManipulator.saveAsync` on web  │
 * │ produces `blob:` URIs by default. Any pipeline that      │
 * │ hands ImageManipulator output straight to Skia will      │
 * │ paint blank. Sprint 2026-07-08 hit this after the        │
 * │ optimistic-UI cropper refactor.                          │
 * └───────────────────────────────────────────────────────────┘
 */

import { Platform } from "react-native";

/**
 * Cheap synchronous check — is this URI something Skia can
 * paint directly, without any conversion?
 *
 * Note: on NATIVE (`ios`/`android`) `file://` URIs are Skia-safe.
 * On WEB they are not (Metro's dev server doesn't proxy the
 * device sandbox), so we require conversion.
 */
export function isSkiaSafeUri(uri: string): boolean {
  if (!uri) return false;
  if (uri.startsWith("data:")) return true;
  if (uri.startsWith("http://") || uri.startsWith("https://")) return true;
  if (uri.startsWith("file:")) return Platform.OS !== "web";
  return false;
}

/**
 * Convert a `blob:` (or any Skia-hostile) URI into a Skia-safe
 * `data:image/…;base64,…` URI on the web platform. On native, we
 * pass most local URIs through untouched because Skia's iOS /
 * Android bindings handle `file://` directly.
 *
 * Fast in practice: fetch(blob:) resolves synchronously from the
 * browser's in-memory blob store (no network), FileReader
 * base64-encodes in native code. Total budget for a ~500 KB
 * cropper output is typically ≤ 30 ms.
 *
 * On failure (rare — CORS-tainted canvas, revoked blob, etc.)
 * we log and return the original URI so the caller can at least
 * paint SOMETHING (native) or gracefully fall through to the
 * upload swap (web).
 */
export async function toSkiaSafeUri(uri: string): Promise<string> {
  if (!uri) return uri;
  if (isSkiaSafeUri(uri)) return uri;
  // Only attempt conversion on web — on native, we defer to the
  // caller because RN's fetch(blob:) has different semantics.
  if (Platform.OS !== "web") return uri;

  try {
    const res = await fetch(uri);
    const blob = await res.blob();
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(reader.error);
      reader.onload = () => {
        const result = reader.result;
        if (typeof result === "string") resolve(result);
        else reject(new Error("FileReader returned non-string result"));
      };
      reader.readAsDataURL(blob);
    });
  } catch (err) {
    console.warn(
      "[skiaUri] toSkiaSafeUri: conversion failed, returning original URI",
      { uri, err },
    );
    return uri;
  }
}
