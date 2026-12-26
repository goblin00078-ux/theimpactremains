/**
 * Responsive bookshelf wrapping and pagination helpers.
 * - Prevents horizontal overflow at every viewport width.
 * - Paginates shelves with at most 6 rows per page (e.g., 15 shelves -> 6, 6, 3).
 */

export const MAX_SHELVES_PER_PAGE = 6;

export function computeBooksPerShelf(containerWidthPx: number): number {
  const w = Math.max(0, containerWidthPx);
  if (w < 340) return 2;
  if (w < 540) return 3;
  if (w < 780) return 3;
  if (w < 1020) return 4;
  return 5;
}

export function chunkIntoShelves<T>(items: T[], booksPerShelf: number): T[][] {
  const size = Math.max(1, Math.floor(booksPerShelf));
  if (items.length === 0) return [];
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    rows.push(items.slice(i, i + size));
  }
  return rows;
}

export function paginateShelves<T>(
  shelves: T[][],
  maxPerPage: number = MAX_SHELVES_PER_PAGE
): T[][][] {
  const perPage = Math.max(1, Math.floor(maxPerPage));
  if (shelves.length === 0) return [];
  const pages: T[][][] = [];
  for (let i = 0; i < shelves.length; i += perPage) {
    pages.push(shelves.slice(i, i + perPage));
  }
  return pages;
}

/**
 * Orders up to `limit` featured books so the primary/hero book sits prominently in the CENTER
 * of odd-numbered layouts (e.g., 3 -> [second, FIRST, third], 5 -> [4th, 2nd, FIRST, 3rd, 5th]).
 */
export function arrangeFeaturedCenterFirst<T>(items: T[]): {
  ordered: T[];
  centerIndex: number;
} {
  const n = items.length;
  if (n <= 1) return { ordered: items, centerIndex: 0 };
  if (n === 2) return { ordered: items, centerIndex: 0 };

  const arranged: T[] = new Array(n);
  const center = Math.floor(n / 2);
  arranged[center] = items[0];

  let leftCursor = center - 1;
  let rightCursor = center + 1;
  for (let i = 1; i < n; i++) {
    if (i % 2 === 1 && rightCursor < n) {
      arranged[rightCursor++] = items[i];
    } else if (leftCursor >= 0) {
      arranged[leftCursor--] = items[i];
    } else if (rightCursor < n) {
      arranged[rightCursor++] = items[i];
    }
  }
  return { ordered: arranged, centerIndex: center };
}
