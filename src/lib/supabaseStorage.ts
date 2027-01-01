import {
  FirebaseAuthTokenError,
  auth,
  getFreshFirebaseIdToken,
} from './firebase';
import {
  DEFAULT_SUPABASE_URL,
  SUPABASE_BUCKET_NAME,
  extractSupabaseStoragePathFromUrl as extractPathFromUrl,
  inferStorageCategory,
  isSafeStoragePath as isCanonicalSafePath,
  normalizeStoragePath,
  normalizeSupabaseBaseUrl,
  resolveCanonicalStoragePath,
  toSafeStorageObjectKey,
  type StorageCategory,
} from './storagePaths';

export { DEFAULT_SUPABASE_URL, SUPABASE_BUCKET_NAME };
export const SUPABASE_EDGE_FUNCTION_NAME = 'library-storage';

const SUPABASE_URL = normalizeSupabaseBaseUrl(
  import.meta.env.VITE_SUPABASE_URL || DEFAULT_SUPABASE_URL
);
const SUPABASE_ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

const IMAGE_MIME_RE = /^image\/(webp|jpeg|png)$/i;
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_FORMDATA_PDF_BYTES = 25 * 1024 * 1024;
const MAX_PDF_BYTES = 45 * 1024 * 1024; // 45 MB safe cap under Supabase Free 50 MB limit

const DEFAULT_READ_EXPIRES_SECONDS = 5 * 60; // Match the server's 5-minute signed URL ceiling
const CACHE_SAFETY_MARGIN_MS = 30 * 1000; // Refresh 30 seconds before expiry

export class StorageServiceError extends Error {
  code: string;
  status?: number;

  constructor(code: string, message: string, status?: number) {
    super(message);
    this.name = 'StorageServiceError';
    this.code = code;
    this.status = status;
  }
}

export type SupabaseUploadState = 'running' | 'paused' | 'success' | 'canceled' | 'error';

export interface SupabaseUploadProgressInfo {
  percent: number;
  bytesTransferred: number;
  totalBytes: number;
  state: SupabaseUploadState;
}

export interface SupabaseUploadResult {
  downloadUrl: string;
  storagePath: string;
  category: StorageCategory;
  sizeBytes: number;
}

export interface SupabaseUploadHandle {
  promise: Promise<SupabaseUploadResult>;
  pause: () => boolean;
  resume: () => boolean;
  cancel: () => void;
}

interface CachedSignedUrl {
  url: string;
  expiresAtMs: number;
}

const signedUrlCache = new Map<string, CachedSignedUrl>();
let signedUrlCacheOwnerUid = 'anon';
const inFlightSignRequests = new Map<string, Promise<Map<string, string>>>();

function syncSignedUrlCacheOwner(): string {
  const currentUid = auth.currentUser?.uid || 'anon';
  if (signedUrlCacheOwnerUid !== currentUid) {
    signedUrlCache.clear();
    signedUrlCacheOwnerUid = currentUid;
  }
  return currentUid;
}

export function getSupabaseBaseUrl(): string {
  return SUPABASE_URL;
}

export function getSupabaseEdgeFunctionUrl(): string {
  return `${SUPABASE_URL}/functions/v1/${SUPABASE_EDGE_FUNCTION_NAME}`;
}

export function isSupabaseStorageConfigured(): boolean {
  return /^https:\/\/[^/]+/i.test(SUPABASE_URL);
}

export function isSafeStoragePath(rawPath: string): boolean {
  return isCanonicalSafePath(rawPath);
}

/**
 * Returns true if the given path matches the canonical private bucket layout in Supabase Storage
 * (`covers/...`, `authors/...`, `books/...`).
 */
export function isSupabaseStoragePath(rawPath: string): boolean {
  return isCanonicalSafePath(rawPath);
}

/**
 * Detects legacy Firebase Storage URLs so existing books keep working during gradual migration.
 */
export function isLegacyFirebaseStorageUrl(url: string): boolean {
  const trimmed = (url || '').trim().toLowerCase();
  return (
    trimmed.includes('firebasestorage.googleapis.com') ||
    trimmed.includes('.firebasestorage.app')
  );
}

/**
 * Extracts the canonical storage path from a Supabase Storage public, authenticated, or signed URL.
 * Returns empty string for non-Supabase URLs (legacy Firebase, R2, local static paths).
 */
export function extractSupabaseStoragePathFromUrl(url: string): string {
  return extractPathFromUrl(url, SUPABASE_URL, SUPABASE_BUCKET_NAME);
}

