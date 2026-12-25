import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Award, Download, Share2, X } from 'lucide-react';
import { getBookById, DEFAULT_BOOK_ID, LIBRARY_HOME_PALETTE } from '../data/library';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { sanitizePlainText } from '../lib/sanitize';

interface CompletionCertificateModalProps {
  open: boolean;
  bookId: string;
  defaultReaderName?: string | null;
  onClose: () => void;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function renderCertificate(
  canvas: HTMLCanvasElement,
  readerName: string,
  bookTitle: string,
  authorName: string,
  accentHex: string,
  brassTop: string,
  brassBottom: string
) {
  const W = 1280;
  const H = 900;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Archival ivory background
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#fdfbf7');
  bg.addColorStop(0.5, '#f6f0e4');
  bg.addColorStop(1, '#ede3cf');
  ctx.fillStyle = bg;
  drawRoundedRect(ctx, 0, 0, W, H, 32);
  ctx.fill();

  // Outer brass border
  const frameGrad = ctx.createLinearGradient(0, 0, W, H);
  frameGrad.addColorStop(0, brassTop);
  frameGrad.addColorStop(0.5, accentHex);
  frameGrad.addColorStop(1, brassBottom);
  ctx.strokeStyle = frameGrad;
  ctx.lineWidth = 5;
  drawRoundedRect(ctx, 34, 34, W - 68, H - 68, 22);
  ctx.stroke();

  ctx.strokeStyle = `${accentHex}55`;
  ctx.lineWidth = 1.6;
  drawRoundedRect(ctx, 54, 54, W - 108, H - 108, 16);
  ctx.stroke();

  // Corner diamonds
  const drawDiamond = (cx: number, cy: number, r: number) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = accentHex;
    ctx.fillRect(-r, -r, r * 2, r * 2);
    ctx.restore();
  };
  drawDiamond(W / 2, 54, 7);
  drawDiamond(W / 2, H - 54, 7);
  drawDiamond(54, H / 2, 7);
  drawDiamond(W - 54, H / 2, 7);

  ctx.textAlign = 'center';
  ctx.direction = 'rtl';

  ctx.fillStyle = accentHex;
  ctx.font = '600 24px "IBM Plex Sans Arabic", system-ui, sans-serif';
  ctx.fillText('مكتبة الأثر', W / 2, 148);

  ctx.fillStyle = '#1c1813';
  ctx.font = '700 58px "IBM Plex Sans Arabic", system-ui, sans-serif';
  ctx.fillText('شهادة إتمام قراءة', W / 2, 232);

  ctx.fillStyle = '#6c5c4a';
  ctx.font = '400 26px "IBM Plex Sans Arabic", system-ui, sans-serif';
  ctx.fillText('تُمنح هذه الشهادة تقديراً لإتمام قراءة كتاب', W / 2, 326);

  ctx.fillStyle = accentHex;
  ctx.font = '700 44px "IBM Plex Sans Arabic", system-ui, sans-serif';
  ctx.fillText(`«${bookTitle}»`, W / 2, 404);

  // Decorative separator
  ctx.strokeStyle = `${accentHex}70`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(W / 2 - 220, 456);
  ctx.lineTo(W / 2 + 220, 456);
  ctx.stroke();

  ctx.fillStyle = '#6c5c4a';
  ctx.font = '400 24px "IBM Plex Sans Arabic", system-ui, sans-serif';
  ctx.fillText('إلى القارئ الكريم / القارئة الكريمة', W / 2, 520);

  const safeName = sanitizePlainText(readerName, 60) || 'قارئ مكتبة الأثر';
  ctx.fillStyle = '#1a1612';
  ctx.font = '700 52px "IBM Plex Sans Arabic", system-ui, sans-serif';
  ctx.fillText(safeName, W / 2, 602);

  // Date & author signature row
  const dateStr = new Intl.DateTimeFormat('ar-SA', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(new Date());

  ctx.fillStyle = '#5c4e3e';
  ctx.font = '500 24px "IBM Plex Sans Arabic", system-ui, sans-serif';
  ctx.fillText(`تاريخ الإتمام: ${dateStr}`, W / 2 + 270, 756);
  ctx.fillText(`تأليف: ${authorName}`, W / 2 - 270, 756);

  ctx.fillStyle = accentHex;
  ctx.font = '600 19px "IBM Plex Sans Arabic", system-ui, sans-serif';
  ctx.fillText('نتمنى لك رحلة قراءة ملهمة دائماً', W / 2, 816);
}

export function CompletionCertificateModal({
  open,
  bookId,
  defaultReaderName,
  onClose,
}: CompletionCertificateModalProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, open);

