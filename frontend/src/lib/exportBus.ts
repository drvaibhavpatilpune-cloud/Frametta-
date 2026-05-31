import type { FrameOption, SizePreset } from "./api";
import type { PresentationFormat } from "./diptychLayout";
import type { PlacardMetadata } from "./placardMetadata";

/**
 * In-memory hand-off from the editor to the export preview screen.
 * Keeps large data (URIs, frame objects) OUT of expo-router params, which
 * have URL-length constraints.
 */
export type ExportSnapshot = {
  photoUri: string;
  photoAspect: number;
  frame: FrameOption;
  size: SizePreset;
  matColor: string;
  matWidth: number;
  frameWidth: number;
  /** P1 Phase 2 — when the user is exporting a SAVED project (reopened
   *  from the gallery or saved-then-exported), this carries the
   *  project's id so the export screen can hydrate / persist
   *  placardMetadata against the backend record. Absent for fresh
   *  unsaved sessions — the export screen then falls back to the
   *  local "last used" metadata slot. */
  projectId?: string;
  /** P2 RE-OPEN STATE — the user's mat preset selection. Forwarded so
   *  the export screen can include it when persisting the project
   *  (and so a re-export round-trip preserves the choice). */
  matId?: string;
  /** P2 RE-OPEN STATE — the presentation format (single / diptych)
   *  the user was working with. Used by the export screen to restore
   *  diptych mode when re-opening a saved diptych project. */
  presentationFormat?: PresentationFormat;
  /** T1 PRESENTATION KIT — live editorial metadata forwarded to the
   *  presentation-kit screen so it can render without going through
   *  storage. Carries the user's CURRENT edits — title, artist,
   *  year, collection, edition, exhibition — even if they haven't
   *  yet saved. The kit screen falls back to `loadPlacardMetadata()`
   *  when this is absent (e.g. deep-link entry to /presentation-kit). */
  metadata?: PlacardMetadata;
};

let _snapshot: ExportSnapshot | null = null;

export const exportBus = {
  set(s: ExportSnapshot) {
    _snapshot = s;
  },
  read(): ExportSnapshot | null {
    return _snapshot;
  },
  clear() {
    _snapshot = null;
  },
};

// Dev affordance — exposes the bus on the global object so the Playwright
// verification harness (and ad-hoc browser console debugging) can seed an
// ExportSnapshot without driving the full editor flow. Safe to keep in
// production builds: the global handle is unused by app code and adds
// no surface area for end users.
if (typeof globalThis !== "undefined") {
  (globalThis as any).__exportBus = exportBus;
}
