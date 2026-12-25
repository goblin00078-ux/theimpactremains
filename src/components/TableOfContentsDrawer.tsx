import { useState, useMemo, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X, Search, Clock, ChevronRight, ChevronLeft, SunMedium } from 'lucide-react';
import { DEFAULT_BOOK_ID, getBookById } from '../data/library';
import type { ChapterEntry, ThemeMode } from '../types';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { sanitizeSearchQuery } from '../lib/sanitize';
import { cn } from '../lib/cn';

interface TableOfContentsDrawerProps {
  open: boolean;
  bookId?: string;
  currentPage: number;
  theme: ThemeMode;
  nightDim: number;
  onNightDimChange: (value: number) => void;
  onClose: () => void;
  onSelectPage: (pdfPage: number) => void;
}

export function TableOfContentsDrawer({
  open,
  bookId = DEFAULT_BOOK_ID,
  currentPage,
  theme,
  nightDim,
  onNightDimChange,
  onClose,
  onSelectPage,
}: TableOfContentsDrawerProps) {
  const [query, setQuery] = useState('');
  const drawerRef = useRef<HTMLElement>(null);
  useFocusTrap(drawerRef, open);

  const book = getBookById(bookId) ?? getBookById(DEFAULT_BOOK_ID);
  const tocEntries: ChapterEntry[] = book?.tableOfContents ?? [];
  const totalPages = book?.totalPages ?? 1;
  const activeChapter =
    book?.getChapterForPage?.(currentPage) ??
    tocEntries[0] ?? {
      id: `page-${currentPage}`,
      title: `صفحة ${currentPage}`,
      pdfPage: currentPage,
      printedPage: null,
      section: 'chapter' as const,
    };
  const currentTocIdx = tocEntries.findIndex((c) => c.id === activeChapter.id);
  const prevChapter = currentTocIdx > 0 ? tocEntries[currentTocIdx - 1] : null;
  const nextChapter =
    currentTocIdx >= 0 && currentTocIdx < tocEntries.length - 1
      ? tocEntries[currentTocIdx + 1]
      : null;
  const progressPercent = Math.round(((currentPage - 1) / Math.max(1, totalPages - 1)) * 100);
  const remainingMinutes = book?.estimateRemainingReadingMinutes?.(currentPage) ?? 0;

  const filtered = useMemo(() => {
    const q = sanitizeSearchQuery(query);
    if (!q) return tocEntries;
    return tocEntries.filter(
      (entry) =>
        entry.title.toLowerCase().includes(q) ||
        String(entry.pdfPage) === q ||
        (entry.printedPage !== null && String(entry.printedPage) === q)
    );
  }, [query, tocEntries]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="toc-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-50 flex justify-start bg-black/45 backdrop-blur-sm"
          onClick={onClose}
        >
          <motion.aside
            ref={drawerRef}
            key="toc-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="فهرس الكتاب"
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', stiffness: 360, damping: 36 }}
            onClick={(e) => e.stopPropagation()}
            className="luxury-panel flex h-full w-[88vw] max-w-sm flex-col pr-[env(safe-area-inset-right)] text-[var(--ink)]"
          >
            <div className="brass-hairline-top h-[1.5px] w-full shrink-0" />
            <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-5 py-4">
              <div>
                <h2 className="font-display text-2xl font-bold leading-snug">الفهرس</h2>
                <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                  {book?.title ?? ''}
                  {book?.authorShort || book?.author ? ` · ${book?.authorShort || book?.author}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="إغلاق الفهرس"
                className="flex h-9 w-9 items-center justify-center rounded-xl text-[var(--ink-muted)] transition-colors hover:bg-[var(--accent-soft)] hover:text-[var(--ink)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Quiet reading stats bar */}
            <div className="border-b border-[var(--border-hairline)] bg-[var(--surface-elevated)]/65 px-5 py-2.5">
              <div className="flex items-center justify-between text-[11px] text-[var(--ink-muted)]">
                <span>
                  نسبة الإنجاز{' '}
                  <strong className="font-mono-num font-semibold text-[var(--accent)]">
                    {progressPercent}%
                  </strong>
                </span>
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3 w-3 text-[var(--accent)]/80" />
                  {remainingMinutes === 0
                    ? 'اكتملت القراءة'
                    : `يتبقى نحو ${remainingMinutes} د`}
                </span>
              </div>
              <div className="mt-1.5 h-[3px] w-full overflow-hidden rounded-full bg-[var(--border-hairline)]">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${progressPercent}%`,
                    marginRight: 0,
                    marginLeft: 'auto',
                    background: 'linear-gradient(to left, var(--brass-bottom), var(--brass-top))',
                  }}
                />
              </div>

              {/* Quick previous / next chapter navigation */}
              <div className="mt-2.5 grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={!prevChapter}
                  onClick={() => {
                    if (prevChapter) {
                      onSelectPage(prevChapter.pdfPage);
                      onClose();
                    }
                  }}
                  title={prevChapter ? `الفصل السابق: ${prevChapter.title}` : undefined}
                  className="flex items-center justify-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-solid)] px-2 py-1.5 text-[11px] font-medium text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-35"
                >
                  <ChevronRight className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">الفصل السابق</span>
                </button>
                <button
                  type="button"
                  disabled={!nextChapter}
                  onClick={() => {
                    if (nextChapter) {
                      onSelectPage(nextChapter.pdfPage);
                      onClose();
                    }
                  }}
                  title={nextChapter ? `الفصل التالي: ${nextChapter.title}` : undefined}
                  className="flex items-center justify-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-solid)] px-2 py-1.5 text-[11px] font-medium text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-35"
                >
                  <span className="truncate">الفصل التالي</span>
                  <ChevronLeft className="h-3.5 w-3.5 shrink-0" />
                </button>
              </div>

              {/* Calm night-mode page brightness dimmer */}
              {theme === 'dark' && (
                <div className="mt-2.5 flex items-center gap-2 border-t border-[var(--border-hairline)] pt-2">
                  <SunMedium className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                  <span className="shrink-0 text-[10.5px] text-[var(--ink-muted)]">سطوع الصفحات</span>
                  <input
                    id="night-dim-slider"
                    type="range"
                    min={0.55}
                    max={1}
                    step={0.05}
                    value={nightDim}
                    onChange={(e) => onNightDimChange(parseFloat(e.target.value))}
                    aria-label="سطوع الصفحات في الوضع الليلي"
                    className="book-slider h-1 flex-1 bg-[var(--border-strong)] rounded-full"
                  />
                  <span className="font-mono-num w-8 shrink-0 text-left text-[10.5px] text-[var(--ink-muted)]">
                    {Math.round(nightDim * 100)}%
                  </span>
                </div>
              )}
            </div>

            <div className="border-b border-[var(--border-hairline)] px-4 py-3">
              <div className="relative">
                <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ink-muted)]" />
                <input
                  id="toc-search-input"
                  name="tocSearch"
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="ابحث عن عنوان فصل أو رقم صفحة..."
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] py-2.5 pr-9 pl-3 text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)] transition-colors focus:border-[var(--accent)] focus:outline-none"
                />
              </div>
            </div>

            <div className="quiet-scroll flex-1 overflow-y-auto px-3 py-2">
              {filtered.length === 0 ? (
                <p className="px-3 py-10 text-center text-sm text-[var(--ink-muted)]">
                  لم يتم العثور على فصل مطابق للبحث.
                </p>
              ) : (
                <ul className="divide-y divide-[var(--border-hairline)]/60">
                  {filtered.map((entry, idx) => {
                    const isActive = entry.id === activeChapter.id;
                    return (
                      <li key={entry.id}>
                        <button
                          type="button"
                          onClick={() => {
                            onSelectPage(entry.pdfPage);
                            onClose();
                          }}
                          className={cn(
                            'group flex w-full items-center justify-between gap-3 rounded-xl px-3.5 py-3 text-right transition-colors',
                            isActive
                              ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                              : 'text-[var(--ink)] hover:bg-[var(--accent-soft)]/55'
                          )}
                        >
                          <div className="flex min-w-0 items-baseline gap-2.5">
                            <span className="font-mono-num shrink-0 text-[11px] text-[var(--ink-muted)]/75">
                              {String(idx + 1).padStart(2, '0')}
                            </span>
                            <span
                              className={cn(
                                'truncate text-sm leading-snug transition-transform duration-150 group-hover:-translate-x-0.5',
                                isActive ? 'font-bold' : 'font-medium'
                              )}
                            >
                              {entry.title}
                            </span>
                          </div>
                          <span className="font-mono-num shrink-0 text-xs text-[var(--ink-muted)]">
                            {entry.printedPage !== null ? `ص ${entry.printedPage}` : `${entry.pdfPage}`}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