  const book = getBookById(bookId) ?? getBookById(DEFAULT_BOOK_ID);
  const palette = book?.palette ?? LIBRARY_HOME_PALETTE;
  const bookTitle = book?.title ?? 'يبقى الأثر';
  const authorName = book?.author ?? 'خالد بن محمد البلاهدي';

  const [readerName, setReaderName] = useState(defaultReaderName || '');

  useEffect(() => {
    if (open && defaultReaderName && !readerName) {
      setReaderName(defaultReaderName);
    }
  }, [open, defaultReaderName, readerName]);

  useEffect(() => {
    if (!open) return;
    const draw = () => {
      if (!canvasRef.current) return;
      renderCertificate(
        canvasRef.current,
        readerName,
        bookTitle,
        authorName,
        palette.light.accent,
        palette.light.brassTop,
        palette.light.brassBottom
      );
    };
    const raf = requestAnimationFrame(draw);
    document.fonts?.ready.then(draw).catch(() => {});
    return () => cancelAnimationFrame(raf);
  }, [open, readerName, bookTitle, authorName, palette]);

  const handleDownload = () => {
    if (!canvasRef.current) return;
    const link = document.createElement('a');
    link.download = `شهادة-إتمام-${bookTitle.replace(/\s+/g, '-')}.png`;
    link.href = canvasRef.current.toDataURL('image/png');
    link.click();
  };

  const handleShare = async () => {
    if (!canvasRef.current) return;
    try {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvasRef.current?.toBlob((b) => resolve(b), 'image/png')
      );
      if (blob && typeof navigator.canShare === 'function') {
        const file = new File([blob], `شهادة-إتمام-${bookTitle.replace(/\s+/g, '-')}.png`, {
          type: 'image/png',
        });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({
            title: `شهادة إتمام قراءة «${bookTitle}»`,
            text: `أتممت قراءة كتاب «${bookTitle}» من مكتبة الأثر.`,
            files: [file],
          });
          return;
        }
      }
    } catch {
      // cancelled
    }
    handleDownload();
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="cert-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-[75] flex items-center justify-center bg-black/68 px-[max(0.75rem,var(--safe-x))] py-4 backdrop-blur-md"
          onClick={onClose}
        >
          <motion.div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-label="شهادة إتمام قراءة"
            initial={{ opacity: 0, scale: 0.95, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ type: 'spring', stiffness: 360, damping: 30 }}
            onClick={(e) => e.stopPropagation()}
            className="luxury-panel flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl text-[var(--ink)]"
          >
            <div className="brass-hairline-top h-[1.5px] w-full shrink-0" />
            <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-5 py-3.5">
              <div className="flex items-center gap-2">
                <Award className="h-5 w-5 text-[var(--accent)]" />
                <h2 className="font-display text-lg font-bold sm:text-xl">
                  شهادة إتمام القراءة
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="إغلاق الشهادة"
                className="flex h-9 w-9 items-center justify-center rounded-xl text-[var(--ink-muted)] transition-colors hover:bg-[var(--accent-soft)] hover:text-[var(--ink)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="quiet-scroll flex flex-1 flex-col gap-4 overflow-y-auto p-5">
              <canvas
                ref={canvasRef}
                className="h-auto w-full rounded-xl shadow-[0_18px_40px_-14px_rgba(0,0,0,0.3)] ring-1 ring-black/5 dark:ring-white/10"
              />

              <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <div className="min-w-0 flex-1">
                  <label
                    htmlFor="cert-reader-name"
                    className="block text-xs font-medium text-[var(--ink-muted)]"
                  >
                    الاسم الظاهر على الشهادة
                  </label>
                  <input
                    id="cert-reader-name"
                    type="text"
                    maxLength={60}
                    value={readerName}
                    onChange={(e) => setReaderName(e.target.value)}
                    placeholder="اكتب اسمك هنا..."
                    className="mt-1.5 h-10 w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 text-sm text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>
                <div className="flex gap-2">
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.97 }}
                    onClick={handleDownload}
                    className="btn-brass inline-flex h-10 items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold sm:text-sm"
                  >
                    <Download className="h-4 w-4" />
                    حفظ الشهادة
                  </motion.button>
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.95 }}
                    onClick={() => void handleShare()}
                    className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-4 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] sm:text-sm"
                  >
                    <Share2 className="h-4 w-4" />
                    مشاركة
                  </motion.button>
                </div>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
