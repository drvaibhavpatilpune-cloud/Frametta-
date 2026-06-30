/**
 * placardMetadata.ts — optional editorial metadata for the collector
 * placard (InventoryCard).
 *
 * Introduced as the foundation for P1 "Optional Editorial Metadata"
 * — additive fields that, when enabled, transform the placard from
 * a generic specification card into a curated exhibition label.
 *
 * DESIGN INTENT (locked):
 *   • Every field is OPTIONAL. The placard must read as complete and
 *     premium when ALL of these are blank (current default).
 *   • Tone: museum labels, gallery inventory cards, exhibition
 *     catalogues, archival presentation notation.
 *   • NEVER: ecommerce product specs, social media overlays, poster
 *     captions, branding-heavy UI.
 *   • The artwork + frame remain the visual hero. Metadata only deepens
 *     the collector atmosphere — never competes with the composition.
 *
 * EXTENSIBILITY: The PlacardMetadata shape is designed to live on a
 * per-piece basis in future presentation formats (independent diptych
 * labelling, exhibition lineups, portfolio sheets, collector boards)
 * WITHOUT requiring placard rewrites — each piece simply carries its
 * own PlacardMetadata instance.
 */

export type PlacardMetadata = {
  /** Artwork title — becomes the primary metadata element when present.
   *  Example: "Light Falling on Eastern Slopes". */
  title?: string;
  /** Year of capture / creation. Example: "2024" or "1995". Free-form
   *  string so users can enter "c. 1995", "Spring 2024", etc. — the
   *  archival convention. */
  year?: string;
  /** Edition designation. Example: "12 / 100", "Artist Proof", "Unique".
   *  Free-form so the user is not forced into a fraction format. */
  edition?: string;
  /** Collection / series name. Example: "Carpathian Studies" or
   *  "Coastal Vol. III". Renders as a quiet italic footer line. */
  collection?: string;

  // ── Reserved for future phases (not yet wired into the placard) ──
  /** Artist name — held in the type for future "include artist line"
   *  toggle. Not rendered yet to keep the first-layer restraint. */
  artistName?: string;
  /** Exhibition title — for exhibition-card variants of the placard. */
  exhibitionTitle?: string;
  /** Archival reference / accession number. */
  archivalReference?: string;

  // ── Phase 2 expansion (sprint 2026-06-29) — wired into the
  // FramedCanvasRenderer presentation card. All optional so legacy
  // projects continue to load without these fields.
  /** Artist name — short form. Distinct from `artistName` above
   *  which is reserved for the longer-form exhibition variant. */
  artist?: string;
  /** Medium — e.g. "Oil on linen", "Archival pigment print". */
  medium?: string;
  /** Free-form physical dimensions string. Use when the project
   *  has a custom canvas size that doesn't match a SizePreset
   *  (e.g. "30 × 40 in" or "76 × 102 cm framed"). */
  dimensions?: string;
};

/** Default empty metadata — the placard renders its existing 3-line
 *  layout (frame name / material / dimensions) when this is supplied. */
export const DEFAULT_PLACARD_METADATA: PlacardMetadata = {};

/** Trim a string and return undefined when only whitespace remains.
 *  Lets the placard treat "  " as "no value" without forcing the caller
 *  to write defensive normalization at every input site. */
function nilIfBlank(s: string | undefined | null): string | undefined {
  if (s == null) return undefined;
  const t = String(s).trim();
  return t.length > 0 ? t : undefined;
}

/** Normalize a PlacardMetadata — trims every string field, drops empty
 *  ones to `undefined`. Used at the boundary so the rendering code can
 *  rely on `field != null` to mean "non-empty value". */
export function normalizePlacardMetadata(
  meta: PlacardMetadata | undefined | null,
): PlacardMetadata {
  if (!meta) return DEFAULT_PLACARD_METADATA;
  return {
    title: nilIfBlank(meta.title),
    year: nilIfBlank(meta.year),
    edition: nilIfBlank(meta.edition),
    collection: nilIfBlank(meta.collection),
    artistName: nilIfBlank(meta.artistName),
    exhibitionTitle: nilIfBlank(meta.exhibitionTitle),
    archivalReference: nilIfBlank(meta.archivalReference),
  };
}

