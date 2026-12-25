import type { BookmarkItem, ReaderPreferences } from '../types';
import { TOTAL_PAGES } from '../data/bookData';
import { DEFAULT_BOOK_ID } from '../data/library';

const STORAGE_KEYS = {
  page: 'yabqa_athar_page_v1',
  prefs: 'yabqa_athar_prefs_v1',
  bookmarks: 'yabqa_athar_bookmarks_v1',
  nightDim: 'yabqa_athar_night_dim_v1',
  lastBook: 'athar_library_last_book_v1',
} as const;

function pageKeyForBook(bookId: string): string {
  return bookId === DEFAULT_BOOK_ID ? STORAGE_KEYS.page : `library_${bookId}_page_v1`;
}

function bookmarksKeyForBook(bookId: string): string {
  return bookId === DEFAULT_BOOK_ID ? STORAGE_KEYS.bookmarks : `library_${bookId}_bookmarks_v1`;
}

export const DEFAULT_PREFS: ReaderPreferences = {
  viewMode: 'auto',
  theme: 'light',
  soundEnabled: true,
};

export function loadLastOpenedBookId(): string {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.lastBook);
    if (raw && /^[a-zA-Z0-9_-]{1,64}$/.test(raw)) {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_BOOK_ID;
}

export function saveLastOpenedBookId(bookId: string): void {
  try {
    localStorage.setItem(STORAGE_KEYS.lastBook, bookId);
  } catch {
    // ignore storage errors
  }
}

export function loadLocalPage(bookId: string = DEFAULT_BOOK_ID): number {
  try {
    const raw = localStorage.getItem(pageKeyForBook(bookId));
    const parsed = raw ? parseInt(raw, 10) : 1;
    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= TOTAL_PAGES) {
      return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return 1;
}

export function saveLocalPage(page: number, bookId: string = DEFAULT_BOOK_ID): void {
  try {
    const clamped = Math.max(1, Math.min(TOTAL_PAGES, Math.round(page)));
    localStorage.setItem(pageKeyForBook(bookId), String(clamped));
  } catch {
    // ignore storage errors
  }
}

export function loadLocalPrefs(): ReaderPreferences {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.prefs);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<ReaderPreferences>;
    return {
      viewMode:
        parsed.viewMode === 'auto' || parsed.viewMode === 'single' || parsed.viewMode === 'spread'
          ? parsed.viewMode
          : DEFAULT_PREFS.viewMode,
      theme:
        parsed.theme === 'dark' || parsed.theme === 'light'
          ? parsed.theme
          : DEFAULT_PREFS.theme,
      soundEnabled:
        typeof parsed.soundEnabled === 'boolean' ? parsed.soundEnabled : DEFAULT_PREFS.soundEnabled,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function saveLocalPrefs(prefs: ReaderPreferences): void {
  try {
    localStorage.setItem(STORAGE_KEYS.prefs, JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
}

const SAFE_ID = /^[a-zA-Z0-9_-]{1,128}$/;
const MAX_LOCAL_BOOKMARKS = 90;
const MAX_LABEL_LEN = 120;
const MAX_NOTE_LEN = 1000;

export function loadLocalBookmarks(bookId: string = DEFAULT_BOOK_ID): BookmarkItem[] {
  try {
    const raw = localStorage.getItem(bookmarksKeyForBook(bookId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is BookmarkItem =>
          item &&
          typeof item.id === 'string' &&
          SAFE_ID.test(item.id) &&
          typeof item.pageNumber === 'number' &&
          Number.isFinite(item.pageNumber) &&
          item.pageNumber >= 1 &&
          item.pageNumber <= TOTAL_PAGES &&
          typeof item.label === 'string' &&
          typeof item.note === 'string'
      )
      .slice(0, MAX_LOCAL_BOOKMARKS)
      .map((item) => ({
        id: item.id,
        pageNumber: Math.round(item.pageNumber),
        label: item.label.trim().slice(0, MAX_LABEL_LEN),
        note: item.note.trim().slice(0, MAX_NOTE_LEN),
        updatedAtMs:
          typeof item.updatedAtMs === 'number' && Number.isFinite(item.updatedAtMs)
            ? item.updatedAtMs
            : Date.now(),
      }))
      .sort((a, b) => a.pageNumber - b.pageNumber);
  } catch {
    return [];
  }
}

export function saveLocalBookmarks(
  bookmarks: BookmarkItem[],
  bookId: string = DEFAULT_BOOK_ID
): void {
  try {
    const bounded = bookmarks.slice(0, MAX_LOCAL_BOOKMARKS).map((item) => ({
      id: item.id,
      pageNumber: Math.max(1, Math.min(TOTAL_PAGES, Math.round(item.pageNumber))),
      label: item.label.trim().slice(0, MAX_LABEL_LEN),
      note: item.note.trim().slice(0, MAX_NOTE_LEN),
      updatedAtMs: item.updatedAtMs,
    }));
    localStorage.setItem(bookmarksKeyForBook(bookId), JSON.stringify(bounded));
  } catch {
    // ignore storage errors
  }
}

export function loadNightDim(): number {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.nightDim);
    const parsed = raw ? parseFloat(raw) : 0.82;
    if (Number.isFinite(parsed) && parsed >= 0.55 && parsed <= 1) {
      return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return 0.82;
}

export function saveNightDim(value: number): void {
  try {
    const clamped = Math.max(0.55, Math.min(1, Math.round(value * 100) / 100));
    localStorage.setItem(STORAGE_KEYS.nightDim, String(clamped));
  } catch {
    // ignore storage errors
  }
}
