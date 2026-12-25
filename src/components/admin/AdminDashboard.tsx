import { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Archive,
  ArrowRight,
  BarChart3,
  Bell,
  BookOpen,
  Check,
  Copy,
  Edit3,
  Eye,
  FolderOpen,
  Grid,
  History,
  LayoutDashboard,
  List,
  LogOut,
  Menu,
  Moon,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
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
  deleteCatalogBookAndFiles,
  fetchMyAdminAccess,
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
  STATUS_LABELS_AR,
  updateCatalogBookStatus,
  type AdminActor,
  type ResolvedAdminAccess,
} from '../../lib/cmsService';
import { convertCmsBookToLibraryEntry, LIBRARY_BRAND, LIBRARY_BOOKS } from '../../data/library';
import { AdminBookEditor } from './AdminBookEditor';
import { AdminDeleteBookModal } from './AdminDeleteBookModal';
import { AdminUsersPanel } from './AdminUsersPanel';
import { AdminCategoriesPanel } from './AdminCategoriesPanel';
import { AdminAuthorsPanel } from './AdminAuthorsPanel';
import { AdminReleaseAlertsPanel } from './AdminReleaseAlertsPanel';
import { AdminAuditLogsPanel } from './AdminAuditLogsPanel';
import { AdminAnalyticsPanel } from './AdminAnalyticsPanel';

