import { lazy, Suspense, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { Toaster, toast as sonnerToast } from 'sonner';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { Minimize2 } from 'lucide-react';
import {
  auth,
  signInWithGoogle,
  signOutReader,
  ensureAndLoadReaderProfile,
  saveCloudProgress,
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
  syncUrlToAdmin,
  syncUrlToBook,
  syncUrlToLibrary,
} from './lib/routing';
import { fetchMyAdminRole, listPublicCatalogBooks } from './lib/cmsService';
import { pageFlipAudio } from './lib/pageFlipAudio';
import {
  getBookChapterForPage,
  getBookPrintedPageLabel,
  getBookTotalPages,
} from './lib/bookPagination';
import type { BookmarkItem, LibraryBookEntry, ReaderPreferences, ThemeMode } from './types';
import { ErrorBoundary } from './components/ErrorBoundary';
import { TopBar } from './components/TopBar';
import { BottomControlBar } from './components/BottomControlBar';
import {
  RightSpreadRail,
  LeftSpreadRail,
  SpreadTopProgressHairline,
} from './components/SpreadSideRails';
import { TableOfContentsDrawer } from './components/TableOfContentsDrawer';
import { BookmarksDrawer } from './components/BookmarksDrawer';
import { ThumbnailsModal } from './components/ThumbnailsModal';
import { BookInfoModal } from './components/BookInfoModal';
import { ShareQrModal } from './components/ShareQrModal';
import { OfflineIndicator } from './components/OfflineIndicator';
import { ResumeReadingBanner } from './components/ResumeReadingBanner';
import { LibraryView } from './components/LibraryView';
import { PrivacyModal } from './components/PrivacyModal';
import { ReleaseAlertModal } from './components/ReleaseAlertModal';
import { CompletionCertificateModal } from './components/CompletionCertificateModal';

// Code-split the heavy 3D FlipBook engine and standalone /admin dashboard
const FlipBook = lazy(() =>
  import('./components/FlipBook').then((m) => ({ default: m.FlipBook }))
);
const AdminDashboard = lazy(() =>
  import('./components/admin/AdminDashboard').then((m) => ({ default: m.AdminDashboard }))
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
  const [catalogBooks, setCatalogBooks] = useState<LibraryBookEntry[]>(() => LIBRARY_BOOKS);
  const [previewBook, setPreviewBook] = useState<LibraryBookEntry | null>(null);
  const [isAdminUser, setIsAdminUser] = useState<boolean>(false);
  const [activeBookId, setActiveBookId] = useState<string | null>(initialBookIdRef.current);
  const [lastBookId, setLastBookId] = useState<string>(() => loadLastOpenedBookId());
  const [currentPage, setCurrentPage] = useState<number>(() =>
    loadLocalPage(initialBookIdRef.current ?? DEFAULT_BOOK_ID)
  );
  const [prefs, setPrefs] = useState<ReaderPreferences>(() => loadLocalPrefs());
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>(() =>
    loadLocalBookmarks(DEFAULT_BOOK_ID)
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
  const [authLoading, setAuthLoading] = useState(true);
  const [cloudReady, setCloudReady] = useState(false);
  const [saveStatus, setSaveStatus] = useState<string | null>(null);

  const fsHideTimerRef = useRef<number | null>(null);
  const saveDebounceRef = useRef<number | null>(null);
  const saveStatusTimerRef = useRef<number | null>(null);
  const authSessionSeqRef = useRef<number>(0);
  const initialPageRef = useRef<number>(currentPage);
  const lastSavedCloudPageRef = useRef<number>(currentPage);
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

  const activeTotalPages = useMemo(() => getBookTotalPages(activeBook), [activeBook]);

  const refreshPublicCatalog = useCallback(async () => {
    const cloudEntries = await listPublicCatalogBooks();
    const merged = mergeCatalogBooks(cloudEntries);
    setRuntimeCatalogBooks(merged);
    setCatalogBooks(merged);
    // If opened via ?book=<cloudId>, resolve it once catalog finishes loading
    const rawUrlBook = !isAdminRoute() ? getRawBookIdFromUrl() : null;
    if (rawUrlBook) {
      const matched = getBookById(rawUrlBook, merged);
      if (matched && matched.status === 'available') {
        setActiveBookId((prev) => prev ?? matched.id);
      }
    }
  }, []);

  useEffect(() => {
    void refreshPublicCatalog();
  }, [refreshPublicCatalog]);

  useEffect(() => {
    let active = true;
    if (!user) {
      setIsAdminUser(false);
      return;
    }
    void fetchMyAdminRole(user).then((r) => {
      if (active) setIsAdminUser(Boolean(r));
    });
    return () => {
      active = false;
    };
  }, [user]);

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

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', prefs.theme === 'dark');
    root.style.setProperty('--night-page-dim', String(nightDim));
    if (activeBook && !adminView) {
      applyBookThemePalette(activeBook.palette, prefs.theme);
    } else {
      applyBookThemePalette(LIBRARY_HOME_PALETTE, prefs.theme);
    }
  }, [prefs.theme, nightDim, activeBook, adminView]);

  // Keep browser back/forward navigation synced between Library, Book, and /admin
  useEffect(() => {
    const onPopState = () => {
      if (isAdminRoute()) {
        setAdminView(true);
        setActiveBookId(null);
      } else {
        setAdminView(false);
        const raw = getRawBookIdFromUrl();
        const matched = raw ? getBookById(raw, catalogBooks) : null;
        setActiveBookId(matched && matched.status === 'available' ? matched.id : null);
      }
    };
    window.addEventListener('popstate', onPopState);
    window.addEventListener('hashchange', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('hashchange', onPopState);
    };
  }, [catalogBooks]);

  const handleOpenAdmin = useCallback(() => {
    registerPreviewBook(null);
    setPreviewBook(null);
    setActiveBookId(null);
    setAdminView(true);
    syncUrlToAdmin();
  }, []);

  const handleExitAdmin = useCallback(() => {
    registerPreviewBook(null);
    setPreviewBook(null);
    setAdminView(false);
    setActiveBookId(null);
    syncUrlToLibrary();
  }, []);

  const handlePreviewBookFromAdmin = useCallback((entry: LibraryBookEntry) => {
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
      registerPreviewBook(null);
      setPreviewBook(null);
      setAdminView(false);
      const bookLocalPage = loadLocalPage(target.id, getBookTotalPages(target));
      const bookLocalBookmarks = loadLocalBookmarks(target.id);
      setActiveBookId(target.id);
      setLastBookId(target.id);
      setCurrentPage(bookLocalPage);
      setBookmarks(bookLocalBookmarks);
      saveLastOpenedBookId(target.id);
      syncUrlToBook(target.id);
      setZoom(1);
      setTocOpen(false);
      setBookmarksOpen(false);
      setThumbnailsOpen(false);
      setInfoOpen(false);
      setShareOpen(false);
      setCertificateOpen(false);
      setResumeBannerOpen(false);
    },
    [catalogBooks]
  );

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

  // Firebase Auth listener & initial cloud hydration (with race-condition guard)
  useEffect(() => {
    let mounted = true;
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      const seq = ++authSessionSeqRef.current;
      if (!mounted) return;
      setUser(nextUser);
      setAuthLoading(false);
      if (!nextUser) {
        setCloudReady(false);
        return;
      }
      if (!nextUser.emailVerified) {
        setCloudReady(false);
        showToast('يرجى توثيق بريد حساب Google لتفعيل المزامنة السحابية');
        return;
      }
      try {
        const localPage = loadLocalPage(DEFAULT_BOOK_ID);
        const localPrefs = loadLocalPrefs();
        const profile = await ensureAndLoadReaderProfile(nextUser, localPage, localPrefs);
        if (!mounted || seq !== authSessionSeqRef.current) return;

        const cloudMarks = await loadCloudBookmarks(nextUser);
        if (!mounted || seq !== authSessionSeqRef.current) return;

        const cloudWishlist = await loadCloudWishlist(nextUser).catch(() => []);
        if (!mounted || seq !== authSessionSeqRef.current) return;

        // Preserve local reading progress if cloud profile is still at cover (page 1)
        const resolvedPage =
          profile.currentPage === 1 && localPage > 1 ? localPage : profile.currentPage;

        lastSavedCloudPageRef.current = profile.currentPage;
        setCurrentPage(resolvedPage);
        saveLocalPage(resolvedPage, DEFAULT_BOOK_ID);
        setPrefs((prev) => ({
          ...profile.prefs,
          watermarkEnabled: prev.watermarkEnabled,
        }));
        saveLocalPrefs({
          ...profile.prefs,
          watermarkEnabled: localPrefs.watermarkEnabled,
        });
        setBookmarks(cloudMarks);
        saveLocalBookmarks(cloudMarks, DEFAULT_BOOK_ID);
        if (cloudWishlist.length > 0) {
          setWishlistIds((prev) => {
            const merged = Array.from(new Set([...prev, ...cloudWishlist]));
            saveLocalWishlist(merged);
            return merged;
          });
        }
        setCloudReady(true);

        if (resolvedPage > 1) {
          showToast(`تمت مزامنة موقع قراءتك (صفحة ${resolvedPage})`);
        } else {
          showToast('تم تسجيل الدخول وتفعيل المزامنة السحابية');
        }
      } catch {
        if (!mounted || seq !== authSessionSeqRef.current) return;
        setCloudReady(false);
        showToast('تعذرت مزامنة البيانات السحابية مؤقتاً');
      }
    });
    return () => {
      mounted = false;
      authSessionSeqRef.current += 1;
      unsub();
    };
  }, [showToast]);

  // Persist current page locally + debounced Firestore write (>= 1.2s)
  useEffect(() => {
    const bookKey = activeBookId ?? DEFAULT_BOOK_ID;
    saveLocalPage(currentPage, bookKey);

    if (!user || !cloudReady) return;
    if (currentPage === lastSavedCloudPageRef.current) return;

    setSaveStatus('جارٍ الحفظ...');
    if (saveDebounceRef.current !== null) {
      window.clearTimeout(saveDebounceRef.current);
    }
    saveDebounceRef.current = window.setTimeout(async () => {
      try {
        await saveCloudProgress(user, currentPage);
        void saveCloudBookProgress(
          user,
          bookKey,
          currentPage,
          currentPage >= Math.max(1, activeTotalPages - 3)
        ).catch(() => {});
        lastSavedCloudPageRef.current = currentPage;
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
    }, 1200);

    return () => {
      if (saveDebounceRef.current !== null) {
        window.clearTimeout(saveDebounceRef.current);
      }
      if (saveStatusTimerRef.current !== null) {
        window.clearTimeout(saveStatusTimerRef.current);
      }
    };
  }, [currentPage, user, cloudReady, activeBookId, activeTotalPages]);

  const updatePrefs = useCallback(
    (patch: Partial<ReaderPreferences>) => {
      setPrefs((prev) => {
        const next = { ...prev, ...patch };
        saveLocalPrefs(next);
        if (user && cloudReady) {
          void saveCloudPreferences(user, next).catch(() => {});
        }
        return next;
      });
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
      saveLocalBookmarks(nextList);
      showToast(existing ? 'تم تحديث الإشارة المرجعية' : `تم حفظ إشارة على صفحة ${pageNumber}`);

      if (user && cloudReady) {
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
            saveLocalBookmarks(synced);
            return synced;
          });
        } catch {
          showToast('تم الحفظ محلياً فقط، تعذرت المزامنة السحابية');
        }
      }
    },
    [bookmarks, user, cloudReady, showToast]
  );

  const handleDeleteBookmark = useCallback(
    async (pageNumber: number) => {
      const nextList = bookmarks.filter((b) => b.pageNumber !== pageNumber);
      setBookmarks(nextList);
      saveLocalBookmarks(nextList);
      showToast('تمت إزالة الإشارة المرجعية');

      if (user && cloudReady) {
        try {
          await deleteCloudBookmark(user, pageNumber);
        } catch {
          showToast('تعذر حذف الإشارة من السحابة');
        }
      }
    },
    [bookmarks, user, cloudReady, showToast]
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
          void toggleCloudWishlist(user, bookId, !exists).catch(() => {});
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
    try {
      await signInWithGoogle();
    } catch (error) {
      const code = (error as { code?: string } | null)?.code ?? '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return;
      }
      if (code === 'auth/popup-blocked') {
        showToast('المتصفح منع نافذة تسجيل الدخول. يرجى السماح بالنوافذ المنبثقة.');
        return;
      }
      if (code === 'auth/network-request-failed') {
        showToast('تعذر الاتصال بالإنترنت أثناء تسجيل الدخول.');
        return;
      }
      if (code === 'auth/unauthorized-domain') {
        showToast('هذا النطاق غير مضاف بعد ضمن النطاقات المسموح بها لتسجيل الدخول.');
        return;
      }
      showToast('تعذر إتمام تسجيل الدخول بحساب Google');
    }
  }, [showToast]);

  const handleSignOut = useCallback(async () => {
    try {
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
        <Suspense
          fallback={
            <div
              dir="rtl"
              className="flex min-h-screen items-center justify-center bg-[var(--canvas)] text-sm text-[var(--ink-muted)]"
            >
              جارٍ تحميل لوحة الإدارة...
            </div>
          }
        >
          <AdminDashboard
            user={user}
            authReady={!authLoading}
            theme={prefs.theme}
            onToggleTheme={handleToggleTheme}
            onSignIn={handleSignIn}
            onSignOut={handleSignOut}
            onExitToLibrary={handleExitAdmin}
            onPreviewBook={handlePreviewBookFromAdmin}
            onCatalogChanged={() => {
              void refreshPublicCatalog();
            }}
          />
        </Suspense>
      </MotionConfig>
    );
  }

  if (!activeBookId) {
    return (
      <MotionConfig reducedMotion="user">
        <LibraryView
          books={catalogBooks}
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
          onToggleWishlist={handleToggleWishlist}
          onOpenReleaseAlert={(book) => setAlertBook(book)}
          onOpenPrivacy={() => setPrivacyOpen(true)}
          onOpenBook={handleOpenBook}
          onShareBook={(bookId) => setLibraryShareBookId(bookId)}
          onToggleTheme={handleToggleTheme}
          onSignIn={handleSignIn}
          onSignOut={handleSignOut}
          onOpenAdmin={handleOpenAdmin}
        />
        <ShareQrModal
          open={libraryShareBookId !== null}
          bookId={libraryShareBookId ?? DEFAULT_BOOK_ID}
          onClose={() => setLibraryShareBookId(null)}
        />
        <ReleaseAlertModal
          book={alertBook}
          user={user}
          defaultEmail={user?.email}
          isWishlisted={Boolean(alertBook && wishlistIds.includes(alertBook.id))}
          isSubscribed={Boolean(alertBook && subscribedBookIds.includes(alertBook.id))}
          onSignIn={handleSignIn}
          onToggleWishlist={handleToggleWishlist}
          onSubscribed={handleSubscribedToRelease}
          onUnsubscribed={handleUnsubscribedFromRelease}
          onClose={() => setAlertBook(null)}
        />
        <PrivacyModal
          open={privacyOpen}
          isSignedIn={Boolean(user && cloudReady)}
          userEmail={user?.email}
          onClose={() => setPrivacyOpen(false)}
          onDeleteAllData={handleDeleteAllData}
        />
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
            showWatermark={Boolean(prefs.watermarkEnabled)}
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
          />
        </Suspense>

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

      <TableOfContentsDrawer
        open={tocOpen}
        bookId={activeBookId}
        currentPage={currentPage}
        theme={prefs.theme}
        nightDim={nightDim}
        onNightDimChange={handleNightDimChange}
        onClose={() => setTocOpen(false)}
        onSelectPage={handleJumpToPage}
      />

      <BookmarksDrawer
        open={bookmarksOpen}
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

      <ThumbnailsModal
        open={thumbnailsOpen}
        bookId={activeBookId}
        currentPage={currentPage}
        bookmarkedPages={bookmarkedPages}
        onClose={() => setThumbnailsOpen(false)}
        onSelectPage={handleJumpToPage}
      />

      <BookInfoModal
        open={infoOpen}
        bookId={activeBookId}
        watermarkEnabled={Boolean(prefs.watermarkEnabled)}
        onToggleWatermark={handleToggleWatermark}
        onOpenCertificate={() => setCertificateOpen(true)}
        onOpenPrivacy={() => setPrivacyOpen(true)}
        onClose={() => setInfoOpen(false)}
        onOpenShare={() => setShareOpen(true)}
      />

      <ShareQrModal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        bookId={activeBookId}
      />

      <CompletionCertificateModal
        open={certificateOpen}
        bookId={activeBookId}
        defaultReaderName={user?.displayName}
        onClose={() => setCertificateOpen(false)}
      />

      <PrivacyModal
        open={privacyOpen}
        isSignedIn={Boolean(user && cloudReady)}
        userEmail={user?.email}
        onClose={() => setPrivacyOpen(false)}
        onDeleteAllData={handleDeleteAllData}
      />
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
