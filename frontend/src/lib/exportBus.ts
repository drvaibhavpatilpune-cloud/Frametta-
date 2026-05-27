import type { FrameOption, SizePreset } from "./api";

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
