import type {
  BookThemeKey,
  BookThemePalette,
  ChapterEntry,
  CmsBookPageRecord,
  CmsBookRecord,
  CmsChapterRecord,
  LibraryBookEntry,
} from '../types';
import {
  BOOK_METADATA,
  PDF_DOWNLOAD_URL,
  TABLE_OF_CONTENTS,
  TOTAL_PAGES,
  estimateRemainingReadingMinutes,
  getChapterForPage,
  getPageImageUrl,
  getPageThumbUrl,
  getPrintedPageLabel,
} from './bookData';
import { assetUrl } from '../lib/assetUrl';
import { extractSupabaseStoragePathFromUrl } from '../lib/storagePaths';
import {
  buildCoverVisualFromHex,
  buildPaletteFromHex,
  isValidHexColor,
} from '../lib/colorPalette';

export const DEFAULT_BOOK_ID = 'the-impact-remains';

export const LIBRARY_BRAND = {
  title: 'مكتبة الأثر',
  subtitle: 'إصدارات خالد بن محمد البلاهدي',
  author: 'خالد بن محمد البلاهدي',
  description:
    'مكتبة رقمية تجمع إصدارات خالد بن محمد البلاهدي في تجربة قراءة تفاعلية هادئة بتقليب صفحات واقعي.',
} as const;

/** Default library-home palette (Gallery Alabaster & Obsidian + Heritage Champagne Brass) */
export const LIBRARY_HOME_PALETTE: BookThemePalette = {
  nameAr: 'نحاسي تراثي',
  swatchHex: '#a77839',
  light: {
    canvas: '#f5f5f3',
    canvasMid: '#ecebe8',
    canvasDeep: '#e2e0dc',
    surface: 'rgba(255, 255, 255, 0.86)',
    surfaceSolid: '#ffffff',
    surfaceElevated: '#fafaf8',
    borderHairline: 'rgba(20, 20, 18, 0.085)',
    borderStrong: 'rgba(20, 20, 18, 0.18)',
    ink: '#171614',
    inkMuted: '#5c5953',
    accent: '#8a5f26',
    accentBright: '#b88743',
    accentHover: '#6e4a1b',
    accentSoft: 'rgba(138, 95, 38, 0.09)',
    brassTop: '#d4a96a',
    brassMid: '#a77839',
    brassBottom: '#7d5421',
    paperEdge: '#f8f7f4',
    paperEdgeLine: '#d9d6cf',
  },
  dark: {
    canvas: '#111316',
    canvasMid: '#0c0e11',
    canvasDeep: '#07080a',
    surface: 'rgba(19, 22, 26, 0.84)',
    surfaceSolid: '#15181c',
    surfaceElevated: '#1c2026',
    borderHairline: 'rgba(255, 255, 255, 0.085)',
    borderStrong: 'rgba(255, 255, 255, 0.18)',
    ink: '#f3f2ef',
    inkMuted: '#9da2aa',
    accent: '#ddb474',
    accentBright: '#edd09e',
    accentHover: '#f4dca9',
    accentSoft: 'rgba(221, 180, 116, 0.13)',
    brassTop: '#ecd09e',
    brassMid: '#c89752',
    brassBottom: '#95682e',
    paperEdge: '#e2e0da',
    paperEdgeLine: '#a7a49c',
  },
};

const LAPIS_PALETTE: BookThemePalette = {
  nameAr: 'لازوردي ملكي',
  swatchHex: '#255296',
  light: {
    canvas: '#f3f5f8',
    canvasMid: '#e8edf4',
    canvasDeep: '#dce3ee',
    surface: 'rgba(255, 255, 255, 0.88)',
    surfaceSolid: '#ffffff',
    surfaceElevated: '#f6f8fb',
    borderHairline: 'rgba(18, 30, 52, 0.09)',
    borderStrong: 'rgba(18, 30, 52, 0.19)',
    ink: '#121926',
    inkMuted: '#4e5d75',
    accent: '#1e4682',
    accentBright: '#3569b5',
    accentHover: '#163563',
    accentSoft: 'rgba(30, 70, 130, 0.09)',
    brassTop: '#5d8ed4',
    brassMid: '#2b5ca4',
    brassBottom: '#1a3c70',
    paperEdge: '#f5f7fa',
    paperEdgeLine: '#cbd4e2',
  },
  dark: {
    canvas: '#0d121a',
    canvasMid: '#090d14',
    canvasDeep: '#05080d',
    surface: 'rgba(16, 22, 33, 0.84)',
    surfaceSolid: '#121925',
    surfaceElevated: '#192232',
    borderHairline: 'rgba(210, 226, 255, 0.09)',
    borderStrong: 'rgba(210, 226, 255, 0.2)',
    ink: '#eef2f9',
    inkMuted: '#99a8c0',
    accent: '#82b0f2',
    accentBright: '#a8caf8',
    accentHover: '#c4ddfc',
    accentSoft: 'rgba(130, 176, 242, 0.14)',
    brassTop: '#a8caf8',
    brassMid: '#6b9be0',
    brassBottom: '#3e6db3',
    paperEdge: '#dce3ee',
    paperEdgeLine: '#96a5bc',
  },
};

