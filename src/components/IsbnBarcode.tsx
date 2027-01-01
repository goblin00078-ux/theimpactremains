import { useMemo } from 'react';
import { Download } from 'lucide-react';
import {
  buildEan13SvgMarkup,
  encodeEan13Bars,
  normalizeIsbnToEan13,
} from '../lib/isbnBarcode';

interface IsbnBarcodeProps {
  isbn: string;
  compact?: boolean;
  showDownload?: boolean;
  className?: string;
}

export function IsbnBarcode({
  isbn,
  compact = false,
  showDownload = false,
  className = '',
}: IsbnBarcodeProps) {
  const { info, barData, runs } = useMemo(() => {
    const normalized = normalizeIsbnToEan13(isbn);
    const encoded = normalized.ean13 ? encodeEan13Bars(normalized.ean13) : null;
    const rectRuns: Array<{ x: number; width: number; isGuard: boolean }> = [];
    if (encoded) {
      let i = 0;
      while (i < encoded.modules.length) {
        if (encoded.modules[i] === '1') {
          const start = i;
          while (i < encoded.modules.length && encoded.modules[i] === '1') i++;
          const isGuard =
            (start >= 0 && start < 3) ||
            (start >= 45 && start < 50) ||
            (start >= 92 && start < 95);
          rectRuns.push({ x: 11 + start, width: i - start, isGuard });
        } else {
          i++;
        }
      }
    }
    return { info: normalized, barData: encoded, runs: rectRuns };
  }, [isbn]);

  if (!barData) return null;

  const handleDownloadSvg = () => {
    const svg = buildEan13SvgMarkup(isbn);
    if (!svg) return;
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `isbn-${barData.ean13}.svg`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className={`inline-flex max-w-full flex-col items-center gap-1.5 ${className}`}>
      <div
        dir="ltr"
        className="inline-flex max-w-full items-center rounded-lg border border-black/10 bg-white p-1.5 shadow-2xs"
      >
        <svg
          viewBox="0 0 116 64"
          className={compact ? 'h-auto w-[138px] max-w-full select-none' : 'h-auto w-[184px] max-w-full select-none'}
          role="img"
          aria-label={`باركود ISBN ${barData.ean13}`}
        >
          <rect width="116" height="64" rx="2" fill="#FFFFFF" />
          <text
            x="58"
            y="9"
            textAnchor="middle"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            fontSize="6.1"
            fontWeight="600"
            fill="#111111"
          >
            ISBN {info.formattedDisplay || barData.ean13}
          </text>
          {runs.map((r, idx) => (
            <rect
              key={idx}
              x={r.x}
              y={12}
              width={r.width}
              height={r.isGuard ? 43 : 37}
              fill="#111111"
            />
          ))}
          <text
            x="5.5"
            y="58.5"
            textAnchor="middle"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            fontSize="7.4"
            fontWeight="600"
            fill="#111111"
          >
            {barData.firstDigit}
          </text>
          <text
            x="35.5"
            y="58.5"
            textAnchor="middle"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            fontSize="7.4"
            letterSpacing="0.8"
            fontWeight="600"
            fill="#111111"
          >
            {barData.leftText}
          </text>
          <text
            x="81.5"
            y="58.5"
            textAnchor="middle"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            fontSize="7.4"
            letterSpacing="0.8"
            fontWeight="600"
            fill="#111111"
          >
            {barData.rightText}
          </text>
        </svg>
      </div>
      {showDownload && (
        <button
          type="button"
          onClick={handleDownloadSvg}
          className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-2.5 py-1 text-[10px] font-medium text-[var(--ink-muted)] transition hover:border-[var(--accent)] hover:text-[var(--ink)]"
        >
          <Download className="h-3 w-3" />
          تحميل SVG
        </button>
      )}
    </div>
  );
}
