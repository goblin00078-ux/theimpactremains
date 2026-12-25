export const MAX_PDF_BYTES = 150 * 1024 * 1024; // 150 MB
export const MIN_PDF_BYTES = 100; // Minimum realistic header+trailer size

const PDF_SIGNATURE = [0x25, 0x50, 0x44, 0x46, 0x2d]; // "%PDF-"
const SAFE_BOOK_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const DANGEROUS_EXT_RE = /\.(exe|dll|bat|cmd|sh|ps1|js|mjs|ts|html|htm|svg|php|py|rb|jar|msi|apk)$/i;

export interface PdfValidationResult {
  ok: boolean;
  error?: string;
}

/**
 * Pure metadata validation for a user-selected PDF file.
 */
export function validatePdfMetadata(input: {
  name: string;
  type: string;
  size: number;
}): PdfValidationResult {
  const cleanName = (input.name || '').trim();
  const lowerName = cleanName.toLowerCase();
  const mime = (input.type || '').trim().toLowerCase();

  if (!cleanName) {
    return { ok: false, error: 'اسم الملف غير صالح. يرجى اختيار ملف PDF صحيح.' };
  }
  if (DANGEROUS_EXT_RE.test(lowerName)) {
    return { ok: false, error: 'نوع الملف غير مسموح به لأسباب أمنية. اختر ملف PDF فقط.' };
  }
  const hasPdfExt = lowerName.endsWith('.pdf');
  const hasPdfMime = mime === 'application/pdf' || mime === 'application/x-pdf';
  if (!hasPdfExt && !hasPdfMime) {
    return {
      ok: false,
      error: 'صيغة الملف غير مدعومة. يرجى اختيار ملف بامتداد .pdf (application/pdf).',
    };
  }
  if (mime && !hasPdfMime && mime !== 'application/octet-stream') {
    return {
      ok: false,
      error: `نوع المحتوى غير متوافق مع PDF (${input.type}). يرجى اختيار ملف PDF أصلي.`,
    };
  }
  if (!Number.isFinite(input.size) || input.size <= 0) {
    return { ok: false, error: 'ملف PDF المختار فارغ (0 بايت).' };
  }
  if (input.size < MIN_PDF_BYTES) {
    return { ok: false, error: 'ملف PDF صغير جداً أو تالف ولا يحتوي بنية PDF مكتملة.' };
  }
  if (input.size > MAX_PDF_BYTES) {
    return {
      ok: false,
      error: `حجم ملف PDF (${formatBytesAr(input.size)}) يتجاوز الحد الأقصى المسموح به (150 ميجابايت).`,
    };
  }
  return { ok: true };
}

/**
 * Verifies the real "%PDF-" magic header within the first 1024 bytes.
 * Blocks renamed non-PDF files while allowing rare BOM/leading-whitespace headers.
 */
export function hasPdfMagicHeader(bytes: Uint8Array): boolean {
  if (!bytes || bytes.length < PDF_SIGNATURE.length) return false;
  const searchLimit = Math.min(bytes.length - PDF_SIGNATURE.length, 1024);
  for (let i = 0; i <= searchLimit; i++) {
    let matched = true;
    for (let j = 0; j < PDF_SIGNATURE.length; j++) {
      if (bytes[i + j] !== PDF_SIGNATURE[j]) {
        matched = false;
        break;
      }
    }
    if (matched) return true;
  }
  return false;
}

/**
 * Generates a Storage path strictly matching `storage.rules`:
 * `books/{bookId}/pdf/book-{timestamp}.pdf`
 */
export function buildSafePdfStoragePath(bookId: string, stamp: number = Date.now()): string {
  const cleanId = (bookId || '').trim();
  if (!SAFE_BOOK_ID_RE.test(cleanId)) {
    throw new Error('معرّف الكتاب غير صالح لإنشاء مسار التخزين.');
  }
  const safeStamp = Number.isFinite(stamp) && stamp > 0 ? Math.floor(stamp) : Date.now();
  return `books/${cleanId}/pdf/book-${safeStamp}.pdf`;
}

