import { useState, useEffect, useCallback, useRef } from 'react';
import { TOTAL_PAGES, getPageImageUrl } from '../data/bookData';
import { DEFAULT_BOOK_ID } from '../data/library';

const BATCH_SIZE = 6;
const ESTIMATED_SIZE_MB = 9;

export function getCacheNameForBook(bookId: string): string {
  return bookId === DEFAULT_BOOK_ID ? 'book-pages-cache' : `book-pages-cache-${bookId}`;
}

export type OfflinePackStatus = 'idle' | 'checking' | 'downloading' | 'ready' | 'error';

export function useOfflinePack(bookId: string = DEFAULT_BOOK_ID) {
  const cacheName = getCacheNameForBook(bookId);
  const [status, setStatus] = useState<OfflinePackStatus>('idle');
  const [downloaded, setDownloaded] = useState(0);
  const [supported, setSupported] = useState(true);
  const abortRef = useRef<AbortController | null>(null);

  const checkCachedCount = useCallback(async () => {
    if (typeof window === 'undefined' || !('caches' in window)) {
      setSupported(false);
      return 0;
    }
    try {
      const cache = await caches.open(cacheName);
      let count = 0;
      for (let p = 1; p <= TOTAL_PAGES; p++) {
        const hit = await cache.match(getPageImageUrl(p));
        if (hit) count++;
      }
      setDownloaded(count);
      setStatus(count >= TOTAL_PAGES ? 'ready' : 'idle');
      return count;
    } catch {
      return 0;
    }
  }, [cacheName]);

  useEffect(() => {
    void checkCachedCount();
    return () => {
      abortRef.current?.abort();
    };
  }, [checkCachedCount]);

  const startDownload = useCallback(async () => {
    if (typeof window === 'undefined' || !('caches' in window)) {
      setSupported(false);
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
      const missing: string[] = [];
      let cachedSoFar = 0;

      for (let p = 1; p <= TOTAL_PAGES; p++) {
        const url = getPageImageUrl(p);
        const existing = await cache.match(url);
        if (existing) {
          cachedSoFar++;
        } else {
          missing.push(url);
        }
      }
      setDownloaded(cachedSoFar);

      if (missing.length === 0) {
        setStatus('ready');
        return;
      }

      for (let i = 0; i < missing.length; i += BATCH_SIZE) {
        if (controller.signal.aborted) {
          setStatus('idle');
          return;
        }
        const batch = missing.slice(i, i + BATCH_SIZE);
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

      setStatus(cachedSoFar >= TOTAL_PAGES ? 'ready' : 'idle');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setStatus('idle');
        return;
      }
      setStatus('error');
    }
  }, [status, cacheName]);

  const cancelDownload = useCallback(() => {
    abortRef.current?.abort();
    setStatus('idle');
  }, []);

  const removeOfflinePack = useCallback(async () => {
    abortRef.current?.abort();
    if (typeof window === 'undefined' || !('caches' in window)) return;
    try {
      await caches.delete(cacheName);
      setDownloaded(0);
      setStatus('idle');
    } catch {
      // ignore cache errors
    }
  }, [cacheName]);

  const progressPercent = Math.min(100, Math.round((downloaded / TOTAL_PAGES) * 100));

  return {
    supported,
    status,
    downloaded,
    total: TOTAL_PAGES,
    estimatedSizeMb: ESTIMATED_SIZE_MB,
    progressPercent,
    startDownload,
    cancelDownload,
    removeOfflinePack,
  };
}