const CEDAR_PALETTE: BookThemePalette = {
  nameAr: 'أخضر الأرز',
  swatchHex: '#1e664b',
  light: {
    canvas: '#f2f6f4',
    canvasMid: '#e6eee9',
    canvasDeep: '#d9e5de',
    surface: 'rgba(255, 255, 255, 0.88)',
    surfaceSolid: '#ffffff',
    surfaceElevated: '#f6faf8',
    borderHairline: 'rgba(16, 38, 28, 0.09)',
    borderStrong: 'rgba(16, 38, 28, 0.19)',
    ink: '#121f19',
    inkMuted: '#4c6257',
    accent: '#1a5a42',
    accentBright: '#2c8262',
    accentHover: '#124230',
    accentSoft: 'rgba(26, 90, 66, 0.09)',
    brassTop: '#4ea382',
    brassMid: '#247355',
    brassBottom: '#164d38',
    paperEdge: '#f4f8f6',
    paperEdgeLine: '#c5d6cc',
  },
  dark: {
    canvas: '#0c1411',
    canvasMid: '#080e0c',
    canvasDeep: '#040806',
    surface: 'rgba(14, 24, 20, 0.84)',
    surfaceSolid: '#101b17',
    surfaceElevated: '#17251f',
    borderHairline: 'rgba(205, 240, 224, 0.09)',
    borderStrong: 'rgba(205, 240, 224, 0.19)',
    ink: '#ecf5f0',
    inkMuted: '#94ada1',
    accent: '#75cba6',
    accentBright: '#9be0c2',
    accentHover: '#b8ecd5',
    accentSoft: 'rgba(117, 203, 166, 0.14)',
    brassTop: '#9be0c2',
    brassMid: '#58b38c',
    brassBottom: '#2d7a5a',
    paperEdge: '#d9e5de',
    paperEdgeLine: '#90a89b',
  },
};

export const THEME_PALETTES: Record<BookThemeKey, BookThemePalette> = {
  brass: LIBRARY_HOME_PALETTE,
  lapis: LAPIS_PALETTE,
  cedar: CEDAR_PALETTE,
};

export const THEME_COVER_VISUALS: Record<
  BookThemeKey,
  LibraryBookEntry['coverVisual']
> = {
  brass: {
    bgLight: '#f8f5ee',
    bgDark: '#1b1d21',
    foilTop: '#d4a96a',
    foilBottom: '#7d5421',
    motif: 'brass-lines',
  },
  lapis: {
    bgLight: '#173664',
    bgDark: '#0f2240',
    foilTop: '#a8caf8',
    foilBottom: '#5d8ed4',
    motif: 'lapis-arch',
  },
  cedar: {
    bgLight: '#174d38',
    bgDark: '#0e2d21',
    foilTop: '#9be0c2',
    foilBottom: '#4ea382',
    motif: 'cedar-grid',
  },
};

