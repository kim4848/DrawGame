import news from '../news.json';
import { safeLocalStorageGet, safeLocalStorageSet } from './network';

const STORAGE_KEY = 'lastSeenNews';
const SHOWN_COUNT = 5;

/** The newest first, as in the file. */
export const latestNews = news.slice(0, SHOWN_COUNT);
const newestId = news[0]?.id ?? 0;

// Also kept in memory, so the dot disappears on devices that cannot store anything
let lastSeenId = loadLastSeen();

function loadLastSeen(): number {
  const stored = Number(safeLocalStorageGet(STORAGE_KEY));
  if (stored > 0) return stored;

  // Nothing is new to a player who has not been here before
  safeLocalStorageSet(STORAGE_KEY, String(newestId));
  return newestId;
}

export function hasUnseenNews(): boolean {
  return newestId > lastSeenId;
}

export function markNewsSeen() {
  if (!hasUnseenNews()) return;
  lastSeenId = newestId;
  safeLocalStorageSet(STORAGE_KEY, String(newestId));
}
