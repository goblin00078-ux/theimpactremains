import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X, Download, Share2 } from 'lucide-react';
import { DEFAULT_BOOK_ID, LIBRARY_HOME_PALETTE, getBookById } from '../data/library';
import { sanitizePlainText } from '../lib/sanitize';
import { useFocusTrap } from '../hooks/useFocusTrap';

type QuoteAspectRatio = '4:5' | '9:16' | '16:9';

const ASPECT_OPTIONS: { id: QuoteAspectRatio; label: string; width: number; height: number }[] = [
  { id: '4:5', label: 'إنستغرام 4:5', width: 1080, height: 1350 },
  { id: '9:16', label: 'ستوري 9:16', width: 1080, height: 1920 },
  { id: '16:9', label: 'إكس / X 16:9', width: 1600, height: 900 },
];

interface QuoteCardModalProps {
  open: boolean;
  pageNumber: number;
  initialLabel: string;
  initialNote: string;
  bookId?: string;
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
  titleImg: HTMLImageElement | null,
  ratio: QuoteAspectRatio,
  accentHex: string,
  brassTop: string,
  brassBottom: string,
  bookTitle: string,
  bookSubtitle: string,
  authorName: string,
  printedInfo: string
) {
  const preset = ASPECT_OPTIONS.find((a) => a.id === ratio) ?? ASPECT_OPTIONS[0];
  const W = preset.width;
  const H = preset.height;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const isWide = ratio === '16:9';
  const isTall = ratio === '9:16';

  // Warm archival alabaster backdrop
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#fdfbf7');
  bg.addColorStop(0.55, '#f6f1e6');
  bg.addColorStop(1, '#ece3d2');
  ctx.fillStyle = bg;
  drawRoundedRect(ctx, 0, 0, W, H, isWide ? 36 : 52);
  ctx.fill();

  // Dynamic book-identity accent frame
  const brass = ctx.createLinearGradient(60, 40, W - 60, H - 40);
  brass.addColorStop(0, brassTop);
  brass.addColorStop(0.45, accentHex);
  brass.addColorStop(1, brassBottom);

  ctx.strokeStyle = brass;
  ctx.lineWidth = isWide ? 3 : 3.5;
  drawRoundedRect(ctx, 44, 44, W - 88, H - 88, isWide ? 24 : 34);
  ctx.stroke();

  ctx.strokeStyle = `${accentHex}44`;
  ctx.lineWidth = 1.5;
  drawRoundedRect(ctx, 62, 62, W - 124, H - 124, isWide ? 18 : 24);
  ctx.stroke();

  const drawDiamond = (cx: number, cy: number, r: number) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = accentHex;
    ctx.fillRect(-r, -r, r * 2, r * 2);
    ctx.restore();
  };
  drawDiamond(W / 2, 44, 7);
  drawDiamond(W / 2, H - 44, 7);

  ctx.textAlign = 'center';
  ctx.direction = 'rtl';

  const headerY = isWide ? 102 : isTall ? 190 : 118;
  if (titleImg && titleImg.complete && titleImg.naturalWidth > 0) {
    const targetH = isWide ? 62 : 92;
    const targetW = (titleImg.naturalWidth / titleImg.naturalHeight) * targetH;
    ctx.drawImage(titleImg, (W - targetW) / 2, headerY, targetW, targetH);
  } else {
    ctx.fillStyle = '#171614';
    ctx.font = `700 ${isWide ? 48 : 68}px "IBM Plex Sans Arabic", system-ui, sans-serif`;
    ctx.fillText(bookTitle, W / 2, headerY + 64);
  }

  ctx.fillStyle = accentHex;
  ctx.font = `600 ${isWide ? 22 : 26}px "IBM Plex Sans Arabic", system-ui, sans-serif`;
  ctx.fillText('مقتبس وملاحظة قراءة', W / 2, headerY + (isWide ? 106 : 142));

  // Opening quote mark
  ctx.fillStyle = `${accentHex}55`;
  ctx.font = `700 ${isWide ? 96 : 132}px Georgia, serif`;
  ctx.fillText('“', W / 2, isWide ? 310 : isTall ? 560 : 392);

  // Adaptive quote typography
  const cleanQuote = sanitizePlainText(quoteText, 400) || chapterTitle;
  const len = cleanQuote.length;
  const baseSize = isWide
    ? len > 240
      ? 30
      : len > 140
      ? 36
      : 44
    : len > 320
    ? 34
    : len > 190
    ? 40
    : len > 100
    ? 48
    : 56;
  const lineHeight = Math.round(baseSize * 1.7);
  ctx.fillStyle = '#241c13';
  ctx.font = `600 ${baseSize}px "IBM Plex Sans Arabic", system-ui, sans-serif`;

  const maxLines = isWide ? 5 : isTall ? 11 : 9;
  const lines = wrapRtlLines(ctx, cleanQuote, W - (isWide ? 260 : 210), maxLines);
  const blockH = lines.length * lineHeight;
  const centerY = isWide ? 470 : isTall ? 980 : 660;
  let startY = centerY - blockH / 2 + baseSize * 0.72;

  for (const line of lines) {
    ctx.fillText(line, W / 2, startY);
    startY += lineHeight;
  }

  // Closing rule & metadata
  const ruleY = isWide ? 690 : isTall ? 1560 : 1046;
  const ruleGrad = ctx.createLinearGradient(220, 0, W - 220, 0);
  ruleGrad.addColorStop(0, `${accentHex}00`);
  ruleGrad.addColorStop(0.5, `${accentHex}aa`);
  ruleGrad.addColorStop(1, `${accentHex}00`);
  ctx.strokeStyle = ruleGrad;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(220, ruleY);
  ctx.lineTo(W - 220, ruleY);
  ctx.stroke();
  drawDiamond(W / 2, ruleY, 5);

  ctx.fillStyle = '#241c13';
  ctx.font = `700 ${isWide ? 28 : 32}px "IBM Plex Sans Arabic", system-ui, sans-serif`;
  ctx.fillText(chapterTitle, W / 2, ruleY + (isWide ? 56 : 70));

  ctx.fillStyle = accentHex;
  ctx.font = `500 ${isWide ? 22 : 27}px "IBM Plex Sans Arabic", system-ui, sans-serif`;
  ctx.fillText(`${printedInfo} · ${authorName}`, W / 2, ruleY + (isWide ? 98 : 124));

  if (!isWide) {
    ctx.fillStyle = '#6c5a46';
    ctx.font = '400 22px "IBM Plex Sans Arabic", system-ui, sans-serif';
    ctx.fillText(bookSubtitle, W / 2, ruleY + 176);
  }
}

