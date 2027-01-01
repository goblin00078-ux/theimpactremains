import { DEFAULT_BOOK_ID, getBookById } from '../data/library';
import { sanitizeBookId } from './sanitize';

export type AppRouteMatch =
  | { kind: 'home' }
  | { kind: 'admin' }
  | { kind: 'book'; bookKey: string }
  | { kind: 'author'; slug: string }
  | { kind: 'category'; slug: string }
  | { kind: 'not-found'; path: string };

function decodePathSegment(segment: string): string {
  try {
    return decodeURIComponent(segment).trim();
  } catch {
    return segment.trim();
  }
}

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
 * Parses the active application route while preserving full backward compatibility
 * with legacy `?book=...` and `#/book/...` URLs.
 */
export function parseCurrentRoute(): AppRouteMatch {
  if (typeof window === 'undefined') return { kind: 'home' };
  try {
    if (isAdminRoute()) return { kind: 'admin' };

    const pathname = window.location.pathname.replace(/\/+$/, '') || '/';
    const params = new URLSearchParams(window.location.search);

    const queryBook = params.get('book');
    if (queryBook) {
      const safe = sanitizeBookId(queryBook);
      if (safe) return { kind: 'book', bookKey: safe };
    }

    const hash = window.location.hash || '';
    const hashMatch = hash.match(/^#\/?book\/([a-zA-Z0-9_-]+)/);
    if (hashMatch?.[1]) {
      const safe = sanitizeBookId(hashMatch[1]);
      if (safe) return { kind: 'book', bookKey: safe };
    }

    if (pathname === '/' || pathname === '/index.html') {
      return { kind: 'home' };
    }

    const bookPathMatch = pathname.match(/^\/books\/([^/]+)$/);
    if (bookPathMatch?.[1]) {
      const safe = sanitizeBookId(decodePathSegment(bookPathMatch[1]));
      return safe ? { kind: 'book', bookKey: safe } : { kind: 'not-found', path: pathname };
    }

    const authorPathMatch = pathname.match(/^\/authors\/([^/]+)$/);
    if (authorPathMatch?.[1]) {
      const slug = decodePathSegment(authorPathMatch[1]);
      return slug ? { kind: 'author', slug } : { kind: 'not-found', path: pathname };
    }

    const categoryPathMatch = pathname.match(/^\/categories\/([^/]+)$/);
    if (categoryPathMatch?.[1]) {
      const slug = decodePathSegment(categoryPathMatch[1]);
      return slug ? { kind: 'category', slug } : { kind: 'not-found', path: pathname };
    }

    return { kind: 'not-found', path: pathname };
  } catch {
    return { kind: 'home' };
  }
}

/**
 * Resolves the raw requested book ID or slug from clean path (`/books/:slug`),
 * legacy query (`?book=...`), or hash (`#/book/...`).
 */
export function getRawBookIdFromUrl(): string | null {
  const match = parseCurrentRoute();
  return match.kind === 'book' ? match.bookKey : null;
}

/**
 * Resolves the initial book ID from URL.
 * Returns null when opening the main Library shelf, directory pages, 404, or `/admin`.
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
    url.pathname = '/';
    if (url.hash.startsWith('#/book/') || url.hash.startsWith('#/admin')) {
      url.hash = '';
    }
    window.history.pushState({}, '', `${url.pathname}${url.search}${url.hash}`);
  } catch {
    // ignore history API failures in restricted frames
  }
}

export function syncUrlToBook(bookId: string, slug?: string): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    const key = (slug || bookId || '').trim().toLowerCase();
    const safeKey = sanitizeBookId(key) || sanitizeBookId(bookId);
    if (!safeKey) return;
    url.searchParams.delete('book');
    url.pathname = `/books/${encodeURIComponent(safeKey)}`;
    if (url.hash.startsWith('#/book/') || url.hash.startsWith('#/admin')) {
      url.hash = '';
    }
    window.history.pushState({}, '', `${url.pathname}${url.search}${url.hash}`);
  } catch {
    // ignore history API failures in restricted frames
  }
}

export function syncUrlToAuthor(slug: string): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete('book');
    url.pathname = `/authors/${encodeURIComponent(slug)}`;
    url.hash = '';
    window.history.pushState({}, '', `${url.pathname}${url.search}`);
  } catch {
    // ignore
  }
}

export function syncUrlToCategory(slug: string): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete('book');
    url.pathname = `/categories/${encodeURIComponent(slug)}`;
    url.hash = '';
    window.history.pushState({}, '', `${url.pathname}${url.search}`);
  } catch {
    // ignore
  }
}

export function buildBookShareUrl(bookId: string = DEFAULT_BOOK_ID, slug?: string): string {
  if (typeof window === 'undefined') return '';
  const { protocol, origin } = window.location;
  if (protocol !== 'http:' && protocol !== 'https:') return '';
  const key = (slug || bookId || DEFAULT_BOOK_ID).trim().toLowerCase();
  const safeKey = sanitizeBookId(key) || DEFAULT_BOOK_ID;
  return `${origin}/books/${encodeURIComponent(safeKey)}`;
}
