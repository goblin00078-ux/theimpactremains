import { useState, useEffect, useCallback, useRef } from 'react';
import { TOTAL_PAGES, getPageImageUrl } from '../data/bookData';

const CACHE_NAME = 'book-pages-cache';
const BATCH_SIZE = 6;

export type OfflinePackStatus = 'idle' | 'checking' | 'downloading' | 'ready' | 'error';

export function useOfflinePack() {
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
      const cache = await caches.open(CACHE_NAME);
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
  }, []);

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
      const cache = await caches.open(CACHE_NAME);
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
  }, [status]);

  const cancelDownload = useCallback(() => {
    abortRef.current?.abort();
    setStatus('idle');
  }, []);

  const progressPercent = Math.min(100, Math.round((downloaded / TOTAL_PAGES) * 100));

  return {
    supported,
    status,
    downloaded,
    total: TOTAL_PAGES,
    progressPercent,
    startDownload,
    cancelDownload,
  };
}