function validateFileBeforeUpload(
  storagePath: string,
  sizeBytes: number,
  contentType: string
): { normalizedPath: string; objectKey: string; category: StorageCategory } {
  const normalized = normalizeStoragePath(storagePath, SUPABASE_BUCKET_NAME);
  if (!normalized.ok) {
    throw new StorageServiceError('storage/invalid-path', normalized.errorAr);
  }

  const parsed = normalized.value;
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    throw new StorageServiceError('storage/empty-file', 'الملف فارغ أو تالف.');
  }

  const isPdfPath =
    parsed.category === 'books' &&
    (parsed.subfolder === 'pdf' || /\.pdf$/i.test(parsed.fileName));

  if (isPdfPath) {
    if (contentType !== 'application/pdf') {
      throw new StorageServiceError(
        'storage/invalid-type',
        'يجب أن يكون نوع المحتوى application/pdf.'
      );
    }
    if (!/\.pdf$/i.test(parsed.fileName)) {
      throw new StorageServiceError('storage/invalid-type', 'امتداد الملف يجب أن يكون .pdf.');
    }
    if (sizeBytes > MAX_PDF_BYTES) {
      throw new StorageServiceError(
        'storage/quota-exceeded',
        'حجم ملف PDF يتجاوز الحد الأقصى المسموح به للرفعات الجديدة (45 ميجابايت) للبقاء ضمن حدود الخطة المجانية.'
      );
    }
    return {
      normalizedPath: parsed.path,
      objectKey: toSafeStorageObjectKey(parsed.path),
      category: parsed.category,
    };
  }

  if (!IMAGE_MIME_RE.test(contentType)) {
    throw new StorageServiceError(
      'storage/invalid-type',
      'صيغة الصورة غير مدعومة. يُسمح فقط بـ WebP أو JPEG أو PNG.'
    );
  }
  if (!/\.(webp|jpg|jpeg|png)$/i.test(parsed.fileName)) {
    throw new StorageServiceError('storage/invalid-type', 'امتداد الصورة غير مدعوم.');
  }
  if (sizeBytes > MAX_IMAGE_BYTES) {
    throw new StorageServiceError(
      'storage/quota-exceeded',
      'حجم الصورة يتجاوز الحد الأقصى المسموح به (15 ميجابايت).'
    );
  }

  return {
    normalizedPath: parsed.path,
    objectKey: toSafeStorageObjectKey(parsed.path),
    category: parsed.category,
  };
}

function logStorageDiagnostic(details: Record<string, unknown>): void {
  // Safe non-sensitive diagnostics only — NEVER log token values, API keys, or secrets.
  console.warn('[supabaseStorage] diagnostic', details);
}

function isRetryableAuthError(err: unknown): boolean {
  const code = String((err as { code?: unknown } | null)?.code || '');
  return (
    code === 'storage/token-expired' ||
    code === 'storage/invalid-token' ||
    code === 'storage/invalid-signature'
  );
}

async function getFirebaseIdToken(
  required: boolean,
  forceRefresh: boolean = false
): Promise<string | null> {
  try {
    const { token } = await getFreshFirebaseIdToken({ required, forceRefresh });
    return token;
  } catch (err) {
    if (err instanceof FirebaseAuthTokenError) {
      logStorageDiagnostic({
        hasCurrentUser: Boolean(auth.currentUser),
        tokenAttached: false,
        errorCode: err.code,
        forceRefresh,
      });
      if (err.code === 'auth/not-signed-in') {
        throw new StorageServiceError('storage/not-signed-in', err.message, 401);
      }
      if (err.code === 'auth/email-not-verified') {
        throw new StorageServiceError('storage/email-not-verified', err.message, 403);
      }
      throw new StorageServiceError('storage/token-expired', err.message, 401);
    }
    if (required) {
      throw new StorageServiceError(
        'storage/token-expired',
        'تعذر تحديث رمز التحقق من Firebase Auth. تحقق من الاتصال بالإنترنت ثم أعد المحاولة.',
        401
      );
    }
    return null;
  }
}

function buildEdgeJsonHeaders(firebaseToken: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (SUPABASE_ANON_KEY) {
    headers.apikey = SUPABASE_ANON_KEY;
  }
  if (firebaseToken) {
    headers.Authorization = `Bearer ${firebaseToken}`;
  }
  return headers;
}

