import type { PDFRawStream as PDFRawStreamType } from 'pdf-lib';

/**
 * Client-side automatic image & PDF compression engine.
 * Runs 100% inside the browser (zero external APIs, zero server cost).
 *
 * Design guarantees:
 * - Never inflates files: if compressed output is not meaningfully smaller
 *   (< 95% of original) and already within max dimensions, keeps the original.
 * - Preserves Arabic text legibility, barcode sharpness, and PDF vector text.
 * - Strictly fail-safe on PDFs: skips encrypted/signed PDFs, verifies `%PDF-`
 *   magic header and page count match, falls back to the original on any error.
 */

export type ImageCompressionPresetId =
  | 'cover'
  | 'cover-thumb'
  | 'page'
  | 'page-thumb'
  | 'author'
  | 'barcode';

export interface ImagePresetConfig {
  id: ImageCompressionPresetId;
  maxWidth: number;
  maxHeight: number;
  initialQuality: number;
  minQuality: number;
  targetBytes: number;
  adaptiveText?: boolean;
  textInitialQuality?: number;
  textMinQuality?: number;
  textTargetBytes?: number;
  maxIterations: number;
  /** Fill transparent backgrounds with solid white before lossy encoding. */
  flattenWhiteBackground: boolean;
  /** Minimum fractional savings required to replace original (e.g. 0.05 = 5%). */
  minSavingsRatio: number;
  /** If true, always encode to target format (used for generated thumbnails). */
  alwaysEncode?: boolean;
}

export const IMAGE_COMPRESSION_PRESETS: Record<ImageCompressionPresetId, ImagePresetConfig> = {
  cover: {
    id: 'cover',
    maxWidth: 1200,
    maxHeight: 1800,
    initialQuality: 0.8,
    minQuality: 0.66,
    targetBytes: 320 * 1024,
    maxIterations: 4,
    flattenWhiteBackground: true,
    minSavingsRatio: 0.05,
  },
  'cover-thumb': {
    id: 'cover-thumb',
    maxWidth: 400,
    maxHeight: 600,
    initialQuality: 0.74,
    minQuality: 0.6,
    targetBytes: 55 * 1024,
    maxIterations: 3,
    flattenWhiteBackground: true,
    minSavingsRatio: 0,
    alwaysEncode: true,
  },
  page: {
    id: 'page',
    maxWidth: 1280,
    maxHeight: 1920,
    initialQuality: 0.78,
    minQuality: 0.62,
    targetBytes: 420 * 1024,
    adaptiveText: true,
    textInitialQuality: 0.72,
    textMinQuality: 0.58,
    textTargetBytes: 260 * 1024,
    maxIterations: 4,
    flattenWhiteBackground: true,
    minSavingsRatio: 0.05,
  },
  'page-thumb': {
    id: 'page-thumb',
    maxWidth: 320,
    maxHeight: 480,
    initialQuality: 0.66,
    minQuality: 0.54,
    targetBytes: 35 * 1024,
    maxIterations: 3,
    flattenWhiteBackground: true,
    minSavingsRatio: 0,
    alwaysEncode: true,
  },
  author: {
    id: 'author',
    maxWidth: 640,
    maxHeight: 640,
    initialQuality: 0.8,
    minQuality: 0.66,
    targetBytes: 120 * 1024,
    maxIterations: 3,
    flattenWhiteBackground: true,
    minSavingsRatio: 0.05,
  },
  barcode: {
    id: 'barcode',
    maxWidth: 800,
    maxHeight: 600,
    initialQuality: 0.92,
    minQuality: 0.88,
    targetBytes: 120 * 1024,
    maxIterations: 2,
    flattenWhiteBackground: true,
    minSavingsRatio: 0.05,
  },
};

export interface CompressionMetrics {
  originalBytes: number;
  compressedBytes: number;
  savedBytes: number;
  savedPercent: number;
  keptOriginal: boolean;
}

export interface CompressedImageResult extends CompressionMetrics {
  blob: Blob;
  contentType: string;
  ext: string;
  width: number;
  height: number;
  isTextLike: boolean;
}

