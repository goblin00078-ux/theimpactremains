import type { ChapterEntry, SpreadState } from '../types';
import { assetUrl } from '../lib/assetUrl';

export const TOTAL_PAGES = 90;
export const TOTAL_SPREADS = 46; // 0: cover [1], 1..44: [2,3]..[88,89], 45: back [90]
export const PAGE_ASPECT_RATIO = 1043.04 / 1451.52; // ~0.7186 from PDF MediaBox
export const PDF_DOWNLOAD_URL = assetUrl('/aistudio/01-01_combined_68644e23.pdf');

export const BOOK_METADATA = {
  title: 'يبقى الأثر',
  subtitle: 'حياتي في عالم الصحافة',
  author: 'خالد بن محمد البلاهدي',
  authorShort: 'خالد بن محمد البلاهدي',
  edition: 'الطبعة الأولى',
  city: 'الخبر',
  year: '1448 هـ',
  depositNumber: '1448/5511',
  isbn: '978-603-06-9645-1',
  printedPagesCount: 80,
  totalPdfPages: TOTAL_PAGES,
  summary:
    'رحلة امتدت لعقود في دروب الصحافة، بين الخبر والحقيقة وواقع الحاضر وآفاق المستقبل. يروي فيها المؤلف جانباً من تجربته المهنية والإنسانية، ومواقف صنعت وعيه وقناعاته.',
} as const;

export function getPageImageUrl(pdfPage: number): string {
  const clamped = Math.max(1, Math.min(TOTAL_PAGES, Math.round(pdfPage)));
  return assetUrl(`/book-pages/page-${String(clamped).padStart(2, '0')}.webp`);
}

export function getPageThumbUrl(pdfPage: number): string {
  const clamped = Math.max(1, Math.min(TOTAL_PAGES, Math.round(pdfPage)));
  return assetUrl(`/book-thumbs/thumb-${String(clamped).padStart(2, '0')}.jpg`);
}

export function estimateRemainingReadingMinutes(currentPdfPage: number): number {
  const lastContentPage = 85;
  const firstContentPage = 6;
  if (currentPdfPage >= lastContentPage) return 0;
  const start = Math.max(firstContentPage, currentPdfPage);
  const remaining = lastContentPage - start;
  return Math.max(1, Math.round(remaining * 1.1));
}

/**
 * Exact printed book page number (matches footer numbers inside PDF pages 6..85).
 */
export function getPrintedPageLabel(pdfPage: number): string {
  if (pdfPage === 1) return 'الغلاف';
  if (pdfPage === 2) return 'داخل الغلاف';
  if (pdfPage === 3) return 'الفهرسة';
  if (pdfPage === 4) return 'الحقوق';
  if (pdfPage === 5) return 'البسملة';
  if (pdfPage >= 6 && pdfPage <= 85) return String(pdfPage - 5);
  if (pdfPage === 86) return 'الخاتمة';
  if (pdfPage === 87) return 'كلمة أخيرة';
  if (pdfPage === 88) return 'عن المؤلف';
  if (pdfPage === 89) return 'داخل الغلاف الخلفي';
  return 'الغلاف الخلفي';
}

/**
 * Build deterministic RTL physical book spreads:
 *   index 0  : Front cover alone (PDF 1)
 *   index 1  : Right = PDF 2, Left = PDF 3
 *   index 2  : Right = PDF 4, Left = PDF 5
 *   ...
 *   index 44 : Right = PDF 88, Left = PDF 89
 *   index 45 : Back cover alone (PDF 90)
 */
export function getSpreadState(spreadIndex: number): SpreadState {
  const clamped = Math.max(0, Math.min(TOTAL_SPREADS - 1, spreadIndex));
  if (clamped === 0) {
    return {
      index: 0,
      rightPage: 1,
      leftPage: null,
      isCoverFront: true,
      isCoverBack: false,
    };
  }
  if (clamped === TOTAL_SPREADS - 1) {
    return {
      index: TOTAL_SPREADS - 1,
      rightPage: null,
      leftPage: TOTAL_PAGES,
      isCoverFront: false,
      isCoverBack: true,
    };
  }
  const rightPage = clamped * 2;
  const leftPage = clamped * 2 + 1;
  return {
    index: clamped,
    rightPage,
    leftPage,
    isCoverFront: false,
    isCoverBack: false,
  };
}

export function getSpreadIndexForPage(pdfPage: number): number {
  const clamped = Math.max(1, Math.min(TOTAL_PAGES, Math.round(pdfPage)));
  if (clamped === 1) return 0;
  if (clamped >= TOTAL_PAGES) return TOTAL_SPREADS - 1;
  return Math.floor(clamped / 2);
}

/**
 * Complete Table of Contents verified verbatim from PDF page 8 (printed page 3).
 */
