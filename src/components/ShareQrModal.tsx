import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import QRCode from 'qrcode';
import { X, Copy, Check, Download, Share2 } from 'lucide-react';
import { BOOK_METADATA } from '../data/bookData';
import { assetUrl } from '../lib/assetUrl';
import { buildBookShareUrl } from '../lib/routing';
import { DEFAULT_BOOK_ID, getBookById } from '../data/library';
import { useFocusTrap } from '../hooks/useFocusTrap';

interface ShareQrModalProps {
  open: boolean;
  onClose: () => void;
  bookId?: string;
}

/**
- Always resolves the live deployed site URL automatically from window.location
- with the active book parameter so QR scans jump straight into the book.
 */
function getLiveSiteUrl(bookId: string = DEFAULT_BOOK_ID): string {
  return buildBookShareUrl(bookId);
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

function isFinderCell(row: number, col: number, count: number): boolean {
  const inTopLeft = row < 7 && col < 7;
  const inTopRight = row < 7 && col >= count - 7;
  const inBottomLeft = row >= count - 7 && col < 7;
  return inTopLeft || inTopRight || inBottomLeft;
}

interface QrPosterMeta {
  title: string;
  author: string;
  description: string;
  accent: string;
  brassTop: string;
  brassMid: string;
  brassBottom: string;
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxW: number
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];
  for (let i = 1; i < words.length; i++) {
    const next = `${current} ${words[i]}`;
    if (ctx.measureText(next).width <= maxW) {
      current = next;
    } else {
      lines.push(current);
      current = words[i];
    }
  }
  lines.push(current);
  return lines;
}

/**
- Ultra-sharp 2x museum-grade luxury QR poster card (1080x1380):
-  - Double champagne-brass hairline frame with diamond finials & corner ticks
-  - Sculpted rounded QR dots + custom brushed-brass finder eyes
-  - Centered heritage octagonal crest emblem cushion
-  - Title, author, scan invitation & requested description (no raw URL printed)
 */
