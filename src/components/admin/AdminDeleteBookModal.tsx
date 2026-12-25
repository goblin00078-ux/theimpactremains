import { AlertTriangle, Archive, FileText, Image as ImageIcon, Layers, Trash2, X } from 'lucide-react';
import type { CmsBookRecord } from '../../types';

interface AdminDeleteBookModalProps {
  book: CmsBookRecord;
  pageCount: number;
  chapterCount: number;
  deleting: boolean;
  onConfirmDelete: () => void;
  onArchiveInstead: () => void;
  onCancel: () => void;
}

export function AdminDeleteBookModal({
  book,
  pageCount,
  chapterCount,
  deleting,
  onConfirmDelete,
  onArchiveInstead,
  onCancel,
}: AdminDeleteBookModalProps) {
  const hasCover = Boolean(book.coverStoragePath);
  const hasThumb = Boolean(book.coverThumbStoragePath);
  const hasPdf = Boolean(book.pdfStoragePath);

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-book-title"
    >
      <div className="luxury-panel relative w-full max-w-lg overflow-hidden rounded-2xl border border-[var(--border-strong)] p-6 shadow-2xl">
        <button
          type="button"
          onClick={onCancel}
          disabled={deleting}
          aria-label="إغلاق"
          className="icon-btn absolute left-4 top-4 h-9 w-9 rounded-full"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-red-600/12 text-red-700 dark:text-red-400">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h2 id="delete-book-title" className="text-lg font-bold text-[var(--ink)]">
              حذف الكتاب نهائياً؟
            </h2>
            <p className="mt-1 text-sm text-[var(--ink-muted)]">
              أنت على وشك حذف{' '}
              <span className="font-semibold text-[var(--ink)]">«{book.title}»</span> ({book.id}).
              هذا الإجراء لا يمكن التراجع عنه.
            </p>
          </div>
        </div>

        <div className="mt-5 space-y-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] p-4 text-xs text-[var(--ink-muted)]">
          <div className="mb-1.5 font-semibold text-[var(--ink)]">
            الملفات والسجلات المرتبطة التي سيتم حذفها:
          </div>
          <div className="flex items-center gap-2">
            <Layers className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>
              {pageCount} صفحة رقمية مرتبطة ({pageCount > 0 ? 'تُحذف ملفاتها وصورها المصغرة من Storage إن وُجدت' : 'لا توجد صفحات مرفوعة في Firestore'})
            </span>
          </div>
          <div className="flex items-center gap-2">
            <FileText className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>{chapterCount} فصل في الفهرس</span>
          </div>
          <div className="flex items-center gap-2">
            <ImageIcon className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>
              الغلاف: {hasCover ? 'سيُحذف من Storage' : 'لا يوجد ملف Storage'} • المصغرة:{' '}
              {hasThumb ? 'ستُحذف من Storage' : 'لا يوجد ملف Storage'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <FileText className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>ملف PDF: {hasPdf ? 'سيُحذف من Storage' : 'رابط خارجي أو غير مرفوع'}</span>
          </div>
        </div>

        <p className="mt-4 rounded-xl border border-amber-600/25 bg-amber-500/8 px-3.5 py-2.5 text-xs leading-relaxed text-[var(--ink-muted)]">
          سياسة بيانات القرّاء: لا تُحذف الإشارات المرجعية أو ملاحظات القارئين الشخصية تلقائياً،
          ويظل كل قارئ متحكماً بحذف بياناته من حسابه. يُنصح بـ <strong className="text-[var(--ink)]">الأرشفة</strong> بدلاً من الحذف للحفاظ على استمرارية الروابط.
        </p>

        <div className="mt-6 flex flex-wrap items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            disabled={deleting}
            className="rounded-xl border border-[var(--border-hairline)] px-4 py-2 text-xs font-medium text-[var(--ink-muted)] transition hover:border-[var(--border-strong)] hover:text-[var(--ink)]"
          >
            إلغاء
          </button>
          <button
            type="button"
            onClick={onArchiveInstead}
            disabled={deleting}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-4 py-2 text-xs font-semibold text-[var(--accent)] transition hover:opacity-90"
          >
            <Archive className="h-3.5 w-3.5" />
            أرشفة بدلاً من الحذف
          </button>
          <button
            type="button"
            onClick={onConfirmDelete}
            disabled={deleting}
            className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-red-700 disabled:opacity-60"
          >
            <Trash2 className="h-3.5 w-3.5" />
            {deleting ? 'جارٍ الحذف...' : 'تأكيد الحذف النهائي'}
          </button>
        </div>
      </div>
    </div>
  );
}
