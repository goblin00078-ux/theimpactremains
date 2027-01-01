import {
  useEffect,
  useRef,
  useState,
  useCallback,
  useMemo,
  useId,
  memo,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { ChevronLeft, ChevronRight, BookOpen, MoveRight, ShieldAlert } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { PAGE_ASPECT_RATIO, getPageImageUrl as defaultGetPageImageUrl, getPageThumbUrl as defaultGetPageThumbUrl } from '../data/bookData';
import {
  getBookTotalPages,
  getSpreadIndexForBookPage,
  getSpreadStateForBook,
  getTotalSpreads,
} from '../lib/bookPagination';
import { DEFAULT_BOOK_ID, LIBRARY_BRAND, getBookById } from '../data/library';
import type { LibraryBookEntry, SpreadState } from '../types';
import { refreshSignedReadUrlWithStatus } from '../lib/supabaseStorage';
import { PdfPageRenderer } from './PdfPageRenderer';
import { PublisherCrest } from './PublisherCrest';

// Bounded in-memory decoded image cache keyed by `${bookId}:${page}` so books never collide
const MAX_CACHED_IMAGES = 28;
const decodedImageCache = new Map<string, HTMLImageElement>();
const inFlightPreloads = new Set<string>();
const decodedReadyPages = new Set<string>();
let decodedCacheEpoch = 0;

/**
 * Evicts decoded page images from memory (either for a single bookId or all books).
 * Bumps an epoch counter so stale in-flight preloads never re-populate evicted entries.
 */
export function clearDecodedImageCache(bookId?: string): void {
  decodedCacheEpoch += 1;
  if (!bookId) {
    decodedImageCache.clear();
    decodedReadyPages.clear();
    inFlightPreloads.clear();
    return;
  }
  const prefix = `${bookId}:`;
  for (const key of Array.from(decodedImageCache.keys())) {
    if (key.startsWith(prefix)) decodedImageCache.delete(key);
  }
  for (const key of Array.from(decodedReadyPages)) {
    if (key.startsWith(prefix)) decodedReadyPages.delete(key);
  }
  for (const key of Array.from(inFlightPreloads)) {
    if (key.startsWith(prefix)) inFlightPreloads.delete(key);
  }
}

function pageCacheKey(bookId: string, page: number): string {
  return `${bookId}:${page}`;
}

function touchCachedImage(cacheKey: string, img: HTMLImageElement) {
  if (decodedImageCache.has(cacheKey)) {
    decodedImageCache.delete(cacheKey);
  }
  decodedImageCache.set(cacheKey, img);
  while (decodedImageCache.size > MAX_CACHED_IMAGES) {
    const oldestKey = decodedImageCache.keys().next().value;
    if (oldestKey === undefined) break;
    decodedImageCache.delete(oldestKey);
    decodedReadyPages.delete(oldestKey);
  }
}

function preloadAndDecodePage(
  bookId: string,
  page: number,
  totalPages: number,
  resolvePageImg: (p: number) => string
): Promise<void> {
  if (page < 1 || page > totalPages) return Promise.resolve();
  const srcUrl = resolvePageImg(page);
  if (!srcUrl) return Promise.resolve();
  const key = pageCacheKey(bookId, page);
  const existing = decodedImageCache.get(key);
  if (existing && decodedReadyPages.has(key)) {
    touchCachedImage(key, existing);
    return Promise.resolve();
  }
  if (inFlightPreloads.has(key)) return Promise.resolve();

  const startEpoch = decodedCacheEpoch;
  inFlightPreloads.add(key);
  return new Promise<void>((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    img.src = srcUrl;

    const finalize = (ok: boolean) => {
      inFlightPreloads.delete(key);
      if (ok && decodedCacheEpoch === startEpoch) {
        touchCachedImage(key, img);
        decodedReadyPages.add(key);
      }
      resolve();
    };

    if (typeof img.decode === 'function') {
      img
        .decode()
        .then(() => finalize(true))
        .catch(() => {
          if (img.complete && img.naturalWidth > 0) finalize(true);
          else finalize(false);
        });
    } else {
      img.onload = () => finalize(true);
      img.onerror = () => finalize(false);
    }
  });
}

interface FlipBookProps {
  book?: LibraryBookEntry | null;
  currentPage: number;
  isSpread: boolean;
  isFullscreen: boolean;
  showChrome: boolean;
  zoom: number;
  bookmarkedPages: Set<number>;
  onPageChange: (page: number) => void;
  onFlipSound: (direction: 'next' | 'prev', heavy?: boolean) => void;
  onToggleZoom: () => void;
  onZoomChange?: (zoom: number) => void;
  onToggleChrome?: () => void;
  onEnterFullscreenWithRails?: () => void;
  hideSideArrows?: boolean;
  showWatermark?: boolean;
  watermarkText?: string;
  onAccessDenied?: (bookId: string) => void;
}

const SWIPE_HINT_STORAGE_KEY = 'yabqa_athar_swipe_hint_seen_v1';

function hasSeenSwipeHint(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.localStorage.getItem(SWIPE_HINT_STORAGE_KEY) === '1';
  } catch {
    return true;
  }
}

function markSwipeHintSeen() {
  try {
    window.localStorage.setItem(SWIPE_HINT_STORAGE_KEY, '1');
  } catch {
    // Ignore storage quota / private browsing errors
  }
}

interface Pt {
  x: number;
  y: number;
}

interface PeelState {
  direction: 'next' | 'prev';
  corner: 'top' | 'bottom';
  pointer: Pt; // local coordinates inside the turning page (0..W, 0..H)
  fromPage: number;
  toPage: number;
  fromSpread: number;
  toSpread: number;
  isDragging: boolean;
  heavy: boolean;
}

interface PeelGeometry {
  cornerPt: Pt;
  tipPt: Pt;
  midPt: Pt;
  normal: Pt;
  foldAngleDeg: number;
  flatPoly: Pt[];
  peeledPoly: Pt[];
  reflectMatrix: string;
  progress: number; // 0..1 approximate horizontal sweep
  curlIntensity: number; // 0..1 strongest mid-turn
}

const FLIP_DURATION_MS = 560;
const RETURN_DURATION_MS = 260;

/**
 * Sutherland–Hodgman half-plane polygon clipper.
 * Keeps points where side * ((P - mid) · normal) >= 0.
 */
function clipPolygonHalfPlane(poly: Pt[], mid: Pt, normal: Pt, side: 1 | -1): Pt[] {
  if (poly.length === 0) return [];
  const out: Pt[] = [];
  const dist = (p: Pt) => side * ((p.x - mid.x) * normal.x + (p.y - mid.y) * normal.y);

  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const da = dist(a);
    const db = dist(b);
    const aIn = da >= -1e-4;
    const bIn = db >= -1e-4;

    if (aIn && bIn) {
      out.push(b);
    } else if (aIn && !bIn) {
      const denom = da - db;
      if (Math.abs(denom) > 1e-6) {
        const t = da / denom;
        out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      }
    } else if (!aIn && bIn) {
      const denom = da - db;
      if (Math.abs(denom) > 1e-6) {
        const t = da / denom;
        out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      }
      out.push(b);
    }
  }
  return out;
}

function toClipPolygon(poly: Pt[]): string {
  if (poly.length < 3) return 'polygon(0 0, 0 0, 0 0)';
  return `polygon(${poly.map((p) => `${p.x.toFixed(2)}px ${p.y.toFixed(2)}px`).join(', ')})`;
}

/**
 * Constrain the pulled corner point geometrically to the book's binding spine
 * so the sheet peels naturally without stretching or tearing off the spine.
 */
function clampTipToSpine(
  raw: Pt,
  W: number,
  H: number,
  direction: 'next' | 'prev',
  corner: 'top' | 'bottom'
): Pt {
  const spineX = direction === 'next' ? W : 0;
  const cornerY = corner === 'top' ? 0 : H;
  const oppY = corner === 'top' ? H : 0;

  let x = raw.x;
  let y = raw.y;

  // Constraint 1: distance to same-row spine anchor <= W
  const dx1 = x - spineX;
  const dy1 = y - cornerY;
  const d1 = Math.hypot(dx1, dy1);
  if (d1 > W && d1 > 1e-4) {
    x = spineX + (dx1 / d1) * W;
    y = cornerY + (dy1 / d1) * W;
  }

  // Constraint 2: distance to opposite spine anchor <= diagonal length sqrt(W^2 + H^2)
  const maxDiag = Math.hypot(W, H);
  const dx2 = x - spineX;
  const dy2 = y - oppY;
  const d2 = Math.hypot(dx2, dy2);
  if (d2 > maxDiag && d2 > 1e-4) {
    x = spineX + (dx2 / d2) * maxDiag;
    y = oppY + (dy2 / d2) * maxDiag;
  }

  // Prevent corner from pulling outside its own edge side before turning
  if (direction === 'next') {
    x = Math.max(0.5, Math.min(2 * W, x));
  } else {
    x = Math.max(-W, Math.min(W - 0.5, x));
  }

  return { x, y };
}

/**
 * Compute exact mathematical paper fold geometry & 2D reflection matrix.
 */
