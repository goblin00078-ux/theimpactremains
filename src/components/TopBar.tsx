import { useState, useRef, useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import type { User } from 'firebase/auth';
import {
  BookOpen,
  LayoutGrid,
  Bookmark,
  Info,
  LogOut,
  User as UserIcon,
  Menu,
  X,
  Download,
  QrCode,
  Smartphone,
  Library,
} from 'lucide-react';
import { BookLogo } from './BookLogo';
import { PWAInstallButton } from './PWAInstallButton';
import { DEFAULT_BOOK_ID, getBookById } from '../data/library';
import { cn } from '../lib/cn';
import { sanitizeSafeHttpUrl } from '../lib/sanitize';
import { useFocusTrap } from '../hooks/useFocusTrap';

interface TopBarProps {
  bookId?: string;
  user: User | null;
  authLoading: boolean;
  bookmarkCount: number;
  activeOverlay: 'none' | 'toc' | 'thumbnails' | 'bookmarks' | 'info';
  onOpenToc: () => void;
  onOpenThumbnails: () => void;
  onOpenBookmarks: () => void;
  onOpenInfo: () => void;
  onOpenShare: () => void;
  isSpread: boolean;
  canDownloadPdf?: boolean;
  onToggleViewMode: () => void;
  onSignIn: () => void;
  onSignOut: () => void;
  onGoHome: () => void;
  onBackToLibrary?: () => void;
}

export function TopBar({
  bookId = DEFAULT_BOOK_ID,
  user,
  authLoading,
  bookmarkCount,
  activeOverlay,
  onOpenToc,
  onOpenThumbnails,
  onOpenBookmarks,
  onOpenInfo,
  onOpenShare,
  isSpread,
  canDownloadPdf = true,
  onToggleViewMode,
  onSignIn,
  onSignOut,
  onGoHome,
  onBackToLibrary,
}: TopBarProps) {
  const book = getBookById(bookId) ?? getBookById(DEFAULT_BOOK_ID);
  const totalPages = book?.totalPages ?? 90;
  const pdfUrl = book?.pdfDownloadUrl ? sanitizeSafeHttpUrl(book.pdfDownloadUrl) : null;
  const pdfFilename = book?.pdfFilename || `${book?.slug ?? 'book'}.pdf`;
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const mobileSheetRef = useRef<HTMLDivElement>(null);

  useFocusTrap(mobileSheetRef, mobileMenuOpen);

  useEffect(() => {
    if (!menuOpen && !mobileMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuOpen && menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        setMobileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [menuOpen, mobileMenuOpen]);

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
    { id: 'info' as const, label: 'عن الكتاب', icon: Info, onClick: onOpenInfo },
  ];

  return (
    <>
      <header className="pointer-events-auto relative z-40 shrink-0 border-b border-[var(--border-hairline)] bg-[var(--surface)] pt-0 backdrop-blur-2xl">
        <div className="brass-hairline-top pointer-events-none h-[1.5px] w-full" />

        <div className="mx-auto flex h-12 max-w-[1440px] items-center justify-between gap-2 px-[max(0.75rem,var(--safe-x))] sm:h-[60px] sm:gap-8 sm:px-[max(1.5rem,var(--safe-x))] lg:px-[max(2rem,var(--safe-x))]">
          {/* Zone 1: Single responsive BookLogo instance (prevents duplicate SVG gradient IDs) */}
          <button
            type="button"
            onClick={onGoHome}
            className="flex min-w-0 shrink rounded-lg py-0.5 text-right transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--accent)]"
            title="العودة إلى غلاف الكتاب"
          >
            <BookLogo />
          </button>

          {/* Zone 2: Refined Segmented Editorial Navigation with Shared layoutId Spring Highlight */}
          <nav
            aria-label="أقسام القارئ"
            className="hidden items-center gap-0.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)]/80 p-1 shadow-[inset_0_1px_0_rgba(255,255,255,0.5)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] md:flex"
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = item.id !== 'library' && activeOverlay === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={item.onClick}
                  className={cn(
                    'relative flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 py-1.5 text-sm font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-[var(--accent)]',
                    isActive
                      ? 'text-[var(--accent)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  )}
                >
                  {isActive && (
                    <motion.span
                      layoutId="nav-active-pill"
                      transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                      className="absolute inset-0 -z-0 rounded-lg border border-[var(--accent)]/20 bg-[var(--accent-soft)] shadow-xs"
                    />
                  )}
                  <Icon className="relative z-10 h-4 w-4 opacity-85" strokeWidth={1.75} />
                  <span className="relative z-10">{item.label}</span>
                  {item.count !== undefined && item.count > 0 && (
                    <span className="font-mono-num relative z-10 mr-0.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[10px] font-bold text-white dark:text-[#161009]">
                      {item.count}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Desktop Sign-In / Account Menu */}
          <div ref={menuRef} className="relative hidden shrink-0 md:block">
            {authLoading ? (
              <div className="h-9 w-24 animate-pulse rounded-xl bg-[var(--accent-soft)]" />
            ) : user ? (
              <>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  onClick={() => setMenuOpen((v) => !v)}
                  aria-expanded={menuOpen}
                  className="flex shrink-0 items-center gap-2.5 whitespace-nowrap rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-2.5 py-1.5 text-sm font-medium text-[var(--ink)] shadow-xs transition-colors hover:border-[var(--accent)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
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
                  <span className="max-w-[110px] truncate">
                    {user.displayName?.split(' ')[0] || 'حسابي'}
                  </span>
                </motion.button>

                <AnimatePresence>
                  {menuOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: -6, scale: 0.96 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -4, scale: 0.97 }}
                      transition={{ type: 'spring', stiffness: 420, damping: 30 }}
                      className="luxury-panel absolute left-0 top-13 z-50 w-56 overflow-hidden rounded-2xl p-2"
                    >
                      <div className="border-b border-[var(--border-hairline)] px-3 py-2.5">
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
                whileTap={{ scale: 0.96 }}
                onClick={onSignIn}
                className="btn-brass shrink-0 whitespace-nowrap rounded-xl px-5 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
              >
                تسجيل الدخول
              </motion.button>
            )}
          </div>

          {/* Mobile compact actions */}
          <div className="flex shrink-0 items-center gap-0.5 sm:gap-1 md:hidden">
            <button
              type="button"
              onClick={onOpenToc}
              aria-label="الفهرس"
              className="hidden h-8 w-8 items-center justify-center rounded-xl text-[var(--ink)] transition-colors hover:bg-[var(--accent-soft)] min-[310px]:flex sm:h-9 sm:w-9"
            >
              <BookOpen className="h-[17px] w-[17px]" strokeWidth={1.85} />
            </button>
            <button
              type="button"
              onClick={onOpenBookmarks}
              aria-label="الإشارات المرجعية"
              className="relative hidden h-8 w-8 items-center justify-center rounded-xl text-[var(--ink)] transition-colors hover:bg-[var(--accent-soft)] min-[360px]:flex sm:h-9 sm:w-9"
            >
              <Bookmark className="h-[17px] w-[17px]" strokeWidth={1.85} />
              {bookmarkCount > 0 && (
                <span className="font-mono-num absolute top-0 left-0 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[9px] font-bold text-white dark:text-[#161009]">
                  {bookmarkCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="المزيد من الخيارات"
              className="flex h-8 w-8 items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] text-[var(--ink)] transition-colors hover:border-[var(--accent)] sm:h-9 sm:w-9"
            >
              <Menu className="h-[17px] w-[17px]" strokeWidth={1.9} />
            </button>
          </div>
        </div>
      </header>

      {/* Mobile slide-down luxury quick sheet */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <motion.div
            key="mobile-menu-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-50 flex items-start justify-center bg-black/48 p-3 pt-16 backdrop-blur-sm md:hidden"
            onClick={() => setMobileMenuOpen(false)}
          >
            <motion.div
              ref={mobileSheetRef}
              key="mobile-menu-sheet"
              role="dialog"
              aria-modal="true"
              aria-label="قائمة القارئ"
              initial={{ opacity: 0, y: -14, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.97 }}
              transition={{ type: 'spring', stiffness: 380, damping: 30 }}
              onClick={(e) => e.stopPropagation()}
              className="luxury-panel w-full max-w-sm overflow-hidden rounded-2xl text-[var(--ink)]"
            >
              <div className="brass-hairline-top h-[1.5px] w-full" />
              <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-4 py-3">
                <span className="font-display text-xl font-bold leading-normal">خيارات القارئ</span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="إغلاق القائمة"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--accent-soft)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="p-2">
                {onBackToLibrary && (
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onBackToLibrary();
                    }}
                    className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-right text-sm font-semibold text-[var(--accent)] transition-colors hover:bg-[var(--accent-soft)]"
                  >
                    <Library className="h-4 w-4" />
                    العودة إلى المكتبة
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenToc();
                  }}
                  className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-right text-sm font-medium transition-colors hover:bg-[var(--accent-soft)]"
                >
                  <BookOpen className="h-4 w-4 text-[var(--accent)]" />
                  فهرس الكتاب
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenBookmarks();
                  }}
                  className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-3 text-right text-sm font-medium transition-colors hover:bg-[var(--accent-soft)]"
                >
                  <span className="flex items-center gap-3">
                    <Bookmark className="h-4 w-4 text-[var(--accent)]" />
                    الإشارات المرجعية
                  </span>
                  {bookmarkCount > 0 && (
                    <span className="font-mono-num inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[var(--accent)] px-1.5 text-[10px] font-bold text-white dark:text-[#161009]">
                      {bookmarkCount}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenThumbnails();
                  }}
                  className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-right text-sm font-medium transition-colors hover:bg-[var(--accent-soft)]"
                >
                  <LayoutGrid className="h-4 w-4 text-[var(--accent)]" />
                  معرض الصفحات ({totalPages} صفحة)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenInfo();
                  }}
                  className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-right text-sm font-medium transition-colors hover:bg-[var(--accent-soft)]"
                >
                  <Info className="h-4 w-4 text-[var(--accent)]" />
                  عن الكتاب والمؤلف
                </button>
                {book?.showPdfDownload !== false && canDownloadPdf && pdfUrl && (
                  <a
                    href={pdfUrl}
                    download={pdfFilename}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setMobileMenuOpen(false)}
                    className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-right text-sm font-medium transition-colors hover:bg-[var(--accent-soft)]"
                  >
                    <Download className="h-4 w-4 text-[var(--accent)]" />
                    تحميل الكتاب (PDF)
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onToggleViewMode();
                  }}
                  className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-right text-sm font-medium transition-colors hover:bg-[var(--accent-soft)]"
                >
                  {isSpread ? (
                    <Smartphone className="h-4 w-4 text-[var(--accent)]" />
                  ) : (
                    <BookOpen className="h-4 w-4 text-[var(--accent)]" />
                  )}
                  {isSpread ? 'التبديل إلى وضع الجوال (مفردة)' : 'التبديل إلى وضع الصفحتين'}
                </button>
                {book?.showShareQr !== false && (
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onOpenShare();
                    }}
                    className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-right text-sm font-medium transition-colors hover:bg-[var(--accent-soft)]"
                  >
                    <QrCode className="h-4 w-4 text-[var(--accent)]" />
                    مشاركة الكتاب (QR / رابط)
                  </button>
                )}
                <PWAInstallButton
                  variant="menu-item"
                  onActionComplete={() => setMobileMenuOpen(false)}
                />

                <div className="my-1.5 border-t border-[var(--border-hairline)]" />

                {user ? (
                  <div className="px-2 py-1.5">
                    <div className="flex items-center gap-2.5 px-1 pb-2.5">
                      {user.photoURL ? (
                        <img
                          src={user.photoURL}
                          alt={user.displayName || 'القارئ'}
                          referrerPolicy="no-referrer"
                          className="h-8 w-8 rounded-full object-cover ring-1 ring-[var(--border-strong)]"
                        />
                      ) : (
                        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
                          <UserIcon className="h-4 w-4" />
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold">{user.displayName || 'قارئ'}</p>
                        <p className="text-[11px] text-[var(--ink-muted)]">المزامنة السحابية مفعّلة</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        onSignOut();
                      }}
                      className="flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--border-hairline)] py-2.5 text-sm font-medium text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                    >
                      <LogOut className="h-4 w-4" />
                      تسجيل الخروج
                    </button>
                  </div>
                ) : (
                  <div className="p-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        onSignIn();
                      }}
                      className="btn-brass w-full rounded-xl py-2.5 text-sm font-semibold"
                    >
                      تسجيل الدخول بحساب Google
                    </button>
                  </div>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
