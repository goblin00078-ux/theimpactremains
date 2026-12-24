import { useState, useMemo, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X, Search, Clock } from 'lucide-react';
import {
  TABLE_OF_CONTENTS,
  TOTAL_PAGES,
  getChapterForPage,
  estimateRemainingReadingMinutes,
  BOOK_METADATA,
} from '../data/bookData';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { cn } from '../lib/cn';

interface TableOfContentsDrawerProps {
  open: boolean;
  currentPage: number;
  onClose: () => void;
  onSelectPage: (pdfPage: number) => void;
}

export function TableOfContentsDrawer({
  open,
  currentPage,
  onClose,
  onSelectPage,
}: TableOfContentsDrawerProps) {
  const [query, setQuery] = useState('');
  const drawerRef = useRef<HTMLElement>(null);
  useFocusTrap(drawerRef, open);

  const activeChapter = getChapterForPage(currentPage);
  const progressPercent = Math.round(((currentPage - 1) / Math.max(1, TOTAL_PAGES - 1)) * 100);
  const remainingMinutes = estimateRemainingReadingMinutes(currentPage);

  const filtered = useMemo(() => {
    const q = query.trim();
    if (!q) return TABLE_OF_CONTENTS;
    return TABLE_OF_CONTENTS.filter(
      (entry) =>
        entry.title.includes(q) ||
        String(entry.pdfPage) === q ||
        (entry.printedPage !== null && String(entry.printedPage) === q)
    );
  }, [query]);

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
                  {BOOK_METADATA.title} · {BOOK_METADATA.authorShort}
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
