import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Bell,
  BookOpen,
  Clock,
  FileText,
  Heart,
  List,
  Lock,
  QrCode,
  Sparkles,
  Tag,
  Unlock,
  X,
} from 'lucide-react';
import {
  formatBookPrice,
  getEffectiveBookPrice,
  isNewBadgeActive,
} from '../lib/bookPricing';
import {
  estimateBookRemainingMinutes,
  getBookTotalPages,
} from '../lib/bookPagination';
import { listPublicBookChapters } from '../lib/publicCatalogService';
import type { ChapterEntry, LibraryBookEntry, ThemeMode } from '../types';
import { CoverPatternArtwork, resolveCoverMotifId } from './CoverPatternArtwork';
import { cn } from '../lib/cn';

interface BookQuickPreviewModalProps {
  book: LibraryBookEntry | null;
  theme: ThemeMode;
  currentPage: number;
  isPaidLocked: boolean;
  isPaidUnlocked: boolean;
  isWishlisted: boolean;
  onClose: () => void;
  onOpenBook: (bookId: string) => void;
  onShareBook: (bookId: string) => void;
  onToggleWishlist: (bookId: string) => void;
  onOpenReleaseAlert: (book: LibraryBookEntry) => void;
}

export function BookCoverFallback({
  book,
  theme,
  className = 'relative flex aspect-[1043/1451] w-full flex-col justify-between overflow-hidden rounded-[4px] p-2.5 text-white',
  compact = false,
}: {
  book: LibraryBookEntry;
  theme: ThemeMode;
  className?: string;
  compact?: boolean;
}) {
  const bg =
    theme === 'dark'
      ? book.coverVisual?.bgDark || '#1f1b16'
      : book.coverVisual?.bgLight || '#2b241c';
  const foilTop = book.coverVisual?.foilTop || '#e5c17b';
  const foilBottom = book.coverVisual?.foilBottom || '#9f7535';

  return (
    <div
      className={className}
      style={{
        background: `radial-gradient(ellipse 90% 60% at 50% 0%, rgba(255,255,255,0.14) 0%, transparent 62%), ${bg}`,
      }}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-[6px] rounded-[2px] border"
        style={{ borderColor: `${foilTop}45` }}
      />
      <CoverPatternArtwork
        motifId={resolveCoverMotifId({
          customColor: book.customColor,
          swatchHex: book.palette?.swatchHex,
          motif: book.coverVisual?.motif,
        })}
        color={foilTop}
        className="pointer-events-none absolute inset-0 h-full w-full opacity-22"
      />
      <div className="relative z-10 flex items-center justify-between">
        <span
          className={cn('font-mono-num font-medium opacity-85', compact ? 'text-[7.5px]' : 'text-[9px]')}
          style={{ color: foilTop }}
        >
          {book.orderNumber}
        </span>
      </div>
      <div className="relative z-10 px-1 text-center">
        <h4
          className={cn(
            'font-display font-bold leading-snug text-white/95 line-clamp-3',
            compact ? 'text-[10px]' : 'text-xs sm:text-sm'
          )}
        >
          {book.title}
        </h4>
      </div>
      <div className="relative z-10 flex justify-center">
        <span
          className="h-[2px] w-6 rounded-full opacity-75"
          style={{ background: `linear-gradient(to left, ${foilBottom}, ${foilTop})` }}
        />
      </div>
    </div>
  );
}

