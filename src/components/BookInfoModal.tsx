import { AnimatePresence, motion } from 'framer-motion';
import { X, Download, QrCode } from 'lucide-react';
import { BOOK_METADATA, PDF_DOWNLOAD_URL, getPageThumbUrl } from '../data/bookData';
import { assetUrl } from '../lib/assetUrl';

interface BookInfoModalProps {
  open: boolean;
  onClose: () => void;
  onOpenShare: () => void;
}

export function BookInfoModal({ open, onClose, onOpenShare }: BookInfoModalProps) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="info-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/62 p-4 backdrop-blur-md"
          onClick={onClose}
        >
          <motion.div
            key="info-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="بيانات الكتاب والمؤلف"
            initial={{ opacity: 0, scale: 0.95, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ type: 'spring', stiffness: 360, damping: 30 }}
            onClick={(e) => e.stopPropagation()}
            className="luxury-panel flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl text-[var(--ink)]"
          >
            <div className="brass-hairline-top h-[1.5px] w-full shrink-0" />
            <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-6 py-4">
              <h2 className="font-display text-2xl font-bold leading-normal">بيانات الكتاب</h2>
              <button
                type="button"
                onClick={onClose}
                aria-label="إغلاق بيانات الكتاب"
                className="flex h-9 w-9 items-center justify-center rounded-xl text-[var(--ink-muted)] transition-colors hover:bg-[var(--accent-soft)] hover:text-[var(--ink)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="quiet-scroll flex-1 overflow-y-auto p-6">
              <div className="flex flex-col gap-6 sm:flex-row">
                <div className="mx-auto w-36 shrink-0 overflow-hidden rounded-lg border border-[var(--border-hairline)] shadow-[0_18px_40px_-14px_rgba(0,0,0,0.3)] sm:mx-0 sm:w-44">
                  <img
                    src={getPageThumbUrl(1)}
                    alt={`غلاف كتاب ${BOOK_METADATA.title}`}
                    referrerPolicy="no-referrer"
                    className="h-auto w-full object-cover"
                  />
                </div>

                <div className="flex-1">
                  <div className="mb-1">
                    <img
                      src={assetUrl('/book-title-dark.png')}
                      alt={BOOK_METADATA.title}
                      referrerPolicy="no-referrer"
                      draggable={false}
                      className="block h-11 w-auto select-none object-contain dark:hidden sm:h-12"
                    />
                    <img
                      src={assetUrl('/book-title-light.png')}
                      alt={BOOK_METADATA.title}
                      referrerPolicy="no-referrer"
                      draggable={false}
                      className="hidden h-11 w-auto select-none object-contain dark:block sm:h-12"
                    />
                  </div>
                  <p className="mt-1 text-base font-medium text-[var(--accent)]">
                    {BOOK_METADATA.subtitle}
                  </p>
                  <p className="mt-1 text-sm text-[var(--ink-muted)]">
                    المؤلف: {BOOK_METADATA.author}
                  </p>
                  <p className="mt-4 text-sm leading-relaxed text-[var(--ink)]/90">
                    {BOOK_METADATA.summary}
                  </p>

                  <div className="mt-5 flex flex-wrap items-center gap-2.5">
                    <motion.a
                      whileTap={{ scale: 0.96 }}
                      href={PDF_DOWNLOAD_URL}
                      download="يبقى-الأثر-خالد-محمد-البلاهدي.pdf"
                      className="btn-brass inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold"
                    >
                      <Download className="h-4 w-4" />
                      تحميل النسخة الكاملة (PDF)
                    </motion.a>
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.95 }}
                      onClick={onOpenShare}
                      aria-label="مشاركة الكتاب ورمز QR"
                      title="مشاركة الرابط أو رمز QR"
                      className="inline-flex h-[42px] items-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-4 text-sm font-semibold text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                    >
                      <QrCode className="h-4 w-4" />
                      مشاركة / QR
                    </motion.button>
                  </div>
                </div>
              </div>

              <dl className="mt-6 grid grid-cols-2 gap-x-5 gap-y-4 border-t border-[var(--border-hairline)] pt-5 text-sm sm:grid-cols-3">
                <div>
                  <dt className="text-[11px] font-medium text-[var(--ink-muted)]">الطبعة</dt>
                  <dd className="mt-1 font-medium text-[var(--ink)]">{BOOK_METADATA.edition}</dd>
                </div>
                <div>
                  <dt className="text-[11px] font-medium text-[var(--ink-muted)]">مكان وسنة النشر</dt>
                  <dd className="mt-1 font-medium text-[var(--ink)]">
                    {BOOK_METADATA.city} · {BOOK_METADATA.year}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-medium text-[var(--ink-muted)]">عدد الصفحات</dt>
                  <dd className="font-mono-num mt-1 font-medium text-[var(--ink)]">
                    {BOOK_METADATA.totalPdfPages} صفحة
                  </dd>
                </div>
              </dl>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-4 border-t border-[var(--border-hairline)] pt-4">
                <div>
                  <span className="block text-[11px] font-medium text-[var(--ink-muted)]">
                    رقم الإيداع
                  </span>
                  <span className="font-mono-num mt-1 block text-sm font-medium text-[var(--ink)]">
                    {BOOK_METADATA.depositNumber}
                  </span>
                </div>

                <div className="flex items-center gap-3">
                  <span className="text-[11px] font-medium text-[var(--ink-muted)]">ISBN</span>
                  <div className="inline-flex items-center rounded-lg border border-[var(--border-hairline)] bg-white p-1.5 shadow-2xs">
                    <img
                      src={assetUrl('/isbn-barcode.png')}
                      alt="ISBN 9786030696451"
                      referrerPolicy="no-referrer"
                      draggable={false}
                      className="h-auto w-[112px] select-none object-contain sm:w-[126px]"
                    />
                  </div>
                </div>
              </div>

              <div className="mt-6 border-t border-[var(--border-hairline)] pt-5">
                <h4 className="text-xs font-semibold text-[var(--ink-muted)]">
                  اختصارات لوحة المفاتيح
                </h4>
                <div className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2 text-xs text-[var(--ink)]/90 sm:grid-cols-3">
                  <div className="flex items-center justify-between gap-2">
                    <span>الصفحة التالية</span>
                    <kbd className="font-mono-num rounded-md border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-1.5 py-0.5 text-[11px] shadow-2xs">
                      ←
                    </kbd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span>الصفحة السابقة</span>
                    <kbd className="font-mono-num rounded-md border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-1.5 py-0.5 text-[11px] shadow-2xs">
                      →
                    </kbd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span>ملء الشاشة</span>
                    <kbd className="font-mono-num rounded-md border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-1.5 py-0.5 text-[11px] shadow-2xs">
                      F
                    </kbd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span>كتم / تشغيل الصوت</span>
                    <kbd className="font-mono-num rounded-md border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-1.5 py-0.5 text-[11px] shadow-2xs">
                      M
                    </kbd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span>إشارة مرجعية</span>
                    <kbd className="font-mono-num rounded-md border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-1.5 py-0.5 text-[11px] shadow-2xs">
                      B
                    </kbd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span>الغلاف / النهاية</span>
                    <kbd className="font-mono-num rounded-md border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-1.5 py-0.5 text-[11px] shadow-2xs">
                      Home/End
                    </kbd>
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
