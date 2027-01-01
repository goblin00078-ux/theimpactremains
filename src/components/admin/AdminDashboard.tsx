import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Archive,
  ArrowRight,
  BarChart3,
  Bell,
  BookOpen,
  Clock,
  Edit3,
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
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  Sparkles,
  Star,
  Sun,
  Tag,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import type {
  AdminInviteRecord,
  AdminRoleRecord,
  AnalyticsEventRecord,
  AuditLogRecord,
  BookEntitlementRecord,
  BookPurchaseRequestRecord,
  CmsAuthorRecord,
  CmsBookRecord,
  CmsBookStatus,
  CmsCategoryRecord,
  CustomerRecord,
  LibraryBookEntry,
  OwnershipConfigRecord,
  OwnershipTransferRecord,
  ReleaseAlertRecord,
  ReleaseSubscriptionRecord,
  ThemeMode,
} from '../../types';
import { aggregateAnalytics, AUDIT_ACTION_LABELS_AR } from '../../lib/adminAnalytics';
import {
  CoverPatternArtwork,
  getPlaceholderCoverVisual,
  resolveCoverMotifId,
} from '../CoverPatternArtwork';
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
  DEFAULT_SHELVES_PER_PAGE,
  saveLibraryShelvesPerPage,
  saveLibraryShelfPaginationVisibility,
  listAdminInvites,
  listAdminRoles,
  listAllCatalogBooks,
  listAllReleaseAlerts,
  listAnalyticsEvents,
  listAuditLogs,
  listAuthors,
  listBookChapters,
  listBookEntitlements,
  listBookPages,
  listBookPurchaseRequests,
  listCategories,
  listCustomers,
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
import { formatBookPrice, getEffectiveBookPrice, isNewBadgeActive } from '../../lib/bookPricing';
import { isFirestoreNetworkError, isFirestoreQuotaError } from '../../lib/firebase';
import { AdminBookEditor, createEmptyBook } from './AdminBookEditor';
import { AdminDeleteBookModal } from './AdminDeleteBookModal';
import { AdminUsersPanel } from './AdminUsersPanel';
import { AdminCustomersPanel } from './AdminCustomersPanel';
import { AdminCategoriesPanel } from './AdminCategoriesPanel';
import { AdminAuthorsPanel } from './AdminAuthorsPanel';
import { AdminReleaseAlertsPanel } from './AdminReleaseAlertsPanel';
import { AdminAuditLogsPanel } from './AdminAuditLogsPanel';
import { AdminAnalyticsPanel } from './AdminAnalyticsPanel';
import { AdminGmailPanel } from './AdminGmailPanel';
import { AdminAboutPanel } from './AdminAboutPanel';

type AdminSection =
  | 'overview'
  | 'books'
  | 'categories'
  | 'authors'
  | 'customers'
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

interface BookActionsBarProps {
  book: CmsBookRecord;
  canEdit: boolean;
  canDelete: boolean;
  onPreview: () => void;
  onEdit: () => void;
  onToggleFeatured: () => void;
  onToggleArchive: () => void;
  onDelete: () => void;
  fullWidth?: boolean;
}