function computePeelGeometry(
  W: number,
  H: number,
  direction: 'next' | 'prev',
  corner: 'top' | 'bottom',
  rawTip: Pt
): PeelGeometry | null {
  const cornerPt: Pt = {
    x: direction === 'next' ? 0 : W,
    y: corner === 'top' ? 0 : H,
  };
  const tipPt = clampTipToSpine(rawTip, W, H, direction, corner);
  const dx = tipPt.x - cornerPt.x;
  const dy = tipPt.y - cornerPt.y;
  const len = Math.hypot(dx, dy);
  if (len < 1.5) return null;

  const normal: Pt = { x: dx / len, y: dy / len };
  const midPt: Pt = { x: (cornerPt.x + tipPt.x) / 2, y: (cornerPt.y + tipPt.y) / 2 };

  const rect: Pt[] = [
    { x: 0, y: 0 },
    { x: W, y: 0 },
    { x: W, y: H },
    { x: 0, y: H },
  ];

  const flatPoly = clipPolygonHalfPlane(rect, midPt, normal, 1);
  const peeledPoly = clipPolygonHalfPlane(rect, midPt, normal, -1);

  // Exact Householder reflection matrix across fold bisector line (midPt, normal)
  const nx = normal.x;
  const ny = normal.y;
  const a = 1 - 2 * nx * nx;
  const b = -2 * nx * ny;
  const c = b;
  const d = 1 - 2 * ny * ny;
  const dot = midPt.x * nx + midPt.y * ny;
  const tx = 2 * dot * nx;
  const ty = 2 * dot * ny;

  const reflectMatrix = `matrix(${a.toFixed(6)}, ${b.toFixed(6)}, ${c.toFixed(6)}, ${d.toFixed(
    6
  )}, ${tx.toFixed(2)}, ${ty.toFixed(2)})`;

  const foldAngleDeg = (Math.atan2(ny, nx) * 180) / Math.PI;
  const progress = Math.max(
    0,
    Math.min(1, direction === 'next' ? tipPt.x / (2 * W) : (W - tipPt.x) / (2 * W))
  );
  const curlIntensity = Math.sin(progress * Math.PI);

  return {
    cornerPt,
    tipPt,
    midPt,
    normal,
    foldAngleDeg,
    flatPoly,
    peeledPoly,
    reflectMatrix,
    progress,
    curlIntensity,
  };
}

const PageImage = memo(function PageImage({
  bookId,
  pageNumber,
  alt,
  resolveImageUrl,
  resolveThumbUrl,
  pdfUrl,
  priority = false,
  className = '',
  onAccessDenied,
}: {
  bookId: string;
  pageNumber: number | null;
  alt: string;
  resolveImageUrl: (page: number) => string;
  resolveThumbUrl: (page: number) => string;
  pdfUrl?: string;
  priority?: boolean;
  className?: string;
  onAccessDenied?: (bookId: string) => void;
}) {
  const key = pageNumber !== null ? pageCacheKey(bookId, pageNumber) : '';
  const isPreDecoded = pageNumber !== null && decodedReadyPages.has(key);
  const [status, setStatus] = useState<{
    key: string;
    loaded: boolean;
    failed: boolean;
    denied: boolean;
    retryCount: number;
  }>(() => ({
    key,
    loaded: isPreDecoded,
    failed: false,
    denied: false,
    retryCount: 0,
  }));
  const [renewedUrlState, setRenewedUrlState] = useState<{
    key: string;
    sourceUrl: string;
    url: string;
  } | null>(null);
  const attemptedUrlsRef = useRef<Set<string>>(new Set());
  const lastRenewAtRef = useRef<number>(0);
  const lastTrackedKeyRef = useRef<string>(key);
  const mountedRef = useRef(true);
  const retryTimerRef = useRef<number | null>(null);

  if (lastTrackedKeyRef.current !== key) {
    lastTrackedKeyRef.current = key;
    attemptedUrlsRef.current = new Set();
    lastRenewAtRef.current = 0;
  }

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const effectiveLoaded = isPreDecoded || (status.key === key && status.loaded);
  const effectiveFailed = status.key === key && status.failed;
  const effectiveDenied = status.key === key && status.denied;
  const effectiveRetry = status.key === key ? status.retryCount : 0;

  useEffect(() => {
    return () => {
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
    };
  }, [key]);

  if (!pageNumber) {
    return <div className={`h-full w-full bg-[#fbfaf7] ${className}`} />;
  }

  const resolvedBaseUrl = resolveImageUrl(pageNumber);
  const baseUrl =
    renewedUrlState &&
    renewedUrlState.key === key &&
    renewedUrlState.sourceUrl === resolvedBaseUrl
      ? renewedUrlState.url
      : resolvedBaseUrl;

  if (!baseUrl && pdfUrl) {
    return (
      <PdfPageRenderer
        bookId={bookId}
        pdfUrl={pdfUrl}
        pageNumber={pageNumber}
        className={className}
        onAccessDenied={onAccessDenied}
      />
    );
  }
  if (effectiveDenied) {
    return (
      <div
        className={`flex h-full w-full flex-col items-center justify-center gap-2.5 bg-[#fbfaf7] p-6 text-center text-[#5d5a55] ${className}`}
      >
        <ShieldAlert className="h-7 w-7 text-amber-700 opacity-80" />
        <p className="font-display text-base">انتهت صلاحية الوصول</p>
        <p className="max-w-[230px] text-[11px] leading-relaxed opacity-85">
          انتهى استحقاق الوصول أو تم تعليق الحساب أو انتهت الجلسة.
        </p>
      </div>
    );
  }
  if (effectiveFailed || !baseUrl) {
    return (
      <div
        className={`flex h-full w-full flex-col items-center justify-center gap-3 bg-[#fbfaf7] p-6 text-center text-[#5d5a55] ${className}`}
      >
        <BookOpen className="h-8 w-8 opacity-60" />
        <p className="font-display text-lg">الصفحة {pageNumber}</p>
      </div>
    );
  }

  const src =
    effectiveRetry > 0
      ? `${baseUrl}${baseUrl.includes('?') ? '&' : '?'}r=${effectiveRetry}`
      : baseUrl;
  const thumbSrc = resolveThumbUrl(pageNumber);

  const handleLoad = (img: HTMLImageElement) => {
    touchCachedImage(key, img);
    decodedReadyPages.add(key);
    setStatus({ key, loaded: true, failed: false, denied: false, retryCount: effectiveRetry });
  };

  const handleError = () => {
    decodedReadyPages.delete(key);
    const now = Date.now();
    const canAttemptRenewal =
      !attemptedUrlsRef.current.has(baseUrl) &&
      attemptedUrlsRef.current.size < 8 &&
      (lastRenewAtRef.current === 0 || now - lastRenewAtRef.current >= 10_000);
    if (canAttemptRenewal) {
      attemptedUrlsRef.current.add(baseUrl);
      lastRenewAtRef.current = now;
      void refreshSignedReadUrlWithStatus(baseUrl).then((res) => {
        if (!mountedRef.current) return;
        if (res.status === 'ok' && res.url) {
          if (res.url !== baseUrl) {
            setRenewedUrlState({ key, sourceUrl: resolvedBaseUrl, url: res.url });
            setStatus({ key, loaded: false, failed: false, denied: false, retryCount: 0 });
            return;
          }
        } else if (res.status === 'unauthorized' || res.status === 'forbidden') {
          if (retryTimerRef.current !== null) {
            window.clearTimeout(retryTimerRef.current);
            retryTimerRef.current = null;
          }
          setStatus({ key, loaded: false, failed: true, denied: true, retryCount: effectiveRetry });
          onAccessDenied?.(bookId);
          return;
        }
        setStatus({ key, loaded: false, failed: true, denied: false, retryCount: effectiveRetry });
      });
      return;
    }

    if (effectiveRetry < 1) {
      retryTimerRef.current = window.setTimeout(() => {
        retryTimerRef.current = null;
        setStatus({
          key,
          loaded: false,
          failed: false,
          denied: false,
          retryCount: effectiveRetry + 1,
        });
      }, 600);
    } else {
      setStatus({ key, loaded: false, failed: true, denied: false, retryCount: effectiveRetry });
    }
  };

  return (
    <div
      data-protected-media="true"
      className="book-page-image relative h-full w-full select-none bg-[#fbfaf7]"
    >
      {/* Lightweight blurred thumbnail preview avoids white flash while full page decodes */}
      {!effectiveLoaded && thumbSrc && (
        <img
          src={thumbSrc}
          alt=""
          aria-hidden="true"
          decoding="async"
          draggable={false}
          referrerPolicy="no-referrer"
          className="pointer-events-none absolute inset-0 h-full w-full scale-[1.01] select-none object-contain blur-[2px]"
        />
      )}
      <img
        src={src}
        alt={alt}
        decoding={effectiveLoaded ? 'sync' : 'async'}
        fetchPriority={priority ? 'high' : 'auto'}
        referrerPolicy="no-referrer"
        draggable={false}
        onLoad={(e) => handleLoad(e.currentTarget)}
        onError={handleError}
        className={`pointer-events-none relative h-full w-full select-none object-contain transition-opacity duration-150 ${
          effectiveLoaded ? 'opacity-100' : 'opacity-0'
        } ${className}`}
      />
      {/* Transparent interaction shield so right-click / long-press never targets the raw image */}
      <div
        aria-hidden="true"
        className="absolute inset-0 z-[5] select-none bg-transparent"
      />
    </div>
  );
});

/**
 * Static natural coated-paper / silk-laminated cover sheen overlay.
 */
function StaticPageSheen({ isCover }: { isCover: boolean }) {
  return (
    <>
      <div
        className={`${
          isCover ? 'cover-gloss-sheen' : 'page-gloss-sheen'
        } pointer-events-none absolute inset-0`}
      />
      <div
        className={`${
          isCover ? 'cover-gloss-specular' : 'page-gloss-specular'
        } pointer-events-none absolute inset-0`}
      />
      <div className="page-gloss-edge pointer-events-none absolute inset-0" />
    </>
  );
}

/**
 * Woven burgundy & gold silk bookmark ribbon peeking from the top edge.
 */
