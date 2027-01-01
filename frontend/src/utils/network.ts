/**
 * Network resilience utilities for API calls and polling
 */

const DEFAULT_TIMEOUT_MS = 10000;

/** The server answered with an error, as opposed to a failed connection. */
export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

/** The server did not answer in time. It may still have received the request. */
export class TimeoutError extends Error {
  constructor() {
    super('Serveren svarer ikke. Prøv igen.');
  }
}

/** Like fetch, but gives up when the whole answer has not arrived in time. */
export async function fetchWithTimeout(url: string, init?: RequestInit, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<Response> {
  const controller = new AbortController();
  // Not cleared when fetch returns, since the body can hang too. Aborting a finished request does nothing.
  setTimeout(() => controller.abort(new TimeoutError()), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (error) {
    // Older browsers ignore the reason given to abort
    throw controller.signal.aborted ? new TimeoutError() : error;
  }
}

export interface RetryOptions {
  maxRetries?: number;
  initialDelayMs?: number;
  maxDelayMs?: number;
  backoffMultiplier?: number;
  shouldRetry?: (error: Error, attempt: number) => boolean;
}

const DEFAULT_RETRY_OPTIONS: Required<RetryOptions> = {
  maxRetries: 3,
  initialDelayMs: 1000,
  maxDelayMs: 10000,
  backoffMultiplier: 2,
  shouldRetry: (error: Error, attempt: number) => {
    // The player has already waited a long time, so only try once more
    if (error instanceof TimeoutError) return attempt === 0;
    // Retry on network errors, not on client errors (4xx)
    return !(error instanceof ApiError && error.status < 500);
  }
};

/**
 * Retry a function with exponential backoff
 */
export async function retryWithBackoff<T>(
  fn: () => Promise<T>,
  options: RetryOptions = {}
): Promise<T> {
  const opts = { ...DEFAULT_RETRY_OPTIONS, ...options };
  let lastError: Error;

  for (let attempt = 0; attempt <= opts.maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error as Error;

      if (attempt === opts.maxRetries || !opts.shouldRetry(lastError, attempt)) {
        throw lastError;
      }

      const delay = Math.min(
        opts.initialDelayMs * Math.pow(opts.backoffMultiplier, attempt),
        opts.maxDelayMs
      );

      await sleep(delay);
    }
  }

  throw lastError!;
}

/**
 * Sleep for specified milliseconds
 */
function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Check if browser is online
 */
export function isOnline(): boolean {
  return navigator.onLine;
}

/**
 * Check if page is visible (not hidden/minimized)
 */
export function isPageVisible(): boolean {
  return document.visibilityState === 'visible';
}

/**
 * Network state observer - calls callback when online/offline or visibility changes
 */
export function observeNetworkState(callback: () => void): () => void {
  const handleOnline = () => callback();
  const handleOffline = () => callback();
  const handleVisibility = () => callback();

  window.addEventListener('online', handleOnline);
  window.addEventListener('offline', handleOffline);
  document.addEventListener('visibilitychange', handleVisibility);

  return () => {
    window.removeEventListener('online', handleOnline);
    window.removeEventListener('offline', handleOffline);
    document.removeEventListener('visibilitychange', handleVisibility);
  };
}

/**
 * Get user-friendly error message in Danish
 */
export function getErrorMessage(error: Error): string {
  if (!isOnline()) {
    return 'Ingen internetforbindelse. Tjek din netværksforbindelse.';
  }

  const message = error.message;

  if (message.includes('HTTP 429')) {
    return 'For mange anmodninger. Vent venligst et øjeblik.';
  }

  if (message.includes('HTTP 5')) {
    return 'Serverfejl. Prøver automatisk igen...';
  }

  if (message.includes('Failed to fetch') || message.includes('NetworkError')) {
    return 'Netværksfejl. Prøver automatisk igen...';
  }

  return 'Noget gik galt. Prøv igen.';
}

/**
 * Store data in localStorage with error handling
 */
export function safeLocalStorageSet(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

/**
 * Get data from localStorage with error handling
 */
export function safeLocalStorageGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * Remove data from localStorage with error handling
 */
export function safeLocalStorageRemove(key: string): boolean {
  try {
    localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}
