/**
 * Image downscaler — hardens Skia's `useImage` ingestion path
 * against memory bloat from high-res phone camera JPEGs.
 *
 * Modern phone cameras produce 4032 × 3024 (12 MP) or even 8064 ×
 * 6048 photos. Pushing those raw through Skia's image resolver —
 * AND through `expo-image-manipulator` cropper's preview — causes
 * texture-memory bloat that crashes the JS thread on mid-range
 * devices the instant the picker callback fires.
 *
 * Per user directive 2026-06-13-m, the policy is now aggressive:
 *   • Hard-cap width at 1000 px (height auto-preserves aspect).
 *   • Re-encode at compress=0.7 JPEG so the file lands at a few
 *     hundred KB even from a 50 MP source.
 *
 * If the asset is already small enough, it's a pass-through (no
 * re-encode). On manipulator failure we fall back to the original
 * URI so the user still gets *something*, never a hard crash.
 */
import * as ImageManipulator from "expo-image-manipulator";

const MAX_WIDTH = 1000;
const JPEG_QUALITY = 0.7;

export type ResizedAsset = {
  uri: string;
  width: number;
  height: number;
};

/**
 * Hard-cap the image's WIDTH at 1000 px (height auto-preserves
 * aspect via `resize: { width }`). Re-encodes to JPEG at 0.7
 * quality.
 *
 * @param uri    Local file URI (file:// from picker / cropper).
 * @param srcW   Source width in pixels (best-effort hint; we still
 *               re-encode based on the actual loaded bitmap).
 * @param srcH   Source height in pixels.
 * @returns      A {uri,width,height} triplet ready to hand to
 *               Skia's useImage / Skia.Image.MakeFromEncoded.
 */
export async function downscaleAsset(
  uri: string,
  srcW: number,
  srcH: number,
): Promise<ResizedAsset> {
  // Sanity-clamp the inputs so a malformed source doesn't crash
  // the math below.
  const w = Math.max(1, Math.round(srcW));
  const h = Math.max(1, Math.round(srcH));
  if (w <= MAX_WIDTH) {
    // Already small enough — skip the JPEG re-encode so we don't
    // gratuitously lose quality on already-tiny crops.
    return { uri, width: w, height: h };
  }

  try {
    const result = await ImageManipulator.manipulateAsync(
      uri,
      // Width-only resize preserves aspect automatically.
      [{ resize: { width: MAX_WIDTH } }],
      {
        compress: JPEG_QUALITY,
        format: ImageManipulator.SaveFormat.JPEG,
      },
    );
    return {
      uri: result.uri,
      width: result.width ?? MAX_WIDTH,
      height: result.height ?? Math.round((h / w) * MAX_WIDTH),
    };
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(
      "[downscaleAsset] manipulateAsync failed — falling back to original URI",
      err,
    );
    return { uri, width: w, height: h };
  }
}
