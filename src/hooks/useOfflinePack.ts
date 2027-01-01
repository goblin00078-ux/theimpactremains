import { useState, useEffect, useCallback, useRef } from 'react';
import { getBookById, DEFAULT_BOOK_ID } from '../data/library';
import type { LibraryBookEntry } from '../types';

const BATCH_SIZE = 6;
const DEFAULT_ESTIMATED_SIZE_MB = 11;

export function getCacheNameForBook(bookId: string): string {
  return bookId === DEFAULT_BOOK_ID ? 'book-pages-cache' : `book-pages-cache-${bookId}`;
}

export function getThumbsCacheNameForBook(bookId: string): string {
  return bookId === DEFAULT_BOOK_ID ? 'book-thumbs-cache' : `book-thumbs-cache-${bookId}`;
}

/**
 * Best-effort cleanup of local browser Cache Storage entries for paid books
 * on sign-out or account switch. Cannot revoke already-saved offline copies remotely.
 */
export async function clearPaidOfflineCaches(bookIds: string[]): Promise<void> {
  if (typeof window === 'undefined' || !('caches' in window) || bookIds.length === 0) return;
  try {
    const targets = new Set<string>();
    for (const id of bookIds) {
      if (!id) continue;
      targets.add(getCacheNameForBook(id));
      targets.add(getThumbsCacheNameForBook(id));
    }
    await Promise.all(Array.from(targets).map((name) => caches.delete(name).catch(() => false)));
  } catch {
    // ignore cache cleanup failures
  }
}

export type OfflinePackStatus = 'idle' | 'checking' | 'downloading' | 'ready' | 'error';

