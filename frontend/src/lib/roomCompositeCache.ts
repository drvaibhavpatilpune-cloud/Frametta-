/**
 * roomCompositeCache — session-level LRU cache for Signature
 * Mockup composites in the "Visualize in Room" presentation
 * mode. Keyed by the full render input fingerprint so we never
 * re-render an identical scene.
 *
 * Performance goals per user spec (2026-06):
 *   • First room render: <2 s  (no cache help — backend bound)
 *   • Subsequent template switches: near-instant (cache hit)
 *
 * Cache is in-memory only (resets when app reloads). Sized to
 * hold the entire active interior catalog × 1 frame/mat permutation
 * — more than enough to make the chip strip feel near-instant.
 */
import type { SignatureRenderResponse } from "@/src/lib/api";

const MAX_ENTRIES = 24;

export type RoomRenderKey = {
  templateId: string;
  photoFingerprint: string;
  frameColor: string;
  matColor: string;
  isSquare: boolean;
  frameThicknessFrac: number;
};

function keyOf(k: RoomRenderKey): string {
  return [
    k.templateId,
    k.photoFingerprint,
    k.frameColor,
    k.matColor,
    k.isSquare ? "sq" : "rec",
    k.frameThicknessFrac.toFixed(3),
  ].join("|");
}

// Linked-list semantics via Map ordering — Map preserves insertion
// order, so re-inserting on read keeps the entry at the tail.
const _store = new Map<string, SignatureRenderResponse>();

export function getCachedComposite(
  k: RoomRenderKey,
): SignatureRenderResponse | null {
  const key = keyOf(k);
  const hit = _store.get(key);
  if (!hit) return null;
  // Refresh LRU position
  _store.delete(key);
  _store.set(key, hit);
  return hit;
}

export function setCachedComposite(
  k: RoomRenderKey,
  value: SignatureRenderResponse,
): void {
  const key = keyOf(k);
  if (_store.has(key)) _store.delete(key);
  _store.set(key, value);
  // Evict oldest if oversized
  while (_store.size > MAX_ENTRIES) {
    const oldest = _store.keys().next().value;
    if (oldest === undefined) break;
    _store.delete(oldest);
  }
}

export function clearRoomCompositeCache(): void {
  _store.clear();
}

export function getRoomCompositeCacheStats(): { size: number; max: number } {
  return { size: _store.size, max: MAX_ENTRIES };
}

/**
 * Cheap fingerprint for the photo so we can detect when the user
 * has changed artwork mid-session (which should invalidate cache
 * entries). For data: URIs we use the first/last 64 chars + length;
 * for file URIs we use the URI itself (a re-pick generates a new
 * cache directory path).
 */
export function fingerprintPhotoUri(uri: string): string {
  if (!uri) return "empty";
  if (uri.startsWith("data:")) {
    return `data:${uri.length}:${uri.slice(0, 32)}:${uri.slice(-32)}`;
  }
  return uri;
}