function renderLuxuryQrPoster(
  canvas: HTMLCanvasElement,
  url: string,
  titleImg: HTMLImageElement | null,
  meta: QrPosterMeta
): boolean {
  const W = 1080;
  const H = 1380;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;

  // Archival alabaster surface with gentle overhead light
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#fdfcfa');
  bg.addColorStop(0.5, '#f7f6f2');
  bg.addColorStop(1, '#efede8');
  ctx.fillStyle = bg;
  drawRoundedRect(ctx, 0, 0, W, H, 54);
  ctx.fill();

  const skylight = ctx.createRadialGradient(W / 2, 260, 40, W / 2, 340, 760);
  skylight.addColorStop(0, 'rgba(255, 255, 255, 0.9)');
  skylight.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = skylight;
  drawRoundedRect(ctx, 0, 0, W, H, 54);
  ctx.fill();

  // Metallic accent gradient synced to active book palette
  const brass = ctx.createLinearGradient(80, 50, W - 80, H - 50);
  brass.addColorStop(0, meta.brassTop);
  brass.addColorStop(0.32, meta.brassMid);
  brass.addColorStop(0.65, meta.brassTop);
  brass.addColorStop(1, meta.brassBottom);

  // Double hairline ornamental border
  ctx.strokeStyle = brass;
  ctx.lineWidth = 3.5;
  drawRoundedRect(ctx, 38, 38, W - 76, H - 76, 36);
  ctx.stroke();

  ctx.strokeStyle = `${meta.accent}47`;
  ctx.lineWidth = 1.8;
  drawRoundedRect(ctx, 56, 56, W - 112, H - 112, 26);
  ctx.stroke();

  // Architectural corner diamond finials
  const drawDiamond = (cx: number, cy: number, r: number) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = meta.brassMid;
    ctx.fillRect(-r, -r, r * 2, r * 2);
    ctx.restore();
  };
  drawDiamond(W / 2, 38, 7.5);
  drawDiamond(W / 2, H - 38, 7.5);
  drawDiamond(38, H / 2, 6);
  drawDiamond(W - 38, H / 2, 6);

  // Typography header
  ctx.textAlign = 'center';
  ctx.direction = 'rtl';

  ctx.fillStyle = meta.accent;
  ctx.font = '600 25px "IBM Plex Sans Arabic", system-ui, sans-serif';
  ctx.fillText('النسخة الرقمية التفاعلية', W / 2, 128);

  const maxTextWidth = W - 180; // Keeps generous inner margin inside the double brass frame
  let authorY = 294;
  let dividerY = 338;

  if (titleImg && titleImg.complete && titleImg.naturalWidth > 0) {
    let targetH = 102;
    let targetW = (titleImg.naturalWidth / titleImg.naturalHeight) * targetH;
    if (targetW > maxTextWidth) {
      targetW = maxTextWidth;
      targetH = (titleImg.naturalHeight / titleImg.naturalWidth) * targetW;
    }
    ctx.drawImage(titleImg, (W - targetW) / 2, 150 + (102 - targetH) / 2, targetW, targetH);
  } else {
    const cleanTitle = meta.title.trim();
    const candidateSizes = [70, 62, 54, 48, 42, 38];

    let chosenSize = candidateSizes[candidateSizes.length - 1];
    let titleLines: string[] = [];

    for (const size of candidateSizes) {
      ctx.font = `700 ${size}px "IBM Plex Sans Arabic", system-ui, sans-serif`;
      const measured = ctx.measureText(cleanTitle).width;
      if (measured <= maxTextWidth) {
        chosenSize = size;
        titleLines = [cleanTitle];
        break;
      }
    }

    if (titleLines.length === 0) {
      for (const size of [56, 50, 44, 40, 36]) {
        ctx.font = `700 ${size}px "IBM Plex Sans Arabic", system-ui, sans-serif`;
        const wrapped = wrapCanvasText(ctx, cleanTitle, maxTextWidth);
        if (wrapped.length <= 2 && wrapped.every((line) => ctx.measureText(line).width <= maxTextWidth)) {
          chosenSize = size;
          titleLines = wrapped;
          break;
        }
      }
    }

    if (titleLines.length === 0) {
      chosenSize = 36;
      ctx.font = `700 ${chosenSize}px "IBM Plex Sans Arabic", system-ui, sans-serif`;
      const wrapped = wrapCanvasText(ctx, cleanTitle, maxTextWidth);
      if (wrapped.length <= 3) {
        titleLines = wrapped;
      } else {
        let third = wrapped.slice(2).join(' ');
        while (third.length > 1 && ctx.measureText(`${third}…`).width > maxTextWidth) {
          third = third.slice(0, -1).trimEnd();
        }
        titleLines = [wrapped[0], wrapped[1], `${third}…`];
      }
    }

    ctx.fillStyle = '#171614';
    ctx.font = `700 ${chosenSize}px "IBM Plex Sans Arabic", system-ui, sans-serif`;

    if (titleLines.length === 1) {
      ctx.fillText(titleLines[0], W / 2, 224, maxTextWidth);
      authorY = 294;
      dividerY = 338;
    } else if (titleLines.length === 2) {
      const lineGap = Math.round(chosenSize * 1.24);
      const firstLineY = 198;
      ctx.fillText(titleLines[0], W / 2, firstLineY, maxTextWidth);
      ctx.fillText(titleLines[1], W / 2, firstLineY + lineGap, maxTextWidth);
      authorY = Math.min(318, firstLineY + lineGap + 56);
      dividerY = Math.min(358, authorY + 38);
    } else {
      const lineGap = Math.round(chosenSize * 1.18);
      const firstLineY = 178;
      titleLines.forEach((line, idx) => {
        ctx.fillText(line, W / 2, firstLineY + idx * lineGap, maxTextWidth);
      });
      authorY = 324;
      dividerY = 360;
    }
  }

  ctx.fillStyle = '#5c5953';
  ctx.font = '500 30px "IBM Plex Sans Arabic", system-ui, sans-serif';
  ctx.fillText(meta.author, W / 2, authorY, maxTextWidth);

  // Tapered brass divider rule with center diamond
  const divGrad = ctx.createLinearGradient(250, 0, W - 250, 0);
  divGrad.addColorStop(0, `${meta.accent}00`);
  divGrad.addColorStop(0.42, `${meta.accent}a6`);
  divGrad.addColorStop(0.58, `${meta.accent}a6`);
  divGrad.addColorStop(1, `${meta.accent}00`);
  ctx.strokeStyle = divGrad;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(250, dividerY);
  ctx.lineTo(W - 250, dividerY);
  ctx.stroke();
  drawDiamond(W / 2, dividerY, 5);

  // Elevated pure-white QR pedestal card
  const qrBoxSize = 724;
  const qrBoxX = (W - qrBoxSize) / 2;
  const qrBoxY = 392;
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.095)';
  ctx.shadowBlur = 46;
  ctx.shadowOffsetY = 18;
  ctx.fillStyle = '#ffffff';
  drawRoundedRect(ctx, qrBoxX, qrBoxY, qrBoxSize, qrBoxSize, 42);
  ctx.fill();
  ctx.restore();

  ctx.strokeStyle = `${meta.accent}38`;
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, qrBoxX, qrBoxY, qrBoxSize, qrBoxSize, 42);
  ctx.stroke();

  // High error-correction QR matrix so the centered brass crest scans instantaneously
  let qr: ReturnType<typeof QRCode.create>;
  try {
    qr = QRCode.create(url, { errorCorrectionLevel: 'H' });
  } catch {
    return false;
  }
  const count = qr.modules.size;
  const innerPad = 54;
  const gridSize = qrBoxSize - innerPad * 2;
  const cell = gridSize / count;
  const ox = qrBoxX + innerPad;
  const oy = qrBoxY + innerPad;

  const centerIdx = (count - 1) / 2;
  const clearRadius = count * 0.132;

  ctx.fillStyle = '#181715';
  for (let r = 0; r < count; r++) {
    for (let c = 0; c < count; c++) {
      if (isFinderCell(r, c, count)) continue;
      if (Math.hypot(r - centerIdx, c - centerIdx) < clearRadius) continue;
      if (!qr.modules.get(r, c)) continue;

      const x = ox + c * cell;
      const y = oy + r * cell;
      const size = cell * 0.84;
      const offset = (cell - size) / 2;
      drawRoundedRect(ctx, x + offset, y + offset, size, size, size * 0.36);
      ctx.fill();
    }
  }

  // Sculpted brushed-brass Finder Eyes
  const drawFinderEye = (startRow: number, startCol: number) => {
    const x = ox + startCol * cell;
    const y = oy + startRow * cell;
    const outer = cell * 7;

    ctx.fillStyle = '#181715';
    drawRoundedRect(ctx, x, y, outer, outer, cell * 1.9);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    drawRoundedRect(ctx, x + cell, y + cell, cell * 5, cell * 5, cell * 1.3);
    ctx.fill();

    const eyeGrad = ctx.createLinearGradient(
      x + cell * 2,
      y + cell * 2,
      x + cell * 5,
      y + cell * 5
    );
    eyeGrad.addColorStop(0, meta.brassTop);
    eyeGrad.addColorStop(0.55, meta.brassMid);
    eyeGrad.addColorStop(1, meta.brassBottom);
    ctx.fillStyle = eyeGrad;
    drawRoundedRect(ctx, x + cell * 2, y + cell * 2, cell * 3, cell * 3, cell * 0.85);
    ctx.fill();
  };

  drawFinderEye(0, 0);
  drawFinderEye(0, count - 7);
  drawFinderEye(count - 7, 0);

  // Centered heritage octagonal crest cushion
  const cx = W / 2;
  const cy = qrBoxY + qrBoxSize / 2;
  const badgeR = 68;

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(cx, cy, badgeR + 10, 0, Math.PI * 2);
  ctx.fill();

  const crestGrad = ctx.createLinearGradient(cx - 48, cy - 48, cx + 48, cy + 48);
  crestGrad.addColorStop(0, meta.brassTop);
  crestGrad.addColorStop(0.5, meta.brassMid);
  crestGrad.addColorStop(1, meta.brassBottom);

  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = 'rgba(154, 107, 50, 0.09)';
  ctx.strokeStyle = crestGrad;
  ctx.lineWidth = 4.2;
  drawRoundedRect(ctx, -40, -40, 80, 80, 9);
  ctx.fill();
  ctx.stroke();

  ctx.save();
  ctx.rotate(Math.PI / 4);
  ctx.strokeStyle = crestGrad;
  ctx.lineWidth = 3.4;
  drawRoundedRect(ctx, -40, -40, 80, 80, 9);
  ctx.stroke();
  ctx.restore();

  // Open book wings + fountain nib
  ctx.strokeStyle = crestGrad;
  ctx.lineWidth = 4.8;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-24, 10);
  ctx.quadraticCurveTo(-12, 6, 0, 15);
  ctx.quadraticCurveTo(12, 6, 24, 10);
  ctx.stroke();

  ctx.fillStyle = crestGrad;
  ctx.beginPath();
  ctx.moveTo(0, -26);
  ctx.lineTo(10, -4);
  ctx.lineTo(0, 7.5);
  ctx.lineTo(-10, -4);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(0, -7, 3.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Footer scan invitation & dynamic per-book description (zero raw URL text printed!)
  const cleanDesc = meta.description.replace(/\s+/g, ' ').trim();
  const descMaxWidth = W - 180;
  let descFontSize = 34;
  let descLines: string[] = [];

  if (cleanDesc) {
    for (const size of [34, 30, 27, 25]) {
      ctx.font = `600 ${size}px "IBM Plex Sans Arabic", system-ui, sans-serif`;
      if (ctx.measureText(cleanDesc).width <= descMaxWidth) {
        descFontSize = size;
        descLines = [cleanDesc];
        break;
      }
    }
    if (descLines.length === 0) {
      for (const size of [28, 25, 23]) {
        ctx.font = `600 ${size}px "IBM Plex Sans Arabic", system-ui, sans-serif`;
        const wrapped = wrapCanvasText(ctx, cleanDesc, descMaxWidth);
        if (wrapped.length <= 2 && wrapped.every((line) => ctx.measureText(line).width <= descMaxWidth)) {
          descFontSize = size;
          descLines = wrapped;
          break;
        }
      }
    }
    if (descLines.length === 0) {
      descFontSize = 23;
      ctx.font = `600 ${descFontSize}px "IBM Plex Sans Arabic", system-ui, sans-serif`;
      const wrapped = wrapCanvasText(ctx, cleanDesc, descMaxWidth);
      if (wrapped.length <= 2) {
        descLines = wrapped;
      } else {
        let second = wrapped.slice(1).join(' ');
        while (second.length > 1 && ctx.measureText(`${second}…`).width > descMaxWidth) {
          second = second.slice(0, -1).trimEnd();
        }
        descLines = [wrapped[0], `${second}…`];
      }
    }
  }

  ctx.fillStyle = '#171614';
  ctx.font = '600 32px "IBM Plex Sans Arabic", system-ui, sans-serif';
  if (descLines.length >= 2) {
    ctx.fillText('امسح الرمز لتصفح الكتاب كاملاً', W / 2, 1182);
    ctx.fillStyle = meta.accent;
    ctx.font = `600 ${descFontSize}px "IBM Plex Sans Arabic", system-ui, sans-serif`;
    const gap = Math.round(descFontSize * 1.42);
    ctx.fillText(descLines[0], W / 2, 1236, descMaxWidth);
    ctx.fillText(descLines[1], W / 2, 1236 + gap, descMaxWidth);
  } else {
    ctx.fillText('امسح الرمز لتصفح الكتاب كاملاً', W / 2, descLines.length === 1 ? 1200 : 1228);
    if (descLines.length === 1) {
      ctx.fillStyle = meta.accent;
      ctx.font = `600 ${descFontSize}px "IBM Plex Sans Arabic", system-ui, sans-serif`;
      ctx.fillText(descLines[0], W / 2, 1268, descMaxWidth);
    }
  }
  return true;
}