type AdminSection =
  | 'overview'
  | 'books'
  | 'categories'
  | 'authors'
  | 'roles'
  | 'subscribers'
  | 'analytics'
  | 'logs';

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
  authError = null,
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
  const [copiedOwnUid, setCopiedOwnUid] = useState(false);
  const [section, setSection] = useState<AdminSection>('overview');
  const [sidebarOpen, setSidebarOpen] = useState(false);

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
    void fetchMyAdminAccess(user).then((res) => {
      if (!active) return;
      setAccess(res);
      setOwnership(res.ownership);
      setPendingTransfer(res.pendingTransfer);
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
    const formatErr = (label: string, err: unknown): string => {
      const detail = err instanceof Error ? err.message : '';
      if (detail.includes('permission') || detail.includes('Missing or insufficient')) {
        return `تعذر تحميل ${label}: تحقق من الصلاحيات أو نشر أحدث قواعد Firestore.`;
      }
      return `تعذر تحميل ${label}. تحقق من الاتصال بالإنترنت وحاول مجددًا.`;
    };

    try {
      const [booksRes, catsRes, authorsRes, alertsRes] = await Promise.allSettled([
        listAllCatalogBooks(),
        listCategories(),
        listAuthors(),
        listAllReleaseAlerts(),
      ]);

      if (booksRes.status === 'fulfilled') {
        setBooks(booksRes.value);
      } else {
        nextErrors.books = formatErr('قائمة الكتب', booksRes.reason);
      }
      if (catsRes.status === 'fulfilled') {
        setCategories(catsRes.value);
      } else {
        nextErrors.categories = formatErr('التصنيفات', catsRes.reason);
      }
      if (authorsRes.status === 'fulfilled') {
        setAuthors(authorsRes.value);
      } else {
        nextErrors.authors = formatErr('المؤلفين', authorsRes.reason);
      }
      if (alertsRes.status === 'fulfilled') {
        setReleaseAlerts(alertsRes.value);
      } else {
        nextErrors.alerts = formatErr('تنبيهات الإصدار', alertsRes.reason);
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
          nextErrors.subscribers = formatErr('قائمة المشتركين', subsRes.reason);
        }
        if (logsRes.status === 'fulfilled') {
          setLogs(logsRes.value);
        } else {
          nextErrors.logs = formatErr('سجل العمليات', logsRes.reason);
        }
        if (analyticsRes.status === 'fulfilled') {
          setAnalyticsEvents(analyticsRes.value);
        } else {
          nextErrors.analytics = formatErr('سجل المشاهدات', analyticsRes.reason);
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
          nextErrors.roles = formatErr('الأدوار الإدارية', rolesRes.reason);
        }
        if (invitesRes.status === 'fulfilled') {
          setInvites(invitesRes.value);
        } else {
          nextErrors.invites = formatErr('الدعوات', invitesRes.reason);
        }
        if (freshAccessRes.status === 'fulfilled' && freshAccessRes.value) {
          setOwnership(freshAccessRes.value.ownership);
          setPendingTransfer(freshAccessRes.value.pendingTransfer);
        }
      }

      setSectionErrors(nextErrors);
      const errCount = Object.keys(nextErrors).length;
      if (errCount > 0) {
        showToast('تعذر تحميل بعض أقسام لوحة التحكم. راجع التنبيه في أعلى الصفحة.', 'error');
      }
    } finally {
      setLoading(false);
    }
  }, [actor, user, showToast]);

  useEffect(() => {
    if (actor) {
      void loadDashboardData();
    }
  }, [actor, loadDashboardData]);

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

  const stats = useMemo(() => {
    const published = books.filter((b) => b.status === 'published').length;
    const drafts = books.filter((b) => b.status === 'draft').length;
    const comingSoon = books.filter((b) => b.status === 'coming-soon').length;
    const archived = books.filter((b) => b.status === 'archived').length;
    const totalPages = books.reduce((sum, b) => sum + (b.totalPages || 0), 0);
    const uniqueSubscribers = new Set(
      subscribers.map((s) => s.ownerId || s.email.toLowerCase()).filter(Boolean)
    ).size;
    return {
      total: books.length,
      published,
      drafts,
      comingSoon,
      archived,
      totalPages,
      uniqueSubscribers,
    };
  }, [books, subscribers]);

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

  const handleSeedDefaultBook = async () => {
    if (!actor || !canEditContent(actor.role)) return;
    const builtin = LIBRARY_BOOKS[0];
    setEditingBook({
      id: builtin.id,
      slug: builtin.slug,
      orderNumber: builtin.orderNumber,
      sortOrder: 1,
      status: 'published',
      featuredOnHome: true,
      offlineEnabled: true,
      title: builtin.title,
      subtitle: builtin.subtitle,
      author: builtin.author,
      publisher: 'مكتبة الأثر',
      category: builtin.category,
      keywords: ['سيرة', 'مذكرات', 'صحافة'],
      summary: builtin.summary,
      year: builtin.year,
      edition: builtin.edition,
      city: builtin.city,
      language: 'ar',
      isbn: builtin.isbn || '',
      depositNumber: builtin.depositNumber || '',
      totalPages: builtin.totalPages || 90,
      printedPagesCount: builtin.printedPagesCount || 86,
      coverUrl: '',
      coverThumbUrl: builtin.coverThumbUrl || '',
      coverStoragePath: '',
      coverThumbStoragePath: '',
      pdfUrl: builtin.pdfDownloadUrl || '',
      pdfStoragePath: '',
      pdfFilename: builtin.pdfFilename || '',
      wordmarkDarkUrl: builtin.wordmarkDarkUrl || '',
      wordmarkLightUrl: builtin.wordmarkLightUrl || '',
      themeKey: 'brass',
      scheduledPublishAt: '',
      createdBy: actor.uid,
      createdAtMs: Date.now(),
      updatedAtMs: Date.now(),
    });
  };

  const handleOpenDeleteBook = async (book: CmsBookRecord) => {
    try {
      const [p, c] = await Promise.all([
        listBookPages(book.id).catch(() => []),
        listBookChapters(book.id).catch(() => []),
      ]);
      setDeleteTarget({ book, pageCount: p.length, chapterCount: c.length });
    } catch {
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
      showToast(
        result.skippedSharedPaths > 0
          ? `تم حذف الكتاب بنجاح مع الحفاظ على ${result.skippedSharedPaths} ملف مشترك مع كتب أخرى.`
          : 'تم حذف الكتاب وملفات Storage المرتبطة بنجاح.',
        'success'
      );
    } catch {
      showToast('تعذر حذف الكتاب. تحقق من صلاحيات المدير.', 'error');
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
    } catch {
      showToast('تعذر تغيير حالة الكتاب. تحقق من الصلاحيات.', 'error');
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
    } catch {
      showToast('تعذر أرشفة الكتاب.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const handlePreviewExistingBook = async (book: CmsBookRecord) => {
    try {
      const [p, c] = await Promise.all([
        listBookPages(book.id).catch(() => []),
        listBookChapters(book.id).catch(() => []),
      ]);
      onPreviewBook(convertCmsBookToLibraryEntry(book, p, c));
    } catch {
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
          <h1 className="text-xl font-bold text-[var(--ink)]">لوحة إدارة {LIBRARY_BRAND.title}</h1>
          <p className="mt-2 text-sm leading-relaxed text-[var(--ink-muted)]">
            هذه المساحة مخصصة لصاحب المكتبة والمديرين المصرح لهم فقط. سجّل الدخول بحساب Google الموثّق للمتابعة.
          </p>
          {authError && (
            <div
              role="alert"
              className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-right text-xs leading-relaxed text-red-700 dark:text-red-300"
            >
              {authError}
            </div>
          )}
          <div className="mt-6 flex flex-col gap-2.5">
            <button
              type="button"
              onClick={() => void onSignIn()}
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

  if (!role || !actor) {
    // Pending ownership transfer acceptance flow for the invited recipient
    if (access?.pendingTransfer && access.pendingTransfer.toEmail.toLowerCase() === (user.email || '').toLowerCase()) {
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
            <h1 className="text-lg font-bold text-[var(--ink)]">طلب نقل ملكية {LIBRARY_BRAND.title}</h1>
            <p className="mt-2 text-sm leading-relaxed text-[var(--ink-muted)]">
              {transfer.status === 'pending_recipient'
                ? `وجّه المالك الحالي (${transfer.fromEmail}) طلباً لنقل الملكية الكاملة إلى حسابك الموثّق (${user.email}). عند القبول سيبقى التأكيد النهائي بيد المالك الحالي.`
                : 'تم تسجيل موافقتك وربط معرّف حسابك (UID). بانتظار التأكيد النهائي من المالك الحالي.'}
            </p>
            <div className="mt-4 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 font-mono text-[11px] text-[var(--ink-muted)]" dir="ltr">
              UID: {user.uid}
            </div>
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
                      } catch (err) {
                        showToast(err instanceof Error ? err.message : 'تعذر قبول الطلب.', 'error');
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
                      } catch {
                        showToast('تعذر رفض الطلب.', 'error');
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

    // Pending team invitation acceptance flow (binds role to real verified UID)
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
            <h1 className="text-lg font-bold text-[var(--ink)]">دعوة للانضمام إلى فريق الإدارة</h1>
            <p className="mt-2 text-sm leading-relaxed text-[var(--ink-muted)]">
              تمت دعوتك بحسابك الموثّق (<span dir="ltr">{user.email}</span>) بدور{' '}
              <strong className="text-[var(--accent)]">{ROLE_LABELS_AR[invite.role]}</strong> في منصة {LIBRARY_BRAND.title}.
            </p>
            <div className="mt-4 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 font-mono text-[11px] text-[var(--ink-muted)]" dir="ltr">
              UID: {user.uid}
            </div>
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
                  } catch (err) {
                    showToast(err instanceof Error ? err.message : 'تعذر قبول الدعوة.', 'error');
                  } finally {
                    setAcceptingFlow(false);
                  }
                }}
                className="btn-brass w-full rounded-xl py-2.5 text-sm font-semibold disabled:opacity-50"
              >
                {acceptingFlow ? 'جارٍ التفعيل...' : 'تفعيل الصلاحية وربط الحساب (UID)'}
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

    const isUnverified = access?.status === 'unverified' || !user.emailVerified;
    const isSuspended = access?.status === 'suspended';
    const isNetworkError = access?.diagnosticCode === 'network_error';
    const isRoleWithoutOwnership = access?.diagnosticCode === 'role_without_ownership';
    const isPermissionDenied = access?.diagnosticCode === 'permission_denied';
    const isQuotaExceeded = access?.diagnosticCode === 'quota_exceeded';
    const diagnosticDetails = access?.diagnosticDetails;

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
            {isUnverified
              ? 'البريد الإلكتروني غير موثّق'
              : isSuspended
              ? 'الحساب الإداري موقوف'
              : isNetworkError
              ? 'تعذر التحقق من الصلاحيات'
              : isQuotaExceeded
              ? 'تم بلوغ حد الاستخدام اليومي'
              : 'غير مصرح لك بالوصول'}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[var(--ink-muted)]">
            {isUnverified
              ? `الحساب (${user.email || 'غير معروف'}) غير موثّق في Firebase Authentication. يرجى استخدام حساب Google موثّق.`
              : isSuspended
              ? `تم إيقاف صلاحيات الحساب (${user.email || 'غير معروف'}) من قبل إدارة المكتبة. تواصل مع المالك لإعادة التفعيل.`
              : isNetworkError
              ? 'تعذر الاتصال بقاعدة البيانات للتحقق من الصلاحيات. تحقق من اتصال الإنترنت ثم أعد المحاولة.'
              : isQuotaExceeded
              ? 'تم تجاوز حصة القراءة اليومية المجانية في Firestore. تُعاد الحصة تلقائياً في اليوم التالي.'
              : isRoleWithoutOwnership
              ? 'يوجد سجل Super Admin في adminRoles لكن وثيقة الملكية المعتمدة (/systemConfig/ownership) مفقودة أو غير متطابقة في قاعدة البيانات المسماة. لا يمنح النظام صلاحية المالك بدونها.'
              : isPermissionDenied
              ? 'رفضت قواعد Firestore قراءة سجل الملكية أو الدور لهذا الحساب. تأكد من وجود المستند (/systemConfig/ownership) داخل القاعدة الصحيحة وأن حقل ownerUid يطابق معرّف حسابك حرفياً.'
              : `الحساب الحالي (${user.email || 'غير معروف'}) لا يملك صلاحية إدارية في هذه المكتبة.`}
          </p>

                    {/* تشخيص حالة توثيق البريد الإلكتروني */}
          <div className="mt-4 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] p-4 text-right">
            <div className="mb-3 text-sm font-bold text-[var(--ink)]">
              معلومات التحقق من الحساب
            </div>

            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-[var(--ink-muted)]">البريد الإلكتروني:</span>
              <span dir="ltr" className="break-all font-semibold text-[var(--ink)]">
                {user.email || 'غير متوفر'}
              </span>
            </div>

            <div className="mt-3 flex items-center justify-between gap-2 text-xs">
              <span className="text-[var(--ink-muted)]">توثيق البريد:</span>
              <span
                className={`font-bold ${
                  user.emailVerified
                    ? 'text-emerald-600'
                    : 'text-red-600'
                }`}
              >
                {user.emailVerified ? 'موثّق TRUE' : 'غير موثّق FALSE'}
              </span>
            </div>

            <div className="mt-3 text-xs">
              <div className="mb-1 text-[var(--ink-muted)]">
                معرّف الحساب UID:
              </div>
              <code
                dir="ltr"
                className="block break-all rounded-lg bg-[var(--surface-solid)] p-2 text-[10px] text-[var(--ink)]"
              >
                {user.uid}
              </code>
            </div>
          </div>

          {!isUnverified && !isSuspended && (
            <div className="mt-4 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] p-3 text-right">
              <div className="text-[11px] font-semibold text-[var(--ink-muted)]">
                معرّف حسابك (Firebase Auth UID) — للاستخدام في الإعداد الأولي أو الدعوات المباشرة:
              </div>
              <div className="mt-1.5 flex items-center justify-between gap-2 rounded-lg bg-[var(--surface-solid)] px-2.5 py-2">
                <code dir="ltr" className="break-all font-mono text-[11px] text-[var(--ink)]">
                  {user.uid}
                </code>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(user.uid);
                      setCopiedOwnUid(true);
                      window.setTimeout(() => setCopiedOwnUid(false), 2000);
                    } catch {
                      showToast('تعذر نسخ المعرّف تلقائياً.', 'error');
                    }
                  }}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[var(--border-hairline)] px-2 py-1 text-[10px] font-semibold text-[var(--accent)]"
                >
                  {copiedOwnUid ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  {copiedOwnUid ? 'تم النسخ' : 'نسخ'}
                </button>
              </div>
              {diagnosticDetails && (
                <div className="mt-2.5 space-y-1 border-t border-[var(--border-hairline)] pt-2 text-[10px] text-[var(--ink-muted)]">
                  <div className="flex items-center justify-between gap-2">
                    <span>القاعدة:</span>
                    <code dir="ltr" className="truncate font-mono text-[var(--ink)]">
                      {diagnosticDetails.databaseId}
                    </code>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span>سجل الملكية (systemConfig/ownership):</span>
                    <code dir="ltr" className="font-mono text-[var(--ink)]">
                      {diagnosticDetails.ownershipStatus}
                    </code>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span>سجل الدور (adminRoles/uid):</span>
                    <code dir="ltr" className="font-mono text-[var(--ink)]">
                      {diagnosticDetails.roleStatus}
                    </code>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="mt-6 flex flex-col gap-2.5">
            <button
              type="button"
              onClick={async () => {
                try {
                  await user.getIdToken(true);
                } catch {
                  // proceed to re-check Firestore access regardless
                }
                setAccessRefreshKey((k) => k + 1);
              }}
              className="btn-brass w-full rounded-xl py-2.5 text-sm font-semibold"
            >
              إعادة التحقق من الصلاحيات
            </button>
            <button
              type="button"
              onClick={async () => {
                await onSignOut();
                await onSignIn();
              }}
              className="w-full rounded-xl border border-[var(--border-hairline)] py-2.5 text-xs font-medium text-[var(--ink)] hover:border-[var(--accent)]"
            >
              تبديل حساب Google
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
              onClick={() => void onSignOut()}
              className="w-full rounded-xl border border-[var(--border-hairline)] py-2.5 text-xs text-[var(--ink-muted)] hover:text-[var(--ink)]"
            >
              تسجيل الخروج
            </button>
          </div>
        </div>
      </div>
    );
  }

  const navItems: Array<{ id: AdminSection; label: string; icon: typeof LayoutDashboard; show: boolean }> = [
    { id: 'overview', label: 'نظرة عامة', icon: LayoutDashboard, show: true },
    { id: 'books', label: 'إدارة الكتب', icon: BookOpen, show: true },
    { id: 'categories', label: 'التصنيفات', icon: FolderOpen, show: true },
    { id: 'authors', label: 'المؤلفون', icon: Users, show: true },
    { id: 'subscribers', label: 'تنبيهات الإصدارات', icon: Bell, show: true },
    { id: 'analytics', label: 'سجل المشاهدات', icon: BarChart3, show: canManageAdminActions(role) },
    { id: 'roles', label: 'إدارة المستخدمين والصلاحيات', icon: Shield, show: canManageUsersSection(role) },
    { id: 'logs', label: 'سجل العمليات', icon: History, show: canManageAdminActions(role) },
  ];

  const isEditing = editingBook !== null;

  return (
    <div dir="rtl" className="fixed inset-0 flex overflow-hidden bg-[var(--canvas)] text-[var(--ink)]">
      {/* Mobile overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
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
                  <Icon className="h-4 w-4" />
                  {item.label}
                </button>
              );
            })}
        </nav>

        <div className="space-y-2 border-t border-[var(--border-hairline)] p-3 text-xs">
          <div className="rounded-xl bg-[var(--surface-elevated)] px-3 py-2.5">
            <div className="truncate font-semibold text-[var(--ink)]">
              {user.displayName || user.email}
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--accent)]">{ROLE_LABELS_AR[role]}</div>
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
            onClick={() => void onSignOut()}
            className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-red-700 hover:bg-red-500/8 dark:text-red-400"
          >
            <LogOut className="h-4 w-4" />
            تسجيل الخروج
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col overflow-y-auto quiet-scroll">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--surface)] px-4 backdrop-blur-md sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="icon-btn h-9 w-9 rounded-xl lg:hidden"
              aria-label="القائمة"
            >
              <Menu className="h-4 w-4" />
            </button>
            <h1 className="text-base font-bold text-[var(--ink)] sm:text-lg">
              {isEditing
                ? 'محرر الكتاب'
                : navItems.find((n) => n.id === section)?.label || 'لوحة الإدارة'}
            </h1>
          </div>
          <div className="flex items-center gap-2">
            {!isEditing && (
              <button
                type="button"
                onClick={() => void loadDashboardData()}
                disabled={loading}
                className="icon-btn h-9 w-9 rounded-xl disabled:opacity-50"
                aria-label="تحديث البيانات"
                title="تحديث البيانات"
              >
                <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              </button>
            )}
            <button
              type="button"
              onClick={onToggleTheme}
              className="icon-btn h-9 w-9 rounded-xl"
              aria-label="تبديل المظهر"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            {canEditContent(role) && !isEditing && (
              <button
                type="button"
                onClick={() => setEditingBook('new')}
                className="btn-brass inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold"
              >
                <Plus className="h-3.5 w-3.5" />
                إضافة كتاب
              </button>
            )}
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 p-4 sm:p-6">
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

              {/* Content KPIs */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                {[
                  { label: 'إجمالي الكتب (CMS)', value: stats.total },
                  { label: 'منشورة', value: stats.published },
                  { label: 'مسودات', value: stats.drafts },
                  { label: 'قريباً', value: stats.comingSoon },
                  { label: 'مؤرشفة', value: stats.archived },
                  { label: 'إجمالي الصفحات', value: stats.totalPages },
                ].map((kpi) => (
                  <div key={kpi.label} className="luxury-panel rounded-2xl p-4">
                    <div className="text-xs text-[var(--ink-muted)]">{kpi.label}</div>
                    <div className="mt-1.5 font-mono-num text-2xl font-bold text-[var(--ink)]">
                      {kpi.value}
                    </div>
                  </div>
                ))}
              </div>

              {/* Ecosystem & Audience KPIs */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                <button
                  type="button"
                  onClick={() => setSection('categories')}
                  className="luxury-panel rounded-2xl p-4 text-right transition hover:border-[var(--accent)]"
                >
                  <div className="text-xs text-[var(--ink-muted)]">التصنيفات</div>
                  <div className="mt-1.5 font-mono-num text-2xl font-bold text-[var(--ink)]">
                    {categories.length}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setSection('authors')}
                  className="luxury-panel rounded-2xl p-4 text-right transition hover:border-[var(--accent)]"
                >
                  <div className="text-xs text-[var(--ink-muted)]">المؤلفون</div>
                  <div className="mt-1.5 font-mono-num text-2xl font-bold text-[var(--ink)]">
                    {authors.length}
                  </div>
                </button>
                {canManageUsersSection(role) && (
                  <button
                    type="button"
                    onClick={() => setSection('roles')}
                    className="luxury-panel rounded-2xl p-4 text-right transition hover:border-[var(--accent)]"
                  >
                    <div className="text-xs text-[var(--ink-muted)]">أعضاء الفريق الإداري</div>
                    <div className="mt-1.5 font-mono-num text-2xl font-bold text-[var(--ink)]">
                      {roles.length}
                    </div>
                  </button>
                )}
                {canManageAdminActions(role) && (
                  <>
                    <button
                      type="button"
                      onClick={() => setSection('subscribers')}
                      className="luxury-panel rounded-2xl p-4 text-right transition hover:border-[var(--accent)]"
                    >
                      <div className="text-xs text-[var(--ink-muted)]">المشتركون بالتنبيهات</div>
                      <div className="mt-1.5 font-mono-num text-2xl font-bold text-[var(--ink)]">
                        {stats.uniqueSubscribers}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSection('analytics')}
                      className="luxury-panel rounded-2xl p-4 text-right transition hover:border-[var(--accent)]"
                    >
                      <div className="text-xs text-[var(--ink-muted)]">
                        إجمالي المشاهدات ({overviewDays}ي)
                      </div>
                      <div className="mt-1.5 font-mono-num text-2xl font-bold text-[var(--accent)]">
                        {overviewAnalytics.totalBookViews}
                      </div>
                      <div className="mt-0.5 text-[10px] text-[var(--ink-muted)]">
                        زوار فريدون: {overviewAnalytics.uniqueVisitors}
                      </div>
                    </button>
                  </>
                )}
              </div>

              {canManageAdminActions(role) && (
                <div className="luxury-panel rounded-2xl p-5">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-[var(--ink)]">
                        نشاط القراءة والمشاهدات اليومية
                      </h3>
                      <p className="text-[11px] text-[var(--ink-muted)]">
                        قائمة حسابات القراء الشخصية محمية بسياسة الخصوصية ولا تُعرض جماعيًا؛ تظهر هنا إحصاءات مجهولة الهوية فقط.
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {([7, 30, 90] as const).map((days) => (
                        <button
                          key={days}
                          type="button"
                          onClick={() => setOverviewDays(days)}
                          className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
                            overviewDays === days
                              ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                              : 'border-[var(--border-hairline)] text-[var(--ink-muted)]'
                          }`}
                        >
                          {days}ي
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setSection('analytics')}
                        className="mr-2 text-xs font-medium text-[var(--accent)]"
                      >
                        التفاصيل
                      </button>
                    </div>
                  </div>
                  {analyticsEvents.length === 0 ? (
                    <div className="py-8 text-center text-xs text-[var(--ink-muted)]">
                      لا توجد مشاهدات مسجلة في الفترة المختارة بعد.
                    </div>
                  ) : (
                    <div className="w-full overflow-x-auto">
                      <svg viewBox="0 0 720 150" className="h-36 w-full min-w-[440px]">
                        {overviewAnalytics.dailySeries.map((point, idx) => {
                          const count = overviewAnalytics.dailySeries.length;
                          const step = 696 / Math.max(1, count);
                          const barW = Math.max(3, Math.min(26, step * 0.68));
                          const x = 12 + idx * step + (step - barW) / 2;
                          const total = point.bookViews + point.readStarts;
                          const h = (total / overviewMaxBar) * 112;
                          const stride = overviewDays === 7 ? 1 : overviewDays === 30 ? 5 : 15;
                          const showLabel = idx % stride === 0 || idx === count - 1;
                          return (
                            <g key={point.dateKey}>
                              <title>{`${point.dateKey}: ${point.bookViews} مشاهدة، ${point.readStarts} بدء قراءة`}</title>
                              {h > 0 && (
                                <rect
                                  x={x}
                                  y={124 - h}
                                  width={barW}
                                  height={Math.max(2, h)}
                                  rx="3"
                                  fill="var(--accent)"
                                />
                              )}
                              {showLabel && (
                                <text
                                  x={x + barW / 2}
                                  y="142"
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
                  )}
                </div>
              )}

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
                      <h3 className="text-sm font-bold text-[var(--ink)]">آخر العمليات الإدارية</h3>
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
                              {AUDIT_ACTION_LABELS_AR[log.action] || log.action} — {log.targetTitle || log.targetId}
                            </div>
                            <div className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                              <span dir="ltr">{log.actorEmail}</span> • {new Date(log.createdAtMs).toLocaleString('ar-SA')}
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
              {/* Filter bar */}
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
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as 'all' | CmsBookStatus)}
                  className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)]"
                >
                  <option value="all">جميع الحالات</option>
                  <option value="published">منشور</option>
                  <option value="draft">مسودة</option>
                  <option value="coming-soon">قريباً</option>
                  <option value="archived">مؤرشف</option>
                </select>
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)]"
                >
                  <option value="all">جميع التصنيفات</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.name}>
                      {c.name}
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
                  >
                    <Grid className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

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
                          <p className="truncate text-xs text-[var(--ink-muted)]">{book.author}</p>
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
                            <div className="text-[11px] text-[var(--ink-muted)]">{book.author}</div>
                          </td>
                          <td className="px-4 py-3 text-[var(--ink-muted)]">{book.category}</td>
                          <td className="px-4 py-3">
                            <span className="inline-flex rounded-md border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-2 py-0.5 text-[11px] font-medium">
                              {STATUS_LABELS_AR[book.status]}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-[var(--ink-muted)]">{book.totalPages}</td>
                          <td className="px-4 py-3 text-[var(--ink-muted)]">{book.year}</td>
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
              logs={logs}
              loading={loading}
              errorMessage={sectionErrors.logs}
              onRefresh={loadDashboardData}
            />
          )}
        </main>
      </div>

      {/* Delete confirmation modal */}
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

      {/* Toast */}
      {toast && (
        <div
          dir="rtl"
          className={`fixed bottom-5 left-5 z-[100] rounded-xl px-4 py-3 text-xs font-semibold text-white shadow-xl ${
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
