import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X, Download, Share2 } from 'lucide-react';
import { BOOK_METADATA, getChapterForPage, getPrintedPageLabel } from '../data/bookData';
import { assetUrl } from '../lib/assetUrl';
import { useFocusTrap } from '../hooks/useFocusTrap';

interface QuoteCardModalProps {
  open: boolean;
  pageNumber: number;
  initialLabel: string;
  initialNote: string;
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
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapRtlLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const paragraphs = text.replace(/\r/g, '').split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      if (lines.length > 0 && lines.length < maxLines) lines.push('');
      continue;
    }
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        current = word;
        if (lines.length >= maxLines) break;
      }
    }
    if (current && lines.length < maxLines) lines.push(current);
    if (lines.length >= maxLines) break;
  }

  return lines.slice(0, maxLines);
}

function renderQuoteCard(
  canvas: HTMLCanvasElement,
  quoteText: string,
  chapterTitle: string,
  pageNumber: number,
  titleImg: HTMLImageElement | null
) {
  const W = 1080;
  const H = 1350;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Warm archival alabaster backdrop
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#fdfbf7');
  bg.addColorStop(0.55, '#f6f1e6');
  bg.addColorStop(1, '#ece3d2');
  ctx.fillStyle = bg;
  drawRoundedRect(ctx, 0, 0, W, H, 52);
  ctx.fill();

  // Subtle brass frame
  const brass = ctx.createLinearGradient(60, 40, W - 60, H - 40);
  brass.addColorStop(0, '#d4a96a');
  brass.addColorStop(0.35, '#9a6d33');
  brass.addColorStop(0.7, '#c79a58');
  brass.addColorStop(1, '#7d5421');

  ctx.strokeStyle = brass;
  ctx.lineWidth = 3.5;
  drawRoundedRect(ctx, 44, 44, W - 88, H - 88, 34);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(154, 107, 50, 0.28)';
  ctx.lineWidth = 1.6;
  drawRoundedRect(ctx, 62, 62, W - 124, H - 124, 24);
  ctx.stroke();

  const drawDiamond = (cx: number, cy: number, r: number) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = '#9a6d33';
    ctx.fillRect(-r, -r, r * 2, r * 2);
    ctx.restore();
  };
  drawDiamond(W / 2, 44, 7.5);
  drawDiamond(W / 2, H - 44, 7.5);

  ctx.textAlign = 'center';
  ctx.direction = 'rtl';

  // Header ornament & book mark
  if (titleImg && titleImg.complete && titleImg.naturalWidth > 0) {
    const targetH = 92;
    const targetW = (titleImg.naturalWidth / titleImg.naturalHeight) * targetH;
    ctx.drawImage(titleImg, (W - targetW) / 2, 118, targetW, targetH);
  } else {
    ctx.fillStyle = '#171614';
    ctx.font = '700 68px "IBM Plex Sans Arabic", system-ui, sans-serif';
    ctx.fillText(BOOK_METADATA.title, W / 2, 192);
  }

  ctx.fillStyle = '#8a5f26';
  ctx.font = '600 26px "IBM Plex Sans Arabic", system-ui, sans-serif';
  ctx.fillText('مقتبس وملاحظة قراءة', W / 2, 260);

  // Opening ornamental quote mark
  ctx.fillStyle = 'rgba(154, 107, 50, 0.34)';
  ctx.font = '700 132px Georgia, serif';
  ctx.fillText('“', W / 2, 392);

  // Adaptive quote typography
  const cleanQuote = quoteText.trim() || chapterTitle;
  const len = cleanQuote.length;
  const fontSize = len > 320 ? 34 : len > 190 ? 40 : len > 100 ? 48 : 56;
  const lineHeight = Math.round(fontSize * 1.72);
  ctx.fillStyle = '#241c13';
  ctx.font = `600 ${fontSize}px "IBM Plex Sans Arabic", system-ui, sans-serif`;

  const lines = wrapRtlLines(ctx, cleanQuote, W - 210, 9);
  const blockH = lines.length * lineHeight;
  const centerY = 660;
  let startY = centerY - blockH / 2 + fontSize * 0.72;

  for (const line of lines) {
    ctx.fillText(line, W / 2, startY);
    startY += lineHeight;
  }

  // Closing rule & chapter/page metadata
  const ruleGrad = ctx.createLinearGradient(250, 0, W - 250, 0);
  ruleGrad.addColorStop(0, 'rgba(154, 107, 50, 0)');
  ruleGrad.addColorStop(0.42, 'rgba(154, 107, 50, 0.65)');
  ruleGrad.addColorStop(0.58, 'rgba(154, 107, 50, 0.65)');
  ruleGrad.addColorStop(1, 'rgba(154, 107, 50, 0)');
  ctx.strokeStyle = ruleGrad;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(250, 1046);
  ctx.lineTo(W - 250, 1046);
  ctx.stroke();
  drawDiamond(W / 2, 1046, 5);

  const pageLabel = getPrintedPageLabel(pageNumber);
  const printedInfo = pageNumber >= 6 && pageNumber <= 85 ? `صفحة ${pageLabel}` : pageLabel;

  ctx.fillStyle = '#241c13';
  ctx.font = '700 32px "IBM Plex Sans Arabic", system-ui, sans-serif';
  ctx.fillText(chapterTitle, W / 2, 1116);

  ctx.fillStyle = '#8a5f26';
  ctx.font = '500 27px "IBM Plex Sans Arabic", system-ui, sans-serif';
  ctx.fillText(`${printedInfo} · ${BOOK_METADATA.author}`, W / 2, 1170);

  ctx.fillStyle = '#6c5a46';
  ctx.font = '400 22px "IBM Plex Sans Arabic", system-ui, sans-serif';
  ctx.fillText(BOOK_METADATA.subtitle, W / 2, 1222);
}

