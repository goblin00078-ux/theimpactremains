import { useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X, Download, QrCode, WifiOff, CheckCircle2 } from 'lucide-react';
import { BOOK_METADATA, PDF_DOWNLOAD_URL, getPageThumbUrl } from '../data/bookData';
import { assetUrl } from '../lib/assetUrl';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { useOfflinePack } from '../hooks/useOfflinePack';
import { PWAInstallButton } from './PWAInstallButton';

interface BookInfoModalProps {
  open: boolean;
  onClose: () => void;
  onOpenShare: () => void;
}

export function BookInfoModal({ open, onClose, onOpenShare }: BookInfoModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, open);
  const offline = useOfflinePack();

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="info-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/62 px-[max(0.75rem,var(--safe-x))] py-3 backdrop-blur-md sm:px-[max(1rem,var(--safe-x))] sm:py-4"
          onClick={onClose}
        >
          <motion.div
            ref={dialogRef}
            key="info-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="بيانات الكتاب والمؤلف"
            initial={{ opacity: 0, scale: 0.95, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ type: 'spring', stiffness: 360, damping: 30 }}
            onClick={(e) => e.stopPropagation()}
            className="luxury-panel flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl text-[var(--ink)] sm:max-h-[90vh]"
          >
            <div className="brass-hairline-top h-[1.5px] w-full shrink-0" />
            <div className="flex shrink-0 items-center justify-between border-b border-[var(--border-hairline)] px-4 py-3 sm:px-6 sm:py-4">
              <h2 className="font-display text-xl font-bold leading-normal sm:text-2xl">
                بيانات الكتاب
              </h2>
              <button
                type="button"
                onClick={onClose}
                aria-label="إغلاق بيانات الكتاب"
                className="flex h-9 w-9 items-center justify-center rounded-xl text-[var(--ink-muted)] transition-colors hover:bg-[var(--accent-soft)] hover:text-[var(--ink)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="quiet-scroll flex-1 overflow-y-auto p-4 sm:p-6">
              <div className="flex flex-col items-center gap-4 text-center sm:flex-row sm:items-start sm:gap-6 sm:text-right">
                <div className="w-32 shrink-0 overflow-hidden rounded-xl border border-[var(--border-hairline)] shadow-[0_18px_40px_-14px_rgba(0,0,0,0.3)] sm:w-44 sm:rounded-lg">
                  <img
                    src={getPageThumbUrl(1)}
                    alt={`غلاف كتاب ${BOOK_METADATA.title}`}
                    referrerPolicy="no-referrer"
                    className="h-auto w-full object-cover"
                  />
                </div>

                <div className="w-full min-w-0 flex-1">
                  <div className="mb-1 flex justify-center sm:justify-start">
                    <img
                      src={assetUrl('/book-title-dark.png')}
                      alt={BOOK_METADATA.title}
                      referrerPolicy="no-referrer"
                      draggable={false}
                      className="block h-10 w-auto select-none object-contain dark:hidden sm:h-12"
                    />
                    <img
                      src={assetUrl('/book-title-light.png')}
                      alt={BOOK_METADATA.title}
                      referrerPolicy="no-referrer"
                      draggable={false}
                      className="hidden h-10 w-auto select-none object-contain dark:block sm:h-12"
                    />
                  </div>
                  <p className="mt-1 text-sm font-semibold text-[var(--accent)] sm:text-base sm:font-medium">
                    {BOOK_METADATA.subtitle}
                  </p>
                  <p className="mt-1 text-xs text-[var(--ink-muted)] sm:text-sm">
                    المؤلف: {BOOK_METADATA.author}
                  </p>
                  <p className="mt-3 text-[13px] leading-relaxed text-[var(--ink)]/90 sm:mt-4 sm:text-sm">
                    {BOOK_METADATA.summary}
                  </p>

                  <div className="mt-4 flex flex-col gap-2.5 sm:mt-5 sm:flex-row sm:flex-wrap sm:items-center">
                    <motion.a
                      whileTap={{ scale: 0.96 }}
                      href={PDF_DOWNLOAD_URL}
                      download="يبقى-الأثر-خالد-محمد-البلاهدي.pdf"
                      className="btn-brass inline-flex h-[42px] w-full items-center justify-center gap-2 rounded-xl px-5 text-sm font-semibold sm:h-auto sm:w-auto sm:py-2.5"
                    >
                      <Download className="h-4 w-4 shrink-0" />
                      تحميل النسخة الكاملة (PDF)
                    </motion.a>
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.95 }}
                      onClick={onOpenShare}
                      aria-label="مشاركة الكتاب ورمز QR"
                      title="مشاركة الرابط أو رمز QR"
                      className="inline-flex h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-4 text-sm font-semibold text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] sm:w-auto"
                    >
                      <QrCode className="h-4 w-4 shrink-0" />
                      مشاركة / QR
                    </motion.button>
                    <PWAInstallButton variant="button" />
                  </div>

                  {offline.supported && (
                    <div className="mt-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)]/70 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs font-semibold text-[var(--ink)]">
                          {offline.status === 'ready' ? (
                            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                          ) : (
                            <WifiOff className="h-4 w-4 text-[var(--accent)]" />
                          )}
                          <span>
                            {offline.status === 'ready'
                              ? 'الكتاب جاهز للقراءة دون إنترنت'
                              : offline.status === 'downloading'
                              ? `جارٍ حفظ الصفحات (${offline.downloaded}/${offline.total})`
                              : offline.status === 'error'
                              ? 'تعذر الحفظ — تأكد من الاتصال وحاول مجدداً'
                              : 'حفظ الكتاب للقراءة دون إنترنت (~9 MB)'}
                          </span>
                        </div>
                        {offline.status === 'downloading' ? (
                          <button
                            type="button"
                            onClick={offline.cancelDownload}
                            className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-solid)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink-muted)] hover:text-[var(--ink)]"
                          >
                            إلغاء
                          </button>
                        ) : offline.status !== 'ready' ? (
                          <button
                            type="button"
                            onClick={() => void offline.startDownload()}
                            className="rounded-lg border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-3 py-1 text-[11px] font-semibold text-[var(--accent)] transition-colors hover:bg-[var(--accent)] hover:text-white dark:hover:text-[#161009]"
                          >
                            حفظ الآن
                          </button>
                        ) : null}
                      </div>
                      {(offline.status === 'downloading' || (offline.downloaded > 0 && offline.status !== 'ready')) && (
                        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--border-hairline)]">
                          <div
                            className="h-full rounded-full transition-all duration-200"
                            style={{
                              width: `${offline.progressPercent}%`,
                              marginRight: 0,
                              marginLeft: 'auto',
                              background: 'linear-gradient(to left, var(--brass-bottom), var(--brass-top))',
                            }}
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              <dl className="mt-5 grid grid-cols-2 gap-2.5 border-t border-[var(--border-hairline)] pt-4 text-sm sm:mt-6 sm:grid-cols-4 sm:gap-3 sm:pt-5">
                <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)]/65 px-3 py-2.5 text-center sm:text-right">
                  <dt className="text-[11px] font-medium text-[var(--ink-muted)]">الطبعة</dt>
                  <dd className="mt-1 text-[13px] font-semibold text-[var(--ink)] sm:text-sm sm:font-medium">
                    {BOOK_METADATA.edition}
                  </dd>
                </div>
                <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)]/65 px-3 py-2.5 text-center sm:text-right">
                  <dt className="text-[11px] font-medium text-[var(--ink-muted)]">مكان وسنة النشر</dt>
                  <dd className="mt-1 text-[13px] font-semibold text-[var(--ink)] sm:text-sm sm:font-medium">
                    {BOOK_METADATA.city} · {BOOK_METADATA.year}
                  </dd>
                </div>
                <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)]/65 px-3 py-2.5 text-center sm:text-right">
                  <dt className="text-[11px] font-medium text-[var(--ink-muted)]">عدد الصفحات</dt>
                  <dd className="font-mono-num mt-1 text-[13px] font-semibold text-[var(--ink)] sm:text-sm sm:font-medium">
                    {BOOK_METADATA.totalPdfPages} صفحة
                    <span className="mt-0.5 block text-[10px] font-normal text-[var(--ink-muted)]">
                      ({BOOK_METADATA.printedPagesCount} مرقّمة)
                    </span>
                  </dd>
                </div>
                <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)]/65 px-3 py-2.5 text-center sm:text-right">
                  <dt className="text-[11px] font-medium text-[var(--ink-muted)]">رقم الإيداع</dt>
                  <dd className="font-mono-num mt-1 text-[13px] font-semibold text-[var(--ink)] sm:text-sm sm:font-medium">
                    {BOOK_METADATA.depositNumber}
                  </dd>
                </div>
              </dl>

              <div className="mt-3 flex flex-col items-center justify-between gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)]/65 px-4 py-3 sm:mt-4 sm:flex-row">
                <span className="text-xs font-medium text-[var(--ink-muted)]">
                  الرقم المعياري الدولي (ISBN)
                </span>
                <div className="inline-flex items-center rounded-lg border border-[var(--border-hairline)] bg-white p-1.5 shadow-2xs">
                  <img
                    src={assetUrl('/isbn-barcode.png')}
                    alt="ISBN 9786030696451"
                    referrerPolicy="no-referrer"
                    draggable={false}
                    className="h-auto w-[132px] select-none object-contain sm:w-[126px]"
                  />
                </div>
              </div>

              <div className="mt-6 hidden border-t border-[var(--border-hairline)] pt-5 sm:block">
                <h4 className="text-xs font-semibold text-[var(--ink-muted)]">
                  اختصارات لوحة المفاتيح
                </h4>
                <div className="mt-3 grid grid-cols-3 gap-x-6 gap-y-2 text-xs text-[var(--ink)]/90">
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
