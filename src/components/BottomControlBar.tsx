import { useState, useRef, useEffect, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ChevronRight,
  ChevronLeft,
  Volume2,
  VolumeX,
  Maximize2,
  ZoomIn,
  ZoomOut,
  Bookmark,
  BookOpen,
  Smartphone,
  Sun,
  Moon,
  QrCode,
  Plus,
} from 'lucide-react';
import { PAGE_ASPECT_RATIO } from '../data/bookData';
import {
  getBookChapterForPage,
  getBookPrintedPageLabel,
  getBookTotalPages,
} from '../lib/bookPagination';
import { DEFAULT_BOOK_ID, getBookById } from '../data/library';
import type { LibraryBookEntry, ThemeMode } from '../types';
import { cn } from '../lib/cn';

interface BottomControlBarProps {
  book?: LibraryBookEntry | null;
  currentPage: number;
  isSpread: boolean;
  soundEnabled: boolean;
  theme: ThemeMode;
  zoom: number;
  isBookmarked: boolean;
  saveStatusLabel: string | null;
  onPrev: () => void;
  onNext: () => void;
  onJumpToPage: (page: number) => void;
  onToggleViewMode: () => void;
  onToggleSound: () => void;
  onToggleTheme: () => void;
  onToggleBookmark: () => void;
  onOpenShare: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetZoom: () => void;
  onToggleFullscreen: () => void;
}

