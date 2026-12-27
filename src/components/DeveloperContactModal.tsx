import { useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Code2, Copy, Mail, MessageCircle, Phone, X } from 'lucide-react';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { DEVELOPER_INFO } from '../lib/developerInfo';
import { LIBRARY_BRAND } from '../data/library';

interface DeveloperContactModalProps {
  open: boolean;
  onClose: () => void;
}

export function DeveloperContactModal({ open, onClose }: DeveloperContactModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, open);
  const [copiedKey, setCopiedKey] = useState<'phone' | 'email' | null>(null);

  const handleCopy = async (key: 'phone' | 'email', value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 2200);
    } catch {
      // Clipboard API may be blocked in restricted contexts.
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="dev-contact-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/62 px-[max(0.75rem,var(--safe-x))] py-3 backdrop-blur-md sm:px-4"
          onClick={onClose}
        >
          <motion.div
            ref={dialogRef}
            key="dev-contact-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="معلومات المطور والتواصل"
            initial={{ opacity: 0, scale: 0.95, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ type: 'spring', stiffness: 360, damping: 30 }}
            onClick={(e) => e.stopPropagation()}
            dir="rtl"
            className="luxury-panel flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl text-[var(--ink)]"
          >
            <div className="brass-hairline-top h-[1.5px] w-full shrink-0" />

            <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-5 py-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
                  <Code2 className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-[var(--ink)]">معلومات المطور والتواصل</h2>
                  <p className="text-[11px] text-[var(--ink-muted)]">{LIBRARY_BRAND.title}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="إغلاق نافذة معلومات المطور"
                className="flex h-9 w-9 items-center justify-center rounded-xl text-[var(--ink-muted)] transition-colors hover:bg-[var(--accent-soft)] hover:text-[var(--ink)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="quiet-scroll space-y-4 overflow-y-auto p-5">
              <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] p-4 text-center">
                <div dir="ltr" className="font-display text-lg font-bold text-[var(--ink)]">
                  {DEVELOPER_INFO.name}
                </div>
                <p className="mt-1 text-xs text-[var(--ink-muted)]">{DEVELOPER_INFO.role}</p>
                <p className="mt-2 text-[11px] leading-relaxed text-[var(--ink-muted)]">
                  جميع الحقوق محفوظة لـ «{LIBRARY_BRAND.title}». للتواصل التقني، الإبلاغ عن مشكلة، أو اقتراح تطويرات جديدة:
                </p>
              </div>

              <div className="space-y-2.5">
                {/* Phone */}
                <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3.5 py-2.5">
                  <a
                    href={DEVELOPER_INFO.phoneHref}
                    className="flex min-w-0 flex-1 items-center gap-3 transition-colors hover:text-[var(--accent)]"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]">
                      <Phone className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 text-right">
                      <div className="text-[11px] text-[var(--ink-muted)]">جوال (اتصال مباشر)</div>
                      <div dir="ltr" className="font-mono-num text-sm font-semibold text-[var(--ink)]">
                        {DEVELOPER_INFO.phoneDisplay}
                      </div>
                    </div>
                  </a>
                  <button
                    type="button"
                    onClick={() => void handleCopy('phone', DEVELOPER_INFO.phoneDisplay)}
                    aria-label="نسخ رقم الجوال"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] text-[var(--ink-muted)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
                  >
                    {copiedKey === 'phone' ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  </button>
                </div>

                {/* WhatsApp */}
                <a
                  href={DEVELOPER_INFO.whatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 transition hover:border-emerald-500/60"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-500/20 text-emerald-700 dark:text-emerald-400">
                      <MessageCircle className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 text-right">
                      <div className="text-[11px] text-emerald-800/80 dark:text-emerald-300/80">واتساب</div>
                      <div dir="ltr" className="font-mono-num text-sm font-semibold text-emerald-800 dark:text-emerald-300">
                        {DEVELOPER_INFO.phoneDisplay}
                      </div>
                    </div>
                  </div>
                  <span className="shrink-0 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white">
                    محادثة
                  </span>
                </a>

                {/* Email */}
                <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3.5 py-2.5">
                  <a
                    href={DEVELOPER_INFO.emailHref}
                    className="flex min-w-0 flex-1 items-center gap-3 transition-colors hover:text-[var(--accent)]"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]">
                      <Mail className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 text-right">
                      <div className="text-[11px] text-[var(--ink-muted)]">البريد الإلكتروني</div>
                      <div dir="ltr" className="truncate font-mono text-xs font-semibold text-[var(--ink)] sm:text-sm">
                        {DEVELOPER_INFO.email}
                      </div>
                    </div>
                  </a>
                  <button
                    type="button"
                    onClick={() => void handleCopy('email', DEVELOPER_INFO.email)}
                    aria-label="نسخ البريد الإلكتروني"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] text-[var(--ink-muted)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
                  >
                    {copiedKey === 'email' ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