function BookActionsBar({
  book,
  canEdit,
  canDelete,
  onPreview,
  onEdit,
  onToggleFeatured,
  onToggleArchive,
  onDelete,
  fullWidth = false,
}: BookActionsBarProps) {
  const isArchived = book.status === 'archived';
  const featuredLabel = book.featuredOnHome ? 'إزالة من التميّز' : 'تمييز أعلى المكتبة';
  const archiveLabel = isArchived ? 'استعادة كمسودة' : 'أرشفة الكتاب';

  return (
    <div
      className={`flex flex-wrap items-center gap-1.5 sm:flex-nowrap sm:whitespace-nowrap ${
        fullWidth ? 'w-full justify-between' : 'justify-end'
      }`}
    >
      {canEdit && (
        <button
          type="button"
          onClick={onEdit}
          className="inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[var(--accent)]/35 bg-[var(--accent-soft)] px-2.5 text-xs font-semibold text-[var(--accent)] transition hover:border-[var(--accent)] hover:bg-[var(--accent)] hover:text-white dark:hover:text-[#111316]"
          title="تحرير الكتاب"
          aria-label={`تحرير ${book.title}`}
        >
          <Edit3 className="h-3.5 w-3.5" />
          <span>تحرير</span>
        </button>
      )}

      <div
        className="inline-flex shrink-0 items-center divide-x divide-x-reverse divide-[var(--border-hairline)] overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-elevated)]"
        role="group"
        aria-label={`إجراءات ${book.title}`}
      >
        <button
          type="button"
          onClick={onPreview}
          className="inline-flex h-8 w-8 items-center justify-center text-[var(--ink-muted)] transition hover:bg-[var(--canvas-mid)] hover:text-[var(--ink)]"
          title="معاينة الكتاب"
          aria-label={`معاينة ${book.title}`}
        >
          <Eye className="h-3.5 w-3.5" />
        </button>

        {canEdit && (
          <button
            type="button"
            onClick={onToggleFeatured}
            className={`inline-flex h-8 w-8 items-center justify-center transition ${
              book.featuredOnHome
                ? 'bg-amber-500/12 text-amber-600 hover:bg-amber-500/20 dark:text-amber-400'
                : 'text-[var(--ink-muted)] hover:bg-[var(--canvas-mid)] hover:text-amber-600 dark:hover:text-amber-400'
            }`}
            title={featuredLabel}
            aria-label={featuredLabel}
          >
            <Star
              className="h-3.5 w-3.5"
              fill={book.featuredOnHome ? 'currentColor' : 'none'}
            />
          </button>
        )}

        {canEdit && (
          <button
            type="button"
            onClick={onToggleArchive}
            className={`inline-flex h-8 w-8 items-center justify-center transition ${
              isArchived
                ? 'text-emerald-700 hover:bg-emerald-500/12 dark:text-emerald-400'
                : 'text-[var(--ink-muted)] hover:bg-[var(--canvas-mid)] hover:text-[var(--ink)]'
            }`}
            title={archiveLabel}
            aria-label={archiveLabel}
          >
            {isArchived ? (
              <RotateCcw className="h-3.5 w-3.5" />
            ) : (
              <Archive className="h-3.5 w-3.5" />
            )}
          </button>
        )}

        {canDelete && (
          <button
            type="button"
            onClick={onDelete}
            className="inline-flex h-8 w-8 items-center justify-center text-red-600/80 transition hover:bg-red-500/12 hover:text-red-700 dark:text-red-400/85 dark:hover:text-red-300"
            title="حذف الكتاب"
            aria-label={`حذف ${book.title}`}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </div>
  );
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
  const [accessFetchFailed, setAccessFetchFailed] = useState(false);
  const [roleChecked, setRoleChecked] = useState(false);
  const [accessRefreshKey, setAccessRefreshKey] = useState(0);
  const [acceptingFlow, setAcceptingFlow] = useState(false);
  const [section, setSection] = useState<AdminSection>('overview');
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [books, setBooks] = useState<CmsBookRecord[]>([]);
  const [categories, setCategories] = useState<CmsCategoryRecord[]>([]);
  const [authors, setAuthors] = useState<CmsAuthorRecord[]>([]);
  const [roles, setRoles] = useState<AdminRoleRecord[]>([]);
  const [invites, setInvites] = useState<AdminInviteRecord[]>([]);
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [purchaseRequests, setPurchaseRequests] = useState<BookPurchaseRequestRecord[]>([]);
  const [entitlements, setEntitlements] = useState<BookEntitlementRecord[]>([]);
  const [ownership, setOwnership] = useState<OwnershipConfigRecord | null>(null);
  const [pendingTransfer, setPendingTransfer] = useState<OwnershipTransferRecord | null>(null);
  const [releaseAlerts, setReleaseAlerts] = useState<ReleaseAlertRecord[]>([]);
  const [subscribers, setSubscribers] = useState<ReleaseSubscriptionRecord[]>([]);
  const [analyticsEvents, setAnalyticsEvents] = useState<AnalyticsEventRecord[]>([]);
  const [logs, setLogs] = useState<AuditLogRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [sectionLoading, setSectionLoading] = useState(false);
  const loadedSectionsRef = useRef<Set<string>>(new Set());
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
  const [pricingFilter, setPricingFilter] = useState<'all' | 'free' | 'paid'>('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [sortBy, setSortBy] = useState<'order' | 'updated' | 'title'>('order');
  const [viewMode, setViewMode] = useState<'table' | 'grid'>('table');

  const [featuredLimit, setFeaturedLimit] = useState<number>(DEFAULT_FEATURED_LIMIT);
  const [shelvesPerPage, setShelvesPerPage] = useState<number>(DEFAULT_SHELVES_PER_PAGE);
  const [savingDisplayCfg, setSavingDisplayCfg] = useState(false);
  const [savingShelvesCfg, setSavingShelvesCfg] = useState(false);
  const [showShelfPagination, setShowShelfPagination] = useState(true);
  const [savingShelfPagination, setSavingShelfPagination] = useState(false);
  const [importingBookId, setImportingBookId] = useState<string | null>(null);

  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
    };
  }, []);

  const showToast = useCallback(
    (message: string, kind: 'success' | 'error' | 'info' = 'info') => {
      setToast({ message, kind });
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      toastTimerRef.current = window.setTimeout(() => {
        toastTimerRef.current = null;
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
      setAccessFetchFailed(false);
      setOwnership(null);
      setPendingTransfer(null);
      setRoleChecked(true);
      return;
    }

    setRoleChecked(false);
    setAccessFetchFailed(false);

    void fetchMyAdminAccess(user)
      .then((res) => {
        if (!active) return;

        setAccess(res);
        setAccessFetchFailed(false);
        setOwnership(res.ownership);
        setPendingTransfer(res.pendingTransfer);
        setRoleChecked(true);
      })
      .catch((error: unknown) => {
        console.error('[AdminDashboard] Failed to verify admin access:', error);

        if (!active) return;

        setAccess(null);
        setAccessFetchFailed(true);
        setOwnership(null);
        setPendingTransfer(null);
        setRoleChecked(true);
      });

    return () => {
      active = false;
    };
  }, [authReady, user, accessRefreshKey]);

  const formatLoadErr = useCallback((label: string, reason?: unknown): string => {
    if (isFirestoreQuotaError(reason)) {
      return `تعذر تحميل ${label} مؤقتًا لبلوغ الحد اليومي المجاني للقراءات في Firestore.`;
    }
    if (isFirestoreNetworkError(reason)) {
      return `تعذر تحميل ${label} بسبب انقطاع أو بطء الاتصال بقاعدة البيانات.`;
    }
    return `تعذر تحميل ${label}. يرجى المحاولة مرة أخرى.`;
  }, []);

  const loadSectionData = useCallback(
    async (targetSection: AdminSection, force = false) => {
      if (!actor || !user) return;
      if (!force && loadedSectionsRef.current.has(targetSection)) return;

      const logRejected = (sectionName: string, reason: unknown) => {
        console.error(`[AdminDashboard] Failed to load ${sectionName}:`, reason);
      };

      const needsFetch =
        (targetSection === 'subscribers' && canManageAdminActions(actor.role)) ||
        (targetSection === 'analytics' && canManageAdminActions(actor.role)) ||
        (targetSection === 'logs' && canManageAdminActions(actor.role)) ||
        (targetSection === 'roles' && canManageUsersSection(actor.role)) ||
        (targetSection === 'customers' && canManageUsersSection(actor.role));

      if (!needsFetch) return;

      setSectionLoading(true);
      const patchErrors: Partial<Record<string, string>> = {};
      try {
        if (targetSection === 'subscribers') {
          try {
            const subs = await listReleaseSubscriptions();
            setSubscribers(subs);
            patchErrors.subscribers = undefined;
            loadedSectionsRef.current.add('subscribers');
          } catch (reason) {
            logRejected('subscribers', reason);
            patchErrors.subscribers = formatLoadErr('قائمة المشتركين', reason);
          }
        } else if (targetSection === 'analytics') {
          try {
            const events = await listAnalyticsEvents(90);
            setAnalyticsEvents(events);
            patchErrors.analytics = undefined;
            loadedSectionsRef.current.add('analytics');
          } catch (reason) {
            logRejected('analytics', reason);
            patchErrors.analytics = formatLoadErr('سجل المشاهدات', reason);
          }
        } else if (targetSection === 'logs') {
          try {
            const nextLogs = await listAuditLogs(150);
            setLogs(nextLogs);
            patchErrors.logs = undefined;
            loadedSectionsRef.current.add('logs');
          } catch (reason) {
            logRejected('audit logs', reason);
            patchErrors.logs = formatLoadErr('سجل العمليات', reason);
          }
        } else if (targetSection === 'roles') {
          const shouldLoadLogs =
            canManageAdminActions(actor.role) &&
            (force || !loadedSectionsRef.current.has('logs'));
          const [rolesRes, invitesRes, logsRes] = await Promise.allSettled([
            listAdminRoles(),
            listAdminInvites(),
            shouldLoadLogs ? listAuditLogs(150) : Promise.resolve(null),
          ]);
          let allOk = true;
          if (rolesRes.status === 'fulfilled') {
            setRoles(rolesRes.value);
            patchErrors.roles = undefined;
          } else {
            allOk = false;
            logRejected('admin roles', rolesRes.reason);
            patchErrors.roles = formatLoadErr('الأدوار الإدارية', rolesRes.reason);
          }
          if (invitesRes.status === 'fulfilled') {
            setInvites(invitesRes.value);
            patchErrors.invites = undefined;
          } else {
            allOk = false;
            logRejected('admin invites', invitesRes.reason);
            patchErrors.invites = formatLoadErr('الدعوات', invitesRes.reason);
          }
          if (shouldLoadLogs) {
            if (logsRes.status === 'fulfilled' && logsRes.value !== null) {
              setLogs(logsRes.value);
              patchErrors.logs = undefined;
              loadedSectionsRef.current.add('logs');
            } else if (logsRes.status === 'rejected') {
              logRejected('audit logs', logsRes.reason);
              patchErrors.logs = formatLoadErr('سجل العمليات', logsRes.reason);
            }
          }
          if (allOk) {
            loadedSectionsRef.current.add('roles');
          }
        } else if (targetSection === 'customers') {
          const [customersRes, requestsRes, entitlementsRes] = await Promise.allSettled([
            listCustomers(),
            listBookPurchaseRequests(),
            listBookEntitlements(),
          ]);
          let allOk = true;
          let custErr: string | undefined;
          if (customersRes.status === 'fulfilled') {
            setCustomers(customersRes.value);
          } else {
            allOk = false;
            logRejected('customers', customersRes.reason);
            custErr = formatLoadErr('المستخدمين', customersRes.reason);
          }
          if (requestsRes.status === 'fulfilled') {
            setPurchaseRequests(requestsRes.value);
          } else {
            allOk = false;
            logRejected('purchase requests', requestsRes.reason);
            custErr = custErr || formatLoadErr('طلبات الشراء', requestsRes.reason);
          }
          if (entitlementsRes.status === 'fulfilled') {
            setEntitlements(entitlementsRes.value);
          } else {
            allOk = false;
            logRejected('entitlements', entitlementsRes.reason);
            custErr = custErr || formatLoadErr('صلاحيات الكتب', entitlementsRes.reason);
          }
          patchErrors.customers = custErr;
          if (allOk) {
            loadedSectionsRef.current.add('customers');
          }
        }

        if (Object.keys(patchErrors).length > 0) {
          setSectionErrors((prev) => {
            const next = { ...prev };
            for (const [k, v] of Object.entries(patchErrors)) {
              if (v === undefined) delete next[k];
              else next[k] = v;
            }
            return next;
          });
          if (Object.values(patchErrors).some(Boolean)) {
            showToast('تعذر تحميل بيانات هذا القسم. يرجى المحاولة مرة أخرى.', 'error');
          }
        }
      } finally {
        setSectionLoading(false);
      }
    },
    [actor, user, formatLoadErr, showToast]
  );

  const loadCoreData = useCallback(async () => {
    if (!actor || !user) return;

    setLoading(true);

    const nextErrors: Partial<Record<string, string>> = {};
    const logRejected = (sectionName: string, reason: unknown) => {
      console.error(`[AdminDashboard] Failed to load ${sectionName}:`, reason);
    };

    try {
      const [booksRes, catsRes, authorsRes, alertsRes, displayCfgRes] = await Promise.allSettled([
        listAllCatalogBooks(),
        listCategories(),
        listAuthors({ useCache: false }),
        listAllReleaseAlerts(),
        getLibraryDisplayConfig({ useCache: false }),
      ]);

      if (booksRes.status === 'fulfilled') {
        setBooks(booksRes.value);
      } else {
        logRejected('books', booksRes.reason);
        nextErrors.books = formatLoadErr('قائمة الكتب', booksRes.reason);
      }

      if (catsRes.status === 'fulfilled') {
        setCategories(catsRes.value);
      } else {
        logRejected('categories', catsRes.reason);
        nextErrors.categories = formatLoadErr('التصنيفات', catsRes.reason);
      }

      if (authorsRes.status === 'fulfilled') {
        setAuthors(authorsRes.value);
      } else {
        logRejected('authors', authorsRes.reason);
        nextErrors.authors = formatLoadErr('المؤلفين', authorsRes.reason);
      }

      if (alertsRes.status === 'fulfilled') {
        setReleaseAlerts(alertsRes.value);
      } else {
        logRejected('release alerts', alertsRes.reason);
        nextErrors.alerts = formatLoadErr('تنبيهات الإصدار', alertsRes.reason);
      }

      if (displayCfgRes.status === 'fulfilled') {
        setFeaturedLimit(displayCfgRes.value.featuredLimit);
        setShelvesPerPage(displayCfgRes.value.shelvesPerPage);
        setShowShelfPagination(displayCfgRes.value.showShelfPagination);
      } else {
        logRejected('display config', displayCfgRes.reason);
      }

      setSectionErrors((prev) => ({
        ...prev,
        books: nextErrors.books,
        categories: nextErrors.categories,
        authors: nextErrors.authors,
        alerts: nextErrors.alerts,
      }));

      if (Object.keys(nextErrors).length > 0) {
        showToast('تعذر تحميل بعض أقسام لوحة التحكم. يرجى المحاولة مرة أخرى.', 'error');
      }
    } catch (error) {
      console.error('[AdminDashboard] Unexpected dashboard loading error:', error);
      showToast('حدث خطأ أثناء تحميل لوحة التحكم.', 'error');
    } finally {
      setLoading(false);
    }
  }, [actor, user, formatLoadErr, showToast]);

  const loadDashboardData = useCallback(async () => {
    if (!actor || !user) return;
    await Promise.all([loadCoreData(), loadSectionData(section, true)]);
  }, [actor, user, loadCoreData, loadSectionData, section]);

  useEffect(() => {
    loadedSectionsRef.current.clear();
    if (actor) {
      void loadCoreData();
    }
  }, [actor, loadCoreData]);

  useEffect(() => {
    if (actor) {
      void loadSectionData(section);
    }
  }, [actor, section, loadSectionData]);

  const filteredBooks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    return books
      .filter((b) => {
        // Upcoming (coming-soon) editions live in their dedicated cards section
        // until explicitly published, even after being imported into Firestore.
        if (b.status === 'coming-soon') return false;
        if (statusFilter !== 'all' && b.status !== statusFilter) return false;
        if (pricingFilter === 'paid' && !b.isPaid) return false;
        if (pricingFilter === 'free' && b.isPaid) return false;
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
  }, [books, searchQuery, statusFilter, pricingFilter, categoryFilter, sortBy]);

  const unseededBuiltinBooks = useMemo(
    () => LIBRARY_BOOKS.filter((b) => !books.some((c) => c.id === b.id)),
    [books]
  );

  const upcomingReleaseCards = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const builtinComingSoonIds = new Set(
      LIBRARY_BOOKS.filter((b) => b.status === 'coming-soon').map((b) => b.id)
    );
    type UpcomingCardItem =
      | {
          kind: 'builtin';
          id: string;
          sortOrder: number;
          orderNumber: string;
          isImported: false;
          isBuiltinEdition: boolean;
          isUpcoming: boolean;
          cloudStatus: CmsBookStatus;
          title: string;
          author: string;
          year: string;
          category: string;
          isPaid: boolean;
          builtin: LibraryBookEntry;
        }
      | {
          kind: 'cloud';
          id: string;
          sortOrder: number;
          orderNumber: string;
          isImported: true;
          isBuiltinEdition: boolean;
          isUpcoming: boolean;
          cloudStatus: CmsBookStatus;
          title: string;
          author: string;
          year: string;
          category: string;
          isPaid: boolean;
          book: CmsBookRecord;
        };

    const items: UpcomingCardItem[] = [];
    const seenIds = new Set<string>();

    // Built-in editions not yet saved in Firestore
    for (const builtin of unseededBuiltinBooks) {
      const sortIdx =
        builtin.sortOrder ?? (LIBRARY_BOOKS.findIndex((x) => x.id === builtin.id) + 1);
      seenIds.add(builtin.id);
      items.push({
        kind: 'builtin',
        id: builtin.id,
        sortOrder: Math.max(1, sortIdx),
        orderNumber: builtin.orderNumber || String(Math.max(1, sortIdx)).padStart(2, '0'),
        isImported: false,
        isBuiltinEdition: builtinComingSoonIds.has(builtin.id),
        isUpcoming: builtin.status === 'coming-soon',
        cloudStatus: builtin.status === 'coming-soon' ? 'coming-soon' : 'published',
        title: builtin.title,
        author: builtin.author,
        year: builtin.year,
        category: builtin.category,
        isPaid: Boolean(builtin.isPaid),
        builtin,
      });
    }

    // Firestore editions that are `coming-soon`, plus any unreleased built-in upcoming edition
    // even if its Firestore status was changed to `draft` or `archived`.
    for (const book of books) {
      const isBuiltinUpcoming = builtinComingSoonIds.has(book.id);
      if (book.status === 'published') continue;
      if (book.status !== 'coming-soon' && !isBuiltinUpcoming) continue;
      if (seenIds.has(book.id)) continue;
      seenIds.add(book.id);
      items.push({
        kind: 'cloud',
        id: book.id,
        sortOrder: book.sortOrder,
        orderNumber: book.orderNumber || String(Math.max(1, book.sortOrder)).padStart(2, '0'),
        isImported: true,
        isBuiltinEdition: isBuiltinUpcoming,
        isUpcoming: book.status === 'coming-soon',
        cloudStatus: book.status,
        title: book.title,
        author: book.author,
        year: book.year,
        category: book.category,
        isPaid: Boolean(book.isPaid),
        book,
      });
    }

    return items
      .filter((item) => {
        // Always surface built-in upcoming editions (e.g. الإصدار الثاني، الإصدار الثالث)
        // in 'all' and 'coming-soon' views even if drafted or archived, and in matching status views.
        if (statusFilter === 'published') {
          if (item.cloudStatus !== 'published') return false;
        } else if (statusFilter === 'draft') {
          if (item.cloudStatus !== 'draft') return false;
        } else if (statusFilter === 'archived') {
          if (item.cloudStatus !== 'archived') return false;
        } else if (statusFilter === 'coming-soon') {
          if (!item.isUpcoming && !item.isBuiltinEdition) return false;
        }
        if (pricingFilter === 'paid' && !item.isPaid) return false;
        if (pricingFilter === 'free' && item.isPaid) return false;
        if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
        if (!q) return true;
        return (
          item.title.toLowerCase().includes(q) ||
          item.author.toLowerCase().includes(q) ||
          item.category.toLowerCase().includes(q) ||
          item.id.toLowerCase().includes(q) ||
          item.year.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (sortBy === 'title') return a.title.localeCompare(b.title, 'ar');
        if (sortBy === 'updated' && a.kind === 'cloud' && b.kind === 'cloud') {
          return b.book.updatedAtMs - a.book.updatedAtMs;
        }
        if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
        return a.orderNumber.localeCompare(b.orderNumber, undefined, { numeric: true });
      });
  }, [books, unseededBuiltinBooks, statusFilter, pricingFilter, categoryFilter, searchQuery, sortBy]);

  const unseededCardCount = useMemo(
    () => upcomingReleaseCards.filter((item) => !item.isImported).length,
    [upcomingReleaseCards]
  );
  const cloudUpcomingCardCount = useMemo(
    () => upcomingReleaseCards.filter((item) => item.isImported).length,
    [upcomingReleaseCards]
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
      isPaid: Boolean(builtin.isPaid),
      price: typeof builtin.price === 'number' && Number.isFinite(builtin.price) ? builtin.price : 0,
      currency: builtin.currency || 'SAR',
      whatsappNumber: builtin.whatsappNumber || '',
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
      pdfUrl: builtin.isPaid ? '' : builtin.pdfDownloadUrl || '',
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
    const existing = books.find((b) => b.id === LIBRARY_BOOKS[0].id);
    setEditingBook(existing ?? buildSeedRecordFromBuiltin(LIBRARY_BOOKS[0], 'published'));
  };

  const handleEditBuiltinBook = (builtin: LibraryBookEntry) => {
    if (!actor || !canEditContent(actor.role)) return;
    const existing = books.find((b) => b.id === builtin.id);
    setEditingBook(existing ?? buildSeedRecordFromBuiltin(builtin));
  };

  const handlePublishCloudUpcomingNow = async (book: CmsBookRecord) => {
    if (!actor || !canPublishContent(actor.role, actor.canPublish)) return;
    setImportingBookId(book.id);
    try {
      await updateCatalogBookStatus(actor, book, 'published');
      setBooks((prev) =>
        prev.map((b) => (b.id === book.id ? { ...b, status: 'published' } : b))
      );
      onCatalogChanged();
      showToast(`تم إصدار «${book.title}» ونشره في المكتبة العامة.`, 'success');
    } catch (error) {
      console.error('[AdminDashboard] Failed to publish upcoming cloud book:', error);
      showToast(
        error instanceof Error && error.message
          ? error.message
          : 'تعذر إصدار الكتاب. يرجى المحاولة مرة أخرى.',
        'error'
      );
    } finally {
      setImportingBookId(null);
    }
  };

  const handlePublishBuiltinNow = async (builtin: LibraryBookEntry) => {
    if (!actor || !canPublishContent(actor.role, actor.canPublish)) return;
    const existing = books.find((b) => b.id === builtin.id);
    if (existing) {
      await handlePublishCloudUpcomingNow(existing);
      return;
    }
    setImportingBookId(builtin.id);
    try {
      const record = buildSeedRecordFromBuiltin(builtin, 'published');
      const saved = await saveCatalogBook(actor, record, true);
      setBooks((prev) => [...prev, saved]);
      onCatalogChanged();
      showToast(`تم إصدار «${saved.title}» ونشره في المكتبة العامة.`, 'success');
    } catch (error) {
      console.error('[AdminDashboard] Failed to publish builtin book:', error);
      showToast(
        error instanceof Error && error.message
          ? error.message
          : 'تعذر إصدار الكتاب. يرجى المحاولة مرة أخرى.',
        'error'
      );
    } finally {
      setImportingBookId(null);
    }
  };

  const handleMarkCloudBookComingSoon = async (book: CmsBookRecord) => {
    if (!actor || !canEditContent(actor.role)) return;
    setImportingBookId(book.id);
    try {
      await updateCatalogBookStatus(actor, book, 'coming-soon');
      setBooks((prev) =>
        prev.map((b) => (b.id === book.id ? { ...b, status: 'coming-soon' } : b))
      );
      onCatalogChanged();
      showToast(`تم إظهار «${book.title}» ضمن الإصدارات القادمة (قريباً).`, 'success');
    } catch (error) {
      console.error('[AdminDashboard] Failed to restore coming-soon status:', error);
      showToast(
        error instanceof Error && error.message
          ? error.message
          : 'تعذر تحديث حالة الكتاب. يرجى المحاولة مرة أخرى.',
        'error'
      );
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


  const handleSaveShelfPaginationVisibility = async (nextValue: boolean) => {
    if (!actor || !canManageAdminActions(actor.role) || nextValue === showShelfPagination) return;

    setSavingShelfPagination(true);
    try {
      const saved = await saveLibraryShelfPaginationVisibility(actor, nextValue);
      setShowShelfPagination(saved);
      onCatalogChanged();
      showToast(
        saved ? 'تم إظهار أزرار ترقيم الأرفف.' : 'تم إخفاء أزرار ترقيم الأرفف، ويمكن التنقل بالسحب.',
        'success'
      );
    } catch (error) {
      console.error('[AdminDashboard] Failed to save shelf pagination visibility:', error);
      showToast('تعذر حفظ إعداد إظهار أزرار الترقيم. يرجى المحاولة مرة أخرى.', 'error');
    } finally {
      setSavingShelfPagination(false);
    }
  };

  const handleSaveShelvesPerPage = async (nextValue: number) => {
    if (!actor || !canManageAdminActions(actor.role) || nextValue === shelvesPerPage) return;

    setSavingShelvesCfg(true);
    try {
      const saved = await saveLibraryShelvesPerPage(actor, nextValue);
      setShelvesPerPage(saved);
      onCatalogChanged();
      showToast(`تم تحديث عدد الأرفف في الصفحة إلى ${saved}.`, 'success');
    } catch (error) {
      console.error('[AdminDashboard] Failed to save shelves per page:', error);
      showToast('تعذر حفظ إعدادات الأرفف. يرجى المحاولة مرة أخرى.', 'error');
    } finally {
      setSavingShelvesCfg(false);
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
    if (book.isPaid && actor?.role !== 'super_admin') {
      showToast(
        'حذف الكتب المدفوعة وملفاتها متاح للمالك الأساسي فقط. يمكنك أرشفة الكتاب بدلاً من ذلك.',
        'info'
      );
      return;
    }
    try {
      const chapters = await listBookChapters(book.id).catch((error) => {
        console.error('[AdminDashboard] Failed to load book chapters:', error);
        return [];
      });

      setDeleteTarget({ book, pageCount: book.totalPages || 0, chapterCount: chapters.length });
    } catch (error) {
      console.error('[AdminDashboard] Failed to prepare book deletion:', error);
      setDeleteTarget({ book, pageCount: book.totalPages || 0, chapterCount: 0 });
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
      showToast(
        error instanceof Error && error.message
          ? error.message
          : 'تعذر تغيير حالة الكتاب. يرجى المحاولة مرة أخرى.',
        'error'
      );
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
      showToast(
        error instanceof Error && error.message
          ? error.message
          : 'تعذر أرشفة الكتاب. يرجى المحاولة مرة أخرى.',
        'error'
      );
    } finally {
      setDeleting(false);
    }
  };

  const handlePreviewExistingBook = async (book: CmsBookRecord) => {
    if (book.isPaid && actor?.role !== 'super_admin') {
      showToast(
        'معاينة محتوى الكتب المدفوعة متاحة للمالك الأساسي فقط.',
        'info'
      );
      return;
    }
    try {
      const canUsePublicCache = !book.isPaid && book.status === 'published';
      const [p, c] = await Promise.all([
        listBookPages(book.id, {
          useCache: canUsePublicCache,
          isPaid: Boolean(book.isPaid),
        }),
        listBookChapters(book.id, { useCache: canUsePublicCache }),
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
              className="admin-btn-primary w-full !py-2.5 !text-sm"
            >
              تسجيل الدخول عبر Google
            </button>

            <button
              type="button"
              onClick={onExitToLibrary}
              className="admin-btn w-full !py-2"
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
                    className="admin-btn-primary w-full !py-2.5"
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
                    className="admin-btn-danger w-full border border-red-500/25 !py-2"
                  >
                    رفض الطلب
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={onExitToLibrary}
                className="admin-btn w-full !py-2"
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
                className="admin-btn-primary w-full !py-2.5"
              >
                {acceptingFlow ? 'جارٍ التفعيل...' : 'قبول الدعوة وتفعيل الصلاحية'}
              </button>

              <button
                type="button"
                onClick={onExitToLibrary}
                className="admin-btn w-full !py-2"
              >
                العودة إلى المكتبة العامة
              </button>
            </div>
          </div>
        </div>
      );
    }

    const diagnostic = access?.diagnosticCode;
    const isQuotaError = diagnostic === 'quota_exceeded';
    const isNetworkError = diagnostic === 'network_error';
    const isTempError = isQuotaError || isNetworkError || diagnostic === 'other_error' || accessFetchFailed;

    const statusTitle = isQuotaError
      ? 'خدمة قاعدة البيانات غير متاحة مؤقتًا'
      : isNetworkError
      ? 'تعذر الاتصال بقاعدة البيانات مؤقتًا'
      : isTempError
      ? 'تعذر التحقق من الصلاحية مؤقتًا'
      : 'غير مصرح لك بالوصول';

    const statusMessage = isQuotaError
      ? 'تم بلوغ الحد اليومي المجاني للقراءات في Firestore مؤقتًا، لذلك تعذر التحقق من صلاحية حسابك الآن. لا يعني ذلك فقدان صلاحيتك؛ تُجدد الحصة اليومية تلقائيًا (منتصف الليل بتوقيت المحيط الهادئ)، ويمكنك إعادة المحاولة لاحقًا.'
      : isNetworkError
      ? 'تعذر الوصول إلى Firestore للتحقق من صلاحية الحساب بسبب انقطاع أو بطء الاتصال. يرجى التحقق من الإنترنت وإعادة المحاولة.'
      : isTempError
      ? 'حدث تعذر مؤقت أثناء التحقق من صلاحية الحساب. يرجى المحاولة مرة أخرى بعد قليل.'
      : 'لا تملك صلاحية الدخول إلى لوحة الإدارة.';

    return (
      <div
        dir="rtl"
        className="fixed inset-0 flex items-center justify-center overflow-y-auto quiet-scroll bg-[var(--canvas)] p-5"
      >
        <div className="luxury-panel brass-hairline-top w-full max-w-md rounded-2xl p-8 text-center">
          <div
            className={`mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl ${
              isTempError
                ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                : 'bg-red-500/12 text-red-700 dark:text-red-400'
            }`}
          >
            <Shield className="h-6 w-6" />
          </div>

          <h1 className="text-lg font-bold text-[var(--ink)]">{statusTitle}</h1>

          <p className="mt-2 text-sm leading-relaxed text-[var(--ink-muted)]">
            {statusMessage}
          </p>

          <div className="mt-6 flex flex-col gap-2.5">
            <button
              type="button"
              onClick={async () => {
                if (!isTempError) {
                  try {
                    await user.getIdToken(true);
                  } catch (error) {
                    console.error('[AdminDashboard] Token refresh failed:', error);
                  }
                }

                setAccessRefreshKey((k) => k + 1);
              }}
              className="admin-btn-primary w-full !py-2.5"
            >
              {isTempError ? 'إعادة المحاولة' : 'إعادة التحقق'}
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

  const pendingPurchaseCount = purchaseRequests.filter((r) => r.status === 'pending').length;

  const navItems: Array<{
    id: AdminSection;
    label: string;
    icon: typeof LayoutDashboard;
    show: boolean;
    badge?: number;
  }> = [
    { id: 'overview', label: 'نظرة عامة', icon: LayoutDashboard, show: true },
    { id: 'books', label: 'إدارة الكتب', icon: BookOpen, show: true },
    { id: 'categories', label: 'التصنيفات', icon: FolderOpen, show: true },
    { id: 'authors', label: 'المؤلفون', icon: Users, show: true },
    { id: 'subscribers', label: 'التنبيهات', icon: Bell, show: true },
    { id: 'analytics', label: 'سجل المشاهدات', icon: BarChart3, show: canManageAdminActions(role) },
    {
      id: 'customers',
      label: 'المستخدمون',
      icon: UserCheck,
      show: canManageUsersSection(role),
      badge: pendingPurchaseCount,
    },
    { id: 'roles', label: 'الإدارة والصلاحيات', icon: Shield, show: canManageUsersSection(role) },
    { id: 'logs', label: 'سجل العمليات', icon: History, show: canManageAdminActions(role) },
    { id: 'gmail', label: 'ربط Gmail', icon: Mail, show: role === 'super_admin' && ownership?.ownerUid === user?.uid },
    { id: 'about', label: 'حول', icon: Info, show: true },
  ];

  const isEditing = editingBook !== null;

  return (
    <div dir="rtl" className="fixed inset-0 flex overflow-hidden bg-[var(--canvas)] text-[var(--ink)]">
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <aside
        className={`fixed inset-y-0 right-0 z-50 flex w-64 flex-col border-l border-[var(--border-hairline)] bg-[var(--surface-solid)] transition-transform lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-[var(--border-hairline)] px-5">
          <div>
            <div className="text-sm font-bold text-[var(--ink)]">{LIBRARY_BRAND.title}</div>
            <div className="text-[11px] text-[var(--accent)]">لوحة التحكم الإدارية</div>
          </div>

          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="icon-btn h-8 w-8 rounded-lg lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto quiet-scroll p-3">
          {navItems
            .filter((i) => i.show)
            .map((item) => {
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
                  className={`flex w-full items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                    active
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'text-[var(--ink-muted)] hover:bg-[var(--surface-elevated)] hover:text-[var(--ink)]'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="flex-1 text-right">{item.label}</span>
                  {item.badge && item.badge > 0 ? (
                    <span className="inline-flex min-w-5 items-center justify-center rounded-md bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                      {item.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
        </nav>

        <div className="space-y-2 border-t border-[var(--border-hairline)] p-3 text-xs">
          <div className="rounded-xl bg-[var(--surface-elevated)] px-3 py-2.5">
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
            className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-[var(--ink-muted)] hover:bg-[var(--surface-elevated)] hover:text-[var(--ink)]"
          >
            <ArrowRight className="h-4 w-4" />
            العودة إلى المكتبة العامة
          </button>

          <button
            type="button"
            onClick={() => {
              void onSignOut().catch((error) => {
                console.error('[AdminDashboard] Sign-out failed:', error);
              });
            }}
            className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-red-700 hover:bg-red-500/8 dark:text-red-400"
          >
            <LogOut className="h-4 w-4" />
            تسجيل الخروج
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col overflow-y-auto overflow-x-hidden quiet-scroll">
        <header className="sticky top-0 z-30 flex h-16 w-full min-w-0 shrink-0 items-center justify-between gap-2 overflow-x-hidden border-b border-[var(--border-hairline)] bg-[var(--surface)] px-3 backdrop-blur-md sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="admin-btn-icon lg:hidden"
              aria-label="القائمة"
            >
              <Menu className="h-4 w-4" />
            </button>

            <h1 className="truncate text-sm font-bold text-[var(--ink)] sm:text-base">
              {isEditing
                ? 'محرر الكتاب'
                : navItems.find((n) => n.id === section)?.label || 'لوحة الإدارة'}
            </h1>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {!isEditing && (
              <button
                type="button"
                onClick={() => void loadDashboardData()}
                disabled={loading}
                className="admin-btn-icon"
                aria-label="تحديث البيانات"
                title="تحديث البيانات"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              </button>
            )}

            <button
              type="button"
              onClick={onToggleTheme}
              className="admin-btn-icon"
              aria-label="تبديل المظهر"
              title="تبديل المظهر"
            >
              {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            </button>

            {canEditContent(role) && !isEditing && (
              <button
                type="button"
                onClick={() => setEditingBook('new')}
                className="admin-btn-primary !gap-1.5 !px-3"
                aria-label="إضافة كتاب جديد"
                title="إضافة كتاب جديد"
              >
                <BookOpen className="h-4 w-4 shrink-0" strokeWidth={2} />
                <span className="hidden sm:inline">إضافة كتاب</span>
              </button>
            )}
          </div>
        </header>

        <main className="mx-auto w-full min-w-0 max-w-6xl flex-1 overflow-x-hidden p-3 sm:p-6">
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
              {Object.values(sectionErrors).some(
                (msg) => typeof msg === 'string' && msg.trim().length > 0
              ) && (
                <div
                  role="alert"
                  className="space-y-1 rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-700 dark:text-red-300"
                >
                  {Object.values(sectionErrors)
                    .filter((msg): msg is string =>
                      typeof msg === 'string' && msg.trim().length > 0
                    )
                    .map((msg, idx) => (
                      <div key={idx}>{msg}</div>
                    ))}
                </div>
              )}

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
                      <div className="flex min-h-[152px] flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-[var(--border-hairline)] px-4 py-8 text-center text-xs text-[var(--ink-muted)]">
                        {!loadedSectionsRef.current.has('analytics') ? (
                          <>
                            <span>
                              لتوفير حصة قراءات Firestore، تُحمّل الإحصائيات التفصيلية عند الطلب فقط.
                            </span>
                            <button
                              type="button"
                              disabled={sectionLoading}
                              onClick={() => void loadSectionData('analytics', true)}
                              className="admin-btn text-xs"
                            >
                              {sectionLoading ? 'جارٍ التحميل...' : 'تحميل الإحصائيات'}
                            </button>
                          </>
                        ) : (
                          <span>
                            لا توجد مشاهدات مسجلة في الفترة المختارة بعد. ستظهر الرسوم البيانية تلقائياً مع أول قراءة.
                          </span>
                        )}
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
                        className="admin-btn"
                      >
                        استيراد «يبقى الأثر» إلى CMS
                      </button>

                      <button
                        type="button"
                        onClick={() => setEditingBook('new')}
                        className="admin-btn-primary"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        إضافة كتاب جديد
                      </button>
                    </div>
                  )}
                </div>
              )}

              <div className="grid gap-4 sm:gap-5 lg:grid-cols-2">
                <div className="luxury-panel min-w-0 rounded-2xl p-3.5 sm:p-5">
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

                <div className="luxury-panel min-w-0 rounded-2xl p-3.5 sm:p-5">
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <h3 className="flex items-center gap-1.5 text-sm font-bold text-[var(--ink)]">
                      <Clock className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                      الإصدارات القادمة (لم تصدر بعد)
                    </h3>
                    <button
                      type="button"
                      onClick={() => jumpToBooksWithStatus('coming-soon')}
                      className="text-xs font-medium text-[var(--accent)]"
                    >
                      إدارة الكل
                    </button>
                  </div>

                  {(() => {
                    const builtinUpcomingIds = new Set(
                      LIBRARY_BOOKS.filter((b) => b.status === 'coming-soon').map((b) => b.id)
                    );
                    const overviewUpcoming = [
                      ...unseededBuiltinBooks
                        .filter((b) => b.status === 'coming-soon')
                        .map((builtin) => ({
                          kind: 'builtin' as const,
                          id: builtin.id,
                          title: builtin.title,
                          orderNumber: builtin.orderNumber,
                          author: builtin.author,
                          year: builtin.year,
                          cloudStatus: 'coming-soon' as CmsBookStatus,
                          builtin,
                        })),
                      ...books
                        .filter(
                          (b) =>
                            b.status === 'coming-soon' ||
                            (builtinUpcomingIds.has(b.id) && b.status !== 'published')
                        )
                        .map((book) => ({
                          kind: 'cloud' as const,
                          id: book.id,
                          title: book.title,
                          orderNumber: book.orderNumber,
                          author: book.author,
                          year: book.year,
                          cloudStatus: book.status,
                          book,
                        })),
                    ];
                    if (overviewUpcoming.length === 0) {
                      return (
                        <div className="py-6 text-center text-xs text-[var(--ink-muted)]">
                          لا توجد إصدارات قادمة حالياً.
                        </div>
                      );
                    }
                    return (
                      <div className="space-y-2.5">
                        {overviewUpcoming.slice(0, 6).map((item) => {
                          const pv =
                            item.kind === 'builtin'
                              ? {
                                  bg:
                                    theme === 'dark'
                                      ? item.builtin.coverVisual.bgDark
                                      : item.builtin.coverVisual.bgLight,
                                  foilTop: item.builtin.coverVisual.foilTop,
                                  motifId: resolveCoverMotifId({
                                    customColor: item.builtin.customColor,
                                    swatchHex: item.builtin.palette?.swatchHex,
                                    motif: item.builtin.coverVisual?.motif,
                                  }),
                                }
                              : getPlaceholderCoverVisual({
                                  themeKey: item.book.themeKey,
                                  customColor: item.book.customColor,
                                  theme,
                                });
                          const thumb =
                            item.kind === 'cloud'
                              ? item.book.coverThumbUrl || item.book.coverUrl
                              : '';
                          return (
                            <div
                              key={item.id}
                              className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2"
                            >
                              <div className="flex min-w-0 items-center gap-2.5">
                                {thumb ? (
                                  <img
                                    src={thumb}
                                    alt={item.title}
                                    className="h-10 w-7 shrink-0 rounded border border-black/15 object-cover shadow-sm"
                                  />
                                ) : (
                                  <div
                                    className="relative h-10 w-7 shrink-0 overflow-hidden rounded border border-black/15 shadow-sm"
                                    style={{ background: pv.bg }}
                                  >
                                    <CoverPatternArtwork
                                      motifId={pv.motifId}
                                      color={pv.foilTop}
                                      className="pointer-events-none absolute inset-0 h-full w-full opacity-45"
                                    />
                                  </div>
                                )}
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <span className="font-mono-num text-[10px] text-[var(--ink-muted)]">
                                      {item.orderNumber}
                                    </span>
                                    <span className="truncate text-sm font-semibold text-[var(--ink)]">
                                      {item.title}
                                    </span>
                                  </div>
                                  <div className="text-[11px] text-[var(--ink-muted)]">
                                    {item.kind === 'builtin'
                                      ? 'أساسي (غير مستورد)'
                                      : `${STATUS_LABELS_AR[item.cloudStatus]} • في القاعدة`}{' '}
                                    • {item.year}
                                  </div>
                                </div>
                              </div>

                              {canEditContent(role) && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (item.kind === 'builtin') {
                                      handleEditBuiltinBook(item.builtin);
                                    } else {
                                      setEditingBook(item.book);
                                    }
                                  }}
                                  className="shrink-0 rounded-lg px-2.5 py-1 text-xs font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)]"
                                >
                                  تحرير
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    );
                  })()}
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
            <div className="w-full min-w-0 space-y-5">
              {sectionErrors.books && (
                <div
                  role="alert"
                  className="rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-700 dark:text-red-300"
                >
                  {sectionErrors.books}
                </div>
              )}
              <div className="luxury-panel flex w-full min-w-0 flex-col gap-2.5 rounded-2xl p-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3 sm:p-4">
                <div className="relative w-full min-w-0 sm:min-w-[200px] sm:flex-1">
                  <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ink-muted)]" />
                  <input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="ابحث بالعنوان أو المؤلف أو السنة..."
                    className="w-full min-w-0 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] py-2 pl-3 pr-9 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                  />
                </div>

                <div className="grid w-full min-w-0 grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value as 'all' | CmsBookStatus)}
                    className="w-full min-w-0 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-2.5 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)] sm:w-auto sm:px-3 sm:py-1.5"
                  >
                    <option value="all">جميع الحالات</option>
                    <option value="published">منشور</option>
                    <option value="draft">مسودة</option>
                    <option value="coming-soon">قريباً</option>
                    <option value="archived">مؤرشف</option>
                  </select>

                  <select
                    value={pricingFilter}
                    onChange={(e) => setPricingFilter(e.target.value as 'all' | 'free' | 'paid')}
                    className="w-full min-w-0 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-2.5 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)] sm:w-auto sm:px-3 sm:py-1.5"
                  >
                    <option value="all">الكل (مجاني ومدفوع)</option>
                    <option value="free">مجاني فقط</option>
                    <option value="paid">مدفوع فقط</option>
                  </select>

                  <select
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value)}
                    className="w-full min-w-0 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-2.5 py-2 text-xs text-[var(--ink)] sm:w-auto sm:px-3"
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
                    className="w-full min-w-0 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-2.5 py-2 text-xs text-[var(--ink)] sm:w-auto sm:px-3"
                  >
                    <option value="order">حسب ترتيب الرف</option>
                    <option value="updated">آخر تعديل</option>
                    <option value="title">أبجدياً</option>
                  </select>
                </div>

                <div className="flex w-full min-w-0 flex-wrap items-center justify-between gap-2 sm:w-auto sm:justify-start">
                  <div className="flex shrink-0 items-center rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] p-0.5">
                    <button
                      type="button"
                      onClick={() => setViewMode('table')}
                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                        viewMode === 'table'
                          ? 'bg-[var(--accent)] text-white dark:text-[#111316]'
                          : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                      }`}
                      aria-label="عرض قائمة"
                      title="عرض قائمة"
                    >
                      <List className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">قائمة</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setViewMode('grid')}
                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                        viewMode === 'grid'
                          ? 'bg-[var(--accent)] text-white dark:text-[#111316]'
                          : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                      }`}
                      aria-label="عرض شبكي"
                      title="عرض شبكي"
                    >
                      <Grid className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">شبكة</span>
                    </button>
                  </div>

                  {canEditContent(role) && (
                    <button
                      type="button"
                      onClick={handleCreateUpcomingDraft}
                      className="admin-btn min-w-0 flex-1 sm:flex-none"
                    >
                      <Clock className="h-3.5 w-3.5 shrink-0" />
                      <span>إضافة إصدار قريباً</span>
                    </button>
                  )}
                </div>
              </div>

              {canManageAdminActions(role) && (
                <div className="luxury-panel flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-2xl px-3.5 py-3 sm:px-4">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
                      <Sparkles className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[var(--ink)]">
                        واجهة الكتب المميزة أعلى المكتبة
                      </div>
                      <div className="text-[11px] text-[var(--ink-muted)]">
                        المنشورة المميزة حالياً: <span className="font-mono-num font-semibold text-[var(--ink)]">{featuredPublishedCount}</span> — اضغط على النجمة لتمييز كتاب.
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] text-[var(--ink-muted)]">الحد الأقصى للعرض:</span>
                    <div className="flex flex-wrap items-center gap-1 rounded-xl border border-[var(--border-hairline)] p-0.5">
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

              {canManageAdminActions(role) && (
                <div className="luxury-panel flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-2xl px-3.5 py-3 sm:px-4">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
                      <Grid className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[var(--ink)]">
                        عدد الأرفف في الصفحة الواحدة
                      </div>
                      <div className="text-[11px] text-[var(--ink-muted)]">
                        اختر عدد الأرفف الظاهرة قبل الانتقال للصفحة التالية.
                      </div>
                    </div>
                  </div>

                  <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                    <span className="text-[11px] text-[var(--ink-muted)]">عدد الأرفف:</span>
                    <div className="flex flex-wrap items-center gap-1 rounded-xl border border-[var(--border-hairline)] p-0.5">
                      {[1, 2, 3, 4, 5, 6, 7].map((num) => (
                        <button
                          key={num}
                          type="button"
                          disabled={savingShelvesCfg}
                          onClick={() => void handleSaveShelvesPerPage(num)}
                          className={`h-7 w-7 rounded-lg font-mono-num text-xs font-semibold transition disabled:opacity-50 ${
                            shelvesPerPage === num
                              ? 'bg-[var(--accent)] text-white shadow-sm'
                              : 'text-[var(--ink-muted)] hover:bg-[var(--surface-elevated)] hover:text-[var(--ink)]'
                          }`}
                          aria-label={`عرض ${num} أرفف في الصفحة`}
                        >
                          {num}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}


              {canManageAdminActions(role) && (
                <div className="luxury-panel flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-2xl px-3.5 py-3 sm:px-4">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
                      <Grid className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[var(--ink)]">
                        إظهار أزرار ترقيم الأرفف
                      </div>
                      <div className="text-[11px] text-[var(--ink-muted)]">
                        عند الإخفاء يظل التنقل بين صفحات الأرفف متاحًا بالسحب على الجوال.
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={savingShelfPagination}
                    onClick={() => void handleSaveShelfPaginationVisibility(!showShelfPagination)}
                    aria-pressed={showShelfPagination}
                    className={`shrink-0 rounded-xl border px-4 py-2 text-xs font-bold transition disabled:opacity-50 ${
                      showShelfPagination
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'border-[var(--border-hairline)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {savingShelfPagination ? 'جارٍ الحفظ...' : showShelfPagination ? 'الأزرار ظاهرة' : 'الأزرار مخفية'}
                  </button>
                </div>
              )}

              {upcomingReleaseCards.length > 0 && (
                <div className="luxury-panel brass-hairline-top space-y-3 rounded-2xl p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-bold text-[var(--ink)]">
                        {unseededCardCount > 0 && cloudUpcomingCardCount > 0
                          ? `الإصدارات القادمة وغير المستوردة (${upcomingReleaseCards.length})`
                          : unseededCardCount > 0
                          ? `إصدارات أساسية غير مستوردة إلى قاعدة البيانات (${unseededCardCount})`
                          : `الإصدارات القادمة (قريباً) (${cloudUpcomingCardCount})`}
                      </h3>
                      <p className="text-[11px] text-[var(--ink-muted)]">
                        {unseededCardCount > 0 && cloudUpcomingCardCount > 0
                          ? 'تبقى إصدارات «قريباً» هنا حتى بعد استيرادها وتحرير بياناتها في قاعدة البيانات، ولا تنتقل إلى جدول الكتب الرئيسي إلا بعد إصدارها فعلياً.'
                          : unseededCardCount > 0
                          ? 'تظهر هذه الكتب وإصدارات «قريباً» حالياً من النسخة الأساسية؛ استوردها لتعديل بياناتها أو إصدارها مباشرة، وتبقى إصدارات «قريباً» في هذا القسم حتى إصدارها.'
                          : 'هذه الإصدارات محفوظة ومرتبطة بقاعدة البيانات ويمكنك تعديلها بحرية، وتظل هنا حتى إصدارها فعلياً.'}
                      </p>
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {upcomingReleaseCards.map((item) => {
                      const busy = importingBookId === item.id;
                      const previewVisual =
                        item.kind === 'builtin'
                          ? {
                              bg:
                                theme === 'dark'
                                  ? item.builtin.coverVisual?.bgDark || '#1b1d21'
                                  : item.builtin.coverVisual?.bgLight || '#3a2c1c',
                              foilTop: item.builtin.coverVisual?.foilTop || '#edd39e',
                              motifId: resolveCoverMotifId({
                                customColor: item.builtin.customColor,
                                swatchHex: item.builtin.palette?.swatchHex,
                                motif: item.builtin.coverVisual?.motif,
                              }),
                            }
                          : getPlaceholderCoverVisual({
                              themeKey: item.book.themeKey,
                              customColor: item.book.customColor,
                              theme,
                            });
                      const coverThumb =
                        item.kind === 'cloud'
                          ? item.book.coverThumbUrl || item.book.coverUrl
                          : '';

                      return (
                        <div
                          key={item.id}
                          className="flex min-w-0 flex-col justify-between gap-3 overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] p-3"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono-num text-[10px] text-[var(--ink-muted)]">
                                  {item.orderNumber}
                                </span>
                                <span
                                  className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                                    item.cloudStatus === 'published'
                                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                      : item.cloudStatus === 'coming-soon'
                                      ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                      : 'bg-slate-500/15 text-slate-700 dark:text-slate-300'
                                  }`}
                                >
                                  {STATUS_LABELS_AR[item.cloudStatus]}
                                </span>
                                <span
                                  className={`rounded-md border px-1.5 py-0.5 text-[9px] font-medium ${
                                    item.isImported
                                      ? 'border-emerald-500/25 bg-emerald-500/8 text-emerald-700 dark:text-emerald-300'
                                      : 'border-[var(--border-hairline)] bg-[var(--surface-solid)] text-[var(--ink-muted)]'
                                  }`}
                                >
                                  {item.isImported ? 'في القاعدة' : 'أساسي'}
                                </span>
                              </div>
                              <div className="mt-1.5 truncate text-xs font-bold text-[var(--ink)]">
                                {item.title}
                              </div>
                              <div className="truncate text-[11px] text-[var(--ink-muted)]">
                                {item.author} • {item.year}
                              </div>
                            </div>

                            {coverThumb ? (
                              <img
                                src={coverThumb}
                                alt={item.title}
                                className="h-14 w-10 shrink-0 rounded-[4px] border border-black/15 object-cover shadow-sm"
                              />
                            ) : (
                              <div
                                className="relative flex h-14 w-10 shrink-0 flex-col items-center justify-center overflow-hidden rounded-[4px] border border-black/15 shadow-sm"
                                style={{
                                  background: `radial-gradient(ellipse 90% 60% at 50% 0%, rgba(255,255,255,0.14) 0%, transparent 62%), ${previewVisual.bg}`,
                                }}
                                aria-hidden="true"
                              >
                                <div
                                  className="pointer-events-none absolute inset-[2px] rounded-[2px] border border-dashed"
                                  style={{ borderColor: `${previewVisual.foilTop}66` }}
                                />
                                <CoverPatternArtwork
                                  motifId={previewVisual.motifId}
                                  color={previewVisual.foilTop}
                                  className="pointer-events-none absolute inset-0 h-full w-full opacity-45"
                                />
                              </div>
                            )}
                          </div>

                          {(canEditContent(role) ||
                            (item.isUpcoming && canPublishContent(actor.role, actor.canPublish))) && (
                            <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-hairline)] pt-2.5 text-[11px]">
                              {canEditContent(role) && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => {
                                    if (item.kind === 'builtin') {
                                      handleEditBuiltinBook(item.builtin);
                                    } else {
                                      setEditingBook(item.book);
                                    }
                                  }}
                                  className="admin-btn flex-1"
                                >
                                  <Edit3 className="h-3 w-3" />
                                  {item.isImported ? 'تحرير' : 'استيراد وتحرير'}
                                </button>
                              )}

                              {item.kind === 'cloud' &&
                                (item.cloudStatus === 'draft' || item.cloudStatus === 'archived') &&
                                canEditContent(role) && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void handleMarkCloudBookComingSoon(item.book)}
                                    className="admin-btn text-amber-700 hover:border-amber-500/40 dark:text-amber-300"
                                  >
                                    <Clock className="h-3 w-3" />
                                    إظهار كـ قريباً
                                  </button>
                                )}

                              {item.cloudStatus !== 'published' && canPublishContent(actor.role, actor.canPublish) && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => {
                                    if (item.kind === 'builtin') {
                                      void handlePublishBuiltinNow(item.builtin);
                                    } else {
                                      void handlePublishCloudUpcomingNow(item.book);
                                    }
                                  }}
                                  className="admin-btn-primary"
                                >
                                  {busy ? 'جارٍ الإصدار...' : 'إصدار الآن'}
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {statusFilter === 'coming-soon' ? (
                upcomingReleaseCards.length === 0 ? (
                  <div className="luxury-panel rounded-2xl py-12 text-center text-sm text-[var(--ink-muted)]">
                    لا توجد إصدارات قادمة مطابقة.
                  </div>
                ) : null
              ) : filteredBooks.length === 0 ? (
                <div className="luxury-panel rounded-2xl py-12 text-center text-sm text-[var(--ink-muted)]">
                  لا توجد كتب مطابقة.
                </div>
              ) : viewMode === 'grid' ? (
                <div className="grid min-w-0 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {filteredBooks.map((book) => (
                    <div
                      key={book.id}
                      className="luxury-panel flex min-w-0 flex-col overflow-hidden rounded-2xl border border-[var(--border-hairline)]"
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
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="inline-flex rounded-md border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-2 py-0.5 text-[10px] font-semibold">
                              {STATUS_LABELS_AR[book.status]}
                            </span>
                            {isNewBadgeActive(book) && (
                              <span className="inline-flex items-center gap-0.5 rounded-md border border-emerald-600/35 bg-emerald-500/12 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800 dark:text-emerald-300">
                                <Sparkles className="h-2.5 w-2.5" />
                                جديد
                              </span>
                            )}
                            {(() => {
                              const eff = getEffectiveBookPrice(book);
                              return (
                                <>
                                  {eff.promoActive && (
                                    <span className="inline-flex items-center gap-0.5 rounded-md border border-rose-600/35 bg-rose-500/12 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 dark:text-rose-300">
                                      <Tag className="h-2.5 w-2.5" />
                                      {eff.promoLabel}
                                    </span>
                                  )}
                                  {book.isPaid && (
                                    <span className="inline-flex items-center gap-1 rounded-md border border-amber-600/35 bg-amber-500/12 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:border-amber-400/35 dark:text-amber-300">
                                      <span className="font-mono-num">
                                        {formatBookPrice(eff.currentPrice, book.currency)}
                                      </span>
                                      {eff.hasDiscount && (
                                        <span className="font-mono-num font-normal text-[var(--ink-muted)] line-through">
                                          {formatBookPrice(eff.originalPrice, book.currency)}
                                        </span>
                                      )}
                                    </span>
                                  )}
                                </>
                              );
                            })()}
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

                      <div className="mt-auto border-t border-[var(--border-hairline)] bg-[var(--surface-elevated)]/40 px-3 py-2.5">
                        <BookActionsBar
                          book={book}
                          canEdit={canEditContent(role)}
                          canDelete={canManageAdminActions(role)}
                          onPreview={() => void handlePreviewExistingBook(book)}
                          onEdit={() => setEditingBook(book)}
                          onToggleFeatured={() => void handleToggleFeatured(book)}
                          onToggleArchive={() => void handleQuickToggleArchive(book)}
                          onDelete={() => void handleOpenDeleteBook(book)}
                          fullWidth
                        />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <>
                  {/* Mobile native card list (zero horizontal scroll) */}
                  <div className="min-w-0 space-y-3 md:hidden">
                    {filteredBooks.map((book) => (
                      <div
                        key={book.id}
                        className={`luxury-panel flex min-w-0 flex-col overflow-hidden rounded-2xl border border-[var(--border-hairline)] ${
                          book.isPaid ? 'bg-amber-500/[0.03]' : ''
                        }`}
                      >
                        <div className="flex min-w-0 gap-3 p-3.5">
                          <div className="h-20 w-14 shrink-0 overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-elevated)]">
                            {book.coverThumbUrl || book.coverUrl ? (
                              <img
                                src={book.coverThumbUrl || book.coverUrl}
                                alt={book.title}
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <div className="flex h-full items-center justify-center text-[var(--ink-muted)]">
                                <BookOpen className="h-4 w-4" />
                              </div>
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="inline-flex rounded-md border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-2 py-0.5 text-[10px] font-semibold">
                                {STATUS_LABELS_AR[book.status]}
                              </span>
                              {isNewBadgeActive(book) && (
                                <span className="inline-flex items-center gap-0.5 rounded-md border border-emerald-600/35 bg-emerald-500/12 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800 dark:text-emerald-300">
                                  جديد
                                </span>
                              )}
                              {(() => {
                                const eff = getEffectiveBookPrice(book);
                                return (
                                  <>
                                    {eff.promoActive && (
                                      <span className="inline-flex items-center gap-0.5 rounded-md border border-rose-600/35 bg-rose-500/12 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 dark:text-rose-300">
                                        {eff.promoLabel}
                                      </span>
                                    )}
                                    {book.isPaid ? (
                                      <span className="font-mono-num inline-flex items-center gap-1 rounded-md border border-amber-600/35 bg-amber-500/12 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:border-amber-400/35 dark:text-amber-300">
                                        {formatBookPrice(eff.currentPrice, book.currency)}
                                        {eff.hasDiscount && (
                                          <span className="font-normal text-[var(--ink-muted)] line-through">
                                            {formatBookPrice(eff.originalPrice, book.currency)}
                                          </span>
                                        )}
                                      </span>
                                    ) : (
                                      <span className="text-[10px] text-[var(--ink-muted)]">مجاني</span>
                                    )}
                                  </>
                                );
                              })()}
                            </div>
                            <h3 className="mt-1.5 truncate text-sm font-bold text-[var(--ink)]">
                              {book.title}
                            </h3>
                            <p className="truncate text-xs text-[var(--ink-muted)]">
                              {book.author}
                            </p>
                            <p className="mt-0.5 truncate text-[11px] text-[var(--ink-muted)]">
                              {book.category} • {book.totalPages} ص • {book.year}
                            </p>
                          </div>
                        </div>
                        <div className="border-t border-[var(--border-hairline)] bg-[var(--surface-elevated)]/40 px-3 py-2">
                          <BookActionsBar
                            book={book}
                            canEdit={canEditContent(role)}
                            canDelete={canManageAdminActions(role)}
                            onPreview={() => void handlePreviewExistingBook(book)}
                            onEdit={() => setEditingBook(book)}
                            onToggleFeatured={() => void handleToggleFeatured(book)}
                            onToggleArchive={() => void handleQuickToggleArchive(book)}
                            onDelete={() => void handleOpenDeleteBook(book)}
                            fullWidth
                          />
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Desktop table view */}
                  <div className="luxury-panel hidden overflow-x-auto rounded-2xl md:block">
                    <table className="w-full min-w-[780px] text-right text-xs">
                    <thead className="border-b border-[var(--border-hairline)] bg-[var(--surface-elevated)] text-[var(--ink-muted)]">
                      <tr>
                        <th className="px-4 py-3 font-semibold">الكتاب</th>
                        <th className="px-4 py-3 font-semibold">التصنيف</th>
                        <th className="px-4 py-3 font-semibold">الحالة</th>
                        <th className="px-4 py-3 font-semibold">السعر</th>
                        <th className="px-4 py-3 font-semibold">الصفحات</th>
                        <th className="px-4 py-3 font-semibold">السنة</th>
                        <th className="px-4 py-3 text-left font-semibold">الإجراءات</th>
                      </tr>
                    </thead>

                    <tbody className="divide-y divide-[var(--border-hairline)]">
                      {filteredBooks.map((book) => (
                        <tr
                          key={book.id}
                          className={`transition-colors hover:bg-[var(--surface-elevated)]/70 ${
                            book.isPaid ? 'bg-amber-500/[0.03]' : ''
                          }`}
                        >
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-3">
                              <div className="h-11 w-8 shrink-0 overflow-hidden rounded-md border border-[var(--border-hairline)] bg-[var(--surface-elevated)]">
                                {book.coverThumbUrl || book.coverUrl ? (
                                  <img
                                    src={book.coverThumbUrl || book.coverUrl}
                                    alt={book.title}
                                    className="h-full w-full object-cover"
                                  />
                                ) : (
                                  <div className="flex h-full items-center justify-center text-[var(--ink-muted)]">
                                    <BookOpen className="h-3.5 w-3.5" />
                                  </div>
                                )}
                              </div>
                              <div className="min-w-0">
                                <div className="truncate font-semibold text-[var(--ink)]">
                                  {book.title}
                                </div>
                                <div className="truncate text-[11px] text-[var(--ink-muted)]">
                                  {book.author}
                                </div>
                              </div>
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

                          <td className="px-4 py-3">
                            <div className="flex flex-wrap items-center gap-1">
                              {book.isPaid ? (() => {
                                const eff = getEffectiveBookPrice(book);
                                return (
                                  <>
                                    <span className="font-mono-num inline-flex rounded-md border border-amber-600/35 bg-amber-500/12 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:border-amber-400/35 dark:text-amber-300">
                                      {formatBookPrice(eff.currentPrice, book.currency)}
                                    </span>
                                    {eff.hasDiscount && (
                                      <span className="font-mono-num text-[10px] text-[var(--ink-muted)] line-through">
                                        {formatBookPrice(eff.originalPrice, book.currency)}
                                      </span>
                                    )}
                                    {eff.promoActive && (
                                      <span className="inline-flex items-center gap-0.5 rounded-md border border-rose-600/35 bg-rose-500/12 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 dark:text-rose-300">
                                        {eff.promoLabel}
                                      </span>
                                    )}
                                  </>
                                );
                              })() : (
                                <span className="text-[11px] text-[var(--ink-muted)]">مجاني</span>
                              )}
                              {isNewBadgeActive(book) && (
                                <span className="inline-flex items-center gap-0.5 rounded-md border border-emerald-600/35 bg-emerald-500/12 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800 dark:text-emerald-300">
                                  جديد
                                </span>
                              )}
                            </div>
                          </td>

                          <td className="font-mono-num px-4 py-3 text-[var(--ink-muted)]">
                            {book.totalPages}
                          </td>

                          <td className="font-mono-num px-4 py-3 text-[var(--ink-muted)]">
                            {book.year}
                          </td>

                          <td className="px-4 py-3">
                            <BookActionsBar
                              book={book}
                              canEdit={canEditContent(role)}
                              canDelete={canManageAdminActions(role)}
                              onPreview={() => void handlePreviewExistingBook(book)}
                              onEdit={() => setEditingBook(book)}
                              onToggleFeatured={() => void handleToggleFeatured(book)}
                              onToggleArchive={() => void handleQuickToggleArchive(book)}
                              onDelete={() => void handleOpenDeleteBook(book)}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                </>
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
              onEditBook={(book) => setEditingBook(book)}
              onToast={showToast}
            />
          ) : section === 'analytics' ? (
            <AdminAnalyticsPanel
              events={analyticsEvents}
              books={books}
              loading={loading || sectionLoading}
              errorMessage={sectionErrors.analytics}
              onRefresh={loadDashboardData}
            />
          ) : section === 'gmail' ? (
            <AdminGmailPanel email={user?.email || ''} />
          ) : section === 'about' ? (
            <AdminAboutPanel userEmail={user?.email || ''} onToast={showToast} />
          ) : section === 'customers' ? (
            <AdminCustomersPanel
              actor={actor}
              customers={customers}
              purchaseRequests={purchaseRequests}
              entitlements={entitlements}
              books={books}
              errorMessage={sectionErrors.customers}
              onRefresh={loadDashboardData}
              onToast={showToast}
            />
          ) : section === 'roles' ? (
            <div className="space-y-4">
              {(sectionErrors.roles || sectionErrors.invites) && (
                <div
                  role="alert"
                  className="space-y-1 rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-700 dark:text-red-300"
                >
                  {sectionErrors.roles && <div>{sectionErrors.roles}</div>}
                  {sectionErrors.invites && <div>{sectionErrors.invites}</div>}
                </div>
              )}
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
            </div>
          ) : (
            <AdminAuditLogsPanel
              actor={actor}
              logs={logs}
              loading={loading || sectionLoading}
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

      {toast && (
        <div
          dir="rtl"
          className={`fixed bottom-4 inset-x-3 z-[100] break-words rounded-xl px-4 py-3 text-xs font-semibold text-white shadow-xl sm:bottom-5 sm:left-5 sm:right-auto sm:max-w-sm ${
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
