import { AnimatePresence, motion } from 'framer-motion';
import { BookOpen, RotateCcw, X } from 'lucide-react';
import { getChapterForPage, getPageThumbUrl, getPrintedPageLabel } from '../data/bookData';

interface ResumeReadingBannerProps {
  visible: boolean;
  pageNumber: number;
  hasSideRails: boolean;
  onContinue: () => void;
  onStartFromCover: () => void;
  onDismiss: () => void;
}

/**
 * Quiet editorial return card shown once when a returning reader opens the book
 * past the cover, offering instant continuation or a fresh start from page 1.
 */
export function ResumeReadingBanner({
  visible,
  pageNumber,
  hasSideRails,
  onContinue,
  onStartFromCover,
  onDismiss,
}: ResumeReadingBannerProps) {
  const chapter = getChapterForPage(pageNumber);
  const pageLabel = getPrintedPageLabel(pageNumber);

  return (
    <AnimatePresence>
      {visible && pageNumber > 1 && (
        <motion.div
          key="resume-reading-banner"
          role="status"
          aria-live="polite"
          initial={{ opacity: 0, y: -16, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -12, scale: 0.97 }}
          transition={{ type: 'spring', stiffness: 360, damping: 32 }}
          className={`pointer-events-auto fixed left-1/2 z-40 w-[calc(100vw-1.5rem)] max-w-sm -translate-x-1/2 ${
            hasSideRails ? 'top-3' : 'top-[max(3.75rem,calc(env(safe-area-inset-top)+3.35rem))]'
          }`}
        >
          <div className="luxury-panel flex items-center gap-3 overflow-hidden rounded-2xl p-2.5 text-[var(--ink)]">
            <img
              src={getPageThumbUrl(pageNumber)}
              alt=""
              aria-hidden="true"
              className="h-14 w-10 shrink-0 rounded-lg border border-[var(--border-hairline)] object-cover shadow-2xs"
            />
            <div className="min-w-0 flex-1 text-right">
              <p className="text-[10.5px] font-semibold text-[var(--accent)]">متابعة القراءة</p>
              <p className="truncate text-xs font-bold text-[var(--ink)]">{chapter.title}</p>
              <p className="mt-0.5 text-[10.5px] text-[var(--ink-muted)]">
                توقفت عند {pageNumber >= 6 && pageNumber <= 85 ? `صفحة ${pageLabel}` : pageLabel}
              </p>
              <div className="mt-1.5 flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onContinue}
                  className="btn-brass inline-flex h-7 items-center gap-1 rounded-lg px-2.5 text-[11px] font-semibold"
                >
                  <BookOpen className="h-3 w-3" />
                  متابعة
                </button>
                <button
                  type="button"
                  onClick={onStartFromCover}
                  className="inline-flex h-7 items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-2.5 text-[11px] font-medium text-[var(--ink-muted)] transition-colors hover:border-[var(--accent)] hover:text-[var(--ink)]"
                >
                  <RotateCcw className="h-3 w-3" />
                  من الغلاف
                </button>
              </div>
            </div>
            <button
              type="button"
              onClick={onDismiss}
              aria-label="إغلاق تنبيه متابعة القراءة"
              className="flex h-7 w-7 shrink-0 self-start items-center justify-center rounded-lg text-[var(--ink-muted)] transition-colors hover:bg-[var(--accent-soft)] hover:text-[var(--ink)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