/** True when the metadata carries at least one non-empty value. Used
 *  by the InventoryCard to switch between the default 3-line layout
 *  (no metadata) and the extended editorial hierarchy. */
export function hasAnyPlacardMetadata(
  meta: PlacardMetadata | undefined | null,
): boolean {
  const n = normalizePlacardMetadata(meta);
  return Boolean(
    n.title || n.year || n.edition || n.collection ||
    n.artistName || n.exhibitionTitle || n.archivalReference,
  );
}

/** True when any of the EDITORIAL HEADER fields are present (title,
 *  year, edition). These promote the placard into the "exhibition
 *  label" hierarchy where the title becomes the primary line and the
 *  frame name demotes to the inventory tier. Collection alone keeps
 *  the existing hierarchy and just adds a footer line. */
export function hasEditorialHeader(
  meta: PlacardMetadata | undefined | null,
): boolean {
  const n = normalizePlacardMetadata(meta);
  return Boolean(n.title || n.year || n.edition);
}

/** Phase 2 — Count the number of EDITORIAL lines that will render in
 *  the placard (excluding the always-present inventory tier — frame
 *  archetype / material / dimensions, which is 3 lines).
 *
 *  Editorial lines counted:
 *    • title           → 1 line
 *    • artistName      → 1 line
 *    • year + edition  → 1 line (rendered as a single "YEAR · EDITION")
 *    • collection      → 1 line
 *    • exhibitionTitle → 1 line
 *    • archivalReference → 1 line
 *
 *  Total possible editorial lines: 0 (default) to 6.
 *  Total placard lines:           3 (default) to 9 (fully populated).
 *
 *  Used by the hybrid scaling logic to pick the card height tier
 *  (16% → 22%) when total lines exceed 6. */
export function countEditorialLines(
  meta: PlacardMetadata | undefined | null,
): number {
  const n = normalizePlacardMetadata(meta);
  let count = 0;
  if (n.title) count++;
  if (n.artistName) count++;
  if (n.year || n.edition) count++; // collapsed into a single row
  if (n.collection) count++;
  if (n.exhibitionTitle) count++;
  if (n.archivalReference) count++;
  return count;
}

/** Phase 2 — Hybrid card height multiplier from a total line count.
 *
 *  Per product direction (HYBRID strategy):
 *    • 0–6 total lines → 1.000× (16% base height — current; typography
 *                                 compression handles the variance)
 *    • 7   total lines → 1.125× (18%)
 *    • 8   total lines → 1.250× (20%)
 *    • ≥ 9 total lines → 1.375× (~22% — maximum)
 *
 *  This way the artwork remains the visual hero up to 6 lines (the
 *  most common case), and only grows the card region when the editorial
 *  density genuinely needs more breathing room. */
export function cardHeightMultiplierFromLineCount(totalLines: number): number {
  if (totalLines <= 6) return 1.0;
  if (totalLines === 7) return 1.125;
  if (totalLines === 8) return 1.25;
  return 1.375;
}

/** Phase 3 — Diptych shared-field inheritance.
 *
 *  When the user FIRST enters diptych mode with metadata already
 *  entered on the (single-piece) left, the right piece auto-inherits
 *  ONLY the shared museum-pairing fields:
 *    • artistName
 *    • collection
 *    • exhibitionTitle
 *    • archivalReference
 *
 *  Title, year, and edition INTENTIONALLY remain blank on the right —
 *  these are the per-piece differentiating fields that distinguish
 *  two works in a pairing. This matches the canonical museum-label
 *  convention where the artist / show / collection are shared but
 *  each piece has its own title and edition.
 *
 *  Returns a fresh object; never mutates the input. */
