import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import type { User } from 'firebase/auth';
import {
  ArrowLeft,
  ArrowUp,
  ArrowUpDown,
  Bell,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  Heart,
  LayoutGrid,
  Library,
  Lock,
  LogOut,
  Moon,
  QrCode,
  RotateCcw,
  Search,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Tag,
  Unlock,
  User as UserIcon,
  X,
} from 'lucide-react';
import {
  formatBookPrice,
  getEffectiveBookPrice,
  isNewBadgeActive,
} from '../lib/bookPricing';
import {
  DEFAULT_BOOK_ID,
  LIBRARY_BOOKS,
  LIBRARY_BRAND,
  LIBRARY_HOME_PALETTE,
} from '../data/library';
import {
  estimateBookRemainingMinutes,
  getBookChapterForPage,
  getBookPrintedPageLabel,
  getBookTotalPages,
} from '../lib/bookPagination';
import type { LibraryBookEntry, ReleaseAlertRecord, ThemeMode } from '../types';
import { applyBookThemePalette } from '../lib/applyBookTheme';
import { PublisherCrest } from './PublisherCrest';
import { ReleaseAlertBanner } from './ReleaseAlertBanner';
import { DeveloperContactModal } from './DeveloperContactModal';
import { CoverPatternArtwork, resolveCoverMotifId } from './CoverPatternArtwork';
import { BookCoverFallback, BookQuickPreviewModal } from './BookQuickPreviewModal';
import { AcquisitionStepsSection } from './LibraryGuideSection';
import { cn } from '../lib/cn';
import { sanitizeSearchQuery } from '../lib/sanitize';
import {
  MAX_SHELVES_PER_PAGE,
  arrangeFeaturedCenterFirst,
  chunkIntoShelves,
  computeBooksPerShelf,
  paginateShelves,
} from '../lib/shelfLayout';

function parseBookCategories(raw: string): string[] {
  return raw
    .split(/[،,]/)
    .map((t) => t.trim())
    .filter(Boolean);
}

interface LibraryViewProps {
  books?: LibraryBookEntry[];
  featuredLimit?: number;
  shelvesPerPage?: number;
  showShelfPagination?: boolean;
  featuredConfigLoaded?: boolean;
  releaseAlerts?: ReleaseAlertRecord[];
  user: User | null;
  authLoading: boolean;
  isAdminUser?: boolean;
  theme: ThemeMode;
  bookProgress: Record<string, number>;
  lastBookId: string;
  wishlistIds: string[];
  unlockedBookIds?: string[];
  onToggleWishlist: (bookId: string) => void;
  onOpenReleaseAlert: (book: LibraryBookEntry) => void;
  onOpenPrivacy: () => void;
  onOpenBook: (bookId: string) => void;
  onShareBook: (bookId: string) => void;
  onToggleTheme: () => void;
  onSignIn: () => void;
  onSignOut: () => void;
  onOpenAdmin?: () => void;
  onOpenAuthor?: (slug: string) => void;
  onOpenCategory?: (slug: string) => void;
}

