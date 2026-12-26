export const SUPABASE_BUCKET_NAME = 'library-files';
export const DEFAULT_SUPABASE_URL = 'https://tbgjnbmlxpdnegycqeom.supabase.co';

export const STORAGE_CATEGORIES = ['covers', 'authors', 'books'] as const;
export type StorageCategory = (typeof STORAGE_CATEGORIES)[number];

export type StorageSubfolder = 'cover' | 'thumbs' | 'pages' | 'pdf' | null;

export interface ParsedStoragePath {
  path: string;
  category: StorageCategory;
  entityId: string;
  subfolder: StorageSubfolder;
  fileName: string;
}

export type NormalizeStoragePathResult =
  | { ok: true; value: ParsedStoragePath }
  | { ok: false; errorAr: string };

const DANGEROUS_EXT_RE =
  /\.(exe|dll|bat|cmd|sh|ps1|js|mjs|ts|html|htm|svg|php|py|rb|jar|msi|apk)$/i;
const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/;
const FULL_URL_OR_SCHEME_RE = /^(?:https?:|data:|blob:|javascript:|ftp:|file:)/i;
const ENTITY_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const BOOK_SUBFOLDERS = new Set(['cover', 'thumbs', 'pages', 'pdf']);
const API_PATH_SUFFIX_RE = /\/(?:functions|storage|rest|auth)\/v1(?:\/.*)?$/i;

/**
 * Ensures Supabase base URL is always a clean origin without trailing slash
 * or accidental `/rest/v1`, `/storage/v1`, `/functions/v1` path suffixes
 * (which trigger PostgREST/Storage `Invalid path specified in request URL` / PGRST125).
 */
export function normalizeSupabaseBaseUrl(rawUrl: string | null | undefined): string {
  const input = (rawUrl || '').trim();
  if (!input) return '';
  try {
    const withScheme = /^https?:\/\//i.test(input) ? input : '';
    if (!withScheme) return '';
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    const cleanedPath = parsed.pathname.replace(API_PATH_SUFFIX_RE, '').replace(/\/+$/, '');
    return `${parsed.origin}${cleanedPath}`;
  } catch {
    return input.replace(API_PATH_SUFFIX_RE, '').replace(/\/+$/, '');
  }
}

/**
 * Decodes percent-encoding at most once so callers never accidentally double-decode
 * or double-encode storage paths.
 */
