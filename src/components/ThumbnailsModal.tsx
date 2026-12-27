import { useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X, Bookmark, FileText, ShieldCheck } from 'lucide-react';
import { PAGE_ASPECT_RATIO } from '../data/bookData';
import { DEFAULT_BOOK_ID, getBookById } from '../data/library';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { cn } from '../lib/cn';
import type { LibraryBookEntry } from '../types';

interface ThumbnailsModalProps {
  open: boolean;
  bookId?: string;
  book?: LibraryBookEntry | null;
  currentPage: number;
  bookmarkedPages: Set<number>;
  isScreenShielded?: boolean;
  onClose: () => void;
  onSelectPage: (page: number) => void;
}

export function ThumbnailsModal({
  open,
  bookId = DEFAULT_BOOK_ID,
  book: bookProp,
  currentPage,
  bookmarkedPages,
  isScreenShielded = false,
  onClose,
  onSelectPage,
}: ThumbnailsModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, open);
  const book = bookProp ?? getBookById(bookId) ?? getBookById(DEFAULT_BOOK_ID);
  const totalPages = book?.totalPages ?? 0;
  const allPages = Array.from({ length: totalPages }, (_, i) => i + 1);
  const getThumb = (p: number) => book?.getPageThumbUrl?.(p) ?? '';
  const getLabel = (p: number) => book?.getPrintedPageLabel?.(p) ?? String(p);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="thumbs-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/62 px-[max(0.75rem,var(--safe-x))] py-3 backdrop-blur-md sm:px-[max(1.5rem,var(--safe-x))] sm:py-6"
          onClick={onClose}
        >
          <motion.div
            ref={dialogRef}
            key="thumbs-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="معرض صفحات الكتاب"
            initial={{ opacity: 0, scale: 0.96, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 10 }}
            transition={{ type: 'spring', stiffness: 360, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
            className="luxury-panel flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl text-[var(--ink)]"
          >
            <div className="brass-hairline-top h-[1.5px] w-full shrink-0" />
            <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-5 py-4">
              <div>
                <h2 className="font-display text-2xl font-bold leading-snug">معرض الصفحات</h2>
                <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                  جميع صفحات الكتاب ({totalPages} صفحة) — اضغط على أي صفحة للانتقال المباشر
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="إغلاق معرض الصفحات"
                className="flex h-9 w-9 items-center justify-center rounded-xl text-[var(--ink-muted)] transition-colors hover:bg-[var(--accent-soft)] hover:text-[var(--ink)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {isScreenShielded ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-16 text-center">
                <ShieldCheck className="h-9 w-9 text-[var(--accent)]" />
                <p className="text-sm font-bold text-[var(--ink)]">صفحات الكتاب محمية</p>
                <p className="max-w-xs text-xs leading-relaxed text-[var(--ink-muted)]">
                  تم إخفاء معاينة الصفحات مؤقتاً لحماية حقوق النشر عند مغادرة النافذة أو محاولة تصوير الشاشة.
                </p>
              </div>
            ) : (
            <div className="quiet-scroll grid flex-1 grid-cols-3 gap-3 overflow-y-auto p-4 sm:grid-cols-4 sm:gap-4 md:grid-cols-6 lg:grid-cols-7">
              {allPages.map((page) => {
                const isCurrent = page === currentPage;
                const isMarked = bookmarkedPages.has(page);
                const printedLabel = getLabel(page);
                return (
                  <button
                    key={page}
                    type="button"
                    onClick={() => {
                      onSelectPage(page);
                      onClose();
                    }}
                    className={cn(
                      'group flex flex-col items-center gap-1.5 rounded-xl p-1.5 transition-all duration-150',
                      isCurrent
                        ? 'bg-[var(--accent-soft)] ring-2 ring-[var(--accent)]'
                        : 'hover:bg-[var(--accent-soft)]/55'
                    )}
                  >
                    <div
                      data-protected-media="true"
                      className="relative w-full select-none overflow-hidden rounded-md border border-[var(--border-hairline)] bg-[var(--canvas-mid)] shadow-xs transition-all duration-200 group-hover:-translate-y-1 group-hover:shadow-lg"
                      style={{ aspectRatio: String(PAGE_ASPECT_RATIO) }}
                    >
                      {getThumb(page) ? (
                        <img
                          src={getThumb(page)}
                          alt={`معاينة صفحة ${page}`}
                          loading="lazy"
                          decoding="async"
                          draggable={false}
                          referrerPolicy="no-referrer"
                          className="pointer-events-none h-full w-full select-none object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-[var(--ink-muted)]">
                          <FileText className="h-5 w-5 opacity-60" />
                          <span className="font-mono-num text-[10px]">ص {page}</span>
                        </div>
                      )}
                      {isMarked && (
                        <span
                          aria-label="صفحة محفوظة"
                          className="absolute top-1 left-1 flex h-5 w-5 items-center justify-center rounded-full bg-[var(--accent)] text-white shadow dark:text-[#161009]"
                        >
                          <Bookmark className="h-3 w-3 fill-current" />
                        </span>
                      )}
                    </div>
                    <span
                      className={cn(
                        'font-mono-num text-[11px] leading-none',
                        isCurrent ? 'font-bold text-[var(--accent)]' : 'text-[var(--ink-muted)]'
                      )}
                    >
                      {page}
                      {/^\d+$/.test(printedLabel) ? ` · ص ${printedLabel}` : ''}
                    </span>
                  </button>
                );
              })}
            </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
