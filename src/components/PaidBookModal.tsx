import { useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Check,
  Copy,
  Eye,
  Lock,
  Mail,
  MessageCircle,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { formatBookPrice } from '../lib/bookPricing';
import { DEVELOPER_INFO } from '../lib/developerInfo';
import type { LibraryBookEntry } from '../types';

interface PaidBookModalProps {
  book: LibraryBookEntry | null;
  authorWhatsappNumber?: string | null;
  userEmail?: string | null;
  isAdminUser?: boolean;
  onSignIn: () => void;
  onAdminPreview?: (book: LibraryBookEntry) => void;
  onClose: () => void;
}

export function PaidBookModal({
  book,
  authorWhatsappNumber,
  userEmail,
  isAdminUser = false,
  onSignIn,
  onAdminPreview,
  onClose,
}: PaidBookModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);
  useFocusTrap(dialogRef, Boolean(book));

  const priceLabel = book ? formatBookPrice(book.price, book.currency) : '';

  const buildOrderMessage = (target: LibraryBookEntry): string => {
    const lines = [
      'السلام عليكم، أرغب في شراء كتاب مدفوع من «مكتبة الأثر»:',
      `الكتاب: ${target.title}`,
      `السعر: ${formatBookPrice(target.price, target.currency)}`,
      `معرّف الإصدار: ${target.id}`,
    ];
    if (userEmail) {
      lines.push(`حساب القارئ: ${userEmail}`);
    }
    return lines.join('\n');
  };

  const handleCopy = async (target: LibraryBookEntry) => {
    try {
      await navigator.clipboard.writeText(buildOrderMessage(target));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <AnimatePresence>
      {book && (
        <motion.div
          key="paid-book-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/62 px-[max(0.75rem,var(--safe-x))] py-4 backdrop-blur-md"
          onClick={onClose}
        >
          <motion.div
            ref={dialogRef}
            key="paid-book-dialog"
            role="dialog"
            aria-modal="true"
            aria-label={`شراء كتاب ${book.title}`}
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            transition={{ type: 'spring', stiffness: 360, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
            className="luxury-panel flex max-h-[90vh] w-full max-w-md flex-col overflow-hidden rounded-2xl text-[var(--ink)]"
          >
            <div className="brass-hairline-top h-[2px] w-full shrink-0" />

            <div className="flex items-start justify-between gap-3 border-b border-[var(--border-hairline)] px-5 py-4">
              <div className="flex items-center gap-2 text-[var(--accent)]">
                <Lock className="h-4 w-4 shrink-0" />
                <span className="text-xs font-bold tracking-wide">إصدار مدفوع</span>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="إغلاق"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ink-muted)] transition-colors hover:bg-[var(--accent-soft)] hover:text-[var(--ink)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="quiet-scroll space-y-5 overflow-y-auto px-5 py-5">
              {/* Book Header */}
              <div className="flex items-start gap-4">
                <div
                  data-protected-media="true"
                  className="relative w-20 shrink-0 select-none overflow-hidden rounded-lg border border-[#d4a96a]/60 bg-[var(--surface-elevated)] shadow-md"
                >
                  {book.coverThumbUrl ? (
                    <img
                      src={book.coverThumbUrl}
                      alt={`غلاف كتاب ${book.title}`}
                      draggable={false}
                      referrerPolicy="no-referrer"
                      className="pointer-events-none aspect-[1043/1451] w-full select-none object-cover"
                    />
                  ) : (
                    <div className="flex aspect-[1043/1451] w-full items-center justify-center p-2 text-center text-[10px] text-[var(--ink-muted)]">
                      {book.title}
                    </div>
                  )}
                  <span className="absolute inset-0 flex items-center justify-center bg-black/32">
                    <span className="flex h-8 w-8 items-center justify-center rounded-full border border-[#e7c687]/75 bg-[#18130d]/85 text-[#f3d494] shadow">
                      <Lock className="h-3.5 w-3.5" />
                    </span>
                  </span>
                </div>

                <div className="min-w-0 flex-1 space-y-1.5">
                  <h2 className="font-display text-lg font-bold leading-snug text-[var(--ink)]">
                    {book.title}
                  </h2>
                  {book.author && (
                    <p className="text-xs text-[var(--ink-muted)]">{book.author}</p>
                  )}
                  <div className="inline-flex items-center gap-1.5 rounded-lg border border-[#d4a96a]/55 bg-[var(--accent-soft)] px-2.5 py-1 text-xs font-bold text-[var(--accent)]">
                    <Lock className="h-3 w-3 shrink-0" />
                    <span>{priceLabel}</span>
                  </div>
                </div>
              </div>

              {/* Lock Notice */}
              <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] p-3.5 text-xs leading-relaxed text-[var(--ink-muted)]">
                <div className="mb-1 flex items-center gap-1.5 font-bold text-[var(--ink)]">
                  <ShieldCheck className="h-4 w-4 text-[var(--accent)]" />
                  المحتوى مغلق حتى إتمام الشراء
                </div>
                <p>
                  هذا الإصدار مدفوع ولا يمكن فتحه أو قراءة صفحاته إلا بعد الشراء وتفعيل صلاحية الوصول. تواصل مباشرةً لإتمام الطلب وتأكيد النسخة الخاصة بك.
                </p>
              </div>

              {!userEmail && (
                <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3.5 py-2.5 text-[11px] text-[var(--ink-muted)]">
                  <span>سجّل الدخول بحساب Google لربط طلب الشراء ببريدك.</span>
                  <button
                    type="button"
                    onClick={onSignIn}
                    className="shrink-0 font-semibold text-[var(--accent)] hover:underline"
                  >
                    تسجيل الدخول
                  </button>
                </div>
              )}

              {/* Direct Purchase Actions */}
              <div className="space-y-2">
                {(() => {
                  const rawBookWa = String(book.whatsappNumber ?? '').replace(/\D/g, '');
                  const rawAuthorWa = String(authorWhatsappNumber ?? '').replace(/\D/g, '');
                  const resolvedWa =
                    (rawBookWa.length >= 8 && rawBookWa.length <= 15 ? rawBookWa : '') ||
                    (rawAuthorWa.length >= 8 && rawAuthorWa.length <= 15 ? rawAuthorWa : '') ||
                    DEVELOPER_INFO.whatsappNumber;
                  const waHref = `https://wa.me/${resolvedWa}?text=${encodeURIComponent(
                    buildOrderMessage(book)
                  )}`;
                  return (
                    <a
                      href={waHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-brass flex h-11 w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold"
                    >
                      <MessageCircle className="h-4 w-4" />
                      طلب الشراء عبر واتساب
                    </a>
                  );
                })()}

                <div className="grid grid-cols-2 gap-2">
                  <a
                    href={`mailto:${DEVELOPER_INFO.email}?subject=${encodeURIComponent(
                      `طلب شراء كتاب: ${book.title}`
                    )}&body=${encodeURIComponent(buildOrderMessage(book))}`}
                    className="admin-btn h-10 w-full"
                  >
                    <Mail className="h-3.5 w-3.5" />
                    عبر البريد
                  </a>
                  <button
                    type="button"
                    onClick={() => void handleCopy(book)}
                    className="admin-btn h-10 w-full"
                  >
                    {copied ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copied ? 'تم النسخ' : 'نسخ التفاصيل'}
                  </button>
                </div>
              </div>

              {/* Admin-only discreet preview link */}
              {isAdminUser && onAdminPreview && (
                <div className="border-t border-[var(--border-hairline)] pt-3 text-center">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onAdminPreview(book);
                    }}
                    className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--ink-muted)] transition-colors hover:text-[var(--accent)]"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    معاينة الكتاب (صلاحية الإدارة فقط)
                  </button>
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
