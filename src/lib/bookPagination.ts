import type { ChapterEntry, LibraryBookEntry, SpreadState } from '../types';
import { TOTAL_PAGES as DEFAULT_TOTAL_PAGES } from '../data/bookData';

/**
 * Pure dynamic pagination helpers that support ANY book length (1..2000 pages).
 * RTL book geometry:
 *   spread 0                -> front cover (page 1 on the left in LTR box / solo cover)
 *   spread 1..N             -> interior 2-page spreads (rightPage = even, leftPage = odd)
 *   last spread (if even)   -> back cover (last page solo)
 *
 * Matches the existing 90-page geometry of «يبقى الأثر» exactly:
 *   90 pages -> 46 spreads:
 *     0:  front cover (leftPage=1)
 *     1:  right=2, left=3
 *     ...
 *     44: right=88, left=89
 *     45: back cover (rightPage=90)
 */
export function normalizeTotalPages(totalPages?: number | null): number {
  const n = typeof totalPages === 'number' && Number.isFinite(totalPages) ? Math.floor(totalPages) : 0;
  return n >= 1 ? Math.min(2000, n) : DEFAULT_TOTAL_PAGES;
}

export function getTotalSpreads(totalPages: number): number {
  const total = normalizeTotalPages(totalPages);
  if (total === 1) return 1;
  if (total === 2) return 2;
  // Interior pages count after page 1 = (total - 1)
  // If total is even: last page is solo back cover; interior pairs = (total - 2) / 2
  // Total spreads = 1 (front) + (total - 2) / 2 + 1 (back) = total / 2 + 1
  if (total % 2 === 0) {
    return total / 2 + 1;
  }
  // If total is odd: interior pairs = (total - 1) / 2; no trailing solo back cover spread
  return 1 + (total - 1) / 2;
}

export function getSpreadStateForBook(spreadIndex: number, totalPages: number): SpreadState {
  const total = normalizeTotalPages(totalPages);
  const totalSpreads = getTotalSpreads(total);
  const clamped = Math.max(0, Math.min(totalSpreads - 1, Math.floor(spreadIndex)));

  if (clamped === 0) {
    return {
      index: 0,
      rightPage: null,
      leftPage: 1,
      isCoverFront: true,
      isCoverBack: total === 1,
    };
  }

  if (total % 2 === 0 && clamped === totalSpreads - 1) {
    return {
      index: clamped,
      rightPage: total,
      leftPage: null,
      isCoverFront: false,
      isCoverBack: true,
    };
  }

  const rightPage = clamped * 2;
  const candidateLeft = rightPage + 1;
  const leftPage = candidateLeft <= total ? candidateLeft : null;
  const isCoverBack = candidateLeft >= total && total % 2 === 1;

  return {
    index: clamped,
    rightPage: rightPage <= total ? rightPage : null,
    leftPage,
    isCoverFront: false,
    isCoverBack,
  };
}

export function getSpreadIndexForBookPage(page: number, totalPages: number): number {
  const total = normalizeTotalPages(totalPages);
  const clamped = Math.max(1, Math.min(total, Math.round(page)));
  if (clamped === 1) return 0;
  if (total % 2 === 0 && clamped === total) return getTotalSpreads(total) - 1;
  return Math.floor(clamped / 2);
}

export function getBookTotalPages(book: LibraryBookEntry | null | undefined): number {
  return normalizeTotalPages(book?.totalPages);
}

export function getBookChapterForPage(
  book: LibraryBookEntry | null | undefined,
  pdfPage: number
): ChapterEntry {
  if (book?.getChapterForPage) {
    return book.getChapterForPage(pdfPage);
  }
  const toc = book?.tableOfContents ?? [];
  if (toc.length > 0) {
    let active = toc[0];
    for (const entry of toc) {
      if (entry.pdfPage <= pdfPage) {
        active = entry;
      } else {
        break;
      }
    }
    return active;
  }
  return {
    id: 'start',
    title: book?.title || 'بداية الكتاب',
    pdfPage: 1,
    printedPage: 1,
    section: 'front',
  };
}

export function getBookPrintedPageLabel(
  book: LibraryBookEntry | null | undefined,
  pdfPage: number
): string {
  if (book?.getPrintedPageLabel) {
    return book.getPrintedPageLabel(pdfPage);
  }
  const total = getBookTotalPages(book);
  const safe = Math.max(1, Math.min(total, Math.round(pdfPage)));
  if (safe === 1) return 'الغلاف الأمامي';
  if (safe === total && total > 1) return 'الغلاف الخلفي';
  return `صفحة ${safe}`;
}

export function estimateBookRemainingMinutes(
  book: LibraryBookEntry | null | undefined,
  pdfPage: number
): number {
  if (book?.estimateRemainingReadingMinutes) {
    return book.estimateRemainingReadingMinutes(pdfPage);
  }
  const total = getBookTotalPages(book);
  const remaining = Math.max(0, total - Math.max(1, Math.round(pdfPage)));
  return Math.round(remaining * 1.15);
}

/**
 * Natural numeric filename comparison so `page-2.png` sorts before `page-10.png`.
 */
export function naturalCompareFilenames(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

/**
 * Extracts a numeric hint from a page filename if present (e.g., `page-012.webp` -> 12).
 */
export function extractPageNumberHint(fileName: string): number | null {
  const withoutExt = fileName.replace(/\.[^.]+$/, '');
  const matches = withoutExt.match(/\d+/g);
  if (!matches || matches.length === 0) return null;
  const parsed = parseInt(matches[matches.length - 1], 10);
  return Number.isFinite(parsed) && parsed >= 1 && parsed <= 2000 ? parsed : null;
}
