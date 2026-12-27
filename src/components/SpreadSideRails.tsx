import { useState, useRef, useEffect, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import type { User } from 'firebase/auth';
import {
  BookOpen,
  LayoutGrid,
  Bookmark,
  Info,
  LogOut,
  LogIn,
  User as UserIcon,
  Maximize2,
  QrCode,
  Smartphone,
  Volume2,
  VolumeX,
  Moon,
  Sun,
  ZoomIn,
  ZoomOut,
  ChevronRight,
  ChevronLeft,
  Library,
} from 'lucide-react';
import { BookLogo } from './BookLogo';
import { getBookChapterForPage, getBookTotalPages } from '../lib/bookPagination';
import { DEFAULT_BOOK_ID, getBookById } from '../data/library';
import type { LibraryBookEntry, ThemeMode } from '../types';
import { cn } from '../lib/cn';

interface RightSpreadRailProps {
  user: User | null;
  authLoading: boolean;
  bookmarkCount: number;
  activeOverlay: 'none' | 'toc' | 'thumbnails' | 'bookmarks' | 'info';
  onOpenToc: () => void;
  onOpenThumbnails: () => void;
  onOpenBookmarks: () => void;
  onOpenInfo: () => void;
  onSignIn: () => void;
  onSignOut: () => void;
  onGoHome: () => void;
  onBackToLibrary?: () => void;
}

interface LeftSpreadRailProps {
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

/**
 * Museum-grade vertical RIGHT rail (RTL start edge) for open 2-page spreads:
 *  - Top: Octagonal brass crest with compact «يبقى الأثر» cover signature underneath
 *  - Middle: Vertical editorial navigation tabs with shared layoutId spring indicator
 *  - Bottom: Reader Google account avatar / sign-in trigger
 */
export function RightSpreadRail({
  user,
  authLoading,
  bookmarkCount,
  activeOverlay,
  onOpenToc,
  onOpenThumbnails,
  onOpenBookmarks,
  onOpenInfo,
  onSignIn,
  onSignOut,
  onGoHome,
  onBackToLibrary,
}: RightSpreadRailProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [menuOpen]);

  const navItems = [
    ...(onBackToLibrary
      ? [{ id: 'library' as const, label: 'المكتبة', icon: Library, onClick: onBackToLibrary }]
      : []),
    { id: 'toc' as const, label: 'الفهرس', icon: BookOpen, onClick: onOpenToc },
    { id: 'thumbnails' as const, label: 'الصفحات', icon: LayoutGrid, onClick: onOpenThumbnails },
    {
      id: 'bookmarks' as const,
      label: 'الإشارات',
      icon: Bookmark,
      onClick: onOpenBookmarks,
      count: bookmarkCount,
    },
    { id: 'info' as const, label: 'الكتاب', icon: Info, onClick: onOpenInfo },
  ];

  return (
    <aside
      aria-label="قائمة الكتاب الرئيسية"
      className="pointer-events-auto relative z-40 flex h-full w-[60px] shrink-0 flex-col items-center justify-between border-l border-[var(--border-hairline)] bg-[var(--surface)] py-1.5 backdrop-blur-2xl [@media(min-height:540px)]:w-[76px] [@media(min-height:540px)]:py-3.5"
    >
      {/* Subtle vertical brass edge light catch */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-12 left-0 w-[1px] bg-gradient-to-b from-transparent via-[var(--brass-top)]/45 to-transparent"
      />

      {/* Top: Stacked Brand Emblem + Small Title */}
      <button
        type="button"
        onClick={onGoHome}
        title="العودة إلى غلاف الكتاب"
        aria-label="العودة إلى غلاف الكتاب"
        className="flex w-full shrink-0 flex-col items-center justify-center rounded-xl px-1 py-0.5 transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] [@media(min-height:540px)]:py-1.5"
      >
        <BookLogo orientation="stacked" />
      </button>

      {/* Hairline divider */}
      <div className="my-0.5 h-[1px] w-8 shrink-0 bg-[var(--border-hairline)] [@media(min-height:540px)]:my-2 [@media(min-height:540px)]:w-9" />

      {/* Middle: Vertical Page Navigation Icons */}
      <nav
        aria-label="أقسام القارئ"
        className="quiet-scroll flex min-h-0 w-full flex-1 flex-col items-center overflow-y-auto px-1.5 py-0.5 [@media(min-height:540px)]:py-1"
      >
        <div className="my-auto flex w-full flex-col items-center gap-0.5 [@media(min-height:540px)]:gap-1.5">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = item.id !== 'library' && activeOverlay === item.id;
          return (
            <motion.button
              key={item.id}
              type="button"
              whileTap={{ scale: 0.93 }}
              onClick={item.onClick}
              title={item.label}
              aria-label={item.label}
              className={cn(
                'relative flex w-full shrink-0 flex-col items-center justify-center gap-1 rounded-xl px-1 py-1 text-[10px] font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-[var(--accent)] [@media(min-height:420px)]:py-1.5 [@media(min-height:540px)]:py-2.5',
                isActive
                  ? 'text-[var(--accent)]'
                  : 'text-[var(--ink-muted)] hover:bg-[var(--accent-soft)]/50 hover:text-[var(--ink)]'
              )}
            >
              {isActive && (
                <motion.span
                  layoutId="rail-nav-active-pill"
                  transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                  className="absolute inset-0 -z-0 rounded-xl border border-[var(--accent)]/25 bg-[var(--accent-soft)]"
                />
              )}
              <span className="relative z-10 flex items-center justify-center">
                <Icon className="h-[18px] w-[18px] [@media(min-height:540px)]:h-[19px] [@media(min-height:540px)]:w-[19px]" strokeWidth={1.75} />
                {item.count !== undefined && item.count > 0 && (
                  <span className="font-mono-num absolute -top-1.5 -left-2 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[9px] font-bold text-white shadow-xs dark:text-[#161009]">
                    {item.count}
                  </span>
                )}
              </span>
              <span className="relative z-10 hidden leading-none [@media(min-height:540px)]:inline">
                {item.label}
              </span>
            </motion.button>
          );
        })}
        </div>
      </nav>

      {/* Hairline divider */}
      <div className="my-0.5 h-[1px] w-8 shrink-0 bg-[var(--border-hairline)] [@media(min-height:540px)]:my-2 [@media(min-height:540px)]:w-9" />

      {/* Bottom: Account / Google Sign-In */}
      <div ref={menuRef} className="relative flex w-full shrink-0 flex-col items-center px-2 pt-0 [@media(min-height:540px)]:pt-0.5">
        {authLoading ? (
          <div className="h-10 w-10 animate-pulse rounded-full bg-[var(--accent-soft)]" />
        ) : user ? (
          <>
            <motion.button
              type="button"
              whileTap={{ scale: 0.93 }}
              onClick={() => setMenuOpen((v) => !v)}
              aria-expanded={menuOpen}
              aria-label="حساب القارئ"
              title={user.displayName || 'حسابي'}
              className="flex flex-col items-center gap-1 rounded-xl p-1 transition-colors hover:bg-[var(--accent-soft)]/50 focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
            >
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={user.displayName || 'حساب القارئ'}
                  referrerPolicy="no-referrer"
                  className="h-9 w-9 rounded-full object-cover ring-1 ring-[var(--border-strong)]"
                />
              ) : (
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent)] ring-1 ring-[var(--accent)]/30">
                  <UserIcon className="h-4 w-4" />
                </span>
              )}
              <span className="max-w-[58px] truncate text-[10px] font-medium text-[var(--ink-muted)]">
                {user.displayName?.split(' ')[0] || 'حسابي'}
              </span>
            </motion.button>

            <AnimatePresence>
              {menuOpen && (
                <motion.div
                  initial={{ opacity: 0, x: 8, scale: 0.96 }}
                  animate={{ opacity: 1, x: 0, scale: 1 }}
                  exit={{ opacity: 0, x: 6, scale: 0.96 }}
                  transition={{ type: 'spring', stiffness: 420, damping: 30 }}
                  className="luxury-panel absolute right-[72px] bottom-0 z-50 w-56 origin-bottom-right overflow-hidden rounded-2xl p-2"
                >
                  <div className="border-b border-[var(--border-hairline)] px-3 py-2.5 text-right">
                    <p className="truncate text-sm font-semibold text-[var(--ink)]">
                      {user.displayName || 'قارئ'}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-[var(--ink-muted)]">
                      المزامنة السحابية مفعّلة
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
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
          <motion.button
            type="button"
            whileTap={{ scale: 0.93 }}
            onClick={onSignIn}
            title="تسجيل الدخول بحساب Google لحفظ مكان القراءة"
            aria-label="تسجيل الدخول"
            className="flex w-full flex-col items-center gap-1 rounded-xl px-1 py-0.5 text-[10px] font-semibold text-[var(--accent)] transition-colors hover:bg-[var(--accent-soft)] focus-visible:outline-2 focus-visible:outline-[var(--accent)] [@media(min-height:540px)]:py-2"
          >
            <span className="btn-brass flex h-8 w-8 items-center justify-center rounded-xl [@media(min-height:540px)]:h-9 [@media(min-height:540px)]:w-9">
              <LogIn className="h-4 w-4" strokeWidth={2.1} />
            </span>
            <span className="hidden [@media(min-height:540px)]:inline">دخول</span>
          </motion.button>
        )}
      </div>
    </aside>
  );
}