function mapEdgeErrorResponse(
  status: number,
  body: Record<string, unknown> | null,
  sbErrorCodeHeader: string | null,
  diagMeta?: { hasAuthHeader: boolean; retried?: boolean }
): StorageServiceError {
  const serverCode = String(body?.code || sbErrorCodeHeader || '').trim();
  const serverError = String(body?.error || body?.message || '').trim();

  logStorageDiagnostic({
    hasCurrentUser: Boolean(auth.currentUser),
    hasAuthHeader: diagMeta?.hasAuthHeader ?? false,
    tokenAttached: diagMeta?.hasAuthHeader ?? false,
    httpStatus: status,
    errorCode: serverCode || 'none',
    retried: Boolean(diagMeta?.retried),
  });

  if (
    serverCode === 'UNAUTHORIZED_INVALID_JWT_FORMAT' ||
    serverCode === 'UNAUTHORIZED_NO_AUTH_HEADER'
  ) {
    return new StorageServiceError(
      'storage/gateway-jwt',
      'رفضت بوابة Supabase رمز Firebase. يجب نشر دالة library-storage بخيار verify_jwt = false (--no-verify-jwt).',
      status
    );
  }

  if (
    serverCode === 'PGRST125' ||
    /invalid path specified in request url/i.test(serverError)
  ) {
    return new StorageServiceError(
      'PGRST125',
      'مسار طلب Supabase غير صالح (Invalid path specified in request URL). تحقق من عدم وجود شرطة مائلة أو مسار إضافي في SUPABASE_URL وأن دالة library-storage منشورة بأحدث نسخة.',
      status
    );
  }

  if (serverCode === 'firebase_config_error') {
    return new StorageServiceError(
      'storage/firebase-config-error',
      serverError || 'خطأ في إعدادات Firebase داخل أسرار Supabase Edge Function.',
      status
    );
  }
  if (serverCode === 'missing_auth_header') {
    return new StorageServiceError(
      'storage/missing-auth-header',
      serverError || 'لم يصل رمز التحقق (Authorization: Bearer) إلى دالة library-storage.',
      status
    );
  }
  if (serverCode === 'invalid_audience') {
    return new StorageServiceError(
      'storage/invalid-audience',
      serverError || 'عدم تطابق FIREBASE_PROJECT_ID (audience) مع إعدادات دالة library-storage.',
      status
    );
  }
  if (serverCode === 'invalid_issuer') {
    return new StorageServiceError(
      'storage/invalid-issuer',
      serverError || 'عدم تطابق مصدر رمز Firebase (issuer) مع إعدادات دالة library-storage.',
      status
    );
  }
  if (serverCode === 'token_expired') {
    return new StorageServiceError(
      'storage/token-expired',
      serverError || 'انتهت صلاحية رمز التحقق المؤقت ولم ينجح تجديده تلقائياً.',
      status
    );
  }
  if (serverCode === 'invalid_signature') {
    return new StorageServiceError(
      'storage/invalid-signature',
      serverError || 'توقيع رمز Firebase ID Token غير صالح.',
      status
    );
  }
  if (serverCode === 'invalid_token' || serverCode === 'malformed_token' || serverCode === 'user_disabled') {
    return new StorageServiceError(
      'storage/invalid-token',
      serverError || 'تعذر قبول رمز التحقق من Firebase.',
      status
    );
  }
  if (serverCode === 'email_not_verified') {
    return new StorageServiceError(
      'storage/email-not-verified',
      serverError || 'يجب أن يكون حساب Google موثّقاً بالبريد الإلكتروني.',
      403
    );
  }

  if (status === 401) {
    return new StorageServiceError(
      'storage/unauthenticated',
      serverError || 'تعذر التحقق من هوية حساب Google لدى دالة library-storage.',
      401
    );
  }
  if (status === 403) {
    return new StorageServiceError(
      'storage/unauthorized',
      serverError || 'ليس لديك صلاحية لتنفيذ هذه العملية على ملفات المكتبة.',
      403
    );
  }
  if (status === 413) {
    return new StorageServiceError(
      'storage/quota-exceeded',
      serverError || 'حجم الملف يتجاوز الحد المسموح به.',
      413
    );
  }
  if (status === 404) {
    return new StorageServiceError(
      'storage/object-not-found',
      serverError || 'الملف غير موجود في التخزين.',
      404
    );
  }
  if (status >= 500) {
    return new StorageServiceError(
      'storage/server-error',
      serverError || `حدث خطأ داخلي في خدمة تخزين Supabase (HTTP ${status}).`,
      status
    );
  }
  return new StorageServiceError(
    serverCode || 'storage/unknown',
    serverError || `تعذر إتمام عملية التخزين (HTTP ${status}).`,
    status
  );
}

async function callEdgeFunction<T>(
  payload: Record<string, unknown>,
  options: { requireAuth: boolean; signal?: AbortSignal },
  hasRetried: boolean = false
): Promise<T> {
  if (!isSupabaseStorageConfigured()) {
    throw new StorageServiceError(
      'storage/config-missing',
      'إعدادات رابط Supabase غير مكتملة.'
    );
  }

  const firebaseToken = await getFirebaseIdToken(options.requireAuth, hasRetried);
  const url = getSupabaseEdgeFunctionUrl();

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: buildEdgeJsonHeaders(firebaseToken),
      body: JSON.stringify(payload),
      signal: options.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new StorageServiceError('storage/canceled', 'تم إلغاء الطلب.');
    }
    throw new StorageServiceError(
      'storage/network-error',
      'تعذر الاتصال بخدمة تخزين Supabase. تحقق من الإنترنت وإعدادات CORS/CSP.'
    );
  }

  let body: Record<string, unknown> | null = null;
  try {
    body = (await response.json()) as Record<string, unknown>;
  } catch {
    body = null;
  }

  if (!response.ok) {
    const mappedErr = mapEdgeErrorResponse(
      response.status,
      body,
      response.headers.get('sb-error-code'),
      { hasAuthHeader: Boolean(firebaseToken), retried: hasRetried }
    );
    if (
      options.requireAuth &&
      !hasRetried &&
      auth.currentUser &&
      isRetryableAuthError(mappedErr)
    ) {
      return callEdgeFunction<T>(payload, options, true);
    }
    throw mappedErr;
  }

  return (body ?? {}) as T;
}

/**
 * Fetches short-lived Signed Read URLs for one or more canonical Supabase paths.
 * Uses an in-memory TTL cache and coalesces duplicate requests.
 */
