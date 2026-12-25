import { DEFAULT_BOOK_ID, getBookById } from '../data/library';

/**
 * Resolves the initial book ID from URL query (`?book=...`) or hash (`#/book/...`).
 * Returns null when opening the main Library shelf.
 */
export function getInitialBookIdFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const queryBook = params.get('book');
    if (queryBook) {
      const matched = getBookById(queryBook);
      if (matched && matched.status === 'available') return matched.id;
    }

    const hash = window.location.hash || '';
    const hashMatch = hash.match(/^#\/?book\/([a-zA-Z0-9_-]+)/);
    if (hashMatch?.[1]) {
      const matched = getBookById(hashMatch[1]);
      if (matched && matched.status === 'available') return matched.id;
    }
  } catch {
    // ignore malformed URLs
  }
  return null;
}

export function syncUrlToLibrary(): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete('book');
    if (url.hash.startsWith('#/book/')) {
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
    url.searchParams.set('book', bookId);
    if (url.hash.startsWith('#/book/')) {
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
  const cleanedPath = pathname.replace(/\/index\.html$/i, '/');
  const normalizedPath = cleanedPath === '' ? '/' : cleanedPath;
  return `${origin}${normalizedPath}?book=${encodeURIComponent(bookId)}`;
}
