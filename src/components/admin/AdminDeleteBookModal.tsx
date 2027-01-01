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
      className="fixed inset-0 z-[90] flex items-center justify-center overflow-y-auto bg-black/60 p-3 backdrop-blur-sm sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-book-title"
    >
      <div className="luxury-panel quiet-scroll relative my-auto max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[var(--border-strong)] p-4 shadow-2xl sm:p-6">
        <button
          type="button"
          onClick={onCancel}
          disabled={deleting}
          aria-label="إغلاق"
          className="icon-btn absolute left-3 top-3 h-9 w-9 rounded-full sm:left-4 sm:top-4"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="flex items-start gap-3 pl-10">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-600/12 text-red-700 dark:text-red-400 sm:h-11 sm:w-11">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h2 id="delete-book-title" className="text-base font-bold text-[var(--ink)] sm:text-lg">
              حذف الكتاب نهائياً؟
            </h2>
            <p className="mt-1 break-words text-xs text-[var(--ink-muted)] sm:text-sm">
              أنت على وشك حذف{' '}
              <span className="font-semibold text-[var(--ink)]">«{book.title}»</span> ({book.id}).
              هذا الإجراء لا يمكن التراجع عنه.
            </p>
          </div>
        </div>

        <div className="mt-4 space-y-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] p-3.5 text-xs text-[var(--ink-muted)] sm:mt-5 sm:p-4">
          <div className="mb-1.5 font-semibold text-[var(--ink)]">
            الملفات والسجلات المرتبطة التي سيتم حذفها:
          </div>
          <div className="flex items-start gap-2">
            <Layers className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
            <span>
              {pageCount} صفحة رقمية مرتبطة ({pageCount > 0 ? 'تُحذف ملفاتها وصورها المصغرة من Storage إن وُجدت' : 'لا توجد صفحات مرفوعة في Firestore'})
            </span>
          </div>
          <div className="flex items-start gap-2">
            <FileText className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
            <span>{chapterCount} فصل في الفهرس</span>
          </div>
          <div className="flex items-start gap-2">
            <ImageIcon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
            <span>
              الغلاف: {hasCover ? 'سيُحذف من Storage' : 'لا يوجد ملف Storage'} • المصغرة:{' '}
              {hasThumb ? 'ستُحذف من Storage' : 'لا يوجد ملف Storage'}
            </span>
          </div>
          <div className="flex items-start gap-2">
            <FileText className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
            <span>ملف PDF: {hasPdf ? 'سيُحذف من Storage' : 'رابط خارجي أو غير مرفوع'}</span>
          </div>
        </div>

        <p className="mt-4 rounded-xl border border-amber-600/25 bg-amber-500/8 px-3.5 py-2.5 text-xs leading-relaxed text-[var(--ink-muted)]">
          سياسة بيانات القرّاء: لا تُحذف الإشارات المرجعية أو ملاحظات القارئين الشخصية تلقائياً،
          ويظل كل قارئ متحكماً بحذف بياناته من حسابه. يُنصح بـ <strong className="text-[var(--ink)]">الأرشفة</strong> بدلاً من الحذف للحفاظ على استمرارية الروابط.
        </p>

        <div className="mt-5 flex flex-col-reverse gap-2 sm:mt-6 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end sm:gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            disabled={deleting}
            className="w-full rounded-xl border border-[var(--border-hairline)] px-4 py-2.5 text-xs font-medium text-[var(--ink-muted)] transition hover:border-[var(--border-strong)] hover:text-[var(--ink)] sm:w-auto sm:py-2"
          >
            إلغاء
          </button>
          <button
            type="button"
            onClick={onArchiveInstead}
            disabled={deleting}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-4 py-2.5 text-xs font-semibold text-[var(--accent)] transition hover:opacity-90 sm:w-auto sm:py-2"
          >
            <Archive className="h-3.5 w-3.5" />
            أرشفة بدلاً من الحذف
          </button>
          <button
            type="button"
            onClick={onConfirmDelete}
            disabled={deleting}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-red-600 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-red-700 disabled:opacity-60 sm:w-auto sm:py-2"
          >
            <Trash2 className="h-3.5 w-3.5" />
            {deleting ? 'جارٍ الحذف...' : 'تأكيد الحذف النهائي'}
          </button>
        </div>
      </div>
    </div>
  );
}
