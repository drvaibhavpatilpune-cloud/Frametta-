// OtaKit bridge. Isolated in its own file so the update logic never leaks
// into App.jsx (which we've committed to keeping pristine).
//
// On the web / Vite preview the plugin is either absent or a no-op — this
// module handles that gracefully. On device it does the healthy-boot
// handshake that gates OtaKit's automatic rollback.
import { Capacitor } from "@capacitor/core";

let cachedPlugin = null;

/**
 * Lazily import the OtaKit plugin. We don't import it at the top of the
 * file because on web the WebPlugin implementation is a stub and pulling
 * it into the initial bundle would add ~few KB with no benefit.
 */
async function getPlugin() {
  if (cachedPlugin) return cachedPlugin;
  try {
    const mod = await import("@otakit/capacitor-updater");
    cachedPlugin = mod.OtaKit || mod.default || null;
    return cachedPlugin;
  } catch (err) {
    if (!Capacitor.isNativePlatform()) {
      // Expected on web — the plugin registers only on iOS/Android.
      return null;
    }
    console.warn("[ota] failed to import @otakit/capacitor-updater:", err);
    return null;
  }
}

/**
 * Confirm the currently active bundle booted successfully.
 *
 * Called once from main.jsx after React has rendered at least a frame.
 * If OtaKit has just activated a freshly downloaded bundle and this
 * function is never called (crash, hang, thrown error before this point),
 * OtaKit automatically rolls back to the previous known-good bundle on
 * the next cold launch. That is the safety net that makes silent auto-
 * updates safe.
 *
 * Web / preview server: no-op.
 */
export async function notifyOtaReady() {
  if (!Capacitor.isNativePlatform()) return;
  const plugin = await getPlugin();
  if (!plugin || typeof plugin.notifyAppReady !== "function") return;
  try {
    await plugin.notifyAppReady();
  } catch (err) {
    // Never let a telemetry / update-system failure prevent the app from
    // reaching the user. Worst case: the next launch will re-attempt and
    // roll back if this bundle really is broken.
    console.warn("[ota] notifyAppReady failed:", err);
  }
}

/**
 * Force-check for an update right now. Not called by the app in normal
 * operation (the plugin's built-in checkInterval handles this), but
 * exposed so future UI can wire a "Check for updates" button if needed.
 * Never call from render — always from an event handler.
 */
export async function checkForUpdateNow() {
  if (!Capacitor.isNativePlatform()) return { available: false, reason: "web" };
  const plugin = await getPlugin();
  if (!plugin || typeof plugin.checkForUpdate !== "function") {
    return { available: false, reason: "plugin-unavailable" };
  }
  try {
    return await plugin.checkForUpdate();
  } catch (err) {
    return { available: false, reason: "error", error: String(err) };
  }
}