export function decodePathOnce(raw: string): string {
  if (!raw || !raw.includes('%')) return raw;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/**
 * Encodes each path segment once for URL contexts without touching `/`.
 */
export function encodeStoragePathSegments(storagePath: string): string {
  const clean = decodePathOnce((storagePath || '').trim()).replace(/^\/+/, '');
  return clean
    .split('/')
    .filter((seg) => seg.length > 0)
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

/**
 * Sanitizes a single filename while preserving Arabic letters, spaces, digits, dots, underscores, and dashes.
 */
export function sanitizeReadableFileName(rawName: string, fallback: string = 'file'): string {
  const decoded = decodePathOnce(String(rawName || '')).trim();
  const base = decoded
    .replace(/[/\\:*?"<>|\u0000-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^\.+/, '')
    .trim();
  return (base || fallback).slice(0, 180);
}

/**
 * Produces a deterministic, ASCII/URL-safe Supabase Storage filename segment while preserving extension.
 * Supabase Storage rejects raw non-ASCII (Arabic) keys on some API gateways; human-readable names
 * are preserved separately in Firestore (`pdfFilename` / `fileName`).
 */
export function toSafeAsciiFileName(rawName: string, fallbackPrefix: string = 'file'): string {
  const clean = sanitizeReadableFileName(rawName, `${fallbackPrefix}.bin`);
  const lastDot = clean.lastIndexOf('.');
  const rawBase = lastDot > 0 ? clean.slice(0, lastDot) : clean;
  const rawExt = lastDot > 0 ? clean.slice(lastDot + 1).toLowerCase().replace(/[^a-z0-9]/g, '') : '';

  const asciiBase = rawBase
    .normalize('NFKD')
    .replace(/[^\x00-\x7F]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, 120);

  const safeBase = asciiBase || fallbackPrefix.toLowerCase().replace(/[^a-z0-9_-]+/g, '-') || 'file';
  return rawExt ? `${safeBase}.${rawExt}` : safeBase;
}

/**
 * Converts a normalized storage path (which may contain spaces or Arabic characters)
 * into a safe ASCII object key for Supabase Storage uploads.
 */
export function toSafeStorageObjectKey(rawPath: string): string {
  const res = normalizeStoragePath(rawPath);
  if (!res.ok) return '';
  const { category, entityId, subfolder, fileName } = res.value;
  const safeFile = toSafeAsciiFileName(fileName, category === 'authors' ? 'photo' : 'file');
  if (category === 'books' && subfolder) {
    return `${category}/${entityId}/${subfolder}/${safeFile}`;
  }
  return `${category}/${entityId}/${safeFile}`;
}

/**
 * Strips any accidental leading slashes or repeated bucket prefixes (`library-files/`).
 */
function stripLeadingBucketPrefix(path: string, bucket: string): string {
  let current = path.replace(/^\/+/, '');
  const prefix = `${bucket}/`;
  while (current.startsWith(prefix)) {
    current = current.slice(prefix.length).replace(/^\/+/, '');
  }
  return current;
}

/**
 * Central validator & normalizer for canonical internal Storage Paths.
 *
 * Accepts:
 * - `covers/{bookId}/{fileName}`          (new canonical covers/thumbs/barcodes)
 * - `authors/{authorId}/{fileName}`       (canonical author photos)
 * - `books/{bookId}/{fileName}`           (direct book asset)
 * - `books/{bookId}/pdf/{fileName}`       (book PDF)
 * - `books/{bookId}/pages/{fileName}`     (rendered book pages)
 * - `books/{bookId}/thumbs/{fileName}`    (thumbnails)
 * - `books/{bookId}/cover/{fileName}`     (backwards-compatible legacy cover path)
 *
 * Rejects full URLs, `..`, backslashes, query/hash fragments, control chars,
 * dangerous extensions, and malformed/empty inputs.
 * Allows spaces and Arabic characters in the filename segment without double-encoding.
 */
export function normalizeStoragePath(
  rawPath: string | null | undefined,
  bucketName: string = SUPABASE_BUCKET_NAME
): NormalizeStoragePathResult {
  if (typeof rawPath !== 'string') {
    return { ok: false, errorAr: 'مسار التخزين مفقود أو غير صالح.' };
  }

  let candidate = decodePathOnce(rawPath.trim());
  if (!candidate) {
    return { ok: false, errorAr: 'مسار التخزين فارغ.' };
  }
  if (FULL_URL_OR_SCHEME_RE.test(candidate)) {
    return { ok: false, errorAr: 'لا يمكن تمرير رابط URL كامل بدلاً من مسار التخزين الداخلي.' };
  }
  if (CONTROL_CHARS_RE.test(candidate)) {
    return { ok: false, errorAr: 'مسار التخزين يحتوي على محارف تحكم غير مسموحة.' };
  }
  if (candidate.includes('?') || candidate.includes('#')) {
    return { ok: false, errorAr: 'مسار التخزين لا يجب أن يحتوي على معلمات رابط أو رموز تجزئة.' };
  }
  if (candidate.includes('\\')) {
    return { ok: false, errorAr: 'مسار التخزين يحتوي على شرطات عكسية غير مسموحة.' };
  }
  if (
    candidate.includes('/storage/v1/') ||
    candidate.includes('/functions/v1/') ||
    candidate.includes('/rest/v1/')
  ) {
    return { ok: false, errorAr: 'مسار التخزين يحتوي على مقطع API غير مسموح.' };
  }

  candidate = candidate.replace(/\/{2,}/g, '/');
  candidate = stripLeadingBucketPrefix(candidate, bucketName);

  if (!candidate || candidate.includes('..') || candidate.endsWith('/')) {
    return { ok: false, errorAr: 'مسار التخزين غير مكتمل أو يحتوي على مسارات تنقل غير مسموحة.' };
  }

  const segments = candidate.split('/').map((s) => s.trim());
  if (segments.some((s) => !s || s === '.' || s === '..')) {
    return { ok: false, errorAr: 'مسار التخزين يحتوي على مجلدات غير صالحة.' };
  }

  const root = segments[0];
  if (root !== 'covers' && root !== 'authors' && root !== 'books') {
    return {
      ok: false,
      errorAr: 'مجلد التخزين يجب أن يبدأ بـ covers أو authors أو books فقط.',
    };
  }

  const entityId = segments[1] || '';
  if (!ENTITY_ID_RE.test(entityId)) {
    return { ok: false, errorAr: 'معرّف الكتاب أو المؤلف داخل مسار التخزين غير صالح.' };
  }

  let subfolder: StorageSubfolder = null;
  let fileName = '';

  if (root === 'books' && segments.length === 4) {
    if (!BOOK_SUBFOLDERS.has(segments[2])) {
      return { ok: false, errorAr: 'المجلد الفرعي داخل books غير مدعوم.' };
    }
    subfolder = segments[2] as StorageSubfolder;
    fileName = segments[3];
  } else if (segments.length === 3) {
    fileName = segments[2];
  } else {
    return { ok: false, errorAr: 'بنية مسار التخزين غير مطابقة للمعيار المعتمد.' };
  }

  if (fileName.length < 1 || fileName.length > 180) {
    return { ok: false, errorAr: 'اسم الملف داخل مسار التخزين طويل جداً أو فارغ.' };
  }
  if (DANGEROUS_EXT_RE.test(fileName)) {
    return { ok: false, errorAr: 'امتداد الملف غير مسموح به لأسباب أمنية.' };
  }

  const canonicalPath =
    root === 'books' && subfolder
      ? `${root}/${entityId}/${subfolder}/${fileName}`
      : `${root}/${entityId}/${fileName}`;

  if (canonicalPath.length > 400) {
    return { ok: false, errorAr: 'مسار التخزين يتجاوز الطول الأقصى المسموح به.' };
  }

  return {
    ok: true,
    value: {
      path: canonicalPath,
      category: root,
      entityId,
      subfolder,
      fileName,
    },
  };
}

export function isSafeStoragePath(rawPath: string | null | undefined): boolean {
  return normalizeStoragePath(rawPath).ok;
}

export function inferStorageCategory(rawPath: string): StorageCategory {
  const res = normalizeStoragePath(rawPath);
  if (res.ok) return res.value.category;
  const trimmed = (rawPath || '').replace(/^\/+/, '');
  if (trimmed.startsWith('authors/')) return 'authors';
  if (trimmed.startsWith('covers/')) return 'covers';
  return 'books';
}

export function buildCanonicalStoragePath(params: {
  category: StorageCategory;
  entityId: string;
  fileName: string;
  subfolder?: Exclude<StorageSubfolder, null>;
  safeAscii?: boolean;
}): string {
  const entityId = (params.entityId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);

  if (!ENTITY_ID_RE.test(entityId)) {
    throw new Error('معرّف الكتاب أو المؤلف غير صالح لإنشاء مسار التخزين.');
  }

  const fileName = params.safeAscii === false
    ? sanitizeReadableFileName(params.fileName, 'file')
    : toSafeAsciiFileName(params.fileName, params.category === 'authors' ? 'photo' : 'file');

  const raw =
    params.category === 'books' && params.subfolder
      ? `${params.category}/${entityId}/${params.subfolder}/${fileName}`
      : `${params.category}/${entityId}/${fileName}`;

  const validated = normalizeStoragePath(raw);
  if (!validated.ok) {
    throw new Error(validated.errorAr);
  }
  return validated.value.path;
}

/**
 * Extracts and validates the internal Storage Path from a Supabase Storage URL
 * (signed, public, authenticated, or signed upload). Never returns a full URL.
 */
export function extractSupabaseStoragePathFromUrl(
  rawUrl: string | null | undefined,
  supabaseBaseUrl: string = DEFAULT_SUPABASE_URL,
  bucketName: string = SUPABASE_BUCKET_NAME
): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed || !/^https?:\/\//i.test(trimmed)) return '';

  try {
    const parsed = new URL(trimmed);
    const normalizedBase = normalizeSupabaseBaseUrl(supabaseBaseUrl);
    if (!normalizedBase) return '';
    const expectedHost = new URL(normalizedBase).host.toLowerCase();
    if (parsed.host.toLowerCase() !== expectedHost) return '';

    const markers = [
      `/storage/v1/object/sign/${bucketName}/`,
      `/storage/v1/object/public/${bucketName}/`,
      `/storage/v1/object/authenticated/${bucketName}/`,
      `/storage/v1/object/upload/sign/${bucketName}/`,
    ];

    for (const marker of markers) {
      const idx = parsed.pathname.indexOf(marker);
      if (idx >= 0) {
        const extracted = decodePathOnce(parsed.pathname.slice(idx + marker.length));
        const normalized = normalizeStoragePath(extracted, bucketName);
        return normalized.ok ? normalized.value.path : '';
      }
    }
  } catch {
    return '';
  }

  return '';
}

/**
 * Resolves either a canonical Storage Path or a Supabase Storage URL into a clean internal Storage Path.
 * Returns empty string for legacy Firebase URLs, external URLs, or malformed values.
 */
export function resolveCanonicalStoragePath(
  pathOrUrl: string | null | undefined,
  supabaseBaseUrl: string = DEFAULT_SUPABASE_URL,
  bucketName: string = SUPABASE_BUCKET_NAME
): string {
  const direct = normalizeStoragePath(pathOrUrl, bucketName);
  if (direct.ok) return direct.value.path;
  return extractSupabaseStoragePathFromUrl(pathOrUrl, supabaseBaseUrl, bucketName);
}