export interface CompressedImageWithThumbResult {
  main: CompressedImageResult;
  thumb: CompressedImageResult;
}

export interface PdfCompressionOptions {
  /** Max dimension (width or height) for embedded oversized JPEG images. */
  maxImageDim?: number;
  /** Minimum raw byte size before recompressing an embedded JPEG stream. */
  minImageBytes?: number;
  /** JPEG encoding quality for oversized embedded JPEG images. */
  jpegQuality?: number;
  /** Minimum overall savings fraction required to adopt compressed PDF. */
  minSavingsRatio?: number;
  /** Optional progress callback for admin UI feedback. */
  onProgress?: (stage: 'analyzing' | 'optimizing-images' | 'saving', current?: number, total?: number) => void;
}

export interface CompressedPdfResult extends CompressionMetrics {
  file: File;
  pageCount: number;
  optimizedImagesCount: number;
  skippedReason?: string;
}

/** Formats bytes concisely in Arabic (e.g. "2.4 م.ب" or "420 ك.ب"). */
export function formatBytesCompactAr(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 ك.ب';
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(bytes >= 10 * 1024 * 1024 ? 1 : 2)} م.ب`;
  }
  const kb = Math.max(1, Math.round(bytes / 1024));
  return `${kb} ك.ب`;
}

/** Builds a concise Arabic toast suffix describing before/after compression savings. */
export function formatCompressionStatsAr(metrics: CompressionMetrics): string {
  if (metrics.keptOriginal || metrics.savedBytes <= 0 || metrics.savedPercent < 1) {
    return `(الحجم: ${formatBytesCompactAr(metrics.compressedBytes)} — محسّن بالفعل)`;
  }
  return `(تم الضغط بنسبة ${metrics.savedPercent}% — من ${formatBytesCompactAr(metrics.originalBytes)} إلى ${formatBytesCompactAr(metrics.compressedBytes)})`;
}

/** Computes standardized savings metrics (never reports negative savings). */
export function computeCompressionMetrics(
  originalBytes: number,
  compressedBytes: number,
  keptOriginal: boolean
): CompressionMetrics {
  const safeOriginal = Math.max(0, originalBytes);
  const safeCompressed = Math.max(0, compressedBytes);
  const savedBytes = keptOriginal ? 0 : Math.max(0, safeOriginal - safeCompressed);
  const savedPercent =
    keptOriginal || safeOriginal <= 0 ? 0 : Math.round((savedBytes / safeOriginal) * 100);
  return {
    originalBytes: safeOriginal,
    compressedBytes: keptOriginal ? safeOriginal : safeCompressed,
    savedBytes,
    savedPercent,
    keptOriginal,
  };
}

/** Pure decision helper for never-inflate behavior. */
export function shouldKeepOriginalMedia(params: {
  originalBytes: number;
  compressedBytes: number;
  resized: boolean;
  isWebSafeMime: boolean;
  minSavingsRatio?: number;
  alwaysEncode?: boolean;
}): boolean {
  if (params.alwaysEncode) return false;
  if (!params.isWebSafeMime) return false;
  if (params.originalBytes <= 0) return false;
  const minSavingsRatio = params.minSavingsRatio ?? 0.05;
  // If we had to downscale oversized dimensions, accept unless compressed is somehow larger.
  if (params.resized && params.compressedBytes <= params.originalBytes) {
    return false;
  }
  return params.compressedBytes > params.originalBytes * (1 - minSavingsRatio);
}

/** Replaces or appends a file extension cleanly. */
export function replaceFileExtension(fileName: string, newExt: string): string {
  const cleanExt = newExt.startsWith('.') ? newExt.slice(1) : newExt;
  const base = fileName.replace(/\.[^./\\]+$/, '');
  return `${base || 'file'}.${cleanExt}`;
}

function getExtensionForMime(mime: string): string {
  if (mime === 'image/webp') return 'webp';
  if (mime === 'image/jpeg') return 'jpg';
  if (mime === 'image/png') return 'png';
  return 'webp';
}

function isWebSafeImageMime(mime: string): boolean {
  return mime === 'image/jpeg' || mime === 'image/png' || mime === 'image/webp';
}

function fitDimensions(
  width: number,
  height: number,
  maxWidth: number,
  maxHeight: number
): { width: number; height: number; resized: boolean } {
  if (width <= 0 || height <= 0) {
    return { width: 1, height: 1, resized: false };
  }
  const scale = Math.min(1, maxWidth / width, maxHeight / height);
  if (scale >= 1) {
    return { width: Math.round(width), height: Math.round(height), resized: false };
  }
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    resized: true,
  };
}

function releaseCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
}

function canvasToBlobWithMime(
  canvas: HTMLCanvasElement,
  mime: string,
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), mime, quality);
    } catch {
      resolve(null);
    }
  });
}

/**
 * Samples a tiny 64x64 grid to distinguish light-background text/grayscale
 * book pages from rich color/photo pages.
 */
export function isTextOrGrayscaleCanvas(canvas: HTMLCanvasElement): boolean {
  if (typeof document === 'undefined' || canvas.width <= 0 || canvas.height <= 0) {
    return false;
  }
  const sampleSize = 64;
  const probe = document.createElement('canvas');
  probe.width = sampleSize;
  probe.height = sampleSize;
  try {
    const ctx = probe.getContext('2d', { willReadFrequently: true });
    if (!ctx) return false;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, sampleSize, sampleSize);
    ctx.drawImage(canvas, 0, 0, sampleSize, sampleSize);
    const { data } = ctx.getImageData(0, 0, sampleSize, sampleSize);
    const totalPixels = sampleSize * sampleSize;
    let colorfulPixels = 0;
    let lightPixels = 0;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      if (maxC - minC > 26) {
        colorfulPixels += 1;
      }
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      if (luma > 205) {
        lightPixels += 1;
      }
    }
    const colorfulRatio = colorfulPixels / totalPixels;
    const lightRatio = lightPixels / totalPixels;
    // Grayscale/text-dominant page: very little saturation and mostly light background
    return colorfulRatio < 0.06 && lightRatio > 0.52;
  } catch {
    return false;
  } finally {
    releaseCanvas(probe);
  }
}

export interface AdaptiveEncodeOptions {
  initialQuality: number;
  minQuality: number;
  targetBytes: number;
  maxIterations?: number;
  preferredMime?: 'image/webp' | 'image/jpeg';
}

/**
 * Encodes a canvas adaptively to WebP (with JPEG fallback if browser lacks WebP encode),
 * stepping quality down toward `minQuality` only when output exceeds `targetBytes`.
 */
export async function encodeCanvasAdaptiveWebp(
  canvas: HTMLCanvasElement,
  options: AdaptiveEncodeOptions
): Promise<{ blob: Blob; contentType: string; ext: string; qualityUsed: number }> {
  const preferredMime = options.preferredMime ?? 'image/webp';
  const maxIterations = Math.max(1, options.maxIterations ?? 4);
  let activeMime: string = preferredMime;
  let quality = Math.max(options.minQuality, Math.min(0.95, options.initialQuality));
  let bestBlob: Blob | null = null;
  let bestQuality = quality;

  for (let i = 0; i < maxIterations; i += 1) {
    let blob = await canvasToBlobWithMime(canvas, activeMime, quality);
    // Safari/older browsers return image/png when image/webp encoding is unsupported
    if (activeMime === 'image/webp' && (!blob || blob.type !== 'image/webp')) {
      activeMime = 'image/jpeg';
      blob = await canvasToBlobWithMime(canvas, activeMime, quality);
    }
    if (!blob) {
      throw new Error('تعذر ضغط الصورة داخل المتصفح.');
    }
    bestBlob = blob;
    bestQuality = quality;

    if (blob.size <= options.targetBytes || quality <= options.minQuality + 0.005) {
      break;
    }

    const ratio = options.targetBytes / Math.max(1, blob.size);
    const step = ratio < 0.55 ? 0.08 : ratio < 0.8 ? 0.05 : 0.03;
    quality = Math.max(options.minQuality, Number((quality - step).toFixed(2)));
  }

  if (!bestBlob) {
    throw new Error('تعذر إنتاج نسخة مضغوطة من الصورة.');
  }
  const finalMime = bestBlob.type || activeMime;
  return {
    blob: bestBlob,
    contentType: finalMime,
    ext: getExtensionForMime(finalMime),
    qualityUsed: bestQuality,
  };
}

interface DecodedSource {
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}

async function decodeImageSource(blob: Blob): Promise<DecodedSource> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close(),
      };
    } catch {
      try {
        const bitmap = await createImageBitmap(blob);
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          cleanup: () => bitmap.close(),
        };
      } catch {
        // Fall through to HTMLImageElement
      }
    }
  }

  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('تعذر قراءة الصورة للضغط.'));
      el.src = objectUrl;
    });
    return {
      source: img,
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      cleanup: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

function drawSourceToCanvas(
  source: CanvasImageSource,
  width: number,
  height: number,
  flattenWhiteBackground: boolean
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    releaseCanvas(canvas);
    throw new Error('تعذر تهيئة محرك ضغط الصور.');
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (flattenWhiteBackground) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
  }
  ctx.drawImage(source, 0, 0, width, height);
  return canvas;
}

async function encodeCanvasByPreset(
  canvas: HTMLCanvasElement,
  preset: ImagePresetConfig
): Promise<{
  blob: Blob;
  contentType: string;
  ext: string;
  isTextLike: boolean;
}> {
  const isTextLike = preset.adaptiveText ? isTextOrGrayscaleCanvas(canvas) : false;
  const initialQuality =
    isTextLike && preset.textInitialQuality !== undefined
      ? preset.textInitialQuality
      : preset.initialQuality;
  const minQuality =
    isTextLike && preset.textMinQuality !== undefined ? preset.textMinQuality : preset.minQuality;
  const targetBytes =
    isTextLike && preset.textTargetBytes !== undefined
      ? preset.textTargetBytes
      : preset.targetBytes;

  const encoded = await encodeCanvasAdaptiveWebp(canvas, {
    initialQuality,
    minQuality,
    targetBytes,
    maxIterations: preset.maxIterations,
    preferredMime: 'image/webp',
  });

  return {
    blob: encoded.blob,
    contentType: encoded.contentType,
    ext: encoded.ext,
    isTextLike,
  };
}

function finalizeImageResult(
  originalFile: File,
  encoded: { blob: Blob; contentType: string; ext: string; isTextLike: boolean },
  dims: { width: number; height: number; resized: boolean },
  preset: ImagePresetConfig
): CompressedImageResult {
  const keepOriginal = shouldKeepOriginalMedia({
    originalBytes: originalFile.size,
    compressedBytes: encoded.blob.size,
    resized: dims.resized,
    isWebSafeMime: isWebSafeImageMime(originalFile.type),
    minSavingsRatio: preset.minSavingsRatio,
    alwaysEncode: preset.alwaysEncode,
  });

  const finalBlob = keepOriginal ? originalFile : encoded.blob;
  const finalMime = keepOriginal ? originalFile.type || 'image/jpeg' : encoded.contentType;
  const finalExt = keepOriginal ? getExtensionForMime(finalMime) : encoded.ext;
  const metrics = computeCompressionMetrics(originalFile.size, finalBlob.size, keepOriginal);

  return {
    ...metrics,
    blob: finalBlob,
    contentType: finalMime,
    ext: finalExt,
    width: dims.width,
    height: dims.height,
    isTextLike: encoded.isTextLike,
  };
}

/**
 * Compresses a single image file for upload according to the chosen preset.
 * Always keeps original if not meaningfully smaller and already within bounds.
 */
export async function compressImageForUpload(
  file: File,
  presetId: ImageCompressionPresetId
): Promise<CompressedImageResult> {
  const preset = IMAGE_COMPRESSION_PRESETS[presetId];
  const decoded = await decodeImageSource(file);
  let canvas: HTMLCanvasElement | null = null;
  try {
    const dims = fitDimensions(decoded.width, decoded.height, preset.maxWidth, preset.maxHeight);
    canvas = drawSourceToCanvas(
      decoded.source,
      dims.width,
      dims.height,
      preset.flattenWhiteBackground
    );
    const encoded = await encodeCanvasByPreset(canvas, preset);
    return finalizeImageResult(file, encoded, dims, preset);
  } finally {
    if (canvas) releaseCanvas(canvas);
    decoded.cleanup();
  }
}

/**
 * Single-decode image compression returning BOTH optimized main image
 * and downsampled thumbnail encoded in parallel.
 */
export async function compressImageWithThumb(
  file: File,
  mainPresetId: ImageCompressionPresetId,
  thumbPresetId: ImageCompressionPresetId
): Promise<CompressedImageWithThumbResult> {
  const mainPreset = IMAGE_COMPRESSION_PRESETS[mainPresetId];
  const thumbPreset = IMAGE_COMPRESSION_PRESETS[thumbPresetId];
  const decoded = await decodeImageSource(file);
  let mainCanvas: HTMLCanvasElement | null = null;
  let thumbCanvas: HTMLCanvasElement | null = null;
  try {
    const mainDims = fitDimensions(
      decoded.width,
      decoded.height,
      mainPreset.maxWidth,
      mainPreset.maxHeight
    );
    mainCanvas = drawSourceToCanvas(
      decoded.source,
      mainDims.width,
      mainDims.height,
      mainPreset.flattenWhiteBackground
    );

    const thumbDims = fitDimensions(
      mainCanvas.width,
      mainCanvas.height,
      thumbPreset.maxWidth,
      thumbPreset.maxHeight
    );
    thumbCanvas = drawSourceToCanvas(
      mainCanvas,
      thumbDims.width,
      thumbDims.height,
      thumbPreset.flattenWhiteBackground
    );

    const [mainEncoded, thumbEncoded] = await Promise.all([
      encodeCanvasByPreset(mainCanvas, mainPreset),
      encodeCanvasByPreset(thumbCanvas, thumbPreset),
    ]);

    return {
      main: finalizeImageResult(file, mainEncoded, mainDims, mainPreset),
      thumb: finalizeImageResult(file, thumbEncoded, thumbDims, thumbPreset),
    };
  } finally {
    if (mainCanvas) releaseCanvas(mainCanvas);
    if (thumbCanvas) releaseCanvas(thumbCanvas);
    decoded.cleanup();
  }
}

/** Checks for `%PDF-` magic header within the first 16 bytes. */
export function hasPdfMagicHeader(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 5) return false;
  const maxOffset = Math.min(16, bytes.byteLength - 5);
  for (let i = 0; i <= maxOffset; i += 1) {
    if (
      bytes[i] === 0x25 && // %
      bytes[i + 1] === 0x50 && // P
      bytes[i + 2] === 0x44 && // D
      bytes[i + 3] === 0x46 && // F
      bytes[i + 4] === 0x2d // -
    ) {
      return true;
    }
  }
  return false;
}

/** Checks for valid JPEG SOI marker (`0xFF 0xD8`). */
function hasJpegMagicHeader(bytes: Uint8Array): boolean {
  return bytes.byteLength > 3 && bytes[0] === 0xff && bytes[1] === 0xd8;
}

/** Quick ASCII scan to detect encrypted or digitally signed PDFs before mutating. */
function detectProtectedOrSignedPdf(bytes: Uint8Array): 'encrypted' | 'signed' | null {
  const decoder = new TextDecoder('latin1');
  // Inspect whole file for small/medium PDFs; chunk scan keeps memory bounded.
  const chunkSize = 256 * 1024;
  const overlap = 64;
  for (let offset = 0; offset < bytes.byteLength; offset += chunkSize - overlap) {
    const slice = bytes.subarray(offset, Math.min(bytes.byteLength, offset + chunkSize));
    const text = decoder.decode(slice);
    if (/\/Encrypt\s+\d+\s+\d+\s+R|\/Encrypt\s*<</.test(text)) {
      return 'encrypted';
    }
    if (/\/Type\s*\/Sig\b|\/SubFilter\s*\/(adbe\.pkcs7|ETSI\.CAdES)/i.test(text)) {
      return 'signed';
    }
    if (offset + chunkSize >= bytes.byteLength) break;
  }
  return null;
}

async function recompressEmbeddedJpegBytes(
  rawBytes: Uint8Array,
  maxImageDim: number,
  jpegQuality: number
): Promise<{ bytes: Uint8Array; width: number; height: number } | null> {
  if (!hasJpegMagicHeader(rawBytes)) return null;
  const safeCopy = new Uint8Array(rawBytes.byteLength);
  safeCopy.set(rawBytes);
  const blob = new Blob([safeCopy], { type: 'image/jpeg' });
  let decoded: DecodedSource | null = null;
  let canvas: HTMLCanvasElement | null = null;
  try {
    decoded = await decodeImageSource(blob);
    const dims = fitDimensions(decoded.width, decoded.height, maxImageDim, maxImageDim);
    canvas = drawSourceToCanvas(decoded.source, dims.width, dims.height, true);
    const encodedBlob = await canvasToBlobWithMime(canvas, 'image/jpeg', jpegQuality);
    if (!encodedBlob || encodedBlob.type !== 'image/jpeg') return null;
    // Require meaningful >= 12% savings per image to replace embedded stream
    if (encodedBlob.size >= rawBytes.byteLength * 0.88) return null;
    const outBytes = new Uint8Array(await encodedBlob.arrayBuffer());
    if (!hasJpegMagicHeader(outBytes)) return null;
    return { bytes: outBytes, width: dims.width, height: dims.height };
  } catch {
    return null;
  } finally {
    if (canvas) releaseCanvas(canvas);
    if (decoded) decoded.cleanup();
  }
}

/**
 * Automatic client-side PDF optimizer.
 * - Lazily imports `pdf-lib` only when a PDF is actually uploaded.
 * - Applies structural optimization (`useObjectStreams: true`) preserving vector Arabic text.
 * - Safely recompresses oversized standalone RGB/Gray `DCTDecode` JPEG XObjects (> 150 KB).
 * - Strictly fail-safe: returns the original File untouched if protected/signed, on any error,
 *   if page count changes, or if savings are < 5%.
 */
export async function compressPdfForUpload(
  file: File,
  options: PdfCompressionOptions = {}
): Promise<CompressedPdfResult> {
  const maxImageDim = options.maxImageDim ?? 1600;
  const minImageBytes = options.minImageBytes ?? 150 * 1024;
  const jpegQuality = options.jpegQuality ?? 0.76;
  const minSavingsRatio = options.minSavingsRatio ?? 0.05;

  const fallback = (
    skippedReason: string,
    pageCount = 0
  ): CompressedPdfResult => ({
    ...computeCompressionMetrics(file.size, file.size, true),
    file,
    pageCount,
    optimizedImagesCount: 0,
    skippedReason,
  });

  try {
    options.onProgress?.('analyzing');
    const sourceBuffer = await file.arrayBuffer();
    const sourceBytes = new Uint8Array(sourceBuffer);
    if (!hasPdfMagicHeader(sourceBytes)) {
      return fallback('invalid-header');
    }

    const protection = detectProtectedOrSignedPdf(sourceBytes);
    if (protection === 'encrypted') {
      return fallback('encrypted');
    }
    if (protection === 'signed') {
      return fallback('signed');
    }

    const { PDFDocument, PDFName, PDFRawStream, PDFArray, PDFNumber } = await import('pdf-lib');
    const pdfDoc = await PDFDocument.load(sourceBytes, {
      updateMetadata: false,
      ignoreEncryption: false,
    });
    const originalPageCount = pdfDoc.getPageCount();
    if (originalPageCount <= 0) {
      return fallback('no-pages', 0);
    }

    const context = pdfDoc.context;
    const candidates: Array<{
      ref: ReturnType<typeof context.enumerateIndirectObjects>[number][0];
      stream: PDFRawStreamType;
    }> = [];

    const nameSubtype = PDFName.of('Subtype');
    const nameImage = PDFName.of('Image');
    const nameFilter = PDFName.of('Filter');
    const nameDCT = PDFName.of('DCTDecode');
    const nameSMask = PDFName.of('SMask');
    const nameMask = PDFName.of('Mask');
    const nameImageMask = PDFName.of('ImageMask');
    const nameDecode = PDFName.of('Decode');
    const nameColorSpace = PDFName.of('ColorSpace');
    const nameDeviceRGB = PDFName.of('DeviceRGB');
    const nameDeviceGray = PDFName.of('DeviceGray');
    const nameBits = PDFName.of('BitsPerComponent');

    for (const [ref, obj] of context.enumerateIndirectObjects()) {
      if (!(obj instanceof PDFRawStream)) continue;
      const dict = obj.dict;
      if (dict.get(nameSubtype) !== nameImage) continue;
      if (obj.contents.byteLength < minImageBytes) continue;
      // Only standalone DCTDecode (JPEG) streams — never multi-filter or masked images
      if (dict.get(nameFilter) !== nameDCT) continue;
      if (dict.has(nameSMask) || dict.has(nameMask) || dict.has(nameDecode)) continue;
      const imageMaskVal = dict.get(nameImageMask);
      if (imageMaskVal && imageMaskVal.toString() === 'true') continue;

      const bpc = dict.get(nameBits);
      if (bpc instanceof PDFNumber && bpc.asNumber() !== 8) continue;

      const cs = dict.get(nameColorSpace);
      const isSimpleRgbOrGray =
        cs === nameDeviceRGB ||
        cs === nameDeviceGray ||
        (cs instanceof PDFArray &&
          cs.size() === 1 &&
          (cs.get(0) === nameDeviceRGB || cs.get(0) === nameDeviceGray));
      if (!isSimpleRgbOrGray) continue;

      candidates.push({ ref, stream: obj });
    }

    let optimizedImagesCount = 0;
    if (candidates.length > 0) {
      const nameWidth = PDFName.of('Width');
      const nameHeight = PDFName.of('Height');
      const nameLength = PDFName.of('Length');
      const nameDecodeParms = PDFName.of('DecodeParms');

      for (let i = 0; i < candidates.length; i += 1) {
        options.onProgress?.('optimizing-images', i + 1, candidates.length);
        const { ref, stream } = candidates[i];
        const recompressed = await recompressEmbeddedJpegBytes(
          stream.contents,
          maxImageDim,
          jpegQuality
        );
        if (!recompressed) continue;

        const nextDict = stream.dict.clone(context);
        nextDict.set(nameWidth, context.obj(recompressed.width));
        nextDict.set(nameHeight, context.obj(recompressed.height));
        nextDict.set(nameLength, context.obj(recompressed.bytes.byteLength));
        nextDict.set(nameColorSpace, nameDeviceRGB);
        nextDict.set(nameBits, context.obj(8));
        nextDict.delete(nameDecodeParms);

        context.assign(ref, PDFRawStream.of(nextDict, recompressed.bytes));
        optimizedImagesCount += 1;
      }
    }

    options.onProgress?.('saving');
    const savedBytes = await pdfDoc.save({
      useObjectStreams: true,
      addDefaultPage: false,
    });

    if (!hasPdfMagicHeader(savedBytes)) {
      return fallback('output-header-invalid', originalPageCount);
    }

    // Never inflate or accept marginal (< 5%) change
    if (savedBytes.byteLength >= file.size * (1 - minSavingsRatio)) {
      return fallback('below-savings-threshold', originalPageCount);
    }

    // Double-check page count integrity of serialized output
    const verifyDoc = await PDFDocument.load(savedBytes, {
      updateMetadata: false,
      ignoreEncryption: false,
    });
    if (verifyDoc.getPageCount() !== originalPageCount) {
      return fallback('page-count-mismatch', originalPageCount);
    }

    const optimizedCopy = new Uint8Array(savedBytes.byteLength);
    optimizedCopy.set(savedBytes);
    const optimizedFile = new File([optimizedCopy], file.name, {
      type: 'application/pdf',
      lastModified: file.lastModified,
    });

    return {
      ...computeCompressionMetrics(file.size, optimizedFile.size, false),
      file: optimizedFile,
      pageCount: originalPageCount,
      optimizedImagesCount,
    };
  } catch {
    return fallback('error');
  }
}
