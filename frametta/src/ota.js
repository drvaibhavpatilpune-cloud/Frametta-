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

/**
 * Safely invoke a Capacitor plugin call that MAY be missing on old store
 * binaries.
 *
 * ## Why this exists
 *
 * When you push an OTA update that references a Capacitor plugin the
 * user's installed store binary doesn't have (because they haven't
 * upgraded via the store yet, and you forgot to bump runtimeVersion in
 * capacitor.config.json), a naive `Haptics.impact(...)` call will throw
 * at runtime — best case a silent unhandled rejection, worst case a
 * hard crash on iOS if the plugin needs an undeclared usage-description.
 * The OTA rollback safety net does NOT catch this, because the app
 * booted fine — the failure only surfaces when the user triggers the
 * specific code path.
 *
 * `safePluginCall` short-circuits with the provided `fallback` (or
 * `undefined`) whenever the plugin isn't registered, giving you
 * graceful degradation instead of a broken feature or a crash. Old-
 * binary users experience "haptics don't fire" instead of "app quits".
 *
 * ## Usage
 *
 *   import { safePluginCall } from './ota';
 *
 *   // In an event handler:
 *   await safePluginCall({
 *     pluginName: 'Haptics',
 *     load: () => import('@capacitor/haptics'),
 *     invoke: ({ Haptics, ImpactStyle }) =>
 *       Haptics.impact({ style: ImpactStyle.Light }),
 *     fallback: undefined,   // optional: value returned when plugin missing
 *   });
 *
 * On web / preview server it also short-circuits to `fallback`.
 *
 * @param {object} opts
 * @param {string} opts.pluginName — the Capacitor plugin name, exactly
 *   as declared in `@Plugin(name = "...")` on the native side. Case matters.
 * @param {() => Promise<any>} opts.load — lazy import of the JS module.
 *   Kept lazy so old binaries don't pay the JS bundle cost until they
 *   actually hit the code path.
 * @param {(mod: any) => Promise<any>|any} opts.invoke — invocation body,
 *   receives the resolved module.
 * @param {*} [opts.fallback] — value returned when the plugin isn't
 *   available OR when the invocation throws. Default: `undefined`.
 * @returns {Promise<*>} the value from `invoke()`, or `fallback` on any
 *   missing-plugin / error condition.
 */
export async function safePluginCall({ pluginName, load, invoke, fallback } = {}) {
  if (!pluginName || typeof load !== "function" || typeof invoke !== "function") {
    console.warn("[ota] safePluginCall: invalid arguments", { pluginName, load, invoke });
    return fallback;
  }
  // Web / preview: nothing to call, hand back the fallback.
  if (!Capacitor.isNativePlatform()) return fallback;
  // Old binary that doesn't have this plugin registered: silent no-op.
  if (!Capacitor.isPluginAvailable(pluginName)) {
    if (process.env.NODE_ENV !== "production") {
      console.info(
        `[ota] safePluginCall("${pluginName}") skipped — plugin not registered on this binary. ` +
          "This is expected on old store binaries that predate the plugin being added.",
      );
    }
    return fallback;
  }
  try {
    const mod = await load();
    return await invoke(mod);
  } catch (err) {
    console.warn(`[ota] safePluginCall("${pluginName}") threw:`, err);
    return fallback;
  }
}