export async function signSupabaseReadUrls(
  paths: string[],
  expiresInSeconds: number = DEFAULT_READ_EXPIRES_SECONDS
): Promise<Map<string, string>> {
  const ownerUid = syncSignedUrlCacheOwner();
  const result = new Map<string, string>();
  const now = Date.now();
  const missing: string[] = [];

  for (const raw of paths) {
    const clean = resolveCanonicalStoragePath(raw, SUPABASE_URL, SUPABASE_BUCKET_NAME);
    if (!clean) continue;
    const cached = signedUrlCache.get(clean);
    if (cached && cached.expiresAtMs - CACHE_SAFETY_MARGIN_MS > now) {
      result.set(clean, cached.url);
    } else if (!missing.includes(clean)) {
      missing.push(clean);
    }
  }

  if (missing.length === 0) return result;

  // Chunk into batches of 100 paths per Edge Function call
  const chunkSize = 100;
  for (let i = 0; i < missing.length; i += chunkSize) {
    const chunk = missing.slice(i, i + chunkSize);
    const cacheKey = `${ownerUid}:${chunk.join(',')}`;

    let promise = inFlightSignRequests.get(cacheKey);
    if (!promise) {
      promise = (async () => {
        const map = new Map<string, string>();
        try {
          const res = await callEdgeFunction<{
            urls?: Record<string, string>;
            expiresIn?: number;
          }>(
            {
              action: 'sign-read',
              paths: chunk,
              expiresIn: expiresInSeconds,
            },
            { requireAuth: false }
          );
          const ttlMs =
            (typeof res.expiresIn === 'number' && res.expiresIn > 0
              ? res.expiresIn
              : expiresInSeconds) * 1000;
          const urls = res.urls || {};
          const stillSameUser = (auth.currentUser?.uid || 'anon') === ownerUid;
          for (const [p, signedUrl] of Object.entries(urls)) {
            const normKey =
              resolveCanonicalStoragePath(p, SUPABASE_URL, SUPABASE_BUCKET_NAME) || p.trim();
            if (typeof signedUrl === 'string' && signedUrl.startsWith('https://')) {
              if (stillSameUser) {
                signedUrlCache.set(normKey, {
                  url: signedUrl,
                  expiresAtMs: Date.now() + ttlMs,
                });
              }
              map.set(normKey, signedUrl);
            }
          }
        } catch (err) {
          const code = String((err as { code?: unknown } | null)?.code || 'storage/sign-read-failed');
          const status = Number((err as { status?: unknown } | null)?.status || 0) || undefined;
          logStorageDiagnostic({ action: 'sign-read', errorCode: code, httpStatus: status, pathCount: chunk.length });
        }
        return map;
      })().finally(() => {
        inFlightSignRequests.delete(cacheKey);
      });
      inFlightSignRequests.set(cacheKey, promise);
    }

    const batchMap = await promise;
    batchMap.forEach((url, path) => result.set(path, url));
  }

  return result;
}

export async function signSupabaseReadUrl(
  storagePath: string,
  expiresInSeconds: number = DEFAULT_READ_EXPIRES_SECONDS
): Promise<string> {
  const clean = resolveCanonicalStoragePath(storagePath, SUPABASE_URL, SUPABASE_BUCKET_NAME);
  if (!clean) return '';
  const map = await signSupabaseReadUrls([clean], expiresInSeconds);
  return map.get(clean) || '';
}

/**
 * Re-signs an expired Supabase Storage URL (or canonical Storage Path) without re-uploading the file.
 */
export async function refreshExpiredSignedUrl(
  urlOrPath: string,
  expiresInSeconds: number = DEFAULT_READ_EXPIRES_SECONDS
): Promise<string> {
  const clean = resolveCanonicalStoragePath(urlOrPath, SUPABASE_URL, SUPABASE_BUCKET_NAME);
  if (!clean) return '';
  invalidateSignedUrlCache(clean);
  return signSupabaseReadUrl(clean, expiresInSeconds);
}

export type SignedUrlRefreshResult = {
  url: string;
  status: 'ok' | 'unauthorized' | 'forbidden' | 'error';
  code?: string;
};

/**
 * Re-signs a single Supabase Storage URL or canonical path with explicit auth/entitlement status.
 * Used by FlipBook and PdfPageRenderer so expired 15-min URLs renew smoothly while 401/403 stops retrying immediately.
 */
