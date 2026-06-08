/**
 * presentationModes.ts — Data-driven Presentation Hub registry.
 *
 * The Presentation Hub is FrameCraft's unified post-edit destination.
 * It replaced the (formerly separate) VISUALIZE IN ROOM and SIGNATURE
 * MOCKUPS entry points with a single CTA on /export → PRESENTATION.
 *
 * Architecture rule:
 * ──────────────────
 *   The hub must NEVER hardcode its mode list. Every mode is described
 *   here as a typed entry, and the hub renders whatever it finds.
 *   Adding a new mode (Social Media, Client Presentation, Marketing
 *   Print, Auction Catalogue, …) is a data-only change — append an
 *   entry, ship the renderer, wire optionally. No UI restructure.
 *
 * v1 ships 4 modes; the registry already supports the 5-section
 * expansion the user mapped out (Interior Preview / Gallery Mockups /
 * Collector Presentation / Social Media / Client Presentation).
 *
 * Each mode entry is:
 *   • id            — stable slug (used by analytics, deep links, URL `?mode=`)
 *   • label         — user-facing name (e.g. "Visualize in Room")
 *   • shortLabel    — pill / chip label (e.g. "IN ROOM")
 *   • blurb         — 1-line editorial subtitle for the hub card
 *   • icon          — Ionicons name
 *   • tier          — "free" | "pro" — gating handled by the hub
 *   • engine        — which underlying renderer powers this mode
 *   • defaultMode   — exactly one entry should set this to true
 *   • sectionGroup  — display grouping for future expansion sections
 *
 * The "Signature Mockups" terminology is HIDDEN from end users — it
 * remains only as the internal engineering name of the room mockup
 * backend module (kept for backend route stability + test continuity).
 */

import type { ComponentProps } from "react";
import type { Ionicons } from "@expo/vector-icons";

/** Ionicons names — typed alias for the iconography slot. */
type IconName = ComponentProps<typeof Ionicons>["name"];

export type PresentationModeId =
  // v1 modes — all shipping today.
  | "visualize-room"
  | "frame-only"
  | "museum"
  | "collector"
  // Future sections — registry-only placeholders so the hub knows
  // where they sit. Setting `comingSoon: true` surfaces them as
  // disabled cards (preview-only) without code edits.
  | "social-media"
  | "client-presentation";

export type PresentationEngine =
  /** Renders a curated room scene composited with the framed work
   *  (backend `/api/signature-mockups/*` pipeline, retained as the
   *  internal engineering name). */
  | "room-scene"
  /** Renders the framed work on a styled neutral canvas — Frame Only,
   *  Museum, Collector all share this engine with different presets. */
  | "framed-canvas"
  /** Renders into social-media aspect ratios — placeholder for v2. */
  | "social-aspect"
  /** Renders multi-page client presentation sheets — placeholder. */
  | "client-sheet";

/** Visual section grouping — drives the hub's section headers when
 *  the mode list grows. v1 surfaces all 4 modes as siblings in one
 *  grid; this field becomes meaningful when section count > 1. */
export type PresentationSection =
  | "interior-preview"
  | "gallery-mockups"
  | "collector"
  | "social-media"
  | "client-presentation";

export interface PresentationMode {
  id: PresentationModeId;
  label: string;
  shortLabel: string;
  blurb: string;
  icon: IconName;
  tier: "free" | "pro";
  engine: PresentationEngine;
  sectionGroup: PresentationSection;
  defaultMode?: boolean;
  comingSoon?: boolean;
  /** Optional sub-option ids surfaced beneath the mode. The hub
   *  treats these as opaque slugs — each renderer resolves them
   *  against its own data source. Examples:
   *   • visualize-room → ["white-gallery","editorial-neutral",…]
   *     (resolved from /api/signature-mockups/templates)
   *   • museum         → ["museum-mat-recommended"] (optional toggle)
   *   • social-media   → ["instagram-1x1","story-9x16",…]
   */
  subOptions?: string[];
  /** Editorial tagline shown on the hub's hero card when the mode
   *  is the active selection. */
  tagline?: string;
  /** Optional preview-only override hint surfaced by the renderer
   *  (e.g. Museum Presentation shows "Recommended mat available"
   *  without mutating the user's persisted mat width). */
  nonDestructiveOverlays?: string[];
}

