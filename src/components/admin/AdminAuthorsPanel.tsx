import { useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  Edit3,
  Plus,
  Search,
  Trash2,
  Upload,
  User as UserIcon,
  X,
} from 'lucide-react';
import type { CmsAuthorRecord, CmsBookRecord } from '../../types';
import {
  canEditContent,
  canManageAdminActions,
  cleanupReplacedAuthorPhotoUrl,
  deleteAuthor,
  saveAuthor,
  uploadFileToStorage,
  type AdminActor,
} from '../../lib/cmsService';
import { mapStorageUploadErrorAr } from '../../lib/pdfValidation';
import { buildCanonicalStoragePath } from '../../lib/storagePaths';
import {
  compressImageForUpload,
  formatCompressionStatsAr,
} from '../../lib/mediaCompression';

const ALLOWED_IMAGE_TYPES = new Set(['image/webp', 'image/jpeg', 'image/png']);
const MAX_AUTHOR_PHOTO_BYTES = 5 * 1024 * 1024; // 5 MB

function isSafeDisplayUrl(url: string): boolean {
  const trimmed = (url || '').trim();
  return trimmed.startsWith('https://') || trimmed.startsWith('/') || trimmed.startsWith('./');
}

interface AdminAuthorsPanelProps {
  actor: AdminActor;
  authors: CmsAuthorRecord[];
  books: CmsBookRecord[];
  errorMessage?: string | null;
  onRefresh: () => Promise<void>;
  onToast: (message: string, kind?: 'success' | 'error' | 'info') => void;
}