export function UpcomingBookCover({
  book,
  theme,
  className = "relative flex aspect-[1043/1451] w-full flex-col justify-between overflow-hidden rounded-r-[4px] rounded-l-[2px] p-2 text-white sm:p-3",
}: {
  book: LibraryBookEntry;
  theme: ThemeMode;
  className?: string;
}) {
  const bg = theme === 'dark' ? book.coverVisual.bgDark : book.coverVisual.bgLight;
  const foilTop = book.coverVisual.foilTop;
  const foilBottom = book.coverVisual.foilBottom;

  return (
    <div
      className={className}
      style={{
        background: `radial-gradient(ellipse 90% 60% at 50% 0%, rgba(255,255,255,0.12) 0%, transparent 62%), ${bg}`,
      }}
    >
      {/* Muted frosted veil to signal an unreleased edition */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-black/22 backdrop-saturate-[0.55]"
      />

      {/* Dashed inner foil frame signaling a forthcoming draft edition */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-[6px] rounded-[2px] border border-dashed sm:inset-[8px]"
        style={{ borderColor: `${foilTop}66` }}
      />

      {/* Unique geometric motif per book cover color */}
      <CoverPatternArtwork
        motifId={resolveCoverMotifId({
          customColor: book.customColor,
          swatchHex: book.palette?.swatchHex,
          motif: book.coverVisual?.motif,
        })}
        color={foilTop}
        className="pointer-events-none absolute inset-0 h-full w-full opacity-28"
      />

      {/* Top corner issue number */}
      <div className="relative z-10 flex items-center justify-between text-[7.5px] font-medium opacity-80 sm:text-[9px]">
        <span className="font-mono-num" style={{ color: foilTop }}>
          {book.orderNumber}
        </span>
      </div>

      {/* Prominent centered "قريباً" release ribbon band */}
      <div className="relative z-10 -mx-2 flex flex-col items-center justify-center sm:-mx-3">
        <div
          className="flex w-full items-center justify-center gap-1 border-y bg-black/45 py-1 backdrop-blur-[2px] sm:gap-1.5 sm:py-1.5"
          style={{ borderColor: `${foilTop}55` }}
        >
          <Clock
            className="h-2.5 w-2.5 shrink-0 sm:h-3 sm:w-3"
            style={{ color: foilTop }}
          />
          <span
            className="text-[9px] font-bold tracking-wide sm:text-[11px]"
            style={{ color: foilTop }}
          >
            قريباً
          </span>
        </div>
        <h3 className="font-display mt-2 px-1 text-center text-[9.5px] font-semibold leading-snug text-white/85 min-[390px]:text-[10.5px] sm:mt-2.5 sm:text-[13px]">
          {book.title}
        </h3>
      </div>

      <div className="relative z-10 flex flex-col items-center gap-1 pb-0.5 text-[7.5px] text-white/65 sm:text-[9px]">
        <span>لم يصدر بعد</span>
        <span
          className="h-[2px] w-4 rounded-full opacity-70 sm:w-5"
          style={{ background: `linear-gradient(to left, ${foilBottom}, ${foilTop})` }}
        />
      </div>
    </div>
  );
}

export function LibraryView({
  books,
  featuredLimit = 3,
  shelvesPerPage = MAX_SHELVES_PER_PAGE,
  showShelfPagination = true,
  featuredConfigLoaded = true,
  releaseAlerts = [],
  user,
  authLoading,
  isAdminUser = false,
  theme,
  bookProgress,
  lastBookId,
  wishlistIds,
  unlockedBookIds = [],
  onToggleWishlist,
  onOpenReleaseAlert,
  onOpenPrivacy,
  onOpenBook,
  onShareBook,
  onToggleTheme,
  onSignIn,
  onSignOut,
  onOpenAdmin,
}: LibraryViewProps) {
  const catalogBooks = books && books.length > 0 ? books : LIBRARY_BOOKS;
  const unlockedBookSet = useMemo(() => new Set(unlockedBookIds), [unlockedBookIds]);
  const isBookPaidLocked = (book: LibraryBookEntry) =>
    Boolean(book.isPaid && !unlockedBookSet.has(book.id));
  const isBookPaidUnlocked = (book: LibraryBookEntry) =>
    Boolean(book.isPaid && unlockedBookSet.has(book.id));
  const [filter, setFilter] = useState<
    'all' | 'available' | 'free' | 'paid' | 'offers' | 'my-library' | 'coming-soon' | 'wishlist'
  >('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'default' | 'newest' | 'oldest' | 'progress' | 'continue'>('default');
  const [viewMode, setViewMode] = useState<'shelf' | 'grid'>(() => {
    try {
      return window.localStorage.getItem('athar_library_view_mode_v1') === 'grid' ? 'grid' : 'shelf';
    } catch {
      return 'shelf';
    }
  });
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [previewBook, setPreviewBook] = useState<LibraryBookEntry | null>(null);
  const [quickPreviewBook, setQuickPreviewBook] = useState<LibraryBookEntry | null>(null);
  const [hoveredHeroBook, setHoveredHeroBook] = useState<LibraryBookEntry | null>(null);
  const [failedCoverIds, setFailedCoverIds] = useState<Set<string>>(() => new Set());
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const [sortMenuAlign, setSortMenuAlign] = useState<'left' | 'right'>('right');
  const [devContactOpen, setDevContactOpen] = useState(false);
  const [shelfPage, setShelfPage] = useState(0);
  const [shelfPageDirection, setShelfPageDirection] = useState<'next' | 'prev'>('next');
  const [shelfContainerWidth, setShelfContainerWidth] = useState(960);

  const markCoverFailed = (bookId: string) => {
    setFailedCoverIds((prev) => {
      if (prev.has(bookId)) return prev;
      const next = new Set(prev);
      next.add(bookId);
      return next;
    });
  };

  useEffect(() => {
    try {
      window.localStorage.setItem('athar_library_view_mode_v1', viewMode);
    } catch {
      // Ignore storage failures.
    }
  }, [viewMode]);
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const [filterMenuAlign, setFilterMenuAlign] = useState<'left' | 'right'>('left');
  const [scrollProgress, setScrollProgress] = useState(0);
  const [showScrollTop, setShowScrollTop] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const filterMenuRef = useRef<HTMLDivElement>(null);
  const filterButtonRef = useRef<HTMLButtonElement>(null);
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const sortMenuRef = useRef<HTMLDivElement>(null);
  const shelfWallRef = useRef<HTMLDivElement>(null);
  const shelfTouchStartRef = useRef<{ x: number; y: number } | null>(null);
  const shelfSwipeConsumedRef = useRef(false);
  const currentYear = new Date().getFullYear();
  const wishlistSet = useMemo(() => new Set(wishlistIds), [wishlistIds]);

  // Track scroll position inside the homepage container for the interactive Scroll-to-Top button
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const onScroll = () => {
      const top = el.scrollTop;
      const maxScroll = Math.max(1, el.scrollHeight - el.clientHeight);
      setShowScrollTop(top > 360);
      setScrollProgress(Math.min(1, Math.max(0, top / maxScroll)));
    };
    onScroll();
    el.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    return () => {
      el.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, []);

  // Dismiss account, sort, and filter dropdowns on outside pointer interaction or Escape key
  useEffect(() => {
    if (!accountMenuOpen && !sortMenuOpen && !filterMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
      if (sortMenuRef.current && !sortMenuRef.current.contains(e.target as Node)) {
        setSortMenuOpen(false);
      }
      if (filterMenuRef.current && !filterMenuRef.current.contains(e.target as Node)) {
        setFilterMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAccountMenuOpen(false);
        setSortMenuOpen(false);
        if (filterMenuOpen) {
          setFilterMenuOpen(false);
          filterButtonRef.current?.focus();
        }
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [accountMenuOpen, sortMenuOpen, filterMenuOpen]);

  // Keep sort dropdown inside the viewport bounds on mobile/RTL and across resizes
  useEffect(() => {
    if (!sortMenuOpen) return;
    const updateSortAlign = () => {
      const el = sortMenuRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const menuWidth = 160;
      const margin = 16;
      const spaceOpeningLeft = rect.right - margin;
      const spaceOpeningRight = window.innerWidth - rect.left - margin;
      if (spaceOpeningLeft >= menuWidth) {
        setSortMenuAlign('right');
      } else if (spaceOpeningRight >= menuWidth) {
        setSortMenuAlign('left');
      } else {
        setSortMenuAlign(spaceOpeningLeft >= spaceOpeningRight ? 'right' : 'left');
      }
    };
    updateSortAlign();
    window.addEventListener('resize', updateSortAlign);
    return () => window.removeEventListener('resize', updateSortAlign);
  }, [sortMenuOpen, searchOpen]);

  // Keep filter popover inside viewport bounds on desktop/RTL and across resizes
  useEffect(() => {
    if (!filterMenuOpen) return;
    const updateFilterAlign = () => {
      const el = filterMenuRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const menuWidth = 256;
      const margin = 16;
      const spaceOpeningLeft = rect.right - margin;
      const spaceOpeningRight = window.innerWidth - rect.left - margin;
      if (spaceOpeningRight >= menuWidth) {
        setFilterMenuAlign('left');
      } else if (spaceOpeningLeft >= menuWidth) {
        setFilterMenuAlign('right');
      } else {
        setFilterMenuAlign(spaceOpeningRight >= spaceOpeningLeft ? 'left' : 'right');
      }
    };
    updateFilterAlign();
    window.addEventListener('resize', updateFilterAlign);
    return () => window.removeEventListener('resize', updateFilterAlign);
  }, [filterMenuOpen, searchOpen]);

  // Derived conditional strips (active unpurchased promos & personal library)
  const activePromoBooks = useMemo(
    () =>
      catalogBooks.filter((b) => {
        if (b.status !== 'available' || !b.isPaid || unlockedBookSet.has(b.id)) return false;
        return getEffectiveBookPrice(b).promoActive;
      }),
    [catalogBooks, unlockedBookSet]
  );

  const myLibraryBooks = useMemo(
    () =>
      catalogBooks
        .filter((b) => {
          if (b.status !== 'available') return false;
          const started = (bookProgress[b.id] ?? 1) > 1;
          const owned = Boolean(b.isPaid && unlockedBookSet.has(b.id));
          return started || owned;
        })
        .sort((a, b) => {
          if (a.id === lastBookId) return -1;
          if (b.id === lastBookId) return 1;
          return (bookProgress[b.id] ?? 0) - (bookProgress[a.id] ?? 0);
        }),
    [catalogBooks, bookProgress, unlockedBookSet, lastBookId]
  );

  // Avoid leaving filter stuck on conditional tabs once emptied
  useEffect(() => {
    if (filter === 'wishlist' && wishlistIds.length === 0) {
      setFilter('all');
    } else if (filter === 'offers' && activePromoBooks.length === 0) {
      setFilter('all');
    } else if (filter === 'my-library' && myLibraryBooks.length === 0) {
      setFilter('all');
    }
  }, [filter, wishlistIds.length, activePromoBooks.length, myLibraryBooks.length]);

  // Derive categories strictly from explicit Arabic/English commas (never split on "و" inside names like "الصحابة والتابعون")
  const availableCategories = useMemo(
    () =>
      Array.from(
        new Set(
          catalogBooks
            .filter((b) => b.status === 'available')
            .flatMap((b) => parseBookCategories(b.category))
        )
      ),
    [catalogBooks]
  );

  // Live theme preview: shifts the entire gallery room to the selected upcoming book's palette
  useEffect(() => {
    const activePalette = previewBook ? previewBook.palette : LIBRARY_HOME_PALETTE;
    applyBookThemePalette(activePalette, theme);
  }, [previewBook, theme]);

  const primaryBook =
    catalogBooks.find((b) => b.id === lastBookId && b.status === 'available') ??
    catalogBooks.find((b) => b.status === 'available') ??
    catalogBooks[0];
  const primaryPage = bookProgress[primaryBook.id] ?? 1;
  const primaryTotal = getBookTotalPages(primaryBook);
  const primaryPercent =
    primaryPage <= 1 ? 0 : Math.min(100, Math.round((primaryPage / primaryTotal) * 100));
  const primaryChapter =
    primaryBook.id === DEFAULT_BOOK_ID || (primaryBook.tableOfContents?.length ?? 0) > 0
      ? getBookChapterForPage(primaryBook, primaryPage)
      : null;
  const primaryRemaining = estimateBookRemainingMinutes(primaryBook, primaryPage);
  const primaryPageLabel = getBookPrintedPageLabel(primaryBook, primaryPage);

  const normalizedQuery = sanitizeSearchQuery(searchQuery);
  const filteredBooks = useMemo(() => {
    const toComparableGregorianYear = (raw: string): number => {
      const num = parseInt(raw.replace(/[^\d]/g, ''), 10);
      if (!Number.isFinite(num)) return 0;
      // Normalize Hijri years (e.g. 1448 هـ) to approximate Gregorian year for fair sorting
      if (raw.includes('هـ') && num > 1000 && num < 1600) {
        return Math.round(num - num / 33 + 622);
      }
      return num;
    };

    return catalogBooks.filter((b) => {
      if (filter === 'available' && b.status !== 'available') return false;
      if (filter === 'free' && (b.status !== 'available' || Boolean(b.isPaid))) return false;
      if (filter === 'paid' && (b.status !== 'available' || !b.isPaid)) return false;
      if (
        filter === 'offers' &&
        (b.status !== 'available' ||
          !b.isPaid ||
          unlockedBookSet.has(b.id) ||
          !getEffectiveBookPrice(b).promoActive)
      ) {
        return false;
      }
      if (
        filter === 'my-library' &&
        !(
          b.status === 'available' &&
          ((bookProgress[b.id] ?? 1) > 1 || Boolean(b.isPaid && unlockedBookSet.has(b.id)))
        )
      ) {
        return false;
      }
      if (filter === 'coming-soon' && b.status !== 'coming-soon') return false;
      if (filter === 'wishlist' && !wishlistSet.has(b.id)) return false;
      if (categoryFilter !== 'all' && !parseBookCategories(b.category).includes(categoryFilter)) return false;
      if (normalizedQuery) {
        const kw = (b.keywords ?? []).join(' ');
        const haystack = `${b.title} ${b.subtitle} ${b.author} ${b.category} ${b.year} ${b.summary} ${kw}`.toLowerCase();
        if (!haystack.includes(normalizedQuery)) return false;
      }
      return true;
    }).sort((a, b) => {
      if (sortBy === 'newest') {
        const diff = toComparableGregorianYear(b.year) - toComparableGregorianYear(a.year);
        return diff !== 0 ? diff : b.orderNumber.localeCompare(a.orderNumber);
      }
      if (sortBy === 'oldest') {
        const diff = toComparableGregorianYear(a.year) - toComparableGregorianYear(b.year);
        return diff !== 0 ? diff : a.orderNumber.localeCompare(b.orderNumber);
      }
      if (sortBy === 'progress') {
        const pa = (bookProgress[a.id] ?? 0) / getBookTotalPages(a);
        const pb = (bookProgress[b.id] ?? 0) / getBookTotalPages(b);
        return pb - pa;
      }
      if (sortBy === 'continue') {
        if (a.id === lastBookId) return -1;
        if (b.id === lastBookId) return 1;
      }
      return a.orderNumber.localeCompare(b.orderNumber);
    });
  }, [catalogBooks, filter, wishlistSet, unlockedBookSet, categoryFilter, normalizedQuery, sortBy, bookProgress, lastBookId]);

  const hasActiveFilters =
    filter !== 'all' || categoryFilter !== 'all' || sortBy !== 'default' || normalizedQuery.length > 0;

  const resetAllFilters = () => {
    setFilter('all');
    setCategoryFilter('all');
    setSortBy('default');
    setSearchQuery('');
    setSearchOpen(false);
  };

  // Dynamically measure shelf width so books wrap cleanly to the next shelf without horizontal overflow
  useEffect(() => {
    const el = shelfWallRef.current;
    if (!el) return;
    const updateWidth = (w: number) => {
      if (w > 0) setShelfContainerWidth(Math.round(w));
    };
    updateWidth(el.clientWidth);
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver((entries) => {
        for (const entry of entries) {
          updateWidth(entry.contentRect.width);
        }
      });
      ro.observe(el);
      return () => ro.disconnect();
    }
    const onResize = () => updateWidth(el.clientWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [viewMode]);

  // Reset shelf pagination whenever filter/search/sort changes
  useEffect(() => {
    setShelfPage(0);
  }, [filter, categoryFilter, sortBy, normalizedQuery]);

  const booksPerShelf = useMemo(
    () => computeBooksPerShelf(shelfContainerWidth),
    [shelfContainerWidth]
  );
  const shelves = useMemo(
    () => chunkIntoShelves(filteredBooks, booksPerShelf),
    [filteredBooks, booksPerShelf]
  );
  const shelfPages = useMemo(
    () => paginateShelves(shelves, shelvesPerPage),
    [shelves, shelvesPerPage]
  );
  const safeShelfPage = Math.min(shelfPage, Math.max(0, shelfPages.length - 1));
  const visibleShelves = shelfPages[safeShelfPage] ?? [];

  // Tiered Featured Showcase (controlled from Admin /systemConfig/display -> featuredLimit 1..5)
  const effectiveFeaturedLimit = Math.max(1, Math.min(5, Math.round(featuredLimit || 3)));
  const featuredBooks = useMemo(() => {
    const picked: LibraryBookEntry[] = [];
    const seen = new Set<string>();
    const add = (book: LibraryBookEntry | undefined) => {
      if (!book || seen.has(book.id) || picked.length >= effectiveFeaturedLimit) return;
      seen.add(book.id);
      picked.push(book);
    };
    catalogBooks.filter((b) => b.featuredOnHome && b.status === 'available').forEach(add);
    add(primaryBook);
    catalogBooks.filter((b) => b.featuredOnHome).forEach(add);
    catalogBooks.filter((b) => b.status === 'available').forEach(add);
    catalogBooks.forEach(add);
    return picked;
  }, [catalogBooks, effectiveFeaturedLimit, primaryBook]);

  const featuredLayout = useMemo(
    () => arrangeFeaturedCenterFirst(featuredBooks),
    [featuredBooks]
  );

  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  // Keyboard navigation for bookshelf pages (RTL: ArrowLeft=next, ArrowRight=prev, Home/End, PageUp/PageDown)
  useEffect(() => {
    if (!showShelfPagination || shelfPages.length < 2) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      if (accountMenuOpen || sortMenuOpen || filterMenuOpen || quickPreviewBook || devContactOpen) return;

      if (e.key === 'ArrowLeft' || e.key === 'PageDown') {
        if (safeShelfPage < shelfPages.length - 1) {
          e.preventDefault();
          setShelfPageDirection('next');
          setShelfPage((p) => Math.min(shelfPages.length - 1, p + 1));
          scrollToSection('library-shelf');
        }
      } else if (e.key === 'ArrowRight' || e.key === 'PageUp') {
        if (safeShelfPage > 0) {
          e.preventDefault();
          setShelfPageDirection('prev');
          setShelfPage((p) => Math.max(0, p - 1));
          scrollToSection('library-shelf');
        }
      } else if (e.key === 'Home') {
        if (safeShelfPage !== 0) {
          e.preventDefault();
          setShelfPageDirection('prev');
          setShelfPage(0);
          scrollToSection('library-shelf');
        }
      } else if (e.key === 'End') {
        if (safeShelfPage !== shelfPages.length - 1) {
          e.preventDefault();
          setShelfPageDirection('next');
          setShelfPage(shelfPages.length - 1);
          scrollToSection('library-shelf');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    showShelfPagination,
    shelfPages.length,
    safeShelfPage,
    accountMenuOpen,
    sortMenuOpen,
    filterMenuOpen,
    quickPreviewBook,
    devContactOpen,
  ]);

  return (
    <div
      ref={scrollContainerRef}
      dir="rtl"
      className="library-home-scroll reading-stage fixed inset-0 overflow-x-hidden overflow-y-auto quiet-scroll text-[var(--ink)] transition-colors duration-300"
    >
      {/* Clean 3-zone Top Bar matching the editorial contract */}
      <header className="sticky top-0 z-40 border-b border-[var(--border-hairline)] bg-[var(--surface)] pt-0 backdrop-blur-2xl">
        <div className="brass-hairline-top pointer-events-none h-[1.5px] w-full" />
        <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between gap-3 px-[max(1rem,var(--safe-x))] sm:gap-8 sm:px-[max(1.5rem,var(--safe-x))] lg:px-[max(2rem,var(--safe-x))]">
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
              onClick={() => {
                setFilter('all');
                scrollToSection('library-shelf');
              }}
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
          </nav>

          {/* Zone 3: Single primary action (Sign In / Account) */}
          <div ref={accountMenuRef} className="relative shrink-0">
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
                      decoding="async"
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
                      {isAdminUser && onOpenAdmin && (
                        <button
                          type="button"
                          onClick={() => {
                            setAccountMenuOpen(false);
                            onOpenAdmin();
                          }}
                          className="mt-1 flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-medium text-[var(--accent)] transition-colors hover:bg-[var(--accent-soft)]"
                        >
                          <Shield className="h-4 w-4" />
                          لوحة الإدارة
                        </button>
                      )}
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
                className="btn-brass shrink-0 whitespace-nowrap rounded-xl px-3 py-2 text-xs font-semibold sm:px-4 sm:text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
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
                  «{previewBook.title}» — يصدر قريباً
                </span>
              </div>
              <button
                type="button"
                onClick={() => setPreviewBook(null)}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--border-strong)] bg-[var(--surface-solid)] px-3 py-1 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
              >
                <X className="h-3.5 w-3.5" />
                إغلاق
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <main
        id="library-top"
        className="mx-auto max-w-[1200px] px-[max(1rem,var(--safe-x))] pb-6 pt-8 sm:px-[max(1.5rem,var(--safe-x))] sm:pb-8 sm:pt-12 lg:px-[max(2rem,var(--safe-x))]"
      >
        <ReleaseAlertBanner alerts={releaseAlerts} onOpenBook={onOpenBook} />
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
                {isBookPaidLocked(primaryBook) ? (
                  (() => {
                    const priceInfo = getEffectiveBookPrice(primaryBook);
                    return (
                      <>
                        <Lock className="h-4 w-4" />
                        <span>
                          شراء الكتاب · {formatBookPrice(priceInfo.currentPrice, primaryBook.currency)}
                        </span>
                        {priceInfo.hasDiscount && (
                          <span className="font-mono-num text-xs line-through opacity-70">
                            {formatBookPrice(priceInfo.originalPrice, primaryBook.currency)}
                          </span>
                        )}
                      </>
                    );
                  })()
                ) : (
                  <>
                    <BookOpen className="h-4 w-4" />
                    <span className="truncate max-w-[210px] sm:max-w-none">
                      {primaryPage > 1 ? 'متابعة القراءة' : `ابدأ قراءة «${primaryBook.title}»`}
                    </span>
                  </>
                )}
              </motion.button>

              {primaryBook.showShareQr !== false && (
                <button
                  type="button"
                  onClick={() => onShareBook(primaryBook.id)}
                  className="inline-flex h-11 items-center gap-2 whitespace-nowrap rounded-xl border border-[var(--border-strong)] bg-[var(--surface-solid)] px-4 text-sm font-semibold text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                >
                  <QrCode className="h-4 w-4" />
                  مشاركة الكتاب
                </button>
              )}

              <button
                type="button"
                onClick={() => scrollToSection('library-shelf')}
                className="inline-flex h-11 items-center gap-1.5 whitespace-nowrap px-2 text-sm font-medium text-[var(--ink-muted)] transition-colors hover:text-[var(--ink)]"
              >
                رف الإصدارات
                <ArrowLeft className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Dominant visual anchor: tiered 3D featured showcase controlled by Admin featuredLimit */}
          <div className="order-1 flex justify-center lg:order-2 lg:col-span-5">
            {!featuredConfigLoaded ? (
              <div
                role="status"
                aria-label="جاري تجهيز الكتب المميزة"
                className="flex min-h-[250px] w-full max-w-[430px] items-center justify-center"
              >
                <div className="flex items-end justify-center gap-3">
                  <div className="h-40 w-24 animate-pulse rounded-lg bg-[var(--surface-elevated)] shadow-lg" />
                  <div className="h-48 w-28 animate-pulse rounded-lg bg-[var(--surface-elevated)] shadow-xl" />
                  <div className="h-40 w-24 animate-pulse rounded-lg bg-[var(--surface-elevated)] shadow-lg" />
                </div>
                <span className="sr-only">جاري تجهيز المكتبة...</span>
              </div>
            ) : featuredLayout.ordered.length <= 1 ? (
              <motion.button
                type="button"
                whileHover={{ y: -4, rotateY: -3 }}
                whileTap={{ scale: 0.98 }}
                transition={{ type: 'spring', stiffness: 320, damping: 28 }}
                onClick={() => onOpenBook(primaryBook.id)}
                aria-label={`فتح كتاب ${primaryBook.title}`}
                data-protected-media="true"
                className={cn(
                  'group relative w-[184px] shrink-0 select-none overflow-hidden rounded-lg border bg-[var(--surface-solid)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--accent)] sm:w-[216px]',
                  isBookPaidLocked(primaryBook)
                    ? 'border-[#d4a96a]/75 shadow-[0_30px_60px_-16px_rgba(167,120,57,0.42)] ring-1 ring-[#d4a96a]/45'
                    : isBookPaidUnlocked(primaryBook)
                    ? 'border-emerald-500/60 shadow-[0_30px_60px_-16px_rgba(16,185,129,0.28)] ring-1 ring-emerald-500/35'
                    : 'border-[var(--border-hairline)] shadow-[0_30px_60px_-18px_rgba(0,0,0,0.28)]'
                )}
              >
                {primaryBook.coverThumbUrl && !failedCoverIds.has(primaryBook.id) ? (
                  <img
                    src={primaryBook.coverThumbUrl}
                    alt={`غلاف كتاب ${primaryBook.title}`}
                    draggable={false}
                    referrerPolicy="no-referrer"
                    fetchPriority="high"
                    decoding="async"
                    onError={() => markCoverFailed(primaryBook.id)}
                    className="pointer-events-none aspect-[1043/1451] w-full select-none object-cover transition-transform duration-500 ease-out group-hover:scale-[1.02]"
                  />
                ) : (
                  <BookCoverFallback book={primaryBook} theme={theme} />
                )}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 right-0 w-3 bg-gradient-to-l from-black/22 to-transparent"
                />
                {(() => {
                  const isUnlocked = isBookPaidUnlocked(primaryBook);
                  const showNew = isNewBadgeActive(primaryBook);
                  const priceInfo = getEffectiveBookPrice(primaryBook);
                  const showPromo = priceInfo.promoActive && !isUnlocked;
                  return (
                    <>
                      {(showNew || showPromo) && (
                        <div className="pointer-events-none absolute right-2 top-2 z-20 flex flex-col items-end gap-1">
                          {showNew && (
                            <span className="inline-flex items-center gap-1 rounded-md border border-emerald-300/70 bg-emerald-700/95 px-2 py-0.5 text-[10px] font-bold text-white shadow-md backdrop-blur-xs">
                              <Sparkles className="h-2.5 w-2.5 shrink-0" />
                              جديد
                            </span>
                          )}
                          {showPromo && (
                            <span className="inline-flex items-center gap-1 rounded-md border border-rose-300/70 bg-rose-700/95 px-2 py-0.5 text-[10px] font-bold text-white shadow-md backdrop-blur-xs">
                              <Tag className="h-2.5 w-2.5 shrink-0" />
                              {priceInfo.promoLabel}
                            </span>
                          )}
                        </div>
                      )}
                      {isBookPaidLocked(primaryBook) ? (
                        <span className="absolute left-2 top-2 z-20 inline-flex flex-col items-start rounded-md border border-[#e7c687]/80 bg-[#18130d]/92 px-2 py-0.5 text-[10px] font-bold text-[#f3d494] shadow-md backdrop-blur-xs">
                          <span className="inline-flex items-center gap-1">
                            <Lock className="h-2.5 w-2.5 shrink-0" />
                            {formatBookPrice(priceInfo.currentPrice, primaryBook.currency)}
                          </span>
                          {priceInfo.hasDiscount && (
                            <span className="font-mono-num text-[9px] font-normal text-white/65 line-through">
                              {formatBookPrice(priceInfo.originalPrice, primaryBook.currency)}
                            </span>
                          )}
                        </span>
                      ) : isUnlocked ? (
                        <span className="absolute left-2 top-2 z-20 inline-flex items-center gap-1 rounded-md border border-emerald-400/70 bg-emerald-950/90 px-2 py-0.5 text-[10px] font-bold text-emerald-200 shadow-md backdrop-blur-xs">
                          <Unlock className="h-2.5 w-2.5 shrink-0" />
                          مُتاح لك
                        </span>
                      ) : null}
                      {showPromo && priceInfo.remainingLabelAr && (
                        <span className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex items-center justify-center gap-1 bg-rose-950/88 py-1 text-[9px] font-semibold text-rose-100 backdrop-blur-xs">
                          <Clock className="h-2.5 w-2.5 shrink-0" />
                          {priceInfo.remainingLabelAr}
                        </span>
                      )}
                    </>
                  );
                })()}
              </motion.button>
            ) : (
              <div className="flex w-full max-w-[430px] flex-col items-center">
              <div
                onMouseLeave={() => setHoveredHeroBook(null)}
                className="featured-showcase-stage relative flex w-full items-end justify-center gap-0 overflow-hidden px-2 py-3 sm:overflow-visible sm:px-0 sm:py-4"
              >
                {featuredLayout.ordered.map((book, idx) => {
                  const total = featuredLayout.ordered.length;
                  const dist =
                    total === 2
                      ? idx === 0
                        ? 0
                        : 1
                      : Math.abs(idx - featuredLayout.centerIndex);
                  const isCenter = dist === 0;
                  const isAvailable = book.status === 'available';
                  // In RTL flex order: idx 0 is RIGHT, last idx is LEFT
                  const sideTilt =
                    dist === 0
                      ? 0
                      : idx < featuredLayout.centerIndex
                      ? -10
                      : 10;
                  const overlapClass =
                    total === 2
                      ? idx === 1
                        ? '-mr-4 sm:-mr-5'
                        : ''
                      : dist === 0
                      ? ''
                      : idx < featuredLayout.centerIndex
                      ? '-ml-6 sm:-ml-9'
                      : '-mr-6 sm:-mr-9';

                  const widthClass = isCenter
                    ? total >= 4
                      ? 'w-[116px] min-[390px]:w-[126px] sm:w-[152px]'
                      : 'w-[132px] min-[390px]:w-[144px] sm:w-[178px]'
                    : dist === 1
                    ? total >= 4
                      ? 'w-[88px] min-[390px]:w-[100px] sm:w-[118px]'
                      : 'w-[96px] min-[390px]:w-[108px] sm:w-[132px]'
                    : 'w-[68px] min-[390px]:w-[80px] sm:w-[96px]';

                  const zIndex = Math.max(10, 30 - dist * 8);
                  const liftY = isCenter ? 0 : dist === 1 ? 14 : 26;

                  return (
                    <motion.button
                      key={book.id}
                      type="button"
                      initial={{ opacity: 0, y: liftY + 12, rotateY: sideTilt }}
                      animate={{ opacity: 1, y: liftY, rotateY: sideTilt }}
                      whileHover={{
                        y: liftY - 6,
                        scale: isCenter ? 1.03 : 1.04,
                        rotateY: 0,
                        zIndex: 40,
                      }}
                      whileTap={{ scale: 0.98 }}
                      transition={{ type: 'spring', stiffness: 300, damping: 26 }}
                      onMouseEnter={() => setHoveredHeroBook(book)}
                      onFocus={() => setHoveredHeroBook(book)}
                      onBlur={() => setHoveredHeroBook((prev) => (prev?.id === book.id ? null : prev))}
                      onClick={() => {
                        if (isAvailable) {
                          onOpenBook(book.id);
                        } else {
                          setPreviewBook((prev) => (prev?.id === book.id ? null : book));
                          scrollToSection('library-shelf');
                        }
                      }}
                      aria-label={
                        isAvailable
                          ? `فتح كتاب ${book.title}`
                          : `${book.title} — يصدر قريباً`
                      }
                      style={{ zIndex }}
                      data-protected-media="true"
                      className={cn(
                        'group relative shrink-0 cursor-pointer select-none overflow-hidden rounded-lg border bg-[var(--surface-solid)] transition-shadow duration-300 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--accent)]',
                        widthClass,
                        overlapClass,
                        isBookPaidLocked(book)
                          ? 'border-[#d4a96a]/80 shadow-[0_24px_48px_-14px_rgba(167,120,57,0.44)] ring-1 ring-[#d4a96a]/45'
                          : isBookPaidUnlocked(book)
                          ? 'border-emerald-500/65 shadow-[0_24px_48px_-14px_rgba(16,185,129,0.28)] ring-1 ring-emerald-500/35'
                          : isCenter
                          ? 'border-[var(--accent)]/45 shadow-[0_30px_60px_-14px_rgba(0,0,0,0.42)]'
                          : 'border-[var(--border-hairline)] opacity-92 shadow-[0_18px_36px_-14px_rgba(0,0,0,0.34)] hover:opacity-100'
                      )}
                    >
                      {isAvailable ? (
                        book.coverThumbUrl && !failedCoverIds.has(book.id) ? (
                          <img
                            src={book.coverThumbUrl}
                            alt={`غلاف كتاب ${book.title}`}
                            draggable={false}
                            referrerPolicy="no-referrer"
                            loading="lazy"
                            decoding="async"
                            onError={() => markCoverFailed(book.id)}
                            className="pointer-events-none aspect-[1043/1451] w-full select-none object-cover"
                          />
                        ) : (
                          <BookCoverFallback book={book} theme={theme} compact />
                        )
                      ) : (
                        <UpcomingBookCover book={book} theme={theme} />
                      )}
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-y-0 right-0 w-2.5 bg-gradient-to-l from-black/26 to-transparent"
                      />
                      {(() => {
                        const isUnlocked = isBookPaidUnlocked(book);
                        const showNew = isNewBadgeActive(book);
                        const priceInfo = getEffectiveBookPrice(book);
                        const showPromo = priceInfo.promoActive && !isUnlocked;
                        return (
                          <>
                            {(showNew || showPromo) && (isCenter || dist === 1) && (
                              <div className="pointer-events-none absolute right-1 top-1 z-20 flex max-w-[48%] flex-col items-end gap-0.5 sm:right-1.5 sm:top-1.5">
                                {showNew && (
                                  <span className="inline-flex max-w-full items-center truncate rounded border border-emerald-300/70 bg-emerald-700/95 px-1 py-0.5 text-[7.5px] font-bold leading-none text-white shadow backdrop-blur-xs sm:px-1.5 sm:text-[8.5px]">
                                    جديد
                                  </span>
                                )}
                                {showPromo && (
                                  <span className="inline-flex max-w-full items-center truncate rounded border border-rose-300/70 bg-rose-700/95 px-1 py-0.5 text-[7.5px] font-bold leading-none text-white shadow backdrop-blur-xs sm:px-1.5 sm:text-[8.5px]">
                                    {priceInfo.promoLabel}
                                  </span>
                                )}
                              </div>
                            )}
                            {isBookPaidLocked(book) ? (
                              <span className="absolute left-1 top-1 z-20 inline-flex max-w-[52%] flex-col items-start rounded border border-[#e7c687]/80 bg-[#18130d]/92 px-1 py-0.5 text-[7.5px] font-bold leading-tight text-[#f3d494] shadow backdrop-blur-xs sm:left-1.5 sm:top-1.5 sm:px-1.5 sm:text-[9px]">
                                <span className="inline-flex max-w-full items-center gap-0.5 truncate">
                                  <Lock className="h-2 w-2 shrink-0 sm:h-2.5 sm:w-2.5" />
                                  {formatBookPrice(priceInfo.currentPrice, book.currency)}
                                </span>
                                {priceInfo.hasDiscount && isCenter && (
                                  <span className="font-mono-num text-[7px] font-normal text-white/65 line-through sm:text-[7.5px]">
                                    {formatBookPrice(priceInfo.originalPrice, book.currency)}
                                  </span>
                                )}
                              </span>
                            ) : isUnlocked ? (
                              <span className="absolute left-1 top-1 z-20 inline-flex max-w-[48%] items-center gap-0.5 truncate rounded border border-emerald-400/70 bg-emerald-950/90 px-1 py-0.5 text-[7.5px] font-bold leading-none text-emerald-200 shadow backdrop-blur-xs sm:left-1.5 sm:top-1.5 sm:px-1.5 sm:text-[9px]">
                                <Unlock className="h-2 w-2 shrink-0 sm:h-2.5 sm:w-2.5" />
                                مُتاح
                              </span>
                            ) : null}
                            {isCenter && showPromo && priceInfo.remainingLabelAr && (
                              <span className="pointer-events-none absolute inset-x-0 bottom-0 z-20 truncate bg-rose-950/88 px-1 py-0.5 text-center text-[7px] font-semibold text-rose-100 backdrop-blur-xs sm:text-[8px]">
                                {priceInfo.remainingLabelAr}
                              </span>
                            )}
                          </>
                        );
                      })()}
                    </motion.button>
                  );
                })}
              </div>
              <div className="mt-1 flex h-6 items-center justify-center px-2 text-center">
                {hoveredHeroBook ? (
                  <p className="inline-flex max-w-full items-center gap-1.5 truncate text-xs text-[var(--ink-muted)] transition-opacity">
                    <span className="font-display truncate font-bold text-[var(--ink)]">
                      «{hoveredHeroBook.title}»
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="shrink-0">
                      {hoveredHeroBook.status === 'coming-soon'
                        ? 'قريبًا'
                        : isBookPaidLocked(hoveredHeroBook)
                        ? formatBookPrice(
                            getEffectiveBookPrice(hoveredHeroBook).currentPrice,
                            hoveredHeroBook.currency
                          )
                        : hoveredHeroBook.category || 'متاح الآن'}
                    </span>
                  </p>
                ) : (
                  <span className="text-[11px] text-[var(--ink-muted)]/75">
                    مرّر أو اضغط على أي غلاف لاستكشاف الإصدار
                  </span>
                )}
              </div>
              </div>
            )}
          </div>
        </section>

        {/* Conditional: Active unpurchased promotional offers strip */}
        {activePromoBooks.length > 0 && (
          <section className="mt-10 sm:mt-12" aria-label="عروض نشطة حالياً">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-rose-500/12 text-rose-600 dark:text-rose-400">
                  <Tag className="h-3.5 w-3.5" />
                </span>
                <h2 className="font-display text-lg font-bold text-[var(--ink)] sm:text-xl">
                  عروض نشطة الآن
                </h2>
              </div>
              {activePromoBooks.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    setFilter('offers');
                    scrollToSection('library-shelf');
                  }}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent)] hover:opacity-80"
                >
                  عرض الكل ({activePromoBooks.length})
                  <ArrowLeft className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <div className="quiet-scroll mt-3.5 flex gap-3 overflow-x-auto pb-1 sm:grid sm:grid-cols-2 sm:overflow-visible sm:pb-0 lg:grid-cols-3">
              {activePromoBooks.slice(0, 3).map((book) => {
                const priceInfo = getEffectiveBookPrice(book);
                return (
                  <div
                    key={book.id}
                    className="flex w-[275px] shrink-0 items-center gap-3 rounded-2xl border border-rose-500/25 bg-[var(--surface-elevated)] p-3 transition hover:border-rose-500/45 sm:w-auto"
                  >
                    <button
                      type="button"
                      onClick={() => setQuickPreviewBook(book)}
                      className="w-14 shrink-0 overflow-hidden rounded-lg border border-[var(--border-hairline)] shadow-sm"
                    >
                      {book.coverThumbUrl && !failedCoverIds.has(book.id) ? (
                        <img
                          src={book.coverThumbUrl}
                          alt={`غلاف كتاب ${book.title}`}
                          draggable={false}
                          referrerPolicy="no-referrer"
                          onError={() => markCoverFailed(book.id)}
                          className="aspect-[1043/1451] w-full object-cover"
                        />
                      ) : (
                        <BookCoverFallback book={book} theme={theme} compact />
                      )}
                    </button>
                    <div className="min-w-0 flex-1">
                      <span className="inline-flex items-center gap-1 rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                        {priceInfo.promoLabel}
                      </span>
                      <h3 className="font-display mt-1 truncate text-sm font-bold text-[var(--ink)]">
                        {book.title}
                      </h3>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
                        <span className="font-mono-num font-bold text-amber-700 dark:text-amber-300">
                          {formatBookPrice(priceInfo.currentPrice, book.currency)}
                        </span>
                        {priceInfo.hasDiscount && (
                          <span className="font-mono-num text-[11px] text-[var(--ink-muted)] line-through">
                            {formatBookPrice(priceInfo.originalPrice, book.currency)}
                          </span>
                        )}
                      </div>
                      {priceInfo.remainingLabelAr && (
                        <div className="mt-1 inline-flex items-center gap-1 text-[10.5px] font-medium text-rose-600 dark:text-rose-400">
                          <Clock className="h-2.5 w-2.5 shrink-0" />
                          {priceInfo.remainingLabelAr}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenBook(book.id)}
                      className="btn-brass shrink-0 rounded-xl px-3 py-2 text-[11px] font-semibold"
                    >
                      اقتناء
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Conditional: Reader's own started or purchased books */}
        {myLibraryBooks.length >= 2 && (
          <section className="mt-10 sm:mt-12" aria-label="تابع قراءتك ومكتبتك">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]">
                  <Library className="h-3.5 w-3.5" />
                </span>
                <h2 className="font-display text-lg font-bold text-[var(--ink)] sm:text-xl">
                  تابع قراءتك ومكتبتك
                </h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  setFilter('my-library');
                  scrollToSection('library-shelf');
                }}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent)] hover:opacity-80"
              >
                الكل ({myLibraryBooks.length})
                <ArrowLeft className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="quiet-scroll mt-3.5 flex gap-3 overflow-x-auto pb-1 sm:grid sm:grid-cols-2 sm:overflow-visible sm:pb-0 lg:grid-cols-4">
              {myLibraryBooks.slice(0, 4).map((book) => {
                const p = bookProgress[book.id] ?? 1;
                const total = getBookTotalPages(book);
                const pct = p > 1 && total > 0 ? Math.min(100, Math.round((p / total) * 100)) : 0;
                const isUnlocked = isBookPaidUnlocked(book);
                return (
                  <button
                    key={book.id}
                    type="button"
                    onClick={() => onOpenBook(book.id)}
                    className="flex w-[225px] shrink-0 items-center gap-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] p-2.5 text-right transition hover:border-[var(--accent)] sm:w-auto"
                  >
                    <div className="w-12 shrink-0 overflow-hidden rounded-lg border border-[var(--border-hairline)]">
                      {book.coverThumbUrl && !failedCoverIds.has(book.id) ? (
                        <img
                          src={book.coverThumbUrl}
                          alt={`غلاف كتاب ${book.title}`}
                          draggable={false}
                          referrerPolicy="no-referrer"
                          onError={() => markCoverFailed(book.id)}
                          className="aspect-[1043/1451] w-full object-cover"
                        />
                      ) : (
                        <BookCoverFallback book={book} theme={theme} compact />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="font-display truncate text-xs font-bold text-[var(--ink)] sm:text-sm">
                        {book.title}
                      </div>
                      <div className="mt-1 flex items-center gap-1.5 text-[10.5px] text-[var(--ink-muted)]">
                        {pct > 0 ? (
                          <span className="font-mono-num font-semibold text-[var(--accent)]">
                            {pct}% مقروء
                          </span>
                        ) : isUnlocked ? (
                          <span className="inline-flex items-center gap-0.5 font-semibold text-emerald-700 dark:text-emerald-400">
                            <Unlock className="h-2.5 w-2.5" />
                            مُتاح لك
                          </span>
                        ) : (
                          <span>جاهز للقراءة</span>
                        )}
                      </div>
                      {pct > 0 && (
                        <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-[var(--border-hairline)]">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${pct}%`,
                              background:
                                'linear-gradient(to left, var(--brass-bottom), var(--brass-top))',
                            }}
                          />
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Bookshelf & Toolbar */}
        <section id="library-shelf" className="scroll-mt-24 pt-12 sm:pt-16">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="font-display text-2xl font-bold text-[var(--ink)] sm:text-3xl">
                رف الإصدارات
              </h2>
              <p className="mt-1 text-sm text-[var(--ink-muted)]">
                اضغط على أي كتاب لفتحه مباشرة أو مشاركة رابطه.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Expandable compact instant search */}
              <div className="flex items-center">
                {searchOpen ? (
                  <div className="flex h-9 items-center gap-1.5 rounded-xl border border-[var(--accent)]/50 bg-[var(--surface-solid)] px-2.5 shadow-2xs">
                    <Search className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                    <input
                      type="search"
                      autoFocus
                      maxLength={80}
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="ابحث بالاسم أو التصنيف أو السنة..."
                      aria-label="البحث في المكتبة"
                      className="w-36 bg-transparent text-xs text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:outline-none sm:w-48"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setSearchOpen(false);
                      }}
                      aria-label="إغلاق البحث"
                      className="rounded p-0.5 text-[var(--ink-muted)] hover:text-[var(--ink)]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setSearchOpen(true)}
                    aria-label="بحث داخل المكتبة"
                    title="بحث داخل المكتبة"
                    className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                  >
                    <Search className="h-4 w-4" />
                  </button>
                )}
              </div>

              {/* Icon-only flexible sort control */}
              <div ref={sortMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => {
                    if (!sortMenuOpen && sortMenuRef.current) {
                      const rect = sortMenuRef.current.getBoundingClientRect();
                      const menuWidth = 160;
                      const margin = 16;
                      const spaceOpeningLeft = rect.right - margin;
                      const spaceOpeningRight = window.innerWidth - rect.left - margin;
                      setSortMenuAlign(
                        spaceOpeningLeft >= menuWidth
                          ? 'right'
                          : spaceOpeningRight >= menuWidth
                          ? 'left'
                          : spaceOpeningLeft >= spaceOpeningRight
                          ? 'right'
                          : 'left'
                      );
                    }
                    setFilterMenuOpen(false);
                    setSortMenuOpen((v) => !v);
                  }}
                  aria-expanded={sortMenuOpen}
                  aria-haspopup="menu"
                  aria-label="ترتيب الرف"
                  title="ترتيب الرف"
                  className={cn(
                    'inline-flex h-9 w-9 items-center justify-center rounded-xl border transition-colors',
                    sortBy !== 'default' || sortMenuOpen
                      ? 'border-[var(--accent)]/60 bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-[var(--border-hairline)] bg-[var(--surface-elevated)] text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent)]'
                  )}
                >
                  <ArrowUpDown className="h-4 w-4" />
                </button>
                <AnimatePresence>
                  {sortMenuOpen && (
                    <motion.div
                      role="menu"
                      aria-label="خيارات الترتيب"
                      initial={{ opacity: 0, y: -6, scale: 0.96 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -4, scale: 0.97 }}
                      transition={{ duration: 0.14 }}
                      className={cn(
                        'luxury-panel absolute top-11 z-50 w-40 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl p-1.5',
                        sortMenuAlign === 'right' ? 'right-0 left-auto' : 'left-0 right-auto'
                      )}
                    >
                      {[
                        { id: 'default' as const, label: 'الافتراضي' },
                        { id: 'newest' as const, label: 'الأحدث' },
                        { id: 'oldest' as const, label: 'الأقدم' },
                        { id: 'progress' as const, label: 'الأكثر قراءة' },
                        { id: 'continue' as const, label: 'متابعة القراءة' },
                      ].map((opt) => {
                        const active = sortBy === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            role="menuitemradio"
                            aria-checked={active}
                            onClick={() => {
                              setSortBy(opt.id);
                              setSortMenuOpen(false);
                            }}
                            className={cn(
                              'flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-right text-xs font-medium transition-colors',
                              active
                                ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                                : 'text-[var(--ink)] hover:bg-[var(--accent-soft)]/50'
                            )}
                          >
                            <span>{opt.label}</span>
                            {active && (
                              <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
                            )}
                          </button>
                        );
                      })}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* Icon-only Filter popover (all quick filters, type & categories inside) */}
              <div ref={filterMenuRef} className="relative shrink-0">
                <button
                  ref={filterButtonRef}
                  type="button"
                  onClick={() => {
                    if (!filterMenuOpen && filterMenuRef.current) {
                      const rect = filterMenuRef.current.getBoundingClientRect();
                      const menuWidth = 256;
                      const margin = 16;
                      const spaceOpeningLeft = rect.right - margin;
                      const spaceOpeningRight = window.innerWidth - rect.left - margin;
                      setFilterMenuAlign(
                        spaceOpeningRight >= menuWidth
                          ? 'left'
                          : spaceOpeningLeft >= menuWidth
                          ? 'right'
                          : spaceOpeningRight >= spaceOpeningLeft
                          ? 'left'
                          : 'right'
                      );
                    }
                    setSortMenuOpen(false);
                    setFilterMenuOpen((v) => !v);
                  }}
                  aria-expanded={filterMenuOpen}
                  aria-haspopup="dialog"
                  aria-controls="library-filter-popover"
                  aria-label="تصفية الإصدارات"
                  title="تصفية الإصدارات"
                  className={cn(
                    'relative inline-flex h-9 w-9 items-center justify-center rounded-xl border transition-colors focus-visible:outline-2 focus-visible:outline-[var(--accent)]',
                    filter !== 'all' || categoryFilter !== 'all' || filterMenuOpen
                      ? 'border-[var(--accent)]/60 bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-[var(--border-hairline)] bg-[var(--surface-elevated)] text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent)]'
                  )}
                >
                  <SlidersHorizontal className="h-4 w-4" />
                  {(filter !== 'all' || categoryFilter !== 'all') && (
                    <span
                      aria-hidden="true"
                      className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[var(--accent)]"
                    />
                  )}
                </button>

                <AnimatePresence>
                  {filterMenuOpen && (
                    <motion.button
                      key="filter-backdrop"
                      type="button"
                      tabIndex={-1}
                      aria-label="إغلاق قائمة التصفية"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.14 }}
                      onClick={() => {
                        setFilterMenuOpen(false);
                        filterButtonRef.current?.focus();
                      }}
                      className="fixed inset-0 z-40 bg-black/35 backdrop-blur-[1px] sm:hidden"
                    />
                  )}
                  {filterMenuOpen && (
                    <motion.div
                      key="filter-sheet"
                      id="library-filter-popover"
                      role="dialog"
                      aria-modal="false"
                      aria-label="خيارات التصفية والتصنيف"
                      initial={{ opacity: 0, y: -6, scale: 0.96 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -4, scale: 0.97 }}
                      transition={{ duration: 0.14 }}
                      className={cn(
                        'luxury-panel fixed inset-x-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-50 max-h-[75dvh] overflow-y-auto rounded-2xl p-3.5 shadow-2xl sm:absolute sm:inset-x-auto sm:bottom-auto sm:top-11 sm:w-64 sm:max-w-[calc(100vw-2rem)] sm:rounded-xl sm:p-3',
                        filterMenuAlign === 'left'
                          ? 'sm:left-0 sm:right-auto'
                          : 'sm:right-0 sm:left-auto'
                      )}
                    >
                      <div className="mb-2.5 flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-2">
                        <span className="text-xs font-semibold text-[var(--ink)]">
                          تصفية الإصدارات
                        </span>
                        <div className="flex items-center gap-1.5">
                          {hasActiveFilters && (
                            <button
                              type="button"
                              onClick={() => {
                                resetAllFilters();
                                setFilterMenuOpen(false);
                                filterButtonRef.current?.focus();
                              }}
                              className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)]"
                            >
                              <RotateCcw className="h-3 w-3" />
                              إعادة ضبط
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setFilterMenuOpen(false);
                              filterButtonRef.current?.focus();
                            }}
                            aria-label="إغلاق نافذة التصفية"
                            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ink-muted)] transition-colors hover:bg-[var(--accent-soft)] hover:text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="space-y-3">
                        <div role="group" aria-label="عرض الإصدارات">
                          <div className="mb-1.5 text-[11px] font-medium text-[var(--ink-muted)]">
                            عرض الإصدارات
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {[
                              { id: 'all' as const, label: 'الكل' },
                              { id: 'available' as const, label: 'متاح' },
                              ...(activePromoBooks.length > 0
                                ? [
                                    {
                                      id: 'offers' as const,
                                      label: `عروض (${activePromoBooks.length})`,
                                    },
                                  ]
                                : []),
                              ...(myLibraryBooks.length > 0
                                ? [
                                    {
                                      id: 'my-library' as const,
                                      label: `مكتبتي (${myLibraryBooks.length})`,
                                    },
                                  ]
                                : []),
                              { id: 'coming-soon' as const, label: 'قريباً' },
                            ].map((opt) => {
                              const active = filter === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  aria-pressed={active}
                                  onClick={() => setFilter(opt.id)}
                                  className={cn(
                                    'rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-[var(--accent)]',
                                    active
                                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                                      : 'border-[var(--border-hairline)] bg-[var(--surface-solid)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                                  )}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div role="group" aria-label="نوع الإصدار">
                          <div className="mb-1.5 text-[11px] font-medium text-[var(--ink-muted)]">
                            نوع الإصدار
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {[
                              { id: 'free' as const, label: 'مجاني' },
                              { id: 'paid' as const, label: 'مدفوع' },
                              ...(wishlistIds.length > 0
                                ? [
                                    {
                                      id: 'wishlist' as const,
                                      label: `قائمتي (${wishlistIds.length})`,
                                    },
                                  ]
                                : []),
                            ].map((opt) => {
                              const active = filter === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  aria-pressed={active}
                                  onClick={() =>
                                    setFilter((prev) => (prev === opt.id ? 'all' : opt.id))
                                  }
                                  className={cn(
                                    'rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-[var(--accent)]',
                                    active
                                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                                      : 'border-[var(--border-hairline)] bg-[var(--surface-solid)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                                  )}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {availableCategories.length > 0 && (
                          <div role="group" aria-label="التصنيف">
                            <div className="mb-1.5 text-[11px] font-medium text-[var(--ink-muted)]">
                              التصنيف
                            </div>
                            <div className="flex flex-col gap-1">
                              <button
                                type="button"
                                aria-pressed={categoryFilter === 'all'}
                                onClick={() => {
                                  setCategoryFilter('all');
                                  setFilterMenuOpen(false);
                                  filterButtonRef.current?.focus();
                                }}
                                className={cn(
                                  'flex items-center justify-between rounded-lg px-2.5 py-1.5 text-right text-[11.5px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-[var(--accent)]',
                                  categoryFilter === 'all'
                                    ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                                    : 'text-[var(--ink)] hover:bg-[var(--accent-soft)]/50'
                                )}
                              >
                                <span>جميع التصنيفات</span>
                                {categoryFilter === 'all' && (
                                  <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
                                )}
                              </button>
                              {availableCategories.map((cat) => {
                                const active = categoryFilter === cat;
                                return (
                                  <button
                                    key={cat}
                                    type="button"
                                    aria-pressed={active}
                                    onClick={() => {
                                      setCategoryFilter((prev) => (prev === cat ? 'all' : cat));
                                      setFilterMenuOpen(false);
                                      filterButtonRef.current?.focus();
                                    }}
                                    className={cn(
                                      'flex items-center justify-between rounded-lg px-2.5 py-1.5 text-right text-[11.5px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-[var(--accent)]',
                                      active
                                        ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                                        : 'text-[var(--ink)] hover:bg-[var(--accent-soft)]/50'
                                    )}
                                  >
                                    <span className="truncate">{cat}</span>
                                    {active && (
                                      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]" />
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* View mode toggle: Wooden shelf vs Editorial grid */}
              <div
                role="group"
                aria-label="طريقة عرض الإصدارات"
                className="flex h-9 items-center gap-0.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] p-0.5"
              >
                <button
                  type="button"
                  onClick={() => setViewMode('shelf')}
                  aria-pressed={viewMode === 'shelf'}
                  aria-label="عرض الرف الخشبي"
                  title="عرض الرف الخشبي"
                  className={cn(
                    'inline-flex h-8 w-8 items-center justify-center rounded-lg transition-colors',
                    viewMode === 'shelf'
                      ? 'bg-[var(--surface-solid)] text-[var(--accent)] shadow-xs'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  )}
                >
                  <Library className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('grid')}
                  aria-pressed={viewMode === 'grid'}
                  aria-label="عرض شبكي"
                  title="عرض شبكي"
                  className={cn(
                    'inline-flex h-8 w-8 items-center justify-center rounded-lg transition-colors',
                    viewMode === 'grid'
                      ? 'bg-[var(--surface-solid)] text-[var(--accent)] shadow-xs'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  )}
                >
                  <LayoutGrid className="h-4 w-4" />
                </button>
              </div>

              {/* Icon-only Light / Dark theme toggle */}
              <button
                type="button"
                onClick={onToggleTheme}
                aria-label={theme === 'light' ? 'الوضع الليلي' : 'الوضع النهاري'}
                title={theme === 'light' ? 'الوضع الليلي' : 'الوضع النهاري'}
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
              >
                {theme === 'light' ? (
                  <Moon className="h-4 w-4" />
                ) : (
                  <Sun className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          {/* Active filter summary pills (shown only when a filter, category, sort, or search is active) */}
          {hasActiveFilters && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[var(--ink-muted)]">
              <div className="flex flex-wrap items-center gap-1.5">
                {filter === 'available' && (
                  <button
                    type="button"
                    onClick={() => setFilter('all')}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent)]"
                  >
                    متاح
                    <X className="h-3 w-3" />
                  </button>
                )}
                {filter === 'offers' && (
                  <button
                    type="button"
                    onClick={() => setFilter('all')}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent)]"
                  >
                    عروض
                    <X className="h-3 w-3" />
                  </button>
                )}
                {filter === 'my-library' && (
                  <button
                    type="button"
                    onClick={() => setFilter('all')}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent)]"
                  >
                    مكتبتي
                    <X className="h-3 w-3" />
                  </button>
                )}
                {filter === 'coming-soon' && (
                  <button
                    type="button"
                    onClick={() => setFilter('all')}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent)]"
                  >
                    قريباً
                    <X className="h-3 w-3" />
                  </button>
                )}
                {filter === 'free' && (
                  <button
                    type="button"
                    onClick={() => setFilter('all')}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent)]"
                  >
                    مجاني
                    <X className="h-3 w-3" />
                  </button>
                )}
                {filter === 'paid' && (
                  <button
                    type="button"
                    onClick={() => setFilter('all')}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent)]"
                  >
                    مدفوع
                    <X className="h-3 w-3" />
                  </button>
                )}
                {filter === 'wishlist' && (
                  <button
                    type="button"
                    onClick={() => setFilter('all')}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent)]"
                  >
                    قائمتي
                    <X className="h-3 w-3" />
                  </button>
                )}
                {categoryFilter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setCategoryFilter('all')}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent)]"
                  >
                    <span className="max-w-[160px] truncate">{categoryFilter}</span>
                    <X className="h-3 w-3 shrink-0" />
                  </button>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <span className="font-mono-num text-[var(--ink)]">
                  {filteredBooks.length}/{catalogBooks.length}
                </span>
                <button
                  type="button"
                  onClick={resetAllFilters}
                  aria-label="إعادة ضبط التصفية"
                  title="إعادة ضبط"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-solid)] text-[var(--ink-muted)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                >
                  <RotateCcw className="h-3 w-3" />
                </button>
              </div>
            </div>
          )}

          {viewMode === 'grid' ? (
            <div className="mt-7 sm:mt-8">
              {filteredBooks.length === 0 ? (
                <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-4 py-14 text-center text-xs text-[var(--ink-muted)] sm:text-sm">
                  لا توجد كتب مطابقة للبحث أو التصفية الحالية.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {filteredBooks.map((book) => {
                    const isAvailable = book.status === 'available';
                    const isLocked = isBookPaidLocked(book);
                    const isUnlocked = isBookPaidUnlocked(book);
                    const showNew = isNewBadgeActive(book);
                    const priceInfo = getEffectiveBookPrice(book);
                    const showPromo = isAvailable && priceInfo.promoActive && !isUnlocked;
                    const p = bookProgress[book.id] ?? 1;
                    const total = getBookTotalPages(book);
                    const pct =
                      isAvailable && p > 1 && total > 0
                        ? Math.min(100, Math.round((p / total) * 100))
                        : 0;
                    return (
                      <article
                        key={book.id}
                        className="flex flex-col rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] p-3.5 transition hover:border-[var(--border-strong)] sm:p-4"
                      >
                        <div className="flex gap-3.5">
                          <button
                            type="button"
                            onClick={() => setQuickPreviewBook(book)}
                            className="relative w-20 shrink-0 self-start overflow-hidden rounded-lg border border-[var(--border-hairline)] shadow-md sm:w-24"
                          >
                            {isAvailable ? (
                              book.coverThumbUrl && !failedCoverIds.has(book.id) ? (
                                <img
                                  src={book.coverThumbUrl}
                                  alt={`غلاف كتاب ${book.title}`}
                                  draggable={false}
                                  referrerPolicy="no-referrer"
                                  loading="lazy"
                                  decoding="async"
                                  onError={() => markCoverFailed(book.id)}
                                  className="aspect-[1043/1451] w-full object-cover"
                                />
                              ) : (
                                <BookCoverFallback book={book} theme={theme} compact />
                              )
                            ) : (
                              <UpcomingBookCover book={book} theme={theme} />
                            )}
                          </button>

                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1">
                              <span className="font-mono-num text-[10px] font-semibold text-[var(--ink-muted)]">
                                #{book.orderNumber}
                              </span>
                              {showNew && (
                                <span className="rounded bg-emerald-700 px-1.5 py-0.5 text-[9.5px] font-bold text-white">
                                  جديد
                                </span>
                              )}
                              {showPromo && (
                                <span className="rounded bg-rose-700 px-1.5 py-0.5 text-[9.5px] font-bold text-white">
                                  {priceInfo.promoLabel}
                                </span>
                              )}
                            </div>

                            <h3 className="font-display mt-1 text-base font-bold leading-snug text-[var(--ink)] line-clamp-2">
                              {book.title}
                            </h3>
                            <p className="mt-0.5 truncate text-[11px] text-[var(--ink-muted)]">
                              {book.author}
                              {book.category ? ` · ${book.category}` : ''}
                            </p>

                            {book.summary && (
                              <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-[var(--ink-muted)]">
                                {book.summary}
                              </p>
                            )}

                            <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs">
                              {!isAvailable ? (
                                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--ink-muted)]">
                                  <Clock className="h-3 w-3" />
                                  يصدر قريباً
                                </span>
                              ) : isLocked ? (
                                <span className="font-mono-num inline-flex items-center gap-1 font-bold text-amber-700 dark:text-amber-300">
                                  <Lock className="h-3 w-3" />
                                  {formatBookPrice(priceInfo.currentPrice, book.currency)}
                                  {priceInfo.hasDiscount && (
                                    <span className="text-[11px] font-normal text-[var(--ink-muted)] line-through">
                                      {formatBookPrice(priceInfo.originalPrice, book.currency)}
                                    </span>
                                  )}
                                </span>
                              ) : isUnlocked ? (
                                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                                  <Unlock className="h-3 w-3" />
                                  مُتاح لك
                                </span>
                              ) : (
                                <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                                  مجاني
                                </span>
                              )}
                            </div>

                            {pct > 0 && (
                              <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-[var(--border-hairline)]">
                                <div
                                  className="h-full rounded-full"
                                  style={{
                                    width: `${pct}%`,
                                    background:
                                      'linear-gradient(to left, var(--brass-bottom), var(--brass-top))',
                                  }}
                                />
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="mt-3.5 flex items-center gap-2 border-t border-[var(--border-hairline)] pt-3">
                          {isAvailable ? (
                            <button
                              type="button"
                              onClick={() => onOpenBook(book.id)}
                              className="btn-brass inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-semibold"
                            >
                              {isLocked ? (
                                <>
                                  <Lock className="h-3.5 w-3.5" />
                                  شراء
                                </>
                              ) : (
                                <>
                                  <BookOpen className="h-3.5 w-3.5" />
                                  {pct > 0 ? 'متابعة' : 'اقرأ'}
                                </>
                              )}
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onOpenReleaseAlert(book)}
                              className="inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-solid)] px-3 text-xs font-semibold text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                            >
                              <Bell className="h-3.5 w-3.5" />
                              نبّهني
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => setQuickPreviewBook(book)}
                            aria-label={`معاينة كتاب ${book.title}`}
                            title="معاينة سريعة"
                            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-solid)] text-[var(--ink-muted)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
                          >
                            <Eye className="h-4 w-4" />
                          </button>

                          {isAvailable && book.showShareQr !== false ? (
                            <button
                              type="button"
                              onClick={() => onShareBook(book.id)}
                              aria-label={`مشاركة كتاب ${book.title}`}
                              title="مشاركة"
                              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-solid)] text-[var(--ink-muted)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
                            >
                              <QrCode className="h-4 w-4" />
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onToggleWishlist(book.id)}
                              aria-label={
                                wishlistSet.has(book.id)
                                  ? `إزالة ${book.title} من قائمتي`
                                  : `إضافة ${book.title} إلى قائمتي`
                              }
                              className={cn(
                                'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition',
                                wishlistSet.has(book.id)
                                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                                  : 'border-[var(--border-hairline)] bg-[var(--surface-solid)] text-[var(--ink-muted)] hover:border-[var(--accent)] hover:text-[var(--accent)]'
                              )}
                            >
                              <Heart
                                className={cn(
                                  'h-4 w-4',
                                  wishlistSet.has(book.id) && 'fill-current'
                                )}
                              />
                            </button>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
          /* Realistic Multi-Row Wooden Gallery Bookshelf (auto-wraps cleanly, max 6 shelves/page, plaques embedded inside the wood beam) */
          <div
            ref={shelfWallRef}
            tabIndex={0}
            aria-label="أرفف الكتب — استخدم أسهم لوحة المفاتيح للتنقل بين صفحات الأرفف"
            onTouchStart={(event) => {
              shelfSwipeConsumedRef.current = false;
              const target = event.target as HTMLElement;
              if (target.closest('a, input, select, textarea, [data-no-shelf-swipe]')) {
                shelfTouchStartRef.current = null;
                return;
              }
              const touch = event.touches[0];
              if (touch) shelfTouchStartRef.current = { x: touch.clientX, y: touch.clientY };
            }}
            onTouchEnd={(event) => {
              const start = shelfTouchStartRef.current;
              shelfTouchStartRef.current = null;
              if (!start || shelfPages.length < 2) return;

              const touch = event.changedTouches[0];
              if (!touch) return;

              const deltaX = touch.clientX - start.x;
              const deltaY = touch.clientY - start.y;
              if (Math.abs(deltaX) < 60 || Math.abs(deltaX) <= Math.abs(deltaY) * 1.2) return;

              shelfSwipeConsumedRef.current = true;
              if (deltaX > 0) {
                setShelfPageDirection('next');
                setShelfPage((page) => Math.min(shelfPages.length - 1, page + 1));
              } else {
                setShelfPageDirection('prev');
                setShelfPage((page) => Math.max(0, page - 1));
              }
            }}
            onClickCapture={(event) => {
              if (!shelfSwipeConsumedRef.current) return;
              shelfSwipeConsumedRef.current = false;
              event.preventDefault();
              event.stopPropagation();
            }}
            className="real-shelf-wall relative mt-7 touch-pan-y overflow-hidden rounded-2xl px-2.5 pb-6 pt-7 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]/60 sm:mt-8 sm:px-7 sm:pb-8 sm:pt-10"
          >
            {/* Soft overhead gallery lamp spotlight onto the shelf */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-0 left-1/2 h-28 w-[84%] -translate-x-1/2 opacity-60 blur-2xl sm:h-32 sm:w-[78%]"
              style={{
                background:
                  'radial-gradient(ellipse at 50% 0%, color-mix(in srgb, var(--brass-top) 26%, transparent) 0%, transparent 72%)',
              }}
            />

            {filteredBooks.length === 0 ? (
              <div className="relative z-10 px-4 py-12 text-center text-xs text-[var(--ink-muted)] sm:py-16 sm:text-sm">
                لا توجد كتب مطابقة للبحث أو التصفية الحالية.
              </div>
            ) : (
              <div
                key={`shelf-page-${safeShelfPage}`}
                className={`shelf-page-enter shelf-page-enter-${shelfPageDirection} relative z-10 space-y-6 sm:space-y-8`}
              >
                {visibleShelves.map((rowBooks, rowIdx) => {
                  const slotCount = Math.max(1, rowBooks.length);
                  const colTemplate = `repeat(${slotCount}, minmax(0, 1fr))`;

                  return (
                    <div key={`${safeShelfPage}-${rowIdx}`} className="mx-auto w-full max-w-[960px]">
                      {/* Row of upright 3D books resting directly on the wooden ledge */}
                      <div className="relative z-10 flex items-end justify-center px-1 sm:px-3">
                        {/* Right L-shaped brass/accent bookend */}
                        <div
                          aria-hidden="true"
                          className="relative mb-[1px] ml-1.5 flex h-[54px] w-[10px] shrink-0 items-end justify-end sm:ml-3 sm:h-[82px] sm:w-[16px]"
                        >
                          <div className="shelf-bookend-blade h-full w-[3.5px] rounded-t-[2px] sm:w-[4.5px]" />
                          <div className="shelf-bookend-blade absolute bottom-0 right-0 h-[3px] w-full rounded-l-[1px] sm:h-[4px]" />
                        </div>

                        <div
                          className="grid flex-1 items-end justify-items-center gap-2 sm:gap-5"
                          style={{ gridTemplateColumns: colTemplate }}
                        >
                          {rowBooks.map((book) => {
                            const isAvailable = book.status === 'available';
                            const isPreviewing = previewBook?.id === book.id;

                            return (
                              <div
                                key={book.id}
                                className="group relative flex w-full max-w-[146px] flex-col items-center"
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (isAvailable) {
                                      onOpenBook(book.id);
                                    } else {
                                      setPreviewBook((prev) =>
                                        prev?.id === book.id ? null : book
                                      );
                                    }
                                  }}
                                  aria-label={
                                    isAvailable
                                      ? `فتح كتاب ${book.title}`
                                      : `${book.title} — يصدر قريباً`
                                  }
                                  className={cn(
                                    'relative block w-full max-w-[104px] origin-bottom cursor-pointer transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--accent)] sm:max-w-[132px]',
                                    !isAvailable &&
                                      !isPreviewing &&
                                      'opacity-80 saturate-[0.75] hover:opacity-95 hover:saturate-95',
                                    isPreviewing
                                      ? '-translate-y-1.5 scale-[1.02] opacity-100 saturate-100 sm:-translate-y-2'
                                      : isAvailable
                                      ? 'group-hover:-translate-y-2 group-hover:scale-[1.025]'
                                      : 'group-hover:-translate-y-1'
                                  )}
                                >
                                  <div className="relative flex items-stretch">
                                    <div
                                      data-protected-media="true"
                                      className={cn(
                                        'relative z-10 flex-1 select-none overflow-hidden rounded-r-[3px] rounded-l-[1px] border shadow-[-4px_10px_18px_-6px_rgba(0,0,0,0.42)] sm:rounded-r-[4px] sm:shadow-[-6px_12px_22px_-8px_rgba(0,0,0,0.42)]',
                                        isAvailable
                                          ? isBookPaidLocked(book)
                                            ? 'border-[#d4a96a]/80 ring-1 ring-[#d4a96a]/45'
                                            : isBookPaidUnlocked(book)
                                            ? 'border-emerald-500/65 ring-1 ring-emerald-500/35'
                                            : 'border-black/15'
                                          : 'border-dashed border-white/25',
                                        isPreviewing && 'ring-1 ring-[var(--accent)]/60'
                                      )}
                                    >
                                      {isAvailable ? (
                                        book.coverThumbUrl && !failedCoverIds.has(book.id) ? (
                                          <img
                                            src={book.coverThumbUrl}
                                            alt={`غلاف كتاب ${book.title}`}
                                            draggable={false}
                                            referrerPolicy="no-referrer"
                                            loading="lazy"
                                            decoding="async"
                                            onError={() => markCoverFailed(book.id)}
                                            className="pointer-events-none aspect-[1043/1451] w-full select-none object-cover"
                                          />
                                        ) : (
                                          <BookCoverFallback book={book} theme={theme} compact />
                                        )
                                      ) : (
                                        <UpcomingBookCover book={book} theme={theme} />
                                      )}
                                      <div
                                        aria-hidden="true"
                                        className="pointer-events-none absolute inset-y-0 right-0 w-2 bg-gradient-to-l from-black/30 via-white/10 to-transparent sm:w-2.5"
                                      />
                                        <div
                                          aria-hidden="true"
                                          className={cn(
                                            'pointer-events-none absolute inset-0',
                                            isAvailable
                                              ? 'bg-gradient-to-br from-white/12 via-transparent to-black/12'
                                              : 'bg-gradient-to-br from-white/6 via-transparent to-black/20'
                                          )}
                                        />
                                        {(() => {
                                          const isUnlocked = isBookPaidUnlocked(book);
                                          const showNew = isNewBadgeActive(book);
                                          const priceInfo = getEffectiveBookPrice(book);
                                          const showPromo = priceInfo.promoActive && !isUnlocked;
                                          return (
                                            <>
                                              {(showNew || showPromo) && (
                                                <div className="pointer-events-none absolute right-0.5 top-0.5 z-20 flex max-w-[48%] flex-col items-end gap-0.5 sm:right-1 sm:top-1">
                                                  {showNew && (
                                                    <span className="inline-flex max-w-full items-center truncate rounded border border-emerald-300/70 bg-emerald-700/95 px-1 py-0.5 text-[7px] font-bold leading-none text-white shadow sm:px-1.5 sm:text-[8.5px]">
                                                      جديد
                                                    </span>
                                                  )}
                                                  {showPromo && (
                                                    <span className="inline-flex max-w-full items-center truncate rounded border border-rose-300/70 bg-rose-700/95 px-1 py-0.5 text-[7px] font-bold leading-none text-white shadow sm:px-1.5 sm:text-[8.5px]">
                                                      {priceInfo.promoLabel}
                                                    </span>
                                                  )}
                                                </div>
                                              )}
                                              {isBookPaidLocked(book) ? (
                                                <span className="absolute left-0.5 top-0.5 z-20 inline-flex max-w-[52%] flex-col items-start rounded border border-[#e7c687]/80 bg-[#18130d]/92 px-1 py-0.5 text-[7px] font-bold leading-tight text-[#f3d494] shadow backdrop-blur-xs sm:left-1 sm:top-1 sm:px-1.5 sm:text-[9px]">
                                                  <span className="inline-flex max-w-full items-center gap-0.5 truncate">
                                                    <Lock className="h-2 w-2 shrink-0 sm:h-2.5 sm:w-2.5" />
                                                    {formatBookPrice(priceInfo.currentPrice, book.currency)}
                                                  </span>
                                                  {priceInfo.hasDiscount && (
                                                    <span className="hidden font-mono-num text-[7px] font-normal text-white/65 line-through sm:inline">
                                                      {formatBookPrice(priceInfo.originalPrice, book.currency)}
                                                    </span>
                                                  )}
                                                </span>
                                              ) : isUnlocked ? (
                                                <span className="absolute left-0.5 top-0.5 z-20 inline-flex max-w-[48%] items-center gap-0.5 truncate rounded border border-emerald-400/70 bg-emerald-950/90 px-1 py-0.5 text-[7px] font-bold leading-none text-emerald-200 shadow backdrop-blur-xs sm:left-1 sm:top-1 sm:px-1.5 sm:text-[9px]">
                                                  <Unlock className="h-2 w-2 shrink-0 sm:h-2.5 sm:w-2.5" />
                                                  مُتاح
                                                </span>
                                              ) : null}
                                              {showPromo && priceInfo.remainingLabelAr && (
                                                <span className="pointer-events-none absolute inset-x-0 bottom-0 z-20 truncate bg-rose-950/88 px-1 py-0.5 text-center text-[6.5px] font-semibold text-rose-100 sm:text-[8px]">
                                                  {priceInfo.remainingLabelAr}
                                                </span>
                                              )}
                                            </>
                                          );
                                        })()}
                                      </div>
                                    <div
                                      aria-hidden="true"
                                      className={cn(
                                        'shelf-book-pages my-[1.5px] w-[5px] shrink-0 rounded-l-[2px] sm:my-[2px] sm:w-[8px]',
                                        !isAvailable && 'opacity-55'
                                      )}
                                    />
                                  </div>
                                </button>

                                <div
                                  aria-hidden="true"
                                  className={cn(
                                    'shelf-book-contact-shadow pointer-events-none -mt-[2px] h-[5px] w-[92%] transition-all duration-300 sm:h-[6px]',
                                    isPreviewing
                                      ? 'scale-x-90 opacity-45 blur-[2px]'
                                      : 'opacity-85 group-hover:scale-x-90 group-hover:opacity-45 group-hover:blur-[2px]'
                                  )}
                                />
                              </div>
                            );
                          })}
                        </div>

                        {/* Left L-shaped brass/accent bookend */}
                        <div
                          aria-hidden="true"
                          className="relative mb-[1px] mr-1.5 flex h-[54px] w-[10px] shrink-0 items-end justify-start sm:mr-3 sm:h-[82px] sm:w-[16px]"
                        >
                          <div className="shelf-bookend-blade h-full w-[3.5px] rounded-t-[2px] sm:w-[4.5px]" />
                          <div className="shelf-bookend-blade absolute bottom-0 left-0 h-[3px] w-full rounded-r-[1px] sm:h-[4px]" />
                        </div>
                      </div>

                      {/* Thick Walnut Shelf Plank with catalog nameplates embedded directly inside the wooden front beam */}
                      <div className="relative z-0 -mt-[10px] w-full sm:-mt-[12px]">
                        <div
                          aria-hidden="true"
                          className="real-shelf-ledge-top mx-[3px] h-[11px] rounded-t-[2px] sm:mx-[4px] sm:h-[14px]"
                          style={{
                            clipPath: 'polygon(1.6% 0%, 98.4% 0%, 100% 100%, 0% 100%)',
                          }}
                        />
                        <div className="real-shelf-front flex w-full items-stretch rounded-b-[5px] px-1 py-1.5 sm:px-3 sm:py-2">
                          <div aria-hidden="true" className="ml-1.5 w-[10px] shrink-0 sm:ml-3 sm:w-[16px]" />
                          <div
                            className="grid flex-1 items-stretch justify-items-center gap-1.5 sm:gap-5"
                            style={{ gridTemplateColumns: colTemplate }}
                          >
                            {rowBooks.map((book) => {
                              const isAvailable = book.status === 'available';
                              const p = bookProgress[book.id] ?? 1;
                              const total = getBookTotalPages(book);
                              const pct =
                                isAvailable && p > 1
                                  ? Math.min(100, Math.round((p / total) * 100))
                                  : 0;
                              const isPreviewing = previewBook?.id === book.id;

                              return (
                                <div
                                  key={book.id}
                                  className={cn(
                                    'group/plaque relative flex w-full max-w-[152px] min-w-0 flex-col justify-between overflow-hidden rounded-[4px] px-1 py-1 text-center transition-all duration-200 sm:px-2 sm:py-1.5',
                                    isAvailable
                                      ? 'shelf-beam-plaque hover:brightness-105'
                                      : cn(
                                          'shelf-beam-plaque-upcoming opacity-90 hover:opacity-100',
                                          isPreviewing && 'border-solid border-[var(--accent)] opacity-100'
                                        )
                                  )}
                                >
                                  {/* Accent foil line engraved along top of beam plaque */}
                                  <span
                                    aria-hidden="true"
                                    className="pointer-events-none absolute inset-x-0 top-0 h-[2px]"
                                    style={{
                                      background: isAvailable
                                        ? `linear-gradient(to left, transparent, ${book.palette.swatchHex}, transparent)`
                                        : `linear-gradient(to left, transparent, ${book.palette.swatchHex}88, transparent)`,
                                    }}
                                  />
                                  {/* Mounting brass pins */}
                                  <span
                                    aria-hidden="true"
                                    className="shelf-plaque-pin pointer-events-none absolute right-1 top-1/2 h-[3px] w-[3px] -translate-y-1/2 rounded-full opacity-80"
                                  />
                                  <span
                                    aria-hidden="true"
                                    className="shelf-plaque-pin pointer-events-none absolute left-1 top-1/2 h-[3px] w-[3px] -translate-y-1/2 rounded-full opacity-80"
                                  />

                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (isAvailable) {
                                        onOpenBook(book.id);
                                      } else {
                                        setPreviewBook((prev) =>
                                          prev?.id === book.id ? null : book
                                        );
                                      }
                                    }}
                                    className="flex min-w-0 cursor-pointer items-center justify-center gap-1 px-1.5 focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
                                  >
                                    <span className="font-mono-num shrink-0 text-[8.5px] font-medium text-[var(--ink-muted)] sm:text-[9.5px]">
                                      {book.orderNumber}
                                    </span>
                                    <span
                                      className={cn(
                                        'font-display truncate text-[9.5px] leading-tight sm:text-[11.5px]',
                                        isAvailable
                                          ? 'font-bold text-[var(--ink)] group-hover/plaque:text-[var(--accent)]'
                                          : 'font-semibold text-[var(--ink-muted)]'
                                      )}
                                    >
                                      {book.title}
                                    </span>
                                  </button>

                                  <div className="mt-0.5 flex min-w-0 items-center justify-center gap-1 border-t border-[var(--border-hairline)] pt-0.5 text-[8px] text-[var(--ink-muted)] sm:gap-1.5 sm:text-[9.5px]">
                                    {isAvailable ? (
                                      <>
                                        {isBookPaidLocked(book) ? (
                                          (() => {
                                            const priceInfo = getEffectiveBookPrice(book);
                                            return (
                                              <span className="font-mono-num inline-flex min-w-0 items-center gap-1 truncate font-bold text-amber-700 dark:text-amber-300">
                                                <Lock className="h-2.5 w-2.5 shrink-0" />
                                                <span className="truncate">{formatBookPrice(priceInfo.currentPrice, book.currency)}</span>
                                                {priceInfo.hasDiscount && (
                                                  <span className="hidden font-normal text-[var(--ink-muted)] line-through sm:inline">
                                                    {formatBookPrice(priceInfo.originalPrice, book.currency)}
                                                  </span>
                                                )}
                                              </span>
                                            );
                                          })()
                                        ) : isBookPaidUnlocked(book) && pct === 0 && p < 86 ? (
                                          <span className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-emerald-700 dark:text-emerald-400">
                                            <Unlock className="h-2.5 w-2.5" />
                                            <span>مُتاح لك</span>
                                          </span>
                                        ) : p >= 86 ? (
                                          <span className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-emerald-700 dark:text-emerald-400">
                                            <CheckCircle2 className="h-2.5 w-2.5" />
                                            <span>مكتمل</span>
                                          </span>
                                        ) : pct >= 40 ? (
                                          <span className="truncate font-semibold text-[var(--accent)]">
                                            {pct}% مقروء
                                          </span>
                                        ) : pct > 0 ? (
                                          <span className="font-mono-num truncate font-semibold text-[var(--accent)]">
                                            {pct}% مقروء
                                          </span>
                                        ) : (
                                          <span className="truncate font-medium text-[var(--accent)]">
                                            متاح الآن
                                          </span>
                                        )}
                                        <span aria-hidden="true" className="opacity-35">|</span>
                                        <button
                                          type="button"
                                          onClick={() => setQuickPreviewBook(book)}
                                          aria-label={`معاينة كتاب ${book.title}`}
                                          title="معاينة سريعة"
                                          className="inline-flex shrink-0 cursor-pointer items-center gap-0.5 rounded px-0.5 text-[var(--ink-muted)] transition-colors hover:text-[var(--accent)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
                                        >
                                          <Eye className="h-2.5 w-2.5" />
                                        </button>
                                        {book.showShareQr !== false && (
                                          <button
                                            type="button"
                                            onClick={() => onShareBook(book.id)}
                                            aria-label={`مشاركة رابط كتاب ${book.title}`}
                                            title={`مشاركة كتاب ${book.title} مباشرة`}
                                            className="inline-flex shrink-0 cursor-pointer items-center gap-0.5 rounded px-0.5 text-[var(--ink-muted)] transition-colors hover:text-[var(--accent)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
                                          >
                                            <QrCode className="h-2.5 w-2.5" />
                                            <span className="hidden sm:inline">مشاركة</span>
                                          </button>
                                        )}
                                      </>
                                    ) : (
                                      <>
                                        <button
                                          type="button"
                                          onClick={() => onToggleWishlist(book.id)}
                                          aria-label={
                                            wishlistSet.has(book.id)
                                              ? `إزالة ${book.title} من قائمة الرغبات`
                                              : `إضافة ${book.title} إلى قائمة الرغبات`
                                          }
                                          title="أرغب بقراءته"
                                          className={cn(
                                            'inline-flex shrink-0 cursor-pointer items-center gap-0.5 rounded px-0.5 transition-colors hover:text-[var(--accent)]',
                                            wishlistSet.has(book.id)
                                              ? 'text-[var(--accent)]'
                                              : 'text-[var(--ink-muted)]'
                                          )}
                                        >
                                          <Heart
                                            className={cn(
                                              'h-2.5 w-2.5',
                                              wishlistSet.has(book.id) && 'fill-current'
                                            )}
                                          />
                                          <span className="hidden sm:inline">
                                            {wishlistSet.has(book.id) ? 'بقائمتي' : 'رغبة'}
                                          </span>
                                        </button>
                                        <span aria-hidden="true" className="opacity-35">|</span>
                                        <button
                                          type="button"
                                          onClick={() => onOpenReleaseAlert(book)}
                                          aria-label={`تنبيه صدور ${book.title}`}
                                          title="نبّهني عند الصدور"
                                          className="inline-flex shrink-0 cursor-pointer items-center gap-0.5 rounded px-0.5 text-[var(--ink-muted)] transition-colors hover:text-[var(--accent)]"
                                        >
                                          <Bell className="h-2.5 w-2.5" />
                                          <span className="hidden sm:inline">تنبيه</span>
                                        </button>
                                      </>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                          <div aria-hidden="true" className="mr-1.5 w-[10px] shrink-0 sm:mr-3 sm:w-[16px]" />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Ultra-compact pagination bar under shelves */}
            {showShelfPagination && shelfPages.length > 1 && (
              <nav
                aria-label="التنقل بين صفحات الأرفف"
                className="relative z-10 mt-5 flex items-center justify-center gap-2 border-t border-[var(--border-hairline)] pt-4"
              >
                <button
                  type="button"
                  disabled={safeShelfPage === 0}
                  aria-label="الصفحة السابقة"
                  title="السابق (سهم يمين)"
                  onClick={() => {
                    setShelfPageDirection('prev');
                    setShelfPage((p) => Math.max(0, p - 1));
                    scrollToSection('library-shelf');
                  }}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--surface-solid)] text-[var(--ink)] transition hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-35"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>

                <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--surface-solid)] px-2.5 py-1">
                  {shelfPages.length <= 6 &&
                    shelfPages.map((_, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => {
                          setShelfPageDirection(idx > safeShelfPage ? 'next' : 'prev');
                          setShelfPage(idx);
                          scrollToSection('library-shelf');
                        }}
                        aria-label={`صفحة ${idx + 1}`}
                        aria-current={idx === safeShelfPage ? 'page' : undefined}
                        className={cn(
                          'h-2 rounded-full transition-all',
                          idx === safeShelfPage
                            ? 'w-5 bg-[var(--accent)]'
                            : 'w-2 bg-[var(--ink-muted)]/35 hover:bg-[var(--accent)]/60'
                        )}
                      />
                    ))}
                  <span className="font-mono-num pr-1 text-[11px] font-semibold text-[var(--ink-muted)]">
                    {safeShelfPage + 1}/{shelfPages.length}
                  </span>
                </div>

                <button
                  type="button"
                  disabled={safeShelfPage >= shelfPages.length - 1}
                  aria-label="الصفحة التالية"
                  title="التالي (سهم يسار)"
                  onClick={() => {
                    setShelfPageDirection('next');
                    setShelfPage((p) => Math.min(shelfPages.length - 1, p + 1));
                    scrollToSection('library-shelf');
                  }}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--surface-solid)] text-[var(--ink)] transition hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-35"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
              </nav>
            )}
          </div>
          )}
        </section>

        <AcquisitionStepsSection />

        <footer className="mt-10 flex flex-col items-center justify-between gap-3 border-t border-[var(--border-hairline)] pb-1 pt-6 text-xs text-[var(--ink-muted)] sm:mt-12 sm:flex-row sm:pl-14 xl:pl-0">
          <div className="flex items-center gap-2.5">
            <PublisherCrest className="h-5 w-5" />
            <span>
              {LIBRARY_BRAND.title} · {LIBRARY_BRAND.author}
            </span>
          </div>
          <nav
            aria-label="روابط التذييل"
            className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2"
          >
            <button
              type="button"
              onClick={onOpenPrivacy}
              className="inline-flex items-center gap-1 transition-colors hover:text-[var(--ink)]"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              الخصوصية والبيانات
            </button>
            <button
              type="button"
              onClick={() => setDevContactOpen(true)}
              aria-label="معلومات المطور وطرق التواصل"
              className="rounded-lg px-2 py-1 transition-colors hover:bg-[var(--accent-soft)] hover:text-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/40"
            >
              جميع الحقوق محفوظة ©{' '}
              <span className="font-mono-num">{currentYear}</span>
            </button>
          </nav>
        </footer>
      </main>

      {/* Interactive Scroll-to-Top button with live circular scroll progress */}
      <button
        type="button"
        aria-label="الصعود إلى أعلى الصفحة"
        title="الصعود للأعلى"
        aria-hidden={!showScrollTop}
        tabIndex={showScrollTop ? 0 : -1}
        onClick={() => {
          scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        className={cn(
          'group fixed bottom-[max(0.875rem,env(safe-area-inset-bottom))] left-[max(0.875rem,var(--safe-x))] z-30 flex h-10 w-10 items-center justify-center rounded-full border border-[var(--border-strong)] bg-[var(--surface-solid)]/92 text-[var(--ink)] shadow-[0_8px_22px_-6px_rgba(0,0,0,0.28)] backdrop-blur-md transition-all duration-300 ease-out hover:-translate-y-0.5 hover:border-[var(--accent)] hover:text-[var(--accent)] active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] sm:h-11 sm:w-11',
          showScrollTop
            ? 'translate-y-0 scale-100 opacity-100 pointer-events-auto'
            : 'translate-y-4 scale-90 opacity-0 pointer-events-none'
        )}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 44 44"
          className="pointer-events-none absolute inset-0 h-full w-full -rotate-90"
        >
          <circle
            cx="22"
            cy="22"
            r="20"
            fill="none"
            stroke="var(--border-hairline)"
            strokeWidth="2"
          />
          <circle
            cx="22"
            cy="22"
            r="20"
            fill="none"
            stroke="var(--accent)"
            strokeWidth="2"
            strokeLinecap="round"
            strokeDasharray={2 * Math.PI * 20}
            strokeDashoffset={2 * Math.PI * 20 * (1 - scrollProgress)}
            className="transition-[stroke-dashoffset] duration-150 ease-out"
          />
        </svg>
        <ArrowUp className="relative z-10 h-4 w-4 transition-transform duration-200 group-hover:-translate-y-0.5" />
      </button>

      <BookQuickPreviewModal
        book={quickPreviewBook}
        theme={theme}
        currentPage={quickPreviewBook ? bookProgress[quickPreviewBook.id] ?? 1 : 1}
        isPaidLocked={quickPreviewBook ? isBookPaidLocked(quickPreviewBook) : false}
        isPaidUnlocked={quickPreviewBook ? isBookPaidUnlocked(quickPreviewBook) : false}
        isWishlisted={quickPreviewBook ? wishlistSet.has(quickPreviewBook.id) : false}
        onClose={() => setQuickPreviewBook(null)}
        onOpenBook={onOpenBook}
        onShareBook={onShareBook}
        onToggleWishlist={onToggleWishlist}
        onOpenReleaseAlert={onOpenReleaseAlert}
      />

      <DeveloperContactModal
        open={devContactOpen}
        onClose={() => setDevContactOpen(false)}
      />
    </div>
  );
}