function BookmarkRibbon({ side }: { side: 'right' | 'left' }) {
  const rawId = useId();
  const gradId = `silkRibbon-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  return (
    <div
      aria-label="صفحة محفوظة بإشارة مرجعية"
      className={`pointer-events-none absolute -top-1.5 z-30 h-14 w-5 drop-shadow-[0_4px_6px_rgba(0,0,0,0.3)] ${
        side === 'left' ? 'left-7' : 'right-7'
      }`}
    >
      <svg viewBox="0 0 24 72" className="h-full w-full" aria-hidden="true">
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#6D2118" />
            <stop offset="45%" stopColor="#A13628" />
            <stop offset="100%" stopColor="#5C1B13" />
          </linearGradient>
        </defs>
        <path d="M0 0 H24 V72 L12 58 L0 72 Z" fill={`url(#${gradId})`} />
        <path d="M3 0 V66 M21 0 V66" stroke="#E0B16B" strokeWidth="0.9" opacity="0.72" />
      </svg>
    </div>
  );
}

/**
 * Realistic mathematically folded paper corner/leaf layer.
 * Renders:
 *  - Remaining flat portion of the turning front page
 *  - Soft cast shadow on the resting page along the curved crease
 *  - Exact reflected back flap (showing real next page image in spread mode,
 *    or authentic translucent matte reverse paper in single-page mode)
 *  - Curved cylindrical roll highlight & drop shadow along the folded crease
 */
const OverlayPageImage = memo(function OverlayPageImage({
  bookId,
  pageNumber,
  baseUrl,
  className = '',
  onAccessDenied,
}: {
  bookId: string;
  pageNumber: number;
  baseUrl: string;
  className?: string;
  onAccessDenied?: (bookId: string) => void;
}) {
  const [urlState, setUrlState] = useState<{ sourceUrl: string; url: string } | null>(null);
  const [hidden, setHidden] = useState(false);
  const attemptedUrlsRef = useRef<Set<string>>(new Set());
  const lastRenewAtRef = useRef<number>(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    attemptedUrlsRef.current = new Set();
    lastRenewAtRef.current = 0;
    setUrlState(null);
    setHidden(false);
  }, [bookId, pageNumber, baseUrl]);

  const activeUrl =
    urlState && urlState.sourceUrl === baseUrl ? urlState.url : baseUrl;

  if (!activeUrl || hidden) {
    return <div className="h-full w-full bg-[#fbfaf7]" />;
  }

  const handleError = () => {
    const now = Date.now();
    const canAttempt =
      !attemptedUrlsRef.current.has(activeUrl) &&
      attemptedUrlsRef.current.size < 8 &&
      (lastRenewAtRef.current === 0 || now - lastRenewAtRef.current >= 10_000);
    if (!canAttempt) {
      setHidden(true);
      return;
    }
    attemptedUrlsRef.current.add(activeUrl);
    lastRenewAtRef.current = now;
    void refreshSignedReadUrlWithStatus(activeUrl).then((res) => {
      if (!mountedRef.current) return;
      if (res.status === 'ok' && res.url && res.url !== activeUrl) {
        setUrlState({ sourceUrl: baseUrl, url: res.url });
        return;
      }
      if (res.status === 'unauthorized' || res.status === 'forbidden') {
        setHidden(true);
        onAccessDenied?.(bookId);
        return;
      }
      setHidden(true);
    });
  };

  return (
    <img
      src={activeUrl}
      alt=""
      decoding="sync"
      draggable={false}
      referrerPolicy="no-referrer"
      onError={handleError}
      className={className}
      style={{ transform: 'scaleX(-1)' }}
    />
  );
});

function FoldedLeafOverlay({
  bookId,
  W,
  H,
  offsetX,
  frontPage,
  backPage,
  resolveImageUrl,
  resolveThumbUrl,
  pdfUrl,
  geom,
  translucentSingleBack = false,
  onAccessDenied,
}: {
  bookId: string;
  W: number;
  H: number;
  offsetX: number;
  frontPage: number | null;
  backPage: number | null;
  resolveImageUrl: (page: number) => string;
  resolveThumbUrl: (page: number) => string;
  pdfUrl?: string;
  geom: PeelGeometry;
  translucentSingleBack?: boolean;
  onAccessDenied?: (bookId: string) => void;
}) {
  const diagSpan = Math.hypot(W, H) * 2.2;
  const flatClip = toClipPolygon(geom.flatPoly);
  const peeledClip = toClipPolygon(geom.peeledPoly);
  const shadowStrength = Math.max(0.28, Math.min(1, 0.35 + geom.curlIntensity * 0.72));

  return (
    <div
      className="pointer-events-none absolute top-0 z-20"
      style={{
        left: `${offsetX}px`,
        width: `${W}px`,
        height: `${H}px`,
      }}
    >
      {/* 1. Flat un-peeled remainder of turning front page (no mix-blend-mode inside moving flap for 60fps mobile GPU) */}
      <div
        className="absolute inset-0 overflow-hidden bg-[#fbfaf7]"
        style={{ clipPath: flatClip, WebkitClipPath: flatClip, willChange: 'clip-path' }}
      >
        <PageImage
          bookId={bookId}
          pageNumber={frontPage}
          alt=""
          resolveImageUrl={resolveImageUrl}
          resolveThumbUrl={resolveThumbUrl}
          pdfUrl={pdfUrl}
          priority
          onAccessDenied={onAccessDenied}
        />

        {/* Soft ambient shadow cast onto flat resting sheet next to the fold crease */}
        <div
          className="pointer-events-none absolute"
          style={{
            left: `${geom.midPt.x}px`,
            top: `${geom.midPt.y - diagSpan / 2}px`,
            width: `${Math.max(36, Math.round(W * 0.28))}px`,
            height: `${diagSpan}px`,
            transformOrigin: `0px ${diagSpan / 2}px`,
            transform: `rotate(${geom.foldAngleDeg}deg)`,
            background: `linear-gradient(to right, rgba(0,0,0,${(0.28 * shadowStrength).toFixed(
              3
            )}) 0%, rgba(0,0,0,${(0.1 * shadowStrength).toFixed(3)}) 24%, rgba(0,0,0,0) 100%)`,
          }}
        />
      </div>

      {/* 2. Reflected real folded back flap (avoids per-frame CSS filter drop-shadow readbacks on mobile) */}
      <div
        className="pointer-events-none absolute inset-0 z-10"
        style={{
          transformOrigin: '0 0',
          transform: geom.reflectMatrix,
          willChange: 'transform',
        }}
      >
        <div
          className="book-page-image absolute inset-0 overflow-hidden bg-[#faf8f3]"
          style={{ clipPath: peeledClip, WebkitClipPath: peeledClip, willChange: 'clip-path' }}
        >
          {translucentSingleBack ? (
            <>
              <div className="absolute inset-0 bg-gradient-to-br from-[#faf8f2] via-[#f4f1ea] to-[#ebe7de]" />
              {frontPage && resolveImageUrl(frontPage) && (
                <OverlayPageImage
                  bookId={bookId}
                  pageNumber={frontPage}
                  baseUrl={resolveImageUrl(frontPage)}
                  className="pointer-events-none h-full w-full select-none object-contain opacity-[0.14]"
                  onAccessDenied={onAccessDenied}
                />
              )}
            </>
          ) : backPage && resolveImageUrl(backPage) ? (
            <OverlayPageImage
              bookId={bookId}
              pageNumber={backPage}
              baseUrl={resolveImageUrl(backPage)}
              className="pointer-events-none h-full w-full select-none object-contain"
              onAccessDenied={onAccessDenied}
            />
          ) : (
            <div className="h-full w-full bg-[#fbfaf7]" />
          )}

          {/* Rolled cylindrical crease highlight on the lifted paper flap */}
          <div
            className="pointer-events-none absolute"
            style={{
              left: `${geom.midPt.x}px`,
              top: `${geom.midPt.y - diagSpan / 2}px`,
              width: `${Math.max(48, Math.round(W * 0.24))}px`,
              height: `${diagSpan}px`,
              transformOrigin: `0px ${diagSpan / 2}px`,
              transform: `rotate(${geom.foldAngleDeg + 180}deg)`,
              background: `linear-gradient(to right, rgba(0,0,0,${(
                0.28 * shadowStrength
              ).toFixed(3)}) 0%, rgba(255,255,255,${(0.36 * shadowStrength).toFixed(
                3
              )}) 16%, rgba(255,255,255,${(0.1 * shadowStrength).toFixed(
                3
              )}) 34%, rgba(0,0,0,0.03) 64%, rgba(0,0,0,0) 100%)`,
            }}
          />
        </div>
      </div>

      {/* 3. Subtle edge highlight along the exposed peeled-away fold line */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{ clipPath: peeledClip, WebkitClipPath: peeledClip }}
      >
        <div
          className="pointer-events-none absolute"
          style={{
            left: `${geom.midPt.x}px`,
            top: `${geom.midPt.y - diagSpan / 2}px`,
            width: `${Math.max(26, Math.round(W * 0.14))}px`,
            height: `${diagSpan}px`,
            transformOrigin: `0px ${diagSpan / 2}px`,
            transform: `rotate(${geom.foldAngleDeg + 180}deg)`,
            background: `linear-gradient(to right, rgba(0,0,0,${(
              0.22 * shadowStrength
            ).toFixed(3)}) 0%, rgba(0,0,0,${(0.06 * shadowStrength).toFixed(
              3
            )}) 40%, rgba(0,0,0,0) 100%)`,
          }}
        />
      </div>
    </div>
  );
}

