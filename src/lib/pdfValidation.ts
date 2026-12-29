import { buildCanonicalStoragePath } from './storagePaths';

export const MAX_PDF_BYTES = 45 * 1024 * 1024; // 45 MB safe cap under Supabase Free 50 MB limit
export const MIN_PDF_BYTES = 100; // Minimum realistic header+trailer size

const PDF_SIGNATURE = [0x25, 0x50, 0x44, 0x46, 0x2d]; // "%PDF-"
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
      error: `حجم ملف PDF (${formatBytesAr(input.size)}) يتجاوز الحد الأقصى المسموح به للرفعات الجديدة (45 ميجابايت) للبقاء ضمن حدود الخطة المجانية.`,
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
 * Generates a canonical Storage path matching `library-storage` Edge Function rules:
 * `books/{bookId}/pdf/book-{timestamp}.pdf`
 */
export function buildSafePdfStoragePath(bookId: string, stamp: number = Date.now()): string {
  const safeStamp = Number.isFinite(stamp) && stamp > 0 ? Math.floor(stamp) : Date.now();
  return buildCanonicalStoragePath({
    category: 'books',
    entityId: bookId,
    subfolder: 'pdf',
    fileName: `book-${safeStamp}.pdf`,
  });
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
 * Maps Supabase Storage / `library-storage` Edge Function and network errors to clear Arabic messages.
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
  const rawMsg =
    err instanceof Error
      ? err.message
      : typeof (err as { message?: unknown } | null)?.message === 'string'
        ? String((err as { message: string }).message)
        : typeof err === 'string'
          ? err
          : '';

  if (code === 'storage/canceled') {
    return {
      code,
      message: `تم إلغاء رفع ${fileLabel}.`,
      canceled: true,
      retryable: true,
    };
  }
  if (code === 'storage/gateway-jwt') {
    return {
      code,
      message:
        'رفضت بوابة Supabase رمز Firebase. يجب نشر دالة library-storage مع تعطيل فحص JWT التلقائي (--no-verify-jwt / verify_jwt = false).',
      canceled: false,
      retryable: false,
    };
  }
  if (code === 'storage/firebase-config-error') {
    return {
      code,
      message:
        rawMsg ||
        'تعذر التحقق من هوية المستخدم بسبب إعدادات Firebase داخل أسرار Supabase Edge Function.',
      canceled: false,
      retryable: false,
    };
  }
  if (code === 'storage/invalid-audience' || code === 'storage/invalid-issuer') {
    return {
      code,
      message:
        rawMsg ||
        'عدم تطابق FIREBASE_PROJECT_ID بين التطبيق ودالة library-storage على Supabase.',
      canceled: false,
      retryable: false,
    };
  }
  if (code === 'storage/missing-auth-header') {
    return {
      code,
      message:
        rawMsg ||
        'لم تصل ترويسة التحقق (Authorization: Bearer) إلى دالة library-storage.',
      canceled: false,
      retryable: true,
    };
  }
  if (code === 'storage/config-missing') {
    return {
      code,
      message:
        'إعدادات Supabase غير مكتملة. تأكد من ضبط VITE_SUPABASE_URL و VITE_SUPABASE_ANON_KEY.',
      canceled: false,
      retryable: false,
    };
  }
  if (code === 'storage/email-not-verified') {
    return {
      code,
      message:
        rawMsg || 'يجب أن يكون حساب Google موثّقاً بالبريد الإلكتروني قبل رفع أو حذف الملفات.',
      canceled: false,
      retryable: false,
    };
  }
  if (code === 'storage/unauthorized') {
    return {
      code,
      message:
        rawMsg ||
        'تم رفض العملية من دالة library-storage. تأكد من أن حساب Google الموثّق يملك صلاحية الرفع أو الحذف في Firestore.',
      canceled: false,
      retryable: false,
    };
  }
  if (code === 'storage/not-signed-in') {
    return {
      code,
      message: 'لا يوجد حساب Google مسجل الدخول حالياً. يرجى تسجيل الدخول أولاً.',
      canceled: false,
      retryable: true,
    };
  }
  if (code === 'storage/token-expired') {
    return {
      code,
      message:
        rawMsg ||
        'انتهت صلاحية رمز التحقق المؤقت ولم ينجح تجديده تلقائياً. حاول مجدداً أو أعد تحديث الصفحة.',
      canceled: false,
      retryable: true,
    };
  }
  if (code === 'storage/invalid-token' || code === 'storage/invalid-signature') {
    return {
      code,
      message:
        rawMsg || 'تم رفض رمز التحقق من Firebase. تأكد من نشر أحدث نسخة من دالة library-storage.',
      canceled: false,
      retryable: true,
    };
  }
  if (code === 'storage/unauthenticated') {
    return {
      code,
      message:
        rawMsg || 'تعذر التحقق من هوية حساب Google لدى دالة library-storage.',
      canceled: false,
      retryable: true,
    };
  }
  if (code === 'storage/server-error') {
    return {
      code,
      message:
        rawMsg || 'حدث خطأ داخلي في خدمة تخزين Supabase (HTTP 5xx). ليست مشكلة تسجيل دخول.',
      canceled: false,
      retryable: true,
    };
  }
  if (code === 'storage/invalid-path' || code === 'storage/invalid-type' || code === 'storage/empty-file') {
    return {
      code,
      message: rawMsg || `بيانات ${fileLabel} غير صالحة للرفع.`,
      canceled: false,
      retryable: false,
    };
  }
  if (code === 'storage/quota-exceeded') {
    return {
      code,
      message: rawMsg || 'تم تجاوز الحد المسموح به لحجم الملف أو المساحة المتاحة في Supabase Storage.',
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
  if (
    code === 'PGRST125' ||
    /invalid path specified in request url/i.test(rawMsg)
  ) {
    return {
      code: 'storage/invalid-url-path',
      message:
        'مسار طلب Supabase غير صالح (Invalid path specified in request URL). تحقق من أن SUPABASE_URL لا يحتوي على مسار إضافي أو شرطة مائلة، وأن دالة library-storage منشورة بأحدث نسخة.',
      canceled: false,
      retryable: false,
    };
  }
  if (code === 'storage/bucket-not-found' || code === 'storage/project-not-found') {
    return {
      code,
      message: 'تعذر العثور على حاوية library-files في Supabase Storage.',
      canceled: false,
      retryable: false,
    };
  }
  if (
    code === 'storage/network-error' ||
    /network|offline|failed to fetch|ERR_INTERNET_DISCONNECTED/i.test(rawMsg)
  ) {
    return {
      code: code || 'storage/network-error',
      message: 'تعذر الاتصال بخدمة تخزين Supabase. تحقق من الإنترنت وإعدادات CORS/CSP ثم أعد المحاولة.',
      canceled: false,
      retryable: true,
    };
  }
  return {
    code: code || 'storage/unknown',
    message:
      rawMsg && rawMsg.length < 220
        ? rawMsg
        : `تعذر رفع ${fileLabel} إلى Supabase Storage. تحقق من نشر دالة library-storage وإعداد أسرارها ثم أعد المحاولة.`,
    canceled: false,
    retryable: true,
  };
}
