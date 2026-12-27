import { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Archive,
  ArrowRight,
  BarChart3,
  Bell,
  BookOpen,
  Clock,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  FolderOpen,
  Grid,
  History,
  Info,
  LayoutDashboard,
  Mail,
  List,
  LogOut,
  Menu,
  Moon,
  MoreHorizontal,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  Sparkles,
  Star,
  Sun,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type {
  AdminInviteRecord,
  AdminRoleRecord,
  AnalyticsEventRecord,
  AuditLogRecord,
  CmsAuthorRecord,
  CmsBookRecord,
  CmsBookStatus,
  CmsCategoryRecord,
  LibraryBookEntry,
  OwnershipConfigRecord,
  OwnershipTransferRecord,
  ReleaseAlertRecord,
  ReleaseSubscriptionRecord,
  ThemeMode,
} from '../../types';
import { aggregateAnalytics, AUDIT_ACTION_LABELS_AR } from '../../lib/adminAnalytics';
import {
  acceptAdminInvite,
  acceptOwnershipTransfer,
  cancelOwnershipTransfer,
  canEditContent,
  canManageAdminActions,
  canManageUsersSection,
  canPublishContent,
  DEFAULT_FEATURED_LIMIT,
  deleteCatalogBookAndFiles,
  fetchMyAdminAccess,
  getLibraryDisplayConfig,
  listAdminInvites,
  listAdminRoles,
  listAllCatalogBooks,
  listAllReleaseAlerts,
  listAnalyticsEvents,
  listAuditLogs,
  listAuthors,
  listBookChapters,
  listBookPages,
  listCategories,
  listReleaseSubscriptions,
  ROLE_LABELS_AR,
  saveCatalogBook,
  saveLibraryDisplayConfig,
  STATUS_LABELS_AR,
  updateCatalogBookFeatured,
  updateCatalogBookStatus,
  type AdminActor,
  type ResolvedAdminAccess,
} from '../../lib/cmsService';
import { convertCmsBookToLibraryEntry, LIBRARY_BRAND, LIBRARY_BOOKS } from '../../data/library';
import { AdminBookEditor, createEmptyBook } from './AdminBookEditor';
import { AdminDeleteBookModal } from './AdminDeleteBookModal';
import { AdminUsersPanel } from './AdminUsersPanel';
import { AdminCategoriesPanel } from './AdminCategoriesPanel';
import { AdminAuthorsPanel } from './AdminAuthorsPanel';
import { AdminReleaseAlertsPanel } from './AdminReleaseAlertsPanel';
import { AdminAuditLogsPanel } from './AdminAuditLogsPanel';
import { AdminAnalyticsPanel } from './AdminAnalyticsPanel';
import { AdminGmailPanel } from './AdminGmailPanel';
import { AdminAboutPanel } from './AdminAboutPanel';
import { AdminCommandPalette } from './AdminCommandPalette';

type AdminSection =
  | 'overview'
  | 'books'
  | 'categories'
  | 'authors'
  | 'roles'
  | 'subscribers'
  | 'analytics'
  | 'logs'
  | 'gmail'
  | 'about';

interface AdminDashboardProps {
  user: User | null;
  authReady: boolean;
  authError?: string | null;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onExitToLibrary: () => void;
  onPreviewBook: (entry: LibraryBookEntry) => void;
  onCatalogChanged: () => void;
}

interface ToastState {
  message: string;
  kind: 'success' | 'error' | 'info';
}

export function AdminDashboard({
  user,
  authReady,
  theme,
  onToggleTheme,
  onSignIn,
  onSignOut,
  onExitToLibrary,
  onPreviewBook,
  onCatalogChanged,
}: AdminDashboardProps) {
  const [access, setAccess] = useState<ResolvedAdminAccess | null>(null);
  const [roleChecked, setRoleChecked] = useState(false);
  const [accessRefreshKey, setAccessRefreshKey] = useState(0);
  const [acceptingFlow, setAcceptingFlow] = useState(false);
  const [section, setSection] = useState<AdminSection>('overview');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [lastSyncedAtMs, setLastSyncedAtMs] = useState<number | null>(null);

  const [books, setBooks] = useState<CmsBookRecord[]>([]);
  const [categories, setCategories] = useState<CmsCategoryRecord[]>([]);
  const [authors, setAuthors] = useState<CmsAuthorRecord[]>([]);
  const [roles, setRoles] = useState<AdminRoleRecord[]>([]);
  const [invites, setInvites] = useState<AdminInviteRecord[]>([]);
  const [ownership, setOwnership] = useState<OwnershipConfigRecord | null>(null);
  const [pendingTransfer, setPendingTransfer] = useState<OwnershipTransferRecord | null>(null);
  const [releaseAlerts, setReleaseAlerts] = useState<ReleaseAlertRecord[]>([]);
  const [subscribers, setSubscribers] = useState<ReleaseSubscriptionRecord[]>([]);
  const [analyticsEvents, setAnalyticsEvents] = useState<AnalyticsEventRecord[]>([]);
  const [logs, setLogs] = useState<AuditLogRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [overviewDays, setOverviewDays] = useState<7 | 30 | 90>(30);
  const [sectionErrors, setSectionErrors] = useState<Partial<Record<string, string>>>({});

  const [editingBook, setEditingBook] = useState<CmsBookRecord | null | 'new'>(null);
  const [deleteTarget, setDeleteTarget] = useState<{
    book: CmsBookRecord;
    pageCount: number;
    chapterCount: number;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | CmsBookStatus>('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [sortBy, setSortBy] = useState<'order' | 'updated' | 'title'>('order');
  const [viewMode, setViewMode] = useState<'table' | 'grid'>('table');

  const [featuredLimit, setFeaturedLimit] = useState<number>(DEFAULT_FEATURED_LIMIT);
  const [savingDisplayCfg, setSavingDisplayCfg] = useState(false);
  const [importingBookId, setImportingBookId] = useState<string | null>(null);

  const [toast, setToast] = useState<ToastState | null>(null);

  const showToast = useCallback(
    (message: string, kind: 'success' | 'error' | 'info' = 'info') => {
      setToast({ message, kind });
      window.setTimeout(() => {
        setToast((prev) => (prev?.message === message ? null : prev));
      }, 4200);
    },
    []
  );

  const role = access?.role ?? null;

  const actor: AdminActor | null = useMemo(() => {
    if (!user || !access || !access.role) return null;

    return {
      uid: user.uid,
      email: user.email || '',
      role: access.role,
      canPublish: access.canPublish,
      isSoleOwner: access.isSoleOwner,
    };
  }, [user, access]);

  /*
   * التحقق من صلاحية الحساب.
   * تفاصيل الخطأ تسجل للمطور فقط ولا تعرض للمستخدم.
   */
  useEffect(() => {
    let active = true;

    if (!authReady) return;

    if (!user) {
      setAccess(null);
      setOwnership(null);
      setPendingTransfer(null);
      setRoleChecked(true);
      return;
    }

    setRoleChecked(false);

    void fetchMyAdminAccess(user)
      .then((res) => {
        if (!active) return;

        setAccess(res);
        setOwnership(res.ownership);
        setPendingTransfer(res.pendingTransfer);
        setRoleChecked(true);
      })
      .catch((error: unknown) => {
        console.error('[AdminDashboard] Failed to verify admin access:', error);

        if (!active) return;

        setAccess(null);
        setOwnership(null);
        setPendingTransfer(null);
        setRoleChecked(true);
      });

    return () => {
      active = false;
    };
  }, [authReady, user, accessRefreshKey]);

  const loadDashboardData = useCallback(async () => {
    if (!actor || !user) return;

    setLoading(true);

    const nextErrors: Partial<Record<string, string>> = {};

    const formatErr = (label: string): string =>
      `تعذر تحميل ${label}. يرجى المحاولة مرة أخرى.`;

    const logRejected = (sectionName: string, reason: unknown) => {
      console.error(`[AdminDashboard] Failed to load ${sectionName}:`, reason);
    };

    try {
      const [booksRes, catsRes, authorsRes, alertsRes, displayCfgRes] = await Promise.allSettled([
        listAllCatalogBooks(),
        listCategories(),
        listAuthors(),
        listAllReleaseAlerts(),
        getLibraryDisplayConfig(),
      ]);

      if (booksRes.status === 'fulfilled') {
        setBooks(booksRes.value);
      } else {
        logRejected('books', booksRes.reason);
        nextErrors.books = formatErr('قائمة الكتب');
      }

      if (catsRes.status === 'fulfilled') {
        setCategories(catsRes.value);
      } else {
        logRejected('categories', catsRes.reason);
        nextErrors.categories = formatErr('التصنيفات');
      }

      if (authorsRes.status === 'fulfilled') {
        setAuthors(authorsRes.value);
      } else {
        logRejected('authors', authorsRes.reason);
        nextErrors.authors = formatErr('المؤلفين');
      }

      if (alertsRes.status === 'fulfilled') {
        setReleaseAlerts(alertsRes.value);
      } else {
        logRejected('release alerts', alertsRes.reason);
        nextErrors.alerts = formatErr('تنبيهات الإصدار');
      }

      if (displayCfgRes.status === 'fulfilled') {
        setFeaturedLimit(displayCfgRes.value.featuredLimit);
      } else {
        logRejected('display config', displayCfgRes.reason);
      }

      if (canManageAdminActions(actor.role)) {
        const [subsRes, logsRes, analyticsRes] = await Promise.allSettled([
          listReleaseSubscriptions(),
          listAuditLogs(150),
          listAnalyticsEvents(90),
        ]);

        if (subsRes.status === 'fulfilled') {
          setSubscribers(subsRes.value);
        } else {
          logRejected('subscribers', subsRes.reason);
          nextErrors.subscribers = formatErr('قائمة المشتركين');
        }

        if (logsRes.status === 'fulfilled') {
          setLogs(logsRes.value);
        } else {
          logRejected('audit logs', logsRes.reason);
          nextErrors.logs = formatErr('سجل العمليات');
        }

        if (analyticsRes.status === 'fulfilled') {
          setAnalyticsEvents(analyticsRes.value);
        } else {
          logRejected('analytics', analyticsRes.reason);
          nextErrors.analytics = formatErr('سجل المشاهدات');
        }
      }

      if (canManageUsersSection(actor.role)) {
        const [rolesRes, invitesRes, freshAccessRes] = await Promise.allSettled([
          listAdminRoles(),
          listAdminInvites(),
          fetchMyAdminAccess(user),
        ]);

        if (rolesRes.status === 'fulfilled') {
          setRoles(rolesRes.value);
        } else {
          logRejected('admin roles', rolesRes.reason);
          nextErrors.roles = formatErr('الأدوار الإدارية');
        }

        if (invitesRes.status === 'fulfilled') {
          setInvites(invitesRes.value);
        } else {
          logRejected('admin invites', invitesRes.reason);
          nextErrors.invites = formatErr('الدعوات');
        }

        if (freshAccessRes.status === 'fulfilled' && freshAccessRes.value) {
          setOwnership(freshAccessRes.value.ownership);
          setPendingTransfer(freshAccessRes.value.pendingTransfer);
        } else if (freshAccessRes.status === 'rejected') {
          logRejected('refresh admin access', freshAccessRes.reason);
        }
      }

      setSectionErrors(nextErrors);
      setLastSyncedAtMs(Date.now());

      if (Object.keys(nextErrors).length > 0) {
        showToast('تعذر تحميل بعض أقسام لوحة التحكم. يرجى المحاولة مرة أخرى.', 'error');
      }
    } catch (error) {
      console.error('[AdminDashboard] Unexpected dashboard loading error:', error);
      showToast('حدث خطأ أثناء تحميل لوحة التحكم.', 'error');
    } finally {
      setLoading(false);
    }
  }, [actor, user, showToast]);

  useEffect(() => {
    if (actor) {
      void loadDashboardData();
    }
  }, [actor, loadDashboardData]);

  // Global Ctrl+K / Cmd+K shortcut for quick command palette navigation
  useEffect(() => {
    if (!actor) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [actor]);

  const handleExportBooksCsv = useCallback(
    (rows: CmsBookRecord[]) => {
      if (rows.length === 0) {
        showToast('لا توجد كتب لتصديرها في العرض الحالي.', 'info');
        return;
      }
      const escapeCsvCell = (val: string | number | boolean): string => {
        const raw = String(val ?? '');
        const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
        return `"${safe.replaceAll('"', '""')}"`;
      };
      const headers = [
        'المعرف',
        'العنوان',
        'المؤلف',
        'التصنيف',
        'الحالة',
        'مميز بالواجهة',
        'عدد الصفحات',
        'سنة النشر',
        'الترتيب',
      ];
      const lines = [
        headers.map(escapeCsvCell).join(','),
        ...rows.map((b) =>
          [
            b.id,
            b.title,
            b.author,
            b.category,
            STATUS_LABELS_AR[b.status],
            b.featuredOnHome ? 'نعم' : 'لا',
            b.totalPages || 0,
            b.year,
            b.sortOrder,
          ]
            .map(escapeCsvCell)
            .join(',')
        ),
      ];
      const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], {
        type: 'text/csv;charset=utf-8;',
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `al-athar-books-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      showToast(`تم تصدير ${rows.length} كتاب إلى ملف CSV.`, 'success');
    },
    [showToast]
  );

  const filteredBooks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    return books
      .filter((b) => {
        if (statusFilter !== 'all' && b.status !== statusFilter) return false;
        if (categoryFilter !== 'all' && b.category !== categoryFilter) return false;
        if (!q) return true;

        return (
          b.title.toLowerCase().includes(q) ||
          b.author.toLowerCase().includes(q) ||
          b.category.toLowerCase().includes(q) ||
          b.id.toLowerCase().includes(q) ||
          b.year.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (sortBy === 'title') return a.title.localeCompare(b.title, 'ar');
        if (sortBy === 'updated') return b.updatedAtMs - a.updatedAtMs;
        return a.sortOrder - b.sortOrder;
      });
  }, [books, searchQuery, statusFilter, categoryFilter, sortBy]);

  const unseededBuiltinBooks = useMemo(
    () => LIBRARY_BOOKS.filter((b) => !books.some((c) => c.id === b.id)),
    [books]
  );

  const featuredPublishedCount = useMemo(
    () => books.filter((b) => b.status === 'published' && b.featuredOnHome).length,
    [books]
  );

  const bookTitleById = useMemo(() => {
    const map = new Map<string, string>();
    for (const builtin of LIBRARY_BOOKS) {
      map.set(builtin.id, builtin.title);
    }
    for (const book of books) {
      map.set(book.id, book.title);
    }
    return map;
  }, [books]);

  const stats = useMemo(() => {
    const cmsTotal = books.length;
    const cmsPublished = books.filter((b) => b.status === 'published').length;
    const drafts = books.filter((b) => b.status === 'draft').length;
    const cmsComingSoon = books.filter((b) => b.status === 'coming-soon').length;
    const archived = books.filter((b) => b.status === 'archived').length;
    const cmsPages = books.reduce((sum, b) => sum + (b.totalPages || 0), 0);

    const builtinTotal = unseededBuiltinBooks.length;
    const builtinPublished = unseededBuiltinBooks.filter(
      (b) => b.status === 'available'
    ).length;
    const builtinComingSoon = unseededBuiltinBooks.filter(
      (b) => b.status === 'coming-soon'
    ).length;
    const builtinPages = unseededBuiltinBooks.reduce(
      (sum, b) => sum + (b.totalPages || 0),
      0
    );

    const liveTotal = cmsTotal + builtinTotal;
    const livePublished = cmsPublished + builtinPublished;
    const liveComingSoon = cmsComingSoon + builtinComingSoon;
    const totalPages = cmsPages + builtinPages;

    const uniqueSubscribers = new Set(
      subscribers.map((s) => s.ownerId || s.email.toLowerCase()).filter(Boolean)
    ).size;

    const pendingInvitesCount = invites.filter((inv) => inv.status === 'pending').length;
    const activeAlertsCount = releaseAlerts.filter((a) => a.status === 'published').length;

    return {
      cmsTotal,
      cmsPublished,
      cmsComingSoon,
      cmsPages,
      builtinTotal,
      builtinPublished,
      builtinComingSoon,
      builtinPages,
      liveTotal,
      livePublished,
      liveComingSoon,
      drafts,
      archived,
      totalPages,
      uniqueSubscribers,
      pendingInvitesCount,
      activeAlertsCount,
      featuredPublishedCount,
    };
  }, [books, unseededBuiltinBooks, subscribers, invites, releaseAlerts, featuredPublishedCount]);

  const overviewAnalytics = useMemo(
    () => aggregateAnalytics(analyticsEvents, overviewDays),
    [analyticsEvents, overviewDays]
  );

  const overviewMaxBar = useMemo(() => {
    const maxVal = overviewAnalytics.dailySeries.reduce(
      (acc, p) => Math.max(acc, p.bookViews + p.readStarts),
      0
    );

    return Math.max(1, maxVal);
  }, [overviewAnalytics.dailySeries]);

  const jumpToBooksWithStatus = useCallback((status: 'all' | CmsBookStatus) => {
    setStatusFilter(status);
    setSearchQuery('');
    setCategoryFilter('all');
    setSection('books');
  }, []);

  const buildSeedRecordFromBuiltin = (
    builtin: LibraryBookEntry,
    overrideStatus?: CmsBookStatus
  ): CmsBookRecord => {
    const themeKey: CmsBookRecord['themeKey'] =
      builtin.coverVisual?.motif === 'lapis-arch'
        ? 'lapis'
        : builtin.coverVisual?.motif === 'cedar-grid'
        ? 'cedar'
        : 'brass';

    const status: CmsBookStatus =
      overrideStatus ??
      (builtin.status === 'coming-soon' ? 'coming-soon' : 'published');

    const sortIndex = Math.max(
      1,
      builtin.sortOrder ?? (LIBRARY_BOOKS.findIndex((x) => x.id === builtin.id) + 1)
    );

    return {
      id: builtin.id,
      slug: builtin.slug,
      orderNumber: builtin.orderNumber || String(sortIndex).padStart(2, '0'),
      sortOrder: sortIndex,
      status,
      featuredOnHome: status === 'published' ? Boolean(builtin.featuredOnHome ?? sortIndex === 1) : false,
      offlineEnabled: status === 'published' ? Boolean(builtin.offlineEnabled ?? true) : false,
      showPdfDownload: builtin.showPdfDownload !== false,
      showShareQr: builtin.showShareQr !== false,
      title: builtin.title,
      subtitle: builtin.subtitle,
      author: builtin.author,
      publisher: 'مكتبة الأثر',
      category: builtin.category,
      keywords: builtin.id === LIBRARY_BOOKS[0].id ? ['سيرة', 'مذكرات', 'صحافة'] : [],
      summary: builtin.summary,
      year: builtin.year,
      edition: builtin.edition,
      city: builtin.city,
      language: 'ar',
      isbn: builtin.isbn || '',
      isbnBarcodeUrl: builtin.isbnBarcodeUrl || '',
      isbnBarcodeStoragePath: '',
      depositNumber: builtin.depositNumber || '',
      totalPages: builtin.totalPages || 0,
      printedPagesCount: builtin.printedPagesCount || 0,
      coverUrl: '',
      coverThumbUrl: builtin.coverThumbUrl || '',
      coverStoragePath: '',
      coverThumbStoragePath: '',
      pdfUrl: builtin.pdfDownloadUrl || '',
      pdfStoragePath: '',
      pdfFilename: builtin.pdfFilename || '',
      wordmarkDarkUrl: builtin.wordmarkDarkUrl || '',
      wordmarkLightUrl: builtin.wordmarkLightUrl || '',
      themeKey,
      customColor: builtin.customColor || '',
      scheduledPublishAt: '',
      createdBy: actor?.uid || '',
      createdAtMs: Date.now(),
      updatedAtMs: Date.now(),
    };
  };

  const handleSeedDefaultBook = async () => {
    if (!actor || !canEditContent(actor.role)) return;
    setEditingBook(buildSeedRecordFromBuiltin(LIBRARY_BOOKS[0], 'published'));
  };

  const handleEditBuiltinBook = (builtin: LibraryBookEntry) => {
    if (!actor || !canEditContent(actor.role)) return;
    setEditingBook(buildSeedRecordFromBuiltin(builtin));
  };

  const handlePublishBuiltinNow = async (builtin: LibraryBookEntry) => {
    if (!actor || !canPublishContent(actor.role, actor.canPublish)) return;
    setImportingBookId(builtin.id);
    try {
      const record = buildSeedRecordFromBuiltin(builtin, 'published');
      const saved = await saveCatalogBook(actor, record, true);
      setBooks((prev) => [...prev, saved]);
      onCatalogChanged();
      showToast(`تم إصدار «${saved.title}» ونشره في المكتبة العامة.`, 'success');
    } catch (error) {
      console.error('[AdminDashboard] Failed to publish builtin book:', error);
      showToast('تعذر إصدار الكتاب. يرجى المحاولة مرة أخرى.', 'error');
    } finally {
      setImportingBookId(null);
    }
  };

  const handleCreateUpcomingDraft = () => {
    if (!actor || !canEditContent(actor.role)) return;
    const draft = createEmptyBook(books.length + unseededBuiltinBooks.length + 1);
    setEditingBook({
      ...draft,
      status: 'coming-soon',
      edition: 'إصدار قادم',
      city: 'قريباً',
      category: 'إصدار قادم',
      offlineEnabled: false,
      featuredOnHome: false,
    });
  };

  const handleSaveFeaturedLimit = async (nextLimit: number) => {
    if (!actor || !canManageAdminActions(actor.role) || nextLimit === featuredLimit) return;
    setSavingDisplayCfg(true);
    try {
      const saved = await saveLibraryDisplayConfig(actor, nextLimit);
      setFeaturedLimit(saved.featuredLimit);
      onCatalogChanged();
      showToast(`تم تحديث عدد الكتب المميزة أعلى المكتبة إلى ${saved.featuredLimit}.`, 'success');
    } catch (error) {
      console.error('[AdminDashboard] Failed to save featured limit:', error);
      showToast('تعذر حفظ إعدادات التميّز. يرجى المحاولة مرة أخرى.', 'error');
    } finally {
      setSavingDisplayCfg(false);
    }
  };

  const handleToggleFeatured = async (book: CmsBookRecord) => {
    if (!actor || !canEditContent(actor.role)) return;
    const nextFeatured = !book.featuredOnHome;
    try {
      await updateCatalogBookFeatured(actor, book, nextFeatured);
      setBooks((prev) =>
        prev.map((b) => (b.id === book.id ? { ...b, featuredOnHome: nextFeatured } : b))
      );
      onCatalogChanged();
      showToast(
        nextFeatured
          ? `تمت إضافة «${book.title}» إلى الكتب المميزة.`
          : `تمت إزالة «${book.title}» من الكتب المميزة.`,
        'success'
      );
    } catch (error) {
      console.error('[AdminDashboard] Failed to toggle featured book:', error);
      showToast('تعذر تحديث حالة التميّز. يرجى المحاولة مرة أخرى.', 'error');
    }
  };

  const handleOpenDeleteBook = async (book: CmsBookRecord) => {
    try {
      const [p, c] = await Promise.all([
        listBookPages(book.id).catch((error) => {
          console.error('[AdminDashboard] Failed to load book pages:', error);
          return [];
        }),
        listBookChapters(book.id).catch((error) => {
          console.error('[AdminDashboard] Failed to load book chapters:', error);
          return [];
        }),
      ]);

      setDeleteTarget({ book, pageCount: p.length, chapterCount: c.length });
    } catch (error) {
      console.error('[AdminDashboard] Failed to prepare book deletion:', error);
      setDeleteTarget({ book, pageCount: book.totalPages, chapterCount: 0 });
    }
  };

  const handleConfirmDelete = async () => {
    if (!actor || !deleteTarget) return;

    setDeleting(true);

    try {
      const result = await deleteCatalogBookAndFiles(actor, deleteTarget.book, books);

      setBooks((prev) => prev.filter((b) => b.id !== deleteTarget.book.id));
      setDeleteTarget(null);
      setEditingBook(null);
      onCatalogChanged();

      if (result.failedStorageDeletes > 0) {
        showToast(
          `تم حذف الكتاب من قاعدة البيانات، لكن تعذر حذف ${result.failedStorageDeletes} ملف من التخزين.`,
          'info'
        );
      } else {
        showToast(
          result.skippedSharedPaths > 0
            ? `تم حذف الكتاب بنجاح مع الحفاظ على ${result.skippedSharedPaths} ملف مشترك مع كتب أخرى.`
            : 'تم حذف الكتاب وملفات Storage المرتبطة بنجاح.',
          'success'
        );
      }
    } catch (error) {
      console.error('[AdminDashboard] Failed to delete catalog book:', error);
      showToast('تعذر حذف الكتاب. يرجى المحاولة مرة أخرى.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const handleQuickToggleArchive = async (book: CmsBookRecord) => {
    if (!actor || !canEditContent(actor.role)) return;

    const nextStatus: CmsBookStatus = book.status === 'archived' ? 'draft' : 'archived';

    try {
      await updateCatalogBookStatus(actor, book, nextStatus);

      setBooks((prev) =>
        prev.map((b) => (b.id === book.id ? { ...b, status: nextStatus } : b))
      );

      onCatalogChanged();

      showToast(
        nextStatus === 'archived'
          ? `تمت أرشفة «${book.title}».`
          : `تمت استعادة «${book.title}» كمسودة.`,
        'success'
      );
    } catch (error) {
      console.error('[AdminDashboard] Failed to change book status:', error);
      showToast('تعذر تغيير حالة الكتاب. يرجى المحاولة مرة أخرى.', 'error');
    }
  };

  const handleArchiveInstead = async () => {
    if (!actor || !deleteTarget) return;

    setDeleting(true);

    try {
      await updateCatalogBookStatus(actor, deleteTarget.book, 'archived');

      setBooks((prev) =>
        prev.map((b) =>
          b.id === deleteTarget.book.id ? { ...b, status: 'archived' } : b
        )
      );

      setDeleteTarget(null);
      onCatalogChanged();
      showToast('تمت أرشفة الكتاب بنجاح.', 'success');
    } catch (error) {
      console.error('[AdminDashboard] Failed to archive book:', error);
      showToast('تعذر أرشفة الكتاب. يرجى المحاولة مرة أخرى.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const handlePreviewExistingBook = async (book: CmsBookRecord) => {
    try {
      const [p, c] = await Promise.all([
        listBookPages(book.id),
        listBookChapters(book.id),
      ]);

      onPreviewBook(convertCmsBookToLibraryEntry(book, p, c));
    } catch (error) {
      console.error('[AdminDashboard] Failed to load book preview:', error);
      onPreviewBook(convertCmsBookToLibraryEntry(book, [], []));
    }
  };

  /* --------------------------- Gatekeeper States -------------------------- */

  if (!authReady || (user && !roleChecked)) {
    return (
      <div
        dir="rtl"
        className="fixed inset-0 flex items-center justify-center bg-[var(--canvas)] text-sm text-[var(--ink-muted)]"
      >
        جارٍ التحقق من الصلاحيات...
      </div>
    );
  }

  if (!user) {
    return (
      <div
        dir="rtl"
        className="fixed inset-0 flex items-center justify-center overflow-y-auto quiet-scroll bg-[var(--canvas)] p-5"
      >
        <div className="luxury-panel brass-hairline-top w-full max-w-md rounded-2xl p-8 text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)]">
            <Shield className="h-6 w-6" />
          </div>

          <h1 className="text-xl font-bold text-[var(--ink)]">
            لوحة إدارة {LIBRARY_BRAND.title}
          </h1>

          <p className="mt-2 text-sm leading-relaxed text-[var(--ink-muted)]">
            هذه المساحة مخصصة لصاحب المكتبة والمديرين المصرح لهم فقط. سجّل الدخول بحسابك للمتابعة.
          </p>

          <div className="mt-6 flex flex-col gap-2.5">
            <button
              type="button"
              onClick={() => {
                void onSignIn().catch((error) => {
                  console.error('[AdminDashboard] Sign-in failed:', error);
                  showToast('تعذر تسجيل الدخول. يرجى المحاولة مرة أخرى.', 'error');
                });
              }}
              className="btn-brass w-full rounded-xl py-3 text-sm font-semibold"
            >
              تسجيل الدخول عبر Google
            </button>

            <button
              type="button"
              onClick={onExitToLibrary}
              className="w-full rounded-xl border border-[var(--border-hairline)] py-2.5 text-xs font-medium text-[var(--ink-muted)] transition hover:text-[var(--ink)]"
            >
              العودة إلى المكتبة العامة
            </button>
          </div>
        </div>
      </div>
    );
  }

  /*
   * لا نعرض UID أو رسائل Firebase أو تشخيص Firestore هنا.
   * هذه الشاشة مخصصة للمستخدم الذي لم تثبت له صلاحية إدارية.
   */
  if (!role || !actor) {
    if (
      access?.pendingTransfer &&
      access.pendingTransfer.toEmail.toLowerCase() === (user.email || '').toLowerCase()
    ) {
      const transfer = access.pendingTransfer;

      return (
        <div
          dir="rtl"
          className="fixed inset-0 flex items-center justify-center overflow-y-auto quiet-scroll bg-[var(--canvas)] p-5"
        >
          <div className="luxury-panel brass-hairline-top w-full max-w-md rounded-2xl p-8 text-center">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-600">
              <Shield className="h-6 w-6" />
            </div>

            <h1 className="text-lg font-bold text-[var(--ink)]">
              طلب نقل ملكية {LIBRARY_BRAND.title}
            </h1>

            <p className="mt-2 text-sm leading-relaxed text-[var(--ink-muted)]">
              {transfer.status === 'pending_recipient'
                ? 'تلقيت طلبًا لنقل ملكية المكتبة إلى حسابك. يمكنك مراجعة الطلب والموافقة عليه.'
                : 'تم تسجيل موافقتك على طلب نقل الملكية. بانتظار التأكيد النهائي.'}
            </p>

            <div className="mt-6 flex flex-col gap-2.5">
              {transfer.status === 'pending_recipient' && (
                <>
                  <button
                    type="button"
                    disabled={acceptingFlow}
                    onClick={async () => {
                      setAcceptingFlow(true);

                      try {
                        await acceptOwnershipTransfer(user);
                        showToast('تم قبول طلب استلام الملكية بنجاح.', 'success');
                        setAccessRefreshKey((k) => k + 1);
                      } catch (error) {
                        console.error('[AdminDashboard] Ownership transfer acceptance failed:', error);
                        showToast('تعذر قبول الطلب. يرجى المحاولة مرة أخرى.', 'error');
                      } finally {
                        setAcceptingFlow(false);
                      }
                    }}
                    className="btn-brass w-full rounded-xl py-2.5 text-sm font-semibold disabled:opacity-50"
                  >
                    {acceptingFlow ? 'جارٍ التأكيد...' : 'أوافق على استلام الملكية'}
                  </button>

                  <button
                    type="button"
                    disabled={acceptingFlow}
                    onClick={async () => {
                      setAcceptingFlow(true);

                      try {
                        await cancelOwnershipTransfer();
                        showToast('تم رفض طلب نقل الملكية.', 'info');
                        setAccessRefreshKey((k) => k + 1);
                      } catch (error) {
                        console.error('[AdminDashboard] Ownership transfer cancellation failed:', error);
                        showToast('تعذر رفض الطلب. يرجى المحاولة مرة أخرى.', 'error');
                      } finally {
                        setAcceptingFlow(false);
                      }
                    }}
                    className="w-full rounded-xl border border-red-500/30 bg-red-500/10 py-2.5 text-xs font-semibold text-red-700 dark:text-red-300"
                  >
                    رفض الطلب
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={onExitToLibrary}
                className="w-full rounded-xl border border-[var(--border-hairline)] py-2.5 text-xs text-[var(--ink-muted)]"
              >
                العودة إلى المكتبة العامة
              </button>
            </div>
          </div>
        </div>
      );
    }

    if (access?.pendingInvite) {
      const invite = access.pendingInvite;

      return (
        <div
          dir="rtl"
          className="fixed inset-0 flex items-center justify-center overflow-y-auto quiet-scroll bg-[var(--canvas)] p-5"
        >
          <div className="luxury-panel brass-hairline-top w-full max-w-md rounded-2xl p-8 text-center">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)]">
              <Shield className="h-6 w-6" />
            </div>

            <h1 className="text-lg font-bold text-[var(--ink)]">
              دعوة للانضمام إلى فريق الإدارة
            </h1>

            <p className="mt-2 text-sm leading-relaxed text-[var(--ink-muted)]">
              تمت دعوتك للانضمام إلى فريق إدارة {LIBRARY_BRAND.title} بدور{' '}
              <strong className="text-[var(--accent)]">
                {ROLE_LABELS_AR[invite.role]}
              </strong>
              .
            </p>

            <div className="mt-6 flex flex-col gap-2.5">
              <button
                type="button"
                disabled={acceptingFlow}
                onClick={async () => {
                  setAcceptingFlow(true);

                  try {
                    await acceptAdminInvite(user, invite);
                    showToast('تم تفعيل صلاحيتك وربط حسابك بنجاح.', 'success');
                    setAccessRefreshKey((k) => k + 1);
                  } catch (error) {
                    console.error('[AdminDashboard] Admin invitation acceptance failed:', error);
                    showToast('تعذر قبول الدعوة. يرجى المحاولة مرة أخرى.', 'error');
                  } finally {
                    setAcceptingFlow(false);
                  }
                }}
                className="btn-brass w-full rounded-xl py-2.5 text-sm font-semibold disabled:opacity-50"
              >
                {acceptingFlow ? 'جارٍ التفعيل...' : 'قبول الدعوة وتفعيل الصلاحية'}
              </button>

              <button
                type="button"
                onClick={onExitToLibrary}
                className="w-full rounded-xl border border-[var(--border-hairline)] py-2.5 text-xs text-[var(--ink-muted)]"
              >
                العودة إلى المكتبة العامة
              </button>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div
        dir="rtl"
        className="fixed inset-0 flex items-center justify-center overflow-y-auto quiet-scroll bg-[var(--canvas)] p-5"
      >
        <div className="luxury-panel brass-hairline-top w-full max-w-md rounded-2xl p-8 text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-red-500/12 text-red-700 dark:text-red-400">
            <Shield className="h-6 w-6" />
          </div>

          <h1 className="text-lg font-bold text-[var(--ink)]">
            غير مصرح لك بالوصول
          </h1>

          <p className="mt-2 text-sm leading-relaxed text-[var(--ink-muted)]">
            لا تملك صلاحية الدخول إلى لوحة الإدارة.
          </p>

          <div className="mt-6 flex flex-col gap-2.5">
            <button
              type="button"
              onClick={async () => {
                try {
                  await user.getIdToken(true);
                } catch (error) {
                  console.error('[AdminDashboard] Token refresh failed:', error);
                }

                setAccessRefreshKey((k) => k + 1);
              }}
              className="btn-brass w-full rounded-xl py-2.5 text-sm font-semibold"
            >
              إعادة التحقق
            </button>

            <button
              type="button"
              onClick={async () => {
                try {
                  await onSignOut();
                  await onSignIn();
                } catch (error) {
                  console.error('[AdminDashboard] Account switching failed:', error);
                  showToast('تعذر تبديل الحساب. يرجى المحاولة مرة أخرى.', 'error');
                }
              }}
              className="w-full rounded-xl border border-[var(--border-hairline)] py-2.5 text-xs font-medium text-[var(--ink)] hover:border-[var(--accent)]"
            >
              تبديل الحساب
            </button>

            <button
              type="button"
              onClick={onExitToLibrary}
              className="w-full rounded-xl border border-[var(--border-hairline)] py-2.5 text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--ink)]"
            >
              العودة إلى المكتبة
            </button>

            <button
              type="button"
              onClick={() => {
                void onSignOut().catch((error) => {
                  console.error('[AdminDashboard] Sign-out failed:', error);
                });
              }}
              className="w-full rounded-xl border border-[var(--border-hairline)] py-2.5 text-xs text-[var(--ink-muted)] hover:text-[var(--ink)]"
            >
              تسجيل الخروج
            </button>
          </div>
        </div>
      </div>
    );
  }

  const navItems: Array<{
    id: AdminSection;
    label: string;
    shortLabel: string;
    group: string;
    icon: typeof LayoutDashboard;
    count?: number;
    highlightCount?: boolean;
    show: boolean;
  }> = [
    { id: 'overview', label: 'نظرة عامة', shortLabel: 'الرئيسية', group: 'المكتبة والمحتوى', icon: LayoutDashboard, show: true },
    { id: 'books', label: 'إدارة الكتب', shortLabel: 'الكتب', group: 'المكتبة والمحتوى', icon: BookOpen, count: stats.liveTotal, show: true },
    { id: 'categories', label: 'التصنيفات', shortLabel: 'التصنيفات', group: 'المكتبة والمحتوى', icon: FolderOpen, count: categories.length, show: true },
    { id: 'authors', label: 'المؤلفون', shortLabel: 'المؤلفون', group: 'المكتبة والمحتوى', icon: Users, count: authors.length, show: true },
    { id: 'subscribers', label: 'تنبيهات الإصدارات', shortLabel: 'التنبيهات', group: 'التفاعل والتحليلات', icon: Bell, count: stats.activeAlertsCount > 0 ? stats.activeAlertsCount : undefined, show: true },
    { id: 'analytics', label: 'سجل المشاهدات', shortLabel: 'التحليلات', group: 'التفاعل والتحليلات', icon: BarChart3, show: canManageAdminActions(role) },
    {
      id: 'roles',
      label: 'إدارة المستخدمين والصلاحيات',
      shortLabel: 'الفريق',
      group: 'الإدارة والنظام',
      icon: Shield,
      count: stats.pendingInvitesCount > 0 ? stats.pendingInvitesCount : undefined,
      highlightCount: stats.pendingInvitesCount > 0,
      show: canManageUsersSection(role),
    },
    { id: 'logs', label: 'سجل العمليات', shortLabel: 'العمليات', group: 'الإدارة والنظام', icon: History, show: canManageAdminActions(role) },
    { id: 'gmail', label: 'ربط Gmail', shortLabel: 'Gmail', group: 'الإدارة والنظام', icon: Mail, show: role === 'super_admin' && ownership?.ownerUid === user?.uid },
    { id: 'about', label: 'حول', shortLabel: 'حول', group: 'الإدارة والنظام', icon: Info, show: true },
  ];

  const visibleNavItems = navItems.filter((i) => i.show);
  const navGroups = ['المكتبة والمحتوى', 'التفاعل والتحليلات', 'الإدارة والنظام'];
  const currentNavItem = visibleNavItems.find((n) => n.id === section);
  const lastSyncedLabel = lastSyncedAtMs
    ? new Date(lastSyncedAtMs).toLocaleTimeString('ar-SA', { hour: '2-digit', minute: '2-digit' })
    : null;

  const isEditing = editingBook !== null;

  return (
    <div dir="rtl" className="fixed inset-0 flex overflow-hidden bg-[var(--canvas)] text-[var(--ink)]">
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 backdrop-blur-[2px] lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <aside
        className={`fixed inset-y-0 right-0 z-50 flex flex-col border-l border-[var(--border-hairline)] bg-[var(--surface-solid)] transition-all duration-200 lg:static lg:translate-x-0 ${
          sidebarCollapsed ? 'w-64 lg:w-[74px]' : 'w-64'
        } ${sidebarOpen ? 'translate-x-0' : 'translate-x-full'}`}
      >
        <div
          className={`flex h-16 items-center border-b border-[var(--border-hairline)] ${
            sidebarCollapsed ? 'justify-between px-5 lg:justify-center lg:px-2' : 'justify-between px-5'
          }`}
        >
          <div className={sidebarCollapsed ? 'lg:hidden' : ''}>
            <div className="text-sm font-bold text-[var(--ink)]">{LIBRARY_BRAND.title}</div>
            <div className="text-[11px] text-[var(--accent)]">لوحة التحكم الإدارية</div>
          </div>

          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            aria-label={sidebarCollapsed ? 'توسيع القائمة الجانبية' : 'طي القائمة الجانبية'}
            title={sidebarCollapsed ? 'توسيع القائمة' : 'طي القائمة'}
            className="icon-btn hidden h-8 w-8 rounded-lg lg:flex"
          >
            {sidebarCollapsed ? (
              <PanelRightOpen className="h-4 w-4" />
            ) : (
              <PanelRightClose className="h-4 w-4" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="icon-btn h-8 w-8 rounded-lg lg:hidden"
            aria-label="إغلاق القائمة"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="quiet-scroll flex-1 space-y-4 overflow-y-auto p-3">
          {navGroups.map((groupName) => {
            const items = visibleNavItems.filter((i) => i.group === groupName);
            if (items.length === 0) return null;
            return (
              <div key={groupName} className="space-y-1">
                <div
                  className={`px-3 pb-1 text-[10px] font-semibold tracking-wide text-[var(--ink-muted)]/85 ${
                    sidebarCollapsed ? 'lg:hidden' : ''
                  }`}
                >
                  {groupName}
                </div>
                {items.map((item) => {
                  const Icon = item.icon;
                  const active = !isEditing && section === item.id;

                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setEditingBook(null);
                        setSection(item.id);
                        setSidebarOpen(false);
                      }}
                      title={sidebarCollapsed ? item.label : undefined}
                      className={`group flex w-full items-center rounded-xl text-sm font-medium transition ${
                        sidebarCollapsed
                          ? 'gap-2.5 px-3 py-2.5 lg:justify-center lg:px-0'
                          : 'justify-between gap-2 px-3 py-2.5'
                      } ${
                        active
                          ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'text-[var(--ink-muted)] hover:bg-[var(--surface-elevated)] hover:text-[var(--ink)]'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Icon className="h-4 w-4 shrink-0" />
                        <span className={`truncate ${sidebarCollapsed ? 'lg:hidden' : ''}`}>
                          {item.label}
                        </span>
                      </span>
                      {typeof item.count === 'number' && (
                        <span
                          className={`shrink-0 font-mono-num text-[11px] font-semibold ${
                            sidebarCollapsed ? 'lg:hidden' : ''
                          } ${
                            item.highlightCount
                              ? 'text-amber-600 dark:text-amber-400'
                              : active
                              ? 'text-[var(--accent)]'
                              : 'text-[var(--ink-muted)]/75'
                          }`}
                        >
                          {item.count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </nav>

        <div className="space-y-1.5 border-t border-[var(--border-hairline)] p-3 text-xs">
          <div className={`rounded-xl bg-[var(--surface-elevated)] px-3 py-2.5 ${sidebarCollapsed ? 'lg:hidden' : ''}`}>
            <div className="truncate font-semibold text-[var(--ink)]">
              {user.displayName || user.email}
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--accent)]">
              {ROLE_LABELS_AR[role]}
            </div>
          </div>

          <button
            type="button"
            onClick={onExitToLibrary}
            title="العودة إلى المكتبة العامة"
            className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-[var(--ink-muted)] transition hover:bg-[var(--surface-elevated)] hover:text-[var(--ink)] ${
              sidebarCollapsed ? 'lg:justify-center lg:px-0' : ''
            }`}
          >
            <ArrowRight className="h-4 w-4 shrink-0" />
            <span className={sidebarCollapsed ? 'lg:hidden' : ''}>العودة إلى المكتبة العامة</span>
          </button>

          <button
            type="button"
            onClick={() => {
              void onSignOut().catch((error) => {
                console.error('[AdminDashboard] Sign-out failed:', error);
              });
            }}
            title="تسجيل الخروج"
            className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-red-700 transition hover:bg-red-500/8 dark:text-red-400 ${
              sidebarCollapsed ? 'lg:justify-center lg:px-0' : ''
            }`}
          >
            <LogOut className="h-4 w-4 shrink-0" />
            <span className={sidebarCollapsed ? 'lg:hidden' : ''}>تسجيل الخروج</span>
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col overflow-y-auto quiet-scroll">
        <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between gap-3 border-b border-[var(--border-hairline)] bg-[var(--surface)] px-4 backdrop-blur-md sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="icon-btn h-9 w-9 shrink-0 rounded-xl lg:hidden"
              aria-label="القائمة"
            >
              <Menu className="h-4 w-4" />
            </button>

            <div className="min-w-0">
              <div className="hidden items-center gap-1.5 text-[11px] text-[var(--ink-muted)] sm:flex">
                <span>لوحة الإدارة</span>
                <span aria-hidden="true">/</span>
                <span className="truncate">{isEditing ? 'إدارة الكتب' : currentNavItem?.group}</span>
              </div>
              <h1 className="truncate text-sm font-bold text-[var(--ink)] sm:text-base">
                {isEditing
                  ? editingBook === 'new'
                    ? 'إضافة كتاب جديد'
                    : 'تحرير الكتاب'
                  : currentNavItem?.label || 'لوحة الإدارة'}
              </h1>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {/* Command palette trigger */}
            <button
              type="button"
              onClick={() => setCommandPaletteOpen(true)}
              aria-label="بحث وانتقال سريع"
              title="بحث وانتقال سريع (Ctrl+K)"
              className="flex h-9 items-center gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-2.5 text-xs text-[var(--ink-muted)] transition hover:border-[var(--accent)] hover:text-[var(--ink)] sm:px-3"
            >
              <Search className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden md:inline">بحث سريع...</span>
              <span className="hidden rounded border border-[var(--border-hairline)] bg-[var(--surface-solid)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink-muted)] lg:inline">
                ⌘K
              </span>
            </button>

            {canEditContent(role) && !isEditing && (
              <button
                type="button"
                onClick={() => setEditingBook('new')}
                className="btn-brass hidden h-9 items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold sm:inline-flex"
              >
                <Plus className="h-3.5 w-3.5" />
                كتاب جديد
              </button>
            )}

            {!isEditing && (
              <button
                type="button"
                onClick={() => void loadDashboardData()}
                disabled={loading}
                className="icon-btn h-9 w-9 rounded-xl disabled:opacity-50"
                aria-label="تحديث البيانات"
                title={lastSyncedLabel ? `تحديث البيانات (آخر تحديث ${lastSyncedLabel})` : 'تحديث البيانات'}
              >
                <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              </button>
            )}

            <button
              type="button"
              onClick={onExitToLibrary}
              className="icon-btn hidden h-9 w-9 rounded-xl sm:flex"
              aria-label="فتح المكتبة العامة"
              title="فتح المكتبة العامة"
            >
              <ExternalLink className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={onToggleTheme}
              className="icon-btn h-9 w-9 rounded-xl"
              aria-label="تبديل المظهر"
              title={theme === 'dark' ? 'الوضع الفاتح' : 'الوضع الداكن'}
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 p-4 pb-24 sm:p-6 lg:pb-8">
          {isEditing ? (
            <AdminBookEditor
              actor={actor}
              initialBook={editingBook === 'new' ? null : editingBook}
              categories={categories}
              authors={authors}
              existingCount={books.length}
              onBack={() => setEditingBook(null)}
              onSaved={() => {
                void loadDashboardData();
                onCatalogChanged();
              }}
              onPreviewBook={onPreviewBook}
              onRequestDelete={(book, pageCount, chapterCount) =>
                setDeleteTarget({ book, pageCount, chapterCount })
              }
              onToast={showToast}
            />
          ) : section === 'overview' ? (
            <div className="space-y-6">
              {Object.keys(sectionErrors).length > 0 && (
                <div
                  role="alert"
                  className="space-y-1 rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-700 dark:text-red-300"
                >
                  {Object.values(sectionErrors).map((msg, idx) => (
                    <div key={idx}>{msg}</div>
                  ))}
                </div>
              )}

              {/* Executive greeting & quick actions strip */}
              <div className="flex flex-col gap-3 border-b border-[var(--border-hairline)] pb-4 sm:flex-row sm:items-end sm:justify-between">
                <div className="min-w-0">
                  <h2 className="truncate text-lg font-bold text-[var(--ink)] sm:text-xl">
                    مرحباً، {user.displayName?.split(' ')[0] || 'مدير المكتبة'}
                  </h2>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-[var(--ink-muted)]">
                    <span>{ROLE_LABELS_AR[role]}</span>
                    {lastSyncedLabel && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>آخر تحديث {lastSyncedLabel}</span>
                      </>
                    )}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {canEditContent(role) && (
                    <>
                      <button
                        type="button"
                        onClick={() => setEditingBook('new')}
                        className="btn-brass inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        إضافة كتاب
                      </button>
                      <button
                        type="button"
                        onClick={handleCreateUpcomingDraft}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
                      >
                        <Clock className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                        إصدار قريباً
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => handleExportBooksCsv(books)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs font-medium text-[var(--ink)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    تصدير CSV
                  </button>
                </div>
              </div>

              {/* Primary Library Catalog KPIs (CMS + unimported core editions) */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
                <button
                  type="button"
                  onClick={() => jumpToBooksWithStatus('all')}
                  className="luxury-panel group flex flex-col justify-between rounded-2xl p-4 text-right transition hover:border-[var(--accent)]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[var(--ink-muted)]">إجمالي الكتب</span>
                    <BookOpen className="h-4 w-4 text-[var(--accent)] opacity-80 transition group-hover:opacity-100" />
                  </div>
                  <div className="mt-2 font-mono-num text-2xl font-bold tracking-tight text-[var(--ink)] sm:text-[26px]">
                    {stats.liveTotal}
                  </div>
                  <div className="mt-1 text-[11px] text-[var(--ink-muted)]">
                    {stats.builtinTotal > 0
                      ? `في القاعدة: ${stats.cmsTotal} • أساسي: ${stats.builtinTotal}`
                      : `مسجل في قاعدة البيانات`}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => jumpToBooksWithStatus('published')}
                  className="luxury-panel group flex flex-col justify-between rounded-2xl p-4 text-right transition hover:border-emerald-500/50"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[var(--ink-muted)]">متاح / منشورة</span>
                    <Sparkles className="h-4 w-4 text-emerald-600 opacity-85 dark:text-emerald-400" />
                  </div>
                  <div className="mt-2 font-mono-num text-2xl font-bold tracking-tight text-emerald-700 dark:text-emerald-400 sm:text-[26px]">
                    {stats.livePublished}
                  </div>
                  <div className="mt-1 text-[11px] text-[var(--ink-muted)]">
                    {stats.builtinPublished > 0
                      ? `في القاعدة: ${stats.cmsPublished} • أساسي: ${stats.builtinPublished}`
                      : `مميز بالواجهة: ${stats.featuredPublishedCount}`}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => jumpToBooksWithStatus('coming-soon')}
                  className={`luxury-panel group flex flex-col justify-between rounded-2xl p-4 text-right transition hover:border-amber-500/60 ${
                    stats.liveComingSoon > 0 ? 'border-amber-500/30' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[var(--ink-muted)]">قريباً</span>
                    <Clock className="h-4 w-4 text-amber-600 opacity-90 dark:text-amber-400" />
                  </div>
                  <div className="mt-2 font-mono-num text-2xl font-bold tracking-tight text-amber-700 dark:text-amber-400 sm:text-[26px]">
                    {stats.liveComingSoon}
                  </div>
                  <div className="mt-1 text-[11px] text-[var(--ink-muted)]">
                    {stats.builtinComingSoon > 0
                      ? `في القاعدة: ${stats.cmsComingSoon} • أساسي: ${stats.builtinComingSoon}`
                      : 'جاهزة للإصدار من القاعدة'}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => jumpToBooksWithStatus('draft')}
                  className="luxury-panel group flex flex-col justify-between rounded-2xl p-4 text-right transition hover:border-[var(--accent)]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[var(--ink-muted)]">مسودات</span>
                    <Edit3 className="h-4 w-4 text-[var(--ink-muted)] opacity-80 group-hover:text-[var(--accent)]" />
                  </div>
                  <div className="mt-2 font-mono-num text-2xl font-bold tracking-tight text-[var(--ink)] sm:text-[26px]">
                    {stats.drafts}
                  </div>
                  <div className="mt-1 text-[11px] text-[var(--ink-muted)]">
                    قيد التحرير والمراجعة
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => jumpToBooksWithStatus('archived')}
                  className="luxury-panel group flex flex-col justify-between rounded-2xl p-4 text-right transition hover:border-[var(--accent)]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[var(--ink-muted)]">مؤرشفة</span>
                    <Archive className="h-4 w-4 text-[var(--ink-muted)] opacity-80 group-hover:text-[var(--accent)]" />
                  </div>
                  <div className="mt-2 font-mono-num text-2xl font-bold tracking-tight text-[var(--ink)] sm:text-[26px]">
                    {stats.archived}
                  </div>
                  <div className="mt-1 text-[11px] text-[var(--ink-muted)]">
                    مخفية عن القراء
                  </div>
                </button>

                <div className="luxury-panel flex flex-col justify-between rounded-2xl p-4 text-right">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[var(--ink-muted)]">إجمالي الصفحات</span>
                    <BarChart3 className="h-4 w-4 text-[var(--accent)] opacity-80" />
                  </div>
                  <div className="mt-2 font-mono-num text-2xl font-bold tracking-tight text-[var(--ink)] sm:text-[26px]">
                    {stats.totalPages.toLocaleString('en-US')}
                  </div>
                  <div className="mt-1 text-[11px] text-[var(--ink-muted)]">
                    {stats.builtinPages > 0
                      ? `في القاعدة: ${stats.cmsPages.toLocaleString('en-US')} • أساسي: ${stats.builtinPages.toLocaleString('en-US')}`
                      : 'عبر جميع الكتب المسجلة'}
                  </div>
                </div>
              </div>

              {/* Sync note when core catalog editions are not yet imported into Firestore */}
              {stats.builtinTotal > 0 && canEditContent(role) && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3">
                  <div className="min-w-0 text-xs leading-relaxed text-[var(--ink)]">
                    <span className="font-bold text-amber-800 dark:text-amber-300">
                      ملاحظة التزامن ({stats.builtinTotal} إصدار أساسي):
                    </span>{' '}
                    تُحتسب الإصدارات الأساسية غير المستوردة ضمن إحصاءات «متاح» و«قريباً» أعلاه لتطابق ما يراه القارئ في المكتبة.
                    {stats.builtinComingSoon > 0 && (
                      <> ({stats.builtinComingSoon} إصدار قريباً بانتظار الاستيراد أو الإصدار.)</>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => jumpToBooksWithStatus('all')}
                    className="shrink-0 rounded-xl border border-amber-600/40 bg-[var(--surface-elevated)] px-3.5 py-1.5 text-xs font-semibold text-amber-800 transition hover:bg-amber-500/15 dark:text-amber-300"
                  >
                    إدارة واستيراد الإصدارات
                  </button>
                </div>
              )}

              {/* Secondary directory & engagement strip */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                <button
                  type="button"
                  onClick={() => setSection('categories')}
                  className="luxury-panel flex flex-col justify-between rounded-2xl p-4 text-right transition hover:border-[var(--accent)]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-[var(--ink-muted)]">التصنيفات</span>
                    <FolderOpen className="h-3.5 w-3.5 text-[var(--accent)] opacity-80" />
                  </div>
                  <div className="mt-2 font-mono-num text-2xl font-bold text-[var(--ink)]">
                    {categories.length}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setSection('authors')}
                  className="luxury-panel flex flex-col justify-between rounded-2xl p-4 text-right transition hover:border-[var(--accent)]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-[var(--ink-muted)]">المؤلفون</span>
                    <Users className="h-3.5 w-3.5 text-[var(--accent)] opacity-80" />
                  </div>
                  <div className="mt-2 font-mono-num text-2xl font-bold text-[var(--ink)]">
                    {authors.length}
                  </div>
                </button>

                {canManageUsersSection(role) && (
                  <button
                    type="button"
                    onClick={() => setSection('roles')}
                    className="luxury-panel flex flex-col justify-between rounded-2xl p-4 text-right transition hover:border-[var(--accent)]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs text-[var(--ink-muted)]">الفريق الإداري</span>
                      <Shield className="h-3.5 w-3.5 text-[var(--accent)] opacity-80" />
                    </div>
                    <div className="mt-2 font-mono-num text-2xl font-bold text-[var(--ink)]">
                      {roles.length}
                    </div>
                    {stats.pendingInvitesCount > 0 && (
                      <div className="mt-1 text-[11px] font-medium text-amber-700 dark:text-amber-400">
                        دعوات معلّقة: {stats.pendingInvitesCount}
                      </div>
                    )}
                  </button>
                )}

                {canManageAdminActions(role) && (
                  <>
                    <button
                      type="button"
                      onClick={() => setSection('subscribers')}
                      className="luxury-panel flex flex-col justify-between rounded-2xl p-4 text-right transition hover:border-[var(--accent)]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs text-[var(--ink-muted)]">المشتركون بالتنبيهات</span>
                        <Bell className="h-3.5 w-3.5 text-[var(--accent)] opacity-80" />
                      </div>
                      <div className="mt-2 font-mono-num text-2xl font-bold text-[var(--ink)]">
                        {stats.uniqueSubscribers}
                      </div>
                      {stats.activeAlertsCount > 0 && (
                        <div className="mt-1 text-[11px] text-[var(--ink-muted)]">
                          تنبيهات نشطة: {stats.activeAlertsCount}
                        </div>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => setSection('analytics')}
                      className="luxury-panel col-span-2 flex flex-col justify-between rounded-2xl p-4 text-right transition hover:border-[var(--accent)] sm:col-span-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs text-[var(--ink-muted)]">
                          مشاهدات ({overviewDays}ي)
                        </span>
                        <Eye className="h-3.5 w-3.5 text-[var(--accent)]" />
                      </div>
                      <div className="mt-2 font-mono-num text-2xl font-bold text-[var(--accent)]">
                        {overviewAnalytics.totalBookViews.toLocaleString('en-US')}
                      </div>
                      <div className="mt-1 text-[11px] text-[var(--ink-muted)]">
                        زوار: {overviewAnalytics.uniqueVisitors} • قراءة: {overviewAnalytics.totalReadStarts}
                      </div>
                    </button>
                  </>
                )}
              </div>

              {/* Analytics & Catalog Distribution row */}
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                {canManageAdminActions(role) && (
                  <div className="luxury-panel flex flex-col justify-between rounded-2xl p-5 lg:col-span-8">
                    <div>
                      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <h3 className="text-sm font-bold text-[var(--ink)]">
                            نشاط القراءة والمشاهدات اليومية
                          </h3>
                          <p className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                            إحصاءات مجهولة الهوية تحافظ على خصوصية القراء.
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {([7, 30, 90] as const).map((days) => (
                            <button
                              key={days}
                              type="button"
                              onClick={() => setOverviewDays(days)}
                              className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                                overviewDays === days
                                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                                  : 'border-[var(--border-hairline)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                              }`}
                            >
                              {days}ي
                            </button>
                          ))}

                          <button
                            type="button"
                            onClick={() => setSection('analytics')}
                            className="mr-1 rounded-lg px-2 py-1 text-xs font-semibold text-[var(--accent)] transition hover:bg-[var(--accent-soft)]"
                          >
                            التفاصيل
                          </button>
                        </div>
                      </div>

                      <div className="mb-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2.5">
                          <div className="text-[11px] text-[var(--ink-muted)]">مشاهدات اليوم</div>
                          <div className="mt-0.5 font-mono-num text-lg font-bold text-[var(--ink)]">
                            {overviewAnalytics.todayViews.toLocaleString('en-US')}
                          </div>
                        </div>
                        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2.5">
                          <div className="text-[11px] text-[var(--ink-muted)]">بدء القراءة</div>
                          <div className="mt-0.5 font-mono-num text-lg font-bold text-emerald-700 dark:text-emerald-400">
                            {overviewAnalytics.totalReadStarts.toLocaleString('en-US')}
                          </div>
                        </div>
                        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2.5">
                          <div className="text-[11px] text-[var(--ink-muted)]">تقليب الصفحات</div>
                          <div className="mt-0.5 font-mono-num text-lg font-bold text-[var(--ink)]">
                            {overviewAnalytics.totalPageViews.toLocaleString('en-US')}
                          </div>
                        </div>
                        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2.5">
                          <div className="text-[11px] text-[var(--ink-muted)]">زوار فريدون</div>
                          <div className="mt-0.5 font-mono-num text-lg font-bold text-[var(--accent)]">
                            {overviewAnalytics.uniqueVisitors.toLocaleString('en-US')}
                          </div>
                        </div>
                      </div>
                    </div>

                    {analyticsEvents.length === 0 ? (
                      <div className="flex min-h-[152px] items-center justify-center rounded-xl border border-dashed border-[var(--border-hairline)] px-4 py-8 text-center text-xs text-[var(--ink-muted)]">
                        لا توجد مشاهدات مسجلة في الفترة المختارة بعد. ستظهر الرسوم البيانية تلقائياً مع أول قراءة.
                      </div>
                    ) : (
                      <div>
                        <div className="mb-2 flex flex-wrap items-center gap-4 text-[11px] text-[var(--ink-muted)]">
                          <span className="inline-flex items-center gap-1.5">
                            <span className="h-2.5 w-2.5 rounded-sm bg-[var(--accent)]" />
                            مشاهدات الكتب
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500/85" />
                            بدء القراءة
                          </span>
                        </div>

                        <div className="w-full overflow-x-auto pb-1">
                          <svg
                            viewBox="0 0 720 164"
                            className="h-40 w-full min-w-[460px]"
                            role="img"
                            aria-label="رسم بياني لنشاط القراءة والمشاهدات اليومية"
                          >
                            {[0, 0.5, 1].map((ratio) => {
                              const y = 132 - ratio * 116;
                              return (
                                <line
                                  key={ratio}
                                  x1="12"
                                  x2="708"
                                  y1={y}
                                  y2={y}
                                  stroke="var(--border-hairline)"
                                  strokeWidth="1"
                                  strokeDasharray={ratio === 0 ? undefined : '4 4'}
                                />
                              );
                            })}

                            {overviewAnalytics.dailySeries.map((point, idx) => {
                              const count = overviewAnalytics.dailySeries.length;
                              const step = 696 / Math.max(1, count);
                              const barW = Math.max(4, Math.min(28, step * 0.66));
                              const x = 12 + idx * step + (step - barW) / 2;
                              const viewsH = (point.bookViews / overviewMaxBar) * 116;
                              const readsH = (point.readStarts / overviewMaxBar) * 116;
                              const stride = overviewDays === 7 ? 1 : overviewDays === 30 ? 5 : 15;
                              const showLabel = idx % stride === 0 || idx === count - 1;

                              return (
                                <g key={point.dateKey}>
                                  <title>
                                    {`${point.dateKey}: ${point.bookViews} مشاهدة، ${point.readStarts} بدء قراءة`}
                                  </title>

                                  {viewsH > 0 && (
                                    <rect
                                      x={x}
                                      y={132 - viewsH}
                                      width={barW}
                                      height={Math.max(2, viewsH)}
                                      rx="2.5"
                                      fill="var(--accent)"
                                    />
                                  )}

                                  {readsH > 0 && (
                                    <rect
                                      x={x}
                                      y={Math.max(10, 132 - viewsH - readsH)}
                                      width={barW}
                                      height={Math.max(2, readsH)}
                                      rx="2.5"
                                      fill="#10b981"
                                      fillOpacity="0.88"
                                    />
                                  )}

                                  {showLabel && (
                                    <text
                                      x={x + barW / 2}
                                      y="152"
                                      textAnchor="middle"
                                      className="fill-[var(--ink-muted)] text-[10px]"
                                    >
                                      {point.label}
                                    </text>
                                  )}
                                </g>
                              );
                            })}
                          </svg>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <div
                  className={`luxury-panel flex flex-col gap-5 rounded-2xl p-5 ${
                    canManageAdminActions(role) ? 'lg:col-span-4' : 'lg:col-span-12'
                  }`}
                >
                  <div>
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <h3 className="text-sm font-bold text-[var(--ink)]">توزيع حالات المكتبة</h3>
                      <span className="font-mono-num text-xs font-semibold text-[var(--ink-muted)]">
                        {stats.liveTotal} كتاب
                      </span>
                    </div>

                    <div className="space-y-3">
                      {[
                        {
                          key: 'published' as const,
                          label: 'متاح / منشورة',
                          count: stats.livePublished,
                          barClass: 'bg-emerald-500',
                        },
                        {
                          key: 'coming-soon' as const,
                          label: 'قريباً',
                          count: stats.liveComingSoon,
                          barClass: 'bg-amber-500',
                        },
                        {
                          key: 'draft' as const,
                          label: 'مسودات',
                          count: stats.drafts,
                          barClass: 'bg-[var(--accent)]',
                        },
                        {
                          key: 'archived' as const,
                          label: 'مؤرشفة',
                          count: stats.archived,
                          barClass: 'bg-zinc-400 dark:bg-zinc-500',
                        },
                      ].map((row) => {
                        const pct =
                          stats.liveTotal > 0
                            ? Math.round((row.count / stats.liveTotal) * 100)
                            : 0;
                        return (
                          <button
                            key={row.key}
                            type="button"
                            onClick={() => jumpToBooksWithStatus(row.key)}
                            className="block w-full text-right transition hover:opacity-90"
                          >
                            <div className="mb-1 flex items-center justify-between text-xs">
                              <span className="font-medium text-[var(--ink)]">{row.label}</span>
                              <span className="font-mono-num text-[var(--ink-muted)]">
                                {row.count} ({pct}%)
                              </span>
                            </div>
                            <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--border-hairline)]">
                              <div
                                className={`h-full rounded-full transition-all duration-300 ${row.barClass}`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {canManageAdminActions(role) && (
                    <div className="border-t border-[var(--border-hairline)] pt-4">
                      <div className="mb-2.5 flex items-center justify-between">
                        <h4 className="text-xs font-bold text-[var(--ink)]">
                          الأكثر مشاهدة ({overviewDays}ي)
                        </h4>
                        <button
                          type="button"
                          onClick={() => setSection('analytics')}
                          className="text-[11px] font-medium text-[var(--accent)]"
                        >
                          الكل
                        </button>
                      </div>

                      {overviewAnalytics.topBooks.length === 0 ? (
                        <p className="text-xs text-[var(--ink-muted)]">
                          لا توجد بيانات تفاعل كافية بعد.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {overviewAnalytics.topBooks.slice(0, 4).map((row, idx) => (
                            <div
                              key={row.bookId}
                              className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs"
                            >
                              <div className="flex min-w-0 items-center gap-2">
                                <span className="font-mono-num text-[11px] font-bold text-[var(--accent)]">
                                  {idx + 1}
                                </span>
                                <span className="truncate font-medium text-[var(--ink)]">
                                  {bookTitleById.get(row.bookId) || row.bookId}
                                </span>
                              </div>
                              <span className="shrink-0 font-mono-num text-[11px] text-[var(--ink-muted)]">
                                {row.bookViews} مشاهدة
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {books.length === 0 && !loading && (
                <div className="luxury-panel brass-hairline-top flex flex-wrap items-center justify-between gap-4 rounded-2xl p-5">
                  <div>
                    <h2 className="text-sm font-bold text-[var(--ink)]">
                      قاعدة الكتب السحابية جاهزة للبدء
                    </h2>
                    <p className="mt-1 text-xs text-[var(--ink-muted)]">
                      كتاب «يبقى الأثر» يعمل حالياً بسلاسة من النسخة الأساسية. يمكنك إضافة كتب جديدة مباشرة أو استيراد بيانات «يبقى الأثر» إلى Firestore لتعديلها من لوحة التحكم.
                    </p>
                  </div>

                  {canEditContent(role) && (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void handleSeedDefaultBook()}
                        className="rounded-xl border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-4 py-2 text-xs font-semibold text-[var(--accent)]"
                      >
                        استيراد «يبقى الأثر» إلى CMS
                      </button>

                      <button
                        type="button"
                        onClick={() => setEditingBook('new')}
                        className="btn-brass rounded-xl px-4 py-2 text-xs font-semibold"
                      >
                        إضافة كتاب جديد
                      </button>
                    </div>
                  )}
                </div>
              )}

              <div className="grid gap-5 lg:grid-cols-2">
                <div className="luxury-panel rounded-2xl p-5">
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="text-sm font-bold text-[var(--ink)]">أحدث الكتب</h3>
                    <button
                      type="button"
                      onClick={() => setSection('books')}
                      className="text-xs font-medium text-[var(--accent)]"
                    >
                      عرض الكل
                    </button>
                  </div>

                  {books.length === 0 ? (
                    <div className="py-6 text-center text-xs text-[var(--ink-muted)]">
                      لا توجد كتب مضافة في Firestore بعد.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {books.slice(0, 5).map((b) => (
                        <div
                          key={b.id}
                          className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2"
                        >
                          <div className="min-w-0">
                            <div className="truncate text-sm font-semibold text-[var(--ink)]">
                              {b.title}
                            </div>
                            <div className="text-[11px] text-[var(--ink-muted)]">
                              {STATUS_LABELS_AR[b.status]} • {b.totalPages} صفحة
                            </div>
                          </div>

                          {canEditContent(role) && (
                            <button
                              type="button"
                              onClick={() => setEditingBook(b)}
                              className="rounded-lg px-2.5 py-1 text-xs font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)]"
                            >
                              تحرير
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {canManageAdminActions(role) && (
                  <div className="luxury-panel rounded-2xl p-5">
                    <div className="mb-3 flex items-center justify-between">
                      <h3 className="text-sm font-bold text-[var(--ink)]">
                        آخر العمليات الإدارية
                      </h3>
                      <button
                        type="button"
                        onClick={() => setSection('logs')}
                        className="text-xs font-medium text-[var(--accent)]"
                      >
                        السجل الكامل
                      </button>
                    </div>

                    {logs.length === 0 ? (
                      <div className="py-6 text-center text-xs text-[var(--ink-muted)]">
                        لا توجد عمليات مسجلة بعد.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {logs.slice(0, 5).map((log) => (
                          <div
                            key={log.id}
                            className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs"
                          >
                            <div className="font-semibold text-[var(--ink)]">
                              {AUDIT_ACTION_LABELS_AR[log.action] || log.action} —{' '}
                              {log.targetTitle || log.targetId}
                            </div>
                            <div className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                              <span dir="ltr">{log.actorEmail}</span> •{' '}
                              {new Date(log.createdAtMs).toLocaleString('ar-SA')}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          ) : section === 'books' ? (
            <div className="space-y-5">
              {/* Status Segmented Tabs + Quick Count */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-solid)] p-1">
                  {[
                    { id: 'all' as const, label: 'الكل', count: stats.cmsTotal },
                    { id: 'published' as const, label: 'منشورة', count: stats.cmsPublished },
                    { id: 'coming-soon' as const, label: 'قريباً', count: stats.cmsComingSoon },
                    { id: 'draft' as const, label: 'مسودات', count: stats.drafts },
                    { id: 'archived' as const, label: 'مؤرشفة', count: stats.archived },
                  ].map((tab) => {
                    const active = statusFilter === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setStatusFilter(tab.id)}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                          active
                            ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                            : 'text-[var(--ink-muted)] hover:bg-[var(--surface-elevated)] hover:text-[var(--ink)]'
                        }`}
                      >
                        <span>{tab.label}</span>
                        <span className="font-mono-num text-[10px] opacity-80">{tab.count}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-2 text-xs text-[var(--ink-muted)]">
                  <span>
                    عرض <strong className="font-mono-num text-[var(--ink)]">{filteredBooks.length}</strong> من{' '}
                    <span className="font-mono-num">{books.length}</span>
                  </span>
                  {(searchQuery.trim() || statusFilter !== 'all' || categoryFilter !== 'all') && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setStatusFilter('all');
                        setCategoryFilter('all');
                      }}
                      className="inline-flex items-center gap-1 font-medium text-[var(--accent)] hover:underline"
                    >
                      <RotateCcw className="h-3 w-3" />
                      مسح التصفية
                    </button>
                  )}
                </div>
              </div>

              <div className="luxury-panel flex flex-wrap items-center gap-3 rounded-2xl p-4">
                <div className="relative min-w-[200px] flex-1">
                  <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ink-muted)]" />
                  <input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="ابحث بالعنوان أو المؤلف أو السنة..."
                    className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] py-2 pl-3 pr-9 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                  />
                </div>

                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)]"
                >
                  <option value="all">جميع التصنيفات</option>
                  {Array.from(
                    new Set([
                      ...categories.map((c) => c.name.trim()),
                      ...books.map((b) => b.category.trim()),
                    ].filter(Boolean))
                  )
                    .sort((a, b) => a.localeCompare(b, 'ar'))
                    .map((catName) => (
                      <option key={catName} value={catName}>
                        {catName}
                      </option>
                    ))}
                </select>

                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as 'order' | 'updated' | 'title')}
                  className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)]"
                >
                  <option value="order">حسب ترتيب الرف</option>
                  <option value="updated">آخر تعديل</option>
                  <option value="title">أبجدياً</option>
                </select>

                <div className="flex rounded-xl border border-[var(--border-hairline)] p-0.5">
                  <button
                    type="button"
                    onClick={() => setViewMode('table')}
                    className={`rounded-lg p-1.5 ${
                      viewMode === 'table'
                        ? 'bg-[var(--accent)] text-white'
                        : 'text-[var(--ink-muted)]'
                    }`}
                    aria-label="عرض جدولي"
                  >
                    <List className="h-3.5 w-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setViewMode('grid')}
                    className={`rounded-lg p-1.5 ${
                      viewMode === 'grid'
                        ? 'bg-[var(--accent)] text-white'
                        : 'text-[var(--ink-muted)]'
                    }`}
                    aria-label="عرض شبكي"
                  >
                    <Grid className="h-3.5 w-3.5" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => handleExportBooksCsv(filteredBooks)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs font-medium text-[var(--ink)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
                  title="تصدير الكتب المعروضة إلى CSV"
                >
                  <Download className="h-3.5 w-3.5" />
                  CSV
                </button>

                {canEditContent(role) && (
                  <button
                    type="button"
                    onClick={handleCreateUpcomingDraft}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-3 py-2 text-xs font-semibold text-[var(--accent)] transition hover:border-[var(--accent)]"
                  >
                    <Clock className="h-3.5 w-3.5" />
                    إضافة إصدار قريباً
                  </button>
                )}
              </div>

              {canManageAdminActions(role) && (
                <div className="luxury-panel flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
                      <Sparkles className="h-4 w-4" />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-[var(--ink)]">
                        واجهة الكتب المميزة أعلى المكتبة
                      </div>
                      <div className="text-[11px] text-[var(--ink-muted)]">
                        المنشورة المميزة حالياً: <span className="font-mono-num font-semibold text-[var(--ink)]">{featuredPublishedCount}</span> — اضغط على النجمة لتمييز كتاب.
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-[var(--ink-muted)]">الحد الأقصى للعرض:</span>
                    <div className="flex items-center gap-1 rounded-xl border border-[var(--border-hairline)] p-0.5">
                      {[1, 2, 3, 4, 5].map((num) => (
                        <button
                          key={num}
                          type="button"
                          disabled={savingDisplayCfg}
                          onClick={() => void handleSaveFeaturedLimit(num)}
                          className={`h-7 w-7 rounded-lg font-mono-num text-xs font-semibold transition disabled:opacity-50 ${
                            featuredLimit === num
                              ? 'bg-[var(--accent)] text-white shadow-sm'
                              : 'text-[var(--ink-muted)] hover:bg-[var(--surface-elevated)] hover:text-[var(--ink)]'
                          }`}
                          aria-label={`عرض ${num} كتب مميزة`}
                        >
                          {num}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {unseededBuiltinBooks.length > 0 && canEditContent(role) && (
                <div className="luxury-panel brass-hairline-top space-y-3 rounded-2xl p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-bold text-[var(--ink)]">
                        إصدارات أساسية غير مستوردة إلى قاعدة البيانات ({unseededBuiltinBooks.length})
                      </h3>
                      <p className="text-[11px] text-[var(--ink-muted)]">
                        تظهر هذه الكتب وإصدارات «قريباً» حالياً من النسخة الأساسية؛ استوردها لتعديل بياناتها أو إصدارها مباشرة.
                      </p>
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {unseededBuiltinBooks.map((builtin) => {
                      const isUpcoming = builtin.status === 'coming-soon';
                      const busy = importingBookId === builtin.id;
                      return (
                        <div
                          key={builtin.id}
                          className="flex flex-col justify-between gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] p-3"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono-num text-[10px] text-[var(--ink-muted)]">
                                  {builtin.orderNumber}
                                </span>
                                <span
                                  className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                                    isUpcoming
                                      ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                      : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                  }`}
                                >
                                  {isUpcoming ? 'قريباً' : 'متاح'}
                                </span>
                              </div>
                              <div className="mt-1 truncate text-xs font-bold text-[var(--ink)]">
                                {builtin.title}
                              </div>
                              <div className="truncate text-[11px] text-[var(--ink-muted)]">
                                {builtin.author} • {builtin.year}
                              </div>
                            </div>

                            <span
                              className="h-7 w-5 shrink-0 rounded border border-black/15 shadow-sm"
                              style={{
                                background:
                                  theme === 'dark'
                                    ? builtin.coverVisual?.bgDark || '#1b1d21'
                                    : builtin.coverVisual?.bgLight || '#f8f5ee',
                              }}
                              aria-hidden="true"
                            />
                          </div>

                          <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-hairline)] pt-2.5 text-[11px]">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleEditBuiltinBook(builtin)}
                              className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-solid)] px-2.5 py-1.5 font-semibold text-[var(--ink)] transition hover:border-[var(--accent)] disabled:opacity-50"
                            >
                              <Edit3 className="h-3 w-3" />
                              استيراد وتحرير
                            </button>

                            {isUpcoming && canPublishContent(actor.role, actor.canPublish) && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handlePublishBuiltinNow(builtin)}
                                className="btn-brass inline-flex items-center justify-center gap-1 rounded-lg px-2.5 py-1.5 font-semibold disabled:opacity-50"
                              >
                                {busy ? 'جارٍ الإصدار...' : 'إصدار الآن'}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {filteredBooks.length === 0 ? (
                <div className="luxury-panel rounded-2xl py-12 text-center text-sm text-[var(--ink-muted)]">
                  لا توجد كتب مطابقة.
                </div>
              ) : viewMode === 'grid' ? (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {filteredBooks.map((book) => (
                    <div
                      key={book.id}
                      className="luxury-panel flex flex-col overflow-hidden rounded-2xl border border-[var(--border-hairline)]"
                    >
                      <div className="flex gap-3 p-4">
                        <div className="h-24 w-16 shrink-0 overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-elevated)]">
                          {book.coverThumbUrl || book.coverUrl ? (
                            <img
                              src={book.coverThumbUrl || book.coverUrl}
                              alt={book.title}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full items-center justify-center text-[var(--ink-muted)]">
                              <BookOpen className="h-5 w-5" />
                            </div>
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="inline-flex rounded-md border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-2 py-0.5 text-[10px] font-semibold">
                            {STATUS_LABELS_AR[book.status]}
                          </div>

                          <h3 className="mt-1.5 truncate text-sm font-bold text-[var(--ink)]">
                            {book.title}
                          </h3>

                          <p className="truncate text-xs text-[var(--ink-muted)]">
                            {book.author}
                          </p>

                          <p className="mt-1 text-[11px] text-[var(--ink-muted)]">
                            {book.totalPages} صفحة • {book.year}
                          </p>
                        </div>
                      </div>

                      <div className="mt-auto flex items-center justify-between border-t border-[var(--border-hairline)] px-3 py-2 text-xs">
                        <button
                          type="button"
                          onClick={() => void handlePreviewExistingBook(book)}
                          className="inline-flex items-center gap-1 text-[var(--ink-muted)] hover:text-[var(--ink)]"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          معاينة
                        </button>

                        <div className="flex items-center gap-2">
                          {canEditContent(role) && (
                            <button
                              type="button"
                              onClick={() => void handleToggleFeatured(book)}
                              className={`transition ${
                                book.featuredOnHome
                                  ? 'text-amber-500 hover:text-amber-600'
                                  : 'text-[var(--ink-muted)] hover:text-amber-500'
                              }`}
                              title={book.featuredOnHome ? 'إزالة من التميّز' : 'تمييز أعلى المكتبة'}
                              aria-label={book.featuredOnHome ? 'إزالة من التميّز' : 'تمييز أعلى المكتبة'}
                            >
                              <Star
                                className="h-3.5 w-3.5"
                                fill={book.featuredOnHome ? 'currentColor' : 'none'}
                              />
                            </button>
                          )}

                          {canEditContent(role) && (
                            <button
                              type="button"
                              onClick={() => setEditingBook(book)}
                              className="inline-flex items-center gap-1 font-medium text-[var(--accent)]"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                              تعديل
                            </button>
                          )}

                          {canEditContent(role) && (
                            <button
                              type="button"
                              onClick={() => void handleQuickToggleArchive(book)}
                              className="text-[var(--ink-muted)] hover:text-[var(--ink)]"
                              title={book.status === 'archived' ? 'استعادة كمسودة' : 'أرشفة'}
                            >
                              {book.status === 'archived' ? (
                                <RotateCcw className="h-3.5 w-3.5" />
                              ) : (
                                <Archive className="h-3.5 w-3.5" />
                              )}
                            </button>
                          )}

                          {canManageAdminActions(role) && (
                            <button
                              type="button"
                              onClick={() => void handleOpenDeleteBook(book)}
                              className="text-red-600"
                              title="حذف"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="luxury-panel overflow-x-auto rounded-2xl">
                  <table className="w-full min-w-[680px] text-right text-xs">
                    <thead className="border-b border-[var(--border-hairline)] bg-[var(--surface-elevated)] text-[var(--ink-muted)]">
                      <tr>
                        <th className="px-4 py-3 font-semibold">الكتاب</th>
                        <th className="px-4 py-3 font-semibold">التصنيف</th>
                        <th className="px-4 py-3 font-semibold">الحالة</th>
                        <th className="px-4 py-3 font-semibold">الصفحات</th>
                        <th className="px-4 py-3 font-semibold">السنة</th>
                        <th className="px-4 py-3 font-semibold">إجراءات</th>
                      </tr>
                    </thead>

                    <tbody className="divide-y divide-[var(--border-hairline)]">
                      {filteredBooks.map((book) => (
                        <tr key={book.id} className="hover:bg-[var(--surface-elevated)]/60">
                          <td className="px-4 py-3">
                            <div className="font-semibold text-[var(--ink)]">{book.title}</div>
                            <div className="text-[11px] text-[var(--ink-muted)]">
                              {book.author}
                            </div>
                          </td>

                          <td className="px-4 py-3 text-[var(--ink-muted)]">
                            {book.category}
                          </td>

                          <td className="px-4 py-3">
                            <span className="inline-flex rounded-md border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-2 py-0.5 text-[11px] font-medium">
                              {STATUS_LABELS_AR[book.status]}
                            </span>
                          </td>

                          <td className="px-4 py-3 text-[var(--ink-muted)]">
                            {book.totalPages}
                          </td>

                          <td className="px-4 py-3 text-[var(--ink-muted)]">
                            {book.year}
                          </td>

                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => void handlePreviewExistingBook(book)}
                                className="text-[var(--ink-muted)] hover:text-[var(--ink)]"
                                title="معاينة"
                              >
                                <Eye className="h-4 w-4" />
                              </button>

                              {canEditContent(role) && (
                                <button
                                  type="button"
                                  onClick={() => void handleToggleFeatured(book)}
                                  className={`transition ${
                                    book.featuredOnHome
                                      ? 'text-amber-500 hover:text-amber-600'
                                      : 'text-[var(--ink-muted)] hover:text-amber-500'
                                  }`}
                                  title={book.featuredOnHome ? 'إزالة من التميّز' : 'تمييز أعلى المكتبة'}
                                  aria-label={book.featuredOnHome ? 'إزالة من التميّز' : 'تمييز أعلى المكتبة'}
                                >
                                  <Star
                                    className="h-4 w-4"
                                    fill={book.featuredOnHome ? 'currentColor' : 'none'}
                                  />
                                </button>
                              )}

                              {canEditContent(role) && (
                                <button
                                  type="button"
                                  onClick={() => setEditingBook(book)}
                                  className="font-semibold text-[var(--accent)]"
                                >
                                  تحرير
                                </button>
                              )}

                              {canEditContent(role) && (
                                <button
                                  type="button"
                                  onClick={() => void handleQuickToggleArchive(book)}
                                  className="text-[var(--ink-muted)] hover:text-[var(--ink)]"
                                  title={book.status === 'archived' ? 'استعادة كمسودة' : 'أرشفة'}
                                >
                                  {book.status === 'archived' ? (
                                    <RotateCcw className="h-4 w-4" />
                                  ) : (
                                    <Archive className="h-4 w-4" />
                                  )}
                                </button>
                              )}

                              {canManageAdminActions(role) && (
                                <button
                                  type="button"
                                  onClick={() => void handleOpenDeleteBook(book)}
                                  className="text-red-600"
                                  title="حذف"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : section === 'categories' ? (
            <AdminCategoriesPanel
              actor={actor}
              categories={categories}
              books={books}
              errorMessage={sectionErrors.categories}
              onRefresh={loadDashboardData}
              onToast={showToast}
            />
          ) : section === 'authors' ? (
            <AdminAuthorsPanel
              actor={actor}
              authors={authors}
              books={books}
              errorMessage={sectionErrors.authors}
              onRefresh={loadDashboardData}
              onToast={showToast}
            />
          ) : section === 'subscribers' ? (
            <AdminReleaseAlertsPanel
              actor={actor}
              alerts={releaseAlerts}
              subscribers={subscribers}
              books={books}
              alertsError={sectionErrors.alerts}
              subscribersError={sectionErrors.subscribers}
              onRefresh={loadDashboardData}
              onSubscribersChanged={setSubscribers}
              onToast={showToast}
            />
          ) : section === 'analytics' ? (
            <AdminAnalyticsPanel
              events={analyticsEvents}
              books={books}
              loading={loading}
              errorMessage={sectionErrors.analytics}
              onRefresh={loadDashboardData}
            />
          ) : section === 'gmail' ? (
            <AdminGmailPanel email={user?.email || ''} />
          ) : section === 'about' ? (
            <AdminAboutPanel userEmail={user?.email || ''} onToast={showToast} />
          ) : section === 'roles' ? (
            <AdminUsersPanel
              user={user}
              actor={actor}
              ownership={ownership}
              pendingTransfer={pendingTransfer}
              roles={roles}
              invites={invites}
              logs={logs}
              onRefresh={loadDashboardData}
              onOwnershipTransferred={async () => {
                setAccessRefreshKey((k) => k + 1);
              }}
              onToast={showToast}
            />
          ) : (
            <AdminAuditLogsPanel
              actor={actor}
              logs={logs}
              loading={loading}
              errorMessage={sectionErrors.logs}
              onRefresh={loadDashboardData}
              onToast={showToast}
            />
          )}
        </main>
      </div>

      {deleteTarget && (
        <AdminDeleteBookModal
          book={deleteTarget.book}
          pageCount={deleteTarget.pageCount}
          chapterCount={deleteTarget.chapterCount}
          deleting={deleting}
          onConfirmDelete={() => void handleConfirmDelete()}
          onArchiveInstead={() => void handleArchiveInstead()}
          onCancel={() => setDeleteTarget(null)}
        />
      )}

      {/* Mobile Bottom Quick Navigation */}
      <nav
        aria-label="التنقل السريع"
        className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t border-[var(--border-hairline)] bg-[var(--surface-solid)]/95 px-2 pb-[max(0.4rem,env(safe-area-inset-bottom))] pt-1.5 backdrop-blur-md lg:hidden"
      >
        {(
          [
            { id: 'overview' as const, label: 'الرئيسية', icon: LayoutDashboard },
            { id: 'books' as const, label: 'الكتب', icon: BookOpen },
            { id: 'categories' as const, label: 'التصنيفات', icon: FolderOpen },
            { id: 'about' as const, label: 'حول', icon: Info },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = !isEditing && section === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setEditingBook(null);
                setSection(tab.id);
              }}
              className={`flex min-w-[56px] flex-col items-center gap-0.5 rounded-xl px-2 py-1 text-[10px] font-semibold transition ${
                active ? 'text-[var(--accent)]' : 'text-[var(--ink-muted)]'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setSidebarOpen(true)}
          className="flex min-w-[56px] flex-col items-center gap-0.5 rounded-xl px-2 py-1 text-[10px] font-semibold text-[var(--ink-muted)] transition hover:text-[var(--ink)]"
        >
          <MoreHorizontal className="h-4 w-4" />
          <span>المزيد</span>
        </button>
      </nav>

      <AdminCommandPalette
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        navItems={visibleNavItems}
        books={books}
        categories={categories}
        authors={authors}
        canEdit={canEditContent(role)}
        theme={theme}
        onSelectSection={(id) => {
          setEditingBook(null);
          setSection(id as AdminSection);
        }}
        onEditBook={(book) => setEditingBook(book)}
        onNewBook={() => setEditingBook('new')}
        onNewUpcoming={handleCreateUpcomingDraft}
        onRefresh={() => void loadDashboardData()}
        onToggleTheme={onToggleTheme}
        onExitToLibrary={onExitToLibrary}
      />

      {canEditContent(role) && !isEditing && (
        <button
          type="button"
          onClick={() => setEditingBook('new')}
          aria-label="إضافة كتاب جديد"
          title="إضافة كتاب جديد"
          className="btn-brass fixed bottom-20 left-4 z-40 flex h-12 w-12 items-center justify-center rounded-2xl shadow-2xl transition-transform hover:scale-105 active:scale-95 sm:h-14 sm:w-14 lg:bottom-6 lg:left-6"
        >
          <BookOpen className="h-5 w-5 sm:h-6 sm:w-6" />
          <span className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full border-2 border-[var(--canvas)] bg-white text-[var(--accent)] shadow-sm">
            <Plus className="h-3 w-3 stroke-[3]" />
          </span>
        </button>
      )}

      {toast && (
        <div
          dir="rtl"
          className={`fixed bottom-36 left-4 z-[100] max-w-[calc(100vw-2rem)] rounded-xl px-4 py-3 text-xs font-semibold text-white shadow-xl lg:bottom-24 lg:left-6 ${
            toast.kind === 'success'
              ? 'bg-emerald-700'
              : toast.kind === 'error'
              ? 'bg-red-700'
              : 'bg-neutral-800'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}