export const LIBRARY_BOOKS: LibraryBookEntry[] = [
  {
    id: DEFAULT_BOOK_ID,
    slug: 'the-impact-remains',
    status: 'available',
    orderNumber: '01',
    title: BOOK_METADATA.title,
    subtitle: BOOK_METADATA.subtitle,
    author: BOOK_METADATA.author,
    authorShort: BOOK_METADATA.authorShort,
    edition: BOOK_METADATA.edition,
    city: BOOK_METADATA.city,
    year: BOOK_METADATA.year,
    depositNumber: BOOK_METADATA.depositNumber,
    isbn: BOOK_METADATA.isbn,
    isbnBarcodeUrl: assetUrl('/isbn-barcode.png'),
    pdfDownloadUrl: PDF_DOWNLOAD_URL,
    pdfFilename: 'يبقى-الأثر-خالد-محمد-البلاهدي.pdf',
    category: 'سيرة ومذكرات صحفية',
    summary: BOOK_METADATA.summary,
    totalPages: TOTAL_PAGES,
    printedPagesCount: BOOK_METADATA.printedPagesCount,
    coverThumbUrl: getPageThumbUrl(1),
    wordmarkDarkUrl: assetUrl('/book-title-dark.png'),
    wordmarkLightUrl: assetUrl('/book-title-light.png'),
    tableOfContents: TABLE_OF_CONTENTS,
    getPageImageUrl,
    getPageThumbUrl,
    getPrintedPageLabel,
    getChapterForPage,
    estimateRemainingReadingMinutes,
    palette: LIBRARY_HOME_PALETTE,
    source: 'builtin',
    featuredOnHome: true,
    offlineEnabled: true,
    sortOrder: 1,
    cmsStatus: 'published',
    coverVisual: {
      bgLight: '#f8f5ee',
      bgDark: '#1b1d21',
      foilTop: '#d4a96a',
      foilBottom: '#7d5421',
      motif: 'brass-lines',
    },
  },
  {
    id: 'upcoming-lapis',
    slug: 'edition-two',
    status: 'coming-soon',
    cmsStatus: 'coming-soon',
    source: 'builtin',
    sortOrder: 2,
    orderNumber: '02',
    title: 'الإصدار الثاني',
    subtitle: 'إصدار قادم — قيد الإعداد',
    author: BOOK_METADATA.author,
    edition: 'إصدار قادم',
    city: 'قريباً',
    year: '2027',
    category: 'إصدار قادم',
    summary:
      'إصدار قادم من سلسلة مؤلفات خالد بن محمد البلاهدي، سيتاح للقراءة هنا فور صدوره.',
    palette: LAPIS_PALETTE,
    coverVisual: {
      bgLight: '#173664',
      bgDark: '#0f2240',
      foilTop: '#a8caf8',
      foilBottom: '#5d8ed4',
      motif: 'lapis-arch',
    },
  },
  {
    id: 'upcoming-cedar',
    slug: 'edition-three',
    status: 'coming-soon',
    cmsStatus: 'coming-soon',
    source: 'builtin',
    sortOrder: 3,
    orderNumber: '03',
    title: 'الإصدار الثالث',
    subtitle: 'إصدار قادم — قيد الإعداد',
    author: BOOK_METADATA.author,
    edition: 'إصدار قادم',
    city: 'قريباً',
    year: '2027',
    category: 'إصدار قادم',
    summary:
      'إصدار قادم من سلسلة مؤلفات خالد بن محمد البلاهدي، سيتاح للقراءة هنا فور صدوره.',
    palette: CEDAR_PALETTE,
    coverVisual: {
      bgLight: '#174d38',
      bgDark: '#0e2d21',
      foilTop: '#9be0c2',
      foilBottom: '#4ea382',
      motif: 'cedar-grid',
    },
  },
];

