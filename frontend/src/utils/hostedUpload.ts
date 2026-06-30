/**
 * hostedUpload.ts — convenience wrapper that turns a local file URI
 * into a permanent server-hosted HTTPS URL.
 *
 * Sprint 2026-06-29 — backs the Designer Project "wallImageUri"
 * field with content-addressable storage so saved projects survive
 * an app reinstall (previous implementation persisted a `file://`
 * URI that the OS could purge at any time).
 *
 * Strategy:
 *   1. Run the local URI through expo-image-manipulator to get a
 *      bounded JPEG (max width 1600 px, q=0.85) + base64.
 *   2. POST the base64 to `/api/uploads/image`. Backend
 *      deduplicates by sha256 so re-uploading the same bytes is
 *      effectively free.
 *   3. Return the absolute HTTPS URL — callers store this in their
 *      Designer Project record instead of the original `file://`.
 */
import * as ImageManipulator from "expo-image-manipulator";
import { api } from "@/src/lib/api";

const DEFAULT_MAX_WIDTH = 1600;
const DEFAULT_QUALITY = 0.85;

export type HostedUpload = {
  url: string;
  sha256: string;
  bytes: number;
  width: number;
  height: number;
};

/**
 * Resize → base64 → upload. Resolves to the hosted URL ready to be
 * persisted in MongoDB / used directly as an Image source.
 *
 * If the network call fails, the caller can choose to fall back to
 * the original local URI — we surface the error so the host screen
 * controls the UX (e.g. show a toast, keep local-only persistence).
 */
export async function uploadLocalAsset(
  localUri: string,
  opts?: { maxWidth?: number; quality?: number },
): Promise<HostedUpload> {
  const maxWidth = opts?.maxWidth ?? DEFAULT_MAX_WIDTH;
  const quality = opts?.quality ?? DEFAULT_QUALITY;

  // Manipulate → resize + JPEG-encode with base64 payload.
  const out = await ImageManipulator.manipulateAsync(
    localUri,
    [{ resize: { width: maxWidth } }],
    {
      base64: true,
      compress: quality,
      format: ImageManipulator.SaveFormat.JPEG,
    },
  );
  if (!out.base64) {
    throw new Error("uploadLocalAsset: ImageManipulator returned no base64");
  }
  const res = await api.uploadImageBase64(out.base64, "jpg");
  return {
    url: res.url,
    sha256: res.sha256,
    bytes: res.bytes,
    width: out.width ?? maxWidth,
    height: out.height ?? maxWidth,
  };
}
