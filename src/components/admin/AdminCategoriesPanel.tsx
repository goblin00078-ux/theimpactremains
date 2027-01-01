import { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  BookOpen,
  Edit3,
  FolderOpen,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { LIBRARY_BOOKS } from '../../data/library';
import type { CmsBookRecord, CmsCategoryRecord } from '../../types';
import {
  canEditContent,
  canManageAdminActions,
  deleteCategory,
  reassignBooksCategory,
  saveCategory,
  type AdminActor,
} from '../../lib/cmsService';

interface AdminCategoriesPanelProps {
  actor: AdminActor;
  categories: CmsCategoryRecord[];
  books: CmsBookRecord[];
  errorMessage?: string | null;
  onRefresh: () => Promise<void>;
  onToast: (message: string, kind?: 'success' | 'error' | 'info') => void;
}

export function AdminCategoriesPanel({
  actor,
  categories,
  books,
  errorMessage = null,
  onRefresh,
  onToast,
}: AdminCategoriesPanelProps) {
  const canEdit = canEditContent(actor.role);
  const canDelete = canManageAdminActions(actor.role);

  const [editing, setEditing] = useState<CmsCategoryRecord | null>(null);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [description, setDescription] = useState('');
  const [orderIndex, setOrderIndex] = useState(0);
  const [syncBooks, setSyncBooks] = useState(true);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [usageFilter, setUsageFilter] = useState<'all' | 'used' | 'empty'>('all');
  const [sortBy, setSortBy] = useState<'order' | 'name' | 'books'>('order');

  const [moveTarget, setMoveTarget] = useState<CmsCategoryRecord | null>(null);
  const [moveToName, setMoveToName] = useState('');
  const [moving, setMoving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [syncingMissing, setSyncingMissing] = useState(false);

  const booksByCategory = useMemo(() => {
    const map = new Map<string, CmsBookRecord[]>();
    for (const b of books) {
      const key = b.category.trim();
      if (!key) continue;
      const arr = map.get(key) ?? [];
      arr.push(b);
      map.set(key, arr);
    }
    return map;
  }, [books]);

  const filteredCategories = useMemo(() => {
    const q = search.trim().toLowerCase();
    return categories
      .filter((c) => {
        const count = (booksByCategory.get(c.name.trim()) ?? []).length;
        if (usageFilter === 'used' && count === 0) return false;
        if (usageFilter === 'empty' && count > 0) return false;
        if (!q) return true;
        return (
          c.name.toLowerCase().includes(q) ||
          c.slug.toLowerCase().includes(q) ||
          c.description.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (sortBy === 'name') return a.name.localeCompare(b.name, 'ar');
        if (sortBy === 'books') {
          const ca = (booksByCategory.get(a.name.trim()) ?? []).length;
          const cb = (booksByCategory.get(b.name.trim()) ?? []).length;
          return cb - ca || a.name.localeCompare(b.name, 'ar');
        }
        return a.orderIndex - b.orderIndex || a.name.localeCompare(b.name, 'ar');
      });
  }, [categories, booksByCategory, search, usageFilter, sortBy]);

  const resetForm = () => {
    setEditing(null);
    setName('');
    setSlug('');
    setDescription('');
    setOrderIndex(categories.length);
    setSyncBooks(true);
    setFormError(null);
  };

  const startEdit = (cat: CmsCategoryRecord) => {
    setEditing(cat);
    setName(cat.name);
    setSlug(cat.slug);
    setDescription(cat.description);
    setOrderIndex(cat.orderIndex);
    setSyncBooks(true);
    setFormError(null);
  };

  const handleSave = async () => {
    const cleanName = name.trim();
    if (!cleanName) {
      setFormError('اسم التصنيف مطلوب.');
      return;
    }
    const duplicate = categories.find(
      (c) => c.name.trim() === cleanName && c.id !== editing?.id
    );
    if (duplicate) {
      setFormError('يوجد تصنيف آخر بهذا الاسم بالفعل.');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const targetId = editing ? editing.id : slug.trim() || `cat-${Date.now()}`;
      const res = await saveCategory(
        actor,
        {
          id: targetId,
          name: cleanName,
          slug: slug.trim() || targetId,
          description: description.trim(),
          orderIndex,
        },
        !editing,
        editing
          ? { previousName: editing.name, syncBooks, books }
          : undefined
      );
      await onRefresh();
      resetForm();
      if (editing) {
        onToast(
          res.syncedBooks > 0
            ? `تم تحديث التصنيف ومزامنة ${res.syncedBooks} كتاب.`
            : 'تم تحديث التصنيف بنجاح.',
          'success'
        );
      } else {
        onToast('تمت إضافة التصنيف بنجاح.', 'success');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر حفظ التصنيف.';
      setFormError(msg);
      onToast(msg, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (cat: CmsCategoryRecord) => {
    const linked = booksByCategory.get(cat.name.trim()) ?? [];
    if (linked.length > 0) {
      onToast(
        `لا يمكن حذف «${cat.name}» لأنه مرتبط بـ ${linked.length} كتاب. انقل الكتب أولاً.`,
        'error'
      );
      setMoveTarget(cat);
      setMoveToName(categories.find((x) => x.id !== cat.id)?.name || '');
      return;
    }
    setPendingDeleteId(null);
    setDeletingId(cat.id);
    try {
      await deleteCategory(actor, cat.id, cat.name);
      if (editing?.id === cat.id) resetForm();
      await onRefresh();
      onToast('تم حذف التصنيف بنجاح.', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر حذف التصنيف. تحقق من صلاحيات المدير.';
      onToast(msg, 'error');
    } finally {
      setDeletingId(null);
    }
  };

  const handleConfirmMove = async () => {
    if (!moveTarget || !moveToName.trim() || moveToName.trim() === moveTarget.name.trim()) {
      return;
    }
    setMoving(true);
    try {
      const moved = await reassignBooksCategory(actor, moveTarget.name, moveToName.trim(), books);
      await onRefresh();
      setMoveTarget(null);
      setMoveToName('');
      onToast(`تم نقل ${moved} كتاب إلى «${moveToName.trim()}».`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر نقل الكتب.';
      onToast(msg, 'error');
    } finally {
      setMoving(false);
    }
  };

  const uncategorizedCount = useMemo(
    () => books.filter((b) => !b.category.trim()).length,
    [books]
  );

  const unregisteredCategories = useMemo(() => {
    const existingNames = new Set(categories.map((c) => c.name.trim()));
    const counts = new Map<string, { name: string; cmsCount: number; builtinCount: number }>();

    for (const b of books) {
      const cat = b.category.trim();
      if (!cat || existingNames.has(cat)) continue;
      const entry = counts.get(cat) ?? { name: cat, cmsCount: 0, builtinCount: 0 };
      entry.cmsCount += 1;
      counts.set(cat, entry);
    }

    for (const builtin of LIBRARY_BOOKS) {
      if (books.some((b) => b.id === builtin.id)) continue;
      const cat = (builtin.category || '').trim();
      if (!cat || existingNames.has(cat)) continue;
      const entry = counts.get(cat) ?? { name: cat, cmsCount: 0, builtinCount: 0 };
      entry.builtinCount += 1;
      counts.set(cat, entry);
    }

    return Array.from(counts.values()).sort(
      (a, b) =>
        b.cmsCount + b.builtinCount - (a.cmsCount + a.builtinCount) ||
        a.name.localeCompare(b.name, 'ar')
    );
  }, [books, categories]);

  const handleImportMissingCategories = async (names: string[]) => {
    if (!canEdit || names.length === 0) return;
    setSyncingMissing(true);
    try {
      const existingNames = new Set(categories.map((c) => c.name.trim()));
      const baseTime = Date.now();
      let order = categories.length;
      let added = 0;

      for (const rawName of names) {
        const cleanName = rawName.trim();
        if (!cleanName || existingNames.has(cleanName)) continue;
        const asciiSlug = cleanName
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 40);
        const id = asciiSlug || `cat-${baseTime}-${added + 1}`;
        await saveCategory(
          actor,
          {
            id,
            name: cleanName,
            slug: id,
            description: 'تمت مزامنته تلقائياً من بيانات الكتب.',
            orderIndex: order++,
          },
          true
        );
        existingNames.add(cleanName);
        added += 1;
      }

      if (added > 0) {
        await onRefresh();
        onToast(
          added === 1
            ? 'تمت إضافة التصنيف إلى الدليل وربطه بالكتب.'
            : `تمت مزامنة ${added} تصنيف إلى الدليل وربطها بالكتب.`,
          'success'
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر مزامنة التصنيفات.';
      onToast(msg, 'error');
    } finally {
      setSyncingMissing(false);
    }
  };

  return (
    <div className="min-w-0 space-y-5">
      {errorMessage && (
        <div
          role="alert"
          className="rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-700 dark:text-red-300"
        >
          {errorMessage}
        </div>
      )}

      <div className="grid gap-4 sm:gap-5 lg:grid-cols-3">
        {/* Form Card */}
        <div className="luxury-panel h-fit min-w-0 space-y-3 rounded-2xl p-3.5 sm:p-5">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-bold text-[var(--ink)]">
              {editing ? <Edit3 className="h-4 w-4 text-[var(--accent)]" /> : <Plus className="h-4 w-4 text-[var(--accent)]" />}
              {editing ? `تعديل «${editing.name}»` : 'إضافة تصنيف جديد'}
            </h3>
            {editing && (
              <button
                type="button"
                onClick={resetForm}
                className="rounded-lg p-1 text-[var(--ink-muted)] hover:text-[var(--ink)]"
                aria-label="إلغاء التعديل"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          {formError && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-300">
              {formError}
            </div>
          )}

          <div className="space-y-1">
            <label className="text-[11px] font-medium text-[var(--ink-muted)]">اسم التصنيف *</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={!canEdit}
              placeholder="مثال: مقالات، سيرة ذاتية، تاريخ"
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)] disabled:opacity-60"
            />
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-medium text-[var(--ink-muted)]">المعرّف اللطيف (Slug)</label>
            <input
              dir="ltr"
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              disabled={!canEdit}
              placeholder="essays"
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)] disabled:opacity-60"
            />
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-medium text-[var(--ink-muted)]">الترتيب</label>
            <input
              type="number"
              min={0}
              max={1000}
              value={orderIndex}
              onChange={(e) => setOrderIndex(Math.max(0, Number(e.target.value) || 0))}
              disabled={!canEdit}
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)] disabled:opacity-60"
            />
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-medium text-[var(--ink-muted)]">وصف مختصر</label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              disabled={!canEdit}
              placeholder="وصف يوضّح نطاق هذا التصنيف للقراء والمديرين"
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)] disabled:opacity-60"
            />
          </div>

          {editing && editing.name.trim() !== name.trim() && (booksByCategory.get(editing.name.trim())?.length ?? 0) > 0 && (
            <label className="flex items-start gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] p-2.5 text-[11px] text-[var(--ink)]">
              <input
                type="checkbox"
                checked={syncBooks}
                onChange={(e) => setSyncBooks(e.target.checked)}
                className="mt-0.5 accent-[var(--accent)]"
              />
              <span>
                تحديث اسم التصنيف تلقائيًا في الكتب المرتبطة ({booksByCategory.get(editing.name.trim())?.length ?? 0})
              </span>
            </label>
          )}

          <div className="flex gap-2">
            <button
              type="button"
              disabled={!canEdit || saving}
              onClick={() => void handleSave()}
              className="admin-btn-primary flex-1 !py-2"
            >
              {saving ? 'جارٍ الحفظ...' : editing ? 'حفظ التعديلات' : 'إضافة التصنيف'}
            </button>
            {editing && (
              <button
                type="button"
                onClick={resetForm}
                className="admin-btn !py-2"
              >
                إلغاء
              </button>
            )}
          </div>
          {!canEdit && (
            <p className="text-[11px] text-[var(--ink-muted)]">
              صلاحية «مُطّلع» للعرض فقط ولا تسمح بتعديل التصنيفات.
            </p>
          )}
        </div>

        {/* List Card */}
        <div className="luxury-panel min-w-0 space-y-4 rounded-2xl p-3.5 sm:p-5 lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[var(--ink)]">
                التصنيفات ({categories.length})
              </h3>
              {uncategorizedCount > 0 && (
                <p className="mt-0.5 text-[11px] text-amber-600 dark:text-amber-400">
                  يوجد {uncategorizedCount} كتاب بدون تصنيف محدد.
                </p>
              )}
            </div>
          </div>

          {unregisteredCategories.length > 0 && (
            <div className="space-y-2.5 rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-bold text-amber-800 dark:text-amber-300">
                    تصنيفات مستخدمة في الكتب وغير مسجّلة في الدليل ({unregisteredCategories.length})
                  </div>
                  <p className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                    أضفها بضغطة واحدة لتظهر في قائمة التصنيفات ويصبح الربط والفرز موحّداً.
                  </p>
                </div>
                {canEdit && (
                  <button
                    type="button"
                    disabled={syncingMissing}
                    onClick={() =>
                      void handleImportMissingCategories(unregisteredCategories.map((x) => x.name))
                    }
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-amber-700 disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${syncingMissing ? 'animate-spin' : ''}`} />
                    {syncingMissing ? 'جارٍ المزامنة...' : 'مزامنة الكل إلى الدليل'}
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                {unregisteredCategories.map((item) => (
                  <div
                    key={item.name}
                    className="inline-flex max-w-full flex-wrap items-center gap-2 rounded-lg border border-amber-500/30 bg-[var(--surface-solid)] px-2.5 py-1.5 text-[11px]"
                  >
                    <span className="break-words font-semibold text-[var(--ink)]">{item.name}</span>
                    <span className="font-mono-num text-[10px] text-[var(--ink-muted)]">
                      {item.cmsCount + item.builtinCount} كتاب
                    </span>
                    {canEdit && (
                      <button
                        type="button"
                        disabled={syncingMissing}
                        onClick={() => void handleImportMissingCategories([item.name])}
                        className="rounded-md bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white disabled:opacity-50"
                      >
                        إضافة
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <div className="relative w-full min-w-0 sm:min-w-[180px] sm:flex-1">
              <Search className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ink-muted)]" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="بحث في التصنيفات..."
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] py-2 pl-3 pr-8 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
              />
            </div>
            <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
              <select
                value={usageFilter}
                onChange={(e) => setUsageFilter(e.target.value as 'all' | 'used' | 'empty')}
                className="w-full min-w-0 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-2.5 py-2 text-xs text-[var(--ink)] sm:w-auto"
              >
                <option value="all">الكل</option>
                <option value="used">مرتبطة بكتب</option>
                <option value="empty">فارغة</option>
              </select>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'order' | 'name' | 'books')}
                className="w-full min-w-0 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-2.5 py-2 text-xs text-[var(--ink)] sm:w-auto"
              >
                <option value="order">حسب الترتيب</option>
                <option value="books">الأكثر كتبًا</option>
                <option value="name">أبجديًا</option>
              </select>
            </div>
          </div>

          {filteredCategories.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border-hairline)] py-10 text-center text-xs text-[var(--ink-muted)]">
              <FolderOpen className="mb-2 h-6 w-6 opacity-50" />
              {categories.length === 0
                ? 'لا توجد تصنيفات مضافة بعد.'
                : 'لا توجد تصنيفات مطابقة للبحث أو التصفية.'}
            </div>
          ) : (
            <div className="space-y-2">
              {filteredCategories.map((c) => {
                const linkedBooks = booksByCategory.get(c.name.trim()) ?? [];
                return (
                  <div
                    key={c.id}
                    className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-3.5 py-3 text-xs transition ${
                      editing?.id === c.id
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)]/50'
                        : 'border-[var(--border-hairline)] bg-[var(--surface-elevated)]'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-[var(--ink)]">{c.name}</span>
                        <span
                          dir="ltr"
                          className="rounded-md border border-[var(--border-hairline)] bg-[var(--surface-solid)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink-muted)]"
                        >
                          {c.slug}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-md bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent)]">
                          <BookOpen className="h-3 w-3" />
                          {linkedBooks.length} كتاب
                        </span>
                      </div>
                      {c.description && (
                        <div className="mt-1 text-[11px] text-[var(--ink-muted)]">{c.description}</div>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {canEdit && linkedBooks.length > 0 && categories.length > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            setMoveTarget(c);
                            setMoveToName(categories.find((x) => x.id !== c.id)?.name || '');
                          }}
                          className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-[var(--border-hairline)] px-2.5 py-1.5 text-[11px] text-[var(--ink-muted)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                          title="نقل الكتب لتصنيف آخر"
                        >
                          <ArrowLeftRight className="h-3.5 w-3.5" />
                          نقل الكتب
                        </button>
                      )}
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => startEdit(c)}
                          className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-[var(--border-hairline)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)]"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          تعديل
                        </button>
                      )}
                      {canDelete &&
                        (linkedBooks.length === 0 && pendingDeleteId === c.id ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={deletingId === c.id}
                              onClick={() => void handleDelete(c)}
                              className="inline-flex min-h-8 items-center rounded-lg bg-red-600 px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-red-700 disabled:opacity-50"
                            >
                              {deletingId === c.id ? 'جارٍ الحذف...' : 'تأكيد الحذف'}
                            </button>
                            <button
                              type="button"
                              disabled={deletingId === c.id}
                              onClick={() => setPendingDeleteId(null)}
                              className="inline-flex min-h-8 items-center rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-solid)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:opacity-50"
                            >
                              إلغاء
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={deletingId === c.id}
                            onClick={() => {
                              if (linkedBooks.length > 0) {
                                void handleDelete(c);
                              } else {
                                setPendingDeleteId(c.id);
                              }
                            }}
                            className="inline-flex min-h-8 min-w-8 items-center justify-center rounded-lg border border-red-500/25 p-2 text-red-600 hover:bg-red-500/10 disabled:opacity-40"
                            title={linkedBooks.length > 0 ? 'مرتبط بكتب — انقل الكتب أولاً' : 'حذف التصنيف'}
                            aria-label="حذف التصنيف"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Bulk Reassign Modal */}
      {moveTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/60 p-3 backdrop-blur-sm sm:p-4">
          <div className="luxury-panel brass-hairline-top quiet-scroll my-auto max-h-[90dvh] w-full max-w-md space-y-4 overflow-y-auto rounded-2xl p-4 sm:p-6">
            <div className="flex items-center justify-between gap-2">
              <h3 className="min-w-0 break-words text-sm font-bold text-[var(--ink)]">
                نقل كتب «{moveTarget.name}»
              </h3>
              <button
                type="button"
                onClick={() => setMoveTarget(null)}
                className="icon-btn h-8 w-8 shrink-0 rounded-lg"
                aria-label="إغلاق"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs leading-relaxed text-[var(--ink-muted)]">
              سيتم نقل{' '}
              <strong className="text-[var(--ink)]">
                {booksByCategory.get(moveTarget.name.trim())?.length ?? 0} كتاب
              </strong>{' '}
              من تصنيف «{moveTarget.name}» إلى التصنيف المختار أدناه دفعة واحدة.
            </p>
            <select
              value={moveToName}
              onChange={(e) => setMoveToName(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2.5 text-xs text-[var(--ink)]"
            >
              <option value="">اختر التصنيف الهدف...</option>
              {categories
                .filter((c) => c.id !== moveTarget.id)
                .map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))}
            </select>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setMoveTarget(null)}
                className="admin-btn w-full sm:w-auto"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={moving || !moveToName.trim()}
                onClick={() => void handleConfirmMove()}
                className="admin-btn-primary w-full sm:w-auto"
              >
                {moving ? 'جارٍ النقل...' : 'تأكيد النقل'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