export function FlipBook({
  book,
  currentPage,
  isSpread,
  isFullscreen,
  showChrome,
  zoom,
  bookmarkedPages,
  onPageChange,
  onFlipSound,
  onToggleZoom,
  onZoomChange,
  onToggleChrome,
  onEnterFullscreenWithRails,
  hideSideArrows = false,
  showWatermark = false,
  watermarkText,
  onAccessDenied,
}: FlipBookProps) {
  const activeBook = book ?? getBookById(DEFAULT_BOOK_ID);
  const activeBookId = activeBook?.id ?? DEFAULT_BOOK_ID;
  const activeBookTitle = activeBook?.title ?? 'يبقى الأثر';
  const totalPages = getBookTotalPages(activeBook);
  const totalSpreads = getTotalSpreads(totalPages);
  const resolveImageUrl = useCallback(
    (p: number) => activeBook?.getPageImageUrl?.(p) ?? (activeBookId === DEFAULT_BOOK_ID ? defaultGetPageImageUrl(p) : ''),
    [activeBook, activeBookId]
  );
  const resolveThumbUrl = useCallback(
    (p: number) => activeBook?.getPageThumbUrl?.(p) ?? (activeBookId === DEFAULT_BOOK_ID ? defaultGetPageThumbUrl(p) : ''),
    [activeBook, activeBookId]
  );

  const stageRef = useRef<HTMLDivElement>(null);
  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({
    width: 1120,
    height: 700,
  });

  const [peel, setPeel] = useState<PeelState | null>(null);
  const [peek, setPeek] = useState<{ side: 'left' | 'right'; corner: 'top' | 'bottom' } | null>(
    null
  );

  const animFrameRef = useRef<number | null>(null);
  const moveRafRef = useRef<number | null>(null);
  const pendingMoveRef = useRef<{
    type: 'peel';
    state: PeelState;
  } | {
    type: 'pan';
    x: number;
    y: number;
  } | null>(null);
  const peelRef = useRef<PeelState | null>(null);
  peelRef.current = peel;

  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isInteracting, setIsInteracting] = useState(false);
  const [showSwipeHint, setShowSwipeHint] = useState<boolean>(() => !hasSeenSwipeHint());
  const activePointersRef = useRef<Map<number, Pt>>(new Map());
  const pinchRef = useRef<{ startDist: number; startZoom: number } | null>(null);
  const lastCenterTapRef = useRef<number>(0);
  const singleTapTimerRef = useRef<number | null>(null);

  const dismissSwipeHint = useCallback(() => {
    setShowSwipeHint((prev) => {
      if (prev) markSwipeHintSeen();
      return false;
    });
  }, []);

  const dragStateRef = useRef<{
    pointerId: number;
    pointerType: string;
    startX: number;
    startY: number;
    relXNorm: number;
    moved: boolean;
    mode: 'pending' | 'none' | 'pan' | 'flip';
    direction: 'next' | 'prev';
    corner: 'top' | 'bottom';
    isEdgeDrag: boolean;
    panStartX: number;
    panStartY: number;
    fromPage: number;
    toPage: number;
    fromSpread: number;
    toSpread: number;
    heavy: boolean;
    startTime: number;
  } | null>(null);

  useEffect(() => {
    if (zoom <= 1) setPan({ x: 0, y: 0 });
  }, [zoom]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setStageSize({ width: rect.width, height: rect.height });
      }
    };
    updateSize();
    const raf1 = requestAnimationFrame(() => {
      updateSize();
      requestAnimationFrame(updateSize);
    });
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    window.addEventListener('resize', updateSize);
    window.addEventListener('orientationchange', updateSize);
    window.visualViewport?.addEventListener('resize', updateSize);
    return () => {
      cancelAnimationFrame(raf1);
      ro.disconnect();
      window.removeEventListener('resize', updateSize);
      window.removeEventListener('orientationchange', updateSize);
      window.visualViewport?.removeEventListener('resize', updateSize);
    };
  }, []);

  // Immediate parallel preloader with img.decode() so upcoming spreads are already decoded in GPU/RAM
  useEffect(() => {
    let cancelled = false;
    const priorityQueue: number[] = [];
    const seen = new Set<number>();

    const enqueue = (p: number) => {
      if (p >= 1 && p <= totalPages && !seen.has(p)) {
        seen.add(p);
        priorityQueue.push(p);
      }
    };

    // Smart prefetch: current page + next 2 ahead and 1 behind (conserves mobile data)
    enqueue(currentPage);
    enqueue(currentPage + 1);
    enqueue(currentPage + 2);
    enqueue(currentPage - 1);

    const pending = priorityQueue.filter((p) => !decodedReadyPages.has(pageCacheKey(activeBookId, p)));
    let cursor = 0;
    const concurrency = 2;

    const worker = async () => {
      while (!cancelled && cursor < pending.length) {
        const nextPage = pending[cursor++];
        await preloadAndDecodePage(activeBookId, nextPage, totalPages, resolveImageUrl);
      }
    };

    for (let i = 0; i < Math.min(concurrency, pending.length); i++) {
      void worker();
    }

    return () => {
      cancelled = true;
    };
  }, [currentPage, activeBookId, totalPages, resolveImageUrl]);

  useEffect(() => {
    return () => {
      if (animFrameRef.current !== null) cancelAnimationFrame(animFrameRef.current);
      if (moveRafRef.current !== null) cancelAnimationFrame(moveRafRef.current);
      if (singleTapTimerRef.current !== null) window.clearTimeout(singleTapTimerRef.current);
    };
  }, []);

  const currentSpreadIndex = getSpreadIndexForBookPage(currentPage, totalPages);
  const currentSpread = useMemo(
    () => getSpreadStateForBook(currentSpreadIndex, totalPages),
    [currentSpreadIndex, totalPages]
  );

  const pageDimensions = useMemo(() => {
    const isCompactHeight = stageSize.height < 520;
    const isNarrowPortraitSpread = isSpread && !hideSideArrows && stageSize.width < 640;
    const padX = isFullscreen
      ? isSpread
        ? isCompactHeight
          ? 8
          : 20
        : 6
      : isSpread
      ? hideSideArrows
        ? isCompactHeight
          ? 10
          : 24
        : stageSize.width > 980
        ? 148
        : isNarrowPortraitSpread
        ? 8
        : 24
      : 10;
    const padY = isFullscreen
      ? isCompactHeight
        ? 4
        : 10
      : isCompactHeight
      ? 4
      : hideSideArrows
      ? stageSize.height > 640
        ? 24
        : 10
      : stageSize.height > 640
      ? 36
      : 14;

    const frameW = isSpread ? (isNarrowPortraitSpread || isCompactHeight ? 8 : 14) : 4;
    const availW = Math.max(100, stageSize.width - padX - frameW);
    const availH = Math.max(140, stageSize.height - padY);

    const widthFactor = isSpread ? 2 : 1;
    const maxWByHeight = availH * PAGE_ASPECT_RATIO;
    const maxWByWidth = availW / widthFactor;
    const pageW = Math.floor(Math.min(maxWByHeight, maxWByWidth));
    const pageH = Math.floor(pageW / PAGE_ASPECT_RATIO);
    return { pageW, pageH };
  }, [stageSize.width, stageSize.height, isSpread, isFullscreen, hideSideArrows]);

  const { pageW, pageH } = pageDimensions;

  const canGoNext = isSpread ? currentSpreadIndex < totalSpreads - 1 : currentPage < totalPages;
  const canGoPrev = isSpread ? currentSpreadIndex > 0 : currentPage > 1;

  /**
   * Animate the peeled corner along a graceful natural hand-turning arc.
   */
  const animatePeelTo = useCallback(
    (state: PeelState, finish: boolean, durationOverride?: number) => {
      if (animFrameRef.current !== null) cancelAnimationFrame(animFrameRef.current);

      const startPt = { ...state.pointer };
      const cornerY = state.corner === 'top' ? 0 : pageH;
      const targetPt: Pt = finish
        ? state.direction === 'next'
          ? { x: pageW * 2, y: cornerY }
          : { x: -pageW, y: cornerY }
        : state.direction === 'next'
        ? { x: 0.5, y: cornerY }
        : { x: pageW - 0.5, y: cornerY };

      const distanceRatio = Math.min(1, Math.hypot(targetPt.x - startPt.x, targetPt.y - startPt.y) / (pageW * 2));
      const baseDuration = durationOverride ?? (finish ? FLIP_DURATION_MS : RETURN_DURATION_MS);
      const duration = Math.max(160, Math.round(baseDuration * Math.max(0.35, distanceRatio)));
      const startTime = performance.now();

      // Natural curved lift height away from the resting corner edge
      const arcDir = state.corner === 'top' ? 1 : -1;
      const arcLift = finish ? pageH * 0.24 * distanceRatio * arcDir : 0;

      const step = (now: number) => {
        const elapsed = now - startTime;
        const t = Math.min(1, elapsed / duration);
        // Smooth physical ease-in-out cubic deceleration
        const eased = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
        const arc = Math.sin(t * Math.PI) * arcLift;

        if (t < 1) {
          setPeel({
            ...state,
            isDragging: false,
            pointer: {
              x: startPt.x + (targetPt.x - startPt.x) * eased,
              y: startPt.y + (targetPt.y - startPt.y) * eased + arc,
            },
          });
          animFrameRef.current = requestAnimationFrame(step);
        } else {
          animFrameRef.current = null;
          setPeel(null);
          if (finish) {
            const destSpread = getSpreadStateForBook(state.toSpread, totalPages);
            const destPage = isSpread
              ? destSpread.rightPage ?? destSpread.leftPage ?? state.toPage
              : state.toPage;
            onPageChange(destPage);
          }
        }
      };

      animFrameRef.current = requestAnimationFrame(step);
    },
    [isSpread, onPageChange, pageW, pageH, totalPages]
  );

  const triggerFlip = useCallback(
    (direction: 'next' | 'prev', corner: 'top' | 'bottom' = 'bottom') => {
      if (peelRef.current && !peelRef.current.isDragging) return;
      if (direction === 'next' && !canGoNext) return;
      if (direction === 'prev' && !canGoPrev) return;

      setPeek(null);
      dismissSwipeHint();
      if (singleTapTimerRef.current !== null) {
        window.clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      const fromSpread = currentSpreadIndex;
      const toSpread =
        direction === 'next'
          ? Math.min(totalSpreads - 1, fromSpread + 1)
          : Math.max(0, fromSpread - 1);
      const fromPage = currentPage;
      const toPage =
        direction === 'next'
          ? Math.min(totalPages, fromPage + 1)
          : Math.max(1, fromPage - 1);

      const heavy =
        (isSpread &&
          (fromSpread === 0 ||
            toSpread === 0 ||
            fromSpread === totalSpreads - 1 ||
            toSpread === totalSpreads - 1)) ||
        (!isSpread &&
          (fromPage === 1 || toPage === 1 || fromPage === totalPages || toPage === totalPages));

      onFlipSound(direction, heavy);
      const cornerY = corner === 'top' ? 0 : pageH;
      const startPointer: Pt =
        direction === 'next' ? { x: 8, y: cornerY + (corner === 'top' ? 6 : -6) } : { x: pageW - 8, y: cornerY + (corner === 'top' ? 6 : -6) };

      animatePeelTo(
        {
          direction,
          corner,
          pointer: startPointer,
          fromPage,
          toPage,
          fromSpread,
          toSpread,
          isDragging: false,
          heavy,
        },
        true
      );
    },
    [canGoNext, canGoPrev, currentSpreadIndex, currentPage, isSpread, onFlipSound, animatePeelTo, pageW, pageH, dismissSwipeHint, totalPages, totalSpreads]
  );

  useEffect(() => {
    const handler = (e: Event) => {
      const custom = e as CustomEvent<{ direction: 'next' | 'prev' }>;
      if (custom.detail?.direction) triggerFlip(custom.detail.direction, 'bottom');
    };
    window.addEventListener('book:flip', handler);
    return () => window.removeEventListener('book:flip', handler);
  }, [triggerFlip]);

  /**
   * Convert a screen pointer event into local turning-page coordinates (0..W, 0..H).
   */
  const clientToLocalPagePoint = (
    clientX: number,
    clientY: number,
    rect: DOMRect,
    direction: 'next' | 'prev'
  ): Pt => {
    const relX = (clientX - rect.left) / zoom;
    const relY = (clientY - rect.top) / zoom;
    // Unified 2-slot coordinate space: LEFT slot starts at 0, RIGHT slot starts at pageW
    if (isSpread) {
      return direction === 'next'
        ? { x: relX, y: relY }
        : { x: relX - pageW, y: relY };
    }
    return { x: relX, y: relY };
  };

  const resolveFlipMeta = (direction: 'next' | 'prev') => {
    const allowed = direction === 'next' ? canGoNext : canGoPrev;
    const fromSpread = currentSpreadIndex;
    const toSpread =
      direction === 'next'
        ? Math.min(totalSpreads - 1, fromSpread + 1)
        : Math.max(0, fromSpread - 1);
    const toPage =
      direction === 'next'
        ? Math.min(totalPages, currentPage + 1)
        : Math.max(1, currentPage - 1);
    const heavy =
      (isSpread &&
        (fromSpread === 0 ||
          toSpread === 0 ||
          fromSpread === totalSpreads - 1 ||
          toSpread === totalSpreads - 1)) ||
      (!isSpread &&
        (currentPage === 1 || toPage === 1 || currentPage === totalPages || toPage === totalPages));
    return { allowed, fromSpread, toSpread, toPage, heavy };
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;

    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // Multi-touch pinch-to-zoom initialization
    if (activePointersRef.current.size === 2 && onZoomChange) {
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      if (dist > 10) {
        pinchRef.current = { startDist: dist, startZoom: zoom };
        setIsInteracting(true);
        dragStateRef.current = null;
        if (peelRef.current) {
          animatePeelTo(peelRef.current, false, 140);
        }
        return;
      }
    }

    if (peelRef.current && !peelRef.current.isDragging) return;

    const target = e.currentTarget;
    if (zoom > 1) {
      try {
        target.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture failure on touch/embedded iframe contexts
      }
      setIsInteracting(true);
      dragStateRef.current = {
        pointerId: e.pointerId,
        pointerType: e.pointerType,
        startX: e.clientX,
        startY: e.clientY,
        relXNorm: 0.5,
        moved: false,
        mode: 'pan',
        direction: 'next',
        corner: 'bottom',
        isEdgeDrag: false,
        panStartX: pan.x,
        panStartY: pan.y,
        fromPage: currentPage,
        toPage: currentPage,
        fromSpread: currentSpreadIndex,
        toSpread: currentSpreadIndex,
        heavy: false,
        startTime: performance.now(),
      };
      return;
    }

    const rect = target.getBoundingClientRect();
    const relXNorm = (e.clientX - rect.left) / Math.max(1, rect.width);
    const relYNorm = (e.clientY - rect.top) / Math.max(1, rect.height);
    const corner: 'top' | 'bottom' = relYNorm < 0.45 ? 'top' : 'bottom';
    const isEdgeDrag = relXNorm < 0.24 || relXNorm > 0.76;

    // On solo closed covers in spread mode, allow dragging from ANY point on the cover!
    const isSoloFront = isSpread && currentSpread.isCoverFront && currentSpread.rightPage === null;
    const isSoloBack = isSpread && currentSpread.isCoverBack && currentSpread.leftPage === null;
    let forcedDirection: 'next' | 'prev' | null = null;
    if (isSoloFront) forcedDirection = 'next';
    else if (isSoloBack) forcedDirection = 'prev';

    const initialDir: 'next' | 'prev' = forcedDirection ?? (relXNorm < 0.5 ? 'next' : 'prev');
    const meta = resolveFlipMeta(initialDir);

    dragStateRef.current = {
      pointerId: e.pointerId,
      pointerType: e.pointerType,
      startX: e.clientX,
      startY: e.clientY,
      relXNorm,
      moved: false,
      mode: forcedDirection ? (meta.allowed ? 'flip' : 'none') : 'pending',
      direction: initialDir,
      corner,
      isEdgeDrag,
      panStartX: pan.x,
      panStartY: pan.y,
      fromPage: currentPage,
      toPage: meta.toPage,
      fromSpread: meta.fromSpread,
      toSpread: meta.toSpread,
      heavy: meta.heavy,
      startTime: performance.now(),
    };
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (activePointersRef.current.has(e.pointerId)) {
      activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    // Active 2-finger pinch-to-zoom on touch screens
    if (pinchRef.current && activePointersRef.current.size >= 2 && onZoomChange) {
      const pts = Array.from(activePointersRef.current.values());
      const currDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      if (pinchRef.current.startDist > 10) {
        const nextZoom = Math.max(
          1,
          Math.min(2.5, Math.round((pinchRef.current.startZoom * (currDist / pinchRef.current.startDist)) * 100) / 100)
        );
        onZoomChange(nextZoom);
      }
      return;
    }

    const rect = e.currentTarget.getBoundingClientRect();

    // Subtle real-paper corner peel invitation on mouse hover
    if (!dragStateRef.current && !peelRef.current && zoom <= 1 && e.pointerType === 'mouse') {
      const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
      const relY = (e.clientY - rect.top) / Math.max(1, rect.height);
      const corner: 'top' | 'bottom' = relY < 0.45 ? 'top' : 'bottom';
      if (relX < 0.22 && canGoNext) setPeek({ side: 'left', corner });
      else if (relX > 0.78 && canGoPrev) setPeek({ side: 'right', corner });
      else setPeek(null);
    }

    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;

    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    const dist = Math.hypot(dx, dy);

    if (dist > 6 && !drag.moved) {
      drag.moved = true;
      setPeek(null);
      dismissSwipeHint();
      if (singleTapTimerRef.current !== null) {
        window.clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }

      // Lock swipe direction from ACTUAL finger movement on thumb/body drags!
      if (drag.mode === 'pending') {
        let dir: 'next' | 'prev';
        if (Math.abs(dx) >= 4) {
          // Arabic RTL book: dragging finger LEFT->RIGHT (dx > 0) turns forward ('next')
          dir = dx > 0 ? 'next' : 'prev';
        } else {
          dir = drag.relXNorm < 0.5 ? 'next' : 'prev';
        }
        const meta = resolveFlipMeta(dir);
        drag.direction = dir;
        drag.mode = meta.allowed ? 'flip' : 'none';
        drag.toPage = meta.toPage;
        drag.fromSpread = meta.fromSpread;
        drag.toSpread = meta.toSpread;
        drag.heavy = meta.heavy;
      }

      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture failure on touch/embedded iframe contexts
      }
    }

    if (drag.mode === 'pan') {
      const limitX = (pageW * (isSpread ? 2 : 1) * (zoom - 1)) / 2 + 80;
      const limitY = (pageH * (zoom - 1)) / 2 + 60;
      pendingMoveRef.current = {
        type: 'pan',
        x: Math.max(-limitX, Math.min(limitX, drag.panStartX + dx)),
        y: Math.max(-limitY, Math.min(limitY, drag.panStartY + dy)),
      };
      if (moveRafRef.current === null) {
        moveRafRef.current = requestAnimationFrame(() => {
          moveRafRef.current = null;
          const pending = pendingMoveRef.current;
          pendingMoveRef.current = null;
          if (pending?.type === 'pan') {
            setPan({ x: pending.x, y: pending.y });
          }
        });
      }
      return;
    }

    if (drag.mode === 'flip' && drag.moved) {
      let localPt: Pt;
      if (drag.isEdgeDrag || drag.pointerType === 'mouse') {
        localPt = clientToLocalPagePoint(e.clientX, e.clientY, rect, drag.direction);
      } else {
        // Smooth thumb-origin anchor: peel curls cleanly from the edge with zero teleport jump
        const cornerY = drag.corner === 'top' ? 0 : pageH;
        const travel = (drag.direction === 'next' ? dx : -dx) * 1.45;
        const clampedTravel = Math.max(4, Math.min(pageW * 2, travel));
        const yDrift = Math.max(-pageH * 0.45, Math.min(pageH * 0.45, dy * 0.55));
        localPt =
          drag.direction === 'next'
            ? { x: clampedTravel, y: cornerY + yDrift }
            : { x: pageW - clampedTravel, y: cornerY + yDrift };
      }

      pendingMoveRef.current = {
        type: 'peel',
        state: {
          direction: drag.direction,
          corner: drag.corner,
          pointer: localPt,
          fromPage: drag.fromPage,
          toPage: drag.toPage,
          fromSpread: drag.fromSpread,
          toSpread: drag.toSpread,
          isDragging: true,
          heavy: drag.heavy,
        },
      };
      if (moveRafRef.current === null) {
        moveRafRef.current = requestAnimationFrame(() => {
          moveRafRef.current = null;
          const pending = pendingMoveRef.current;
          pendingMoveRef.current = null;
          if (pending?.type === 'peel') {
            peelRef.current = pending.state;
            setPeel(pending.state);
          }
        });
      }
    }
  };

  const handlePointerCancel = (e: ReactPointerEvent<HTMLDivElement>) => {
    activePointersRef.current.delete(e.pointerId);
    if (activePointersRef.current.size < 2) {
      pinchRef.current = null;
    }
    if (activePointersRef.current.size === 0) {
      setIsInteracting(false);
    }
    if (moveRafRef.current !== null) {
      cancelAnimationFrame(moveRafRef.current);
      moveRafRef.current = null;
    }
    pendingMoveRef.current = null;
    const drag = dragStateRef.current;
    if (drag && drag.pointerId === e.pointerId) {
      dragStateRef.current = null;
    }
    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Safe no-op
    }
    // NEVER commit a flip on pointercancel — smoothly roll back flat
    const activePeel = peelRef.current;
    if (activePeel && activePeel.isDragging) {
      animatePeelTo(activePeel, false, 180);
    }
  };

  const handlePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    activePointersRef.current.delete(e.pointerId);
    if (activePointersRef.current.size === 0) {
      setIsInteracting(false);
    }
    if (pinchRef.current) {
      if (activePointersRef.current.size < 2) {
        pinchRef.current = null;
      }
      return;
    }
    if (moveRafRef.current !== null) {
      cancelAnimationFrame(moveRafRef.current);
      moveRafRef.current = null;
    }
    const pending = pendingMoveRef.current;
    pendingMoveRef.current = null;
    if (pending?.type === 'peel') {
      peelRef.current = pending.state;
      setPeel(pending.state);
    } else if (pending?.type === 'pan') {
      setPan({ x: pending.x, y: pending.y });
    }

    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragStateRef.current = null;

    if (drag.mode === 'pan') {
      if (!drag.moved) {
        const now = performance.now();
        if (now - lastCenterTapRef.current < 280) {
          lastCenterTapRef.current = 0;
          if (singleTapTimerRef.current !== null) {
            window.clearTimeout(singleTapTimerRef.current);
            singleTapTimerRef.current = null;
          }
          onToggleZoom();
        } else {
          lastCenterTapRef.current = now;
          if (onToggleChrome) {
            if (singleTapTimerRef.current !== null) {
              window.clearTimeout(singleTapTimerRef.current);
            }
            singleTapTimerRef.current = window.setTimeout(() => {
              singleTapTimerRef.current = null;
              onToggleChrome();
            }, 260);
          }
        }
      }
      return;
    }

    if (!drag.moved) {
      const rect = e.currentTarget.getBoundingClientRect();
      const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
      const relY = (e.clientY - rect.top) / Math.max(1, rect.height);
      const corner: 'top' | 'bottom' = relY < 0.45 ? 'top' : 'bottom';

      const isSoloFrontTap = isSpread && currentSpread.isCoverFront && currentSpread.rightPage === null;
      const isSoloBackTap = isSpread && currentSpread.isCoverBack && currentSpread.leftPage === null;

      // Safe center single-tap chrome toggle + double-tap zoom (outer 24% edges stay instant flip zones)
      if (
        relX >= 0.24 &&
        relX <= 0.76 &&
        !(isSoloFrontTap || isSoloBackTap)
      ) {
        const now = performance.now();
        if (now - lastCenterTapRef.current < 280) {
          lastCenterTapRef.current = 0;
          if (singleTapTimerRef.current !== null) {
            window.clearTimeout(singleTapTimerRef.current);
            singleTapTimerRef.current = null;
          }
          onToggleZoom();
          return;
        }
        lastCenterTapRef.current = now;
        if (onEnterFullscreenWithRails) {
          // MUST run synchronously inside user gesture so Chrome/Android hides the browser bar
          dismissSwipeHint();
          onEnterFullscreenWithRails();
        } else if (onToggleChrome) {
          if (singleTapTimerRef.current !== null) {
            window.clearTimeout(singleTapTimerRef.current);
          }
          singleTapTimerRef.current = window.setTimeout(() => {
            singleTapTimerRef.current = null;
            dismissSwipeHint();
            onToggleChrome();
          }, 260);
        }
        return;
      }

      if (isSoloFrontTap && canGoNext) {
        triggerFlip('next', corner);
      } else if (isSoloBackTap && canGoPrev) {
        triggerFlip('prev', corner);
      } else if (relX < 0.24 && canGoNext) {
        triggerFlip('next', corner);
      } else if (relX > 0.76 && canGoPrev) {
        triggerFlip('prev', corner);
      }
      return;
    }

    const activePeel = peelRef.current;
    if (activePeel && activePeel.isDragging) {
      const geom = computePeelGeometry(
        pageW,
        pageH,
        activePeel.direction,
        activePeel.corner,
        activePeel.pointer
      );
      const elapsedMs = Math.max(1, performance.now() - drag.startTime);
      const dx = e.clientX - drag.startX;
      const velocityPxPerMs = (activePeel.direction === 'next' ? dx : -dx) / elapsedMs;
      const isTouch = drag.pointerType === 'touch';
      const shouldFinish =
        (geom?.progress ?? 0) >= (isTouch ? 0.18 : 0.24) ||
        velocityPxPerMs > (isTouch ? 0.32 : 0.45);

      if (shouldFinish) {
        if (isTouch && typeof navigator.vibrate === 'function') {
          try {
            navigator.vibrate(8);
          } catch {
            // Ignore blocked vibration
          }
        }
        onFlipSound(activePeel.direction, activePeel.heavy);
        animatePeelTo(activePeel, true);
      } else {
        animatePeelTo(activePeel, false);
      }
    }
  };

  // Real physical page stack thickness shifts as the reader turns through the book
  const readRatio = (currentPage - 1) / Math.max(1, totalPages - 1);
  const rightStackPx = Math.round(readRatio * 8);
  const leftStackPx = Math.round((1 - readRatio) * 8);

  /**
   * Render landscape two-page spread — STRICTLY locked to dir="ltr":
   *   - LEFT slot  = leftPage  (odd/higher PDF page)
   *   - RIGHT slot = rightPage (even/lower PDF page)
   *   Arabic reading order: Right → Left.
   */
  const renderSpreadMode = () => {
    const active = peel;
    const isSoloFrontState = (s: SpreadState) => s.isCoverFront && s.rightPage === null;
    const isSoloBackState = (s: SpreadState) => s.isCoverBack && s.leftPage === null;

    const isFrontClosed = !active && isSoloFrontState(currentSpread);
    const isBackClosed = !active && isSoloBackState(currentSpread);

    const fromSpreadState = active ? getSpreadStateForBook(active.fromSpread, totalPages) : currentSpread;
    const toSpreadState = active ? getSpreadStateForBook(active.toSpread, totalPages) : currentSpread;
    const fromIsSoloFront = isSoloFrontState(fromSpreadState);
    const fromIsSoloBack = isSoloBackState(fromSpreadState);
    const toIsSoloFront = isSoloFrontState(toSpreadState);
    const toIsSoloBack = isSoloBackState(toSpreadState);

    let baseRightPage = currentSpread.rightPage;
    let baseLeftPage = currentSpread.leftPage;
    let turningFront: number | null = null;
    let turningBack: number | null = null;

    if (active) {
      if (active.direction === 'next') {
        baseRightPage = fromIsSoloFront ? null : fromSpreadState.rightPage;
        baseLeftPage = toIsSoloBack ? null : toSpreadState.leftPage;
        turningFront = fromIsSoloFront ? 1 : fromSpreadState.leftPage;
        turningBack = toIsSoloBack ? totalPages : toSpreadState.rightPage;
      } else {
        baseRightPage = toIsSoloFront ? null : toSpreadState.rightPage;
        baseLeftPage = fromIsSoloBack ? null : fromSpreadState.leftPage;
        turningFront = fromIsSoloBack ? totalPages : fromSpreadState.rightPage;
        turningBack = toIsSoloFront ? 1 : toSpreadState.leftPage;
      }
    }

    const activeGeom = active
      ? computePeelGeometry(pageW, pageH, active.direction, active.corner, active.pointer)
      : null;

    // Gentle hover corner-peek when idle (works seamlessly on covers and inner spreads)
    const canPeekLeft = isFrontClosed ? true : !isBackClosed && canGoNext;
    const canPeekRight = isBackClosed ? true : !isFrontClosed && canGoPrev;
    const activePeek =
      !active &&
      peek &&
      ((peek.side === 'left' && canPeekLeft) || (peek.side === 'right' && canPeekRight))
        ? peek
        : null;

    const peekGeom = activePeek
      ? computePeelGeometry(
          pageW,
          pageH,
          activePeek.side === 'left' ? 'next' : 'prev',
          activePeek.corner,
          activePeek.side === 'left'
            ? { x: Math.min(54, pageW * 0.16), y: activePeek.corner === 'top' ? 32 : pageH - 32 }
            : {
                x: pageW - Math.min(54, pageW * 0.16),
                y: activePeek.corner === 'top' ? 32 : pageH - 32,
              }
        )
      : null;

    const foldGeom = activeGeom ?? peekGeom;
    const foldDirection: 'next' | 'prev' = active
      ? active.direction
      : activePeek?.side === 'left'
      ? 'next'
      : 'prev';
    const foldFront = active
      ? turningFront
      : isFrontClosed
      ? 1
      : isBackClosed
      ? totalPages
      : foldDirection === 'next'
      ? currentSpread.leftPage
      : currentSpread.rightPage;
    const foldBack = active
      ? turningBack
      : isFrontClosed
      ? totalPages >= 2 ? 2 : null
      : isBackClosed
      ? Math.max(1, totalPages - 1)
      : foldDirection === 'next'
      ? getSpreadStateForBook(Math.min(totalSpreads - 1, currentSpreadIndex + 1), totalPages).rightPage
      : getSpreadStateForBook(Math.max(0, currentSpreadIndex - 1), totalPages).leftPage;

    const effectiveLeftBase = isFrontClosed
      ? peekGeom
        ? totalPages >= 3 ? 3 : 1
        : 1
      : !active && peekGeom && activePeek?.side === 'left'
      ? getSpreadStateForBook(Math.min(totalSpreads - 1, currentSpreadIndex + 1), totalPages).leftPage
      : baseLeftPage;
    const effectiveRightBase = isBackClosed
      ? peekGeom
        ? Math.max(1, totalPages - 2)
        : totalPages
      : !active && peekGeom && activePeek?.side === 'right'
      ? getSpreadStateForBook(Math.max(0, currentSpreadIndex - 1), totalPages).rightPage
      : baseRightPage;

    // Determine which physical slots actually contain paper (no blank ghost side box on solo covers!)
    const showLeftSlot = !(
      isBackClosed ||
      (active && active.direction === 'next' && toIsSoloBack) ||
      (active && active.direction === 'prev' && fromIsSoloBack)
    );
    const showRightSlot = !(
      isFrontClosed ||
      (active && active.direction === 'next' && fromIsSoloFront) ||
      (active && active.direction === 'prev' && toIsSoloFront)
    );

    // Seamless continuous horizontal glide between closed cover (centered) and open 2-page spread
    const p = activeGeom?.progress ?? 0;
    let coverShiftX = 0;
    if (isFrontClosed) {
      coverShiftX = pageW / 2;
    } else if (isBackClosed) {
      coverShiftX = -pageW / 2;
    } else if (active) {
      if (active.direction === 'next' && fromIsSoloFront) {
        coverShiftX = (1 - p) * (pageW / 2);
      } else if (active.direction === 'prev' && toIsSoloFront) {
        coverShiftX = p * (pageW / 2);
      } else if (active.direction === 'prev' && fromIsSoloBack) {
        coverShiftX = -(1 - p) * (pageW / 2);
      } else if (active.direction === 'next' && toIsSoloBack) {
        coverShiftX = -p * (pageW / 2);
      }
    }

    return (
      <div
        dir="ltr"
        className="relative"
        style={{
          width: `${pageW * 2}px`,
          height: `${pageH}px`,
          transform: `translate3d(${coverShiftX.toFixed(2)}px, 0, 0)`,
          willChange: active ? 'transform' : 'auto',
        }}
      >
        <div
          dir="ltr"
          className="relative flex"
          style={{ width: `${pageW * 2}px`, height: `${pageH}px` }}
        >
          {/* Physical paper-thickness stacks */}
          {showLeftSlot && (isFrontClosed || leftStackPx > 0) && (
            <div
              className="paper-stack-left pointer-events-none absolute rounded-l-[2px] opacity-85 transition-all duration-300"
              style={{
                top: isFrontClosed ? '3px' : '1px',
                bottom: isFrontClosed ? '3px' : '1px',
                left: `-${isFrontClosed ? 5 : Math.max(2, leftStackPx)}px`,
                width: `${isFrontClosed ? 5 : Math.max(2, leftStackPx)}px`,
              }}
            />
          )}
          {showRightSlot && (isBackClosed || rightStackPx > 0) && (
            <div
              className="paper-stack-right pointer-events-none absolute rounded-r-[2px] opacity-85 transition-all duration-300"
              style={{
                top: isBackClosed ? '3px' : '1px',
                bottom: isBackClosed ? '3px' : '1px',
                right: `-${isBackClosed ? 5 : Math.max(2, rightStackPx)}px`,
                width: `${isBackClosed ? 5 : Math.max(2, rightStackPx)}px`,
              }}
            />
          )}

          {/* LEFT PAGE SLOT (closed front cover OR odd/higher page in Arabic spread) */}
          <div
            className={`relative overflow-hidden ${
              showLeftSlot
                ? `book-volume-shadow bg-[#fbfaf7] ring-1 ring-black/10 dark:ring-white/15 ${
                    isFrontClosed ? 'rounded-[3px]' : 'rounded-l-[3px]'
                  }`
                : 'pointer-events-none bg-transparent'
            }`}
            style={{ width: `${pageW}px`, height: `${pageH}px` }}
          >
            {showLeftSlot && (
              <>
                <PageImage
                  bookId={activeBookId}
                  pageNumber={effectiveLeftBase}
                  resolveImageUrl={resolveImageUrl}
                  resolveThumbUrl={resolveThumbUrl}
                  pdfUrl={activeBook?.pdfStoragePath || activeBook?.pdfDownloadUrl}
                  onAccessDenied={onAccessDenied}
                  alt={
                    effectiveLeftBase === 1
                      ? `غلاف كتاب ${activeBookTitle}`
                      : effectiveLeftBase
                      ? `صفحة ${effectiveLeftBase} من كتاب ${activeBookTitle}`
                      : 'صفحة فارغة'
                  }
                />
                {effectiveLeftBase &&
                  bookmarkedPages.has(effectiveLeftBase) &&
                  !active &&
                  !(isFrontClosed && peekGeom) && <BookmarkRibbon side="left" />}
                {!isFrontClosed && (
                  <div className="page-arch-sheen-left pointer-events-none absolute inset-0" />
                )}
                <StaticPageSheen
                  isCover={effectiveLeftBase === 1 || effectiveLeftBase === totalPages}
                />
                <div
                  className={`spine-fade-from-right pointer-events-none absolute inset-y-0 right-0 ${
                    isFrontClosed ? 'w-9 opacity-55' : 'w-14'
                  }`}
                />
              </>
            )}
          </div>

          {/* RIGHT PAGE SLOT (closed back cover OR even/lower page in Arabic spread) */}
          <div
            className={`relative overflow-hidden ${
              showRightSlot
                ? `book-volume-shadow bg-[#fbfaf7] ring-1 ring-black/10 dark:ring-white/15 ${
                    isBackClosed ? 'rounded-[3px]' : 'rounded-r-[3px]'
                  }`
                : 'pointer-events-none bg-transparent'
            }`}
            style={{ width: `${pageW}px`, height: `${pageH}px` }}
          >
            {showRightSlot && (
              <>
                <PageImage
                  bookId={activeBookId}
                  pageNumber={effectiveRightBase}
                  resolveImageUrl={resolveImageUrl}
                  resolveThumbUrl={resolveThumbUrl}
                  pdfUrl={activeBook?.pdfStoragePath || activeBook?.pdfDownloadUrl}
                  onAccessDenied={onAccessDenied}
                  alt={
                    effectiveRightBase === totalPages
                      ? `الغلاف الخلفي لكتاب ${activeBookTitle}`
                      : effectiveRightBase
                      ? `صفحة ${effectiveRightBase} من كتاب ${activeBookTitle}`
                      : 'صفحة فارغة'
                  }
                />
                {effectiveRightBase &&
                  bookmarkedPages.has(effectiveRightBase) &&
                  !active &&
                  !(isBackClosed && peekGeom) && <BookmarkRibbon side="right" />}
                {!isBackClosed && (
                  <div className="page-arch-sheen-right pointer-events-none absolute inset-0" />
                )}
                <StaticPageSheen
                  isCover={effectiveRightBase === 1 || effectiveRightBase === totalPages}
                />
                <div
                  className={`spine-fade-from-left pointer-events-none absolute inset-y-0 left-0 ${
                    isBackClosed ? 'w-9 opacity-55' : 'w-14'
                  }`}
                />
              </>
            )}
          </div>

          {/* Center binding stitched crease (only when both pages are open) */}
          {showLeftSlot && showRightSlot && (
            <div className="pointer-events-none absolute inset-y-0 left-1/2 z-10 w-[3px] -translate-x-1/2 bg-gradient-to-r from-black/30 via-black/10 to-black/30" />
          )}

          {/* Exact Mathematical Diagonal Corner-Peel Folded Leaf */}
          {foldGeom && (
            <FoldedLeafOverlay
              bookId={activeBookId}
              W={pageW}
              H={pageH}
              offsetX={foldDirection === 'next' ? 0 : pageW}
              frontPage={foldFront}
              backPage={foldBack}
              resolveImageUrl={resolveImageUrl}
              resolveThumbUrl={resolveThumbUrl}
              pdfUrl={activeBook?.pdfStoragePath || activeBook?.pdfDownloadUrl}
              geom={foldGeom}
              onAccessDenied={onAccessDenied}
            />
          )}
        </div>
      </div>
    );
  };

  /**
   * Portrait single-page mode with the EXACT same realistic corner-peel engine!
   */
  const renderSingleMode = () => {
    const active = peel;

    const underneathPage = active
      ? active.toPage
      : peek?.side === 'left' && currentPage < totalPages
      ? currentPage + 1
      : peek?.side === 'right' && currentPage > 1
      ? currentPage - 1
      : currentPage;

    const frontLeafPage = active
      ? active.fromPage
      : (peek?.side === 'left' && currentPage < totalPages) ||
        (peek?.side === 'right' && currentPage > 1)
      ? currentPage
      : null;

    // Respect exact RTL peel direction: 'next' curls left->right, 'prev' (including back cover) curls right->left
    const activeGeom = active
      ? computePeelGeometry(pageW, pageH, active.direction, active.corner, active.pointer)
      : null;

    const peekGeom =
      !active && peek?.side === 'left' && currentPage < totalPages
        ? computePeelGeometry(pageW, pageH, 'next', peek.corner, {
            x: Math.min(48, pageW * 0.16),
            y: peek.corner === 'top' ? 28 : pageH - 28,
          })
        : !active && peek?.side === 'right' && currentPage > 1
        ? computePeelGeometry(pageW, pageH, 'prev', peek.corner, {
            x: pageW - Math.min(48, pageW * 0.16),
            y: peek.corner === 'top' ? 28 : pageH - 28,
          })
        : null;

    const foldGeom = activeGeom ?? peekGeom;
    const isCoverSingle = underneathPage === 1 || underneathPage === totalPages;

    return (
      <div
        dir="ltr"
        className="book-volume-shadow relative rounded-[3px] bg-[#fbfaf7] ring-1 ring-black/10 dark:ring-white/15"
        style={{ width: `${pageW}px`, height: `${pageH}px` }}
      >
        {currentPage < totalPages && (
          <div className="paper-stack-left pointer-events-none absolute inset-y-[2px] -left-[4px] w-[4px] rounded-l-[2px] opacity-80" />
        )}
        {currentPage > 1 && (
          <div className="paper-stack-right pointer-events-none absolute inset-y-[2px] -right-[4px] w-[4px] rounded-r-[2px] opacity-80" />
        )}

        {/* Base underneath page */}
        <div className="relative h-full w-full overflow-hidden rounded-[3px]">
          <PageImage
            bookId={activeBookId}
            pageNumber={underneathPage}
            resolveImageUrl={resolveImageUrl}
            resolveThumbUrl={resolveThumbUrl}
            pdfUrl={activeBook?.pdfStoragePath || activeBook?.pdfDownloadUrl}
            onAccessDenied={onAccessDenied}
            alt={`صفحة ${underneathPage} من كتاب ${activeBookTitle}`}
          />
          {bookmarkedPages.has(underneathPage) && !active && <BookmarkRibbon side="left" />}
          <StaticPageSheen isCover={isCoverSingle} />
          <div className="single-page-binding-edge pointer-events-none absolute inset-y-0 right-0 w-5" />
        </div>

        {/* Folded corner / peeling leaf */}
        {foldGeom && frontLeafPage && (
          <FoldedLeafOverlay
            bookId={activeBookId}
            W={pageW}
            H={pageH}
            offsetX={0}
            frontPage={frontLeafPage}
            backPage={null}
            resolveImageUrl={resolveImageUrl}
            resolveThumbUrl={resolveThumbUrl}
            pdfUrl={activeBook?.pdfStoragePath || activeBook?.pdfDownloadUrl}
            geom={foldGeom}
            translucentSingleBack={true}
            onAccessDenied={onAccessDenied}
          />
        )}
      </div>
    );
  };

  const arrowsVisible = !isFullscreen || showChrome;

  return (
    <div
      ref={stageRef}
      dir="ltr"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          if (onEnterFullscreenWithRails) {
            dismissSwipeHint();
            onEnterFullscreenWithRails();
          } else if (onToggleChrome) {
            dismissSwipeHint();
            onToggleChrome();
          }
        }
      }}
      data-protected-media="true"
      className="reading-stage relative flex h-full min-h-0 w-full flex-1 items-center justify-center overflow-hidden select-none"
    >
      {/* Floating desk side arrow: Previous (RIGHT side in Arabic RTL) */}
      {!hideSideArrows && (
        <button
          type="button"
          onClick={() => triggerFlip('prev', 'bottom')}
          disabled={!canGoPrev}
          aria-label="الصفحة السابقة"
          title="الصفحة السابقة (سهم يمين)"
          className={`glass-dock absolute right-3 z-30 hidden h-12 w-12 items-center justify-center rounded-full text-[var(--ink)] transition-all duration-200 hover:scale-105 hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:pointer-events-none disabled:opacity-0 md:flex lg:right-6 focus-visible:outline-2 focus-visible:outline-[var(--accent)] ${
            arrowsVisible ? 'opacity-100' : 'pointer-events-none opacity-0'
          }`}
        >
          <ChevronRight className="h-5 w-5" strokeWidth={2} />
        </button>
      )}

      {/* Book Corner-Peel Interactive Stage (touch-action: none prevents browser swipe hijacking) */}
      <div
        dir="ltr"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onPointerLeave={(e) => {
          setPeek(null);
          if (e.pointerType === 'mouse' && activePointersRef.current.has(e.pointerId)) {
            handlePointerCancel(e);
          }
        }}
        className={`flex items-center justify-center ${
          zoom > 1 ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
        }`}
        style={{
          touchAction: 'none',
          transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
          transition: isInteracting ? 'none' : 'transform 200ms cubic-bezier(0.16, 1, 0.3, 1)',
          willChange: isInteracting || zoom > 1 ? 'transform' : 'auto',
        }}
      >
        {isSpread ? renderSpreadMode() : renderSingleMode()}
      </div>

      {/* Floating desk side arrow: Next (LEFT side in Arabic RTL) */}
      {!hideSideArrows && (
        <button
          type="button"
          onClick={() => triggerFlip('next', 'bottom')}
          disabled={!canGoNext}
          aria-label="الصفحة التالية"
          title="الصفحة التالية (سهم يسار)"
          className={`glass-dock absolute left-3 z-30 hidden h-12 w-12 items-center justify-center rounded-full text-[var(--ink)] transition-all duration-200 hover:scale-105 hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:pointer-events-none disabled:opacity-0 md:flex lg:left-6 focus-visible:outline-2 focus-visible:outline-[var(--accent)] ${
            arrowsVisible ? 'opacity-100' : 'pointer-events-none opacity-0'
          }`}
        >
          <ChevronLeft className="h-5 w-5" strokeWidth={2} />
        </button>
      )}

      {/* One-time gentle RTL flip hint for first-time readers (dismissed permanently after first interaction) */}
      <AnimatePresence>
        {showSwipeHint && !isFullscreen && (
          <motion.button
            key="swipe-hint"
            type="button"
            dir="rtl"
            onClick={dismissSwipeHint}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={{ delay: 0.9, duration: 0.3 }}
            aria-label="إخفاء تلميح التقليب"
            className="glass-dock pointer-events-auto absolute bottom-3 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full px-3.5 py-1.5 text-[11px] font-medium text-[var(--ink)] shadow-lg sm:bottom-5 sm:text-xs"
          >
            <motion.span
              animate={{ x: [-3, 4, -3] }}
              transition={{ repeat: Infinity, duration: 1.8, ease: 'easeInOut' }}
              className="flex items-center text-[var(--accent)]"
            >
              <MoveRight className="h-3.5 w-3.5" strokeWidth={2.2} />
            </motion.span>
            <span>اسحب من اليسار لليمين للتقليب</span>
          </motion.button>
        )}
      </AnimatePresence>
      {/* Optional ultra-light copyright preservation / traceable anti-leak watermark mirroring site logo & brand name */}
      {showWatermark && (() => {
        const trimmedExtra = (watermarkText || '')
          .replace(/^مكتبة الأثر\s*[·•-]\s*/u, '')
          .trim();
        return (
          <>
            <div
              aria-hidden="true"
              dir="rtl"
              className="pointer-events-none absolute inset-0 z-20 grid select-none grid-cols-2 place-items-center gap-x-6 gap-y-10 overflow-hidden p-4 opacity-[0.075] sm:grid-cols-3 sm:gap-x-10 sm:gap-y-14"
            >
              {Array.from({ length: 6 }).map((_, i) => (
                <div
                  key={i}
                  className="flex -rotate-24 flex-col items-center justify-center gap-1 whitespace-nowrap text-center"
                >
                  <div className="flex items-center gap-1.5 sm:gap-2">
                    <PublisherCrest className="h-6 w-6 sm:h-8 sm:w-8" />
                    <span className="font-display text-xs font-bold tracking-wide text-[var(--ink)] sm:text-sm">
                      {LIBRARY_BRAND.title}
                    </span>
                  </div>
                  {trimmedExtra && (
                    <span
                      dir="auto"
                      className="max-w-[180px] truncate font-mono text-[10px] font-medium tracking-wider text-[var(--ink)] sm:max-w-[240px] sm:text-[11px]"
                    >
                      {trimmedExtra}
                    </span>
                  )}
                </div>
              ))}
            </div>
            <div
              aria-hidden="true"
              dir="rtl"
              className="pointer-events-none absolute inset-x-0 bottom-2 z-20 flex select-none justify-center px-3"
            >
              <span className="inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-[10px] font-medium tracking-wide text-[var(--ink)] opacity-30">
                <PublisherCrest className="h-3.5 w-3.5" />
                <span>{LIBRARY_BRAND.title} · نسخة رقمية محفوظة الحقوق</span>
              </span>
            </div>
          </>
        );
      })()}
    </div>
  );
}
