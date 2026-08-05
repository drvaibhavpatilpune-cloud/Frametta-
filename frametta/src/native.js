// Native platform bridge for Frametta.
//
// Wraps Capacitor plugins with graceful web fallbacks so the same code
// runs unchanged in the browser (Vite dev server) and inside the packaged
// iOS / Android app. On web, image picking falls back to the existing
// <input type="file"> flow, and saving/sharing degrades to the long-press
// gesture pattern the app already documents.
import { Capacitor } from "@capacitor/core";
import { Camera, CameraResultType, CameraSource } from "@capacitor/camera";
import { Filesystem, Directory } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import { StatusBar, Style } from "@capacitor/status-bar";
import { SplashScreen } from "@capacitor/splash-screen";

export const isNative = () => Capacitor.isNativePlatform();
export const getPlatform = () => Capacitor.getPlatform(); // 'ios' | 'android' | 'web'

/**
 * Bootstrap native shell — called once on app mount. Safe no-op on web.
 */
export async function initNativeShell() {
  if (!isNative()) return;
  try {
    await StatusBar.setStyle({ style: Style.Dark });
    if (getPlatform() === "android") {
      await StatusBar.setBackgroundColor({ color: "#000000" });
    }
    await StatusBar.setOverlaysWebView({ overlay: false });
  } catch {
    /* status bar not available (older devices) — ignore */
  }
  try {
    await SplashScreen.hide({ fadeOutDuration: 250 });
  } catch {
    /* splash may already be hidden */
  }
}

/**
 * Pick an image on native (photo library / camera prompt) and return a
 * base64 data URL. On web we return null so callers know to fall back to
 * the <input type="file"> flow they already have wired.
 */
export async function pickImageNative() {
  if (!isNative()) return null;
  const photo = await Camera.getPhoto({
    quality: 92,
    allowEditing: false,
    resultType: CameraResultType.DataUrl,
    source: CameraSource.Prompt, // user picks: camera or photo library
    presentationStyle: "popover",
    correctOrientation: true,
  });
  if (!photo?.dataUrl) return null;
  return photo.dataUrl;
}

/**
 * Save a PNG data URL to the device photo library.
 * Returns an object describing where the file landed so the UI can toast.
 *
 * Strategy:
 *  - Android: write to the shared Pictures directory via Filesystem
 *    (Directory.ExternalStorage → "Pictures/Frametta/…"). The Android
 *    MediaScanner picks it up and it appears in the Photos / Gallery app.
 *  - iOS: iOS sandboxes Filesystem writes, so instead of a direct write
 *    we invoke the native Share sheet on the image, which lets the user
 *    tap "Save Image" and land it in Photos with one tap. This is the
 *    Apple-blessed pattern for third-party photo saving.
 */
export async function saveImageToPhotos(dataUrl) {
  if (!isNative()) {
    // Web fallback: trigger a plain <a download> click.
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = `frametta-${Date.now()}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    return { ok: true, method: "web-download" };
  }

  const base64 = dataUrl.replace(/^data:image\/\w+;base64,/, "");
  const fileName = `frametta-${Date.now()}.png`;

  if (getPlatform() === "android") {
    // Write directly into shared Pictures/Frametta/. Directory.ExternalStorage
    // maps to the public /sdcard root on Android; the file becomes visible
    // to the Photos app as soon as it's written.
    try {
      const result = await Filesystem.writeFile({
        path: `Pictures/Frametta/${fileName}`,
        data: base64,
        directory: Directory.ExternalStorage,
        recursive: true,
      });
      return { ok: true, method: "android-gallery", uri: result.uri };
    } catch (err) {
      // Fall back to app-scoped Documents and share sheet if external
      // storage write is blocked (some newer Android versions restrict it).
      const result = await Filesystem.writeFile({
        path: fileName,
        data: base64,
        directory: Directory.Cache,
        recursive: true,
      });
      await Share.share({
        title: "Save Frametta artwork",
        text: "Save this image to your photo library",
        url: result.uri,
        dialogTitle: "Save to Photos",
      });
      return { ok: true, method: "android-share-fallback", uri: result.uri };
    }
  }

  // iOS branch
  const result = await Filesystem.writeFile({
    path: fileName,
    data: base64,
    directory: Directory.Cache,
    recursive: true,
  });
  await Share.share({
    title: "Save Frametta artwork",
    text: "Save to Photos",
    url: result.uri,
    dialogTitle: "Save to Photos",
  });
  return { ok: true, method: "ios-share", uri: result.uri };
}

/**
 * Trigger the native OS share sheet with the exported image. On web we
 * try navigator.share first (works on mobile Safari / Chrome) and fall
 * back to no-op so the existing long-press pattern still works.
 */
export async function shareImageNative(dataUrl, title = "My Frametta artwork") {
  if (!isNative()) {
    if (navigator.share) {
      try {
        const blob = await (await fetch(dataUrl)).blob();
        const file = new File([blob], `frametta-${Date.now()}.png`, { type: "image/png" });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title });
          return { ok: true, method: "web-share-file" };
        }
      } catch {
        /* user cancel — no-op */
      }
    }
    return { ok: false, method: "web-unsupported" };
  }

  const base64 = dataUrl.replace(/^data:image\/\w+;base64,/, "");
  const fileName = `frametta-${Date.now()}.png`;
  const result = await Filesystem.writeFile({
    path: fileName,
    data: base64,
    directory: Directory.Cache,
    recursive: true,
  });
  await Share.share({
    title,
    text: "Made with Frametta",
    url: result.uri,
    dialogTitle: "Share your artwork",
  });
  return { ok: true, method: `${getPlatform()}-share`, uri: result.uri };
}
