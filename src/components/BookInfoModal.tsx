import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X, Download, QrCode, WifiOff, CheckCircle2, Trash2, Award, ShieldCheck, User as UserIcon, ChevronDown, Sparkles, Tag, Clock } from 'lucide-react';
import { DEFAULT_BOOK_ID, getBookById } from '../data/library';
import type { CmsAuthorRecord } from '../types';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { useOfflinePack } from '../hooks/useOfflinePack';
import { PWAInstallButton } from './PWAInstallButton';
import { IsbnBarcode } from './IsbnBarcode';
import { formatBookPrice, getEffectiveBookPrice, isNewBadgeActive } from '../lib/bookPricing';
import { sanitizeSafeHttpUrl } from '../lib/sanitize';

interface BookInfoModalProps {
  open: boolean;
  bookId?: string;
  authorProfile?: CmsAuthorRecord | null;
  offlineBlocked?: boolean;
  isPaidUnlocked?: boolean;
  canDownloadPdf?: boolean;
  downloadRestrictedByAdmin?: boolean;
  watermarkEnabled?: boolean;
  onToggleWatermark?: () => void;
  onOpenCertificate?: () => void;
  onOpenPrivacy?: () => void;
  onClose: () => void;
  onOpenShare: () => void;
}

export function BookInfoModal({
  open,
  bookId = DEFAULT_BOOK_ID,
  authorProfile = null,
  offlineBlocked = false,
  isPaidUnlocked = false,
  canDownloadPdf = true,
  downloadRestrictedByAdmin = false,
  watermarkEnabled = false,
  onToggleWatermark,
  onOpenCertificate,
  onOpenPrivacy,
  onClose,
  onOpenShare,
}: BookInfoModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, open);
  const [authorBioOpen, setAuthorBioOpen] = useState(false);
  useEffect(() => {
    if (!open) setAuthorBioOpen(false);
  }, [open, bookId]);
  const offline = useOfflinePack(bookId, undefined, { offlineBlocked });
  const book = getBookById(bookId);
  if (!book) return null;
  const coverUrl = book.coverThumbUrl ?? book.getPageThumbUrl?.(1) ?? '';
  const safePdfDownloadUrl = book.pdfDownloadUrl
    ? sanitizeSafeHttpUrl(book.pdfDownloadUrl)
    : null;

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
                {coverUrl && (
                  <div className="w-32 shrink-0 overflow-hidden rounded-xl border border-[var(--border-hairline)] shadow-[0_18px_40px_-14px_rgba(0,0,0,0.3)] sm:w-44 sm:rounded-lg">
                    <img
                      src={coverUrl}
                      alt={`غلاف كتاب ${book.title}`}
                      referrerPolicy="no-referrer"
                      className="h-auto w-full object-cover"
                    />
                  </div>
                )}

                <div className="w-full min-w-0 flex-1">
                  <div className="mb-1 flex justify-center sm:justify-start">
                    {book.wordmarkDarkUrl && book.wordmarkLightUrl ? (
                      <>
                        <img
                          src={book.wordmarkDarkUrl}
                          alt={book.title}
                          referrerPolicy="no-referrer"
                          draggable={false}
                          className="block h-10 w-auto select-none object-contain dark:hidden sm:h-12"
                        />
                        <img
                          src={book.wordmarkLightUrl}
                          alt={book.title}
                          referrerPolicy="no-referrer"
                          draggable={false}
                          className="hidden h-10 w-auto select-none object-contain dark:block sm:h-12"
                        />
                      </>
                    ) : (
                      <h3 className="font-display text-2xl font-bold text-[var(--ink)] sm:text-3xl">
                        {book.title}
                      </h3>
                    )}
                  </div>
                  <p className="mt-1 text-sm font-semibold text-[var(--accent)] sm:text-base sm:font-medium">
                    {book.subtitle}
                  </p>
                  <p className="mt-1 text-xs text-[var(--ink-muted)] sm:text-sm">
                    المؤلف: {book.author}
                  </p>
                  {(() => {
                    const showNew = isNewBadgeActive(book);
                    const eff = getEffectiveBookPrice(book);
                    const showPromo = eff.promoActive && !isPaidUnlocked;
                    if (!showNew && !showPromo && !book.isPaid) return null;
                    return (
                      <div className="mt-2.5 flex flex-wrap items-center justify-center gap-1.5 sm:justify-start">
                        {showNew && (
                          <span className="inline-flex items-center gap-1 rounded-md border border-emerald-600/35 bg-emerald-500/12 px-2.5 py-0.5 text-xs font-bold text-emerald-800 dark:border-emerald-400/35 dark:text-emerald-300">
                            <Sparkles className="h-3 w-3 shrink-0" />
                            <span>جديد</span>
                          </span>
                        )}
                        {showPromo && (
                          <span className="inline-flex items-center gap-1 rounded-md border border-rose-600/35 bg-rose-500/12 px-2.5 py-0.5 text-xs font-bold text-rose-700 dark:border-rose-400/35 dark:text-rose-300">
                            <Tag className="h-3 w-3 shrink-0" />
                            <span>{eff.promoLabel}</span>
                          </span>
                        )}
                        {book.isPaid && (
                          isPaidUnlocked ? (
                            <span className="inline-flex items-center gap-1 rounded-md border border-emerald-600/35 bg-emerald-500/12 px-2.5 py-0.5 text-xs font-semibold text-emerald-800 dark:border-emerald-400/35 dark:text-emerald-300">
                              <CheckCircle2 className="h-3 w-3 shrink-0" />
                              <span>مُتاح لحسابك</span>
                            </span>
                          ) : (
                            <span className="inline-flex max-w-full flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5 rounded-md border border-amber-600/35 bg-amber-500/12 px-2.5 py-0.5 text-xs font-semibold text-amber-800 dark:border-amber-400/35 dark:text-amber-300">
                              <span>إصدار مدفوع</span>
                              {eff.currentPrice > 0 && (
                                <>
                                  <span aria-hidden="true">•</span>
                                  <span className="font-mono-num font-bold">
                                    {formatBookPrice(eff.currentPrice, book.currency)}
                                  </span>
                                  {eff.hasDiscount && (
                                    <span className="font-mono-num text-[11px] font-normal text-[var(--ink-muted)] line-through">
                                      {formatBookPrice(eff.originalPrice, book.currency)}
                                    </span>
                                  )}
                                </>
                              )}
                            </span>
                          )
                        )}
                        {showPromo && eff.remainingLabelAr && (
                          <span className="inline-flex items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--ink-muted)]">
                            <Clock className="h-3 w-3 shrink-0 text-rose-600 dark:text-rose-400" />
                            <span>{eff.remainingLabelAr}</span>
                          </span>
                        )}
                      </div>
                    );
                  })()}
                  <p className="mt-3 text-[13px] leading-relaxed text-[var(--ink)]/90 sm:mt-4 sm:text-sm">
                    {book.summary}
                  </p>

                  <div className="mt-4 flex flex-col gap-2.5 sm:mt-5 sm:flex-row sm:flex-wrap sm:items-center">
                    {book.showPdfDownload !== false && canDownloadPdf && safePdfDownloadUrl && (
                      <motion.a
                        whileTap={{ scale: 0.96 }}
                        href={safePdfDownloadUrl}
                        download={book.pdfFilename || `${book.slug}.pdf`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn-brass inline-flex h-[42px] w-full items-center justify-center gap-2 rounded-xl px-5 text-sm font-semibold sm:h-auto sm:w-auto sm:py-2.5"
                      >
                        <Download className="h-4 w-4 shrink-0" />
                        تحميل النسخة الكاملة (PDF)
                      </motion.a>
                    )}
                    {book.showShareQr !== false && (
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
                    )}
                    <PWAInstallButton variant="button" />
                  </div>

                  {book.showPdfDownload !== false &&
                    safePdfDownloadUrl &&
                    downloadRestrictedByAdmin && (
                      <div className="mt-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
                        تم تقييد تحميل نسخة PDF لهذا الحساب من قِبل الإدارة. يمكنك متابعة القراءة داخل المنصة.
                      </div>
                    )}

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
                              : `حفظ الكتاب للقراءة دون إنترنت (~${offline.estimatedSizeMb} MB)`}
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
                        ) : offline.status === 'ready' || offline.downloaded > 0 ? (
                          <button
                            type="button"
                            onClick={() => void offline.removeOfflinePack()}
                            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-solid)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink-muted)] transition-colors hover:border-red-500/40 hover:text-red-600 dark:hover:text-red-400"
                          >
                            <Trash2 className="h-3 w-3" />
                            تحرير المساحة
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void offline.startDownload()}
                            className="rounded-lg border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-3 py-1 text-[11px] font-semibold text-[var(--accent)] transition-colors hover:bg-[var(--accent)] hover:text-white dark:hover:text-[#161009]"
                          >
                            حفظ الآن
                          </button>
                        )}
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
                    {book.edition}
                  </dd>
                </div>
                <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)]/65 px-3 py-2.5 text-center sm:text-right">
                  <dt className="text-[11px] font-medium text-[var(--ink-muted)]">مكان وسنة النشر</dt>
                  <dd className="mt-1 text-[13px] font-semibold text-[var(--ink)] sm:text-sm sm:font-medium">
                    {book.city} · {book.year}
                  </dd>
                </div>
                {book.totalPages && (
                  <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)]/65 px-3 py-2.5 text-center sm:text-right">
                    <dt className="text-[11px] font-medium text-[var(--ink-muted)]">عدد الصفحات</dt>
                    <dd className="font-mono-num mt-1 text-[13px] font-semibold text-[var(--ink)] sm:text-sm sm:font-medium">
                      {book.totalPages} صفحة
                      {book.printedPagesCount ? (
                        <span className="mt-0.5 block text-[10px] font-normal text-[var(--ink-muted)]">
                          ({book.printedPagesCount} مرقّمة)
                        </span>
                      ) : null}
                    </dd>
                  </div>
                )}
                {book.depositNumber && (
                  <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)]/65 px-3 py-2.5 text-center sm:text-right">
                    <dt className="text-[11px] font-medium text-[var(--ink-muted)]">رقم الإيداع</dt>
                    <dd className="font-mono-num mt-1 text-[13px] font-semibold text-[var(--ink)] sm:text-sm sm:font-medium">
                      {book.depositNumber}
                    </dd>
                  </div>
                )}
              </dl>

              {book.isbn && (
                <div className="mt-3 flex flex-col items-center justify-between gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)]/65 px-4 py-3 sm:mt-4 sm:flex-row">
                  <span className="text-xs font-medium text-[var(--ink-muted)]">
                    الرقم المعياري الدولي (ISBN)
                  </span>
                  {book.isbnBarcodeUrl ? (
                    <div className="inline-flex items-center rounded-lg border border-[var(--border-hairline)] bg-white p-1.5 shadow-2xs">
                      <img
                        src={book.isbnBarcodeUrl}
                        alt={`ISBN ${book.isbn}`}
                        referrerPolicy="no-referrer"
                        draggable={false}
                        className="h-auto w-[132px] select-none object-contain sm:w-[126px]"
                      />
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-1 sm:items-end">
                      <IsbnBarcode isbn={book.isbn} compact />
                      <span className="font-mono-num text-[10px] font-medium text-[var(--ink-muted)]">
                        {book.isbn}
                      </span>
                    </div>
                  )}
                </div>
              )}

              {authorProfile && (authorProfile.bio.trim() || authorProfile.photoUrl.trim()) && (
                <div className="mt-4 flex flex-col items-center gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)]/70 p-4 text-center sm:flex-row sm:items-start sm:text-right">
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[var(--border-hairline)] bg-[var(--surface-solid)]">
                    {authorProfile.photoUrl.trim() ? (
                      <img
                        src={authorProfile.photoUrl}
                        alt={authorProfile.name || book.author}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <UserIcon className="h-6 w-6 text-[var(--ink-muted)]" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[11px] font-semibold text-[var(--accent)]">عن المؤلف</div>
                    {authorProfile.bio.trim() ? (
                      <>
                        {/* Mobile: collapsible toggle on author name */}
                        <button
                          type="button"
                          onClick={() => setAuthorBioOpen((prev) => !prev)}
                          aria-expanded={authorBioOpen}
                          className="mt-0.5 inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-0.5 text-sm font-bold text-[var(--ink)] transition-colors hover:bg-[var(--accent-soft)] sm:hidden"
                        >
                          <span>{authorProfile.name || book.author}</span>
                          <ChevronDown
                            className={`h-4 w-4 text-[var(--accent)] transition-transform duration-200 ${
                              authorBioOpen ? 'rotate-180' : ''
                            }`}
                          />
                        </button>
                        {/* Desktop/tablet: static name */}
                        <div className="mt-0.5 hidden text-sm font-bold text-[var(--ink)] sm:block">
                          {authorProfile.name || book.author}
                        </div>
                        {/* Mobile collapsible bio */}
                        <AnimatePresence initial={false}>
                          {authorBioOpen && (
                            <motion.p
                              key="author-bio-mobile"
                              initial={{ opacity: 0, height: 0 }}
                              animate={{ opacity: 1, height: 'auto' }}
                              exit={{ opacity: 0, height: 0 }}
                              transition={{ duration: 0.2 }}
                              className="mt-1.5 overflow-hidden text-xs leading-relaxed text-[var(--ink-muted)] sm:hidden"
                            >
                              {authorProfile.bio}
                            </motion.p>
                          )}
                        </AnimatePresence>
                        {/* Desktop/tablet always-visible bio */}
                        <p className="mt-1 hidden text-xs leading-relaxed text-[var(--ink-muted)] sm:block">
                          {authorProfile.bio}
                        </p>
                      </>
                    ) : (
                      <div className="mt-0.5 text-sm font-bold text-[var(--ink)]">
                        {authorProfile.name || book.author}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Quick reader options: completion certificate, subtle watermark, privacy */}
              <div className="mt-4 flex flex-col items-center justify-center gap-2 border-t border-[var(--border-hairline)] pt-4 sm:flex-row sm:flex-wrap sm:justify-between">
                <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
                  {onOpenCertificate && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenCertificate();
                      }}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                    >
                      <Award className="h-3.5 w-3.5 text-[var(--accent)]" />
                      شهادة إتمام القراءة
                    </button>
                  )}
                  {onToggleWatermark && (
                    <button
                      type="button"
                      onClick={onToggleWatermark}
                      aria-pressed={watermarkEnabled}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 text-xs font-medium text-[var(--ink)] transition-colors hover:border-[var(--accent)]"
                    >
                      <span
                        className={`h-2 w-2 rounded-full ${
                          watermarkEnabled ? 'bg-[var(--accent)]' : 'bg-[var(--border-strong)]'
                        }`}
                      />
                      علامة حفظ الحقوق
                    </button>
                  )}
                </div>
                {onOpenPrivacy && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenPrivacy();
                    }}
                    className="inline-flex h-9 items-center gap-1.5 text-xs font-medium text-[var(--ink-muted)] transition-colors hover:text-[var(--ink)]"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    الخصوصية وحذف البيانات
                  </button>
                )}
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
