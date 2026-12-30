import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { hasPdfMagicHeader } from './pdfValidation';
import {
  encodeCanvasAdaptiveWebp,
  isTextOrGrayscaleCanvas,
} from './mediaCompression';

let pdfjsModulePromise: Promise<typeof import('pdfjs-dist')> | null = null;

async function getPdfJs() {
  if (!pdfjsModulePromise) {
    pdfjsModulePromise = import('pdfjs-dist').then((mod) => {
      if (mod.GlobalWorkerOptions.workerSrc !== pdfWorkerUrl) {
        mod.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
      }
      return mod;
    });
  }
  return pdfjsModulePromise;
}

/**
 * Reads the first 1024 bytes of a File and verifies the `%PDF-` signature.
 */
export async function verifyFileIsRealPdf(file: File): Promise<boolean> {
  const slice = file.slice(0, 1024);
  const buffer = await slice.arrayBuffer();
  return hasPdfMagicHeader(new Uint8Array(buffer));
}

export interface InspectedPdfResult {
  pageCount: number;
  doc: PDFDocumentProxy;
  title: string;
  author: string;
}

/**
 * Validates and opens a local PDF File in memory to inspect its page count and metadata.
 * Caller should call `doc.destroy()` when finished if not keeping it open.
 */
const loadingTasks = new WeakMap<PDFDocumentProxy, PDFDocumentLoadingTask>();

export async function destroyPdfDocument(doc: PDFDocumentProxy | null | undefined): Promise<void> {
  if (!doc) return;
  try {
    doc.cleanup();
  } catch {
    // ignore cleanup errors
  }
  const task = loadingTasks.get(doc);
  loadingTasks.delete(doc);
  if (task) {
    try {
      await task.destroy();
    } catch {
      // ignore destroy errors
    }
  }
}

export async function inspectPdfFile(file: File): Promise<InspectedPdfResult> {
  const isReal = await verifyFileIsRealPdf(file);
  if (!isReal) {
    throw new Error('محتوى الملف لا يبدأ بترويسة PDF صالحة (%PDF-). تأكد أن الملف PDF حقيقي وغير تالف.');
  }
  const pdfjs = await getPdfJs();
  const data = new Uint8Array(await file.arrayBuffer());
  const loadingTask = pdfjs.getDocument({
    data,
    useSystemFonts: true,
  });
  let doc: PDFDocumentProxy;
  try {
    doc = await loadingTask.promise;
    loadingTasks.set(doc, loadingTask);
  } catch (err) {
    const name = String((err as { name?: string } | null)?.name || '');
    if (name === 'PasswordException') {
      throw new Error('ملف PDF محمي بكلمة مرور ولا يمكن معالجته أو عرضه تلقائياً. يرجى رفع نسخة غير محمية.');
    }
    throw new Error('تعذر قراءة ملف PDF. قد يكون الملف تالفاً أو غير قياسي.');
  }

  let title = '';
  let author = '';
  try {
    const meta = await doc.getMetadata();
    const info = meta.info as Record<string, unknown> | null;
    if (info && typeof info.Title === 'string') title = info.Title.trim();
    if (info && typeof info.Author === 'string') author = info.Author.trim();
  } catch {
    // Metadata extraction is optional
  }

  return {
    pageCount: Math.max(0, doc.numPages),
    doc,
    title,
    author,
  };
}

// Bounded LRU cache of opened remote PDF documents for smooth reader flipping
const MAX_CACHED_DOCS = 3;
const docCache = new Map<string, PDFDocumentProxy>();
const inFlightLoads = new Map<string, Promise<PDFDocumentProxy>>();
let docCacheEpoch = 0;

/**
 * Destroys cached remote PDF documents and clears in-memory handles.
 * Bumps an epoch counter so any in-flight load started before clearing destroys itself instead of re-populating the cache.
 */
export function clearPdfDocCache(urlMatcher?: (url: string) => boolean): void {
  docCacheEpoch += 1;
  for (const [key, doc] of Array.from(docCache.entries())) {
    if (!urlMatcher || urlMatcher(key)) {
      docCache.delete(key);
      void destroyPdfDocument(doc);
    }
  }
  if (!urlMatcher) {
    inFlightLoads.clear();
  } else {
    for (const key of Array.from(inFlightLoads.keys())) {
      if (urlMatcher(key)) {
        inFlightLoads.delete(key);
      }
    }
  }
}