export async function refreshSignedReadUrlWithStatus(
  urlOrPath: string,
  expiresInSeconds: number = DEFAULT_READ_EXPIRES_SECONDS
): Promise<SignedUrlRefreshResult> {
  const clean = resolveCanonicalStoragePath(urlOrPath, SUPABASE_URL, SUPABASE_BUCKET_NAME);
  if (!clean) {
    return { url: '', status: 'error', code: 'storage/invalid-path' };
  }
  const ownerUid = syncSignedUrlCacheOwner();
  invalidateSignedUrlCache(clean);
  const clampedTtl = Math.max(
    60,
    Math.min(DEFAULT_READ_EXPIRES_SECONDS, Math.floor(expiresInSeconds || DEFAULT_READ_EXPIRES_SECONDS))
  );
  try {
    const res = await callEdgeFunction<{
      urls?: Record<string, string>;
      expiresIn?: number;
    }>(
      {
        action: 'sign-read',
        paths: [clean],
        expiresIn: clampedTtl,
      },
      { requireAuth: false }
    );
    const signedUrl = (res.urls?.[clean] || '').trim();
    if (!signedUrl || !signedUrl.startsWith('https://')) {
      return { url: '', status: 'forbidden', code: 'storage/forbidden' };
    }
    const ttlMs =
      (typeof res.expiresIn === 'number' && res.expiresIn > 0
        ? Math.min(res.expiresIn, DEFAULT_READ_EXPIRES_SECONDS)
        : clampedTtl) * 1000;
    if ((auth.currentUser?.uid || 'anon') === ownerUid) {
      signedUrlCache.set(clean, {
        url: signedUrl,
        expiresAtMs: Date.now() + ttlMs,
      });
    }
    return { url: signedUrl, status: 'ok' };
  } catch (err) {
    const svcErr = err instanceof StorageServiceError ? err : null;
    if (
      svcErr?.status === 401 ||
      svcErr?.code === 'storage/unauthenticated' ||
      svcErr?.code === 'storage/token-expired' ||
      svcErr?.code === 'storage/invalid-token' ||
      svcErr?.code === 'storage/invalid-signature'
    ) {
      return { url: '', status: 'unauthorized', code: svcErr?.code };
    }
    if (svcErr?.status === 403 || svcErr?.code === 'storage/unauthorized') {
      return { url: '', status: 'forbidden', code: svcErr?.code };
    }
    return { url: '', status: 'error', code: svcErr?.code || 'storage/unknown' };
  }
}

export function invalidateSignedUrlCache(storagePath?: string): void {
  if (!storagePath) {
    signedUrlCache.clear();
    signedUrlCacheOwnerUid = auth.currentUser?.uid || 'anon';
    return;
  }
  const clean = resolveCanonicalStoragePath(storagePath, SUPABASE_URL, SUPABASE_BUCKET_NAME);
  signedUrlCache.delete(clean || storagePath.trim());
}

/** Evicts all cached signed URLs belonging to one book, including its cover assets. */
/**
 * Evicts all cached signed URLs belonging to one book, including protected
 * content and cover assets, and removes matching in-flight signing requests.
 */
export function invalidateSignedUrlCacheByBook(bookId: string): void {
  const safeId = String(bookId || '').trim();
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(safeId)) return;

  const prefixes = [`books/${safeId}/`, `covers/${safeId}/`];

  for (const key of Array.from(signedUrlCache.keys())) {
    if (prefixes.some((prefix) => key.startsWith(prefix))) {
      signedUrlCache.delete(key);
    }
  }

  for (const key of Array.from(inFlightSignRequests.keys())) {
    if (prefixes.some((prefix) => key.includes(prefix))) {
      inFlightSignRequests.delete(key);
    }
  }
}

/**
 * Unified upload helper for `covers`, `authors`, and `books` through `library-storage` Edge Function:
 * - Default (all images & PDFs <= 25 MB): sends `FormData` (`file`, `category`, `path`, `contentType`)
 *   with `Authorization: Bearer <firebaseIdToken>`. Never converts FormData to JSON and never sets
 *   `Content-Type` manually so the browser injects the proper multipart boundary.
 * - Large PDFs (> 25 MB, up to 45 MB): requests a short-lived Signed Upload URL from `library-storage`
 *   and streams directly via PUT to stay within Edge Function memory limits.
 * - Always validates the Edge Function response and keeps canonical Storage Path separate from Signed URLs.
 */
