import { DEFAULT_BOOK_ID, getBookById } from '../data/library';
import { sanitizeBookId } from './sanitize';

/**
 * Checks whether the current location targets the standalone `/admin` dashboard
 * (supports both pathname `/admin` and hash `#/admin`).
 */
export function isAdminRoute(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const cleanPath = window.location.pathname.replace(/\/+$/, '');
    if (cleanPath === '/admin' || cleanPath.endsWith('/admin') || cleanPath.includes('/admin/')) {
      return true;
    }
    const hash = window.location.hash || '';
    if (hash === '#/admin' || hash.startsWith('#/admin/')) {
      return true;
    }
  } catch {
    // ignore malformed URLs
  }
  return false;
}

/**
 * Resolves the raw requested book ID from URL query (`?book=...`) or hash (`#/book/...`).
 * Supports dynamic cloud catalog IDs before Firestore finishes loading.
 */
export function getRawBookIdFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const queryBook = params.get('book');
    if (queryBook) {
      const safe = sanitizeBookId(queryBook);
      if (safe) return safe;
    }

    const hash = window.location.hash || '';
    const hashMatch = hash.match(/^#\/?book\/([a-zA-Z0-9_-]+)/);
    if (hashMatch?.[1]) {
      const safe = sanitizeBookId(hashMatch[1]);
      if (safe) return safe;
    }
  } catch {
    // ignore malformed URLs
  }
  return null;
}

/**
 * Resolves the initial book ID from URL query (`?book=...`) or hash (`#/book/...`).
 * Returns null when opening the main Library shelf or `/admin`.
 */
export function getInitialBookIdFromUrl(): string | null {
  if (isAdminRoute()) return null;
  const raw = getRawBookIdFromUrl();
  if (!raw) return null;
  const matched = getBookById(raw);
  if (matched && matched.status === 'available') return matched.id;
  return null;
}

export function syncUrlToAdmin(): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete('book');
    url.pathname = '/admin';
    url.hash = '';
    window.history.pushState({}, '', `${url.pathname}${url.search}`);
  } catch {
    try {
      window.location.hash = '#/admin';
    } catch {
      // ignore
    }
  }
}

export function syncUrlToLibrary(): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete('book');
    const cleanPath = url.pathname.replace(/\/+$/, '');
    if (cleanPath === '/admin' || cleanPath.endsWith('/admin') || cleanPath.includes('/admin/')) {
      url.pathname = cleanPath.replace(/\/admin(?:\/.*)?$/, '') || '/';
    }
    if (url.hash.startsWith('#/book/') || url.hash.startsWith('#/admin')) {
      url.hash = '';
    }
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
  } catch {
    // ignore history API failures in restricted frames
  }
}

export function syncUrlToBook(bookId: string): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    const cleanPath = url.pathname.replace(/\/+$/, '');
    if (cleanPath === '/admin' || cleanPath.endsWith('/admin') || cleanPath.includes('/admin/')) {
      url.pathname = cleanPath.replace(/\/admin(?:\/.*)?$/, '') || '/';
    }
    url.searchParams.set('book', bookId);
    if (url.hash.startsWith('#/book/') || url.hash.startsWith('#/admin')) {
      url.hash = '';
    }
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
  } catch {
    // ignore history API failures in restricted frames
  }
}

export function buildBookShareUrl(bookId: string = DEFAULT_BOOK_ID): string {
  if (typeof window === 'undefined') return '';
  const { protocol, origin, pathname } = window.location;
  if (protocol !== 'http:' && protocol !== 'https:') return '';
  const cleanedPath = pathname
    .replace(/\/index\.html$/i, '/')
    .replace(/\/admin(?:\/.*)?$/i, '/');
  const normalizedPath = cleanedPath === '' ? '/' : cleanedPath;
  return `${origin}${normalizedPath}?book=${encodeURIComponent(bookId)}`;
}
