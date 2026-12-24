import { useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Download, Share, PlusSquare, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { cn } from '../lib/cn';

interface PWAInstallButtonProps {
  variant?: 'menu-item' | 'button';
  className?: string;
  onActionComplete?: () => void;
}

export function PWAInstallButton({
  variant = 'button',
  className,
  onActionComplete,
}: PWAInstallButtonProps) {
  const { canPromptInstall, isInstalled, isIOS, promptInstall } = usePWAInstall();
  const [iosGuideOpen, setIosGuideOpen] = useState(false);
  const guideRef = useRef<HTMLDivElement>(null);

  useFocusTrap(guideRef, iosGuideOpen);

  // Never show when already running as an installed standalone app or when browser offers no install path
  if (isInstalled || (!canPromptInstall && !isIOS)) {
    return null;
  }

  const handleClick = async () => {
    if (canPromptInstall) {
      await promptInstall();
      onActionComplete?.();
    } else if (isIOS) {
      setIosGuideOpen(true);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        className={cn(
          variant === 'menu-item'
            ? 'flex w-full items-center gap-3 rounded-xl px-3 py-3 text-right text-sm font-medium text-[var(--ink)] transition-colors hover:bg-[var(--accent-soft)]'
            : 'inline-flex h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-4 text-sm font-semibold text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] sm:w-auto',
          className
        )}
      >
        <Download className="h-4 w-4 shrink-0 text-[var(--accent)]" />
        <span>تثبيت الكتاب كتطبيق</span>
      </button>

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {iosGuideOpen && (
              <motion.div
                key="ios-pwa-backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18 }}
                dir="rtl"
                className="fixed inset-0 z-[80] flex items-center justify-center bg-black/62 px-[max(1rem,var(--safe-x))] py-4 backdrop-blur-md"
                onClick={() => setIosGuideOpen(false)}
              >
                <motion.div
                  ref={guideRef}
                  key="ios-pwa-dialog"
                  role="dialog"
                  aria-modal="true"
                  aria-label="خطوات تثبيت الكتاب على iPhone و iPad"
                  initial={{ opacity: 0, scale: 0.95, y: 12 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.96, y: 10 }}
                  transition={{ type: 'spring', stiffness: 360, damping: 30 }}
                  onClick={(e) => e.stopPropagation()}
                  className="luxury-panel w-full max-w-sm overflow-hidden rounded-2xl text-[var(--ink)]"
                >
                  <div className="brass-hairline-top h-[1.5px] w-full" />
                  <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-5 py-3.5">
                    <h3 className="font-display text-xl font-bold leading-normal">
                      تثبيت «يبقى الأثر»
                    </h3>
                    <button
                      type="button"
                      onClick={() => setIosGuideOpen(false)}
                      aria-label="إغلاق تعليمات التثبيت"
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--accent-soft)] hover:text-[var(--ink)]"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="space-y-3 p-5 text-sm leading-relaxed">
                    <p className="text-[var(--ink-muted)]">
                      لإضافة الكتاب على شاشتك الرئيسية وقراءته بدون إنترنت على أجهزة Apple:
                    </p>
                    <ol className="space-y-2.5 text-[var(--ink)]">
                      <li className="flex items-center gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2.5">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]">
                          <Share className="h-4 w-4" />
                        </span>
                        <span>اضغط على أيقونة «مشاركة» في شريط المتصفح Safari.</span>
                      </li>
                      <li className="flex items-center gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2.5">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]">
                          <PlusSquare className="h-4 w-4" />
                        </span>
                        <span>اختر «إضافة إلى الشاشة الرئيسية» ثم اضغط «إضافة».</span>
                      </li>
                    </ol>
                    <button
                      type="button"
                      onClick={() => {
                        setIosGuideOpen(false);
                        onActionComplete?.();
                      }}
                      className="btn-brass mt-2 w-full rounded-xl py-2.5 text-sm font-semibold"
                    >
                      حسناً، فهمت
                    </button>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </>
  );
}