export function convertCmsBookToLibraryEntry(
  record: CmsBookRecord,
  pages: CmsBookPageRecord[] = [],
  chapters: CmsChapterRecord[] = []
): LibraryBookEntry {
  const builtin = LIBRARY_BOOKS.find((b) => b.id === record.id);
  const themeKey: BookThemeKey =
    record.themeKey === 'lapis' || record.themeKey === 'cedar' ? record.themeKey : 'brass';

  const sortedPages = [...pages].sort((a, b) => a.pageNumber - b.pageNumber);
  const pageMap = new Map<number, CmsBookPageRecord>();
  sortedPages.forEach((p) => pageMap.set(p.pageNumber, p));

  const effectiveTotalPages =
    sortedPages.length > 0
      ? Math.max(sortedPages[sortedPages.length - 1].pageNumber, sortedPages.length)
      : record.totalPages > 0
      ? record.totalPages
      : builtin?.totalPages ?? 0;

  const toc: ChapterEntry[] =
    chapters.length > 0
      ? [...chapters]
          .sort((a, b) => a.orderIndex - b.orderIndex || a.pdfPage - b.pdfPage)
          .map((ch) => ({
            id: ch.id,
            title: ch.title,
            pdfPage: ch.pdfPage,
            printedPage: ch.printedPage > 0 ? ch.printedPage : null,
            section: ch.section,
          }))
      : builtin?.tableOfContents ?? [];

  const privatePdfPath =
    record.pdfStoragePath || extractSupabaseStoragePathFromUrl(record.pdfUrl || '');
  const coverUrl = record.coverUrl || sortedPages[0]?.imageUrl || '';
  const coverThumbUrl =
    record.coverThumbUrl ||
    sortedPages[0]?.thumbUrl ||
    coverUrl ||
    builtin?.coverThumbUrl ||
    '';

  const resolvePageImage =
    sortedPages.length > 0
      ? (pdfPage: number) => {
          const clamped = Math.max(1, Math.min(effectiveTotalPages || 1, Math.round(pdfPage)));
          const found = pageMap.get(clamped);
          if (found?.imageUrl) return found.imageUrl;
          if (clamped === 1 && coverUrl) return coverUrl;
          return builtin?.getPageImageUrl?.(clamped) ?? '';
        }
      : builtin?.getPageImageUrl;

  const resolvePageThumb =
    sortedPages.length > 0
      ? (pdfPage: number) => {
          const clamped = Math.max(1, Math.min(effectiveTotalPages || 1, Math.round(pdfPage)));
          const found = pageMap.get(clamped);
          if (found?.thumbUrl) return found.thumbUrl;
          if (found?.imageUrl) return found.imageUrl;
          if (clamped === 1 && coverThumbUrl) return coverThumbUrl;
          return builtin?.getPageThumbUrl?.(clamped) ?? '';
        }
      : builtin?.getPageThumbUrl;

  const resolveChapter =
    toc.length > 0
      ? (pdfPage: number): ChapterEntry => {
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
      : builtin?.getChapterForPage;

  const resolvePrintedLabel =
    record.id === DEFAULT_BOOK_ID && builtin?.getPrintedPageLabel && sortedPages.length === 0
      ? builtin.getPrintedPageLabel
      : (pdfPage: number) => {
          const total = Math.max(1, effectiveTotalPages || 1);
          const safe = Math.max(1, Math.min(total, Math.round(pdfPage)));
          if (safe === 1) return 'الغلاف الأمامي';
          if (safe === total && total > 1) return 'الغلاف الخلفي';
          return `صفحة ${safe}`;
        };

  const resolveRemainingMinutes = (pdfPage: number) => {
    const total = Math.max(1, effectiveTotalPages || 1);
    const remaining = Math.max(0, total - Math.max(1, Math.round(pdfPage)));
    return Math.round(remaining * 1.15);
  };

  return {
    id: record.id,
    slug: record.slug || record.id,
    status: record.status === 'published' ? 'available' : 'coming-soon',
    cmsStatus: record.status,
    source: 'cloud',
    orderNumber: record.orderNumber || builtin?.orderNumber || '01',
    sortOrder: record.sortOrder,
    featuredOnHome: record.featuredOnHome,
    offlineEnabled: record.offlineEnabled,
    showPdfDownload: record.showPdfDownload !== false,
    showShareQr: record.showShareQr !== false,
    isPaid: Boolean(record.isPaid),
    price: record.isPaid ? Math.max(0, Number(record.price) || 0) : 0,
    currency: String(record.currency || 'SAR').trim().toUpperCase().slice(0, 12) || 'SAR',
    whatsappNumber: record.whatsappNumber || '',
    badgeNewEnabled: Boolean(record.badgeNewEnabled),
    badgeNewUntilMs:
      typeof record.badgeNewUntilMs === 'number' && Number.isFinite(record.badgeNewUntilMs)
        ? record.badgeNewUntilMs
        : 0,
    promoEnabled: Boolean(record.promoEnabled),
    promoLabel: record.promoLabel || '',
    promoPrice:
      typeof record.promoPrice === 'number' && Number.isFinite(record.promoPrice)
        ? record.promoPrice
        : 0,
    promoStartsAtMs:
      typeof record.promoStartsAtMs === 'number' && Number.isFinite(record.promoStartsAtMs)
        ? record.promoStartsAtMs
        : 0,
    promoEndsAtMs:
      typeof record.promoEndsAtMs === 'number' && Number.isFinite(record.promoEndsAtMs)
        ? record.promoEndsAtMs
        : 0,
    title: record.title,
    subtitle: record.subtitle,
    author: record.author,
    authorShort: builtin?.authorShort ?? record.author,
    publisher: record.publisher,
    keywords: record.keywords,
    language: record.language || 'ar',
    edition: record.edition,
    city: record.city,
    year: record.year,
    depositNumber: record.depositNumber || undefined,
    isbn: record.isbn || undefined,
    isbnBarcodeUrl: record.isbnBarcodeUrl || builtin?.isbnBarcodeUrl,
    pdfDownloadUrl: privatePdfPath
      ? undefined
      : record.pdfUrl || builtin?.pdfDownloadUrl || undefined,
    pdfStoragePath: privatePdfPath || undefined,
    pdfFilename: record.pdfFilename || builtin?.pdfFilename || `${record.slug || record.id}.pdf`,
    category: record.category || 'عام',
    summary: record.summary,
    totalPages: effectiveTotalPages || undefined,
    printedPagesCount: record.printedPagesCount || effectiveTotalPages || undefined,
    coverThumbUrl: coverThumbUrl || undefined,
    coverStoragePath: record.coverStoragePath || undefined,
    coverThumbStoragePath: record.coverThumbStoragePath || record.coverStoragePath || undefined,
    wordmarkDarkUrl: record.wordmarkDarkUrl || builtin?.wordmarkDarkUrl || undefined,
    wordmarkLightUrl: record.wordmarkLightUrl || builtin?.wordmarkLightUrl || undefined,
    tableOfContents: toc.length > 0 ? toc : undefined,
    getPageImageUrl: resolvePageImage,
    getPageThumbUrl: resolvePageThumb,
    getPrintedPageLabel: resolvePrintedLabel,
    getChapterForPage: resolveChapter,
    estimateRemainingReadingMinutes: resolveRemainingMinutes,
    customColor: isValidHexColor(record.customColor) ? record.customColor!.toLowerCase() : undefined,
    palette: isValidHexColor(record.customColor)
      ? buildPaletteFromHex(record.customColor!)
      : THEME_PALETTES[themeKey],
    coverVisual: isValidHexColor(record.customColor)
      ? buildCoverVisualFromHex(record.customColor!, THEME_COVER_VISUALS[themeKey].motif)
      : THEME_COVER_VISUALS[themeKey],
  };
}

/**
 * Merges Firestore catalog books cleanly over built-in fallback books.
 * - Preserves «يبقى الأثر» immediately even offline or before Firestore is seeded.
 * - Hides built-in books if an admin explicitly marks them draft/archived in Firestore.
 * - Public shelf only receives `published` and `coming-soon` entries.
 */
export function mergeCatalogBooks(cloudEntries: LibraryBookEntry[]): LibraryBookEntry[] {
  const byId = new Map<string, LibraryBookEntry>();
  LIBRARY_BOOKS.forEach((b) => byId.set(b.id, b));

  for (const entry of cloudEntries) {
    if (entry.cmsStatus === 'archived' || entry.cmsStatus === 'draft') {
      byId.delete(entry.id);
      continue;
    }
    byId.set(entry.id, entry);
  }

  return Array.from(byId.values()).sort((a, b) => {
    const orderA = a.sortOrder ?? (parseInt(a.orderNumber, 10) || 999);
    const orderB = b.sortOrder ?? (parseInt(b.orderNumber, 10) || 999);
    if (orderA !== orderB) return orderA - orderB;
    return a.orderNumber.localeCompare(b.orderNumber, undefined, { numeric: true });
  });
}

let runtimeCatalogBooks: LibraryBookEntry[] = [];
const runtimePreviewBooks = new Map<string, LibraryBookEntry>();

export function setRuntimeCatalogBooks(books: LibraryBookEntry[]): void {
  runtimeCatalogBooks = books;
}

export function registerPreviewBook(book: LibraryBookEntry | null): void {
  if (!book) {
    runtimePreviewBooks.clear();
    return;
  }
  runtimePreviewBooks.set(book.id, book);
}

export function getBookById(
  bookId: string | null | undefined,
  catalogBooks: LibraryBookEntry[] = runtimeCatalogBooks.length > 0
    ? runtimeCatalogBooks
    : LIBRARY_BOOKS
): LibraryBookEntry | null {
  if (!bookId) return null;
  const preview = runtimePreviewBooks.get(bookId);
  if (preview) return preview;
  return (
    catalogBooks.find((b) => b.id === bookId || b.slug === bookId) ??
    runtimeCatalogBooks.find((b) => b.id === bookId || b.slug === bookId) ??
    LIBRARY_BOOKS.find((b) => b.id === bookId || b.slug === bookId) ??
    null
  );
}
