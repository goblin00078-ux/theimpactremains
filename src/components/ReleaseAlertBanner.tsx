import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Bell, BookOpen, X } from 'lucide-react';
import type { ReleaseAlertRecord } from '../types';
import { isAlertVisibleToReader } from '../lib/adminAnalytics';

const DISMISSED_KEY = 'athar_dismissed_alerts_v1';

function loadDismissedAlertIds(): string[] {
  try {
    const raw = window.localStorage.getItem(DISMISSED_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function saveDismissedAlertIds(ids: string[]): void {
  try {
    window.localStorage.setItem(DISMISSED_KEY, JSON.stringify(ids.slice(-100)));
  } catch {
    // ignore private mode / storage errors
  }
}

interface ReleaseAlertBannerProps {
  alerts: ReleaseAlertRecord[];
  onOpenBook?: (bookId: string) => void;
}

export function ReleaseAlertBanner({ alerts, onOpenBook }: ReleaseAlertBannerProps) {
  const [dismissedIds, setDismissedIds] = useState<string[]>(() =>
    typeof window === 'undefined' ? [] : loadDismissedAlertIds()
  );

  const visibleAlerts = useMemo(() => {
    const dismissedSet = new Set(dismissedIds);
    const now = Date.now();
    return alerts.filter((a) => isAlertVisibleToReader(a, now, dismissedSet));
  }, [alerts, dismissedIds]);

  const current = visibleAlerts[0] ?? null;

  const handleDismiss = () => {
    if (!current) return;
    const next = Array.from(new Set([...dismissedIds, current.id]));
    setDismissedIds(next);
    saveDismissedAlertIds(next);
  };

  return (
    <AnimatePresence initial={false}>
      {current && (
        <motion.div
          key={current.id}
          dir="rtl"
          role="status"
          initial={{ opacity: 0, height: 0, marginBottom: 0 }}
          animate={{ opacity: 1, height: 'auto', marginBottom: 20 }}
          exit={{ opacity: 0, height: 0, marginBottom: 0 }}
          transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
          className="overflow-hidden"
        >
          <div className="luxury-panel brass-hairline-top flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3 text-xs sm:px-5">
            <div className="flex min-w-0 flex-1 items-start gap-3">
              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
                <Bell className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <div className="font-bold text-[var(--ink)]">{current.title}</div>
                <p className="mt-0.5 leading-relaxed text-[var(--ink-muted)]">{current.message}</p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {current.bookId && onOpenBook && (
                <button
                  type="button"
                  onClick={() => onOpenBook(current.bookId)}
                  className="btn-brass inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-[11px] font-semibold"
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  عرض الكتاب
                </button>
              )}
              <button
                type="button"
                onClick={handleDismiss}
                aria-label="إغلاق التنبيه"
                className="icon-btn h-8 w-8 rounded-xl"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