export function ShareQrModal({
  open,
  onClose,
  bookId = DEFAULT_BOOK_ID,
}: ShareQrModalProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);
  const [shareUrl, setShareUrl] = useState('');
  const [qrReady, setQrReady] = useState(false);

  const book = getBookById(bookId);
  const activeTitle = book?.title ?? BOOK_METADATA.title;
  const activeAuthor = book?.author ?? BOOK_METADATA.author;
  const activeDescription = (() => {
    const sub = book?.subtitle?.replace(/\s+/g, ' ').trim();
    if (sub) return sub;
    const sum = book?.summary?.replace(/\s+/g, ' ').trim();
    if (sum) {
      if (sum.length <= 95) return sum;
      const clipped = sum.slice(0, 95);
      const lastSpace = clipped.lastIndexOf(' ');
      return `${(lastSpace > 40 ? clipped.slice(0, lastSpace) : clipped).trimEnd()}…`;
    }
    if (bookId === DEFAULT_BOOK_ID) return 'كتاب يعكس مسيرتنا في الصحافة والإعلام';
    return '';
  })();

  useFocusTrap(dialogRef, open);

  useEffect(() => {
    if (!open) return;
    const liveUrl = getLiveSiteUrl(bookId);
    setShareUrl(liveUrl);
    if (!liveUrl) {
      setQrReady(false);
      return;
    }

    const posterMeta: QrPosterMeta = {
      title: activeTitle,
      author: activeAuthor,
      description: activeDescription,
      accent: book?.palette.light.accent ?? '#8a5f26',
      brassTop: book?.palette.light.brassTop ?? '#d4a96a',
      brassMid: book?.palette.light.brassMid ?? '#a77839',
      brassBottom: book?.palette.light.brassBottom ?? '#7d5421',
    };

    let cancelled = false;
    const wordmarkSrc = book?.wordmarkDarkUrl ?? (bookId === DEFAULT_BOOK_ID ? assetUrl('/book-title-dark.png') : '');
    const titleImg = wordmarkSrc ? new Image() : null;
    if (titleImg) {
      titleImg.crossOrigin = 'anonymous';
      titleImg.src = wordmarkSrc;
    }

    const draw = () => {
      if (cancelled || !canvasRef.current) return;
      const ok = renderLuxuryQrPoster(
        canvasRef.current,
        liveUrl,
        titleImg && titleImg.complete ? titleImg : null,
        posterMeta
      );
      setQrReady(ok);
    };

    const raf = requestAnimationFrame(draw);
    if (titleImg) titleImg.onload = draw;
    document.fonts?.ready.then(draw).catch(() => {});
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      if (titleImg) titleImg.onload = null;
    };
  }, [open, bookId, activeTitle, activeAuthor, activeDescription, book]);

  const handleCopy = async () => {
    const liveUrl = shareUrl || getLiveSiteUrl(bookId);
    if (!liveUrl) return;
    try {
      await navigator.clipboard.writeText(liveUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      const input = document.createElement('input');
      input.value = liveUrl;
      document.body.appendChild(input);
      input.select();
      document.execCommand('copy');
      document.body.removeChild(input);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    }
  };

  const handleDownloadQr = () => {
    if (!canvasRef.current || !qrReady) return;
    const safeFileTitle = activeTitle.replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-|-$/g, '') || 'book';
    const link = document.createElement('a');
    link.download = `${safeFileTitle}-QR.png`;
    link.href = canvasRef.current.toDataURL('image/png');
    link.click();
  };

  const handleNativeShare = async () => {
    const liveUrl = shareUrl || getLiveSiteUrl(bookId);
    if (!liveUrl) return;
    if (typeof navigator.share !== 'function') {
      void handleCopy();
      return;
    }
    try {
      await navigator.share({
        title: `${activeTitle} — ${activeAuthor}`,
        text: activeDescription || activeTitle,
        url: liveUrl,
      });
    } catch {
      // User dismissed share sheet
    }
  };

  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="share-qr-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/62 px-[max(0.75rem,var(--safe-x))] py-3 backdrop-blur-md sm:px-[max(1rem,var(--safe-x))] sm:py-4"
          onClick={onClose}
        >
          <motion.div
            ref={dialogRef}
            key="share-qr-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="مشاركة الكتاب ورمز QR"
            initial={{ opacity: 0, scale: 0.95, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ type: 'spring', stiffness: 360, damping: 30 }}
            onClick={(e) => e.stopPropagation()}
            className="luxury-panel flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl text-[var(--ink)] [@media(orientation:landscape)_and_(max-height:540px)]:max-w-xl"
          >
            <div className="brass-hairline-top h-[1.5px] w-full shrink-0" />

            <div className="flex shrink-0 items-center justify-between border-b border-[var(--border-hairline)] px-4 py-2.5 sm:px-5 sm:py-3.5">
              <h2 className="font-display text-lg font-bold leading-snug sm:text-2xl">
                مشاركة الكتاب
              </h2>
              <button
                type="button"
                onClick={onClose}
                aria-label="إغلاق نافذة المشاركة"
                className="flex h-9 w-9 items-center justify-center rounded-xl text-[var(--ink-muted)] transition-colors hover:bg-[var(--accent-soft)] hover:text-[var(--ink)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="quiet-scroll flex flex-1 flex-col gap-3 overflow-y-auto px-4 py-3 sm:gap-3.5 sm:px-5 sm:py-4 [@media(orientation:landscape)_and_(max-height:540px)]:flex-row [@media(orientation:landscape)_and_(max-height:540px)]:items-center [@media(orientation:landscape)_and_(max-height:540px)]:gap-5 [@media(orientation:landscape)_and_(max-height:540px)]:py-3">
              {/* Bespoke 2x Retina Luxury QR Poster Canvas */}
              <div className="mx-auto flex w-full max-w-[216px] shrink-0 justify-center min-[390px]:max-w-[244px] sm:max-w-[264px] [@media(orientation:landscape)_and_(max-height:540px)]:mx-0 [@media(orientation:landscape)_and_(max-height:540px)]:w-auto [@media(orientation:landscape)_and_(max-height:540px)]:max-w-none">
                <canvas
                  ref={canvasRef}
                  className="h-auto w-full rounded-[18px] shadow-[0_14px_36px_-12px_rgba(0,0,0,0.28)] ring-1 ring-black/5 dark:ring-white/10 sm:rounded-[20px] [@media(orientation:landscape)_and_(max-height:540px)]:max-h-[calc(90dvh-82px)] [@media(orientation:landscape)_and_(max-height:540px)]:w-auto"
                />
              </div>

              {/* Details & Actions column (stacks cleanly in portrait, sits beside QR in landscape) */}
              <div className="flex min-w-0 flex-1 flex-col justify-center gap-2.5 sm:gap-3">
                <p className="text-center text-[11.5px] leading-relaxed text-[var(--ink-muted)] sm:text-xs [@media(orientation:landscape)_and_(max-height:540px)]:text-right">
                  امسح الرمز لفتح الكتاب مباشرة أو انسخ الرابط للمشاركة
                </p>

                {/* Direct link copy strip */}
                <div className="flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] p-1.5">
                  <input
                    id="share-book-url"
                    name="shareBookUrl"
                    type="text"
                    readOnly
                    dir="ltr"
                    value={shareUrl}
                    onFocus={(e) => e.currentTarget.select()}
                    aria-label="رابط الكتاب"
                    className="font-mono-num min-w-0 flex-1 truncate bg-transparent px-2 text-[11.5px] text-[var(--ink-muted)] focus:outline-none sm:text-xs"
                  />
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.94 }}
                    onClick={handleCopy}
                    disabled={!shareUrl}
                    className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-solid)] px-3 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-45"
                  >
                    {copied ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                        تم النسخ
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        نسخ
                      </>
                    )}
                  </motion.button>
                </div>

                {/* Primary Actions — equal height, thumb-friendly */}
                <div className={canNativeShare ? 'grid grid-cols-[1fr_auto] gap-2 sm:flex sm:w-full' : 'w-full'}>
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.97 }}
                    onClick={handleDownloadQr}
                    disabled={!qrReady}
                    className="btn-brass flex h-11 w-full items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold disabled:opacity-45 sm:h-10 sm:flex-1 sm:text-sm"
                  >
                    <Download className="h-4 w-4 shrink-0" />
                    حفظ بطاقة QR
                  </motion.button>
                  {canNativeShare && (
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.95 }}
                      onClick={handleNativeShare}
                      disabled={!shareUrl}
                      className="flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-4 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-45 sm:h-10 sm:px-5 sm:text-sm"
                    >
                      <Share2 className="h-4 w-4 shrink-0" />
                      إرسال
                    </motion.button>
                  )}
                </div>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