export const TABLE_OF_CONTENTS: ChapterEntry[] = [
  { id: 'cover', title: 'الغلاف الأمامي', pdfPage: 1, printedPage: null, section: 'front' },
  { id: 'cataloging', title: 'بيانات الفهرسة والنشر', pdfPage: 3, printedPage: null, section: 'front' },
  { id: 'copyright', title: 'حقوق النشر', pdfPage: 4, printedPage: null, section: 'front' },
  { id: 'dedication', title: 'إهداء', pdfPage: 6, printedPage: 1, section: 'front' },
  { id: 'thanks', title: 'شكر خاص', pdfPage: 7, printedPage: 2, section: 'front' },
  { id: 'toc', title: 'الفهرس', pdfPage: 8, printedPage: 3, section: 'front' },
  { id: 'intro', title: 'مقدمة', pdfPage: 9, printedPage: 4, section: 'chapter' },
  { id: 'loyalty', title: 'بصمة وفاء', pdfPage: 11, printedPage: 6, section: 'chapter' },
  { id: 'family', title: 'حياتي الأسرية', pdfPage: 17, printedPage: 12, section: 'chapter' },
  { id: 'study-to-press', title: 'من الدراسة لبدايات الصحافة', pdfPage: 22, printedPage: 17, section: 'chapter' },
  { id: 'beginning', title: 'البداية في الصحافة', pdfPage: 26, printedPage: 21, section: 'chapter' },
  { id: 'passion', title: 'الشغف يتغلب على الماديات', pdfPage: 28, printedPage: 23, section: 'chapter' },
  { id: 'craft', title: 'صنعة الإنسانية السامية', pdfPage: 31, printedPage: 26, section: 'chapter' },
  { id: 'service', title: 'خدمة الوطن شرف عظيم', pdfPage: 32, printedPage: 27, section: 'chapter' },
  { id: 'summit', title: 'همة حتى القمة', pdfPage: 39, printedPage: 34, section: 'chapter' },
  { id: 'mind-before-pocket', title: 'عقلك قبل جيبك', pdfPage: 43, printedPage: 38, section: 'chapter' },
  { id: 'sharing', title: 'مشاركة الخبرات', pdfPage: 46, printedPage: 41, section: 'chapter' },
  { id: 'edu-anecdotes', title: 'طرائف التعليم', pdfPage: 49, printedPage: 44, section: 'chapter' },
  { id: 'retirement', title: 'حفل تقاعد تحوّل مأتماً', pdfPage: 50, printedPage: 45, section: 'chapter' },
  { id: 'soul-saved', title: 'روح نجت وروح لم تجد السكينة', pdfPage: 53, printedPage: 48, section: 'chapter' },
  { id: 'orphans', title: 'مسن يكفل الأيتام هدية لزوجته', pdfPage: 59, printedPage: 54, section: 'chapter' },
  { id: 'finish-line', title: 'العودة من خط النهاية', pdfPage: 64, printedPage: 59, section: 'chapter' },
  { id: 'longing', title: 'شوق من القلب لأحن قلب', pdfPage: 67, printedPage: 62, section: 'chapter' },
  { id: 'security', title: 'الأمن ليس سبقاً صحفياً', pdfPage: 74, printedPage: 69, section: 'chapter' },
  { id: 'physics', title: 'النجاح في الفيزياء أو الانتحار', pdfPage: 76, printedPage: 71, section: 'chapter' },
  { id: 'heirs', title: 'أولاد الضرة ضمن ورثة الزوجة الثانية', pdfPage: 78, printedPage: 73, section: 'chapter' },
  { id: 'integrity-reward', title: 'مكافأة الأمانة 50 ألف ريال', pdfPage: 80, printedPage: 75, section: 'chapter' },
  { id: 'plea', title: 'مخالف يتوسل لنشر معاناته', pdfPage: 81, printedPage: 76, section: 'chapter' },
  { id: 'fake-id', title: 'سعودية يتزوجها وافد بهوية مزورة', pdfPage: 84, printedPage: 79, section: 'chapter' },
  { id: 'closing-word', title: 'كلمة أخيرة', pdfPage: 87, printedPage: null, section: 'back' },
  { id: 'about-author', title: 'عن المؤلف', pdfPage: 88, printedPage: null, section: 'back' },
  { id: 'back-cover', title: 'الغلاف الخلفي', pdfPage: 90, printedPage: null, section: 'back' },
];

export function getChapterForPage(pdfPage: number): ChapterEntry {
  let current = TABLE_OF_CONTENTS[0];
  for (const entry of TABLE_OF_CONTENTS) {
    if (entry.pdfPage <= pdfPage) {
      current = entry;
    } else {
      break;
    }
  }
  return current;
}

export function getAdjacentChapters(pdfPage: number): {
  prev: ChapterEntry | null;
  next: ChapterEntry | null;
  current: ChapterEntry;
} {
  let idx = 0;
  for (let i = 0; i < TABLE_OF_CONTENTS.length; i++) {
    if (TABLE_OF_CONTENTS[i].pdfPage <= pdfPage) {
      idx = i;
    } else {
      break;
    }
  }
  const current = TABLE_OF_CONTENTS[idx];
  const prev =
    pdfPage > current.pdfPage
      ? current
      : idx > 0
      ? TABLE_OF_CONTENTS[idx - 1]
      : null;
  const next = idx < TABLE_OF_CONTENTS.length - 1 ? TABLE_OF_CONTENTS[idx + 1] : null;
  return { prev, next, current };
}
