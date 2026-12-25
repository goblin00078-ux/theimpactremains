import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import type { User } from 'firebase/auth';
import {
  ArrowLeft,
  BookOpen,
  Eye,
  LogOut,
  Moon,
  Palette,
  Sun,
  User as UserIcon,
  X,
} from 'lucide-react';
import {
  DEFAULT_BOOK_ID,
  LIBRARY_BOOKS,
  LIBRARY_BRAND,
  LIBRARY_HOME_PALETTE,
} from '../data/library';
import {
  TOTAL_PAGES,
  estimateRemainingReadingMinutes,
  getChapterForPage,
  getPrintedPageLabel,
} from '../data/bookData';
import type { LibraryBookEntry, ThemeMode } from '../types';
import { applyBookThemePalette } from '../lib/applyBookTheme';
import { PublisherCrest } from './PublisherCrest';
import { cn } from '../lib/cn';

interface LibraryViewProps {
  user: User | null;
  authLoading: boolean;
  theme: ThemeMode;
  bookProgress: Record<string, number>;
  lastBookId: string;
  onOpenBook: (bookId: string) => void;
  onToggleTheme: () => void;
  onSignIn: () => void;
  onSignOut: () => void;
}

function UpcomingBookCover({
  book,
  theme,
}: {
  book: LibraryBookEntry;
  theme: ThemeMode;
}) {
  const bg = theme === 'dark' ? book.coverVisual.bgDark : book.coverVisual.bgLight;
  const foilTop = book.coverVisual.foilTop;
  const foilBottom = book.coverVisual.foilBottom;

  return (
    <div
      className="relative flex aspect-[1043/1451] w-full flex-col justify-between overflow-hidden rounded-lg p-5 text-white shadow-[0_24px_48px_-18px_rgba(0,0,0,0.34)] transition-transform duration-300 ease-out group-hover:-translate-y-1 sm:p-6"
      style={{
        background: `radial-gradient(ellipse 90% 60% at 50% 0%, rgba(255,255,255,0.14) 0%, transparent 60%), ${bg}`,
      }}
    >
      {/* Subtle geometric foil border */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-3 rounded-md border"
        style={{ borderColor: `${foilTop}55` }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-[18px] rounded-sm border"
        style={{ borderColor: `${foilTop}28` }}
      />

      {/* Distinct motif per upcoming edition */}
      {book.coverVisual.motif === 'lapis-arch' ? (
        <svg
          aria-hidden="true"
          viewBox="0 0 200 260"
          className="pointer-events-none absolute inset-0 h-full w-full opacity-25"
        >
          <path
            d="M42 260 V110 C42 62 72 34 100 24 C128 34 158 62 158 110 V260"
            fill="none"
            stroke={foilTop}
            strokeWidth="1.2"
          />
          <path
            d="M58 260 V116 C58 78 79 54 100 44 C121 54 142 78 142 116 V260"
            fill="none"
            stroke={foilTop}
            strokeWidth="0.7"
          />
          <circle cx="100" cy="86" r="18" fill="none" stroke={foilTop} strokeWidth="0.9" />
        </svg>
      ) : (
        <svg
          aria-hidden="true"
          viewBox="0 0 200 260"
          className="pointer-events-none absolute inset-0 h-full w-full opacity-22"
        >
          <rect
            x="48"
            y="48"
            width="104"
            height="104"
            fill="none"
            stroke={foilTop}
            strokeWidth="0.9"
            transform="rotate(45 100 100)"
          />
          <rect
            x="64"
            y="64"
            width="72"
            height="72"
            fill="none"
            stroke={foilTop}
            strokeWidth="0.8"
          />
          <line x1="36" y1="204" x2="164" y2="204" stroke={foilTop} strokeWidth="0.8" />
        </svg>
      )}

      {/* Fixed small crest mark on top of every cover */}
      <div className="relative z-10 flex items-center justify-between text-[11px] font-medium tracking-wide opacity-90">
        <span className="font-mono-num" style={{ color: foilTop }}>
          {book.orderNumber}
        </span>
        <span style={{ color: foilTop }}>قريباً</span>
      </div>

      <div className="relative z-10 text-center">
        <h3 className="font-display text-2xl font-bold leading-snug text-white sm:text-[26px]">
          {book.title}
        </h3>
        <div
          aria-hidden="true"
          className="mx-auto my-3 h-[1px] w-12"
          style={{
            background: `linear-gradient(to left, transparent, ${foilTop}, transparent)`,
          }}
        />
        <p className="text-xs leading-relaxed text-white/80">
          هوية {book.palette.nameAr}
        </p>
      </div>

      <div className="relative z-10 flex flex-col items-center gap-1 text-[11px] text-white/75">
        <span
          className="h-1.5 w-8 rounded-full"
          style={{ background: `linear-gradient(to left, ${foilBottom}, ${foilTop})` }}
        />
        <span>{book.author}</span>
      </div>
    </div>
  );
}

export function LibraryView({
  user,
  authLoading,
  theme,
  bookProgress,
  lastBookId,
  onOpenBook,
  onToggleTheme,
  onSignIn,
  onSignOut,
}: LibraryViewProps) {
  const [filter, setFilter] = useState<'all' | 'available' | 'coming-soon'>('all');
  const [previewBook, setPreviewBook] = useState<LibraryBookEntry | null>(null);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);

  // Live theme preview: shifts the entire gallery room to the selected upcoming book's palette
  useEffect(() => {
    const activePalette = previewBook ? previewBook.palette : LIBRARY_HOME_PALETTE;
    applyBookThemePalette(activePalette, theme);
  }, [previewBook, theme]);

  const primaryBook =
    LIBRARY_BOOKS.find((b) => b.id === lastBookId && b.status === 'available') ??
    LIBRARY_BOOKS[0];
  const primaryPage = bookProgress[primaryBook.id] ?? 1;
  const primaryTotal = primaryBook.totalPages ?? TOTAL_PAGES;
  const primaryPercent =
    primaryPage <= 1 ? 0 : Math.min(100, Math.round((primaryPage / primaryTotal) * 100));
  const primaryChapter =
    primaryBook.id === DEFAULT_BOOK_ID ? getChapterForPage(primaryPage) : null;
  const primaryRemaining =
    primaryBook.id === DEFAULT_BOOK_ID ? estimateRemainingReadingMinutes(primaryPage) : 0;
  const primaryPageLabel =
    primaryBook.id === DEFAULT_BOOK_ID ? getPrintedPageLabel(primaryPage) : String(primaryPage);

  const filteredBooks = LIBRARY_BOOKS.filter((b) =>
    filter === 'all' ? true : b.status === filter
  );

  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div
      dir="rtl"
      className="reading-stage fixed inset-0 overflow-y-auto quiet-scroll text-[var(--ink)] transition-colors duration-300"
    >
      {/* Clean 3-zone Top Bar matching the editorial contract */}
      <header className="sticky top-0 z-40 border-b border-[var(--border-hairline)] bg-[var(--surface)] pt-[env(safe-area-inset-top)] backdrop-blur-2xl">
        <div className="brass-hairline-top pointer-events-none h-[1.5px] w-full" />
        <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between gap-8 px-[max(1rem,var(--safe-x))] sm:px-[max(1.5rem,var(--safe-x))] lg:px-[max(2rem,var(--safe-x))]">
          {/* Zone 1: Fixed Publisher Crest + Library Wordmark */}
          <button
            type="button"
            onClick={() => {
              setPreviewBook(null);
              scrollToSection('library-top');
            }}
            className="group flex shrink-0 items-center gap-2.5 whitespace-nowrap rounded-lg py-0.5 transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--accent)]"
          >
            <PublisherCrest className="h-8 w-8" />
            <span className="font-display text-lg font-bold whitespace-nowrap text-[var(--ink)] sm:text-xl">
              {LIBRARY_BRAND.title}
            </span>
          </button>

          {/* Zone 2: Concise single-line navigation links */}
          <nav
            aria-label="أقسام المكتبة"
            className="hidden items-center gap-7 text-sm font-medium text-[var(--ink-muted)] md:flex"
          >
            <button
              type="button"
              onClick={() => scrollToSection('library-shelf')}
              className="whitespace-nowrap shrink-0 transition-colors hover:text-[var(--ink)]"
            >
              الإصدارات
            </button>
            <button
              type="button"
              onClick={() => {
                setFilter('coming-soon');
                scrollToSection('library-shelf');
              }}
              className="whitespace-nowrap shrink-0 transition-colors hover:text-[var(--ink)]"
            >
              قريباً
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('library-about')}
              className="whitespace-nowrap shrink-0 transition-colors hover:text-[var(--ink)]"
            >
              عن المكتبة
            </button>
          </nav>

          {/* Zone 3: Single primary action (Sign In / Account) */}
          <div className="relative shrink-0">
            {authLoading ? (
              <div className="h-9 w-24 animate-pulse rounded-xl bg-[var(--accent-soft)]" />
            ) : user ? (
              <>
                <button
                  type="button"
                  onClick={() => setAccountMenuOpen((v) => !v)}
                  aria-expanded={accountMenuOpen}
                  className="flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-2.5 py-1.5 text-sm font-medium text-[var(--ink)] transition-colors hover:border-[var(--accent)]"
                >
                  {user.photoURL ? (
                    <img
                      src={user.photoURL}
                      alt={user.displayName || 'حساب القارئ'}
                      referrerPolicy="no-referrer"
                      className="h-7 w-7 rounded-full object-cover ring-1 ring-[var(--border-strong)]"
                    />
                  ) : (
                    <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
                      <UserIcon className="h-4 w-4" />
                    </span>
                  )}
                  <span className="hidden max-w-[110px] truncate sm:inline">
                    {user.displayName?.split(' ')[0] || 'حسابي'}
                  </span>
                </button>
                <AnimatePresence>
                  {accountMenuOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: -6, scale: 0.96 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -4, scale: 0.97 }}
                      transition={{ duration: 0.16 }}
                      className="luxury-panel absolute left-0 top-12 z-50 w-56 overflow-hidden rounded-2xl p-2"
                    >
                      <div className="border-b border-[var(--border-hairline)] px-3 py-2.5">
                        <p className="truncate text-sm font-semibold text-[var(--ink)]">
                          {user.displayName || 'قارئ'}
                        </p>
                        <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                          حساب موحّد لجميع الكتب
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          onSignOut();
                        }}
                        className="mt-1 flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-medium text-[var(--ink)] transition-colors hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]"
                      >
                        <LogOut className="h-4 w-4" />
                        تسجيل الخروج
                      </button>
                    </motion.div>
                  )}
                </AnimatePresence>
              </>
            ) : (
              <button
                type="button"
                onClick={onSignIn}
                className="btn-brass shrink-0 whitespace-nowrap rounded-xl px-4 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
              >
                تسجيل الدخول
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Active live-identity preview ribbon when inspecting an upcoming edition's palette */}
      <AnimatePresence>
        {previewBook && (
          <motion.div
            key="preview-ribbon"
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.18 }}
            className="border-b border-[var(--border-hairline)] bg-[var(--accent-soft)]"
          >
            <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-3 px-[max(1rem,var(--safe-x))] py-2.5 text-sm sm:px-[max(1.5rem,var(--safe-x))] lg:px-[max(2rem,var(--safe-x))]">
              <div className="flex items-center gap-2.5">
                <span
                  aria-hidden="true"
                  className="h-3 w-3 shrink-0 rounded-full ring-1 ring-black/15"
                  style={{ backgroundColor: previewBook.palette.swatchHex }}
                />
                <span className="font-medium text-[var(--ink)]">
                  معاينة هوية «{previewBook.title}» — {previewBook.palette.nameAr} مع بقاء الشعار ثابتاً
                </span>
              </div>
              <button
                type="button"
                onClick={() => setPreviewBook(null)}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--border-strong)] bg-[var(--surface-solid)] px-3 py-1 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
              >
                <X className="h-3.5 w-3.5" />
                العودة لهوية المكتبة
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <main
        id="library-top"
        className="mx-auto max-w-[1200px] px-[max(1rem,var(--safe-x))] pb-20 pt-8 sm:px-[max(1.5rem,var(--safe-x))] sm:pt-12 lg:px-[max(2rem,var(--safe-x))]"
      >
        {/* Featured / Continue Reading Hero Split */}
        <section className="grid items-center gap-10 border-b border-[var(--border-hairline)] pb-12 sm:pb-16 lg:grid-cols-12 lg:gap-12">
          <div className="order-2 flex flex-col items-start lg:order-1 lg:col-span-7">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[var(--ink-muted)]">
              <span>{LIBRARY_BRAND.subtitle}</span>
              <span aria-hidden="true">·</span>
              <span>{primaryBook.edition}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-num">{primaryBook.year}</span>
            </div>

            <h1 className="font-display mt-4 text-balance text-3xl font-bold leading-tight text-[var(--ink)] sm:text-5xl">
              {primaryPage > 1 ? `تابع قراءة «${primaryBook.title}»` : `مكتبة الإصدارات الرقمية`}
            </h1>

            <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-[var(--ink-muted)] sm:text-base">
              {primaryPage > 1 && primaryChapter
                ? `توقفت عند فصل «${primaryChapter.title}» (${
                    primaryPage >= 6 && primaryPage <= 85
                      ? `صفحة ${primaryPageLabel}`
                      : primaryPageLabel
                  }). ${primaryBook.summary}`
                : LIBRARY_BRAND.description}
            </p>

            {/* Real reading progress bar (visible only when the book has saved progress) */}
            {primaryPage > 1 && (
              <div className="mt-6 w-full max-w-md">
                <div className="flex items-center justify-between text-xs text-[var(--ink-muted)]">
                  <span>تقدّم القراءة</span>
                  <span className="font-mono-num font-semibold text-[var(--ink)]">
                    {primaryPercent}%
                    {primaryRemaining > 0 ? ` · نحو ${primaryRemaining} دقيقة متبقية` : ''}
                  </span>
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--border-hairline)]">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${primaryPercent}%`,
                      marginRight: 0,
                      marginLeft: 'auto',
                      background: 'linear-gradient(to left, var(--brass-bottom), var(--brass-top))',
                    }}
                  />
                </div>
              </div>
            )}

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={() => onOpenBook(primaryBook.id)}
                className="btn-brass inline-flex h-11 items-center gap-2 whitespace-nowrap rounded-xl px-6 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
              >
                <BookOpen className="h-4 w-4" />
                {primaryPage > 1 ? 'متابعة القراءة' : 'ابدأ قراءة يبقى الأثر'}
              </motion.button>

              <button
                type="button"
                onClick={() => scrollToSection('library-shelf')}
                className="inline-flex h-11 items-center gap-2 whitespace-nowrap rounded-xl border border-[var(--border-strong)] bg-[var(--surface-solid)] px-5 text-sm font-semibold text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
              >
                تصفح الإصدارات
                <ArrowLeft className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Dominant visual anchor: 3D-framed cover of the primary book */}
          <div className="order-1 flex justify-center lg:order-2 lg:col-span-5">
            <motion.button
              type="button"
              whileHover={{ y: -4, rotateY: -3 }}
              whileTap={{ scale: 0.98 }}
              transition={{ type: 'spring', stiffness: 320, damping: 28 }}
              onClick={() => onOpenBook(primaryBook.id)}
              aria-label={`فتح كتاب ${primaryBook.title}`}
              className="group relative w-[220px] shrink-0 overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-solid)] shadow-[0_34px_70px_-20px_rgba(0,0,0,0.3)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--accent)] sm:w-[260px]"
            >
              {primaryBook.coverThumbUrl ? (
                <img
                  src={primaryBook.coverThumbUrl}
                  alt={`غلاف كتاب ${primaryBook.title}`}
                  referrerPolicy="no-referrer"
                  className="aspect-[1043/1451] w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.02]"
                />
              ) : (
                <div className="flex aspect-[1043/1451] w-full items-center justify-center bg-[var(--surface-elevated)] text-sm text-[var(--ink-muted)]">
                  {primaryBook.title}
                </div>
              )}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 right-0 w-3 bg-gradient-to-l from-black/22 to-transparent"
              />
            </motion.button>
          </div>
        </section>

        {/* Bookshelf & Toolbar */}
        <section id="library-shelf" className="scroll-mt-24 pt-12 sm:pt-16">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="font-display text-2xl font-bold text-[var(--ink)] sm:text-3xl">
                رف الإصدارات
              </h2>
              <p className="mt-1.5 text-sm text-[var(--ink-muted)]">
                كل كتاب يحتفظ بألوان هويته الخاصة، بينما يبقى شعار المكتبة ثابتاً في كل صفحة.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {/* Interactive segmented filter */}
              <div
                role="tablist"
                aria-label="تصفية الإصدارات"
                className="flex items-center gap-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] p-1"
              >
                {[
                  { id: 'all' as const, label: 'الكل' },
                  { id: 'available' as const, label: 'متاح الآن' },
                  { id: 'coming-soon' as const, label: 'قريباً' },
                ].map((tab) => {
                  const active = filter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setFilter(tab.id)}
                      className={cn(
                        'whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors',
                        active
                          ? 'bg-[var(--surface-solid)] text-[var(--ink)] shadow-xs'
                          : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                      )}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {/* Light / Dark theme toggle in shelf toolbar (outside top header contract) */}
              <button
                type="button"
                onClick={onToggleTheme}
                aria-label={theme === 'light' ? 'الوضع الليلي' : 'الوضع النهاري'}
                title={theme === 'light' ? 'الوضع الليلي' : 'الوضع النهاري'}
                className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 text-xs font-medium text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
              >
                {theme === 'light' ? (
                  <>
                    <Moon className="h-3.5 w-3.5" />
                    <span>ليلي</span>
                  </>
                ) : (
                  <>
                    <Sun className="h-3.5 w-3.5" />
                    <span>نهاري</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Shelf Grid — open editorial layout without nested boxes */}
          <div className="mt-10 grid grid-cols-1 gap-x-8 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">
            {filteredBooks.map((book) => {
              const isAvailable = book.status === 'available';
              const page = bookProgress[book.id] ?? 1;
              const total = book.totalPages ?? TOTAL_PAGES;
              const pct = isAvailable && page > 1 ? Math.min(100, Math.round((page / total) * 100)) : 0;
              const isPreviewing = previewBook?.id === book.id;

              return (
                <article
                  key={book.id}
                  className="group flex flex-col"
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (isAvailable) {
                        onOpenBook(book.id);
                      } else {
                        setPreviewBook((prev) => (prev?.id === book.id ? null : book));
                      }
                    }}
                    className="block w-full text-right focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--accent)]"
                  >
                    {isAvailable && book.coverThumbUrl ? (
                      <div className="relative overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-solid)] shadow-[0_24px_48px_-18px_rgba(0,0,0,0.26)] transition-transform duration-300 ease-out group-hover:-translate-y-1">
                        <img
                          src={book.coverThumbUrl}
                          alt={`غلاف كتاب ${book.title}`}
                          referrerPolicy="no-referrer"
                          className="aspect-[1043/1451] w-full object-cover"
                        />
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-y-0 right-0 w-2.5 bg-gradient-to-l from-black/22 to-transparent"
                        />
                      </div>
                    ) : (
                      <UpcomingBookCover book={book} theme={theme} />
                    )}
                  </button>

                  {/* Clean unboxed metadata */}
                  <div className="mt-4 flex items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
                    <div className="flex items-center gap-2">
                      <span className="font-mono-num">{book.orderNumber}</span>
                      <span aria-hidden="true">·</span>
                      <span>{isAvailable ? 'متاح للقراءة' : 'قريباً'}</span>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          aria-hidden="true"
                          className="h-2.5 w-2.5 rounded-full ring-1 ring-black/15"
                          style={{ backgroundColor: book.palette.swatchHex }}
                        />
                        {book.palette.nameAr}
                      </span>
                    </div>
                  </div>

                  <h3 className="font-display mt-2 text-xl font-bold text-[var(--ink)]">
                    {book.title}
                  </h3>
                  <p className="mt-1 text-sm text-[var(--ink-muted)]">{book.subtitle}</p>

                  {isAvailable && pct > 0 && (
                    <div className="mt-3">
                      <div className="flex items-center justify-between text-[11px] text-[var(--ink-muted)]">
                        <span>صفحة {getPrintedPageLabel(page)}</span>
                        <span className="font-mono-num font-semibold text-[var(--ink)]">{pct}%</span>
                      </div>
                      <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-[var(--border-hairline)]">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${pct}%`,
                            marginRight: 0,
                            marginLeft: 'auto',
                            background: 'linear-gradient(to left, var(--brass-bottom), var(--brass-top))',
                          }}
                        />
                      </div>
                    </div>
                  )}

                  <div className="mt-4 flex items-center gap-2.5 pt-1">
                    {isAvailable ? (
                      <button
                        type="button"
                        onClick={() => onOpenBook(book.id)}
                        className="btn-brass inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-xl px-4 text-xs font-semibold"
                      >
                        <BookOpen className="h-3.5 w-3.5" />
                        {page > 1 ? 'متابعة القراءة' : 'قراءة الكتاب'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewBook((prev) => (prev?.id === book.id ? null : book))
                        }
                        className={cn(
                          'inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-xl px-4 text-xs font-semibold transition-colors',
                          isPreviewing
                            ? 'btn-brass'
                            : 'border border-[var(--border-strong)] bg-[var(--surface-solid)] text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent)]'
                        )}
                      >
                        {isPreviewing ? (
                          <>
                            <Eye className="h-3.5 w-3.5" />
                            الهوية مفعّلة الآن
                          </>
                        ) : (
                          <>
                            <Palette className="h-3.5 w-3.5" />
                            معاينة هوية الكتاب
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* Quiet Editorial Overview of How the Library Works */}
        <section
          id="library-about"
          className="scroll-mt-24 mt-16 border-t border-[var(--border-hairline)] pt-12 sm:mt-20 sm:pt-14"
        >
          <div className="grid gap-10 lg:grid-cols-12">
            <div className="lg:col-span-5">
              <h2 className="font-display text-2xl font-bold text-[var(--ink)]">
                بنية مكتبة قابلة للنمو
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-[var(--ink-muted)]">
                كل كتاب جديد يُضاف كملف بيانات مستقل داخل نفس محرّك القراءة ثلاثي الأبعاد، فتظهر
                له هويته اللونية الخاصة مع بقاء الشعار وتجربة القراءة موحّدة عبر جميع الإصدارات.
              </p>
            </div>

            <dl className="divide-y divide-[var(--border-hairline)] border-t border-b border-[var(--border-hairline)] lg:col-span-7">
              {[
                {
                  index: '01',
                  title: 'شعار ثابت يجمع الإصدارات',
                  detail: 'يظهر الشعار نفسه في المكتبة وداخل كل كتاب، بينما يتبدل عنوان الكتاب فقط.',
                },
                {
                  index: '02',
                  title: 'هوية لونية مستقلّة لكل كتاب',
                  detail: 'تتغيّر الخلفية والأزرار وشريط التقدّم وبطاقات المشاركة تلقائياً عند فتح أي كتاب.',
                },
                {
                  index: '03',
                  title: 'حفظ منفصل لكل كتاب',
                  detail: 'صفحة التوقف، الإشارات المرجعية، والملاحظات، وحزمة القراءة دون إنترنت تُفصَل بمعرّف الكتاب.',
                },
              ].map((item) => (
                <div key={item.index} className="flex gap-4 py-4">
                  <span className="font-mono-num shrink-0 pt-0.5 text-xs font-medium text-[var(--accent)]">
                    {item.index}
                  </span>
                  <div>
                    <dt className="text-sm font-semibold text-[var(--ink)]">{item.title}</dt>
                    <dd className="mt-1 text-xs leading-relaxed text-[var(--ink-muted)] sm:text-sm">
                      {item.detail}
                    </dd>
                  </div>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <footer className="mt-16 flex flex-col items-center justify-between gap-3 border-t border-[var(--border-hairline)] pt-6 text-xs text-[var(--ink-muted)] sm:flex-row">
          <div className="flex items-center gap-2.5">
            <PublisherCrest className="h-5 w-5" />
            <span>
              {LIBRARY_BRAND.title} · {LIBRARY_BRAND.author}
            </span>
          </div>
          <span>جميع الإصدارات متاحة بوضعَي القراءة النهاري والليلي</span>
        </footer>
      </main>
    </div>
  );
}
