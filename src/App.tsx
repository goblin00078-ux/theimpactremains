import { Suspense, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { Toaster, toast as sonnerToast } from 'sonner';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  CheckCircle2,
  Clock,
  Copy,
  MessageCircle,
  Minimize2,
  ShieldCheck,
  Tag,
  Unlock,
} from 'lucide-react';
import {
  auth,
  signInWithGoogle,
  signOutReader,
  ensureAndLoadReaderProfile,
  saveCloudProgress,
  loadCloudBookProgress,
  saveCloudBookProgress,
  saveCloudPreferences,
  loadCloudBookmarks,
  upsertCloudBookmark,
  deleteCloudBookmark,
  loadCloudWishlist,
  toggleCloudWishlist,
  deleteAllReaderCloudData,
} from './lib/firebase';
import {
  DEFAULT_PREFS,
  loadLocalPage,
  saveLocalPage,
  loadLocalPrefs,
  saveLocalPrefs,
  loadLocalBookmarks,
  saveLocalBookmarks,
  loadNightDim,
  saveNightDim,
  loadLastOpenedBookId,
  saveLastOpenedBookId,
  loadLocalWishlist,
  saveLocalWishlist,
  loadSubscribedBookIds,
  saveSubscribedBookIds,
  clearAllLocalReaderData,
} from './lib/localStore';
import { triggerHaptic } from './lib/haptics';
import { DEVELOPER_INFO } from './lib/developerInfo';
import {
  DEFAULT_BOOK_ID,
  LIBRARY_BOOKS,
  LIBRARY_HOME_PALETTE,
  getBookById,
  mergeCatalogBooks,
  registerPreviewBook,
  setRuntimeCatalogBooks,
} from './data/library';
import { applyBookThemePalette } from './lib/applyBookTheme';
import {
  getInitialBookIdFromUrl,
  getRawBookIdFromUrl,
  isAdminRoute,
  parseCurrentRoute,
  syncUrlToAdmin,
  syncUrlToAuthor,
  syncUrlToBook,
  syncUrlToCategory,
  syncUrlToLibrary,
} from './lib/routing';
import {
  DEFAULT_AUTHOR_NAME,
  DEFAULT_AUTHOR_SLUG,
  SITE_DESCRIPTION,
  SITE_NAME,
  SITE_TITLE,
  applyPageSeo,
  buildAuthorJsonLd,
  buildBookJsonLd,
  buildCategoryJsonLd,
  buildHomeJsonLd,
  getBookCanonicalSlug,
  parseBookCategoryNames,
  resolveSafeOgImageUrl,
  resolveClientSiteOrigin,
  slugifyAuthor,
  slugifyCategory,
} from './lib/seo';
import {
  DEFAULT_FEATURED_LIMIT,
  DEFAULT_SHELVES_PER_PAGE,
  buildPurchaseKey,
  getLibraryDisplayConfig,
  invalidateAllPublicCaches,
  listActivePublicReleaseAlerts,
  listAuthors,
  listPublicCatalogBooks,
  loadPublicBookContent,
  readCachedPublicCatalogSnapshot,
  readCachedPublicDisplayConfig,
  readCachedPublicReleaseAlerts,
} from './lib/publicCatalogService';
import type { loadMyPurchaseAccess } from './lib/cmsService';
import { formatBookPrice, getEffectiveBookPrice } from './lib/bookPricing';
import { trackBookView, trackPageView, trackReadStart } from './lib/analyticsTracker';
import { pageFlipAudio } from './lib/pageFlipAudio';
import {
  getBookChapterForPage,
  getBookPrintedPageLabel,
  getBookTotalPages,
} from './lib/bookPagination';
import type {
  BookmarkItem,
  CmsAuthorRecord,
  LibraryBookEntry,
  ReaderPreferences,
  ReleaseAlertRecord,
  ThemeMode,
} from './types';
import { ErrorBoundary } from './components/ErrorBoundary';
import { TopBar } from './components/TopBar';
import { BottomControlBar } from './components/BottomControlBar';
import {
  RightSpreadRail,
  LeftSpreadRail,
  SpreadTopProgressHairline,
} from './components/SpreadSideRails';
import { OfflineIndicator } from './components/OfflineIndicator';
import { ResumeReadingBanner } from './components/ResumeReadingBanner';
import { LibraryView, UpcomingBookCover } from './components/LibraryView';
import { PublicDirectoryView } from './components/PublicDirectoryView';
import { useContentProtection } from './hooks/useContentProtection';
import { clearPaidOfflineCaches } from './hooks/useOfflinePack';

import { lazyWithRetry } from './lib/lazyWithRetry';

// Code-split the heavy 3D FlipBook engine, standalone /admin dashboard, and secondary modals/drawers
const FlipBook = lazyWithRetry(
  () => import('./components/FlipBook').then((m) => ({ default: m.FlipBook })),
  'flipbook'
);
const AdminDashboard = lazyWithRetry(
  () => import('./components/admin/AdminDashboard').then((m) => ({ default: m.AdminDashboard })),
  'admin-dashboard'
);
const TableOfContentsDrawer = lazyWithRetry(
  () => import('./components/TableOfContentsDrawer').then((m) => ({ default: m.TableOfContentsDrawer })),
  'toc-drawer'
);
const BookmarksDrawer = lazyWithRetry(
  () => import('./components/BookmarksDrawer').then((m) => ({ default: m.BookmarksDrawer })),
  'bookmarks-drawer'
);
const ThumbnailsModal = lazyWithRetry(
  () => import('./components/ThumbnailsModal').then((m) => ({ default: m.ThumbnailsModal })),
  'thumbnails-modal'
);
const BookInfoModal = lazyWithRetry(
  () => import('./components/BookInfoModal').then((m) => ({ default: m.BookInfoModal })),
  'book-info-modal'
);
const ShareQrModal = lazyWithRetry(
  () => import('./components/ShareQrModal').then((m) => ({ default: m.ShareQrModal })),
  'share-qr-modal'
);
const PrivacyModal = lazyWithRetry(
  () => import('./components/PrivacyModal').then((m) => ({ default: m.PrivacyModal })),
  'privacy-modal'
);
const ReleaseAlertModal = lazyWithRetry(
  () => import('./components/ReleaseAlertModal').then((m) => ({ default: m.ReleaseAlertModal })),
  'release-alert-modal'
);
const CompletionCertificateModal = lazyWithRetry(
  () =>
    import('./components/CompletionCertificateModal').then((m) => ({
      default: m.CompletionCertificateModal,
    })),
  'completion-certificate-modal'
);

function useViewportLayout(): {
  canSpread: boolean;
  isLandscape: boolean;
  isCompactHeight: boolean;
} {
  const measure = () => {
    if (typeof window === 'undefined') {
      return { canSpread: true, isLandscape: true, isCompactHeight: false };
    }
    const landscape = window.innerWidth > window.innerHeight;
    return {
      canSpread: landscape && window.innerWidth >= 680,
      isLandscape: landscape && window.innerWidth >= 540,
      isCompactHeight: window.innerHeight < 520,
    };
  };

  const [layout, setLayout] = useState(measure);

  useEffect(() => {
    const check = () => setLayout(measure());
    window.addEventListener('resize', check);
    window.addEventListener('orientationchange', check);
    return () => {
      window.removeEventListener('resize', check);
      window.removeEventListener('orientationchange', check);
    };
  }, []);

  return layout;
}

