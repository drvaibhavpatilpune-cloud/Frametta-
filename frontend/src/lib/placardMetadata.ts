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