export const PRESENTATION_MODES: ReadonlyArray<PresentationMode> = [
  {
    id: "visualize-room",
    label: "Visualize in Room",
    shortLabel: "IN ROOM",
    blurb: "See your work in a curated interior — gallery, living room, office.",
    tagline: "Lifestyle context that helps collectors feel the work.",
    icon: "home-outline",
    tier: "free",
    engine: "room-scene",
    sectionGroup: "interior-preview",
    // POST-PHASE D — Pulled from launch (June 2025). The Wall Canvas
    // delivers the same emotional "art in context" payoff using the
    // user's OWN wall, which is strictly more premium than curated
    // donor-PNG interiors. Hidden via `comingSoon: true` so the
    // existing "ON THE WAY" surface in the hub manages user
    // expectations without code deletion. To restore in v1.1, flip
    // this back to `false` (or remove the line) and re-add
    // `defaultMode: true`. All renderers (RoomSceneRenderer,
    // signature_mockups.py, scene catalogue, AsyncStorage caches)
    // are preserved untouched.
    comingSoon: true,
  },
  {
    id: "frame-only",
    label: "Frame Only",
    shortLabel: "FRAME ONLY",
    blurb: "A clean, archival composition — just the framed artwork.",
    tagline: "Editorial neutral. The work, exactly as you framed it.",
    icon: "image-outline",
    tier: "free",
    engine: "framed-canvas",
    sectionGroup: "gallery-mockups",
    // POST-PHASE D — Promoted to default mode at launch. Cleanest
    // free experience, fastest render, most consistent quality —
    // sits naturally as the entry mode now that visualize-room is
    // deferred. Was previously the second mode in the strip.
    defaultMode: true,
  },
  {
    id: "museum",
    label: "Museum Presentation",
    shortLabel: "MUSEUM",
    blurb: "Gallery-grade lighting and spacing — museum exhibition feel.",
    tagline: "A museum environment. Your frame and mat preserved.",
    icon: "library-outline",
    tier: "pro",
    engine: "framed-canvas",
    sectionGroup: "gallery-mockups",
    nonDestructiveOverlays: ["museum-mat-recommended"],
    // POST-LAUNCH PIVOT (June 2025): Museum mode currently shares the
    // framed-canvas engine + ivory-wall ground with Frame Only and
    // differs only by a "museum-recommended mat" preview-only toggle.
    // The intended differentiation — proper gallery wall texture,
    // spotlight cone, museum wall label — was never built. Until that
    // visual differentiation ships in v1.1, the mode reads to users
    // as a near-duplicate of Frame Only and undermines launch
    // perceived quality. Surfaced in the hub's "ON THE WAY" section
    // via the existing comingSoon infrastructure. To restore: flip
    // back to `false` (or remove the line) and ship the proper
    // museum renderer. All existing renderer code preserved.
    comingSoon: true,
  },
  {
    id: "collector",
    label: "Collector Presentation",
    shortLabel: "COLLECTOR",
    blurb: "Archival catalogue plate with artist, title, year, medium.",
    tagline: "Auction-house aesthetics. Built for collectors.",
    icon: "trophy-outline",
    tier: "pro",
    engine: "framed-canvas",
    sectionGroup: "collector",
  },

  // ── FUTURE MODES (registry-only, surface as disabled "Coming Soon"
  //    cards so users see the roadmap without dead-end taps). When the
  //    renderer ships, simply flip `comingSoon` off. ────────────────
  {
    id: "social-media",
    label: "Social Media",
    shortLabel: "SOCIAL",
    blurb: "Instagram, Pinterest, Story — optimized for each platform.",
    icon: "share-social-outline",
    tier: "pro",
    engine: "social-aspect",
    sectionGroup: "social-media",
    comingSoon: true,
    subOptions: ["instagram-1x1", "pinterest-2x3", "story-9x16", "post-4x5"],
  },
  {
    id: "client-presentation",
    label: "Client Presentation",
    shortLabel: "CLIENT",
    blurb: "Before/After, frame combinations, professional handoff sheets.",
    icon: "document-text-outline",
    tier: "pro",
    engine: "client-sheet",
    sectionGroup: "client-presentation",
    comingSoon: true,
  },
];

/** Look up a mode by id (safe fallback to default). */
export function getPresentationMode(id?: string | null): PresentationMode {
  const found = PRESENTATION_MODES.find((m) => m.id === id);
  if (found) return found;
  return getDefaultPresentationMode();
}

/** The default mode used when the hub opens without an explicit
 *  `?mode=` deep-link. v1 default: Visualize in Room (per user spec). */
export function getDefaultPresentationMode(): PresentationMode {
  return (
    PRESENTATION_MODES.find((m) => m.defaultMode) ?? PRESENTATION_MODES[0]
  );
}

/** Modes the hub should actually render today (v1) — strips
 *  `comingSoon` entries from the primary mode strip. The hub still
 *  surfaces them in a separate "ON THE WAY" section so users see the
 *  roadmap. */
export function getActivePresentationModes(): PresentationMode[] {
  return PRESENTATION_MODES.filter((m) => !m.comingSoon);
}

/** Modes registered but not yet shipping. */
export function getUpcomingPresentationModes(): PresentationMode[] {
  return PRESENTATION_MODES.filter((m) => m.comingSoon);
}