function ReaderApp() {
  const initialBookIdRef = useRef<string | null>(getInitialBookIdFromUrl());
  const [adminView, setAdminView] = useState<boolean>(() => isAdminRoute());
  const [directoryRoute, setDirectoryRoute] = useState<
    | { kind: 'author'; slug: string }
    | { kind: 'category'; slug: string }
    | { kind: 'not-found'; path: string }
    | null
  >(() => {
    const m = parseCurrentRoute();
    if (m.kind === 'author' || m.kind === 'category' || m.kind === 'not-found') return m;
    return null;
  });
  const initialDisplayConfigRef = useRef(readCachedPublicDisplayConfig());
  const [catalogBooks, setCatalogBooks] = useState<LibraryBookEntry[]>(() => {
    const cached = readCachedPublicCatalogSnapshot();
    if (!cached) return LIBRARY_BOOKS;
    const merged = mergeCatalogBooks(cached);
    setRuntimeCatalogBooks(merged);
    return merged;
  });
  const catalogBooksRef = useRef<LibraryBookEntry[]>(catalogBooks);
  catalogBooksRef.current = catalogBooks;
  const [featuredLimit, setFeaturedLimit] = useState<number>(
    () => initialDisplayConfigRef.current?.featuredLimit ?? DEFAULT_FEATURED_LIMIT
  );
  const [shelvesPerPage, setShelvesPerPage] = useState<number>(
    () => initialDisplayConfigRef.current?.shelvesPerPage ?? DEFAULT_SHELVES_PER_PAGE
  );
  const [showShelfPagination, setShowShelfPagination] = useState<boolean>(
    () => initialDisplayConfigRef.current?.showShelfPagination ?? true
  );
  // First-time visitors (no cached display config yet) wait on the hero skeleton instead of flashing defaults.
  const [featuredConfigLoaded, setFeaturedConfigLoaded] = useState<boolean>(
    () => initialDisplayConfigRef.current !== null
  );
  const [releaseAlerts, setReleaseAlerts] = useState<ReleaseAlertRecord[]>(
    () => readCachedPublicReleaseAlerts() ?? []
  );
  const [catalogAuthors, setCatalogAuthors] = useState<CmsAuthorRecord[]>([]);
  const [previewBook, setPreviewBook] = useState<LibraryBookEntry | null>(null);
  const [purchaseGateBook, setPurchaseGateBook] = useState<LibraryBookEntry | null>(null);
  const [isAdminUser, setIsAdminUser] = useState<boolean>(false);
  const checkedAdminUidRef = useRef<string | null>(null);
  const adminCheckSeqRef = useRef<number>(0);
  const adminViewRef = useRef<boolean>(adminView);
  const hasLoadedPublicCatalogRef = useRef(false);
  const hasLoadedPublicAuthorsRef = useRef(false);
  const hasLoadedReleaseAlertsRef = useRef(false);
  const catalogDirtyRef = useRef(false);
  const hydratedReaderUidRef = useRef<string | null>(null);
  const hydratedPurchaseUidRef = useRef<string | null>(null);
  const loadedBookContentIdsRef = useRef<Set<string>>(new Set());
  const [activeBookId, setActiveBookId] = useState<string | null>(initialBookIdRef.current);
  const [lastBookId, setLastBookId] = useState<string>(() => loadLastOpenedBookId());
  const [currentPage, setCurrentPage] = useState<number>(() =>
    loadLocalPage(initialBookIdRef.current ?? DEFAULT_BOOK_ID)
  );
  const [prefs, setPrefs] = useState<ReaderPreferences>(() => loadLocalPrefs());
  const prefsRef = useRef<ReaderPreferences>(prefs);
  prefsRef.current = prefs;
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>(() =>
    loadLocalBookmarks(initialBookIdRef.current ?? DEFAULT_BOOK_ID)
  );
  const [zoom, setZoom] = useState<number>(1);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [fsWithRails, setFsWithRails] = useState<boolean>(false);
  const [fsChromeVisible, setFsChromeVisible] = useState<boolean>(false);
  const [chromeHidden, setChromeHidden] = useState<boolean>(false);
  const [pageAnnouncement, setPageAnnouncement] = useState<string>('');
  const [nightDim, setNightDim] = useState<number>(() => loadNightDim());
  const [resumeBannerOpen, setResumeBannerOpen] = useState<boolean>(false);
  const hasMountedPageRef = useRef(false);

  // Overlays
  const [tocOpen, setTocOpen] = useState(false);
  const [bookmarksOpen, setBookmarksOpen] = useState(false);
  const [thumbnailsOpen, setThumbnailsOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [certificateOpen, setCertificateOpen] = useState(false);
  const [alertBook, setAlertBook] = useState<LibraryBookEntry | null>(null);
  const [libraryShareBookId, setLibraryShareBookId] = useState<string | null>(null);
  const [wishlistIds, setWishlistIds] = useState<string[]>(() => loadLocalWishlist());
  const [subscribedBookIds, setSubscribedBookIds] = useState<string[]>(() =>
    loadSubscribedBookIds()
  );

  // Auth & Cloud Sync
  const [user, setUser] = useState<User | null>(null);
  const [emailVerifiedStatus, setEmailVerifiedStatus] = useState<string>('لم يتم الفحص');
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [cloudReady, setCloudReady] = useState(false);
  const [saveStatus, setSaveStatus] = useState<string | null>(null);
  const [unlockedBookIds, setUnlockedBookIds] = useState<string[]>([]);
  const unlockedBookIdsRef = useRef<string[]>([]);
  unlockedBookIdsRef.current = unlockedBookIds;
  const [pendingPurchaseBookIds, setPendingPurchaseBookIds] = useState<string[]>([]);
  const [customerSuspended, setCustomerSuspended] = useState(false);
  const [customerAllowDownload, setCustomerAllowDownload] = useState(true);
  const [purchaseAccessUid, setPurchaseAccessUid] = useState<string | null>(null);
  const [purchasePhone, setPurchasePhone] = useState('');
  const [purchaseSubmitting, setPurchaseSubmitting] = useState(false);
  const [purchaseRegisteredKey, setPurchaseRegisteredKey] = useState<string | null>(null);

  const fsHideTimerRef = useRef<number | null>(null);
  const saveDebounceRef = useRef<number | null>(null);
  const saveStatusTimerRef = useRef<number | null>(null);
  const pendingCloudSaveRef = useRef<(() => void) | null>(null);
  const authSessionSeqRef = useRef<number>(0);
  const openBookSeqRef = useRef<number>(0);
  const activeBookIdRef = useRef<string | null>(activeBookId);
  activeBookIdRef.current = activeBookId;
  const initialPageRef = useRef<number>(currentPage);
  const lastSavedCloudPageRef = useRef<number>(currentPage);
  const lastSavedCloudBookPagesRef = useRef<Map<string, number>>(new Map());
  const rootContainerRef = useRef<HTMLDivElement>(null);

  const { canSpread, isLandscape, isCompactHeight } = useViewportLayout();
  const isSpread = useMemo(() => {
    if (prefs.viewMode === 'spread') return true;
    if (prefs.viewMode === 'single') return false;
    return canSpread;
  }, [prefs.viewMode, canSpread]);

  const isStandalonePwa =
    typeof window !== 'undefined' &&
    (window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: fullscreen)').matches);

  const useSideRails = isLandscape && (!isFullscreen || fsWithRails);
  const anyOverlayOpen = tocOpen || bookmarksOpen || thumbnailsOpen || infoOpen || shareOpen;

  // Reset hidden chrome whenever entering fullscreen or opening a drawer
  useEffect(() => {
    if (isFullscreen || anyOverlayOpen) {
      setChromeHidden(false);
    }
  }, [isFullscreen, anyOverlayOpen]);

  const activeBook = useMemo(() => {
    if (previewBook && activeBookId === previewBook.id) return previewBook;
    return getBookById(activeBookId, catalogBooks);
  }, [activeBookId, catalogBooks, previewBook]);

  useEffect(() => {
    adminViewRef.current = adminView;
  }, [adminView]);

  const lastPurchaseRefreshMsRef = useRef<number>(0);

  const evictRevokedPaidBooks = useCallback(
    (revokedBookIds: string[], message?: string) => {
      const uniqueIds = Array.from(new Set(revokedBookIds.filter(Boolean)));
      if (uniqueIds.length === 0) return;
      const revokedSet = new Set(uniqueIds);
      void clearPaidOfflineCaches(uniqueIds);
      void import('./components/FlipBook')
        .then((m) => {
          for (const id of uniqueIds) {
            m.clearDecodedImageCache(id);
          }
        })
        .catch(() => {});
      void import('./lib/pdfEngine')
        .then((m) => {
          m.clearPdfDocCache();
        })
        .catch(() => {});
      void import('./lib/supabaseStorage')
        .then((m) => {
          for (const id of uniqueIds) {
            m.invalidateSignedUrlCacheByBook(id);
          }
        })
        .catch(() => {});
      for (const id of uniqueIds) {
        loadedBookContentIdsRef.current.delete(id);
      }
      setCatalogBooks((prev) => {
        const next = prev.map((b) =>
          b.isPaid && revokedSet.has(b.id)
            ? { ...b, pages: [], tableOfContents: [], pdfDownloadUrl: '', pdfStoragePath: '' }
            : b
        );
        setRuntimeCatalogBooks(next);
        return next;
      });
      if (activeBookIdRef.current && revokedSet.has(activeBookIdRef.current)) {
        setActiveBookId(null);
        if (message) {
          sonnerToast.error(message, { duration: 5000 });
        }
      }
    },
    []
  );

  const applyPurchaseAccessUpdate = useCallback(
    (uid: string, access: Awaited<ReturnType<typeof loadMyPurchaseAccess>>) => {
      const prevUnlocked = unlockedBookIdsRef.current;
      const nextSet = new Set(access.unlockedBookIds);
      const paidIds = catalogBooksRef.current.filter((b) => b.isPaid).map((b) => b.id);
      if (access.suspended) {
        evictRevokedPaidBooks(
          paidIds,
          'تم تعليق حسابك مؤقتاً وتم إيقاف الوصول إلى الكتب المدفوعة.'
        );
      } else {
        const droppedPaid = prevUnlocked.filter(
          (id) => !nextSet.has(id) && paidIds.includes(id)
        );
        if (droppedPaid.length > 0) {
          evictRevokedPaidBooks(
            droppedPaid,
            'انتهى أو تم سحب استحقاق الوصول إلى هذا الكتاب المدفوع.'
          );
        }
      }
      setCustomerSuspended(access.suspended);
      setCustomerAllowDownload(access.allowDownload);
      setUnlockedBookIds(access.unlockedBookIds);
      setPendingPurchaseBookIds(access.pendingBookIds);
      setPurchaseAccessUid(uid);
      hydratedPurchaseUidRef.current = uid;
      if (access.errorCode === 'quota_exceeded') {
        sonnerToast.warning(
          'خدمة التحقق من المشتريات غير متاحة مؤقتاً بسبب بلوغ الحد اليومي المجاني.',
          { duration: 5000 }
        );
      }
    },
    [evictRevokedPaidBooks]
  );

  const handleReaderAccessDenied = useCallback(
    (bookId: string) => {
      const target = catalogBooksRef.current.find((b) => b.id === bookId);
      if (target && !target.isPaid) return;
      setUnlockedBookIds((prev) => prev.filter((id) => id !== bookId));
      evictRevokedPaidBooks(
        [bookId],
        'انتهت صلاحية الوصول أو تم سحب الاستحقاق لهذا الكتاب. يرجى التحقق من حالة حسابك.'
      );
    },
    [evictRevokedPaidBooks]
  );

  const refreshMyPurchaseAccess = useCallback(async (uid: string) => {
    lastPurchaseRefreshMsRef.current = Date.now();
    const { loadMyPurchaseAccess: loadAccess } = await import('./lib/cmsService');
    const access = await loadAccess(uid);
    applyPurchaseAccessUpdate(uid, access);
    return access;
  }, [applyPurchaseAccessUpdate]);



  useEffect(() => {
    if (!user) {
      setCustomerSuspended(false);
      setCustomerAllowDownload(true);
      setUnlockedBookIds([]);
      setPendingPurchaseBookIds([]);
      setPurchaseAccessUid(null);
      setPurchaseRegisteredKey(null);
      hydratedPurchaseUidRef.current = null;
      lastPurchaseRefreshMsRef.current = 0;
      return;
    }
    if (adminView || hydratedPurchaseUidRef.current === user.uid) {
      return;
    }
    let cancelled = false;
    lastPurchaseRefreshMsRef.current = Date.now();
    void import('./lib/cmsService')
      .then((m) => m.loadMyPurchaseAccess(user.uid))
      .then((access) => {
        if (cancelled) return;
        applyPurchaseAccessUpdate(user.uid, access);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user, adminView, applyPurchaseAccessUpdate]);

  // Throttled mid-session entitlement & suspension re-check for signed-in paid-book readers.
  // Skips anonymous users, admin panel, and free-only sessions to conserve Firestore free-tier quota.
  useEffect(() => {
    if (!user || adminView) return;
    const uid = user.uid;
    const shouldCheck = () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
      const activeBook = activeBookIdRef.current
        ? catalogBooksRef.current.find((b) => b.id === activeBookIdRef.current)
        : null;
      const hasRelevantPaidState =
        unlockedBookIdsRef.current.length > 0 || Boolean(activeBook?.isPaid) || customerSuspended;
      if (!hasRelevantPaidState) return false;
      return Date.now() - lastPurchaseRefreshMsRef.current >= 60_000;
    };
    const triggerCheck = () => {
      if (!shouldCheck()) return;
      void refreshMyPurchaseAccess(uid);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') triggerCheck();
    };
    const onOnline = () => {
      triggerCheck();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', onOnline);
    const intervalId = window.setInterval(triggerCheck, 5 * 60 * 1000);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', onOnline);
      window.clearInterval(intervalId);
    };
  }, [user, adminView, customerSuspended, refreshMyPurchaseAccess]);

  const isUserEmailVerified = Boolean(user?.emailVerified);
  useEffect(() => {
    if (authLoading) {
      return;
    }
    if (!user || !isUserEmailVerified) {
      adminCheckSeqRef.current += 1;
      checkedAdminUidRef.current = null;
      setIsAdminUser(false);
      return;
    }
    if (adminView || checkedAdminUidRef.current === user.uid) {
      return;
    }
    setIsAdminUser(false);
    const uid = user.uid;
    const seq = ++adminCheckSeqRef.current;
    let active = true;
    void import('./lib/cmsService')
      .then((m) => m.fetchMyAdminAccess(user, { includePendingFlows: false }))
      .then((res) => {
        if (!active || seq !== adminCheckSeqRef.current) return;
        checkedAdminUidRef.current = uid;
        // UX-only button visibility; viewer is withheld pending isViewer vs isAdmin read-access review.
        const allowed =
          res.status === 'active' &&
          (res.role === 'super_admin' || res.role === 'admin' || res.role === 'editor');
        setIsAdminUser(allowed);
      })
      .catch(() => {
        if (!active || seq !== adminCheckSeqRef.current) return;
        checkedAdminUidRef.current = uid;
        setIsAdminUser(false);
      });
    return () => {
      active = false;
    };
  }, [user, isUserEmailVerified, authLoading, adminView]);

  const purchaseAccessReady = !authLoading && (!user || purchaseAccessUid === user.uid);

  const isBookLockedForCurrentUser = useCallback(
    (book: LibraryBookEntry | null | undefined) => {
      if (!book?.isPaid) return false;
      if (customerSuspended || !user) return true;
      return !unlockedBookIds.includes(book.id);
    },
    [customerSuspended, user, unlockedBookIds]
  );

  // إيقاف فتح الكتب المدفوعة حتى يتم تأكيد الشراء وإتاحة الكتاب لحساب القارئ.
  useEffect(() => {
    if (adminView || previewBook || !activeBookId || !activeBook?.isPaid) return;
    if (!purchaseAccessReady) return;
    if (!isBookLockedForCurrentUser(activeBook)) return;
    setPurchaseGateBook(activeBook);
    setActiveBookId(null);
    syncUrlToLibrary();
  }, [
    activeBook,
    activeBookId,
    adminView,
    isBookLockedForCurrentUser,
    previewBook,
    purchaseAccessReady,
  ]);

  const purchaseGateDisplayBook =
    purchaseGateBook ??
    (activeBook?.isPaid && !previewBook && purchaseAccessReady && isBookLockedForCurrentUser(activeBook)
      ? activeBook
      : null);

  const purchaseGateAuthor = purchaseGateDisplayBook
    ? catalogAuthors.find(
        (a) => a.name.trim() === purchaseGateDisplayBook.author?.trim()
      ) ?? null
    : null;

  const normalizeWhatsAppNumber = (value?: string | null) =>
    String(value ?? '').replace(/\D/g, '');

  const purchaseWhatsAppNumber =
    normalizeWhatsAppNumber(purchaseGateDisplayBook?.whatsappNumber) ||
    normalizeWhatsAppNumber(purchaseGateAuthor?.whatsappNumber) ||
    normalizeWhatsAppNumber(DEVELOPER_INFO.whatsappNumber);

  const purchaseRequestId =
    purchaseGateDisplayBook && user
      ? buildPurchaseKey(purchaseGateDisplayBook.id, user.uid)
      : '';

  const purchasePriceInfo = purchaseGateDisplayBook
    ? getEffectiveBookPrice(purchaseGateDisplayBook)
    : null;

  const purchasePriceLabel =
    purchaseGateDisplayBook && purchasePriceInfo
      ? formatBookPrice(purchasePriceInfo.currentPrice, purchaseGateDisplayBook.currency)
      : '';

  const purchaseOriginalPriceLabel =
    purchaseGateDisplayBook && purchasePriceInfo && purchasePriceInfo.hasDiscount
      ? formatBookPrice(purchasePriceInfo.originalPrice, purchaseGateDisplayBook.currency)
      : '';

  const buildPurchasePriceLines = (book: LibraryBookEntry): string[] => {
    const info = getEffectiveBookPrice(book);
    const currentLabel = formatBookPrice(info.currentPrice, book.currency);
    if (info.promoActive && info.hasDiscount) {
      const originalLabel = formatBookPrice(info.originalPrice, book.currency);
      const lines = [
        `سعر العرض (${info.promoLabel}): ${currentLabel} (بدلاً من ${originalLabel})`,
      ];
      if (info.remainingLabelAr && info.remainingLabelAr !== 'منتهي') {
        lines.push(`مدة العرض المتبقية: ${info.remainingLabelAr}`);
      }
      return lines;
    }
    if (info.promoActive) {
      const lines = [`السعر: ${currentLabel}`, `العرض: ${info.promoLabel}`];
      if (info.remainingLabelAr && info.remainingLabelAr !== 'منتهي') {
        lines.push(`مدة العرض المتبقية: ${info.remainingLabelAr}`);
      }
      return lines;
    }
    return [`السعر: ${currentLabel}`];
  };

  const purchaseMessage = purchaseGateDisplayBook
    ? [
        'السلام عليكم، أرغب في طلب شراء الكتاب التالي:',
        `عنوان الكتاب: ${purchaseGateDisplayBook.title}`,
        `المؤلف: ${purchaseGateDisplayBook.author || 'غير محدد'}`,
        ...buildPurchasePriceLines(purchaseGateDisplayBook),
        `معرّف الكتاب: ${purchaseGateDisplayBook.id}`,
        ...(user
          ? [
              `اسم الحساب: ${user.displayName || 'مستخدم'}`,
              `البريد الإلكتروني: ${user.email || ''}`,
              ...(purchasePhone.trim() ? [`رقم الجوال: ${purchasePhone.trim()}`] : []),
              ...(purchaseRequestId ? [`رقم الطلب: ${purchaseRequestId}`] : []),
            ]
          : []),
        'يرجى توضيح خطوات إتمام الشراء وتفعيل الوصول لحسابي.',
      ].join('\n')
    : '';

  const purchaseWhatsAppHref = purchaseWhatsAppNumber
    ? `https://wa.me/${purchaseWhatsAppNumber}?text=${encodeURIComponent(purchaseMessage)}`
    : '';

  const activeTotalPages = useMemo(() => getBookTotalPages(activeBook), [activeBook]);

  const activeAuthorProfile = useMemo(() => {
    const targetName = activeBook?.author?.trim();
    if (!targetName) return null;
    return catalogAuthors.find((a) => a.name.trim() === targetName) ?? null;
  }, [activeBook?.author, catalogAuthors]);

  // Author profiles are not needed to browse the catalog. Fetch them only when
  // a reader opens a book or a purchase gate needs the author's contact details.
  const publicAuthorLookupBookId = activeBookId || purchaseGateDisplayBook?.id || null;
  useEffect(() => {
    if (adminView || !publicAuthorLookupBookId || hasLoadedPublicAuthorsRef.current) return;
    let active = true;
    void listAuthors()
      .then((authors) => {
        if (!active) return;
        setCatalogAuthors(authors);
        hasLoadedPublicAuthorsRef.current = true;
      })
      .catch((error) => {
        console.warn('تعذر تحميل بيانات المؤلفين:', error);
      });
    return () => {
      active = false;
    };
  }, [adminView, publicAuthorLookupBookId]);

  const refreshPublicCatalog = useCallback(async (options?: { forceRefresh?: boolean }) => {
    const forceRefresh = options?.forceRefresh ?? false;


    // Load the book index independently. Optional author/config reads must never
    // hold the entire library catalog behind a slower request.
    const catalogTask = listPublicCatalogBooks({ useCache: !forceRefresh })
      .then((cloudEntries) => {
        hasLoadedPublicCatalogRef.current = true;
        catalogDirtyRef.current = false;
        if (forceRefresh) {
          loadedBookContentIdsRef.current.clear();
        }

        const merged = mergeCatalogBooks(cloudEntries);
        setRuntimeCatalogBooks(merged);
        setCatalogBooks(merged);

        // Resolve a direct book URL as soon as the catalog is ready.
        const rawUrlBook = !isAdminRoute() ? getRawBookIdFromUrl() : null;
        if (rawUrlBook) {
          const matched = getBookById(rawUrlBook, merged);
          if (matched && matched.status === 'available') {
            setActiveBookId((prev) => prev ?? matched.id);
          }
        }
      })
      .catch((error) => {
        console.error('تعذر تحميل فهرس الكتب:', error);
      });

    // Display settings are optional. Defaults are usable immediately, and
    // their eventual response updates the presentation only if values changed.
    const displayConfigTask = getLibraryDisplayConfig({ useCache: !forceRefresh })
      .then((displayCfg) => {
        setFeaturedLimit((prev) =>
          prev === displayCfg.featuredLimit ? prev : displayCfg.featuredLimit
        );
        setShelvesPerPage((prev) =>
          prev === displayCfg.shelvesPerPage ? prev : displayCfg.shelvesPerPage
        );
        setShowShelfPagination((prev) =>
          prev === displayCfg.showShelfPagination ? prev : displayCfg.showShelfPagination
        );
      })
      .catch((error) => {
        console.warn('تعذر تحميل إعدادات عرض المكتبة؛ سيتم استخدام الإعدادات الافتراضية:', error);
      })
      .finally(() => {
        setFeaturedConfigLoaded(true);
      });

    await Promise.allSettled([catalogTask, displayConfigTask]);
  }, []);

  useEffect(() => {
    if (adminView) return;
    if (hasLoadedPublicCatalogRef.current && !catalogDirtyRef.current) return;
    void refreshPublicCatalog({ forceRefresh: catalogDirtyRef.current });
  }, [adminView, refreshPublicCatalog]);

  useEffect(() => {
    if (adminView || hasLoadedReleaseAlertsRef.current) return;
    let active = true;
    hasLoadedReleaseAlertsRef.current = true;
    void listActivePublicReleaseAlerts()
      .then((list) => {
        if (active) setReleaseAlerts(list);
      })
      .catch(() => {
        hasLoadedReleaseAlertsRef.current = false;
      });
    return () => {
      active = false;
    };
  }, [adminView]);

  // Lazy-load full pages & chapters only when a reader opens an unlocked published book.
  useEffect(() => {
    if (adminView || previewBook || !activeBookId) return;
    if (activeBook?.isPaid && (!purchaseAccessReady || isBookLockedForCurrentUser(activeBook))) {
      return;
    }
    if (loadedBookContentIdsRef.current.has(activeBookId)) return;

    let cancelled = false;
    const requestedBookId = activeBookId;
    void loadPublicBookContent(requestedBookId)
      .then((hydratedEntry) => {
        if (cancelled) return;
        loadedBookContentIdsRef.current.add(requestedBookId);
        if (!hydratedEntry) return;
        setCatalogBooks((prev) => {
          const exists = prev.some((b) => b.id === hydratedEntry.id);
          const next = exists
            ? prev.map((b) => (b.id === hydratedEntry.id ? hydratedEntry : b))
            : [...prev, hydratedEntry];
          setRuntimeCatalogBooks(next);
          return next;
        });
      })
      .catch((err) => {
        if (!cancelled) {
          loadedBookContentIdsRef.current.add(requestedBookId);
          console.warn(
            '[Reader] Failed to load book content:',
            requestedBookId,
            err instanceof Error ? err.message : err
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    adminView,
    previewBook,
    activeBookId,
    activeBook,
    purchaseAccessReady,
    isBookLockedForCurrentUser,
  ]);

  // Privacy-safe refresh-deduplicated analytics for readers (skipped for admin & draft previews)
  useEffect(() => {
    if (!activeBookId || adminView || previewBook) return;
    trackBookView(activeBookId);
    trackReadStart(activeBookId);
  }, [activeBookId, adminView, previewBook]);

  useEffect(() => {
    if (!activeBookId || adminView || previewBook) return;
    const timer = window.setTimeout(() => {
      trackPageView(activeBookId, currentPage);
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [activeBookId, currentPage, adminView, previewBook]);

  // Announce page and chapter changes politely for screen readers
  useEffect(() => {
    if (!hasMountedPageRef.current) {
      hasMountedPageRef.current = true;
      return;
    }
    const chapter = getBookChapterForPage(activeBook, currentPage);
    const label = getBookPrintedPageLabel(activeBook, currentPage);
    setPageAnnouncement(
      activeBook?.id === DEFAULT_BOOK_ID && currentPage >= 6 && currentPage <= 85
        ? `الصفحة ${label} من ${activeTotalPages}، فصل ${chapter.title}`
        : `${label}، صفحة ملف ${currentPage} من ${activeTotalPages}`
    );
  }, [currentPage, activeBook, activeTotalPages]);

  const activeOverlay = tocOpen
    ? 'toc'
    : thumbnailsOpen
    ? 'thumbnails'
    : bookmarksOpen
    ? 'bookmarks'
    : infoOpen
    ? 'info'
    : 'none';

  const showToast = useCallback((message: string, durationMs = 2600) => {
    sonnerToast(message, {
      duration: durationMs,
      className: 'luxury-toast',
    });
  }, []);

  const { isScreenShielded, dismissShield } = useContentProtection({
    protectImages: !adminView,
    protectReader: !adminView && Boolean(activeBookId),
    onNotify: showToast,
  });

  useEffect(() => {
    const root = document.documentElement;
    const isDarkTheme = prefs.theme === 'dark';
    const systemBarColor = isDarkTheme ? '#111316' : '#f5f5f3';

    root.classList.toggle('dark', isDarkTheme);
    root.style.colorScheme = isDarkTheme ? 'dark' : 'light';

    document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((meta) => {
      meta.setAttribute('content', systemBarColor);
    });

    root.style.setProperty('--night-page-dim', String(nightDim));
    if (activeBook && !adminView) {
      applyBookThemePalette(activeBook.palette, prefs.theme);
    } else {
      applyBookThemePalette(LIBRARY_HOME_PALETTE, prefs.theme);
    }
  }, [prefs.theme, nightDim, activeBook, adminView]);

  // Keep browser back/forward navigation synced between Library, Book, Author, Category, 404, and /admin
  useEffect(() => {
    const onPopState = () => {
      const route = parseCurrentRoute();
      if (route.kind === 'admin') {
        setAdminView(true);
        setDirectoryRoute(null);
        setActiveBookId(null);
      } else if (route.kind === 'author' || route.kind === 'category' || route.kind === 'not-found') {
        setAdminView(false);
        setPurchaseGateBook(null);
        setActiveBookId(null);
        setDirectoryRoute(route);
      } else if (route.kind === 'book') {
        setAdminView(false);
        setDirectoryRoute(null);
        const matched = getBookById(route.bookKey, catalogBooks);
        if (matched && matched.status === 'available' && isBookLockedForCurrentUser(matched)) {
          setPurchaseGateBook(matched);
          setActiveBookId(null);
          syncUrlToLibrary();
        } else {
          setPurchaseGateBook(null);
          setActiveBookId(matched && matched.status === 'available' ? matched.id : null);
        }
      } else {
        setAdminView(false);
        setDirectoryRoute(null);
        setPurchaseGateBook(null);
        setActiveBookId(null);
      }
    };
    window.addEventListener('popstate', onPopState);
    window.addEventListener('hashchange', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('hashchange', onPopState);
    };
  }, [catalogBooks, isBookLockedForCurrentUser]);

  const handleOpenAdmin = useCallback(() => {
    setPurchaseGateBook(null);
    registerPreviewBook(null);
    setPreviewBook(null);
    setDirectoryRoute(null);
    setActiveBookId(null);
    setAdminView(true);
    syncUrlToAdmin();
  }, []);

  const handleOpenAuthor = useCallback((slug: string) => {
    setPurchaseGateBook(null);
    setActiveBookId(null);
    setAdminView(false);
    setDirectoryRoute({ kind: 'author', slug });
    syncUrlToAuthor(slug);
  }, []);

  const handleOpenCategory = useCallback((slug: string) => {
    setPurchaseGateBook(null);
    setActiveBookId(null);
    setAdminView(false);
    setDirectoryRoute({ kind: 'category', slug });
    syncUrlToCategory(slug);
  }, []);

  const firstCategorySlug = useMemo(() => {
    const firstAvailableCategory = catalogBooks
      .filter((b) => b.status === 'available')
      .flatMap((b) => parseBookCategoryNames(b.category))[0];
    return firstAvailableCategory ? slugifyCategory(firstAvailableCategory) : null;
  }, [catalogBooks]);

  const handleExitAdmin = useCallback(() => {
    setPurchaseGateBook(null);
    registerPreviewBook(null);
    setPreviewBook(null);
    setDirectoryRoute(null);
    setAdminView(false);
    setActiveBookId(null);
    syncUrlToLibrary();
  }, []);

  const handlePreviewBookFromAdmin = useCallback((entry: LibraryBookEntry) => {
    setPurchaseGateBook(null);
    registerPreviewBook(entry);
    setPreviewBook(entry);
    setAdminView(false);
    setActiveBookId(entry.id);
    setCurrentPage(1);
    setBookmarks([]);
    setZoom(1);
  }, []);

  const handleOpenBook = useCallback(
    (bookId: string) => {
      const target = getBookById(bookId, catalogBooks);
      if (!target || target.status !== 'available') return;

      if (isBookLockedForCurrentUser(target)) {
        setPurchaseGateBook(target);
        setActiveBookId(null);
        syncUrlToLibrary();
        return;
      }

      setPurchaseGateBook(null);
      setDirectoryRoute(null);
      const openSeq = ++openBookSeqRef.current;
      registerPreviewBook(null);
      setPreviewBook(null);
      setAdminView(false);
      const maxPages = getBookTotalPages(target);
      const bookLocalPage = loadLocalPage(target.id, maxPages);
      const bookLocalBookmarks = loadLocalBookmarks(target.id);
      setActiveBookId(target.id);
      setLastBookId(target.id);
      setCurrentPage(bookLocalPage);
      setBookmarks(bookLocalBookmarks);
      saveLastOpenedBookId(target.id);
      syncUrlToBook(target.id, target.slug);
      setZoom(1);
      setTocOpen(false);
      setBookmarksOpen(false);
      setThumbnailsOpen(false);
      setInfoOpen(false);
      setShareOpen(false);
      setCertificateOpen(false);
      setResumeBannerOpen(false);

      if (user && cloudReady) {
        void loadCloudBookProgress(user, target.id)
          .then((cloudProg) => {
            if (!cloudProg || openSeq !== openBookSeqRef.current) return;
            const safeCloudPage = Math.max(1, Math.min(maxPages, cloudProg.currentPage));
            lastSavedCloudBookPagesRef.current.set(target.id, safeCloudPage);
            if (bookLocalPage <= 1 && safeCloudPage > 1) {
              setCurrentPage(safeCloudPage);
              saveLocalPage(safeCloudPage, target.id, maxPages);
              showToast(`تمت استعادة موقع قراءتك (صفحة ${safeCloudPage})`);
            }
          })
          .catch(() => {});
      }
    },
    [catalogBooks, user, cloudReady, showToast, isBookLockedForCurrentUser]
  );

  // Hard guard: never keep a locked paid book open outside admin preview mode
  useEffect(() => {
    if (
      !adminView &&
      activeBook &&
      activeBook.isPaid &&
      !previewBook &&
      purchaseAccessReady &&
      isBookLockedForCurrentUser(activeBook)
    ) {
      setPurchaseGateBook(activeBook);
      setActiveBookId(null);
      syncUrlToLibrary();
    }
  }, [adminView, activeBook, previewBook, purchaseAccessReady, isBookLockedForCurrentUser]);

  const handleBackToLibrary = useCallback(() => {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    }
    setIsFullscreen(false);
    setFsWithRails(false);
    setZoom(1);
    setTocOpen(false);
    setBookmarksOpen(false);
    setThumbnailsOpen(false);
    setInfoOpen(false);
    setShareOpen(false);
    setCertificateOpen(false);
    setResumeBannerOpen(false);
    setPurchaseGateBook(null);
    setDirectoryRoute(null);
    setActiveBookId(null);
    if (previewBook) {
      registerPreviewBook(null);
      setPreviewBook(null);
      setAdminView(true);
      syncUrlToAdmin();
    } else {
      syncUrlToLibrary();
    }
  }, [previewBook]);

  // Dynamic client-side SEO, canonical URLs, OG/Twitter tags, and JSON-LD synced per route
  useEffect(() => {
    const origin = resolveClientSiteOrigin();
    if (adminView) {
      applyPageSeo({
        title: `لوحة الإدارة — ${SITE_NAME}`,
        description: 'منطقة إدارة خاصة غير مخصصة للفهرسة.',
        canonicalPath: '/admin',
        robots: 'noindex, nofollow',
      });
      return;
    }

    if (activeBookId && activeBook) {
      const slug = getBookCanonicalSlug(activeBook);
      const title = `${activeBook.title}${activeBook.subtitle ? ` — ${activeBook.subtitle}` : ''} | ${activeBook.author} — ${SITE_NAME}`;
      applyPageSeo({
        title,
        description: activeBook.summary || SITE_DESCRIPTION,
        canonicalPath: `/books/${encodeURIComponent(slug)}`,
        robots:
          activeBook.status === 'available'
            ? 'index, follow, max-image-preview:large, max-snippet:-1'
            : 'noindex, follow',
        ogType: 'book',
        imageUrl: resolveSafeOgImageUrl(activeBook, origin),
        imageAlt: `غلاف كتاب ${activeBook.title} — ${activeBook.author}`,
        jsonLd: buildBookJsonLd(activeBook),
      });
      return;
    }

    if (directoryRoute?.kind === 'author') {
      const authorRecord =
        catalogAuthors.find((a) => slugifyAuthor(a.name, a.id) === directoryRoute.slug) ?? null;
      const authorName =
        authorRecord?.name ??
        catalogBooks.find((b) => slugifyAuthor(b.author) === directoryRoute.slug)?.author ??
        (directoryRoute.slug === DEFAULT_AUTHOR_SLUG ? DEFAULT_AUTHOR_NAME : '');
      if (!authorName) {
        applyPageSeo({
          title: `المؤلف غير موجود (404) — ${SITE_NAME}`,
          description: 'صفحة المؤلف المطلوبة غير متوفرة.',
          canonicalPath: `/authors/${encodeURIComponent(directoryRoute.slug)}`,
          robots: 'noindex, nofollow',
        });
        return;
      }
      const authorBooks = catalogBooks.filter((b) => slugifyAuthor(b.author) === directoryRoute.slug);
      applyPageSeo({
        title: `${authorName} — المؤلفات والإصدارات | ${SITE_NAME}`,
        description: authorRecord?.bio || `جميع مؤلفات وإصدارات ${authorName} في ${SITE_NAME}.`,
        canonicalPath: `/authors/${encodeURIComponent(directoryRoute.slug)}`,
        ogType: 'profile',
        jsonLd: buildAuthorJsonLd(authorName, directoryRoute.slug, authorBooks, authorRecord),
      });
      return;
    }

    if (directoryRoute?.kind === 'category') {
      const allCats = Array.from(
        new Set(
          catalogBooks
            .filter((b) => b.status === 'available')
            .flatMap((b) => parseBookCategoryNames(b.category))
        )
      );
      const matched = allCats.find(
        (c) => slugifyCategory(c) === directoryRoute.slug || c === directoryRoute.slug
      );
      if (!matched) {
        applyPageSeo({
          title: `التصنيف غير موجود (404) — ${SITE_NAME}`,
          description: 'صفحة التصنيف المطلوبة غير متوفرة.',
          canonicalPath: `/categories/${encodeURIComponent(directoryRoute.slug)}`,
          robots: 'noindex, nofollow',
        });
        return;
      }
      const catBooks = catalogBooks.filter(
        (b) => b.status === 'available' && parseBookCategoryNames(b.category).includes(matched)
      );
      applyPageSeo({
        title: `${matched} — تصنيفات ${SITE_NAME}`,
        description: `تصفّح إصدارات تصنيف «${matched}» (${catBooks.length} إصدار) في ${SITE_NAME}.`,
        canonicalPath: `/categories/${encodeURIComponent(slugifyCategory(matched))}`,
        jsonLd: buildCategoryJsonLd(matched, slugifyCategory(matched), catBooks),
      });
      return;
    }

    if (directoryRoute?.kind === 'not-found') {
      applyPageSeo({
        title: `الصفحة غير موجودة (404) — ${SITE_NAME}`,
        description: 'الصفحة المطلوبة غير موجودة في مكتبة الأثر.',
        canonicalPath: directoryRoute.path,
        robots: 'noindex, nofollow',
      });
      return;
    }

    applyPageSeo({
      title: SITE_TITLE,
      description: SITE_DESCRIPTION,
      canonicalPath: '/',
      jsonLd: buildHomeJsonLd(catalogBooks),
    });
  }, [adminView, activeBookId, activeBook, directoryRoute, catalogAuthors, catalogBooks]);

  const handleNightDimChange = useCallback((value: number) => {
    const clamped = Math.max(0.55, Math.min(1, Math.round(value * 100) / 100));
    setNightDim(clamped);
    saveNightDim(clamped);
  }, []);

  // Show refined return banner only when entering a book directly past page 1
  useEffect(() => {
    if (!initialBookIdRef.current || initialPageRef.current <= 1) return;
    setResumeBannerOpen(true);
    const timer = window.setTimeout(() => setResumeBannerOpen(false), 9000);
    return () => window.clearTimeout(timer);
  }, []);

  // Auto-dismiss return banner when the user opens an overlay or navigates away
  useEffect(() => {
    if (resumeBannerOpen && (anyOverlayOpen || currentPage !== initialPageRef.current)) {
      setResumeBannerOpen(false);
    }
  }, [resumeBannerOpen, anyOverlayOpen, currentPage]);

  // Listen for browser fullscreen state + fallback pseudo-fullscreen toggle
  useEffect(() => {
    const doc = document as Document & { webkitFullscreenElement?: Element | null };
    const onFsChange = () => {
      const active = Boolean(document.fullscreenElement || doc.webkitFullscreenElement);
      setIsFullscreen(active);
      if (!active) {
        setFsWithRails(false);
        setFsChromeVisible(false);
        if (fsHideTimerRef.current !== null) {
          window.clearTimeout(fsHideTimerRef.current);
        }
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange);
    };
  }, []);

  // Auto-hide fullscreen exit pill after 2.2s idle so pages stay completely pure
  const wakeFullscreenChrome = useCallback(() => {
    if (!isFullscreen) return;
    setFsChromeVisible(true);
    if (fsHideTimerRef.current !== null) {
      window.clearTimeout(fsHideTimerRef.current);
    }
    fsHideTimerRef.current = window.setTimeout(() => {
      setFsChromeVisible(false);
    }, 2200);
  }, [isFullscreen]);

  const hydrateReaderCloudSession = useCallback(
    async (nextUser: User, seq: number, isMounted: () => boolean) => {
      if (hydratedReaderUidRef.current === nextUser.uid) return;
      hydratedReaderUidRef.current = nextUser.uid;
      try {
        const currentBookKey = activeBookIdRef.current ?? DEFAULT_BOOK_ID;
        const localDefaultPage = loadLocalPage(DEFAULT_BOOK_ID);
        const localPrefs = loadLocalPrefs();
        const profile = await ensureAndLoadReaderProfile(nextUser, localDefaultPage, localPrefs);
        if (!isMounted() || seq !== authSessionSeqRef.current) return;

        const cloudMarks = await loadCloudBookmarks(nextUser);
        if (!isMounted() || seq !== authSessionSeqRef.current) return;

        const cloudWishlist = await loadCloudWishlist(nextUser).catch(() => []);
        if (!isMounted() || seq !== authSessionSeqRef.current) return;

        // Preserve local reading progress if cloud profile is still at cover (page 1)
        const resolvedDefaultPage =
          profile.currentPage === 1 && localDefaultPage > 1
            ? localDefaultPage
            : profile.currentPage;

        lastSavedCloudPageRef.current = profile.currentPage;
        lastSavedCloudBookPagesRef.current.set(DEFAULT_BOOK_ID, profile.currentPage);
        saveLocalPage(resolvedDefaultPage, DEFAULT_BOOK_ID);
        saveLocalBookmarks(cloudMarks, DEFAULT_BOOK_ID);

        let toastPage = 1;
        if (currentBookKey === DEFAULT_BOOK_ID) {
          setCurrentPage(resolvedDefaultPage);
          setBookmarks(cloudMarks);
          toastPage = resolvedDefaultPage;
        } else {
          const bookCloudProg = await loadCloudBookProgress(nextUser, currentBookKey).catch(() => null);
          if (!isMounted() || seq !== authSessionSeqRef.current) return;
          const localBookPage = loadLocalPage(currentBookKey);
          if (bookCloudProg) {
            lastSavedCloudBookPagesRef.current.set(currentBookKey, bookCloudProg.currentPage);
            if (localBookPage <= 1 && bookCloudProg.currentPage > 1) {
              setCurrentPage(bookCloudProg.currentPage);
              saveLocalPage(bookCloudProg.currentPage, currentBookKey);
              toastPage = bookCloudProg.currentPage;
            }
          }
        }

        setPrefs((prev) => ({
          ...profile.prefs,
          watermarkEnabled: prev.watermarkEnabled,
        }));
        saveLocalPrefs({
          ...profile.prefs,
          watermarkEnabled: localPrefs.watermarkEnabled,
        });
        if (cloudWishlist.length > 0) {
          setWishlistIds((prev) => {
            const merged = Array.from(new Set([...prev, ...cloudWishlist]));
            saveLocalWishlist(merged);
            return merged;
          });
        }
        setCloudReady(true);

        if (toastPage > 1) {
          showToast(`تمت مزامنة موقع قراءتك (صفحة ${toastPage})`);
        } else {
          showToast('تم تسجيل الدخول وتفعيل المزامنة السحابية');
        }
      } catch {
        if (!isMounted() || seq !== authSessionSeqRef.current) return;
        hydratedReaderUidRef.current = null;
        setCloudReady(false);
        showToast('تعذرت مزامنة البيانات السحابية مؤقتاً');
      }
    },
    [showToast]
  );

  // Firebase Auth listener (reader cloud hydration runs strictly outside /admin)
  useEffect(() => {
    let mounted = true;
    let settled = false;
    const safetyTimer = window.setTimeout(() => {
      if (mounted && !settled) {
        setAuthLoading(false);
      }
    }, 8000);

    const unsub = onAuthStateChanged(
      auth,
      async (nextUser) => {
        settled = true;
        window.clearTimeout(safetyTimer);
        const seq = ++authSessionSeqRef.current;
        if (!mounted) return;
        setUser(nextUser);
        if (!nextUser || !nextUser.emailVerified || nextUser.uid !== checkedAdminUidRef.current) {
          adminCheckSeqRef.current += 1;
          if (!nextUser || !nextUser.emailVerified) {
            checkedAdminUidRef.current = null;
          }
          setIsAdminUser(false);
        }
        setEmailVerifiedStatus(
          nextUser
            ? `emailVerified = ${String(nextUser.emailVerified)}`
            : 'لا يوجد مستخدم مسجل الدخول'
        );
        setAuthLoading(false);
        if (nextUser) {
          setAuthError(null);
        }
        if (!nextUser) {
          void import('./lib/supabaseStorage')
            .then((m) => m.invalidateSignedUrlCache())
            .catch(() => {});
          loadedBookContentIdsRef.current.clear();
          void clearPaidOfflineCaches(
            catalogBooksRef.current.filter((b) => b.isPaid).map((b) => b.id)
          );
          setCatalogBooks((prev) => {
            const next = prev.map((b) =>
              b.isPaid
                ? { ...b, pages: [], tableOfContents: [], pdfDownloadUrl: '', pdfStoragePath: '' }
                : b
            );
            setRuntimeCatalogBooks(next);
            return next;
          });
          hydratedReaderUidRef.current = null;
          setPurchasePhone('');
          setPurchaseRegisteredKey(null);
          setCloudReady(false);
          return;
        }
        void import('./lib/supabaseStorage')
          .then((m) => m.invalidateSignedUrlCache())
          .catch(() => {});
        loadedBookContentIdsRef.current.clear();
        void clearPaidOfflineCaches(
          catalogBooksRef.current.filter((b) => b.isPaid).map((b) => b.id)
        );
        setCatalogBooks((prev) => {
          const next = prev.map((b) =>
            b.isPaid
              ? { ...b, pages: [], tableOfContents: [], pdfDownloadUrl: '', pdfStoragePath: '' }
              : b
          );
          setRuntimeCatalogBooks(next);
          return next;
        });
        if (!nextUser.emailVerified) {
          hydratedReaderUidRef.current = null;
          setCloudReady(false);
          if (!adminViewRef.current && !isAdminRoute()) {
            showToast('يرجى توثيق بريد حساب Google لتفعيل المزامنة السحابية');
          }
          return;
        }
        if (adminViewRef.current || isAdminRoute()) {
          return;
        }
        await hydrateReaderCloudSession(nextUser, seq, () => mounted);
      },
      (error) => {
        settled = true;
        window.clearTimeout(safetyTimer);
        if (!mounted) return;
        console.error('Firebase Auth state error:', error);
        setAuthLoading(false);
        setCloudReady(false);
        setAuthError('تعذر الاتصال بخدمة المصادقة. يرجى تحديث الصفحة والمحاولة مجدداً.');
      }
    );
    return () => {
      mounted = false;
      window.clearTimeout(safetyTimer);
      authSessionSeqRef.current += 1;
      unsub();
    };
  }, [showToast, hydrateReaderCloudSession]);

  // If the user opened /admin first and later returns to the public library, hydrate once.
  useEffect(() => {
    if (adminView || !user || !user.emailVerified) return;
    if (hydratedReaderUidRef.current === user.uid) return;
    let mounted = true;
    const seq = ++authSessionSeqRef.current;
    void hydrateReaderCloudSession(user, seq, () => mounted);
    return () => {
      mounted = false;
    };
  }, [adminView, user, hydrateReaderCloudSession]);

  // Persist current page locally + debounced Firestore write (>= 1.2s)
  useEffect(() => {
    const bookKey = activeBookId ?? DEFAULT_BOOK_ID;
    if (!previewBook) {
      saveLocalPage(currentPage, bookKey, activeTotalPages);
    }

    if (!user || !cloudReady || previewBook) return;
    const prevSavedForBook = lastSavedCloudBookPagesRef.current.get(bookKey);
    if (prevSavedForBook === currentPage) return;
    if (prevSavedForBook === undefined && currentPage === 1) return;
    if (bookKey === DEFAULT_BOOK_ID && prevSavedForBook === undefined && currentPage === lastSavedCloudPageRef.current) {
      return;
    }

    setSaveStatus('جارٍ الحفظ...');
    if (saveDebounceRef.current !== null) {
      window.clearTimeout(saveDebounceRef.current);
    }

    const executeCloudSave = () => {
      pendingCloudSaveRef.current = null;
      if (saveDebounceRef.current !== null) {
        window.clearTimeout(saveDebounceRef.current);
        saveDebounceRef.current = null;
      }
      void (async () => {
        try {
          if (bookKey === DEFAULT_BOOK_ID) {
            await saveCloudProgress(user, currentPage);
            lastSavedCloudPageRef.current = currentPage;
          }
          await saveCloudBookProgress(
            user,
            bookKey,
            currentPage,
            currentPage >= Math.max(1, activeTotalPages - 3)
          );
          lastSavedCloudBookPagesRef.current.set(bookKey, currentPage);
          setSaveStatus('تم حفظ مكان القراءة');
          if (saveStatusTimerRef.current !== null) {
            window.clearTimeout(saveStatusTimerRef.current);
          }
          saveStatusTimerRef.current = window.setTimeout(() => {
            saveStatusTimerRef.current = null;
            setSaveStatus(null);
          }, 1800);
        } catch {
          setSaveStatus(null);
        }
      })();
    };

    pendingCloudSaveRef.current = executeCloudSave;
    saveDebounceRef.current = window.setTimeout(executeCloudSave, 2500);

    return () => {
      if (saveDebounceRef.current !== null) {
        window.clearTimeout(saveDebounceRef.current);
        saveDebounceRef.current = null;
      }
      if (saveStatusTimerRef.current !== null) {
        window.clearTimeout(saveStatusTimerRef.current);
      }
    };
  }, [currentPage, user, cloudReady, activeBookId, activeTotalPages, previewBook]);

  // Flush any pending debounced reading-position write before the tab is hidden or closed
  useEffect(() => {
    const flushPending = () => {
      if (pendingCloudSaveRef.current) {
        pendingCloudSaveRef.current();
      }
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flushPending();
    };
    window.addEventListener('pagehide', flushPending);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', flushPending);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  const updatePrefs = useCallback(
    (patch: Partial<ReaderPreferences>) => {
      const prev = prefsRef.current;
      const next = { ...prev, ...patch };
      const cloudChanged =
        next.viewMode !== prev.viewMode ||
        next.theme !== prev.theme ||
        next.soundEnabled !== prev.soundEnabled;
      const localChanged = cloudChanged || next.watermarkEnabled !== prev.watermarkEnabled;
      if (!localChanged) {
        return;
      }
      prefsRef.current = next;
      setPrefs(next);
      saveLocalPrefs(next);
      if (cloudChanged && user && cloudReady) {
        void saveCloudPreferences(user, next).catch((err) => {
          console.warn('[Sync] Failed to save reader preferences:', err instanceof Error ? err.message : err);
        });
      }
    },
    [user, cloudReady]
  );

  const handleFlipSound = useCallback(
    (direction: 'next' | 'prev', heavy = false) => {
      triggerHaptic('light');
      if (prefs.soundEnabled) {
        pageFlipAudio.playFlip(direction, heavy);
      }
    },
    [prefs.soundEnabled]
  );

  const requestFlip = useCallback((direction: 'next' | 'prev') => {
    window.dispatchEvent(new CustomEvent('book:flip', { detail: { direction } }));
  }, []);

  const handleJumpToPage = useCallback(
    (page: number) => {
      const clamped = Math.max(1, Math.min(activeTotalPages, Math.round(page)));
      if (clamped === currentPage) return;
      handleFlipSound(
        clamped > currentPage ? 'next' : 'prev',
        clamped === 1 || clamped === activeTotalPages
      );
      setZoom(1);
      setCurrentPage(clamped);
    },
    [currentPage, handleFlipSound, activeTotalPages]
  );

  const handleEnterFullscreenWithRails = useCallback(() => {
    const el = rootContainerRef.current as
      | (HTMLDivElement & { webkitRequestFullscreen?: () => Promise<void> | void })
      | null;
    if (isFullscreen) return;
    setFsWithRails(true);
    setChromeHidden(false);
    setFsChromeVisible(false);
    try {
      if (el?.requestFullscreen) {
        void Promise.resolve(el.requestFullscreen({ navigationUI: 'hide' })).catch(() => {
          setIsFullscreen(true);
        });
      } else if (el?.webkitRequestFullscreen) {
        void Promise.resolve(el.webkitRequestFullscreen()).catch(() => {
          setIsFullscreen(true);
        });
      }
    } catch {
      // Browser blocked fullscreen request; keep normal reading view with rails
    }
  }, [isFullscreen]);

  const handleToggleFullscreen = useCallback(async () => {
    const el = rootContainerRef.current as
      | (HTMLDivElement & { webkitRequestFullscreen?: () => Promise<void> | void })
      | null;
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    try {
      if (!isFullscreen) {
        // Close any open overlays immediately so only pages remain
        setTocOpen(false);
        setBookmarksOpen(false);
        setThumbnailsOpen(false);
        setInfoOpen(false);
        setShareOpen(false);
        sonnerToast.dismiss();
        setFsWithRails(false);
        setFsChromeVisible(false);

        if (el?.requestFullscreen) {
          await el.requestFullscreen({ navigationUI: 'hide' });
        } else if (el?.webkitRequestFullscreen) {
          await el.webkitRequestFullscreen();
        } else {
          setIsFullscreen(true);
        }
      } else {
        setFsWithRails(false);
        if (document.fullscreenElement) {
          await document.exitFullscreen();
        } else if (doc.webkitFullscreenElement && doc.webkitExitFullscreen) {
          await doc.webkitExitFullscreen();
        } else {
          setIsFullscreen(false);
        }
      }
    } catch {
      // Fallback pure-canvas fullscreen if iframe/browser blocks Fullscreen API (e.g. iPhone Safari)
      setFsWithRails(false);
      setIsFullscreen((v) => !v);
      setFsChromeVisible(false);
    }
  }, [isFullscreen]);

  const bookmarkedPages = useMemo(
    () => new Set(bookmarks.map((b) => b.pageNumber)),
    [bookmarks]
  );

  const visibleSpreadPages = useMemo(() => {
    if (
      !isSpread ||
      currentPage === 1 ||
      (activeTotalPages % 2 === 0 && currentPage === activeTotalPages)
    ) {
      return [currentPage];
    }
    const rightPdf = currentPage % 2 === 0 ? currentPage : currentPage - 1;
    return [rightPdf, Math.min(activeTotalPages, rightPdf + 1)];
  }, [isSpread, currentPage, activeTotalPages]);

  const isCurrentBookmarked = useMemo(
    () => visibleSpreadPages.some((p) => bookmarkedPages.has(p)),
    [visibleSpreadPages, bookmarkedPages]
  );

  const handleSaveBookmark = useCallback(
    async (pageNumber: number, label: string, note: string) => {
      const bookKey = activeBookId ?? DEFAULT_BOOK_ID;
      const existing = bookmarks.find((b) => b.pageNumber === pageNumber);
      const optimistic: BookmarkItem = {
        id: `page-${String(pageNumber).padStart(2, '0')}`,
        pageNumber,
        label: label.trim() || getBookChapterForPage(activeBook, pageNumber).title,
        note: note.trim(),
        updatedAtMs: Date.now(),
      };

      const nextList = existing
        ? bookmarks.map((b) => (b.pageNumber === pageNumber ? optimistic : b))
        : [...bookmarks, optimistic].sort((a, b) => a.pageNumber - b.pageNumber);

      setBookmarks(nextList);
      if (!previewBook) {
        saveLocalBookmarks(nextList, bookKey);
      }
      showToast(existing ? 'تم تحديث الإشارة المرجعية' : `تم حفظ إشارة على صفحة ${pageNumber}`);

      if (user && cloudReady && !previewBook && bookKey === DEFAULT_BOOK_ID) {
        try {
          const saved = await upsertCloudBookmark(
            user,
            pageNumber,
            optimistic.label,
            optimistic.note,
            Boolean(existing)
          );
          setBookmarks((prev) => {
            const synced = prev.map((b) => (b.pageNumber === saved.pageNumber ? saved : b));
            saveLocalBookmarks(synced, bookKey);
            return synced;
          });
        } catch {
          showToast('تم الحفظ محلياً فقط، تعذرت المزامنة السحابية');
        }
      }
    },
    [bookmarks, user, cloudReady, showToast, activeBookId, activeBook, previewBook]
  );

  const handleDeleteBookmark = useCallback(
    async (pageNumber: number) => {
      const bookKey = activeBookId ?? DEFAULT_BOOK_ID;
      const nextList = bookmarks.filter((b) => b.pageNumber !== pageNumber);
      setBookmarks(nextList);
      if (!previewBook) {
        saveLocalBookmarks(nextList, bookKey);
      }
      showToast('تمت إزالة الإشارة المرجعية');

      if (user && cloudReady && !previewBook && bookKey === DEFAULT_BOOK_ID) {
        try {
          await deleteCloudBookmark(user, pageNumber);
        } catch {
          showToast('تعذر حذف الإشارة من السحابة');
        }
      }
    },
    [bookmarks, user, cloudReady, showToast, activeBookId, previewBook]
  );

  const handleQuickToggleBookmark = useCallback(() => {
    triggerHaptic('bookmark');
    const markedVisiblePage = visibleSpreadPages.find((p) => bookmarkedPages.has(p));
    if (markedVisiblePage !== undefined) {
      void handleDeleteBookmark(markedVisiblePage);
    } else {
      const label =
        getBookChapterForPage(activeBook, currentPage).title ||
        getBookPrintedPageLabel(activeBook, currentPage);
      void handleSaveBookmark(currentPage, label, '');
    }
  }, [visibleSpreadPages, bookmarkedPages, currentPage, activeBook, handleDeleteBookmark, handleSaveBookmark]);

  const handleToggleWishlist = useCallback(
    (bookId: string) => {
      triggerHaptic('bookmark');
      setWishlistIds((prev) => {
        const exists = prev.includes(bookId);
        const next = exists ? prev.filter((id) => id !== bookId) : [...prev, bookId];
        saveLocalWishlist(next);
        if (user && cloudReady) {
          void toggleCloudWishlist(user, bookId, !exists).catch((err) => {
            console.warn('[Sync] Failed to update wishlist:', err instanceof Error ? err.message : err);
          });
        }
        showToast(
          exists ? 'تمت إزالة الكتاب من قائمة «أرغب بقراءته»' : 'أُضيف إلى قائمة «أرغب بقراءته»',
          2000
        );
        return next;
      });
    },
    [user, cloudReady, showToast]
  );

  const handleSubscribedToRelease = useCallback(
    (bookId: string) => {
      setSubscribedBookIds((prev) => {
        const next = Array.from(new Set([...prev, bookId]));
        saveSubscribedBookIds(next);
        return next;
      });
      showToast('تم تفعيل التنبيه بنجاح', 2200);
    },
    [showToast]
  );

  const handleUnsubscribedFromRelease = useCallback(
    (bookId: string) => {
      setSubscribedBookIds((prev) => {
        const next = prev.filter((id) => id !== bookId);
        saveSubscribedBookIds(next);
        return next;
      });
      showToast('تم إلغاء تنبيه الإصدار', 2000);
    },
    [showToast]
  );

  const handleToggleWatermark = useCallback(() => {
    setPrefs((prev) => {
      const next = { ...prev, watermarkEnabled: !prev.watermarkEnabled };
      saveLocalPrefs(next);
      showToast(
        next.watermarkEnabled ? 'تم تفعيل علامة حفظ الحقوق' : 'تم إخفاء علامة حفظ الحقوق',
        1800
      );
      return next;
    });
  }, [showToast]);

  const handleDeleteAllData = useCallback(async () => {
    if (user && cloudReady) {
      await deleteAllReaderCloudData(user, subscribedBookIds);
      await signOutReader();
    }
    clearAllLocalReaderData();
    lastSavedCloudPageRef.current = 1;
    lastSavedCloudBookPagesRef.current.clear();
    setCurrentPage(1);
    setPrefs(DEFAULT_PREFS);
    setNightDim(0.82);
    setLastBookId(DEFAULT_BOOK_ID);
    setBookmarks([]);
    setWishlistIds([]);
    setSubscribedBookIds([]);
    setCloudReady(false);
    showToast('تم حذف جميع بياناتك بنجاح');
  }, [user, cloudReady, subscribedBookIds, showToast]);

  const handleSignIn = useCallback(async () => {
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (error) {
      const code = (error as { code?: string } | null)?.code ?? '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return;
      }
      if (code === 'auth/popup-blocked') {
        const msg = 'المتصفح منع نافذة تسجيل الدخول المنبثقة. يرجى السماح بالنوافذ المنبثقة ثم المحاولة مجدداً.';
        setAuthError(msg);
        showToast(msg, 5000);
        return;
      }
      if (code === 'auth/network-request-failed') {
        const msg = 'تعذر الاتصال بالإنترنت أثناء تسجيل الدخول.';
        setAuthError(msg);
        showToast(msg, 4000);
        return;
      }
      if (code === 'auth/unauthorized-domain') {
        const host = typeof window !== 'undefined' ? window.location.hostname : '';
        const msg = host
          ? `هذا النطاق (${host}) غير مضاف بعد ضمن النطاقات المصرح بها (Authorized domains) في Firebase Authentication.`
          : 'هذا النطاق غير مضاف بعد ضمن النطاقات المسموح بها لتسجيل الدخول.';
        setAuthError(msg);
        showToast(msg, 6000);
        return;
      }
      if (code === 'auth/operation-not-allowed') {
        const msg = 'تسجيل الدخول عبر Google غير مفعّل في إعدادات Firebase Authentication.';
        setAuthError(msg);
        showToast(msg, 5000);
        return;
      }
      const msg = code
        ? `تعذر إتمام تسجيل الدخول بحساب Google (${code}).`
        : 'تعذر إتمام تسجيل الدخول بحساب Google.';
      setAuthError(msg);
      showToast(msg, 5000);
    }
  }, [showToast]);

  const handleSignOut = useCallback(async () => {
    try {
      void import('./lib/supabaseStorage')
        .then((m) => m.invalidateSignedUrlCache())
        .catch(() => {});
      loadedBookContentIdsRef.current.clear();
      void clearPaidOfflineCaches(
        catalogBooksRef.current.filter((b) => b.isPaid).map((b) => b.id)
      );
      void import('./components/FlipBook')
        .then((m) => m.clearDecodedImageCache())
        .catch(() => {});
      void import('./lib/pdfEngine')
        .then((m) => m.clearPdfDocCache())
        .catch(() => {});
      setCatalogBooks((prev) => {
        const next = prev.map((b) =>
          b.isPaid
            ? { ...b, pages: [], tableOfContents: [], pdfDownloadUrl: '', pdfStoragePath: '' }
            : b
        );
        setRuntimeCatalogBooks(next);
        return next;
      });
      adminCheckSeqRef.current += 1;
      checkedAdminUidRef.current = null;
      setIsAdminUser(false);
      setPurchasePhone('');
      setPurchaseRegisteredKey(null);
      await signOutReader();
      showToast('تم تسجيل الخروج. يبقى تقدمك محفوظاً محلياً.');
    } catch {
      showToast('تعذر تسجيل الخروج');
    }
  }, [showToast]);

  const handleToggleViewMode = useCallback(() => {
    const nextMode = isSpread ? 'single' : 'spread';
    updatePrefs({ viewMode: nextMode });
    setZoom(1);
    showToast(nextMode === 'spread' ? 'وضع الصفحتين المتقابلتين' : 'وضع الجوال (صفحة مفردة)');
  }, [isSpread, updatePrefs, showToast]);

  const handleToggleSound = useCallback(() => {
    const next = !prefs.soundEnabled;
    updatePrefs({ soundEnabled: next });
    if (next) {
      pageFlipAudio.playFlip('next', false);
    }
    showToast(next ? 'تم تفعيل صوت تقليب الورق' : 'تم كتم صوت تقليب الورق');
  }, [prefs.soundEnabled, updatePrefs, showToast]);

  const handleToggleTheme = useCallback(() => {
    const next: ThemeMode = prefs.theme === 'light' ? 'dark' : 'light';
    updatePrefs({ theme: next });
    showToast(next === 'dark' ? 'الوضع الليلي' : 'الوضع النهاري', 1800);
  }, [prefs.theme, updatePrefs, showToast]);

  // Global keyboard shortcuts (RTL-native arrows)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

      if (e.key === 'Escape') {
        if (shareOpen || tocOpen || bookmarksOpen || thumbnailsOpen || infoOpen) {
          setShareOpen(false);
          setTocOpen(false);
          setBookmarksOpen(false);
          setThumbnailsOpen(false);
          setInfoOpen(false);
        } else if (isFullscreen && !document.fullscreenElement) {
          setIsFullscreen(false);
        }
        return;
      }

      if (!activeBookId) return;
      if (isTyping) return;
      if (shareOpen || tocOpen || bookmarksOpen || thumbnailsOpen || infoOpen) return;

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        requestFlip('next');
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        requestFlip('prev');
      } else if (e.key === 'Home') {
        e.preventDefault();
        handleJumpToPage(1);
      } else if (e.key === 'End') {
        e.preventDefault();
        handleJumpToPage(activeTotalPages);
      } else if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        void handleToggleFullscreen();
      } else if (e.key.toLowerCase() === 'm') {
        e.preventDefault();
        handleToggleSound();
      } else if (e.key.toLowerCase() === 'b') {
        e.preventDefault();
        handleQuickToggleBookmark();
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        setZoom((z) => Math.min(2.5, Math.round((z + 0.25) * 100) / 100));
      } else if (e.key === '-' ) {
        e.preventDefault();
        setZoom((z) => Math.max(1, Math.round((z - 0.25) * 100) / 100));
      } else if (e.key === 'PageDown' || e.key === '[') {
        const toc = activeBook?.tableOfContents ?? [];
        const next = toc.find((ch) => ch.pdfPage > currentPage);
        if (next) {
          e.preventDefault();
          handleJumpToPage(next.pdfPage);
          showToast(`فصل: ${next.title}`, 1800);
        }
      } else if (e.key === 'PageUp' || e.key === ']') {
        const toc = activeBook?.tableOfContents ?? [];
        const prevList = toc.filter((ch) => ch.pdfPage < currentPage);
        const prev = prevList.length > 0 ? prevList[prevList.length - 1] : null;
        if (prev) {
          e.preventDefault();
          handleJumpToPage(prev.pdfPage);
          showToast(`فصل: ${prev.title}`, 1800);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    tocOpen,
    bookmarksOpen,
    thumbnailsOpen,
    infoOpen,
    shareOpen,
    isFullscreen,
    requestFlip,
    handleJumpToPage,
    handleToggleFullscreen,
    handleToggleSound,
    handleQuickToggleBookmark,
    currentPage,
    showToast,
    activeBookId,
    activeBook,
    activeTotalPages,
  ]);

  if (adminView) {
    return (
      <MotionConfig reducedMotion="user">
        <ErrorBoundary
          title="تعذّر تحميل لوحة الإدارة"
          description="حدث خطأ أثناء تحميل ملفات لوحة الإدارة أو عرضها. جرّب إعادة المحاولة أو تحديث الصفحة."
          onBack={handleExitAdmin}
          backLabel="العودة إلى المكتبة العامة"
        >
          <Suspense
            fallback={
              <div
                dir="rtl"
                className="fixed inset-0 flex items-center justify-center bg-[var(--canvas)] text-sm text-[var(--ink-muted)]"
              >
                جارٍ تحميل لوحة الإدارة...
              </div>
            }
          >
            <AdminDashboard
              user={user}
              authReady={!authLoading}
              authError={authError}
              theme={prefs.theme}
              onToggleTheme={handleToggleTheme}
              onSignIn={handleSignIn}
              onSignOut={handleSignOut}
              onExitToLibrary={handleExitAdmin}
              onPreviewBook={handlePreviewBookFromAdmin}
              onCatalogChanged={() => {
                invalidateAllPublicCaches();
                catalogDirtyRef.current = true;
                hasLoadedPublicAuthorsRef.current = false;
                setCatalogAuthors([]);
                loadedBookContentIdsRef.current.clear();
                hasLoadedReleaseAlertsRef.current = false;
                if (!adminViewRef.current) {
                  void refreshPublicCatalog({ forceRefresh: true });
                }
              }}
            />
          </Suspense>
        </ErrorBoundary>
        <Toaster
          position="bottom-center"
          dir="rtl"
          offset="24px"
          toastOptions={{
            className: 'luxury-toast',
          }}
        />
      </MotionConfig>
    );
  }

  if (!activeBookId && directoryRoute) {
    return (
      <MotionConfig reducedMotion="user">
        <PublicDirectoryView
          mode={directoryRoute.kind}
          slug={directoryRoute.kind === 'not-found' ? '' : directoryRoute.slug}
          books={catalogBooks}
          authors={catalogAuthors}
          theme={prefs.theme}
          unlockedBookIds={customerSuspended ? [] : unlockedBookIds}
          onGoHome={handleBackToLibrary}
          onOpenBook={handleOpenBook}
          onShareBook={(bookId) => setLibraryShareBookId(bookId)}
          onOpenAuthor={handleOpenAuthor}
          onOpenCategory={handleOpenCategory}
        />
        <Toaster
          position="bottom-center"
          dir="rtl"
          offset="24px"
          toastOptions={{ className: 'luxury-toast' }}
        />
      </MotionConfig>
    );
  }

  if (!activeBookId) {
    return (
      <MotionConfig reducedMotion="user">
        <LibraryView
          books={catalogBooks}
          featuredLimit={featuredLimit}
          shelvesPerPage={shelvesPerPage}
          showShelfPagination={showShelfPagination}
          featuredConfigLoaded={featuredConfigLoaded}
          releaseAlerts={releaseAlerts}
          user={user}
          authLoading={authLoading}
          isAdminUser={isAdminUser}
          theme={prefs.theme}
          bookProgress={{
            ...Object.fromEntries(
              catalogBooks.map((b) => [b.id, loadLocalPage(b.id, getBookTotalPages(b))])
            ),
            [lastBookId]: currentPage,
          }}
          lastBookId={lastBookId}
          wishlistIds={wishlistIds}
          unlockedBookIds={customerSuspended ? [] : unlockedBookIds}
          onToggleWishlist={handleToggleWishlist}
          onOpenReleaseAlert={(book) => setAlertBook(book)}
          onOpenPrivacy={() => setPrivacyOpen(true)}
          onOpenBook={handleOpenBook}
          onShareBook={(bookId) => setLibraryShareBookId(bookId)}
          onToggleTheme={handleToggleTheme}
          onSignIn={handleSignIn}
          onSignOut={handleSignOut}
          onOpenAdmin={handleOpenAdmin}
          onOpenAuthor={handleOpenAuthor}
          onOpenCategory={handleOpenCategory}
        />
        {purchaseGateDisplayBook && (
          <div
            dir="rtl"
            className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-black/55 px-3 py-5 backdrop-blur-sm sm:px-6"
            aria-label="نافذة شراء الكتاب"
          >
            <section
              role="dialog"
              aria-modal="true"
              aria-labelledby="purchase-modal-title"
              className="luxury-panel relative my-auto flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-[22px] border border-[var(--accent)]/35 text-[var(--ink)] shadow-[0_24px_90px_rgba(0,0,0,.55)] sm:max-h-[90vh]"
            >
              <div className="brass-hairline-top h-[1.5px] w-full shrink-0" />

              <div className="flex shrink-0 items-center justify-between border-b border-[var(--border-hairline)] px-4 py-3 sm:px-6 sm:py-4">
                <h2 className="font-display text-xl font-bold leading-normal sm:text-2xl">
                  طلب اقتناء الكتاب
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setPurchaseGateBook(null);
                    setActiveBookId(null);
                    syncUrlToLibrary();
                  }}
                  aria-label="إغلاق نافذة الشراء"
                  className="flex h-9 w-9 items-center justify-center rounded-xl text-[var(--ink-muted)] transition-colors hover:bg-[var(--accent-soft)] hover:text-[var(--ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                >
                  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M18 6 6 18M6 6l12 12" />
                  </svg>
                </button>
              </div>

              <div className="quiet-scroll flex-1 overflow-y-auto">
                
<div className="mx-auto flex w-full max-w-[486px] flex-col gap-3 p-4 sm:gap-4 sm:p-6">
  <div className="grid grid-cols-[96px_minmax(0,1fr)] items-center gap-3 sm:grid-cols-[116px_minmax(0,1fr)] sm:gap-5">
    <div className="flex items-start justify-center pt-1 sm:pt-0">
                  <div
                    className="relative h-[145px] w-[96px] sm:h-[170px] sm:w-[116px]"
                    style={{ perspective: "900px" }}
                  >
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute -inset-7 rounded-full opacity-90 blur-2xl"
                      style={{
                        background: `radial-gradient(ellipse, color-mix(in srgb, ${purchaseGateDisplayBook.customColor || purchaseGateDisplayBook.coverVisual.bgLight} 38%, transparent), transparent 72%)`,
                      }}
                    />
                    <div
                      aria-hidden="true"
                      className="absolute inset-x-3 bottom-0 h-6 rounded-full bg-black/30 blur-xl"
                    />

                    <div
                      className="absolute left-[8%] top-[4%] h-[91%] w-[88%]"
                      style={{
                        transformStyle: "preserve-3d",
                        transform: "rotateY(-22deg) rotateX(4deg)",
                        filter: "drop-shadow(12px 16px 12px rgba(0,0,0,.30))",
                      }}
                    >
                      <div
                        aria-hidden="true"
                        className="absolute"
                        style={{
                          top: "2%",
                          right: "-10px",
                          width: "12px",
                          height: "96%",
                          transform: "translateZ(-2px)",
                          background: `repeating-linear-gradient(to bottom,color-mix(in srgb,${purchaseGateDisplayBook.customColor || purchaseGateDisplayBook.coverVisual.bgLight} 24%,#ffffff) 0px,color-mix(in srgb,${purchaseGateDisplayBook.customColor || purchaseGateDisplayBook.coverVisual.bgLight} 10%,#ffffff) 2px,color-mix(in srgb,${purchaseGateDisplayBook.customColor || purchaseGateDisplayBook.coverVisual.bgLight} 38%,#ffffff) 3px,color-mix(in srgb,${purchaseGateDisplayBook.customColor || purchaseGateDisplayBook.coverVisual.bgLight} 16%,#ffffff) 4px)`,
                          borderTop: `1px solid color-mix(in srgb,${purchaseGateDisplayBook.customColor || purchaseGateDisplayBook.coverVisual.bgLight} 35%,#ffffff)`,
                          borderBottom: `1px solid color-mix(in srgb,${purchaseGateDisplayBook.customColor || purchaseGateDisplayBook.coverVisual.bgLight} 55%,#000000)`,
                        }}
                      />

                      <div
                        aria-hidden="true"
                        className="absolute left-[-10px] top-0 h-full w-[12px]"
                        style={{
                          transform: "rotateY(-90deg) translateZ(1px)",
                          transformOrigin: "right center",
                          background: `linear-gradient(90deg,color-mix(in srgb,${purchaseGateDisplayBook.customColor || purchaseGateDisplayBook.coverVisual.bgLight} 38%,#17120f),color-mix(in srgb,${purchaseGateDisplayBook.customColor || purchaseGateDisplayBook.coverVisual.bgLight} 88%,#ffffff) 35%,${purchaseGateDisplayBook.customColor || purchaseGateDisplayBook.coverVisual.bgLight} 75%,color-mix(in srgb,${purchaseGateDisplayBook.customColor || purchaseGateDisplayBook.coverVisual.bgLight} 42%,#17120f))`,
                          boxShadow: "inset -2px 0 4px rgba(255,255,255,.2), inset 2px 0 5px rgba(0,0,0,.22)",
                        }}
                      />

                      <div
                        className="absolute inset-0 overflow-hidden rounded-[3px]"
                        style={{
                          transform: "translateZ(8px)",
                          backfaceVisibility: "hidden",
                          boxShadow:
                            "inset 2px 0 4px rgba(255,255,255,.15), inset -4px 0 8px rgba(0,0,0,.16)",
                        }}
                      >
                        {purchaseGateDisplayBook.coverThumbUrl ? (
                          <img
                            src={purchaseGateDisplayBook.coverThumbUrl}
                            alt={`غلاف كتاب ${purchaseGateDisplayBook.title}`}
                            className="h-full w-full object-cover"
                            loading="eager"
                            draggable={false}
                          />
                        ) : (
                          <UpcomingBookCover
                            book={purchaseGateDisplayBook}
                            theme={prefs.theme}
                            className="relative flex h-full w-full flex-col justify-between overflow-hidden rounded-[3px] p-2 text-white sm:p-3"
                          />
                        )}

                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-0"
                          style={{
                            background:
                              "linear-gradient(110deg,rgba(255,255,255,.18),transparent 25%,transparent 75%,rgba(0,0,0,.20))",
                          }}
                        />
                      </div>
                    </div>
                  </div>
                </div>
    <div className="min-w-0">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--accent)]/25 bg-[var(--accent)]/10 px-3 py-1 text-[10px] font-bold text-[var(--accent)]">
          <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
          كتاب مدفوع
        </div>
        <div className="inline-flex items-center rounded-full border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-1 text-[10px] font-bold text-[var(--ink-muted)]">
          الإصدار {purchaseGateDisplayBook.orderNumber || "—"}
        </div>
        <div className="inline-flex items-center rounded-full border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-1 text-[10px] font-bold text-[var(--ink-muted)]">
          التصنيف: {purchaseGateDisplayBook.category?.trim() || "غير مصنف"}
        </div>
      </div>
      <h2
        id="purchase-modal-title"
        className="text-base font-extrabold leading-snug text-[var(--ink)] sm:text-lg"
      >
        {purchaseGateDisplayBook.title}
      </h2>
      <p className="mt-0.5 text-[11px] leading-5 text-[var(--ink-muted)] sm:text-xs">
        {purchaseGateDisplayBook.author
          ? `تأليف: ${purchaseGateDisplayBook.author}`
          : "إصدار من مكتبة الأثر"}
      </p>

        <div className="ml-0 mr-0 mt-2 grid w-full max-w-[300px] grid-cols-2 gap-1 sm:gap-1.5">
          {[
            {
              label: "عدد الصفحات",
              value: purchaseGateDisplayBook.totalPages || purchaseGateDisplayBook.printedPagesCount
                ? `${purchaseGateDisplayBook.totalPages || purchaseGateDisplayBook.printedPagesCount} صفحة`
                : "غير محدد",
              icon: "pages",
            },
            {
              label: "صيغة الكتاب",
              value: purchaseGateDisplayBook.pdfDownloadUrl || purchaseGateDisplayBook.pdfFilename ? "PDF" : "غير محدد",
              icon: "format",
            },
            {
              label: "نوع الإصدار",
              value: purchaseGateDisplayBook.isPaid ? "نسخة رقمية مدفوعة" : "نسخة رقمية",
              icon: "crown",
            },
            {
              label: "حالة الإصدار",
              value: (purchaseGateDisplayBook.cmsStatus || purchaseGateDisplayBook.status) === "coming-soon"
                ? "مرتقب"
                : (purchaseGateDisplayBook.cmsStatus || purchaseGateDisplayBook.status) === "archived"
                  ? "أرشيف"
                  : (purchaseGateDisplayBook.cmsStatus || purchaseGateDisplayBook.status) === "draft"
                    ? "مسودة"
                    : "منشور",
              icon: "status",
            },
          ].map((item) => (
            <div
              key={item.label}
              className="flex min-h-[25px] items-center gap-0.5 rounded-lg border border-[var(--accent)]/20 bg-[var(--surface-elevated)]/55 px-1 py-0.5 sm:min-h-[27px] sm:gap-0.5 sm:px-1"
            >
              <div className="flex h-4 w-4 shrink-0 items-center justify-center rounded-md bg-[var(--accent)]/[0.07] text-[var(--accent)] sm:h-4 sm:w-4">
                {item.icon === "pages" && (
                  <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h6M10 17h6"/>
                  </svg>
                )}
                {item.icon === "format" && (
                  <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3 5.5c3-1.5 6-1 9 1v14c-3-2-6-2.5-9-1zM21 5.5c-3-1.5-6-1-9 1v14c3-2 6-2.5 9-1z"/>
                  </svg>
                )}
                {item.icon === "crown" && (
                  <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                    <path d="m3 8 5 4 4-7 4 7 5-4-2 11H5z"/><path d="M5 22h14"/>
                  </svg>
                )}
                {item.icon === "status" && (
                  <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 2 20 5v6c0 5-3.5 8.5-8 11-4.5-2.5-8-6-8-11V5z"/><path d="m8.5 12 2.3 2.3 4.8-5"/>
                  </svg>
                )}
              </div>
              <div className="min-w-0 flex-1 text-right leading-tight">
                <div className="text-[7px] leading-3 text-[var(--ink-muted)] sm:text-[8px]">{item.label}</div>
                <div className="truncate text-[9px] font-extrabold leading-3.5 text-[var(--ink)] sm:text-[10px]">{item.value}</div>
              </div>
            </div>
          ))}
        </div>
    </div>
  </div>

  {purchaseGateDisplayBook && user && !isBookLockedForCurrentUser(purchaseGateDisplayBook) ? (
    <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3.5 text-center sm:p-4">
      <div className="mb-1.5 flex items-center justify-center gap-2 text-emerald-700 dark:text-emerald-300">
        <Unlock className="h-4 w-4 shrink-0" />
        <h3 className="text-xs font-extrabold sm:text-sm">هذا الكتاب مُتاح لحسابك</h3>
      </div>
      <p className="text-[11px] leading-5 text-[var(--ink-muted)] sm:text-xs">
        تم تفعيل صلاحية الوصول لحسابك ({user.email}). يمكنك فتح الكتاب وقراءته الآن.
      </p>
      <button
        type="button"
        onClick={() => {
          const targetId = purchaseGateDisplayBook.id;
          setPurchaseGateBook(null);
          handleOpenBook(targetId);
        }}
        className="btn-brass mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-extrabold"
      >
        <Unlock className="h-4 w-4" />
        فتح الكتاب الآن
      </button>
    </div>
  ) : (
    <>
      <div className="rounded-xl border border-[var(--accent)]/25 bg-[var(--surface-elevated)]/55 p-3 shadow-[inset_0_1px_0_rgba(255,255,255,.035)] sm:p-3.5">
        <div className="mb-1.5 flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--accent)]" />
          <h3 className="text-xs font-extrabold text-[var(--ink)] sm:text-sm">
            {customerSuspended
              ? 'حسابك موقوف مؤقتاً'
              : 'المحتوى مغلق حتى إتمام الشراء'}
          </h3>
        </div>
        <p className="text-[11px] leading-5 text-[var(--ink-muted)] sm:text-xs">
          {customerSuspended
            ? 'تم إيقاف صلاحية الوصول إلى الكتب المدفوعة لهذا الحساب. تواصل مع إدارة المكتبة عبر واتساب لإعادة التفعيل.'
            : user
            ? `سيُربط طلب الشراء تلقائياً بحسابك (${user.email}) لإتاحة الكتاب لك مباشرةً بعد تأكيد الإدارة.`
            : 'هذا الإصدار مدفوع. عند الضغط على طلب الشراء عبر واتساب سيتم تسجيل دخولك بحساب Google لتسجيل طلبك وإتاحة الكتاب لحسابك تلقائياً بعد الشراء.'}
        </p>
      </div>

      <div className="rounded-xl bg-[var(--accent)]/[0.07] px-3 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-bold text-[var(--ink-muted)]">
                {purchasePriceInfo?.hasDiscount ? 'سعر العرض' : 'سعر الكتاب'}
              </span>
              {purchasePriceInfo?.promoActive && (
                <span className="inline-flex items-center gap-1 rounded-md border border-rose-600/35 bg-rose-500/12 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 dark:border-rose-400/35 dark:text-rose-300">
                  <Tag className="h-2.5 w-2.5 shrink-0" />
                  <span>{purchasePriceInfo.promoLabel}</span>
                </span>
              )}
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[9px] text-[var(--ink-muted)]">
              <span>قيمة اقتناء النسخة الرقمية</span>
              {purchasePriceInfo?.remainingLabelAr &&
                purchasePriceInfo.remainingLabelAr !== 'منتهي' && (
                  <span className="inline-flex items-center gap-0.5 font-semibold text-rose-700 dark:text-rose-300">
                    <Clock className="h-2.5 w-2.5 shrink-0" />
                    <span>{purchasePriceInfo.remainingLabelAr}</span>
                  </span>
                )}
            </div>
          </div>
          <div className="flex shrink-0 flex-col items-end">
            <strong
              className={`font-mono-num text-xl font-black tracking-tight sm:text-2xl ${
                purchasePriceInfo?.hasDiscount
                  ? 'text-rose-700 dark:text-rose-300'
                  : 'text-[var(--accent)]'
              }`}
            >
              {purchasePriceLabel}
            </strong>
            {purchaseOriginalPriceLabel && (
              <span className="font-mono-num text-[11px] font-medium text-[var(--ink-muted)] line-through">
                {purchaseOriginalPriceLabel}
              </span>
            )}
          </div>
        </div>
      </div>

      {user && purchaseGateDisplayBook && (
        <div className="space-y-1.5">
          <label className="block text-[10px] font-bold text-[var(--ink-muted)]">
            رقم جوال للتواصل (اختياري)
            <input
              type="tel"
              dir="ltr"
              value={purchasePhone}
              onChange={(e) => setPurchasePhone(e.target.value)}
              placeholder="+9665..."
              className="mt-1 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface-solid)] px-3 py-2 text-right text-xs text-[var(--ink)] outline-none transition focus:border-[var(--accent)]"
            />
          </label>
          {(pendingPurchaseBookIds.includes(purchaseGateDisplayBook.id) ||
            purchaseRegisteredKey === buildPurchaseKey(purchaseGateDisplayBook.id, user.uid)) && (
            <div className="flex items-center gap-1.5 rounded-xl border border-amber-500/35 bg-amber-500/10 px-2.5 py-2 text-[10px] font-semibold text-amber-800 dark:text-amber-300">
              {purchaseRegisteredKey === buildPurchaseKey(purchaseGateDisplayBook.id, user.uid) ? (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <Clock className="h-3.5 w-3.5 shrink-0" />
              )}
              <span>
                {purchaseRegisteredKey === buildPurchaseKey(purchaseGateDisplayBook.id, user.uid)
                  ? 'تم تسجيل طلبك بنجاح. اضغط زر واتساب لإرسال الرسالة وتأكيد الشراء.'
                  : 'لديك طلب شراء مسجّل لهذا الكتاب بانتظار تأكيد الإدارة وتفعيل الوصول.'}
              </span>
            </div>
          )}
        </div>
      )}

      <div className="flex flex-col gap-1.5">
        {purchaseWhatsAppHref ? (
          user && user.emailVerified ? (
            <a
              href={purchaseWhatsAppHref}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => {
                if (!purchaseGateDisplayBook || !user) return;
                const reqKey = buildPurchaseKey(purchaseGateDisplayBook.id, user.uid);
                setPurchaseSubmitting(true);
                void import('./lib/cmsService')
                  .then((m) =>
                    m.submitBookPurchaseRequest(user, purchaseGateDisplayBook, purchasePhone)
                  )
                  .then(() => {
                    setPurchaseRegisteredKey(reqKey);
                    setPendingPurchaseBookIds((prev) =>
                      prev.includes(purchaseGateDisplayBook.id)
                        ? prev
                        : [...prev, purchaseGateDisplayBook.id]
                    );
                    sonnerToast.success('تم تسجيل طلبك وربطه بحسابك لإتاحة الكتاب بعد الشراء');
                  })
                  .catch((err) => {
                    console.error('[PurchaseRequest] Failed to record request:', err);
                    sonnerToast.error(
                      err instanceof Error
                        ? err.message
                        : 'تم فتح واتساب، لكن تعذر تسجيل الطلب تلقائياً.'
                    );
                  })
                  .finally(() => setPurchaseSubmitting(false));
              }}
              className="btn-brass flex min-h-12 w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-center text-sm font-extrabold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2"
            >
              <MessageCircle className="h-5 w-5 shrink-0" />
              {purchaseSubmitting
                ? 'جارٍ تسجيل الطلب...'
                : purchaseRegisteredKey ===
                  buildPurchaseKey(purchaseGateDisplayBook.id, user.uid)
                ? 'متابعة وإرسال عبر واتساب'
                : 'طلب الشراء عبر واتساب'}
            </a>
          ) : (
            <button
              type="button"
              disabled={purchaseSubmitting}
              onClick={() => {
                if (!purchaseGateDisplayBook) return;
                setPurchaseSubmitting(true);
                void signInWithGoogle()
                  .then(async (resultUser) => {
                    const signedInUser = resultUser ?? auth.currentUser;
                    if (!signedInUser) return;
                    const reqKey = buildPurchaseKey(
                      purchaseGateDisplayBook.id,
                      signedInUser.uid
                    );
                    const { submitBookPurchaseRequest: submitReq } = await import(
                      './lib/cmsService'
                    );
                    await submitReq(
                      signedInUser,
                      purchaseGateDisplayBook,
                      purchasePhone
                    );
                    const nextAccess = await refreshMyPurchaseAccess(signedInUser.uid);
                    setPurchaseRegisteredKey(reqKey);
                    if (nextAccess.unlockedBookIds.includes(purchaseGateDisplayBook.id)) {
                      sonnerToast.success('الكتاب مُتاح بالفعل لحسابك!');
                    } else {
                      const signedInText = [
                        'السلام عليكم، أرغب في طلب شراء الكتاب التالي:',
                        `عنوان الكتاب: ${purchaseGateDisplayBook.title}`,
                        `المؤلف: ${purchaseGateDisplayBook.author || 'غير محدد'}`,
                        ...buildPurchasePriceLines(purchaseGateDisplayBook),
                        `معرّف الكتاب: ${purchaseGateDisplayBook.id}`,
                        `اسم الحساب: ${signedInUser.displayName || 'مستخدم'}`,
                        `البريد الإلكتروني: ${signedInUser.email || ''}`,
                        ...(purchasePhone.trim() ? [`رقم الجوال: ${purchasePhone.trim()}`] : []),
                        `رقم الطلب: ${reqKey}`,
                        'يرجى توضيح خطوات إتمام الشراء وتفعيل الوصول لحسابي.',
                      ].join('\n');
                      void navigator.clipboard?.writeText(signedInText).catch(() => {});
                      sonnerToast.success(
                        'تم تسجيل حسابك وطلبك بنجاح! اضغط «متابعة وإرسال عبر واتساب» لإكمال الشراء.'
                      );
                    }
                  })
                  .catch((error) => {
                    const code = (error as { code?: string } | null)?.code ?? '';
                    if (
                      code === 'auth/popup-closed-by-user' ||
                      code === 'auth/cancelled-popup-request'
                    ) {
                      return;
                    }
                    sonnerToast.error(
                      error instanceof Error
                        ? error.message
                        : 'تعذر تسجيل الدخول لتسجيل طلب الشراء.'
                    );
                  })
                  .finally(() => setPurchaseSubmitting(false));
              }}
              className="btn-brass flex min-h-12 w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-center text-sm font-extrabold disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2"
            >
              <MessageCircle className="h-5 w-5 shrink-0" />
              {purchaseSubmitting
                ? 'جارٍ تسجيل حسابك والطلب...'
                : 'طلب الشراء عبر واتساب'}
            </button>
          )
        ) : (
          <p className="rounded-xl border border-red-500/20 bg-red-500/10 p-3 text-center text-xs text-red-500">
            لا يتوفر رقم تواصل صالح حاليًا.
          </p>
        )}

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard.writeText(purchaseMessage)
                .then(() => sonnerToast.success("تم نسخ تفاصيل طلب الشراء"))
                .catch(() => sonnerToast.error("تعذر نسخ التفاصيل"));
            }}
            className="admin-btn min-h-10 !px-3 !py-2 text-xs sm:text-sm"
          >
            <Copy className="h-4 w-4 shrink-0" />
            نسخ التفاصيل
          </button>

          <button
            type="button"
            onClick={() => {
              setPurchaseGateBook(null);
              setActiveBookId(null);
              syncUrlToLibrary();
            }}
            className="admin-btn min-h-10 !px-3 !py-2 text-xs sm:text-sm"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M19 12H5M12 19l-7-7 7-7" />
            </svg>
            العودة
          </button>
        </div>
      </div>

      <p className="pt-0.5 text-center text-[10px] leading-5 text-[var(--ink-muted)]">
        يتم تفعيل الوصول لحسابك تلقائياً بعد تأكيد الشراء من إدارة المكتبة.
      </p>
    </>
  )}
</div>

              </div>
            </section>
          </div>
        )}

        <Suspense fallback={null}>
          {libraryShareBookId !== null && (
            <ShareQrModal
              open
              bookId={libraryShareBookId}
              onClose={() => setLibraryShareBookId(null)}
            />
          )}
          {alertBook && (
            <ReleaseAlertModal
              book={alertBook}
              user={user}
              defaultEmail={user?.email}
              isWishlisted={wishlistIds.includes(alertBook.id)}
              isSubscribed={subscribedBookIds.includes(alertBook.id)}
              onSignIn={handleSignIn}
              onToggleWishlist={handleToggleWishlist}
              onSubscribed={handleSubscribedToRelease}
              onUnsubscribed={handleUnsubscribedFromRelease}
              onClose={() => setAlertBook(null)}
            />
          )}
          {privacyOpen && (
            <PrivacyModal
              open
              isSignedIn={Boolean(user && cloudReady)}
              userEmail={user?.email}
              firstCategorySlug={firstCategorySlug}
              onOpenAuthor={handleOpenAuthor}
              onOpenCategory={handleOpenCategory}
              onClose={() => setPrivacyOpen(false)}
              onDeleteAllData={handleDeleteAllData}
            />
          )}
        </Suspense>
        <Toaster
          position="bottom-center"
          dir="rtl"
          offset="24px"
          toastOptions={{
            className: 'luxury-toast',
          }}
        />
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
    <div
      ref={rootContainerRef}
      dir="rtl"
      data-reader-protected="true"
      onMouseMove={isFullscreen ? wakeFullscreenChrome : undefined}
      onTouchStart={isFullscreen ? wakeFullscreenChrome : undefined}
      className={`fixed inset-0 flex w-full overflow-hidden bg-[var(--canvas)] text-[var(--ink)] ${
        useSideRails ? 'flex-row px-[var(--safe-x)]' : 'flex-col'
      }`}
    >
      {/* Screen reader live announcement on page change */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {pageAnnouncement}
      </div>

      {/* Offline / online indicator for PWA offline reading */}
      <OfflineIndicator />

      {/* Quiet return card for returning readers */}
      <ResumeReadingBanner
        visible={resumeBannerOpen && !isFullscreen}
        pageNumber={currentPage}
        hasSideRails={useSideRails}
        onContinue={() => setResumeBannerOpen(false)}
        onStartFromCover={() => {
          setResumeBannerOpen(false);
          handleJumpToPage(1);
        }}
        onDismiss={() => setResumeBannerOpen(false)}
      />

      {/* Whisper-thin top progress hairline for spread mode */}
      <AnimatePresence initial={false}>
        {useSideRails && !chromeHidden && (
          <motion.div
            key="spread-hairline-shell"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
          >
            <SpreadTopProgressHairline currentPage={currentPage} totalPages={activeTotalPages} />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Admin Draft Preview Banner */}
      {previewBook && (
        <div
          dir="rtl"
          className="fixed bottom-4 left-1/2 z-[60] flex -translate-x-1/2 items-center gap-3 rounded-full border border-[var(--accent)]/40 bg-[var(--surface-solid)] px-4 py-2 text-xs font-semibold text-[var(--ink)] shadow-xl"
        >
          <span>وضع معاينة الإدارة — {previewBook.title}</span>
          <button
            type="button"
            onClick={handleBackToLibrary}
            className="rounded-full bg-[var(--accent)] px-3 py-1 text-[11px] text-white"
          >
            العودة للوحة الإدارة
          </button>
        </div>
      )}

      {/* Right vertical rail in spread mode (RTL start edge) OR TopBar in single/mobile mode */}
      {useSideRails ? (
        <AnimatePresence initial={false}>
          {!chromeHidden && (
            <motion.div
              key="right-rail-shell"
              initial={{ opacity: 0, x: 24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 24 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="relative z-40 h-full shrink-0"
            >
              <RightSpreadRail
                user={user}
                authLoading={authLoading}
                bookmarkCount={bookmarks.length}
                activeOverlay={activeOverlay}
                onOpenToc={() => setTocOpen(true)}
                onOpenThumbnails={() => setThumbnailsOpen(true)}
                onOpenBookmarks={() => setBookmarksOpen(true)}
                onOpenInfo={() => setInfoOpen(true)}
                onSignIn={handleSignIn}
                onSignOut={handleSignOut}
                onGoHome={() => handleJumpToPage(1)}
                onBackToLibrary={handleBackToLibrary}
              />
            </motion.div>
          )}
        </AnimatePresence>
      ) : (
        <AnimatePresence initial={false}>
          {!isFullscreen && !chromeHidden && (
            <motion.div
              key="topbar-shell"
              initial={{ opacity: 0, y: -16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -16 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="relative z-40 shrink-0"
            >
              <TopBar
                bookId={activeBookId}
                user={user}
                authLoading={authLoading}
                bookmarkCount={bookmarks.length}
                activeOverlay={activeOverlay}
                onOpenToc={() => setTocOpen(true)}
                onOpenThumbnails={() => setThumbnailsOpen(true)}
                onOpenBookmarks={() => setBookmarksOpen(true)}
                onOpenInfo={() => setInfoOpen(true)}
                onOpenShare={() => setShareOpen(true)}
                isSpread={isSpread}
                canDownloadPdf={!user || (purchaseAccessReady && customerAllowDownload && !customerSuspended)}
                onToggleViewMode={handleToggleViewMode}
                onSignIn={handleSignIn}
                onSignOut={handleSignOut}
                onGoHome={() => handleJumpToPage(1)}
                onBackToLibrary={handleBackToLibrary}
              />
            </motion.div>
          )}
        </AnimatePresence>
      )}

      <main className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
        <div
          aria-hidden={isScreenShielded}
          className={`flex h-full min-h-0 w-full flex-1 ${
            isScreenShielded ? 'pointer-events-none invisible opacity-0' : ''
          }`}
        >
          <Suspense
            fallback={
              <div className="flex flex-1 items-center justify-center text-sm text-[var(--ink-muted)]">
                جارٍ فتح الكتاب...
              </div>
            }
          >
            <FlipBook
              book={activeBook}
              currentPage={currentPage}
              isSpread={isSpread}
              isFullscreen={isFullscreen}
              showChrome={fsChromeVisible}
              zoom={zoom}
              bookmarkedPages={bookmarkedPages}
              hideSideArrows={useSideRails}
              showWatermark={Boolean(prefs.watermarkEnabled || activeBook?.isPaid)}
              watermarkText={
                activeBook?.isPaid
                  ? user?.email || 'إصدار مدفوع'
                  : undefined
              }
              onPageChange={setCurrentPage}
              onFlipSound={handleFlipSound}
              onToggleZoom={() => setZoom((z) => (z > 1 ? 1 : 1.75))}
              onZoomChange={setZoom}
              onToggleChrome={
                !isFullscreen || fsWithRails ? () => setChromeHidden((v) => !v) : undefined
              }
              onEnterFullscreenWithRails={
                isSpread && isLandscape && isCompactHeight && !isFullscreen && !isStandalonePwa
                  ? handleEnterFullscreenWithRails
                  : undefined
              }
              onAccessDenied={handleReaderAccessDenied}
            />
          </Suspense>
        </div>

        {/* Instant privacy shield overlay when focus is lost, tab is hidden, or screenshot shortcut is triggered */}
        {isScreenShielded && (
          <div
            role="status"
            aria-live="polite"
            className="absolute inset-0 z-[55] flex flex-col items-center justify-center gap-4 bg-[var(--canvas)] px-6 text-center select-none"
          >
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--accent)]/30 bg-[var(--accent-soft)] text-[var(--accent)]">
              <ShieldCheck className="h-7 w-7" strokeWidth={1.9} />
            </div>
            <div className="space-y-1.5">
              <h2 className="font-display text-lg font-bold text-[var(--ink)]">
                صفحات الكتاب محمية
              </h2>
              <p className="max-w-sm text-xs leading-relaxed text-[var(--ink-muted)]">
                تم إخفاء الصفحات تلقائياً لحماية حقوق النشر عند مغادرة النافذة أو محاولة تصوير الشاشة.
              </p>
            </div>
            <button
              type="button"
              onClick={dismissShield}
              className="admin-btn-primary h-9 px-5"
            >
              العودة للقراءة
            </button>
          </div>
        )}

        {/* Ultra-minimal floating Exit Fullscreen button (appears ONLY on hover/tap in pure fullscreen without rails!) */}
        <AnimatePresence>
          {isFullscreen && !fsWithRails && fsChromeVisible && (
            <motion.button
              type="button"
              initial={{ opacity: 0, y: -10, scale: 0.96 }}
              animate={{ opacity: 0.96, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8, scale: 0.96 }}
              transition={{ type: 'spring', stiffness: 380, damping: 28 }}
              onClick={handleToggleFullscreen}
              aria-label="إنهاء وضع ملء الشاشة"
              title="إنهاء ملء الشاشة (Esc أو F)"
              className="glass-dock fixed top-4 left-4 z-50 flex h-10 items-center gap-2 rounded-full px-4 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
            >
              <Minimize2 className="h-3.5 w-3.5" strokeWidth={2.2} />
              إنهاء ملء الشاشة
            </motion.button>
          )}
        </AnimatePresence>

        {/* Quiet luxury Sonner toast host (hidden completely in pure fullscreen mode) */}
        {!isFullscreen && (
          <Toaster
            position="bottom-center"
            dir="rtl"
            offset={useSideRails ? '22px' : '98px'}
            toastOptions={{
              className: 'luxury-toast',
            }}
          />
        )}
      </main>

      {/* Left vertical rail in spread mode (RTL end edge) OR BottomControlBar in single/mobile mode */}
      {useSideRails ? (
        <AnimatePresence initial={false}>
          {!chromeHidden && (
            <motion.div
              key="left-rail-shell"
              initial={{ opacity: 0, x: -24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -24 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="relative z-40 h-full shrink-0"
            >
              <LeftSpreadRail
                book={activeBook}
                currentPage={currentPage}
                isSpread={isSpread}
                soundEnabled={prefs.soundEnabled}
                theme={prefs.theme}
                zoom={zoom}
                isBookmarked={isCurrentBookmarked}
                saveStatusLabel={saveStatus}
                onPrev={() => requestFlip('prev')}
                onNext={() => requestFlip('next')}
                onJumpToPage={handleJumpToPage}
                onToggleViewMode={handleToggleViewMode}
                onToggleSound={handleToggleSound}
                onToggleTheme={handleToggleTheme}
                onToggleBookmark={handleQuickToggleBookmark}
                onOpenShare={() => setShareOpen(true)}
                onZoomIn={() => setZoom((z) => Math.min(2.5, Math.round((z + 0.25) * 100) / 100))}
                onZoomOut={() => setZoom((z) => Math.max(1, Math.round((z - 0.25) * 100) / 100))}
                onResetZoom={() => setZoom(1)}
                onToggleFullscreen={handleToggleFullscreen}
              />
            </motion.div>
          )}
        </AnimatePresence>
      ) : (
        <AnimatePresence initial={false}>
          {!isFullscreen && !chromeHidden && (
            <motion.div
              key="bottombar-shell"
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 16 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="relative z-40 shrink-0"
            >
              <BottomControlBar
                book={activeBook}
                currentPage={currentPage}
                isSpread={isSpread}
                soundEnabled={prefs.soundEnabled}
                theme={prefs.theme}
                zoom={zoom}
                isBookmarked={isCurrentBookmarked}
                saveStatusLabel={saveStatus}
                onPrev={() => requestFlip('prev')}
                onNext={() => requestFlip('next')}
                onJumpToPage={handleJumpToPage}
                onToggleViewMode={handleToggleViewMode}
                onToggleSound={handleToggleSound}
                onToggleTheme={handleToggleTheme}
                onToggleBookmark={handleQuickToggleBookmark}
                onOpenShare={() => setShareOpen(true)}
                onZoomIn={() => setZoom((z) => Math.min(2.5, Math.round((z + 0.25) * 100) / 100))}
                onZoomOut={() => setZoom((z) => Math.max(1, Math.round((z - 0.25) * 100) / 100))}
                onResetZoom={() => setZoom(1)}
                onToggleFullscreen={handleToggleFullscreen}
              />
            </motion.div>
          )}
        </AnimatePresence>
      )}

      <Suspense fallback={null}>
        {tocOpen && (
          <TableOfContentsDrawer
            open
            bookId={activeBookId}
            currentPage={currentPage}
            theme={prefs.theme}
            nightDim={nightDim}
            onNightDimChange={handleNightDimChange}
            onClose={() => setTocOpen(false)}
            onSelectPage={handleJumpToPage}
          />
        )}

        {bookmarksOpen && (
          <BookmarksDrawer
            open
            bookId={activeBookId}
            currentPage={currentPage}
            isSpread={isSpread}
            bookmarks={bookmarks}
            isSignedIn={Boolean(user && cloudReady)}
            onClose={() => setBookmarksOpen(false)}
            onSelectPage={handleJumpToPage}
            onSaveBookmark={handleSaveBookmark}
            onDeleteBookmark={handleDeleteBookmark}
            onSignIn={handleSignIn}
          />
        )}

        {thumbnailsOpen && (
          <ThumbnailsModal
            open
            bookId={activeBookId}
            book={activeBook}
            currentPage={currentPage}
            bookmarkedPages={bookmarkedPages}
            isScreenShielded={isScreenShielded}
            onClose={() => setThumbnailsOpen(false)}
            onSelectPage={handleJumpToPage}
          />
        )}

        {infoOpen && (
          <BookInfoModal
            open
            bookId={activeBookId}
            authorProfile={activeAuthorProfile}
            watermarkEnabled={Boolean(prefs.watermarkEnabled)}
            offlineBlocked={Boolean(activeBook?.isPaid && isBookLockedForCurrentUser(activeBook))}
            isPaidUnlocked={Boolean(activeBook?.isPaid && !isBookLockedForCurrentUser(activeBook))}
            canDownloadPdf={!user || (purchaseAccessReady && customerAllowDownload && !customerSuspended)}
            downloadRestrictedByAdmin={Boolean(user && purchaseAccessReady && (!customerAllowDownload || customerSuspended))}
            onToggleWatermark={handleToggleWatermark}
            onOpenCertificate={() => setCertificateOpen(true)}
            onOpenPrivacy={() => setPrivacyOpen(true)}
            onClose={() => setInfoOpen(false)}
            onOpenShare={() => setShareOpen(true)}
          />
        )}

        {shareOpen && (
          <ShareQrModal
            open
            onClose={() => setShareOpen(false)}
            bookId={activeBookId}
          />
        )}

        {certificateOpen && (
          <CompletionCertificateModal
            open
            bookId={activeBookId}
            defaultReaderName={user?.displayName}
            onClose={() => setCertificateOpen(false)}
          />
        )}

        {privacyOpen && (
          <PrivacyModal
            open
            isSignedIn={Boolean(user && cloudReady)}
            userEmail={user?.email}
            firstCategorySlug={firstCategorySlug}
            onOpenAuthor={handleOpenAuthor}
            onOpenCategory={handleOpenCategory}
            onClose={() => setPrivacyOpen(false)}
            onDeleteAllData={handleDeleteAllData}
          />
        )}
      </Suspense>
    </div>
    <div dir="rtl" className="print-protection-notice">
      <p className="font-display text-xl font-bold">صفحات الكتاب محمية</p>
      <p className="max-w-md text-sm">
        لا يُسمح بطباعة أو حفظ صفحات «مكتبة الأثر» بصيغة PDF حفاظاً على حقوق النشر.
      </p>
    </div>
    </MotionConfig>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ReaderApp />
    </ErrorBoundary>
  );
}
