/**
 * Image downscaler — hardens Skia's `useImage` ingestion path
 * against memory bloat from high-res phone camera JPEGs.
 *
 * Modern phone cameras produce 4032 × 3024 (12 MP) or even 8064 ×
 * 6048 photos. Pushing those raw through Skia's image resolver
 * causes texture-memory bloat that can crash the JS thread on
 * mid-range devices once you stack multiple frames + the Damask
 * wallpaper + the user's cropped artwork in the same canvas.
 *
 * This utility downscales any incoming asset so its longest edge
 * is at most MAX_DIM (1200 px), preserving aspect ratio. If the
 * asset is already small enough, it's a pass-through (no JPEG
 * re-encode). On manipulator failure we fall back to the original
 * URI so the user still gets *something*, never a hard crash.
 */
import * as ImageManipulator from "expo-image-manipulator";

const MAX_DIM = 1200;

export type ResizedAsset = {
  uri: string;
  width: number;
  height: number;
};

/**
 * Cap the longest edge of an image at 1200 px.
 *
 * @param uri    Local file URI (file:// from picker / cropper).
 * @param srcW   Source width in pixels.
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
  const longest = Math.max(w, h);
  if (longest <= MAX_DIM) {
    return { uri, width: w, height: h };
  }

  const ratio = MAX_DIM / longest;
  const targetW = Math.max(1, Math.round(w * ratio));
  const targetH = Math.max(1, Math.round(h * ratio));

  try {
    const result = await ImageManipulator.manipulateAsync(
      uri,
      [{ resize: { width: targetW, height: targetH } }],
      {
        compress: 0.92,
        format: ImageManipulator.SaveFormat.JPEG,
      },
    );
    return {
      uri: result.uri,
      width: result.width ?? targetW,
      height: result.height ?? targetH,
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
