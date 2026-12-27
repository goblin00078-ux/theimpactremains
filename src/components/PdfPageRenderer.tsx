import { memo, useEffect, useRef, useState } from 'react';
import { BookOpen, ExternalLink, Loader2 } from 'lucide-react';
import { openPdfFromUrl, renderPdfPageToCanvas } from '../lib/pdfEngine';

interface PdfPageRendererProps {
  pdfUrl: string;
  pageNumber: number;
  className?: string;
}

/**
 * Renders a single page directly from a PDF URL onto a crisp Canvas.
 * Used cleanly as a fallback when a book has a PDF uploaded without pre-rendered WebP page images.
 */
export const PdfPageRenderer = memo(function PdfPageRenderer({
  pdfUrl,
  pageNumber,
  className = '',
}: PdfPageRendererProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');

  useEffect(() => {
    let active = true;
    let cancelRender: (() => void) | null = null;
    setStatus('loading');

    (async () => {
      try {
        const doc = await openPdfFromUrl(pdfUrl);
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
        if (active) setStatus('error');
      }
    })();

    return () => {
      active = false;
      cancelRender?.();
    };
  }, [pdfUrl, pageNumber]);

  const safeHref =
    pdfUrl.startsWith('https://') || pdfUrl.startsWith('/') || pdfUrl.startsWith('./')
      ? pdfUrl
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
      {status === 'error' && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 p-5 text-center text-[#5d5a55]">
          <BookOpen className="h-7 w-7 opacity-60" />
          <p className="font-display text-base">الصفحة {pageNumber}</p>
          <p className="max-w-[220px] text-[11px] leading-relaxed opacity-80">
            تعذر عرض صفحة PDF مباشرة في القارئ. يمكنك فتح النسخة الكاملة مباشرة.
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