export async function openPdfFromUrl(url: string): Promise<PDFDocumentProxy> {
  const cleanUrl = (url || '').trim();
  if (!cleanUrl) throw new Error('رابط ملف PDF فارغ.');

  const cached = docCache.get(cleanUrl);
  if (cached) {
    docCache.delete(cleanUrl);
    docCache.set(cleanUrl, cached);
    return cached;
  }

  const pending = inFlightLoads.get(cleanUrl);
  if (pending) return pending;

  const startEpoch = docCacheEpoch;
  const loadPromise = (async () => {
    const pdfjs = await getPdfJs();
    const task = pdfjs.getDocument({
      url: cleanUrl,
      useSystemFonts: true,
      disableAutoFetch: false,
      disableStream: false,
    });
    const doc = await task.promise;
    loadingTasks.set(doc, task);
    if (docCacheEpoch !== startEpoch) {
      void destroyPdfDocument(doc);
      throw new Error('تم إلغاء تحميل مستند PDF لتغيّر صلاحية الوصول.');
    }
    if (docCache.size >= MAX_CACHED_DOCS) {
      const oldestKey = docCache.keys().next().value;
      if (oldestKey) {
        const oldestDoc = docCache.get(oldestKey);
        docCache.delete(oldestKey);
        void destroyPdfDocument(oldestDoc);
      }
    }
    docCache.set(cleanUrl, doc);
    return doc;
  })();

  inFlightLoads.set(cleanUrl, loadPromise);
  try {
    return await loadPromise;
  } finally {
    if (inFlightLoads.get(cleanUrl) === loadPromise) {
      inFlightLoads.delete(cleanUrl);
    }
  }
}

async function canvasToImageBlob(
  canvas: HTMLCanvasElement,
  quality: number
): Promise<{ blob: Blob; contentType: string; ext: 'webp' | 'jpg'; width: number; height: number }> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (b) resolve(b);
        else {
          canvas.toBlob(
            (fb) => (fb ? resolve(fb) : reject(new Error('تعذر تحويل الصفحة إلى صورة.'))),
            'image/jpeg',
            quality
          );
        }
      },
      'image/webp',
      quality
    );
  });
  const isWebp = blob.type === 'image/webp';
  return {
    blob,
    contentType: isWebp ? 'image/webp' : 'image/jpeg',
    ext: isWebp ? 'webp' : 'jpg',
    width: canvas.width,
    height: canvas.height,
  };
}

export interface RenderedPdfPageImage {
  blob: Blob;
  contentType: string;
  ext: 'webp' | 'jpg';
  width: number;
  height: number;
  isTextLike?: boolean;
}

/**
 * Renders a single PDF page ONCE onto a canvas and optionally downsamples it to a thumbnail
 * directly on canvas (avoids re-parsing & re-rasterizing the PDF page a second time).
 * Encodes main and thumbnail blobs in parallel using adaptive text/color WebP compression
 * and immediately releases canvas memory.
 */
