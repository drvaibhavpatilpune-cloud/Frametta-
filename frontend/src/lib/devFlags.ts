/**
 * Developer-only feature flags.
 *
 * ⚠️ THIS FILE MUST BE RESET BEFORE PRODUCTION BUILD ⚠️
 *
 * Centralised toggles for local/QA testing that we DO NOT want to
 * spread across the codebase. Keep this file tiny and obvious.
 */

/**
 * When `true`, bypasses the entire freemium paywall interceptor:
 *   • All premium frames behave as free (no PaywallModal).
 *   • All premium templates open directly into /template-canvas
 *     (no PaywallModal intercept on tap).
 *   • Lock badges (🔒 PREMIUM pill, dim scrim) are still rendered
 *     so the UI surface is testable, but taps go straight through.
 *
 * Set to `false` to restore the production paywall behaviour.
 *
 * NOTE: This is a build-time constant — Metro will inline it. To
 * flip it, edit this file and reload Expo. There is no runtime
 * setter and no AsyncStorage persistence (intentionally simple).
 */
export const DEV_PREMIUM_BYPASS: boolean = true;
