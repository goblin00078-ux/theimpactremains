import { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowRight,
  Bell,
  BookOpen,
  Download,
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
  Search,
  Shield,
  Sun,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type {
  AdminRole,
  AdminRoleRecord,
  AuditLogRecord,
  CmsAuthorRecord,
  CmsBookRecord,
  CmsBookStatus,
  CmsCategoryRecord,
  LibraryBookEntry,
  ReleaseSubscriptionRecord,
  ThemeMode,
} from '../../types';
import {
  adminDeleteReleaseSubscription,
  canEditContent,
  canManageAdminActions,
  canManageRoles,
  deleteAdminRole,
  deleteAuthor,
  deleteCatalogBookAndFiles,
  deleteCategory,
  fetchMyAdminRole,
  listAdminRoles,
  listAllCatalogBooks,
  listAuditLogs,
  listAuthors,
  listBookChapters,
  listBookPages,
  listCategories,
  listReleaseSubscriptions,
  ROLE_LABELS_AR,
  saveAdminRole,
  saveAuthor,
  saveCategory,
  STATUS_LABELS_AR,
  updateCatalogBookStatus,
  type AdminActor,
} from '../../lib/cmsService';
import { convertCmsBookToLibraryEntry, LIBRARY_BRAND, LIBRARY_BOOKS } from '../../data/library';
import { AdminBookEditor } from './AdminBookEditor';
import { AdminDeleteBookModal } from './AdminDeleteBookModal';

type AdminSection =
  | 'overview'
  | 'books'
  | 'categories'
  | 'authors'
  | 'roles'
  | 'subscribers'
  | 'logs';

interface AdminDashboardProps {
  user: User | null;
  authReady: boolean;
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
  const [role, setRole] = useState<AdminRole | null>(null);
  const [roleChecked, setRoleChecked] = useState(false);
  const [section, setSection] = useState<AdminSection>('overview');
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [books, setBooks] = useState<CmsBookRecord[]>([]);
  const [categories, setCategories] = useState<CmsCategoryRecord[]>([]);
  const [authors, setAuthors] = useState<CmsAuthorRecord[]>([]);
  const [roles, setRoles] = useState<AdminRoleRecord[]>([]);
  const [subscribers, setSubscribers] = useState<ReleaseSubscriptionRecord[]>([]);
  const [logs, setLogs] = useState<AuditLogRecord[]>([]);
  const [loading, setLoading] = useState(false);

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

  // Simple CRUD form states
  const [catName, setCatName] = useState('');
  const [catSlug, setCatSlug] = useState('');
  const [catDesc, setCatDesc] = useState('');

  const [authorName, setAuthorName] = useState('');
  const [authorBio, setAuthorBio] = useState('');

  const [roleUid, setRoleUid] = useState('');
  const [roleEmail, setRoleEmail] = useState('');
  const [roleDisplayName, setRoleDisplayName] = useState('');
  const [roleValue, setRoleValue] = useState<AdminRole>('editor');

  const showToast = useCallback(
    (message: string, kind: 'success' | 'error' | 'info' = 'info') => {
      setToast({ message, kind });
      window.setTimeout(() => {
        setToast((prev) => (prev?.message === message ? null : prev));
      }, 4200);
    },
    []
  );

  const actor: AdminActor | null = useMemo(() => {
    if (!user || !role) return null;
    return {
      uid: user.uid,
      email: user.email || '',
      role,
    };
  }, [user, role]);

  useEffect(() => {
    let active = true;
    if (!authReady) return;
    if (!user) {
      setRole(null);
      setRoleChecked(true);
      return;
    }
    setRoleChecked(false);
    void fetchMyAdminRole(user).then((r) => {
      if (!active) return;
      setRole(r);
      setRoleChecked(true);
    });
    return () => {
      active = false;
    };
  }, [authReady, user]);

  const loadDashboardData = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    try {
      const [booksData, catsData, authorsData] = await Promise.all([
        listAllCatalogBooks(),
        listCategories(),
        listAuthors(),
      ]);
      setBooks(booksData);
      setCategories(catsData);
      setAuthors(authorsData);

      if (canManageAdminActions(actor.role)) {
        const [subsData, logsData] = await Promise.all([
          listReleaseSubscriptions().catch(() => []),
          listAuditLogs(80).catch(() => []),
        ]);
        setSubscribers(subsData);
        setLogs(logsData);
      }
      if (canManageRoles(actor.role)) {
        const rolesData = await listAdminRoles().catch(() => []);
        setRoles(rolesData);
      }
    } catch {
      showToast('تعذر تحميل بيانات لوحة التحكم. تحقق من الاتصال أو الصلاحيات.', 'error');
    } finally {
      setLoading(false);
    }
  }, [actor, showToast]);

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
    return {
      total: books.length,
      published,
      drafts,
      comingSoon,
      archived,
      totalPages,
    };
  }, [books]);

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
      await deleteCatalogBookAndFiles(actor, deleteTarget.book);
      setBooks((prev) => prev.filter((b) => b.id !== deleteTarget.book.id));
      setDeleteTarget(null);
      setEditingBook(null);
      onCatalogChanged();
      showToast('تم حذف الكتاب وملفات Storage المرتبطة بنجاح.', 'success');
    } catch {
      showToast('تعذر حذف الكتاب. تحقق من صلاحيات المدير.', 'error');
    } finally {
      setDeleting(false);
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

  const handleExportSubscribersCsv = () => {
    const header = 'email,bookId,ownerId,createdAt\n';
    const rows = subscribers
      .map(
        (s) =>
          `"${s.email.replace(/"/g, '""')}","${s.bookId}","${s.ownerId}","${new Date(
            s.createdAtMs
          ).toISOString()}"`
      )
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `athar-release-subscribers-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  /* --------------------------- Gatekeeper States -------------------------- */
  if (!authReady || (user && !roleChecked)) {
    return (
      <div
        dir="rtl"
        className="flex min-h-screen items-center justify-center bg-[var(--canvas)] text-sm text-[var(--ink-muted)]"
      >
        جارٍ التحقق من الصلاحيات...
      </div>
    );
  }

  if (!user) {
    return (
      <div
        dir="rtl"
        className="flex min-h-screen items-center justify-center bg-[var(--canvas)] p-5"
      >
        <div className="luxury-panel brass-hairline-top w-full max-w-md rounded-2xl p-8 text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)]">
            <Shield className="h-6 w-6" />
          </div>
          <h1 className="text-xl font-bold text-[var(--ink)]">لوحة إدارة {LIBRARY_BRAND.title}</h1>
          <p className="mt-2 text-sm leading-relaxed text-[var(--ink-muted)]">
            هذه المساحة مخصصة لصاحب المكتبة والمديرين المصرح لهم فقط. سجّل الدخول بحساب Google الموثّق للمتابعة.
          </p>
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
    return (
      <div
        dir="rtl"
        className="flex min-h-screen items-center justify-center bg-[var(--canvas)] p-5"
      >
        <div className="luxury-panel brass-hairline-top w-full max-w-md rounded-2xl p-8 text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-red-500/12 text-red-700 dark:text-red-400">
            <Shield className="h-6 w-6" />
          </div>
          <h1 className="text-lg font-bold text-[var(--ink)]">غير مصرح لك بالوصول</h1>
          <p className="mt-2 text-sm leading-relaxed text-[var(--ink-muted)]">
            الحساب الحالي ({user.email}) لا يملك صلاحية إدارية في هذه المكتبة.
          </p>
          <div className="mt-6 flex flex-col gap-2.5">
            <button
              type="button"
              onClick={onExitToLibrary}
              className="btn-brass w-full rounded-xl py-2.5 text-sm font-semibold"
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
    { id: 'subscribers', label: 'تنبيهات الإصدارات', icon: Bell, show: canManageAdminActions(role) },
    { id: 'roles', label: 'المستخدمون والصلاحيات', icon: Shield, show: canManageRoles(role) },
    { id: 'logs', label: 'سجل العمليات', icon: History, show: canManageAdminActions(role) },
  ];

  const isEditing = editingBook !== null;

  return (
    <div dir="rtl" className="flex min-h-screen bg-[var(--canvas)] text-[var(--ink)]">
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

        <nav className="flex-1 space-y-1 p-3">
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
      <div className="flex min-w-0 flex-1 flex-col">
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
                    <div className="mt-1.5 text-2xl font-bold text-[var(--ink)]">{kpi.value}</div>
                  </div>
                ))}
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
                          <button
                            type="button"
                            onClick={() => setEditingBook(b)}
                            className="rounded-lg px-2.5 py-1 text-xs font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)]"
                          >
                            تحرير
                          </button>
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
                              {log.targetTitle || log.targetId} — {log.action}
                            </div>
                            <div className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                              {log.actorEmail} • {new Date(log.createdAtMs).toLocaleString('ar-SA')}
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
                          <button
                            type="button"
                            onClick={() => setEditingBook(book)}
                            className="inline-flex items-center gap-1 font-medium text-[var(--accent)]"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            تعديل
                          </button>
                          {canManageAdminActions(role) && (
                            <button
                              type="button"
                              onClick={() => void handleOpenDeleteBook(book)}
                              className="text-red-600"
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
                              <button
                                type="button"
                                onClick={() => setEditingBook(book)}
                                className="font-semibold text-[var(--accent)]"
                              >
                                تحرير
                              </button>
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
            <div className="grid gap-5 lg:grid-cols-3">
              <div className="luxury-panel space-y-3 rounded-2xl p-5">
                <h3 className="text-sm font-bold text-[var(--ink)]">إضافة تصنيف</h3>
                <input
                  value={catName}
                  onChange={(e) => setCatName(e.target.value)}
                  placeholder="اسم التصنيف (مثال: مقالات)"
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs"
                />
                <input
                  dir="ltr"
                  value={catSlug}
                  onChange={(e) => setCatSlug(e.target.value)}
                  placeholder="slug (e.g. essays)"
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs"
                />
                <textarea
                  rows={3}
                  value={catDesc}
                  onChange={(e) => setCatDesc(e.target.value)}
                  placeholder="وصف مختصر"
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs"
                />
                <button
                  type="button"
                  disabled={!canEditContent(role)}
                  onClick={async () => {
                    try {
                      await saveCategory(
                        actor,
                        {
                          id: catSlug || `cat-${Date.now()}`,
                          name: catName,
                          slug: catSlug || `cat-${Date.now()}`,
                          description: catDesc,
                          orderIndex: categories.length,
                        },
                        true
                      );
                      setCatName('');
                      setCatSlug('');
                      setCatDesc('');
                      await loadDashboardData();
                      showToast('تم حفظ التصنيف.', 'success');
                    } catch {
                      showToast('تعذر إضافة التصنيف.', 'error');
                    }
                  }}
                  className="btn-brass w-full rounded-xl py-2 text-xs font-semibold"
                >
                  حفظ التصنيف
                </button>
              </div>
              <div className="luxury-panel space-y-2 rounded-2xl p-5 lg:col-span-2">
                <h3 className="mb-3 text-sm font-bold text-[var(--ink)]">
                  التصنيفات ({categories.length})
                </h3>
                {categories.map((c) => (
                  <div
                    key={c.id}
                    className="flex items-center justify-between rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3.5 py-2.5 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-[var(--ink)]">{c.name}</div>
                      {c.description && (
                        <div className="text-[var(--ink-muted)]">{c.description}</div>
                      )}
                    </div>
                    {canManageAdminActions(role) && (
                      <button
                        type="button"
                        onClick={async () => {
                          await deleteCategory(actor, c.id, c.name);
                          await loadDashboardData();
                          showToast('تم حذف التصنيف.', 'success');
                        }}
                        className="text-red-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                ))}
                {categories.length === 0 && (
                  <div className="py-8 text-center text-xs text-[var(--ink-muted)]">
                    لا توجد تصنيفات مضافة بعد.
                  </div>
                )}
              </div>
            </div>
          ) : section === 'authors' ? (
            <div className="grid gap-5 lg:grid-cols-3">
              <div className="luxury-panel space-y-3 rounded-2xl p-5">
                <h3 className="text-sm font-bold text-[var(--ink)]">إضافة مؤلف</h3>
                <input
                  value={authorName}
                  onChange={(e) => setAuthorName(e.target.value)}
                  placeholder="اسم المؤلف"
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs"
                />
                <textarea
                  rows={4}
                  value={authorBio}
                  onChange={(e) => setAuthorBio(e.target.value)}
                  placeholder="سيرة مختصرة"
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs"
                />
                <button
                  type="button"
                  disabled={!canEditContent(role)}
                  onClick={async () => {
                    try {
                      await saveAuthor(
                        actor,
                        { id: `author-${Date.now()}`, name: authorName, bio: authorBio, photoUrl: '' },
                        true
                      );
                      setAuthorName('');
                      setAuthorBio('');
                      await loadDashboardData();
                      showToast('تم حفظ المؤلف.', 'success');
                    } catch {
                      showToast('تعذر إضافة المؤلف.', 'error');
                    }
                  }}
                  className="btn-brass w-full rounded-xl py-2 text-xs font-semibold"
                >
                  حفظ المؤلف
                </button>
              </div>
              <div className="luxury-panel space-y-2 rounded-2xl p-5 lg:col-span-2">
                <h3 className="mb-3 text-sm font-bold text-[var(--ink)]">
                  المؤلفون ({authors.length})
                </h3>
                {authors.map((a) => (
                  <div
                    key={a.id}
                    className="flex items-center justify-between rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3.5 py-2.5 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-[var(--ink)]">{a.name}</div>
                      {a.bio && <div className="text-[var(--ink-muted)]">{a.bio}</div>}
                    </div>
                    {canManageAdminActions(role) && (
                      <button
                        type="button"
                        onClick={async () => {
                          await deleteAuthor(actor, a.id, a.name);
                          await loadDashboardData();
                          showToast('تم حذف المؤلف.', 'success');
                        }}
                        className="text-red-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                ))}
                {authors.length === 0 && (
                  <div className="py-8 text-center text-xs text-[var(--ink-muted)]">
                    لا يوجد مؤلفون مضافون بعد.
                  </div>
                )}
              </div>
            </div>
          ) : section === 'subscribers' ? (
            <div className="luxury-panel space-y-4 rounded-2xl p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[var(--ink)]">
                  المشتركون في تنبيهات الإصدارات ({subscribers.length})
                </h3>
                {subscribers.length > 0 && (
                  <button
                    type="button"
                    onClick={handleExportSubscribersCsv}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] px-3 py-1.5 text-xs font-medium hover:border-[var(--border-strong)]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    تصدير CSV
                  </button>
                )}
              </div>
              {subscribers.length === 0 ? (
                <div className="py-10 text-center text-xs text-[var(--ink-muted)]">
                  لا توجد اشتراكات حالياً.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[540px] text-right text-xs">
                    <thead className="border-b border-[var(--border-hairline)] text-[var(--ink-muted)]">
                      <tr>
                        <th className="py-2.5">البريد الإلكتروني</th>
                        <th className="py-2.5">الكتاب</th>
                        <th className="py-2.5">التاريخ</th>
                        <th className="py-2.5">حذف</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-hairline)]">
                      {subscribers.map((s) => (
                        <tr key={s.id}>
                          <td className="py-2.5 font-medium" dir="ltr">
                            {s.email}
                          </td>
                          <td className="py-2.5 text-[var(--ink-muted)]">{s.bookId}</td>
                          <td className="py-2.5 text-[var(--ink-muted)]">
                            {new Date(s.createdAtMs).toLocaleDateString('ar-SA')}
                          </td>
                          <td className="py-2.5">
                            <button
                              type="button"
                              onClick={async () => {
                                await adminDeleteReleaseSubscription(actor, s);
                                setSubscribers((prev) => prev.filter((x) => x.id !== s.id));
                                showToast('تم حذف الاشتراك.', 'success');
                              }}
                              className="text-red-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : section === 'roles' ? (
            <div className="grid gap-5 lg:grid-cols-3">
              <div className="luxury-panel space-y-3 rounded-2xl p-5">
                <h3 className="text-sm font-bold text-[var(--ink)]">إضافة / تحديث صلاحية</h3>
                <p className="text-[11px] leading-relaxed text-[var(--ink-muted)]">
                  المالك الأساسي مهيّأ من قواعد الأمان. لمنح مديرين آخرين صلاحية رفع الملفات إلى Storage، يُرجى مزامنة Custom Claim <code dir="ltr">role</code> عبر Cloud Function.
                </p>
                <input
                  dir="ltr"
                  value={roleUid}
                  onChange={(e) => setRoleUid(e.target.value)}
                  placeholder="Firebase Auth UID"
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs"
                />
                <input
                  dir="ltr"
                  value={roleEmail}
                  onChange={(e) => setRoleEmail(e.target.value)}
                  placeholder="user@example.com"
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs"
                />
                <input
                  value={roleDisplayName}
                  onChange={(e) => setRoleDisplayName(e.target.value)}
                  placeholder="الاسم الظاهر"
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs"
                />
                <select
                  value={roleValue}
                  onChange={(e) => setRoleValue(e.target.value as AdminRole)}
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs"
                >
                  <option value="admin">مدير (admin)</option>
                  <option value="editor">محرر (editor)</option>
                  <option value="viewer">عارض فقط (viewer)</option>
                </select>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const existing = roles.some((r) => r.uid === roleUid.trim());
                      await saveAdminRole(
                        actor,
                        {
                          uid: roleUid,
                          email: roleEmail,
                          displayName: roleDisplayName,
                          role: roleValue,
                        },
                        existing
                      );
                      setRoleUid('');
                      setRoleEmail('');
                      setRoleDisplayName('');
                      await loadDashboardData();
                      showToast('تم حفظ الصلاحية.', 'success');
                    } catch (err) {
                      showToast(err instanceof Error ? err.message : 'تعذر الحفظ.', 'error');
                    }
                  }}
                  className="btn-brass w-full rounded-xl py-2 text-xs font-semibold"
                >
                  حفظ الصلاحية
                </button>
              </div>
              <div className="luxury-panel space-y-2 rounded-2xl p-5 lg:col-span-2">
                <h3 className="mb-3 text-sm font-bold text-[var(--ink)]">
                  الأدوار المسجلة ({roles.length})
                </h3>
                {roles.map((r) => (
                  <div
                    key={r.uid}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3.5 py-2.5 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-[var(--ink)]">
                        {r.displayName || r.email}{' '}
                        <span className="text-[var(--accent)]">({ROLE_LABELS_AR[r.role]})</span>
                      </div>
                      <div className="text-[11px] text-[var(--ink-muted)]" dir="ltr">
                        {r.email} • {r.uid}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await deleteAdminRole(actor, r.uid, r.email);
                        await loadDashboardData();
                        showToast('تم سحب الصلاحية.', 'success');
                      }}
                      className="text-red-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="luxury-panel rounded-2xl p-5">
              <h3 className="mb-4 text-sm font-bold text-[var(--ink)]">
                سجل العمليات الإدارية ({logs.length})
              </h3>
              {logs.length === 0 ? (
                <div className="py-10 text-center text-xs text-[var(--ink-muted)]">
                  لا توجد سجلات بعد.
                </div>
              ) : (
                <div className="space-y-2">
                  {logs.map((log) => (
                    <div
                      key={log.id}
                      className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-4 py-3 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-[var(--ink)]">
                          {log.action} • {log.targetTitle || log.targetId}
                        </span>
                        <span className="text-[11px] text-[var(--ink-muted)]">
                          {new Date(log.createdAtMs).toLocaleString('ar-SA')}
                        </span>
                      </div>
                      <div className="mt-1 text-[11px] text-[var(--ink-muted)]">
                        بواسطة: {log.actorEmail} ({ROLE_LABELS_AR[log.actorRole]})
                        {log.details ? ` — ${log.details}` : ''}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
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
