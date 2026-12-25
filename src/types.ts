export type ViewMode = 'auto' | 'single' | 'spread';
export type ThemeMode = 'light' | 'dark';

export interface ChapterEntry {
  id: string;
  title: string;
  pdfPage: number;
  printedPage: number | null;
  section: 'front' | 'chapter' | 'back';
}

export interface BookmarkItem {
  id: string;
  pageNumber: number;
  label: string;
  note: string;
  updatedAtMs: number;
}

export interface ReaderPreferences {
  viewMode: ViewMode;
  theme: ThemeMode;
  soundEnabled: boolean;
  watermarkEnabled?: boolean;
}

export interface SpreadState {
  index: number; // 0 = front cover, 1..44 = interior spreads, 45 = back cover
  rightPage: number | null; // read first in RTL
  leftPage: number | null; // read second in RTL
  isCoverFront: boolean;
  isCoverBack: boolean;
}

export interface BookThemeTokens {
  canvas: string;
  canvasMid: string;
  canvasDeep: string;
  surface: string;
  surfaceSolid: string;
  surfaceElevated: string;
  borderHairline: string;
  borderStrong: string;
  ink: string;
  inkMuted: string;
  accent: string;
  accentBright: string;
  accentHover: string;
  accentSoft: string;
  brassTop: string;
  brassMid: string;
  brassBottom: string;
  paperEdge: string;
  paperEdgeLine: string;
  btnTextLight?: string;
}

export interface BookThemePalette {
  nameAr: string;
  swatchHex: string;
  light: BookThemeTokens;
  dark: BookThemeTokens;
}

export interface LibraryBookEntry {
  id: string;
  slug: string;
  status: 'available' | 'coming-soon';
  orderNumber: string;
  title: string;
  subtitle: string;
  author: string;
  authorShort?: string;
  edition: string;
  city: string;
  year: string;
  depositNumber?: string;
  isbn?: string;
  isbnBarcodeUrl?: string;
  pdfDownloadUrl?: string;
  pdfFilename?: string;
  category: string;
  summary: string;
  totalPages?: number;
  printedPagesCount?: number;
  coverThumbUrl?: string;
  wordmarkDarkUrl?: string;
  wordmarkLightUrl?: string;
  tableOfContents?: ChapterEntry[];
  getPageImageUrl?: (pdfPage: number) => string;
  getPageThumbUrl?: (pdfPage: number) => string;
  getPrintedPageLabel?: (pdfPage: number) => string;
  getChapterForPage?: (pdfPage: number) => ChapterEntry;
  estimateRemainingReadingMinutes?: (pdfPage: number) => number;
  palette: BookThemePalette;
  /** Preview-only backdrop tint for coming-soon typographic covers */
  coverVisual: {
    bgLight: string;
    bgDark: string;
    foilTop: string;
    foilBottom: string;
    motif: 'brass-lines' | 'lapis-arch' | 'cedar-grid';
  };
}