export function AdminAuthorsPanel({
  actor,
  authors,
  books,
  errorMessage = null,
  onRefresh,
  onToast,
}: AdminAuthorsPanelProps) {
  const canEdit = canEditContent(actor.role);
  const canDelete = canManageAdminActions(actor.role);

  const [editing, setEditing] = useState<CmsAuthorRecord | null>(null);
  const [name, setName] = useState('');
  const [bio, setBio] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [photoStoragePath, setPhotoStoragePath] = useState('');
  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [syncBooks, setSyncBooks] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [uploadPercent, setUploadPercent] = useState(0);
  const [formError, setFormError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [usageFilter, setUsageFilter] = useState<'all' | 'used' | 'empty'>('all');
  const [expandedAuthorId, setExpandedAuthorId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const booksByAuthor = useMemo(() => {
    const map = new Map<string, CmsBookRecord[]>();
    for (const b of books) {
      const key = b.author.trim();
      if (!key) continue;
      const arr = map.get(key) ?? [];
      arr.push(b);
      map.set(key, arr);
    }
    return map;
  }, [books]);

  const filteredAuthors = useMemo(() => {
    const q = search.trim().toLowerCase();
    return authors.filter((a) => {
      const count = (booksByAuthor.get(a.name.trim()) ?? []).length;
      if (usageFilter === 'used' && count === 0) return false;
      if (usageFilter === 'empty' && count > 0) return false;
      if (!q) return true;
      return (
        a.name.toLowerCase().includes(q) ||
        a.bio.toLowerCase().includes(q)
      );
    });
  }, [authors, booksByAuthor, search, usageFilter]);

  const resetForm = () => {
    setEditing(null);
    setName('');
    setBio('');
    setPhotoUrl('');
    setPhotoStoragePath('');
    setWhatsappNumber('');
    setSyncBooks(true);
    setFormError(null);
    setUploadPercent(0);
  };

  const startEdit = (author: CmsAuthorRecord) => {
    setEditing(author);
    setName(author.name);
    setBio(author.bio);
    setPhotoUrl(author.photoUrl);
    setPhotoStoragePath(author.photoStoragePath || '');
    setWhatsappNumber(author.whatsappNumber || '');
    setSyncBooks(true);
    setFormError(null);
  };

  const handlePhotoFileSelected = async (file: File | undefined) => {
    if (!file || !canEdit) return;
    if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
      setFormError('صيغة الصورة غير مدعومة. اختر WebP أو JPEG أو PNG.');
      return;
    }
    if (file.size <= 0 || file.size > MAX_AUTHOR_PHOTO_BYTES) {
      setFormError('حجم صورة المؤلف يجب أن يكون أقل من 5 ميجابايت.');
      return;
    }
    setUploadingPhoto(true);
    setUploadPercent(0);
    setFormError(null);
    try {
      const compressed = await compressImageForUpload(file, 'author');
      const targetId = editing?.id || `author-${Date.now()}`;
      const safeId = targetId.replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 64) || 'author';
      const storagePath = buildCanonicalStoragePath({
        category: 'authors',
        entityId: safeId,
        fileName: `photo-${Date.now()}.${compressed.ext}`,
      });
      const handle = uploadFileToStorage(
        storagePath,
        compressed.blob,
        compressed.contentType,
        (pct) => {
          setUploadPercent(pct);
        }
      );
      const result = await handle.promise;
      setPhotoUrl(result.downloadUrl);
      setPhotoStoragePath(result.storagePath);
      onToast(
        `تم رفع صورة المؤلف ${formatCompressionStatsAr(compressed)}.`,
        'success'
      );
    } catch (err) {
      const mapped = mapStorageUploadErrorAr(err, 'صورة المؤلف');
      setFormError(mapped.message);
      onToast(mapped.message, mapped.canceled ? 'info' : 'error');
    } finally {
      setUploadingPhoto(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSave = async () => {
    const cleanName = name.trim();
    if (!cleanName) {
      setFormError('اسم المؤلف مطلوب.');
      return;
    }
    const cleanUrl = photoUrl.trim();
    if (cleanUrl && !isSafeDisplayUrl(cleanUrl)) {
      setFormError('رابط الصورة يجب أن يبدأ بـ https:// أو يكون رابطًا محليًا آمنًا.');
      return;
    }
    const cleanWhatsApp = whatsappNumber.replace(/\D/g, '');
    if (cleanWhatsApp && (cleanWhatsApp.length < 8 || cleanWhatsApp.length > 15)) {
      setFormError('رقم واتساب يجب أن يحتوي على 8 إلى 15 رقمًا مع مفتاح الدولة.');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const targetId = editing?.id || `author-${Date.now()}`;
      const previousPhotoUrl = editing?.photoStoragePath || editing?.photoUrl || '';
      const res = await saveAuthor(
        actor,
        {
          id: targetId,
          name: cleanName,
          bio: bio.trim(),
          photoUrl: cleanUrl,
          photoStoragePath,
          whatsappNumber: cleanWhatsApp,
        },
        !editing,
        editing
          ? { previousName: editing.name, syncBooks, books }
          : undefined
      );
      const nextPhotoReference = photoStoragePath || cleanUrl;
      if (previousPhotoUrl && previousPhotoUrl !== nextPhotoReference) {
        const cleanup = await cleanupReplacedAuthorPhotoUrl(actor, previousPhotoUrl, nextPhotoReference);
        if (!cleanup.deleted && !cleanup.skipped) {
          onToast('تم حفظ بيانات المؤلف، لكن تعذر حذف الصورة القديمة من التخزين.', 'info');
        }
      }
      await onRefresh();
      resetForm();
      if (editing) {
        onToast(
          res.syncedBooks > 0
            ? `تم تحديث المؤلف ومزامنة الاسم في ${res.syncedBooks} كتاب.`
            : 'تم تحديث بيانات المؤلف.',
          'success'
        );
      } else {
        onToast('تمت إضافة المؤلف بنجاح.', 'success');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر حفظ بيانات المؤلف.';
      setFormError(msg);
      onToast(msg, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (author: CmsAuthorRecord) => {
    const linked = booksByAuthor.get(author.name.trim()) ?? [];
    if (linked.length > 0) {
      onToast(
        `لا يمكن حذف «${author.name}» لأنه مرتبط بـ ${linked.length} كتاب. حدّث المؤلف في الكتب أولاً.`,
        'error'
      );
      setExpandedAuthorId(author.id);
      return;
    }
    setPendingDeleteId(null);
    setDeletingId(author.id);
    try {
      const photoCleanup = await deleteAuthor(actor, author.id, author.name, author.photoStoragePath || author.photoUrl);
      if (editing?.id === author.id) resetForm();
      await onRefresh();
      if (photoCleanup && !photoCleanup.deleted && !photoCleanup.skipped) {
        onToast('تم حذف المؤلف، لكن تعذر حذف صورته القديمة من التخزين.', 'info');
      } else {
        onToast('تم حذف المؤلف بنجاح.', 'success');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر حذف المؤلف. تحقق من صلاحيات المدير.';
      onToast(msg, 'error');
    } finally {
      setDeletingId(null);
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
              {editing ? `تعديل «${editing.name}»` : 'إضافة مؤلف جديد'}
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

          {/* Photo preview + upload */}
          <div className="flex items-center gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] p-3">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[var(--border-hairline)] bg-[var(--surface-solid)]">
              {photoUrl && isSafeDisplayUrl(photoUrl) ? (
                <img
                  src={photoUrl}
                  alt={name || 'صورة المؤلف'}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              ) : (
                <UserIcon className="h-6 w-6 text-[var(--ink-muted)]" />
              )}
            </div>
            <div className="min-w-0 flex-1 space-y-1.5">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/webp,image/jpeg,image/png"
                className="hidden"
                onChange={(e) => void handlePhotoFileSelected(e.target.files?.[0])}
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!canEdit || uploadingPhoto}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-solid)] px-3 py-1.5 text-[11px] font-semibold text-[var(--ink)] hover:border-[var(--accent)] disabled:opacity-50"
                >
                  <Upload className="h-3.5 w-3.5 text-[var(--accent)]" />
                  {uploadingPhoto ? `جارٍ الرفع ${uploadPercent}%` : 'رفع صورة'}
                </button>
                {photoUrl && canEdit && (
                  <button
                    type="button"
                    onClick={() => { setPhotoUrl(''); setPhotoStoragePath(''); }}
                    className="rounded-lg px-2 py-1.5 text-[11px] font-medium text-red-600 hover:bg-red-500/10"
                  >
                    إزالة
                  </button>
                )}
              </div>
              <div className="text-[10px] text-[var(--ink-muted)]">WebP / PNG / JPG (حتى 5 م.ب)</div>
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-medium text-[var(--ink-muted)]">رابط الصورة (اختياري)</label>
            <input
              dir="ltr"
              value={photoUrl}
              onChange={(e) => { setPhotoUrl(e.target.value); setPhotoStoragePath(''); }}
              disabled={!canEdit}
              placeholder="https://..."
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)] disabled:opacity-60"
            />
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-medium text-[var(--ink-muted)]">اسم المؤلف *</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={!canEdit}
              placeholder="الاسم الكامل للمؤلف"
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)] disabled:opacity-60"
            />
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-medium text-[var(--ink-muted)]">
              رقم واتساب المؤلف (اختياري)
            </label>
            <input
              type="tel"
              inputMode="tel"
              dir="ltr"
              value={whatsappNumber}
              onChange={(e) => setWhatsappNumber(e.target.value)}
              disabled={!canEdit}
              placeholder="مثال: 9665XXXXXXXX"
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)] disabled:opacity-60"
            />
            <p className="text-[10px] text-[var(--ink-muted)]">
              أدخل الرقم مع مفتاح الدولة، دون الحاجة إلى كتابة علامة +.
            </p>
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-medium text-[var(--ink-muted)]">السيرة المختصرة</label>
            <textarea
              rows={4}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              disabled={!canEdit}
              placeholder="نبذة تعريفية عن المؤلف وأعماله..."
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)] disabled:opacity-60"
            />
          </div>

          {editing && editing.name.trim() !== name.trim() && (booksByAuthor.get(editing.name.trim())?.length ?? 0) > 0 && (
            <label className="flex items-start gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] p-2.5 text-[11px] text-[var(--ink)]">
              <input
                type="checkbox"
                checked={syncBooks}
                onChange={(e) => setSyncBooks(e.target.checked)}
                className="mt-0.5 accent-[var(--accent)]"
              />
              <span>
                تحديث اسم المؤلف تلقائيًا في الكتب المرتبطة ({booksByAuthor.get(editing.name.trim())?.length ?? 0})
              </span>
            </label>
          )}

          <div className="flex gap-2">
            <button
              type="button"
              disabled={!canEdit || saving || uploadingPhoto}
              onClick={() => void handleSave()}
              className="admin-btn-primary flex-1 !py-2"
            >
              {saving ? 'جارٍ الحفظ...' : editing ? 'حفظ التعديلات' : 'إضافة المؤلف'}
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
              صلاحية «مُطّلع» للعرض فقط ولا تسمح بتعديل المؤلفين.
            </p>
          )}
        </div>

        {/* List Card */}
        <div className="luxury-panel min-w-0 space-y-4 rounded-2xl p-3.5 sm:p-5 lg:col-span-2">
          <h3 className="text-sm font-bold text-[var(--ink)]">المؤلفون ({authors.length})</h3>

          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <div className="relative w-full min-w-0 sm:min-w-[180px] sm:flex-1">
              <Search className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ink-muted)]" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="بحث باسم المؤلف أو السيرة..."
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] py-2 pl-3 pr-8 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
              />
            </div>
            <select
              value={usageFilter}
              onChange={(e) => setUsageFilter(e.target.value as 'all' | 'used' | 'empty')}
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-2.5 py-2 text-xs text-[var(--ink)] sm:w-auto"
            >
              <option value="all">الكل</option>
              <option value="used">لديهم كتب</option>
              <option value="empty">بدون كتب مرتبطة</option>
            </select>
          </div>

          {filteredAuthors.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border-hairline)] py-10 text-center text-xs text-[var(--ink-muted)]">
              <UserIcon className="mb-2 h-6 w-6 opacity-50" />
              {authors.length === 0
                ? 'لا يوجد مؤلفون مضافون بعد.'
                : 'لا يوجد مؤلفون مطابقون للبحث.'}
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredAuthors.map((a) => {
                const linkedBooks = booksByAuthor.get(a.name.trim()) ?? [];
                const expanded = expandedAuthorId === a.id;
                return (
                  <div
                    key={a.id}
                    className={`rounded-xl border p-3.5 text-xs transition ${
                      editing?.id === a.id
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)]/50'
                        : 'border-[var(--border-hairline)] bg-[var(--surface-elevated)]'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[var(--border-hairline)] bg-[var(--surface-solid)]">
                          {a.photoUrl && isSafeDisplayUrl(a.photoUrl) ? (
                            <img
                              src={a.photoUrl}
                              alt={a.name}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <UserIcon className="h-5 w-5 text-[var(--ink-muted)]" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-[var(--ink)]">{a.name}</span>
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedAuthorId((prev) => (prev === a.id ? null : a.id))
                              }
                              className="inline-flex items-center gap-1 rounded-md bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent)]"
                            >
                              <BookOpen className="h-3 w-3" />
                              {linkedBooks.length} كتاب
                              {linkedBooks.length > 0 &&
                                (expanded ? (
                                  <ChevronUp className="h-3 w-3" />
                                ) : (
                                  <ChevronDown className="h-3 w-3" />
                                ))}
                            </button>
                          </div>
                          {a.bio && (
                            <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-[var(--ink-muted)]">
                              {a.bio}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => startEdit(a)}
                            className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-[var(--border-hairline)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)]"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            تعديل
                          </button>
                        )}
                        {canDelete &&
                          (linkedBooks.length === 0 && pendingDeleteId === a.id ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={deletingId === a.id}
                                onClick={() => void handleDelete(a)}
                                className="inline-flex min-h-8 items-center rounded-lg bg-red-600 px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-red-700 disabled:opacity-50"
                              >
                                {deletingId === a.id ? 'جارٍ الحذف...' : 'تأكيد الحذف'}
                              </button>
                              <button
                                type="button"
                                disabled={deletingId === a.id}
                                onClick={() => setPendingDeleteId(null)}
                                className="inline-flex min-h-8 items-center rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-solid)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:opacity-50"
                              >
                                إلغاء
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={deletingId === a.id}
                              onClick={() => {
                                if (linkedBooks.length > 0) {
                                  void handleDelete(a);
                                } else {
                                  setPendingDeleteId(a.id);
                                }
                              }}
                              className="inline-flex min-h-8 min-w-8 items-center justify-center rounded-lg border border-red-500/25 p-2 text-red-600 hover:bg-red-500/10 disabled:opacity-40"
                              title={linkedBooks.length > 0 ? 'مرتبط بكتب — حدّث الكتب أولاً' : 'حذف المؤلف'}
                              aria-label="حذف المؤلف"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          ))}
                      </div>
                    </div>

                    {expanded && linkedBooks.length > 0 && (
                      <div className="mt-3 space-y-1 border-t border-[var(--border-hairline)] pt-2.5">
                        <div className="text-[10px] font-semibold text-[var(--ink-muted)]">
                          الكتب المرتبطة بهذا المؤلف:
                        </div>
                        {linkedBooks.map((b) => (
                          <div
                            key={b.id}
                            className="flex items-center justify-between rounded-lg bg-[var(--surface-solid)] px-2.5 py-1.5 text-[11px]"
                          >
                            <span className="truncate font-medium text-[var(--ink)]">{b.title}</span>
                            <span className="shrink-0 text-[10px] text-[var(--ink-muted)]">
                              {b.year || b.id}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
