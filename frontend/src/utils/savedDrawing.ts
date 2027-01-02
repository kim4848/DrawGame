import { safeLocalStorageGet, safeLocalStorageRemove, safeLocalStorageSet } from './network';

// Only one drawing is kept, so that old ones never fill up the device
const STORAGE_KEY = 'savedDrawing';
const SEPARATOR = '|';

/** Identifies the only place where a saved drawing may be shown again. */
export function drawingKey(roomId: string | null, playerId: string | null, round: number): string {
  return [roomId, playerId, round].join(':');
}

/** Does nothing if the device cannot store it. */
export function saveDrawing(key: string, imageUrl: string) {
  safeLocalStorageSet(STORAGE_KEY, key + SEPARATOR + imageUrl);
}

export function loadDrawing(key: string): string | null {
  const saved = safeLocalStorageGet(STORAGE_KEY);
  return saved?.startsWith(key + SEPARATOR) ? saved.slice(key.length + SEPARATOR.length) : null;
}

/** Deletes the saved drawing, unless it belongs to the given key. */
export function discardDrawing(keepKey?: string) {
  if (keepKey === undefined || loadDrawing(keepKey) === null) safeLocalStorageRemove(STORAGE_KEY);
}
