import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

const RETRY_DELAYS_MS = [350, 900];
const RELOAD_GUARD_PREFIX = 'athar:lazy-reload:';
const RELOAD_COOLDOWN_MS = 30_000;

export function isDynamicImportError(error: unknown): boolean {
  if (!error) return false;
  const name =
    typeof error === 'object' && 'name' in error ? String((error as { name?: unknown }).name ?? '') : '';
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && 'message' in error
      ? String((error as { message?: unknown }).message ?? '')
      : String(error);

  return (
    name === 'ChunkLoadError' ||
    /Failed to fetch dynamically imported module/i.test(message) ||
    /Importing a module script failed/i.test(message) ||
    /error loading dynamically imported module/i.test(message) ||
    /Loading chunk [\w-]+ failed/i.test(message) ||
    /Unable to preload CSS/i.test(message)
  );
}

/**
 * Dev-only cleanup for any previously registered Service Worker (e.g. old dev-dist/sw.js)
 * and Workbox precaches so Vite dev / ais-dev always loads fresh modules.
 * Never runs in production builds.
 */
export async function clearDevServiceWorkersAndCaches(): Promise<boolean> {
  if (!import.meta.env.DEV || typeof window === 'undefined') {
    return false;
  }

  let cleared = false;

  if ('serviceWorker' in navigator) {
    try {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(
        regs.map(async (reg) => {
          const ok = await reg.unregister();
          if (ok) cleared = true;
        })
      );
    } catch {
      // Ignore restricted iframe / browser errors
    }
  }

  if ('caches' in window) {
    try {
      const keys = await window.caches.keys();
      await Promise.all(
        keys
          .filter((key) => /workbox|precache|vite-pwa/i.test(key))
          .map(async (key) => {
            const ok = await window.caches.delete(key);
            if (ok) cleared = true;
          })
      );
    } catch {
      // Ignore cache API errors
    }
  }

  return cleared;
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function canTriggerSingleReload(chunkKey: string): boolean {
  try {
    const key = `${RELOAD_GUARD_PREFIX}${chunkKey}`;
    const lastTs = Number(window.sessionStorage.getItem(key) || '0');
    const now = Date.now();
    if (Number.isFinite(lastTs) && lastTs > 0 && now - lastTs < RELOAD_COOLDOWN_MS) {
      return false;
    }
    window.sessionStorage.setItem(key, String(now));
    return true;
  } catch {
    return false;
  }
}

function clearReloadGuard(chunkKey: string): void {
  try {
    window.sessionStorage.removeItem(`${RELOAD_GUARD_PREFIX}${chunkKey}`);
  } catch {
    // Ignore storage access errors
  }
}

/**
 * Wraps React.lazy with transient retry backoff and at most one safe reload
 * when a dynamic ES module or production chunk fails to fetch.
 */
export function lazyWithRetry<T extends ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
  chunkKey: string
): LazyExoticComponent<T> {
  return lazy(async () => {
    let lastError: unknown;

    for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
      try {
        const mod = await factory();
        clearReloadGuard(chunkKey);
        return mod;
      } catch (err) {
        lastError = err;
        if (!isDynamicImportError(err)) {
          throw err;
        }
        if (attempt < RETRY_DELAYS_MS.length) {
          await waitMs(RETRY_DELAYS_MS[attempt]);
        }
      }
    }

    if (typeof window !== 'undefined' && canTriggerSingleReload(chunkKey)) {
      if (import.meta.env.DEV) {
        await clearDevServiceWorkersAndCaches();
      }
      window.location.reload();
      // Keep Suspense fallback mounted while browser reloads cleanly
      return await new Promise<{ default: T }>(() => {});
    }

    throw lastError;
  });
}
