import * as ImageManipulator from "expo-image-manipulator";
import * as FileSystem from "expo-file-system";
import { api } from "./api";

/**
 * Normalize a freshly-picked / freshly-cropped photo before it reaches the
 * editor or the framing renderer.
 *
 * Why this exists — the brief says the artwork must "visually fill the
 * intended image area correctly" with "no white bars / empty bands /
 * accidental padding". The renderer already prevents auto-letterbox by
 * using contentFit="cover" with the true photo aspect, but the SOURCE
 * image itself can carry intrinsic white / transparent borders (paper
 * margins from scans, screenshots with chrome, watercolour borders, etc.).
 *
 * This helper runs the backend Pillow trimmer over the photo and returns
 * the cleaned URI + its new aspect. On any failure it returns the input
 * unchanged (silent fallback — the user is never blocked by trim errors).
 *
 * Cost: ~400–800 ms per call on a 3200-edge image. Always run on initial
 * pick + after manual crop apply; never on every re-render.
 *
 * Edge bumped from 1800 → 3200 px so larger prints (16×20 / 24×36) retain
 * print-grade source resolution after the trim round-trip — premium gallery
 * exports demand it.
 */
export type NormalizeResult = {
  uri: string;
  aspect: number;
  trimmed: boolean;
  width?: number;
  height?: number;
};

const TRIM_PROBE_EDGE = 3200;

export async function normalizePhoto(
  uri: string,
  fallbackAspect?: number,
): Promise<NormalizeResult> {
  if (!uri) {
    return { uri, aspect: fallbackAspect ?? 1, trimmed: false };
  }
  try {
    // 1. Downscale (if a file URI) so the round-trip stays snappy.
    let probeUri = uri;
    let probeAspect = fallbackAspect ?? 1;
    if (!uri.startsWith("data:")) {
      const probe = await ImageManipulator.manipulateAsync(
        uri,
        [{ resize: { width: TRIM_PROBE_EDGE } }],
        { compress: 0.92, format: ImageManipulator.SaveFormat.JPEG },
      );
      probeUri = probe.uri;
      probeAspect = probe.width / probe.height;
    }

    // 2. Read as base64 for the API call.
    let b64: string;
    if (probeUri.startsWith("data:")) {
      b64 = probeUri;
    } else {
      const data = await FileSystem.readAsStringAsync(probeUri, { encoding: "base64" });
      b64 = `data:image/jpeg;base64,${data}`;
    }

    // 3. POST to /api/photo/trim. Conservative defaults (max 20% trim per side).
    const res = await api.trimPhotoBorders({ imageBase64: b64 });
    if (!res.trimmed) {
      return { uri, aspect: fallbackAspect ?? probeAspect, trimmed: false };
    }
    return {
      uri: res.imageBase64,
      aspect: res.aspect,
      trimmed: true,
      width: res.width,
      height: res.height,
    };
  } catch {
    // Silent fallback — never block the user on a failed trim.
    return { uri, aspect: fallbackAspect ?? 1, trimmed: false };
  }
}