export function BookQuickPreviewModal({
  book,
  theme,
  currentPage,
  isPaidLocked,
  isPaidUnlocked,
  isWishlisted,
  onClose,
  onOpenBook,
  onShareBook,
  onToggleWishlist,
  onOpenReleaseAlert,
}: BookQuickPreviewModalProps) {
  const [activeTab, setActiveTab] = useState<'overview' | 'toc'>('overview');
  const [loadedChapters, setLoadedChapters] = useState<ChapterEntry[]>([]);
  const [loadingChapters, setLoadingChapters] = useState(false);
  const [chaptersFetchedForId, setChaptersFetchedForId] = useState<string | null>(null);
  const [coverFailed, setCoverFailed] = useState(false);

  useEffect(() => {
    setActiveTab('overview');
    setCoverFailed(false);
    setLoadedChapters([]);
    setChaptersFetchedForId(null);
  }, [book?.id]);

  // Close on Escape
  useEffect(() => {
    if (!book) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [book, onClose]);

  // Lazy-load TOC only when reader switches to TOC tab on an accessible (free or unlocked) cloud book
  useEffect(() => {
    if (!book || activeTab !== 'toc') return;
    if (book.status !== 'available' || isPaidLocked) return;
    if ((book.tableOfContents?.length ?? 0) > 0) return;
    if (book.source !== 'cloud' || chaptersFetchedForId === book.id) return;

    let cancelled = false;
    setLoadingChapters(true);
    void listPublicBookChapters(book.id, { useCache: true })
      .then((rows) => {
        if (cancelled) return;
        const mapped: ChapterEntry[] = rows.map((ch) => ({
          id: ch.id,
          title: ch.title,
          pdfPage: ch.pdfPage,
          printedPage: ch.printedPage ?? null,
          section: ch.section,
        }));
        setLoadedChapters(mapped);
        setChaptersFetchedForId(book.id);
      })
      .catch(() => {
        if (!cancelled) {
          setLoadedChapters([]);
          setChaptersFetchedForId(book.id);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingChapters(false);
      });

    return () => {
      cancelled = true;
    };
  }, [book, activeTab, isPaidLocked, chaptersFetchedForId]);

  const chapters =
    book && (book.tableOfContents?.length ?? 0) > 0
      ? book.tableOfContents ?? []
      : loadedChapters;

  return (
    <AnimatePresence>
      {book && (
        <motion.div
          key="quick-preview-backdrop"
          dir="rtl"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={onClose}
          className="fixed inset-0 z-[95] flex items-center justify-center overflow-y-auto bg-black/60 p-3 backdrop-blur-sm sm:p-5"
        >
          <motion.section
            key={`quick-preview-${book.id}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="quick-preview-title"
            initial={{ opacity: 0, y: 18, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.97 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="luxury-panel relative my-auto flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-[22px] border border-[var(--border-strong)] text-[var(--ink)] shadow-[0_28px_80px_rgba(0,0,0,0.5)]"
          >
            <div className="brass-hairline-top h-[1.5px] w-full shrink-0" />

            {/* Top header */}
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-4 py-3 sm:px-6">
              <div className="flex min-w-0 items-center gap-2 text-xs text-[var(--ink-muted)]">
                <span className="font-mono-num shrink-0 font-semibold text-[var(--accent)]">
                  #{book.orderNumber}
                </span>
                <span aria-hidden="true">·</span>
                <span className="truncate">{book.category || 'إصدار'}</span>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="إغلاق المعاينة"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[var(--border-hairline)] text-[var(--ink-muted)] transition hover:border-[var(--accent)] hover:text-[var(--ink)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Scrollable body */}
            {(() => {
              const isAvailable = book.status === 'available';
              const showNew = isNewBadgeActive(book);
              const priceInfo = getEffectiveBookPrice(book);
              const showPromo = isAvailable && priceInfo.promoActive && !isPaidUnlocked;
              const totalPages = getBookTotalPages(book);
              const hasProgress = isAvailable && currentPage > 1 && totalPages > 0;
              const pct = hasProgress
                ? Math.min(100, Math.round((currentPage / totalPages) * 100))
                : 0;
              const remainingMin = hasProgress
                ? estimateBookRemainingMinutes(book, currentPage)
                : 0;

              return (
                <>
                  <div className="quiet-scroll min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
                    <div className="flex flex-col gap-5 sm:flex-row">
                      {/* Cover */}
                      <div className="mx-auto w-32 shrink-0 sm:mx-0 sm:w-40">
                        <div className="relative overflow-hidden rounded-lg border border-[var(--border-hairline)] shadow-lg">
                          {isAvailable && book.coverThumbUrl && !coverFailed ? (
                            <img
                              src={book.coverThumbUrl}
                              alt={`غلاف كتاب ${book.title}`}
                              draggable={false}
                              referrerPolicy="no-referrer"
                              onError={() => setCoverFailed(true)}
                              className="aspect-[1043/1451] w-full select-none object-cover"
                            />
                          ) : (
                            <BookCoverFallback book={book} theme={theme} />
                          )}
                          {(showNew || showPromo) && (
                            <div className="pointer-events-none absolute right-1.5 top-1.5 flex flex-col items-end gap-1">
                              {showNew && (
                                <span className="inline-flex items-center gap-0.5 rounded bg-emerald-700/95 px-1.5 py-0.5 text-[9px] font-bold text-white shadow">
                                  <Sparkles className="h-2.5 w-2.5" />
                                  جديد
                                </span>
                              )}
                              {showPromo && (
                                <span className="inline-flex items-center gap-0.5 rounded bg-rose-700/95 px-1.5 py-0.5 text-[9px] font-bold text-white shadow">
                                  <Tag className="h-2.5 w-2.5" />
                                  {priceInfo.promoLabel}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Details */}
                      <div className="min-w-0 flex-1">
                        <h2
                          id="quick-preview-title"
                          className="font-display text-xl font-bold leading-snug text-[var(--ink)] sm:text-2xl"
                        >
                          {book.title}
                        </h2>
                        {book.subtitle && (
                          <p className="mt-1 text-sm text-[var(--ink-muted)]">{book.subtitle}</p>
                        )}

                        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[var(--ink-muted)]">
                          <span>{book.author}</span>
                          {book.year && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono-num">{book.year}</span>
                            </>
                          )}
                          {book.edition && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{book.edition}</span>
                            </>
                          )}
                          {isAvailable && totalPages > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="inline-flex items-center gap-1 font-mono-num">
                                <FileText className="h-3 w-3" />
                                {totalPages} صفحة
                              </span>
                            </>
                          )}
                        </div>

                        {/* Price / Status summary */}
                        <div className="mt-3.5 flex flex-wrap items-center gap-2">
                          {!isAvailable ? (
                            <span className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-2.5 py-1 text-xs font-semibold text-[var(--ink-muted)]">
                              <Clock className="h-3.5 w-3.5" />
                              يصدر قريباً
                            </span>
                          ) : isPaidLocked ? (
                            <span className="inline-flex flex-wrap items-center gap-1.5 rounded-lg border border-[#d4a96a]/60 bg-[#d4a96a]/12 px-2.5 py-1 text-xs font-bold text-amber-800 dark:text-amber-300">
                              <Lock className="h-3.5 w-3.5 shrink-0" />
                              <span className="font-mono-num">
                                {formatBookPrice(priceInfo.currentPrice, book.currency)}
                              </span>
                              {priceInfo.hasDiscount && (
                                <span className="font-mono-num text-[11px] font-normal text-[var(--ink-muted)] line-through">
                                  {formatBookPrice(priceInfo.originalPrice, book.currency)}
                                </span>
                              )}
                            </span>
                          ) : isPaidUnlocked ? (
                            <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/45 bg-emerald-500/12 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                              <Unlock className="h-3.5 w-3.5" />
                              مُتاح في مكتبتك
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                              <BookOpen className="h-3.5 w-3.5" />
                              قراءة مجانية
                            </span>
                          )}

                          {showPromo && priceInfo.remainingLabelAr && (
                            <span className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/10 px-2 py-1 text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                              <Clock className="h-3 w-3 shrink-0" />
                              {priceInfo.remainingLabelAr}
                            </span>
                          )}
                        </div>

                        {/* Tabs: Overview / TOC */}
                        {isAvailable && (
                          <div className="mt-4 flex items-center gap-1 border-b border-[var(--border-hairline)]">
                            <button
                              type="button"
                              onClick={() => setActiveTab('overview')}
                              className={cn(
                                'border-b-2 px-3 py-2 text-xs font-semibold transition-colors',
                                activeTab === 'overview'
                                  ? 'border-[var(--accent)] text-[var(--accent)]'
                                  : 'border-transparent text-[var(--ink-muted)] hover:text-[var(--ink)]'
                              )}
                            >
                              نبذة عن الكتاب
                            </button>
                            <button
                              type="button"
                              onClick={() => setActiveTab('toc')}
                              className={cn(
                                'inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-semibold transition-colors',
                                activeTab === 'toc'
                                  ? 'border-[var(--accent)] text-[var(--accent)]'
                                  : 'border-transparent text-[var(--ink-muted)] hover:text-[var(--ink)]'
                              )}
                            >
                              <List className="h-3.5 w-3.5" />
                              الفهرس
                            </button>
                          </div>
                        )}

                        {activeTab === 'overview' || !isAvailable ? (
                          <div className="mt-3 space-y-3">
                            <p className="text-sm leading-relaxed text-[var(--ink-muted)]">
                              {book.summary || 'لا تتوفر نبذة مختصرة لهذا الإصدار حالياً.'}
                            </p>

                            {book.keywords && book.keywords.length > 0 && (
                              <div className="flex flex-wrap gap-1.5">
                                {book.keywords.slice(0, 6).map((kw) => (
                                  <span
                                    key={kw}
                                    className="rounded-md border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-2 py-0.5 text-[10.5px] text-[var(--ink-muted)]"
                                  >
                                    {kw}
                                  </span>
                                ))}
                              </div>
                            )}

                            {hasProgress && (
                              <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] p-3">
                                <div className="flex items-center justify-between text-xs text-[var(--ink-muted)]">
                                  <span>تقدّمك في القراءة</span>
                                  <span className="font-mono-num font-semibold text-[var(--ink)]">
                                    {pct}%
                                    {remainingMin > 0 ? ` · ~${remainingMin} د متبقية` : ''}
                                  </span>
                                </div>
                                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--border-hairline)]">
                                  <div
                                    className="h-full rounded-full"
                                    style={{
                                      width: `${pct}%`,
                                      background:
                                        'linear-gradient(to left, var(--brass-bottom), var(--brass-top))',
                                    }}
                                  />
                                </div>
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="mt-3">
                            {isPaidLocked ? (
                              <div className="rounded-xl border border-[var(--accent)]/30 bg-[var(--accent-soft)] p-3.5 text-xs leading-relaxed text-[var(--ink)]">
                                <div className="flex items-center gap-2 font-semibold text-[var(--accent)]">
                                  <Lock className="h-3.5 w-3.5 shrink-0" />
                                  فهرس الفصول يُفتح بعد اقتناء الكتاب
                                </div>
                                <p className="mt-1 text-[var(--ink-muted)]">
                                  بمجرد تفعيل الكتاب لحسابك يمكنك تصفّح كامل الفصول والصفحات والتنقل السريع بينها.
                                </p>
                              </div>
                            ) : loadingChapters ? (
                              <div className="space-y-2 py-2">
                                {[0, 1, 2].map((i) => (
                                  <div
                                    key={i}
                                    className="h-8 animate-pulse rounded-lg bg-[var(--surface-elevated)]"
                                  />
                                ))}
                              </div>
                            ) : chapters.length === 0 ? (
                              <p className="py-3 text-xs text-[var(--ink-muted)]">
                                لا يوجد فهرس فصول مضاف لهذا الإصدار بعد — يمكنك فتحه وتصفّح الصفحات مباشرة.
                              </p>
                            ) : (
                              <ul className="divide-y divide-[var(--border-hairline)] rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)]">
                                {chapters.map((ch) => (
                                  <li
                                    key={ch.id}
                                    className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                                  >
                                    <span className="min-w-0 truncate font-medium text-[var(--ink)]">
                                      {ch.title}
                                    </span>
                                    <span className="font-mono-num shrink-0 text-[11px] text-[var(--ink-muted)]">
                                      ص {ch.printedPage || ch.pdfPage}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Sticky footer actions */}
                  <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-[var(--border-hairline)] bg-[var(--surface-solid)] px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6">
                    {isAvailable ? (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenBook(book.id);
                        }}
                        className="btn-brass inline-flex min-h-10 flex-1 items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold sm:text-sm"
                      >
                        {isPaidLocked ? (
                          <>
                            <Lock className="h-4 w-4 shrink-0" />
                            <span>
                              شراء الكتاب · {formatBookPrice(priceInfo.currentPrice, book.currency)}
                            </span>
                          </>
                        ) : (
                          <>
                            <BookOpen className="h-4 w-4 shrink-0" />
                            <span>{hasProgress ? 'متابعة القراءة' : 'ابدأ القراءة الآن'}</span>
                          </>
                        )}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenReleaseAlert(book);
                        }}
                        className="btn-brass inline-flex min-h-10 flex-1 items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold sm:text-sm"
                      >
                        <Bell className="h-4 w-4 shrink-0" />
                        <span>نبّهني عند الصدور</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onToggleWishlist(book.id)}
                      aria-label={
                        isWishlisted ? 'إزالة من قائمة الرغبات' : 'إضافة إلى قائمة الرغبات'
                      }
                      title={isWishlisted ? 'بقائمتي' : 'أرغب بقراءته'}
                      className={cn(
                        'inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition-colors',
                        isWishlisted
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'border-[var(--border-hairline)] bg-[var(--surface-elevated)] text-[var(--ink-muted)] hover:border-[var(--accent)] hover:text-[var(--accent)]'
                      )}
                    >
                      <Heart className={cn('h-4 w-4', isWishlisted && 'fill-current')} />
                    </button>

                    {isAvailable && book.showShareQr !== false && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onShareBook(book.id);
                        }}
                        aria-label={`مشاركة كتاب ${book.title}`}
                        title="مشاركة الكتاب"
                        className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                      >
                        <QrCode className="h-4 w-4 shrink-0" />
                        <span className="hidden sm:inline">مشاركة</span>
                      </button>
                    )}
                  </div>
                </>
              );
            })()}
          </motion.section>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