export async function renderPdfPageWithThumb(
  doc: PDFDocumentProxy,
  pageNumber: number,
  options: {
    maxWidth?: number;
    quality?: number;
    includeThumb?: boolean;
    thumbMaxWidth?: number;
    thumbQuality?: number;
    adaptive?: boolean;
  } = {}
): Promise<{ main: RenderedPdfPageImage; thumb: RenderedPdfPageImage | null }> {
  const safePage = Math.max(1, Math.min(doc.numPages, Math.floor(pageNumber)));
  const page = await doc.getPage(safePage);
  const maxWidth = options.maxWidth ?? 1280;
  const quality = options.quality ?? 0.78;
  const includeThumb = options.includeThumb === true;
  const thumbMaxWidth = options.thumbMaxWidth ?? 320;
  const thumbQuality = options.thumbQuality ?? 0.66;
  const useAdaptive = options.adaptive !== false;

  const baseViewport = page.getViewport({ scale: 1 });
  const scale = Math.max(0.2, Math.min(2.5, maxWidth / Math.max(1, baseViewport.width)));
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) {
    page.cleanup();
    throw new Error('تعذر تهيئة سياق الرسم لتحويل صفحة PDF.');
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  let thumbCanvas: HTMLCanvasElement | null = null;
  try {
    await page.render({ canvasContext: ctx, canvas, viewport }).promise;

    if (includeThumb) {
      const thumbScale = canvas.width > thumbMaxWidth ? thumbMaxWidth / canvas.width : 1;
      thumbCanvas = document.createElement('canvas');
      thumbCanvas.width = Math.max(1, Math.round(canvas.width * thumbScale));
      thumbCanvas.height = Math.max(1, Math.round(canvas.height * thumbScale));
      const tCtx = thumbCanvas.getContext('2d', { alpha: false });
      if (tCtx) {
        tCtx.imageSmoothingEnabled = true;
        tCtx.imageSmoothingQuality = 'high';
        tCtx.fillStyle = '#ffffff';
        tCtx.fillRect(0, 0, thumbCanvas.width, thumbCanvas.height);
        tCtx.drawImage(canvas, 0, 0, thumbCanvas.width, thumbCanvas.height);
      } else {
        thumbCanvas.width = 0;
        thumbCanvas.height = 0;
        thumbCanvas = null;
      }
    }

    const encodeMain = async (): Promise<RenderedPdfPageImage> => {
      if (!useAdaptive) {
        return canvasToImageBlob(canvas, quality);
      }
      const isTextLike = isTextOrGrayscaleCanvas(canvas);
      const encoded = await encodeCanvasAdaptiveWebp(canvas, {
        initialQuality: isTextLike ? 0.72 : quality,
        minQuality: isTextLike ? 0.58 : 0.62,
        targetBytes: isTextLike ? 260 * 1024 : 420 * 1024,
        maxIterations: 4,
        preferredMime: 'image/webp',
      });
      return {
        blob: encoded.blob,
        contentType: encoded.contentType,
        ext: encoded.ext === 'jpg' ? 'jpg' : 'webp',
        width: canvas.width,
        height: canvas.height,
        isTextLike,
      };
    };

    const encodeThumb = async (): Promise<RenderedPdfPageImage | null> => {
      if (!thumbCanvas) return null;
      if (!useAdaptive) {
        return canvasToImageBlob(thumbCanvas, thumbQuality).catch(() => null);
      }
      try {
        const encoded = await encodeCanvasAdaptiveWebp(thumbCanvas, {
          initialQuality: thumbQuality,
          minQuality: 0.54,
          targetBytes: 35 * 1024,
          maxIterations: 3,
          preferredMime: 'image/webp',
        });
        return {
          blob: encoded.blob,
          contentType: encoded.contentType,
          ext: encoded.ext === 'jpg' ? 'jpg' : 'webp',
          width: thumbCanvas.width,
          height: thumbCanvas.height,
        };
      } catch {
        return null;
      }
    };

    const [main, thumb] = await Promise.all([encodeMain(), encodeThumb()]);
    return { main, thumb };
  } finally {
    page.cleanup();
    canvas.width = 0;
    canvas.height = 0;
    if (thumbCanvas) {
      thumbCanvas.width = 0;
      thumbCanvas.height = 0;
    }
  }
}

/**
 * Renders a single PDF page to a WebP (or JPEG fallback) Blob in the browser.
 * Frees canvas memory immediately after encoding.
 */
export async function renderPdfPageToBlob(
  doc: PDFDocumentProxy,
  pageNumber: number,
  options: { maxWidth?: number; quality?: number } = {}
): Promise<RenderedPdfPageImage> {
  const { main } = await renderPdfPageWithThumb(doc, pageNumber, {
    ...options,
    includeThumb: false,
  });
  return main;
}

/**
 * Renders a single PDF page onto an existing HTML canvas with cancellation support.
 */
export function renderPdfPageToCanvas(
  doc: PDFDocumentProxy,
  pageNumber: number,
  canvas: HTMLCanvasElement,
  targetWidth: number = 1000
): { promise: Promise<void>; cancel: () => void } {
  let cancelled = false;
  let activeTask: RenderTask | null = null;

  const promise = (async () => {
    const safePage = Math.max(1, Math.min(doc.numPages, Math.floor(pageNumber)));
    const page = await doc.getPage(safePage);
    if (cancelled) {
      page.cleanup();
      return;
    }

    const baseViewport = page.getViewport({ scale: 1 });
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const scale = Math.max(0.25, Math.min(3, (targetWidth * dpr) / Math.max(1, baseViewport.width)));
    const viewport = page.getViewport({ scale });

    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) {
      page.cleanup();
      throw new Error('Canvas context unavailable');
    }
    ctx.fillStyle = '#fbfaf7';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    activeTask = page.render({ canvasContext: ctx, canvas, viewport });
    try {
      await activeTask.promise;
    } catch (err) {
      const name = String((err as { name?: string } | null)?.name || '');
      if (name === 'RenderingCancelledException' || cancelled) {
        return;
      }
      throw err;
    } finally {
      page.cleanup();
    }
  })();

  return {
    promise,
    cancel: () => {
      cancelled = true;
      try {
        activeTask?.cancel();
      } catch {
        // ignore cancellation errors
      }
    },
  };
}