export function uploadFileToSupabaseStorage(
  storagePath: string,
  fileOrBlob: File | Blob,
  contentType: string,
  onProgress?: (percent: number, info?: SupabaseUploadProgressInfo) => void
): SupabaseUploadHandle {
  const safeContentType = (contentType || fileOrBlob.type || '').trim().toLowerCase();
  const totalBytes = fileOrBlob.size || 0;

  let canceled = false;
  let activeAbortController: AbortController | null = null;
  let activeXhr: XMLHttpRequest | null = null;

  const promise = (async (): Promise<SupabaseUploadResult> => {
    const { objectKey, category } = validateFileBeforeUpload(
      storagePath,
      totalBytes,
      safeContentType
    );

    if (!isSupabaseStorageConfigured()) {
      throw new StorageServiceError(
        'storage/config-missing',
        'إعدادات رابط Supabase غير مكتملة.'
      );
    }

    if (onProgress) {
      onProgress(1, { percent: 1, bytesTransferred: 0, totalBytes, state: 'running' });
    }

    const isLargePdf = safeContentType === 'application/pdf' && totalBytes > MAX_FORMDATA_PDF_BYTES;
    let finalStoragePath = objectKey;
    let downloadUrl = '';
    let readExpiresIn = DEFAULT_READ_EXPIRES_SECONDS;

    if (!isLargePdf) {
      /* ---------------- Unified FormData Upload via Edge Function ---------------- */
      const sendFormDataOnce = async (forceRefresh: boolean) => {
        const firebaseToken = await getFirebaseIdToken(true, forceRefresh);
        if (canceled) {
          throw new StorageServiceError('storage/canceled', 'تم إلغاء رفع الملف.');
        }

        const fileName =
          fileOrBlob instanceof File && fileOrBlob.name
            ? fileOrBlob.name
            : objectKey.split('/').pop() || 'file';

        const formData = new FormData();
        formData.append('file', fileOrBlob, fileName);
        formData.append('category', category || inferStorageCategory(objectKey));
        formData.append('path', objectKey);
        formData.append('contentType', safeContentType);

        return new Promise<{
          storagePath?: string;
          path?: string;
          signedUrl?: string;
          downloadUrl?: string;
          expiresIn?: number;
        }>((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          activeXhr = xhr;
          xhr.open('POST', getSupabaseEdgeFunctionUrl(), true);
          if (SUPABASE_ANON_KEY) {
            xhr.setRequestHeader('apikey', SUPABASE_ANON_KEY);
          }
          if (firebaseToken) {
            xhr.setRequestHeader('Authorization', `Bearer ${firebaseToken}`);
          }
          // IMPORTANT: never set Content-Type manually for FormData.

          xhr.upload.onprogress = (evt) => {
            if (!evt.lengthComputable || !onProgress) return;
            const pct = Math.min(99, Math.max(1, Math.round((evt.loaded / evt.total) * 100)));
            onProgress(pct, {
              percent: pct,
              bytesTransferred: evt.loaded,
              totalBytes: evt.total,
              state: 'running',
            });
          };

          xhr.onload = () => {
            activeXhr = null;
            let parsedBody: Record<string, unknown> | null = null;
            try {
              parsedBody = JSON.parse(xhr.responseText || '{}') as Record<string, unknown>;
            } catch {
              parsedBody = null;
            }
            if (xhr.status >= 200 && xhr.status < 300) {
              resolve((parsedBody ?? {}) as {
                storagePath?: string;
                path?: string;
                signedUrl?: string;
                downloadUrl?: string;
                expiresIn?: number;
              });
            } else {
              reject(
                mapEdgeErrorResponse(
                  xhr.status,
                  parsedBody,
                  xhr.getResponseHeader('sb-error-code'),
                  { hasAuthHeader: Boolean(firebaseToken), retried: forceRefresh }
                )
              );
            }
          };

          xhr.onerror = () => {
            activeXhr = null;
            reject(
              new StorageServiceError(
                'storage/network-error',
                'انقطع الاتصال أثناء رفع الملف إلى خدمة library-storage. تحقق من الإنترنت وإعدادات CORS.'
              )
            );
          };

          xhr.onabort = () => {
            activeXhr = null;
            reject(new StorageServiceError('storage/canceled', 'تم إلغاء رفع الملف.'));
          };

          xhr.send(formData);
        });
      };

      let uploadRes: {
        storagePath?: string;
        path?: string;
        signedUrl?: string;
        downloadUrl?: string;
        expiresIn?: number;
      };
      try {
        uploadRes = await sendFormDataOnce(false);
      } catch (err) {
        if (!canceled && auth.currentUser && isRetryableAuthError(err)) {
          // Single retry with forced fresh Firebase ID Token (never loops, never signs user out).
          uploadRes = await sendFormDataOnce(true);
        } else {
          throw err;
        }
      }

      const returnedPath = (uploadRes.storagePath || uploadRes.path || objectKey).trim();
      const validatedReturned = normalizeStoragePath(returnedPath, SUPABASE_BUCKET_NAME);
      if (!validatedReturned.ok) {
        throw new StorageServiceError(
          'storage/invalid-path',
          'أرجعت خدمة التخزين مساراً غير صالح. لن يتم حفظ السجل لحماية البيانات.'
        );
      }
      finalStoragePath = validatedReturned.value.path;
      downloadUrl = (uploadRes.downloadUrl || uploadRes.signedUrl || '').trim();
      if (typeof uploadRes.expiresIn === 'number' && uploadRes.expiresIn > 0) {
        readExpiresIn = uploadRes.expiresIn;
      }
    } else {
      /* ---------------- Large PDF (> 25 MB): Signed PUT Upload ---------------- */
      activeAbortController = new AbortController();
      const createRes = await callEdgeFunction<{
        signedUrl?: string;
        path?: string;
        storagePath?: string;
      }>(
        {
          action: 'create-upload-url',
          path: objectKey,
          contentType: safeContentType,
          sizeBytes: totalBytes,
        },
        { requireAuth: true, signal: activeAbortController.signal }
      );
      activeAbortController = null;

      if (canceled) {
        throw new StorageServiceError('storage/canceled', 'تم إلغاء رفع الملف.');
      }

      const signedUploadUrl = (createRes.signedUrl || '').trim();
      if (!signedUploadUrl || !signedUploadUrl.startsWith('https://')) {
        throw new StorageServiceError(
          'storage/unknown',
          'لم تُرجع خدمة التخزين رابط رفع صالحاً.'
        );
      }

      const returnedPath = (createRes.storagePath || createRes.path || objectKey).trim();
      const validatedReturned = normalizeStoragePath(returnedPath, SUPABASE_BUCKET_NAME);
      finalStoragePath = validatedReturned.ok ? validatedReturned.value.path : objectKey;

      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        activeXhr = xhr;
        xhr.open('PUT', signedUploadUrl, true);
        xhr.setRequestHeader('Content-Type', safeContentType);
        xhr.setRequestHeader('x-upsert', 'true');
        xhr.setRequestHeader('cache-control', '31536000');

        xhr.upload.onprogress = (evt) => {
          if (!evt.lengthComputable || !onProgress) return;
          const pct = Math.min(99, Math.max(1, Math.round((evt.loaded / evt.total) * 100)));
          onProgress(pct, {
            percent: pct,
            bytesTransferred: evt.loaded,
            totalBytes: evt.total,
            state: 'running',
          });
        };

        xhr.onload = () => {
          activeXhr = null;
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve();
          } else if (xhr.status === 413) {
            reject(
              new StorageServiceError(
                'storage/quota-exceeded',
                'حجم الملف يتجاوز الحد المسموح به في حاوية التخزين.',
                413
              )
            );
          } else if (xhr.status === 401 || xhr.status === 403) {
            reject(
              new StorageServiceError(
                'storage/unauthorized',
                'انتهت صلاحية رابط الرفع أو رُفضت العملية من Supabase Storage.',
                xhr.status
              )
            );
          } else {
            let parsedBody: Record<string, unknown> | null = null;
            try {
              parsedBody = JSON.parse(xhr.responseText || '{}') as Record<string, unknown>;
            } catch {
              parsedBody = null;
            }
            reject(mapEdgeErrorResponse(xhr.status, parsedBody, null));
          }
        };

        xhr.onerror = () => {
          activeXhr = null;
          reject(
            new StorageServiceError(
              'storage/network-error',
              'انقطع الاتصال أثناء رفع الملف إلى Supabase Storage.'
            )
          );
        };

        xhr.onabort = () => {
          activeXhr = null;
          reject(new StorageServiceError('storage/canceled', 'تم إلغاء رفع الملف.'));
        };

        xhr.send(fileOrBlob);
      });
    }

    if (canceled) {
      throw new StorageServiceError('storage/canceled', 'تم إلغاء رفع الملف.');
    }

    invalidateSignedUrlCache(finalStoragePath);

    if (!downloadUrl || !downloadUrl.startsWith('https://')) {
      const readRes = await callEdgeFunction<{
        urls?: Record<string, string>;
        expiresIn?: number;
      }>(
        {
          action: 'sign-read',
          paths: [finalStoragePath],
          expiresIn: DEFAULT_READ_EXPIRES_SECONDS,
        },
        { requireAuth: true }
      );
      downloadUrl = (readRes.urls?.[finalStoragePath] || '').trim();
      if (typeof readRes.expiresIn === 'number' && readRes.expiresIn > 0) {
        readExpiresIn = readRes.expiresIn;
      }
    }

    if (!downloadUrl || !downloadUrl.startsWith('https://')) {
      throw new StorageServiceError(
        'storage/unknown',
        'تم رفع الملف لكن تعذر إنشاء رابط قراءة آمن له.'
      );
    }

    syncSignedUrlCacheOwner();
    signedUrlCache.set(finalStoragePath, {
      url: downloadUrl,
      expiresAtMs: Date.now() + readExpiresIn * 1000,
    });

    if (onProgress) {
      onProgress(100, {
        percent: 100,
        bytesTransferred: totalBytes,
        totalBytes,
        state: 'success',
      });
    }

    return {
      downloadUrl,
      storagePath: finalStoragePath,
      category,
      sizeBytes: totalBytes,
    };
  })().catch((err) => {
    if (onProgress) {
      const code = String((err as { code?: unknown } | null)?.code || '');
      onProgress(0, {
        percent: 0,
        bytesTransferred: 0,
        totalBytes,
        state: code === 'storage/canceled' ? 'canceled' : 'error',
      });
    }
    throw err;
  });

  return {
    promise,
    pause: () => false,
    resume: () => false,
    cancel: () => {
      canceled = true;
      try {
        activeAbortController?.abort();
      } catch {
        // ignore abort error
      }
      try {
        activeXhr?.abort();
      } catch {
        // ignore xhr abort error
      }
    },
  };
}

