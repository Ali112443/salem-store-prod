import { ErrorHandler, Injectable } from '@angular/core';
import { environment } from '../environments/environment';

const CHUNK_RELOAD_KEY = 'spider-chunk-reload-at';
const CHUNK_RELOAD_COOLDOWN_MS = 30_000;

function isChunkLoadError(error: unknown): boolean {
  const message =
    error instanceof Error
      ? `${error.name}: ${error.message}`
      : typeof error === 'string'
        ? error
        : String((error as { message?: unknown } | null)?.message ?? '');

  return (
    /ChunkLoadError/i.test(message) ||
    /Loading chunk [\w-]+ failed/i.test(message) ||
    /Failed to fetch dynamically imported module/i.test(message) ||
    /Importing a module script failed/i.test(message)
  );
}

function trySafeReloadOnce(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const lastReload = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) ?? '0');
    const now = Date.now();
    if (Number.isFinite(lastReload) && now - lastReload < CHUNK_RELOAD_COOLDOWN_MS) {
      return false;
    }
    sessionStorage.setItem(CHUNK_RELOAD_KEY, String(now));
  } catch {
    // If sessionStorage is blocked, avoid an unguarded reload loop.
    return false;
  }
  window.location.reload();
  return true;
}

@Injectable()
export class GlobalErrorHandler implements ErrorHandler {
  handleError(error: unknown): void {
    const normalized =
      (error as { rejection?: unknown } | null)?.rejection ?? error;

    if (isChunkLoadError(normalized)) {
      if (trySafeReloadOnce()) return;
    }

    // Error tracking hook (e.g. Sentry):
    // Sentry.captureException(normalized);

    if (!environment.production) {
      console.error('[GlobalErrorHandler]', normalized);
    } else {
      console.error('[GlobalErrorHandler] An unexpected error occurred.');
    }
  }
}