/**
 * Generates a high-resolution shareable quote / reading-note card matching
 * the book's ivory-and-brass editorial identity.
 */
export function QuoteCardModal({
  open,
  pageNumber,
  initialLabel,
  initialNote,
  onClose,
}: QuoteCardModalProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const [quoteText, setQuoteText] = useState('');

  useFocusTrap(dialogRef, open);

  const chapterTitle = getChapterForPage(pageNumber).title || initialLabel;

  useEffect(() => {
    if (!open) return;
    setQuoteText(initialNote.trim() || initialLabel.trim() || chapterTitle);
  }, [open, initialNote, initialLabel, chapterTitle]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const titleImg = new Image();
    titleImg.crossOrigin = 'anonymous';
    titleImg.src = assetUrl('/book-title-dark.png');

    const draw = () => {
      if (cancelled || !canvasRef.current) return;
      renderQuoteCard(
        canvasRef.current,
        quoteText,
        chapterTitle,
        pageNumber,
        titleImg.complete ? titleImg : null
      );
    };

    const raf = requestAnimationFrame(draw);
    titleImg.onload = draw;
    document.fonts?.ready.then(draw).catch(() => {});
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      titleImg.onload = null;
    };
  }, [open, quoteText, chapterTitle, pageNumber]);

  const handleDownload = () => {
    if (!canvasRef.current) return;
    const link = document.createElement('a');
    link.download = `يبقى-الأثر-ص${pageNumber}.png`;
    link.href = canvasRef.current.toDataURL('image/png');
    link.click();
  };

  const handleShare = async () => {
    if (!canvasRef.current) return;
    const pageLabel = getPrintedPageLabel(pageNumber);
    try {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvasRef.current?.toBlob((b) => resolve(b), 'image/png')
      );
      if (blob && typeof navigator.canShare === 'function') {
        const file = new File([blob], `يبقى-الأثر-ص${pageNumber}.png`, { type: 'image/png' });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({
            title: `${BOOK_METADATA.title} — ${chapterTitle}`,
            text: `من كتاب «${BOOK_METADATA.title}» (${pageLabel})`,
            files: [file],
          });
          return;
        }
      }
      if (typeof navigator.share === 'function') {
        await navigator.share({
          title: `${BOOK_METADATA.title} — ${chapterTitle}`,
          text: `«${quoteText.trim()}»\n— ${BOOK_METADATA.title} (${chapterTitle}، ${pageLabel})`,
        });
        return;
      }
    } catch {
      // User canceled share sheet
    }
    handleDownload();
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="quote-card-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/62 px-[max(0.75rem,var(--safe-x))] py-3 backdrop-blur-md sm:px-[max(1rem,var(--safe-x))] sm:py-4"
          onClick={onClose}
        >
          <motion.div
            ref={dialogRef}
            key="quote-card-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="بطاقة اقتباس قابلة للمشاركة"
            initial={{ opacity: 0, scale: 0.95, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ type: 'spring', stiffness: 360, damping: 30 }}
            onClick={(e) => e.stopPropagation()}
            className="luxury-panel flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl text-[var(--ink)] [@media(orientation:landscape)_and_(max-height:540px)]:max-w-xl"
          >
            <div className="brass-hairline-top h-[1.5px] w-full shrink-0" />
            <div className="flex shrink-0 items-center justify-between border-b border-[var(--border-hairline)] px-4 py-2.5 sm:px-5 sm:py-3">
              <h2 className="font-display text-lg font-bold sm:text-xl">بطاقة اقتباس</h2>
              <button
                type="button"
                onClick={onClose}
                aria-label="إغلاق بطاقة الاقتباس"
                className="flex h-9 w-9 items-center justify-center rounded-xl text-[var(--ink-muted)] transition-colors hover:bg-[var(--accent-soft)] hover:text-[var(--ink)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="quiet-scroll flex flex-1 flex-col gap-3 overflow-y-auto px-4 py-3 sm:px-5 sm:py-4 [@media(orientation:landscape)_and_(max-height:540px)]:flex-row [@media(orientation:landscape)_and_(max-height:540px)]:items-center [@media(orientation:landscape)_and_(max-height:540px)]:gap-4">
              <div className="mx-auto flex w-full max-w-[220px] shrink-0 justify-center sm:max-w-[250px] [@media(orientation:landscape)_and_(max-height:540px)]:mx-0 [@media(orientation:landscape)_and_(max-height:540px)]:w-auto [@media(orientation:landscape)_and_(max-height:540px)]:max-w-none">
                <canvas
                  ref={canvasRef}
                  className="h-auto w-full rounded-[16px] shadow-[0_14px_34px_-12px_rgba(0,0,0,0.28)] ring-1 ring-black/5 dark:ring-white/10 [@media(orientation:landscape)_and_(max-height:540px)]:max-h-[calc(90dvh-82px)] [@media(orientation:landscape)_and_(max-height:540px)]:w-auto"
                />
              </div>

              <div className="flex min-w-0 flex-1 flex-col gap-2.5">
                <label
                  htmlFor="quote-card-text"
                  className="text-right text-[11.5px] font-medium text-[var(--ink-muted)]"
                >
                  نص الاقتباس أو الملاحظة على البطاقة
                </label>
                <textarea
                  id="quote-card-text"
                  rows={3}
                  maxLength={400}
                  value={quoteText}
                  onChange={(e) => setQuoteText(e.target.value)}
                  placeholder="اكتب اقتباسك أو ملاحظتك..."
                  className="w-full resize-none rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-sm text-[var(--ink)] transition-colors focus:border-[var(--accent)] focus:outline-none"
                />
                <div className="grid grid-cols-[1fr_auto] gap-2">
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.97 }}
                    onClick={handleDownload}
                    className="btn-brass flex h-11 items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold sm:h-10 sm:text-sm"
                  >
                    <Download className="h-4 w-4 shrink-0" />
                    حفظ البطاقة
                  </motion.button>
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.95 }}
                    onClick={handleShare}
                    className="flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-4 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] sm:h-10 sm:px-5 sm:text-sm"
                  >
                    <Share2 className="h-4 w-4 shrink-0" />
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
