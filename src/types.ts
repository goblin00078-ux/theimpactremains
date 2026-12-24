export type ViewMode = 'auto' | 'single' | 'spread';
export type ThemeMode = 'light' | 'sepia' | 'dark';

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
}

export interface SpreadState {
  index: number; // 0 = front cover, 1..44 = interior spreads, 45 = back cover
  rightPage: number | null; // read first in RTL
  leftPage: number | null; // read second in RTL
  isCoverFront: boolean;
  isCoverBack: boolean;
}