export function BottomControlBar({
  book,
  currentPage,
  isSpread,
  soundEnabled,
  theme,
  zoom,
  isBookmarked,
  saveStatusLabel,
  onPrev,
  onNext,
  onJumpToPage,
  onToggleViewMode,
  onToggleSound,
  onToggleTheme,
  onToggleBookmark,
  onOpenShare,
  onZoomIn,
  onZoomOut,
  onResetZoom,
  onToggleFullscreen,
}: BottomControlBarProps) {
  const [editingPage, setEditingPage] = useState(false);
  const [pageInput, setPageInput] = useState('');
  const [moreOpen, setMoreOpen] = useState(false);
  const [scrubPage, setScrubPage] = useState<number | null>(null);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
  const sliderRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!moreOpen) return;
    const handleOutside = (e: PointerEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) {
        setMoreOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreOpen(false);
    };
    document.addEventListener('pointerdown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('pointerdown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [moreOpen]);

  const activeBook = book ?? getBookById(DEFAULT_BOOK_ID);
  const totalPages = getBookTotalPages(activeBook);
  const isDefaultBook = activeBook?.id === DEFAULT_BOOK_ID;
  const activeChapter = getBookChapterForPage(activeBook, currentPage);
  const progressPercent = Math.round(((currentPage - 1) / Math.max(1, totalPages - 1)) * 100);
  const previewPage = scrubPage ?? currentPage;
  const previewRatio = (previewPage - 1) / Math.max(1, totalPages - 1);
  // Clamp horizontal center so the floating preview never clips past dock edges in RTL
  const previewRightPercent = Math.max(12, Math.min(88, previewRatio * 100));
  const previewChapter = getBookChapterForPage(activeBook, previewPage);
  const previewLabel = getBookPrintedPageLabel(activeBook, previewPage);
  const previewThumbUrl = activeBook?.getPageThumbUrl?.(previewPage) ?? '';

  const spreadDisplay = (() => {
    if (!isSpread || currentPage === 1 || (totalPages % 2 === 0 && currentPage === totalPages)) {
      return {
        primary: String(currentPage),
        sub: getBookPrintedPageLabel(activeBook, currentPage),
      };
    }
    const rightPdf = currentPage % 2 === 0 ? currentPage : currentPage - 1;
    const leftPdf = Math.min(totalPages, rightPdf + 1);
    if (isDefaultBook && rightPdf >= 6 && leftPdf <= 85) {
      return {
        primary: `${rightPdf - 5}–${leftPdf - 5}`,
        sub: `${rightPdf}–${leftPdf}`,
      };
    }
    return {
      primary: rightPdf === leftPdf ? String(rightPdf) : `${rightPdf}–${leftPdf}`,
      sub: activeChapter.title,
    };
  })();

  const openPageEditor = () => {
    setPageInput(String(currentPage));
    setEditingPage(true);
  };

  const handlePageSubmit = (e: FormEvent) => {
    e.preventDefault();
    const num = parseInt(pageInput, 10);
    if (Number.isFinite(num)) {
      onJumpToPage(Math.max(1, Math.min(totalPages, num)));
    }
    setEditingPage(false);
  };

  const iconBtn =
    'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[var(--ink-muted)] transition-colors duration-150 hover:bg-[var(--accent-soft)] hover:text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]';

  const mobileMenuItem =
    'flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-right text-sm font-medium text-[var(--ink)] transition-colors hover:bg-[var(--accent-soft)] active:scale-[0.98]';

  return (
    <footer className="pointer-events-auto relative z-40 shrink-0 px-[max(0.625rem,var(--safe-x))] pt-0.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:px-[max(1.5rem,var(--safe-x))] sm:pb-4">
      <div className="glass-dock relative mx-auto max-w-4xl rounded-2xl px-3 py-2 sm:px-5 sm:py-2.5">
        {/* Top Row: Ultra-clean RTL Brass Progress Scrubber */}
        <div className="flex items-center gap-2.5">
          <span className="font-mono-num w-8 shrink-0 text-right text-[10px] font-medium text-[var(--accent)] sm:w-9 sm:text-[11px]">
            {progressPercent}%
          </span>

          <div
            className="relative flex flex-1 items-center py-0.5"
            onPointerLeave={() => {
              if (!isScrubbing) setScrubPage(null);
            }}
          >
            {/* Floating Kindle-style mini-thumbnail preview above the RTL scrubber */}
            <AnimatePresence>
              {scrubPage !== null && (
                <motion.div
                  key="scrub-preview"
                  initial={{ opacity: 0, y: 6, scale: 0.94 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 4, scale: 0.95 }}
                  transition={{ duration: 0.14 }}
                  aria-hidden="true"
                  style={{ right: `${previewRightPercent}%` }}
                  className="luxury-panel pointer-events-none absolute bottom-8 z-50 flex w-28 translate-x-1/2 flex-col items-center gap-1.5 overflow-hidden rounded-xl p-1.5 shadow-xl sm:bottom-9 sm:w-32"
                >
                  <div
                    className="w-full overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-[var(--canvas-mid)]"
                    style={{ aspectRatio: String(PAGE_ASPECT_RATIO) }}
                  >
                    {previewThumbUrl && (
                      <img
                        src={previewThumbUrl}
                        alt=""
                        decoding="async"
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    )}
                  </div>
                  <div className="w-full px-0.5 text-center">
                    <p className="truncate text-[10px] font-semibold text-[var(--ink)]">
                      {previewChapter.title}
                    </p>
                    <p className="font-mono-num text-[9.5px] text-[var(--ink-muted)]">
                      {isDefaultBook && previewPage >= 6 && previewPage <= 85
                        ? `ص ${previewLabel} · ملف ${previewPage}`
                        : previewLabel}
                    </p>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <div className="pointer-events-none absolute inset-x-0 h-[3px] overflow-hidden rounded-full bg-[var(--border-hairline)]">
              <div
                className="h-full rounded-full transition-all duration-200"
                style={{
                  width: `${progressPercent}%`,
                  marginRight: 0,
                  marginLeft: 'auto',
                  background: 'linear-gradient(to left, var(--brass-bottom), var(--brass-top))',
                }}
              />
            </div>
            <input
              ref={sliderRef}
              id="reading-progress-slider"
              name="readingProgress"
              type="range"
              dir="rtl"
              min={1}
              max={totalPages}
              value={currentPage}
              onPointerDown={(e) => {
                setIsScrubbing(true);
                const rect = e.currentTarget.getBoundingClientRect();
                const ratio = Math.max(0, Math.min(1, (rect.right - e.clientX) / Math.max(1, rect.width)));
                setScrubPage(Math.max(1, Math.min(totalPages, Math.round(1 + ratio * (totalPages - 1)))));
              }}
              onPointerMove={(e) => {
                if (e.pointerType === 'mouse' || isScrubbing) {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const ratio = Math.max(0, Math.min(1, (rect.right - e.clientX) / Math.max(1, rect.width)));
                  setScrubPage(Math.max(1, Math.min(totalPages, Math.round(1 + ratio * (totalPages - 1)))));
                }
              }}
              onPointerUp={() => {
                setIsScrubbing(false);
                setScrubPage(null);
              }}
              onPointerCancel={() => {
                setIsScrubbing(false);
                setScrubPage(null);
              }}
              onBlur={() => {
                setIsScrubbing(false);
                setScrubPage(null);
              }}
              onChange={(e) => {
                const next = Number(e.target.value);
                setScrubPage(next);
                onJumpToPage(next);
              }}
              aria-label="الانتقال السريع بين صفحات الكتاب"
              className="book-slider relative z-10 w-full"
            />
          </div>

          <span className="hidden max-w-[185px] shrink-0 truncate text-[11px] font-medium text-[var(--ink-muted)] md:inline">
            {saveStatusLabel || activeChapter.title}
          </span>
        </div>

        {/* Bottom Row: Mobile shows ONLY Arrows + Page + (+) + Fullscreen; Desktop shows full bar */}
        <div className="mt-2 flex items-center justify-between gap-2 sm:mt-2.5">
          {/* Right cluster: Prev / Page Jump / Next */}
          <div className="flex shrink-0 items-center gap-1.5">
            <motion.button
              type="button"
              whileTap={{ scale: 0.92 }}
              onClick={onPrev}
              disabled={currentPage <= 1}
              aria-label="الصفحة السابقة"
              title="السابقة (→)"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] text-[var(--ink)] shadow-xs transition-colors duration-150 hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-35 sm:h-9 sm:w-9"
            >
              <ChevronRight className="h-4 w-4" strokeWidth={2.2} />
            </motion.button>

            {editingPage ? (
              <form onSubmit={handlePageSubmit} className="flex items-center">
                <input
                  id="jump-page-number"
                  name="jumpPageNumber"
                  type="number"
                  min={1}
                  max={totalPages}
                  autoFocus
                  value={pageInput}
                  onChange={(e) => setPageInput(e.target.value)}
                  onBlur={() => setEditingPage(false)}
                  aria-label="أدخل رقم الصفحة"
                  className="font-mono-num h-10 w-14 rounded-xl border border-[var(--accent)] bg-[var(--surface-elevated)] px-1.5 text-center text-xs font-semibold text-[var(--ink)] focus:outline-none sm:h-9 sm:w-16 sm:text-sm"
                />
              </form>
            ) : (
              <button
                type="button"
                onClick={openPageEditor}
                title="اضغط لإدخال رقم الصفحة"
                className="flex h-10 min-w-[54px] shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-xl px-2 text-xs transition-colors hover:bg-[var(--accent-soft)] sm:h-9 sm:gap-1.5 sm:px-3 sm:text-sm"
              >
                <span className="font-mono-num font-bold text-[var(--ink)]">
                  {spreadDisplay.primary}
                </span>
                <span className="text-[var(--border-strong)]">/</span>
                <span className="font-mono-num text-[11px] text-[var(--ink-muted)] sm:text-xs">
                  {isDefaultBook && currentPage >= 6 && currentPage <= 85 && isSpread
                    ? activeBook?.printedPagesCount ?? totalPages
                    : totalPages}
                </span>
              </button>
            )}

            <motion.button
              type="button"
              whileTap={{ scale: 0.92 }}
              onClick={onNext}
              disabled={currentPage >= totalPages}
              aria-label="الصفحة التالية"
              title="التالية (←)"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] text-[var(--ink)] shadow-xs transition-colors duration-150 hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-35 sm:h-9 sm:w-9"
            >
              <ChevronLeft className="h-4 w-4" strokeWidth={2.2} />
            </motion.button>
          </div>

          {/* Mobile ONLY (<640px): Compact (+) popover + Fullscreen */}
          <div ref={moreRef} className="relative flex shrink-0 items-center gap-1.5 sm:hidden">
            <motion.button
              type="button"
              whileTap={{ scale: 0.92 }}
              onClick={() => setMoreOpen((v) => !v)}
              aria-expanded={moreOpen}
              aria-label="المزيد من الأدوات"
              title="أدوات القراءة"
              className={cn(
                'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border shadow-xs transition-colors',
                moreOpen
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'border-[var(--border-hairline)] bg-[var(--surface-elevated)] text-[var(--ink)]'
              )}
            >
              <motion.span
                animate={{ rotate: moreOpen ? 45 : 0 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                className="flex items-center justify-center"
              >
                <Plus className="h-5 w-5" strokeWidth={2.1} />
              </motion.span>
            </motion.button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              onClick={() => {
                setMoreOpen(false);
                onToggleFullscreen();
              }}
              aria-label="ملء الشاشة"
              title="ملء الشاشة — الصفحات فقط"
              className="btn-brass flex h-10 w-10 shrink-0 items-center justify-center rounded-xl focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
            >
              <Maximize2 className="h-4 w-4" strokeWidth={2.2} />
            </motion.button>

            <AnimatePresence>
              {moreOpen && (
                <motion.div
                  initial={{ opacity: 0, y: 10, scale: 0.94 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 8, scale: 0.95 }}
                  transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                  className="luxury-panel absolute bottom-14 left-0 z-50 w-56 origin-bottom-left overflow-hidden rounded-2xl p-1.5"
                >
                  <button
                    type="button"
                    onClick={() => {
                      onToggleBookmark();
                      setMoreOpen(false);
                    }}
                    className={cn(mobileMenuItem, isBookmarked && 'text-[var(--accent)]')}
                  >
                    <Bookmark
                      className={cn('h-4 w-4 text-[var(--accent)]', isBookmarked && 'fill-current')}
                    />
                    {isBookmarked ? 'إزالة الإشارة المرجعية' : 'حفظ إشارة مرجعية'}
                  </button>

                  {activeBook?.showShareQr !== false && (
                    <button
                      type="button"
                      onClick={() => {
                        onOpenShare();
                        setMoreOpen(false);
                      }}
                      className={mobileMenuItem}
                    >
                      <QrCode className="h-4 w-4 text-[var(--accent)]" />
                      مشاركة / رمز QR
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      onToggleViewMode();
                      setMoreOpen(false);
                    }}
                    className={mobileMenuItem}
                  >
                    {isSpread ? (
                      <Smartphone className="h-4 w-4 text-[var(--accent)]" />
                    ) : (
                      <BookOpen className="h-4 w-4 text-[var(--accent)]" />
                    )}
                    {isSpread ? 'وضع الجوال (مفردة)' : 'وضع الصفحتين'}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onToggleSound();
                      setMoreOpen(false);
                    }}
                    className={mobileMenuItem}
                  >
                    {soundEnabled ? (
                      <Volume2 className="h-4 w-4 text-[var(--accent)]" />
                    ) : (
                      <VolumeX className="h-4 w-4 text-[var(--ink-muted)]" />
                    )}
                    {soundEnabled ? 'كتم صوت الورق' : 'تشغيل صوت الورق'}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onToggleTheme();
                      setMoreOpen(false);
                    }}
                    className={mobileMenuItem}
                  >
                    {theme === 'light' ? (
                      <Moon className="h-4 w-4 text-[var(--accent)]" />
                    ) : (
                      <Sun className="h-4 w-4 text-[var(--accent)]" />
                    )}
                    {theme === 'light' ? 'الوضع الليلي' : 'الوضع النهاري'}
                  </button>

                  <div className="my-1 border-t border-[var(--border-hairline)]" />

                  <div className="flex items-center justify-between px-2 py-1">
                    <button
                      type="button"
                      onClick={onZoomOut}
                      disabled={zoom <= 1}
                      aria-label="تصغير"
                      className="flex h-9 w-9 items-center justify-center rounded-xl text-[var(--ink)] hover:bg-[var(--accent-soft)] disabled:opacity-30"
                    >
                      <ZoomOut className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={onResetZoom}
                      className="font-mono-num rounded-lg px-2 py-1 text-xs font-medium text-[var(--ink-muted)]"
                    >
                      {Math.round(zoom * 100)}%
                    </button>
                    <button
                      type="button"
                      onClick={onZoomIn}
                      disabled={zoom >= 2.5}
                      aria-label="تكبير"
                      className="flex h-9 w-9 items-center justify-center rounded-xl text-[var(--ink)] hover:bg-[var(--accent-soft)] disabled:opacity-30"
                    >
                      <ZoomIn className="h-4 w-4" />
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Desktop (>=640px): Full refined horizontal tool dock */}
          <div className="hidden shrink-0 items-center justify-center gap-1 sm:flex">
            <motion.button
              type="button"
              whileTap={{ scale: 0.92 }}
              onClick={onToggleBookmark}
              aria-label={isBookmarked ? 'إزالة الإشارة المرجعية' : 'إضافة إشارة مرجعية'}
              title={isBookmarked ? 'إزالة الإشارة (B)' : 'حفظ الصفحة (B)'}
              className={cn(iconBtn, isBookmarked && 'bg-[var(--accent-soft)] text-[var(--accent)]')}
            >
              <Bookmark
                className={cn('h-4 w-4', isBookmarked && 'fill-current')}
                strokeWidth={1.85}
              />
            </motion.button>

            {activeBook?.showShareQr !== false && (
              <motion.button
                type="button"
                whileTap={{ scale: 0.92 }}
                onClick={onOpenShare}
                aria-label="مشاركة الكتاب ورمز QR"
                title="مشاركة الرابط ورمز QR"
                className={iconBtn}
              >
                <QrCode className="h-4 w-4" strokeWidth={1.85} />
              </motion.button>
            )}

            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              onClick={onToggleViewMode}
              aria-label={isSpread ? 'التبديل إلى وضع الجوال' : 'التبديل إلى وضع الصفحتين'}
              title={isSpread ? 'وضع الجوال (صفحة مفردة)' : 'وضع الصفحتين المتقابلتين'}
              className={cn(
                'flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 text-xs font-medium transition-colors duration-150',
                !isSpread
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'text-[var(--ink-muted)] hover:bg-[var(--accent-soft)] hover:text-[var(--ink)]'
              )}
            >
              {isSpread ? (
                <Smartphone className="h-4 w-4" strokeWidth={1.85} />
              ) : (
                <BookOpen className="h-4 w-4" strokeWidth={1.85} />
              )}
              <span className="hidden lg:inline">{isSpread ? 'وضع الجوال' : 'صفحتان'}</span>
            </motion.button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.92 }}
              onClick={onToggleSound}
              aria-label={soundEnabled ? 'كتم الصوت' : 'تفعيل الصوت'}
              title={soundEnabled ? 'كتم صوت الورق (M)' : 'تفعيل صوت الورق (M)'}
              className={cn(iconBtn, soundEnabled ? 'text-[var(--ink)]' : 'opacity-50')}
            >
              {soundEnabled ? (
                <Volume2 className="h-4 w-4" strokeWidth={1.85} />
              ) : (
                <VolumeX className="h-4 w-4" strokeWidth={1.85} />
              )}
            </motion.button>

            <div className="mx-1 h-5 w-[1px] bg-[var(--border-hairline)]" />

            <div className="flex items-center">
              <motion.button
                type="button"
                whileTap={{ scale: 0.9 }}
                onClick={onZoomOut}
                disabled={zoom <= 1}
                aria-label="تصغير"
                className={cn(iconBtn, 'h-8 w-8 disabled:opacity-30')}
              >
                <ZoomOut className="h-4 w-4" strokeWidth={1.85} />
              </motion.button>
              <button
                type="button"
                onClick={onResetZoom}
                title="إعادة ضبط التكبير"
                className="font-mono-num flex h-8 min-w-[42px] items-center justify-center rounded-lg px-1 text-[11px] font-medium text-[var(--ink-muted)] transition-colors hover:bg-[var(--accent-soft)] hover:text-[var(--ink)]"
              >
                {Math.round(zoom * 100)}%
              </button>
              <motion.button
                type="button"
                whileTap={{ scale: 0.9 }}
                onClick={onZoomIn}
                disabled={zoom >= 2.5}
                aria-label="تكبير"
                className={cn(iconBtn, 'h-8 w-8 disabled:opacity-30')}
              >
                <ZoomIn className="h-4 w-4" strokeWidth={1.85} />
              </motion.button>
            </div>

            <div className="mx-1 h-5 w-[1px] bg-[var(--border-hairline)]" />

            <motion.button
              type="button"
              whileTap={{ scale: 0.92 }}
              onClick={onToggleTheme}
              aria-label={theme === 'light' ? 'الوضع الليلي' : 'الوضع النهاري'}
              title={theme === 'light' ? 'الوضع الليلي' : 'الوضع النهاري'}
              className={iconBtn}
            >
              {theme === 'light' ? (
                <Moon className="h-4 w-4" strokeWidth={1.85} />
              ) : (
                <Sun className="h-4 w-4" strokeWidth={1.85} />
              )}
            </motion.button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.95 }}
              onClick={onToggleFullscreen}
              aria-label="ملء الشاشة"
              title="ملء الشاشة — الصفحات فقط (F)"
              className="btn-brass mr-1 flex h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
            >
              <Maximize2 className="h-3.5 w-3.5" strokeWidth={2.2} />
              <span>ملء الشاشة</span>
            </motion.button>
          </div>
        </div>
      </div>
    </footer>
  );
}