/**
 * Produces a safe display/download filename ending in `.pdf`.
 */
export function sanitizePdfDownloadFilename(rawName: string, fallbackSlug = 'book'): string {
  const stripped = (rawName || '')
    .replace(/[/\\:*?"<>|\u0000-\u001F\u007F]/g, '')
    .trim();
  const base = stripped || `${fallbackSlug.replace(/[^a-zA-Z0-9_-]/g, '') || 'book'}.pdf`;
  const withExt = base.toLowerCase().endsWith('.pdf') ? base : `${base}.pdf`;
  if (withExt.length <= 180) return withExt;
  return `${withExt.slice(0, 176)}.pdf`;
}

export function formatBytesAr(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 كيلوبايت';
  if (bytes < 1024) return `${Math.round(bytes)} بايت`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} كيلوبايت`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} ميجابايت`;
}

/**
 * Maps Firebase Storage and network errors to clear, actionable Arabic explanations.
 */
export function mapStorageUploadErrorAr(
  err: unknown,
  fileLabel: string = 'ملف PDF'
): {
  code: string;
  message: string;
  canceled: boolean;
  retryable: boolean;
} {
  const code = String((err as { code?: unknown } | null)?.code || '');
  const rawMsg = err instanceof Error ? err.message : String(err || '');

  if (code === 'storage/canceled') {
    return {
      code,
      message: `تم إلغاء رفع ${fileLabel}.`,
      canceled: true,
      retryable: true,
    };
  }
  if (code === 'storage/unauthorized') {
    return {
      code,
      message:
        'تم رفض رفع الملف من Firebase Storage (storage/unauthorized). تأكد من نشر قواعد storage.rules وأن حسابك يملك صلاحية الرفع (Custom Claim أو UID المالك داخل قواعد التخزين).',
      canceled: false,
      retryable: false,
    };
  }
  if (code === 'storage/unauthenticated') {
    return {
      code,
      message: 'انتهت جلسة تسجيل الدخول. يرجى إعادة تسجيل الدخول بحساب Google ثم إعادة المحاولة.',
      canceled: false,
      retryable: true,
    };
  }
  if (code === 'storage/quota-exceeded') {
    return {
      code,
      message: 'تم تجاوز المساحة أو الحصة المتاحة في Firebase Storage.',
      canceled: false,
      retryable: false,
    };
  }
  if (code === 'storage/retry-limit-exceeded') {
    return {
      code,
      message: 'انقطع الاتصال أو طال وقت الرفع. تحقق من الإنترنت ثم اضغط «إعادة المحاولة».',
      canceled: false,
      retryable: true,
    };
  }
  if (code === 'storage/invalid-checksum' || code === 'storage/server-file-wrong-size') {
    return {
      code,
      message: 'وصل الملف غير مكتمل أثناء النقل. أعد المحاولة لإعادة رفع الملف بشكل سليم.',
      canceled: false,
      retryable: true,
    };
  }
  if (code === 'storage/bucket-not-found' || code === 'storage/project-not-found') {
    return {
      code,
      message: 'تعذر العثور على حاوية التخزين (Firebase Storage Bucket). تأكد من تفعيل Storage في Firebase Console.',
      canceled: false,
      retryable: false,
    };
  }
  if (/network|offline|failed to fetch|ERR_INTERNET_DISCONNECTED/i.test(rawMsg)) {
    return {
      code: code || 'network/offline',
      message: 'انقطع الاتصال بالإنترنت أثناء الرفع. عند عودة الاتصال يمكنك الاستئناف أو إعادة المحاولة.',
      canceled: false,
      retryable: true,
    };
  }
  return {
    code: code || 'storage/unknown',
    message:
      `تعذر رفع ${fileLabel} إلى Firebase Storage. تحقق من الاتصال بالإنترنت، وتفعيل Storage وقواعده (storage.rules)، وإعدادات CORS، ثم أعد المحاولة.`,
    canceled: false,
    retryable: true,
  };
}