export function inheritSharedDiptychFields(
  left: PlacardMetadata | undefined | null,
): PlacardMetadata {
  const n = normalizePlacardMetadata(left);
  return {
    title: undefined,
    year: undefined,
    edition: undefined,
    artistName: n.artistName,
    collection: n.collection,
    exhibitionTitle: n.exhibitionTitle,
    archivalReference: n.archivalReference,
  };
}

/** Format the year · edition row. Returns undefined if neither is set
 *  so the InventoryCard can skip the row entirely. Convention: middle
 *  dot separator (·) matching the dimensions line. */
export function formatYearEdition(
  meta: PlacardMetadata | undefined | null,
): string | undefined {
  const n = normalizePlacardMetadata(meta);
  if (n.year && n.edition) return `${n.year}  ·  ${n.edition}`;
  if (n.year) return n.year;
  if (n.edition) return n.edition;
  return undefined;
}

/** EDITORIAL CAPTION REMOVED (June 2025) — `formatShareCaption()` was
 *  the helper that built the editorial accompanying-text block for
 *  the Share flow's caption attachment. The Editorial Caption toggle
 *  was retired in the UI Stabilization pass because the Collector
 *  Card + Artwork Documents already cover the editorial-attachment
 *  use case; a third pathway was redundant and added complexity to
 *  the share flow. The function below has been deleted to keep the
 *  module free of dead surface area. If a structured plain-text
 *  serialisation of metadata is needed in the future (e.g. for
 *  Certificate of Authenticity body text), reintroduce it scoped to
 *  that consumer rather than as a generic global caption helper. */


// ── Local persistence (DEPRECATED — kept only for migration) ───────
// METADATA SCOPING FIX (June 2025): the global single-slot storage
// of placard metadata was the root cause of the cross-artwork
// metadata leak the user reported. When the user typed editorial
// fields for Artwork A and then loaded Artwork B, B's collector
// card inherited A's title / artist / year because both artworks
// drew from the same global AsyncStorage slot at hydration time.
//
// FIX: this slot is now strictly per-project (backend record).
//   • `loadPlacardMetadata` is a hard no-op — always returns empty.
//   • `savePlacardMetadata` is a hard no-op — never writes.
//   • `clearLegacyPlacardMetadata` runs on app startup to purge any
//     stale data persisted by prior builds.
//
// Per-project metadata is hydrated/persisted directly against the
// backend record via `api.getProject` / `api.updateProjectMetadata`,
// scoped to the project's id. Fresh artworks start with empty
// metadata — guaranteed by structure, not by hope.

import { storage } from "@/src/utils/storage";

const PLACARD_METADATA_STORAGE_KEY = "framecraft.placardMetadata.last";

/** DEPRECATED — hard no-op. Always returns DEFAULT_PLACARD_METADATA.
 *  Existed before the metadata-scoping fix; retained as a no-op so
 *  any legacy callsite that hasn't been migrated to project-scoped
 *  hydration silently gets empty metadata instead of leaking the
 *  last artwork's editorial fields. */
export async function loadPlacardMetadata(): Promise<PlacardMetadata> {
  return DEFAULT_PLACARD_METADATA;
}

/** DEPRECATED — hard no-op. Never writes to storage. Existed before
 *  the metadata-scoping fix; retained as a no-op so any straggler
 *  callsite cannot re-introduce the cross-artwork leak. */
export async function savePlacardMetadata(_meta: PlacardMetadata): Promise<void> {
  // Intentional no-op — see deprecation note above.
}

/** One-shot purge of any metadata persisted by pre-fix builds. Safe
 *  to call repeatedly — removeItem is a no-op once the slot is
 *  empty. Wired into the app root layout so the first launch after
 *  the fix lands clears any stale state on the device. */
export async function clearLegacyPlacardMetadata(): Promise<void> {
  try {
    await storage.removeItem(PLACARD_METADATA_STORAGE_KEY);
  } catch {
    // Silent — purge is best-effort.
  }
}