export function useOfflinePack(
  bookId: string = DEFAULT_BOOK_ID,
  bookEntry?: LibraryBookEntry | null,
  options?: { offlineBlocked?: boolean }
) {
  const book = bookEntry ?? getBookById(bookId);
  const offlineBlocked = Boolean(options?.offlineBlocked);
  const offlineEnabled = book?.offlineEnabled !== false && !offlineBlocked;
  const totalPages = book?.totalPages ?? 0;
  const pageUrlFn = book?.getPageImageUrl;
  const thumbUrlFn = book?.getPageThumbUrl;
  const estimatedSizeMb =
    bookId === DEFAULT_BOOK_ID
      ? DEFAULT_ESTIMATED_SIZE_MB
      : Math.max(1, Math.round((totalPages * 0.14) * 10) / 10);
  const cacheName = getCacheNameForBook(bookId);
  const thumbsCacheName = getThumbsCacheNameForBook(bookId);

  const [status, setStatus] = useState<OfflinePackStatus>('idle');
  const [downloaded, setDownloaded] = useState(0);
  const [thumbsReady, setThumbsReady] = useState(false);
  const [supported, setSupported] = useState(true);
  const abortRef = useRef<AbortController | null>(null);

  const checkCachedCount = useCallback(async (isCancelled?: () => boolean) => {
    if (typeof window === 'undefined' || !('caches' in window)) {
      if (!isCancelled?.()) setSupported(false);
      return 0;
    }
    if (!totalPages || !pageUrlFn) {
      if (!isCancelled?.()) {
        setDownloaded(0);
        setThumbsReady(false);
        setStatus('idle');
      }
      return 0;
    }
    try {
      const cache = await caches.open(cacheName);
      let count = 0;
      for (let p = 1; p <= totalPages; p++) {
        if (isCancelled?.()) return count;
        const hit = await cache.match(pageUrlFn(p));
        if (hit) count++;
      }
      let allThumbs = true;
      if (thumbUrlFn) {
        const thumbsCache = await caches.open(thumbsCacheName);
        for (let p = 1; p <= totalPages; p++) {
          if (isCancelled?.()) return count;
          const hit = await thumbsCache.match(thumbUrlFn(p));
          if (!hit) {
            allThumbs = false;
            break;
          }
        }
      }
      if (!isCancelled?.()) {
        setDownloaded(count);
        setThumbsReady(allThumbs);
        setStatus(count >= totalPages && allThumbs ? 'ready' : 'idle');
      }
      return count;
    } catch {
      return 0;
    }
  }, [cacheName, thumbsCacheName, totalPages, pageUrlFn, thumbUrlFn]);

  useEffect(() => {
    let cancelled = false;
    void checkCachedCount(() => cancelled);
    return () => {
      cancelled = true;
      abortRef.current?.abort();
    };
  }, [checkCachedCount]);

  const startDownload = useCallback(async () => {
    if (offlineBlocked || !offlineEnabled) {
      setStatus('error');
      return;
    }
    if (typeof window === 'undefined' || !('caches' in window)) {
      setSupported(false);
      setStatus('error');
      return;
    }
    if (!totalPages || !pageUrlFn) {
      setStatus('error');
      return;
    }
    if (status === 'downloading') return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setStatus('downloading');

    try {
      const cache = await caches.open(cacheName);
      const missingPages: string[] = [];
      let cachedSoFar = 0;

      for (let p = 1; p <= totalPages; p++) {
        const url = pageUrlFn(p);
        const existing = await cache.match(url);
        if (existing) {
          cachedSoFar++;
        } else {
          missingPages.push(url);
        }
      }
      setDownloaded(cachedSoFar);

      for (let i = 0; i < missingPages.length; i += BATCH_SIZE) {
        if (controller.signal.aborted) {
          setStatus('idle');
          return;
        }
        const batch = missingPages.slice(i, i + BATCH_SIZE);
        await Promise.all(
          batch.map(async (url) => {
            const response = await fetch(url, { signal: controller.signal });
            if (!response.ok) {
              throw new Error('Failed to fetch book page');
            }
            await cache.put(url, response.clone());
            cachedSoFar++;
            setDownloaded(cachedSoFar);
          })
        );
      }

      // Also cache thumbnails (cover + gallery) so offline shelf & thumbnails grid never show broken images
      let allThumbsOk = true;
      if (thumbUrlFn) {
        const thumbsCache = await caches.open(thumbsCacheName);
        const missingThumbs: string[] = [];
        for (let p = 1; p <= totalPages; p++) {
          const url = thumbUrlFn(p);
          const existing = await thumbsCache.match(url);
          if (!existing) missingThumbs.push(url);
        }
        for (let i = 0; i < missingThumbs.length; i += BATCH_SIZE) {
          if (controller.signal.aborted) {
            setStatus('idle');
            return;
          }
          const batch = missingThumbs.slice(i, i + BATCH_SIZE);
          await Promise.all(
            batch.map(async (url) => {
              const response = await fetch(url, { signal: controller.signal });
              if (!response.ok) {
                allThumbsOk = false;
                throw new Error('Failed to fetch book thumbnail');
              }
              await thumbsCache.put(url, response.clone());
            })
          );
        }
      }

      setThumbsReady(allThumbsOk);
      setStatus(cachedSoFar >= totalPages && allThumbsOk ? 'ready' : 'idle');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setStatus('idle');
        return;
      }
      setStatus('error');
    }
  }, [offlineBlocked, offlineEnabled, status, cacheName, thumbsCacheName, totalPages, pageUrlFn, thumbUrlFn]);

  const cancelDownload = useCallback(() => {
    abortRef.current?.abort();
    setStatus('idle');
  }, []);

  const removeOfflinePack = useCallback(async () => {
    abortRef.current?.abort();
    if (typeof window === 'undefined' || !('caches' in window)) return;
    try {
      await Promise.all([caches.delete(cacheName), caches.delete(thumbsCacheName)]);
      setDownloaded(0);
      setThumbsReady(false);
      setStatus('idle');
    } catch {
      // ignore cache errors
    }
  }, [cacheName, thumbsCacheName]);

  const progressPercent =
    totalPages > 0 ? Math.min(100, Math.round((downloaded / totalPages) * 100)) : 0;

  return {
    supported: supported && offlineEnabled && totalPages > 0 && Boolean(pageUrlFn),
    status,
    downloaded,
    total: totalPages,
    thumbsReady,
    estimatedSizeMb,
    progressPercent,
    startDownload,
    cancelDownload,
    removeOfflinePack,
  };
}