/**
 * Deletes a file from the private Supabase Storage bucket via `library-storage`.
 * Strictly requires a canonical Storage Path (extracts automatically only if a valid Supabase URL is supplied).
 * Throws on non-404 errors so callers can surface clear warnings without silently losing data.
 */
export async function deleteFileFromSupabaseStorage(storagePathOrUrl: string): Promise<boolean> {
  const canonicalPath = resolveCanonicalStoragePath(
    storagePathOrUrl,
    SUPABASE_URL,
    SUPABASE_BUCKET_NAME
  );
  if (!canonicalPath) return false;

  try {
    await callEdgeFunction(
      { action: 'delete', path: canonicalPath },
      { requireAuth: true }
    );
    invalidateSignedUrlCache(canonicalPath);
    return true;
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code === 'storage/object-not-found') {
      invalidateSignedUrlCache(canonicalPath);
      return true;
    }
    console.warn('Could not delete Supabase storage object:', canonicalPath, code || 'error');
    throw err;
  }
}

export interface BatchUploadUrlRequestItem {
  path: string;
  contentType: string;
  sizeBytes: number;
}

export interface BatchUploadUrlResponseItem {
  signedUrl: string;
  token?: string;
  path: string;
  storagePath: string;
  category: StorageCategory;
}

export type BatchUploadUrlsResult =
  | { supported: true; items: BatchUploadUrlResponseItem[] }
  | { supported: false };

