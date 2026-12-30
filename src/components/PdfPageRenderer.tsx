import { memo, useEffect, useRef, useState } from 'react';
import { BookOpen, ExternalLink, Loader2, ShieldAlert } from 'lucide-react';
import { openPdfFromUrl, renderPdfPageToCanvas } from '../lib/pdfEngine';
import { isSupabaseStoragePath, refreshSignedReadUrlWithStatus } from '../lib/supabaseStorage';

interface PdfPageRendererProps {
  bookId?: string;
  pdfUrl: string;
  pageNumber: number;
  className?: string;
  onAccessDenied?: (bookId: string) => void;
}

const RENEWAL_COOLDOWN_MS = 10_000;
const MAX_RENEWAL_CYCLES = 8;

/**
 * Renders a single page directly from a PDF URL onto a crisp Canvas.
 * Renews expired signed URLs across multiple 15-minute cycles with a cooldown
 * and stops immediately on 401/403 without retry loops or resetting reading position.
 */
export const PdfPageRenderer = memo(function PdfPageRenderer({
  bookId = '',
  pdfUrl,
  pageNumber,
  className = '',
  onAccessDenied,
}: PdfPageRendererProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const attemptedUrlsRef = useRef<Set<string>>(new Set());
  const lastRenewAtRef = useRef<number>(0);
  const isStoragePath = isSupabaseStoragePath(pdfUrl);
  const [activeUrl, setActiveUrl] = useState(isStoragePath ? '' : pdfUrl);
  const [activeSource, setActiveSource] = useState(pdfUrl);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error' | 'denied'>('loading');

  useEffect(() => {
    attemptedUrlsRef.current = new Set();
    lastRenewAtRef.current = 0;
    let active = true;

    if (!isSupabaseStoragePath(pdfUrl)) {
      setActiveUrl(pdfUrl);
      setActiveSource(pdfUrl);
      return () => {
        active = false;
      };
    }

    // Resolve private storage paths only through the entitlement-checking Edge Function.
    setActiveUrl('');
    setActiveSource('');
    setStatus('loading');
    void refreshSignedReadUrlWithStatus(pdfUrl).then((result) => {
      if (!active) return;
      if (result.status === 'ok' && result.url) {
        setActiveUrl(result.url);
        setActiveSource(pdfUrl);
      } else if (result.status === 'unauthorized' || result.status === 'forbidden') {
        setStatus('denied');
        if (bookId) onAccessDenied?.(bookId);
      } else {
        setStatus('error');
      }
    });

    return () => {
      active = false;
    };
  }, [pdfUrl, bookId, onAccessDenied]);

  useEffect(() => {
    let active = true;
    let cancelRender: (() => void) | null = null;
    setStatus('loading');
    if (!activeUrl || activeSource !== pdfUrl) {
      return () => {
        active = false;
      };
    }

    (async () => {
      try {
        const doc = await openPdfFromUrl(activeUrl);
        if (!active || !canvasRef.current) return;
        if (pageNumber < 1 || pageNumber > doc.numPages) {
          setStatus('error');
          return;
        }
        const task = renderPdfPageToCanvas(doc, pageNumber, canvasRef.current, 1000);
        cancelRender = task.cancel;
        await task.promise;
        if (active) setStatus('ready');
      } catch {
        if (!active) return;
        const now = Date.now();
        const canAttempt =
          !attemptedUrlsRef.current.has(activeUrl) &&
          attemptedUrlsRef.current.size < MAX_RENEWAL_CYCLES &&
          (lastRenewAtRef.current === 0 || now - lastRenewAtRef.current >= RENEWAL_COOLDOWN_MS);
        if (canAttempt) {
          attemptedUrlsRef.current.add(activeUrl);
          lastRenewAtRef.current = now;
          const renewed = await refreshSignedReadUrlWithStatus(
            isSupabaseStoragePath(pdfUrl) ? pdfUrl : activeUrl
          );
          if (!active) return;
          if (renewed.status === 'ok' && renewed.url) {
            if (renewed.url !== activeUrl) {
              setActiveUrl(renewed.url);
              return;
            }
          } else if (renewed.status === 'unauthorized' || renewed.status === 'forbidden') {
            setStatus('denied');
            if (bookId) onAccessDenied?.(bookId);
            return;
          }
        }
        setStatus('error');
      }
    })();

    return () => {
      active = false;
      cancelRender?.();
    };
  }, [activeUrl, activeSource, pdfUrl, pageNumber, bookId, onAccessDenied]);

  const isSignedSupabaseUrl = activeUrl.includes('/storage/v1/object/sign/');
  const safeHref =
    !isSignedSupabaseUrl &&
    (activeUrl.startsWith('https://') || activeUrl.startsWith('/') || activeUrl.startsWith('./'))
      ? activeUrl
      : '';

  return (
    <div
      data-protected-media="true"
      className={`book-page-image relative flex h-full w-full select-none items-center justify-center overflow-hidden bg-[#fbfaf7] ${className}`}
    >
      <canvas
        ref={canvasRef}
        aria-label={`صفحة ${pageNumber} من ملف PDF`}
        className={`pointer-events-none h-full w-full select-none object-contain transition-opacity duration-200 ${
          status === 'ready' ? 'opacity-100' : 'opacity-0'
        }`}
      />
      {status === 'ready' && (
        <div
          aria-hidden="true"
          className="absolute inset-0 z-[5] select-none bg-transparent"
        />
      )}
      {status === 'loading' && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 text-[#5d5a55]">
          <Loader2 className="h-6 w-6 animate-spin opacity-70" />
          <span className="text-xs">جارٍ عرض الصفحة {pageNumber}...</span>
        </div>
      )}
      {status === 'denied' && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 p-5 text-center text-[#5d5a55]">
          <ShieldAlert className="h-7 w-7 text-amber-700 opacity-80" />
          <p className="font-display text-base">انتهت صلاحية الوصول</p>
          <p className="max-w-[240px] text-[11px] leading-relaxed opacity-85">
            انتهى استحقاق الوصول أو تم تعليق الحساب أو انتهت الجلسة. يرجى تسجيل الدخول أو التحقق من حالة الحساب.
          </p>
        </div>
      )}
      {status === 'error' && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 p-5 text-center text-[#5d5a55]">
          <BookOpen className="h-7 w-7 opacity-60" />
          <p className="font-display text-base">الصفحة {pageNumber}</p>
          <p className="max-w-[220px] text-[11px] leading-relaxed opacity-80">
            {isSignedSupabaseUrl
              ? 'تعذر تحميل الصفحة مؤقتاً. تحقق من اتصالك بالإنترنت أو أعد المحاولة.'
              : 'تعذر عرض صفحة PDF مباشرة في القارئ. يمكنك فتح النسخة الكاملة مباشرة.'}
          </p>
          {safeHref && (
            <a
              href={safeHref}
              target="_blank"
              rel="noopener noreferrer"
              className="pointer-events-auto inline-flex items-center gap-1 rounded-lg border border-[#b08d57]/40 bg-[#f6efe2] px-3 py-1.5 text-[11px] font-semibold text-[#6b4f24] hover:opacity-90"
            >
              <ExternalLink className="h-3 w-3" />
              فتح PDF
            </a>
          )}
        </div>
      )}
    </div>
  );
});