export function QuoteCardModal({
  open,
  pageNumber,
  initialLabel,
  initialNote,
  bookId = DEFAULT_BOOK_ID,
  onClose,
}: QuoteCardModalProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const [quoteText, setQuoteText] = useState('');
  const [ratio, setRatio] = useState<QuoteAspectRatio>('4:5');

  useFocusTrap(dialogRef, open);

  const book = getBookById(bookId) ?? getBookById(DEFAULT_BOOK_ID);
  const palette = book?.palette ?? LIBRARY_HOME_PALETTE;
  const bookTitle = book?.title ?? '';
  const bookSubtitle = book?.subtitle ?? '';
  const authorName = book?.author ?? '';
  const wordmarkSrc = book?.wordmarkDarkUrl ?? '';
  const pageLabel = book?.getPrintedPageLabel?.(pageNumber) ?? `صفحة ${pageNumber}`;
  const printedInfo = /^\d+$/.test(pageLabel) ? `صفحة ${pageLabel}` : pageLabel;
  const chapterTitle = book?.getChapterForPage?.(pageNumber).title || initialLabel || bookTitle;

  useEffect(() => {
    if (!open) return;
    setQuoteText(initialNote.trim() || initialLabel.trim() || chapterTitle);
  }, [open, initialNote, initialLabel, chapterTitle]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const titleImg = wordmarkSrc ? new Image() : null;
    if (titleImg) {
      titleImg.crossOrigin = 'anonymous';
      titleImg.src = wordmarkSrc;
    }

    const draw = () => {
      if (cancelled || !canvasRef.current) return;
      renderQuoteCard(
        canvasRef.current,
        quoteText,
        chapterTitle,
        pageNumber,
        titleImg && titleImg.complete ? titleImg : null,
        ratio,
        palette.light.accent,
        palette.light.brassTop,
        palette.light.brassBottom,
        bookTitle,
        bookSubtitle,
        authorName,
        printedInfo
      );
    };

    const raf = requestAnimationFrame(draw);
    if (titleImg) titleImg.onload = draw;
    document.fonts?.ready.then(draw).catch(() => {});
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      if (titleImg) titleImg.onload = null;
    };
  }, [
    open,
    quoteText,
    chapterTitle,
    pageNumber,
    ratio,
    palette,
    bookTitle,
    bookSubtitle,
    authorName,
    wordmarkSrc,
    printedInfo,
  ]);

  const handleDownload = () => {
    if (!canvasRef.current) return;
    const link = document.createElement('a');
    link.download = `${bookTitle.replace(/\s+/g, '-')}-ص${pageNumber}-${ratio.replace(':', 'x')}.png`;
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
        const file = new File([blob], `quote-p${pageNumber}.png`, { type: 'image/png' });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({
            title: `${bookTitle} — ${chapterTitle}`,
            text: `من كتاب «${bookTitle}» (${pageLabel})`,
            files: [file],
          });
          return;
        }
      }
      if (typeof navigator.share === 'function') {
        await navigator.share({
          title: `${bookTitle} — ${chapterTitle}`,
          text: `«${sanitizePlainText(quoteText, 400)}»\n— ${bookTitle} (${chapterTitle}، ${pageLabel})`,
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
            className="luxury-panel flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl text-[var(--ink)]"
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

            <div className="quiet-scroll flex flex-1 flex-col gap-3 overflow-y-auto px-4 py-3 sm:px-5 sm:py-4">
              {/* Aspect ratio switcher */}
              <div className="flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] p-1">
                {ASPECT_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setRatio(opt.id)}
                    className={`flex-1 whitespace-nowrap rounded-lg px-2 py-1.5 text-[11px] font-semibold transition-colors ${
                      ratio === opt.id
                        ? 'bg-[var(--surface-solid)] text-[var(--ink)] shadow-xs'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div
                className={`mx-auto flex w-full shrink-0 justify-center ${
                  ratio === '16:9'
                    ? 'max-w-[340px]'
                    : ratio === '9:16'
                    ? 'max-w-[180px]'
                    : 'max-w-[230px]'
                }`}
              >
                <canvas
                  ref={canvasRef}
                  className="h-auto w-full rounded-[14px] shadow-[0_14px_34px_-12px_rgba(0,0,0,0.28)] ring-1 ring-black/5 dark:ring-white/10"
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
                    onClick={() => void handleShare()}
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