/**
 * Requests signed direct-PUT upload URLs for up to 50 images in ONE Edge Function call
 * (one Firebase token + Firestore RBAC verification per batch instead of per file).
 * Returns `{ supported: false }` only if the deployed Edge Function does not yet expose
 * `create-upload-urls` (HTTP 400 "إجراء غير معروف"), allowing safe FormData fallback.
 * Auth/permission failures (401/403) always throw immediately (fail closed).
 */
export async function createBatchUploadUrls(
  items: BatchUploadUrlRequestItem[],
  signal?: AbortSignal
): Promise<BatchUploadUrlsResult> {
  if (items.length === 0) return { supported: true, items: [] };
  if (items.length > 50) {
    throw new StorageServiceError(
      'storage/batch-too-large',
      'الحد الأقصى لطلبات روابط الرفع المجمّعة هو 50 ملفاً.'
    );
  }

  const normalizedItems = items.map((item) => {
    const safeType = (item.contentType || '').trim().toLowerCase();
    const { objectKey } = validateFileBeforeUpload(item.path, item.sizeBytes, safeType);
    return {
      path: objectKey,
      contentType: safeType,
      sizeBytes: item.sizeBytes,
    };
  });

  try {
    const res = await callEdgeFunction<{ items?: BatchUploadUrlResponseItem[] }>(
      { action: 'create-upload-urls', items: normalizedItems },
      { requireAuth: true, signal }
    );
    const out = Array.isArray(res.items) ? res.items : [];
    if (out.length !== normalizedItems.length) {
      return { supported: false };
    }
    return { supported: true, items: out };
  } catch (err) {
    if (err instanceof StorageServiceError) {
      if (
        err.status === 400 &&
        /إجراء غير معروف|unknown action/i.test(err.message || '')
      ) {
        return { supported: false };
      }
    }
    throw err;
  }
}

/**
 * Uploads an image Blob directly to a short-lived Supabase Signed Upload URL via PUT,
 * bypassing Edge Function CPU/memory limits and eliminating redundant per-file RBAC checks.
 */
export function uploadBlobToSignedUrl(
  signedUploadUrl: string,
  fileOrBlob: File | Blob,
  contentType: string,
  options?: {
    onProgress?: (percent: number) => void;
    signal?: AbortSignal;
  }
): Promise<void> {
  const safeContentType = (contentType || fileOrBlob.type || 'image/webp').trim().toLowerCase();
  if (!signedUploadUrl || !signedUploadUrl.startsWith('https://')) {
    return Promise.reject(
      new StorageServiceError('storage/unknown', 'رابط الرفع المؤقت غير صالح.')
    );
  }

  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const onAbort = () => {
      try {
        xhr.abort();
      } catch {
        // ignore abort errors
      }
    };
    if (options?.signal) {
      if (options.signal.aborted) {
        reject(new StorageServiceError('storage/canceled', 'تم إلغاء رفع الملف.'));
        return;
      }
      options.signal.addEventListener('abort', onAbort, { once: true });
    }

    const cleanup = () => {
      options?.signal?.removeEventListener('abort', onAbort);
    };

    xhr.open('PUT', signedUploadUrl, true);
    xhr.setRequestHeader('Content-Type', safeContentType);
    xhr.setRequestHeader('x-upsert', 'true');
    xhr.setRequestHeader('cache-control', '31536000');

    xhr.upload.onprogress = (evt) => {
      if (!evt.lengthComputable || !options?.onProgress) return;
      const pct = Math.min(99, Math.max(1, Math.round((evt.loaded / evt.total) * 100)));
      options.onProgress(pct);
    };

    xhr.onload = () => {
      cleanup();
      if (xhr.status >= 200 && xhr.status < 300) {
        options?.onProgress?.(100);
        resolve();
      } else if (xhr.status === 413) {
        reject(
          new StorageServiceError(
            'storage/quota-exceeded',
            'حجم الملف يتجاوز الحد المسموح به في حاوية التخزين.',
            413
          )
        );
      } else if (xhr.status === 401 || xhr.status === 403) {
        reject(
          new StorageServiceError(
            'storage/unauthorized',
            'انتهت صلاحية رابط الرفع أو رُفضت العملية من Supabase Storage.',
            xhr.status
          )
        );
      } else {
        let parsedBody: Record<string, unknown> | null = null;
        try {
          parsedBody = JSON.parse(xhr.responseText || '{}') as Record<string, unknown>;
        } catch {
          parsedBody = null;
        }
        reject(mapEdgeErrorResponse(xhr.status, parsedBody, null));
      }
    };

    xhr.onerror = () => {
      cleanup();
      reject(
        new StorageServiceError(
          'storage/network-error',
          'انقطع الاتصال أثناء رفع الملف إلى Supabase Storage.'
        )
      );
    };

    xhr.onabort = () => {
      cleanup();
      reject(new StorageServiceError('storage/canceled', 'تم إلغاء رفع الملف.'));
    };

    xhr.send(fileOrBlob);
  });
}
