import { useState, useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X, Bookmark, Trash2, Cloud, Share2, Download } from 'lucide-react';
import type { BookmarkItem } from '../types';
import { DEFAULT_BOOK_ID, getBookById } from '../data/library';
import { FIELD_LIMITS } from '../lib/firebase';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { cn } from '../lib/cn';
import { QuoteCardModal } from './QuoteCardModal';

interface BookmarksDrawerProps {
  open: boolean;
  bookId?: string;
  currentPage: number;
  isSpread?: boolean;
  bookmarks: BookmarkItem[];
  isSignedIn: boolean;
  onClose: () => void;
  onSelectPage: (page: number) => void;
  onSaveBookmark: (pageNumber: number, label: string, note: string) => void;
  onDeleteBookmark: (pageNumber: number) => void;
  onSignIn: () => void;
}

export function BookmarksDrawer({
  open,
  bookId = DEFAULT_BOOK_ID,
  currentPage,
  isSpread = false,
  bookmarks,
  isSignedIn,
  onClose,
  onSelectPage,
  onSaveBookmark,
  onDeleteBookmark,
  onSignIn,
}: BookmarksDrawerProps) {
  const drawerRef = useRef<HTMLElement>(null);
  useFocusTrap(drawerRef, open);

  const book = getBookById(bookId) ?? getBookById(DEFAULT_BOOK_ID);
  const totalPages = book?.totalPages ?? 90;
  const bookTitle = book?.title ?? '';
  const bookAuthor = book?.author ?? '';
  const getPageLabel = (p: number) => book?.getPrintedPageLabel?.(p) ?? `صفحة ${p}`;
  const getChapterTitle = (p: number) => book?.getChapterForPage?.(p).title ?? `صفحة ${p}`;

  const hasTwoVisiblePages = isSpread && currentPage >= 2 && currentPage < totalPages;
  const rightSpreadPage = hasTwoVisiblePages
    ? currentPage % 2 === 0
      ? currentPage
      : currentPage - 1
    : currentPage;
  const leftSpreadPage = hasTwoVisiblePages ? rightSpreadPage + 1 : null;

  const [selectedPage, setSelectedPage] = useState<number>(currentPage);

  useEffect(() => {
    if (open) {
      setSelectedPage(hasTwoVisiblePages ? rightSpreadPage : currentPage);
    }
  }, [open, currentPage, hasTwoVisiblePages, rightSpreadPage]);

  const targetPage =
    hasTwoVisiblePages && (selectedPage === rightSpreadPage || selectedPage === leftSpreadPage)
      ? selectedPage
      : currentPage;

  const existingForTarget = bookmarks.find((b) => b.pageNumber === targetPage);
  const defaultLabel = getChapterTitle(targetPage);

  const [label, setLabel] = useState(existingForTarget?.label ?? defaultLabel);
  const [note, setNote] = useState(existingForTarget?.note ?? '');

  useEffect(() => {
    if (!open) return;
    const match = bookmarks.find((b) => b.pageNumber === targetPage);
    setLabel(match?.label ?? (book?.getChapterForPage?.(targetPage).title ?? `صفحة ${targetPage}`));
    setNote(match?.note ?? '');
  }, [open, targetPage, bookmarks, book]);

  const [quoteItem, setQuoteItem] = useState<{
    pageNumber: number;
    label: string;
    note: string;
  } | null>(null);

  const handleSave = () => {
    onSaveBookmark(targetPage, label.trim() || defaultLabel, note.trim());
  };

  const handleExportNotes = () => {
    if (bookmarks.length === 0) return;
    const lines: string[] = [
      `ملاحظات وإشارات كتاب «${bookTitle}»`,
      bookAuthor,
      '─'.repeat(36),
      '',
    ];
    for (const bm of bookmarks) {
      const pageLabel = getPageLabel(bm.pageNumber);
      const chapter = getChapterTitle(bm.pageNumber);
      lines.push(`• ${bm.label || chapter} (${pageLabel} - ملف ${bm.pageNumber})`);
      if (bm.note.trim()) {
        lines.push(`  ${bm.note.trim()}`);
      }
      lines.push('');
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `ملاحظات-${(bookTitle || 'book').replace(/\s+/g, '-')}.txt`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <>
      <AnimatePresence>
        {open && (
        <motion.div
          key="bm-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-50 flex justify-start bg-black/45 backdrop-blur-sm"
          onClick={onClose}
        >
          <motion.aside
            ref={drawerRef}
            key="bm-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="الإشارات المرجعية والملاحظات"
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
                <h2 className="font-display text-2xl font-bold leading-snug">الإشارات المرجعية</h2>
                <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                  {isSignedIn ? 'محفوظة ومتزامنة مع حسابك' : 'محفوظة على هذا الجهاز'}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="إغلاق الإشارات المرجعية"
                className="flex h-9 w-9 items-center justify-center rounded-xl text-[var(--ink-muted)] transition-colors hover:bg-[var(--accent-soft)] hover:text-[var(--ink)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="border-b border-[var(--border-hairline)] bg-[var(--surface-elevated)] p-4">
              {hasTwoVisiblePages && leftSpreadPage !== null && (
                <div
                  role="group"
                  aria-label="اختر الصفحة لحفظ الإشارة المرجعية"
                  className="mb-3 grid grid-cols-2 gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-solid)] p-1"
                >
                  {[
                    { page: rightSpreadPage, sideLabel: 'اليمنى' },
                    { page: leftSpreadPage, sideLabel: 'اليسرى' },
                  ].map(({ page, sideLabel }) => {
                    const active = targetPage === page;
                    const marked = bookmarks.some((b) => b.pageNumber === page);
                    return (
                      <button
                        key={page}
                        type="button"
                        onClick={() => setSelectedPage(page)}
                        aria-pressed={active}
                        className={cn(
                          'flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium transition-colors',
                          active
                            ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                            : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                        )}
                      >
                        <Bookmark className={cn('h-3 w-3', marked && 'fill-current')} />
                        <span>
                          {sideLabel} · {getPageLabel(page)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="flex items-center justify-between text-xs text-[var(--ink-muted)]">
                <span>الصفحة المحددة · {getPageLabel(targetPage)}</span>
                <span className="font-mono-num">ملف {targetPage}</span>
              </div>
              <input
                id="bookmark-label-input"
                name="bookmarkLabel"
                type="text"
                value={label}
                maxLength={FIELD_LIMITS.label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="عنوان الإشارة المرجعية"
                className="mt-2.5 w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-solid)] px-3 py-2 text-sm text-[var(--ink)] transition-colors focus:border-[var(--accent)] focus:outline-none"
              />
              <textarea
                id="bookmark-note-input"
                name="bookmarkNote"
                value={note}
                maxLength={FIELD_LIMITS.note}
                onChange={(e) => setNote(e.target.value)}
                rows={2}
                placeholder="أضف ملاحظة أو اقتباساً شخصياً (اختياري)..."
                className="mt-2 w-full resize-none rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-solid)] px-3 py-2 text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)] transition-colors focus:border-[var(--accent)] focus:outline-none"
              />
              <div className="mt-2.5 flex items-center justify-between gap-2">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  onClick={handleSave}
                  className="btn-brass flex flex-1 items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold"
                >
                  <Bookmark className="h-4 w-4" />
                  {existingForTarget ? 'تحديث الإشارة' : 'حفظ إشارة لهذه الصفحة'}
                </motion.button>
                {existingForTarget && (
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.92 }}
                    onClick={() => onDeleteBookmark(targetPage)}
                    aria-label="حذف الإشارة"
                    className="flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-hairline)] text-[var(--ink-muted)] transition-colors hover:text-red-700"
                  >
                    <Trash2 className="h-4 w-4" />
                  </motion.button>
                )}
              </div>
            </div>

            <div className="quiet-scroll flex-1 overflow-y-auto px-4 py-3">
              {bookmarks.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 text-center text-[var(--ink-muted)]">
                  <Bookmark className="mb-3 h-7 w-7 opacity-40" />
                  <p className="text-sm font-semibold text-[var(--ink)]">لا توجد إشارات محفوظة بعد</p>
                  <p className="mt-1 text-xs leading-relaxed">
                    احفظ الصفحات والاقتباسات المهمة لتعود إليها في أي وقت.
                  </p>
                </div>
              ) : (
                <ul className="space-y-2">
                  <AnimatePresence initial={false}>
                    {bookmarks.map((bm) => (
                      <motion.li
                        key={bm.id}
                        layout
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, x: 24, transition: { duration: 0.16 } }}
                        className={cn(
                          'rounded-xl border p-3 transition-colors',
                          bm.pageNumber === currentPage ||
                            (hasTwoVisiblePages &&
                              (bm.pageNumber === rightSpreadPage || bm.pageNumber === leftSpreadPage))
                            ? 'border-[var(--accent)]/60 bg-[var(--accent-soft)]/50'
                            : 'border-[var(--border-hairline)] bg-[var(--surface-elevated)] hover:border-[var(--accent)]/45'
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              onSelectPage(bm.pageNumber);
                              onClose();
                            }}
                            className="flex-1 text-right"
                          >
                            <div className="text-xs text-[var(--ink-muted)]">
                              {getPageLabel(bm.pageNumber)} · ملف{' '}
                              <span className="font-mono-num">{bm.pageNumber}</span>
                            </div>
                            <p className="mt-1 text-sm font-semibold text-[var(--ink)]">
                              {bm.label || `صفحة ${bm.pageNumber}`}
                            </p>
                            {bm.note && (
                              <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[var(--ink-muted)]">
                                {bm.note}
                              </p>
                            )}
                          </button>
                          <div className="flex shrink-0 flex-col items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                setQuoteItem({
                                  pageNumber: bm.pageNumber,
                                  label: bm.label,
                                  note: bm.note,
                                })
                              }
                              aria-label={`مشاركة بطاقة اقتباس صفحة ${bm.pageNumber}`}
                              title="تحويل إلى بطاقة اقتباس"
                              className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ink-muted)] transition-colors hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]"
                            >
                              <Share2 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteBookmark(bm.pageNumber)}
                              aria-label={`حذف إشارة صفحة ${bm.pageNumber}`}
                              className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ink-muted)] transition-colors hover:bg-black/5 hover:text-red-700"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      </motion.li>
                    ))}
                  </AnimatePresence>
                </ul>
              )}
            </div>

            {bookmarks.length > 0 && (
              <div className="border-t border-[var(--border-hairline)] px-4 py-2.5">
                <button
                  type="button"
                  onClick={handleExportNotes}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-solid)] px-3 py-2 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                >
                  <Download className="h-3.5 w-3.5 text-[var(--accent)]" />
                  تصدير جميع الملاحظات (.txt)
                </button>
              </div>
            )}

            {!isSignedIn && (
              <div className="border-t border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-4 py-3">
                <button
                  type="button"
                  onClick={onSignIn}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--border-strong)] px-3 py-2 text-xs font-medium text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                >
                  <Cloud className="h-4 w-4 text-[var(--accent)]" />
                  سجّل الدخول بحساب Google لمزامنة إشاراتك بين الأجهزة
                </button>
              </div>
            )}
          </motion.aside>
        </motion.div>
        )}
      </AnimatePresence>

      <QuoteCardModal
        open={quoteItem !== null}
        bookId={bookId}
        pageNumber={quoteItem?.pageNumber ?? currentPage}
        initialLabel={quoteItem?.label ?? ''}
        initialNote={quoteItem?.note ?? ''}
        onClose={() => setQuoteItem(null)}
      />
    </>
  );
}