/**
 * Museum-grade vertical LEFT rail (RTL end edge) for open 2-page spreads:
 *  - Top: Brushed-brass Fullscreen trigger
 *  - Middle: Vertical curated utility stack (QR Share, Bookmark, Mobile Mode, Sound, Theme, Zoom)
 *  - Bottom: Tactile page navigation cluster (Prev arrow, live page/jump indicator, Next arrow)
 */
export function LeftSpreadRail({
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
}: LeftSpreadRailProps) {
  const [editingPage, setEditingPage] = useState(false);
  const [pageInput, setPageInput] = useState('');

  const activeBook = book ?? getBookById(DEFAULT_BOOK_ID);
  const totalPages = getBookTotalPages(activeBook);
  const isDefaultBook = activeBook?.id === DEFAULT_BOOK_ID;
  const activeChapter = getBookChapterForPage(activeBook, currentPage);
  const progressPercent = Math.round(((currentPage - 1) / Math.max(1, totalPages - 1)) * 100);

  const spreadDisplay = (() => {
    if (!isSpread || currentPage === 1 || (totalPages % 2 === 0 && currentPage === totalPages)) {
      return {
        primary: String(currentPage),
        total: String(totalPages),
      };
    }
    const rightPdf = currentPage % 2 === 0 ? currentPage : currentPage - 1;
    const leftPdf = Math.min(totalPages, rightPdf + 1);
    if (isDefaultBook && rightPdf >= 6 && leftPdf <= 85) {
      return {
        primary: `${rightPdf - 5}–${leftPdf - 5}`,
        total: String(activeBook?.printedPagesCount ?? totalPages),
      };
    }
    return {
      primary: rightPdf === leftPdf ? String(rightPdf) : `${rightPdf}–${leftPdf}`,
      total: String(totalPages),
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

  const railBtn =
    'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[var(--ink-muted)] transition-colors duration-150 hover:bg-[var(--accent-soft)] hover:text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]';

  return (
    <aside
      aria-label="أدوات القراءة والتقليب"
      className="pointer-events-auto relative z-40 flex h-full w-[60px] shrink-0 flex-col items-center justify-between border-r border-[var(--border-hairline)] bg-[var(--surface)] py-1.5 backdrop-blur-2xl [@media(min-height:540px)]:w-[76px] [@media(min-height:540px)]:py-3.5"
    >
      {/* Subtle vertical brass edge light catch */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-12 right-0 w-[1px] bg-gradient-to-b from-transparent via-[var(--brass-top)]/45 to-transparent"
      />

      {/* Top: Brushed-Brass Fullscreen Button */}
      <div className="flex shrink-0 flex-col items-center gap-0.5 [@media(min-height:540px)]:gap-1">
        <motion.button
          type="button"
          whileTap={{ scale: 0.92 }}
          onClick={onToggleFullscreen}
          aria-label="ملء الشاشة"
          title="ملء الشاشة — الصفحات فقط (F)"
          className="btn-brass flex h-8 w-8 items-center justify-center rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] [@media(min-height:540px)]:h-10 [@media(min-height:540px)]:w-10"
        >
          <Maximize2 className="h-[16px] w-[16px] [@media(min-height:540px)]:h-[18px] [@media(min-height:540px)]:w-[18px]" strokeWidth={2.2} />
        </motion.button>
        <span className="hidden text-[9.5px] font-semibold text-[var(--accent)] [@media(min-height:540px)]:inline">
          ملء
        </span>
      </div>

      {/* Hairline divider */}
      <div className="my-0.5 h-[1px] w-8 shrink-0 bg-[var(--border-hairline)] [@media(min-height:540px)]:my-2 [@media(min-height:540px)]:w-9" />

      {/* Middle: Vertically Organized Premium Utility Controls */}
      <div className="quiet-scroll flex min-h-0 w-full flex-1 flex-col items-center overflow-y-auto px-1 py-0.5 [@media(min-height:540px)]:py-1">
        <div className="my-auto flex w-full flex-col items-center gap-0 [@media(min-height:420px)]:gap-0.5 [@media(min-height:540px)]:gap-1">
        {activeBook?.showShareQr !== false && (
          <motion.button
            type="button"
            whileTap={{ scale: 0.92 }}
            onClick={onOpenShare}
            aria-label="مشاركة الكتاب ورمز QR"
            title="مشاركة الرابط ورمز QR"
            className={cn(railBtn, 'h-7 w-7 [@media(min-height:420px)]:h-8 [@media(min-height:420px)]:w-8 [@media(min-height:540px)]:h-9 [@media(min-height:540px)]:w-9')}
          >
            <QrCode className="h-[16px] w-[16px] [@media(min-height:420px)]:h-[17px] [@media(min-height:420px)]:w-[17px] [@media(min-height:540px)]:h-[18px] [@media(min-height:540px)]:w-[18px]" strokeWidth={1.85} />
          </motion.button>
        )}

        <motion.button
          type="button"
          whileTap={{ scale: 0.92 }}
          onClick={onToggleBookmark}
          aria-label={isBookmarked ? 'إزالة الإشارة المرجعية' : 'إضافة إشارة مرجعية'}
          title={isBookmarked ? 'إزالة الإشارة (B)' : 'حفظ الصفحة (B)'}
          className={cn(
            railBtn,
            'h-7 w-7 [@media(min-height:420px)]:h-8 [@media(min-height:420px)]:w-8 [@media(min-height:540px)]:h-9 [@media(min-height:540px)]:w-9',
            isBookmarked && 'bg-[var(--accent-soft)] text-[var(--accent)]'
          )}
        >
          <Bookmark
            className={cn(
              'h-[16px] w-[16px] [@media(min-height:420px)]:h-[17px] [@media(min-height:420px)]:w-[17px] [@media(min-height:540px)]:h-[18px] [@media(min-height:540px)]:w-[18px]',
              isBookmarked && 'fill-current'
            )}
            strokeWidth={1.85}
          />
        </motion.button>

        <motion.button
          type="button"
          whileTap={{ scale: 0.92 }}
          onClick={onToggleViewMode}
          aria-label={
            isSpread ? 'التبديل إلى وضع الصفحة المفردة' : 'التبديل إلى وضع الصفحتين المتقابلتين'
          }
          title={isSpread ? 'وضع الصفحة المفردة' : 'وضع الصفحتين المتقابلتين'}
          className={cn(railBtn, 'h-7 w-7 [@media(min-height:420px)]:h-8 [@media(min-height:420px)]:w-8 [@media(min-height:540px)]:h-9 [@media(min-height:540px)]:w-9')}
        >
          {isSpread ? (
            <Smartphone className="h-[16px] w-[16px] [@media(min-height:420px)]:h-[17px] [@media(min-height:420px)]:w-[17px] [@media(min-height:540px)]:h-[18px] [@media(min-height:540px)]:w-[18px]" strokeWidth={1.85} />
          ) : (
            <BookOpen className="h-[16px] w-[16px] [@media(min-height:420px)]:h-[17px] [@media(min-height:420px)]:w-[17px] [@media(min-height:540px)]:h-[18px] [@media(min-height:540px)]:w-[18px]" strokeWidth={1.85} />
          )}
        </motion.button>

        <motion.button
          type="button"
          whileTap={{ scale: 0.92 }}
          onClick={onToggleSound}
          aria-label={soundEnabled ? 'كتم الصوت' : 'تفعيل الصوت'}
          title={soundEnabled ? 'كتم صوت الورق (M)' : 'تفعيل صوت الورق (M)'}
          className={cn(
            railBtn,
            'h-7 w-7 [@media(min-height:420px)]:h-8 [@media(min-height:420px)]:w-8 [@media(min-height:540px)]:h-9 [@media(min-height:540px)]:w-9',
            soundEnabled ? 'text-[var(--ink)]' : 'opacity-45'
          )}
        >
          {soundEnabled ? (
            <Volume2 className="h-[16px] w-[16px] [@media(min-height:420px)]:h-[17px] [@media(min-height:420px)]:w-[17px] [@media(min-height:540px)]:h-[18px] [@media(min-height:540px)]:w-[18px]" strokeWidth={1.85} />
          ) : (
            <VolumeX className="h-[16px] w-[16px] [@media(min-height:420px)]:h-[17px] [@media(min-height:420px)]:w-[17px] [@media(min-height:540px)]:h-[18px] [@media(min-height:540px)]:w-[18px]" strokeWidth={1.85} />
          )}
        </motion.button>

        <motion.button
          type="button"
          whileTap={{ scale: 0.92 }}
          onClick={onToggleTheme}
          aria-label={theme === 'light' ? 'الوضع الليلي' : 'الوضع النهاري'}
          title={theme === 'light' ? 'الوضع الليلي' : 'الوضع النهاري'}
          className={cn(railBtn, 'h-7 w-7 [@media(min-height:420px)]:h-8 [@media(min-height:420px)]:w-8 [@media(min-height:540px)]:h-9 [@media(min-height:540px)]:w-9')}
        >
          {theme === 'light' ? (
            <Moon className="h-[16px] w-[16px] [@media(min-height:420px)]:h-[17px] [@media(min-height:420px)]:w-[17px] [@media(min-height:540px)]:h-[18px] [@media(min-height:540px)]:w-[18px]" strokeWidth={1.85} />
          ) : (
            <Sun className="h-[16px] w-[16px] [@media(min-height:420px)]:h-[17px] [@media(min-height:420px)]:w-[17px] [@media(min-height:540px)]:h-[18px] [@media(min-height:540px)]:w-[18px]" strokeWidth={1.85} />
          )}
        </motion.button>

        {/* Zoom group hidden on very short landscape phones (pinch-to-zoom & double-tap remain active) */}
        <div className="my-1.5 hidden h-[1px] w-7 bg-[var(--border-hairline)] [@media(min-height:460px)]:block" />

        <motion.button
          type="button"
          whileTap={{ scale: 0.9 }}
          onClick={onZoomIn}
          disabled={zoom >= 2.5}
          aria-label="تكبير"
          title="تكبير (+)"
          className={cn(railBtn, 'hidden h-8 w-8 disabled:opacity-30 [@media(min-height:460px)]:flex')}
        >
          <ZoomIn className="h-4 w-4" strokeWidth={1.85} />
        </motion.button>

        <button
          type="button"
          onClick={onResetZoom}
          title="إعادة ضبط التكبير"
          className="font-mono-num hidden h-6 items-center justify-center rounded-md px-1.5 text-[10px] font-medium text-[var(--ink-muted)] transition-colors hover:bg-[var(--accent-soft)] hover:text-[var(--ink)] [@media(min-height:460px)]:flex"
        >
          {Math.round(zoom * 100)}%
        </button>

        <motion.button
          type="button"
          whileTap={{ scale: 0.9 }}
          onClick={onZoomOut}
          disabled={zoom <= 1}
          aria-label="تصغير"
          title="تصغير (-)"
          className={cn(railBtn, 'hidden h-8 w-8 disabled:opacity-30 [@media(min-height:460px)]:flex')}
        >
          <ZoomOut className="h-4 w-4" strokeWidth={1.85} />
        </motion.button>
        </div>
      </div>

      {/* Hairline divider */}
      <div className="my-0.5 h-[1px] w-8 shrink-0 bg-[var(--border-hairline)] [@media(min-height:540px)]:my-2 [@media(min-height:540px)]:w-9" />

      {/* Bottom: Luxury Sculpted Navigation Arrows & Live Page Jump */}
      <div
        className="flex w-full shrink-0 flex-col items-center gap-1 px-1 [@media(min-height:540px)]:gap-1.5 [@media(min-height:540px)]:px-2"
        title={saveStatusLabel || activeChapter.title}
      >
        <div className="flex w-full items-center justify-center gap-1">
          <motion.button
            type="button"
            whileTap={{ scale: 0.9 }}
            onClick={onPrev}
            disabled={currentPage <= 1}
            aria-label="الصفحة السابقة"
            title="السابقة (→)"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-elevated)] text-[var(--ink)] shadow-2xs transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-30 [@media(min-height:540px)]:h-8 [@media(min-height:540px)]:w-8"
          >
            <ChevronRight className="h-4 w-4" strokeWidth={2.2} />
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.9 }}
            onClick={onNext}
            disabled={currentPage >= totalPages}
            aria-label="الصفحة التالية"
            title="التالية (←)"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-elevated)] text-[var(--ink)] shadow-2xs transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-30 [@media(min-height:540px)]:h-8 [@media(min-height:540px)]:w-8"
          >
            <ChevronLeft className="h-4 w-4" strokeWidth={2.2} />
          </motion.button>
        </div>

        {editingPage ? (
          <form onSubmit={handlePageSubmit} className="w-full">
            <input
              id="rail-jump-page-number"
              name="railJumpPageNumber"
              type="number"
              min={1}
              max={totalPages}
              autoFocus
              value={pageInput}
              onChange={(e) => setPageInput(e.target.value)}
              onBlur={() => setEditingPage(false)}
              aria-label="أدخل رقم الصفحة"
              className="font-mono-num h-7 w-full rounded-lg border border-[var(--accent)] bg-[var(--surface-elevated)] px-1 text-center text-[11px] font-semibold text-[var(--ink)] focus:outline-none"
            />
          </form>
        ) : (
          <button
            type="button"
            onClick={openPageEditor}
            title="اضغط لإدخال رقم الصفحة"
            className="flex w-full flex-col items-center gap-0.5 rounded-lg py-0 transition-colors hover:bg-[var(--accent-soft)] [@media(min-height:540px)]:py-1"
          >
            <span className="font-mono-num text-[10px] font-bold leading-none text-[var(--ink)] [@media(min-height:540px)]:text-[11px] [@media(min-height:540px)]:leading-tight">
              {spreadDisplay.primary}
            </span>
            <span className="font-mono-num text-[8.5px] leading-none text-[var(--ink-muted)] [@media(min-height:540px)]:text-[9.5px] [@media(min-height:540px)]:leading-tight">
              / {spreadDisplay.total}
              <span className="hidden [@media(min-height:540px)]:inline"> · {progressPercent}%</span>
            </span>
          </button>
        )}
      </div>
    </aside>
  );
}

/**
 * Whisper-thin 2px brushed-brass reading progress hairline pinned along the top
 * edge of the spread viewport (right-to-left Arabic reading flow).
 */
export function SpreadTopProgressHairline({
  currentPage,
  totalPages = 90,
}: {
  currentPage: number;
  totalPages?: number;
}) {
  const safeTotal = Math.max(1, totalPages);
  const progressPercent = ((currentPage - 1) / Math.max(1, safeTotal - 1)) * 100;
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-x-0 top-0 z-50 h-[2.5px] bg-[var(--border-hairline)]/40"
    >
      <div
        className="h-full transition-all duration-300 ease-out"
        style={{
          width: `${progressPercent}%`,
          marginRight: 0,
          marginLeft: 'auto',
          background: 'linear-gradient(to left, var(--brass-bottom), var(--brass-top))',
        }}
      />
    </div>
  );
}
