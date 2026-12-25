import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Bell, CheckCircle2, Heart, Mail, X } from 'lucide-react';
import type { LibraryBookEntry } from '../types';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { isValidEmailAddress } from '../lib/sanitize';
import { subscribeToReleaseAlert } from '../lib/firebase';

interface ReleaseAlertModalProps {
  book: LibraryBookEntry | null;
  defaultEmail?: string | null;
  isWishlisted: boolean;
  isSubscribed: boolean;
  onToggleWishlist: (bookId: string) => void;
  onSubscribed: (bookId: string) => void;
  onClose: () => void;
}

export function ReleaseAlertModal({
  book,
  defaultEmail,
  isWishlisted,
  isSubscribed,
  onToggleWishlist,
  onSubscribed,
  onClose,
}: ReleaseAlertModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, Boolean(book));
  const [email, setEmail] = useState(defaultEmail || '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [browserPerm, setBrowserPerm] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported'
  );

  useEffect(() => {
    if (!book) return;
    setError(null);
    if (defaultEmail) {
      setEmail((prev) => prev || defaultEmail);
    }
  }, [book, defaultEmail]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!book) return;
    const trimmed = email.trim();
    if (!isValidEmailAddress(trimmed)) {
      setError('يرجى إدخال بريد إلكتروني صحيح.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await subscribeToReleaseAlert(book.id, trimmed);
      onSubscribed(book.id);
    } catch {
      setError('تعذر حفظ الاشتراك الآن. حاول مجدداً بعد لحظات.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleEnableBrowserNotifications = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    try {
      const result = await Notification.requestPermission();
      setBrowserPerm(result);
    } catch {
      // ignore permission errors
    }
  };

  return (
    <AnimatePresence>
      {book && (
        <motion.div
          key="release-alert-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/62 px-[max(0.75rem,var(--safe-x))] py-4 backdrop-blur-md"
          onClick={onClose}
        >
          <motion.div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-label={`تنبيه صدور ${book.title}`}
            initial={{ opacity: 0, scale: 0.95, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ type: 'spring', stiffness: 360, damping: 30 }}
            onClick={(e) => e.stopPropagation()}
            className="luxury-panel flex w-full max-w-md flex-col overflow-hidden rounded-2xl text-[var(--ink)]"
          >
            <div className="brass-hairline-top h-[1.5px] w-full shrink-0" />
            <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-5 py-3.5">
              <div className="flex items-center gap-2">
                <Bell className="h-4.5 w-4.5 text-[var(--accent)]" />
                <h2 className="font-display text-lg font-bold">{book.title}</h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="إغلاق"
                className="flex h-9 w-9 items-center justify-center rounded-xl text-[var(--ink-muted)] transition-colors hover:bg-[var(--accent-soft)] hover:text-[var(--ink)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 p-5 text-sm">
              <p className="leading-relaxed text-[var(--ink-muted)]">{book.summary}</p>

              {/* Wishlist quick toggle */}
              <button
                type="button"
                onClick={() => onToggleWishlist(book.id)}
                className={`flex h-10 w-full items-center justify-center gap-2 rounded-xl border text-xs font-semibold transition-colors ${
                  isWishlisted
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink)] hover:border-[var(--accent)]'
                }`}
              >
                <Heart className={`h-4 w-4 ${isWishlisted ? 'fill-current' : ''}`} />
                {isWishlisted ? 'محفوظ في قائمة «أرغب بقراءته»' : 'إضافة إلى قائمة «أرغب بقراءته»'}
              </button>

              {/* Email release subscription */}
              {isSubscribed ? (
                <div className="flex items-center gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>تم تسجيل تنبيهك بنجاح — سنخبرك فور صدور هذا الكتاب.</span>
                </div>
              ) : (
                <form onSubmit={(e) => void handleSubmit(e)} className="space-y-2.5">
                  <label
                    htmlFor="release-alert-email"
                    className="flex items-center gap-1.5 text-xs font-medium text-[var(--ink)]"
                  >
                    <Mail className="h-3.5 w-3.5 text-[var(--accent)]" />
                    <span>نبّهني عبر البريد فور الصدور</span>
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="release-alert-email"
                      type="email"
                      required
                      dir="ltr"
                      maxLength={160}
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (error) setError(null);
                      }}
                      placeholder="name@example.com"
                      className="h-10 min-w-0 flex-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 text-left text-xs text-[var(--ink)] transition-colors focus:border-[var(--accent)] focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={submitting}
                      className="btn-brass h-10 shrink-0 rounded-xl px-4 text-xs font-semibold disabled:opacity-60"
                    >
                      {submitting ? 'جارٍ...' : 'اشتراك'}
                    </button>
                  </div>
                  {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
                </form>
              )}

              {/* Optional browser notifications permission */}
              {browserPerm !== 'unsupported' && (
                <div className="flex items-center justify-between border-t border-[var(--border-hairline)] pt-3 text-xs">
                  <span className="text-[var(--ink-muted)]">إشعارات المتصفح عند الإصدار</span>
                  {browserPerm === 'granted' ? (
                    <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                      مفعّلة
                    </span>
                  ) : browserPerm === 'denied' ? (
                    <span className="text-[var(--ink-muted)]">مرفوضة من المتصفح</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleEnableBrowserNotifications()}
                      className="font-semibold text-[var(--accent)] underline-offset-4 hover:underline"
                    >
                      تفعيل
                    </button>
                  )}
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
