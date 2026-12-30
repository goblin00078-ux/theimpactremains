import { createClient } from 'npm:@supabase/supabase-js@2';

/**
 * Supabase Edge Function: `library-storage`
 * Mediates ALL privileged storage operations for «مكتبة الأثر» private bucket (`library-files`).
 *
 * Security model:
 * - Gateway `verify_jwt = false` (`--no-verify-jwt`) so Firebase ID Tokens pass into this function.
 * - Mandatory internal verification of Firebase ID Token (claims + server-side Identity Toolkit lookup).
 * - Mandatory real-time RBAC check against named Cloud Firestore database using caller's OWN Bearer token
 *   so Firestore Security Rules (`/systemConfig/ownership` & `/adminRoles/{uid}`) remain the single source of truth.
 * - No Google Service Account private key required; no Supabase secret key ever leaves this runtime.
 * - Private bucket `library-files`: readers receive short-lived Signed URLs only after checking book visibility.
 *
 * Supported operations:
 * 1) `multipart/form-data` POST (unified FormData upload):
 *    - Fields: `file` (File), `category` (`covers` | `authors` | `books`), optional `path`, optional `entityId`.
 *    - Never trusts client-provided bucket or full URLs.
 *    - Returns `{ storagePath, path, signedUrl, downloadUrl, expiresIn, sizeBytes, category }`.
 * 2) `application/json` POST:
 *    - `action: 'create-upload-url'`  (for large PDFs > 25MB up to 45MB via signed PUT)
 *    - `action: 'create-upload-urls'` (batch image upload URLs, up to 50 items per request; single RBAC check)
 *    - `action: 'sign-read'`          (generates short-lived Signed Read URLs with visibility checks)
 *    - `action: 'delete'`             (Admin / Super Admin only; canonical Storage Path required)
 *
 * Canonical Storage Path structure:
 * - `covers/{bookId}/{fileName}`          (book covers, cover thumbs, ISBN barcode images)
 * - `authors/{authorId}/{fileName}`       (author photos)
 * - `books/{bookId}/{fileName}`           (direct book file)
 * - `books/{bookId}/pdf/{fileName}`       (book PDFs)
 * - `books/{bookId}/pages/{fileName}`     (rendered book pages)
 * - `books/{bookId}/thumbs/{fileName}`    (thumbnails)
 * - `books/{bookId}/cover/{fileName}`     (legacy cover path kept for backwards compatibility)
 *
 * Required Edge Function Secrets (configure in Supabase Dashboard -> Edge Functions -> Secrets):
 * - SUPABASE_URL               (auto-provided by Supabase runtime)
 * - SUPABASE_SERVICE_ROLE_KEY  (or SUPABASE_SECRET_KEY)
 * - FIREBASE_API_KEY
 * - FIREBASE_PROJECT_ID        (uplifted-climber-r3zd3)
 * - FIRESTORE_DATABASE_ID      (ai-studio-586a6bd3-c4c1-42f4-8fc3-97de37086931)
 */

const API_PATH_SUFFIX_RE = /\/(?:functions|storage|rest|auth)\/v1(?:\/.*)?$/i;

function normalizeSupabaseBaseUrl(rawUrl: string): string {
  const input = (rawUrl || '').trim();
  if (!input) return '';
  try {
    const parsed = new URL(input);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    const cleanedPath = parsed.pathname.replace(API_PATH_SUFFIX_RE, '').replace(/\/+$/, '');
    return `${parsed.origin}${cleanedPath}`;
  } catch {
    return input.replace(API_PATH_SUFFIX_RE, '').replace(/\/+$/, '');
  }
}

const DEFAULT_FIREBASE_PROJECT_ID = 'uplifted-climber-r3zd3';
const DEFAULT_FIRESTORE_DATABASE_ID = 'ai-studio-586a6bd3-c4c1-42f4-8fc3-97de37086931';
const FIREBASE_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

const SUPABASE_URL = normalizeSupabaseBaseUrl(Deno.env.get('SUPABASE_URL') || '');
const SUPABASE_ADMIN_KEY = (
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ||
  Deno.env.get('SUPABASE_SECRET_KEY') ||
  ''
).trim();
const FIREBASE_API_KEY = (Deno.env.get('FIREBASE_API_KEY') || '').trim();
const FIREBASE_PROJECT_ID = (
  Deno.env.get('FIREBASE_PROJECT_ID') || DEFAULT_FIREBASE_PROJECT_ID
).trim();
const FIRESTORE_DATABASE_ID = (
  Deno.env.get('FIRESTORE_DATABASE_ID') || DEFAULT_FIRESTORE_DATABASE_ID
).trim();
const STORAGE_BUCKET = (Deno.env.get('STORAGE_BUCKET') || 'library-files').trim();

const DEFAULT_ALLOWED_ORIGINS = [
  'https://theimpactremains.goblin00078.workers.dev',
  'https://ais-dev-f7qlu3lkdtf34u546f5wiu-1008149850100.europe-west2.run.app',
  'https://ais-pre-f7qlu3lkdtf34u546f5wiu-1008149850100.europe-west2.run.app',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
];

const EXTRA_ALLOWED_ORIGINS = (Deno.env.get('ALLOWED_ORIGINS') || '')
  .split(',')
  .map((o) => o.trim().replace(/\/+$/, ''))
  .filter(Boolean);

const ALLOWED_ORIGINS = new Set([...DEFAULT_ALLOWED_ORIGINS, ...EXTRA_ALLOWED_ORIGINS]);

const ENTITY_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const BOOK_SUBFOLDERS = new Set(['cover', 'thumbs', 'pages', 'pdf']);
const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/;
const FULL_URL_OR_SCHEME_RE = /^(?:https?:|data:|blob:|javascript:|ftp:|file:)/i;
const DANGEROUS_EXT_RE =
  /\.(exe|dll|bat|cmd|sh|ps1|js|mjs|ts|html|htm|svg|php|py|rb|jar|msi|apk)$/i;
const IMAGE_MIME_RE = /^image\/(webp|jpeg|png)$/i;
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_FORMDATA_PDF_BYTES = 25 * 1024 * 1024;
const MAX_PDF_BYTES = 45 * 1024 * 1024; // 45 MB safe cap under Supabase Free 50 MB limit
const MAX_SIGN_PATHS_PER_REQUEST = 100;
const MAX_BATCH_UPLOAD_PATHS_PER_REQUEST = 50;
const MIN_SIGN_TTL = 60;
const MAX_SIGN_TTL = 5 * 60; // Keep revocation exposure bounded to 5 minutes
const DEFAULT_SIGN_TTL = 5 * 60; // 5 minutes

type AdminRole = 'super_admin' | 'admin' | 'editor' | 'viewer';
type StorageCategory = 'covers' | 'authors' | 'books';
type StorageSubfolder = 'cover' | 'thumbs' | 'pages' | 'pdf' | null;

interface ParsedStoragePath {
  path: string;
  category: StorageCategory;
  entityId: string;
  subfolder: StorageSubfolder;
  fileName: string;
}

interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  idToken: string;
}

type TokenVerifyErrorCode =
  | 'missing_auth_header'
  | 'malformed_token'
  | 'token_expired'
  | 'invalid_audience'
  | 'invalid_issuer'
  | 'invalid_signature'
  | 'invalid_token'
  | 'user_disabled'
  | 'firebase_config_error';

type VerifyFirebaseResult =
  | { ok: true; user: VerifiedFirebaseUser }
  | { ok: false; status: number; code: TokenVerifyErrorCode; error: string };

let cachedJwks: { keys: Map<string, CryptoKey>; expiresAtMs: number } | null = null;

function getCorsHeaders(req: Request): Record<string, string> {
  const origin = (req.headers.get('origin') || '').trim().replace(/\/+$/, '');
  const allowOrigin = origin && ALLOWED_ORIGINS.has(origin) ? origin : '';
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-firebase-token',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
  if (allowOrigin) {
    headers['Access-Control-Allow-Origin'] = allowOrigin;
  }
  return headers;
}

function jsonResponse(
  req: Request,
  status: number,
  body: Record<string, unknown>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...getCorsHeaders(req),
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

function decodePathOnce(raw: string): string {
  if (!raw || !raw.includes('%')) return raw;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function stripLeadingBucketPrefix(path: string, bucket: string): string {
  let current = path.replace(/^\/+/, '');
  const prefix = `${bucket}/`;
  while (current.startsWith(prefix)) {
    current = current.slice(prefix.length).replace(/^\/+/, '');
  }
  return current;
}

function toSafeAsciiFileName(rawName: string, fallbackPrefix: string): string {
  const decoded = decodePathOnce(String(rawName || '')).trim();
  const clean = decoded
    .replace(/[/\\:*?"<>|\u0000-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^\.+/, '')
    .trim();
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
  const safeBase = asciiBase || fallbackPrefix;
  return rawExt ? `${safeBase}.${rawExt}` : safeBase;
}

function toSafeObjectKey(parsed: ParsedStoragePath): string {
  const safeFile = toSafeAsciiFileName(
    parsed.fileName,
    parsed.category === 'authors' ? 'photo' : 'file'
  );
  if (parsed.category === 'books' && parsed.subfolder) {
    return `${parsed.category}/${parsed.entityId}/${parsed.subfolder}/${safeFile}`;
  }
  return `${parsed.category}/${parsed.entityId}/${safeFile}`;
}

function parseSafePath(rawPath: unknown): ParsedStoragePath | null {
  if (typeof rawPath !== 'string') return null;
  let candidate = decodePathOnce(rawPath.trim());
  if (!candidate) return null;
  if (FULL_URL_OR_SCHEME_RE.test(candidate)) return null;
  if (CONTROL_CHARS_RE.test(candidate)) return null;
  if (candidate.includes('?') || candidate.includes('#')) return null;
  if (candidate.includes('\\')) return null;
  if (
    candidate.includes('/storage/v1/') ||
    candidate.includes('/functions/v1/') ||
    candidate.includes('/rest/v1/')
  ) {
    return null;
  }

  candidate = candidate.replace(/\/{2,}/g, '/');
  candidate = stripLeadingBucketPrefix(candidate, STORAGE_BUCKET);

  if (!candidate || candidate.includes('..') || candidate.endsWith('/')) return null;
  const segments = candidate.split('/').map((s) => s.trim());
  if (segments.some((s) => !s || s === '.' || s === '..')) return null;

  const root = segments[0];
  if (root !== 'covers' && root !== 'authors' && root !== 'books') return null;

  const entityId = segments[1] || '';
  if (!ENTITY_ID_RE.test(entityId)) return null;

  let subfolder: StorageSubfolder = null;
  let fileName = '';

  if (root === 'books' && segments.length === 4) {
    if (!BOOK_SUBFOLDERS.has(segments[2])) return null;
    subfolder = segments[2] as StorageSubfolder;
    fileName = segments[3];
  } else if (segments.length === 3) {
    fileName = segments[2];
  } else {
    return null;
  }

  if (fileName.length < 1 || fileName.length > 180) return null;
  if (DANGEROUS_EXT_RE.test(fileName)) return null;

  const canonicalPath =
    root === 'books' && subfolder
      ? `${root}/${entityId}/${subfolder}/${fileName}`
      : `${root}/${entityId}/${fileName}`;

  if (canonicalPath.length > 400) return null;

  return {
    path: canonicalPath,
    category: root,
    entityId,
    subfolder,
    fileName,
  };
}

function isPdfTarget(parsed: ParsedStoragePath): boolean {
  return parsed.category === 'books' && (parsed.subfolder === 'pdf' || /\.pdf$/i.test(parsed.fileName));
}

function validateUploadConstraint(
  parsed: ParsedStoragePath,
  contentType: string,
  sizeBytes: number,
  isDirectFormData: boolean
): string | null {
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    return 'حجم الملف غير صالح.';
  }

  if (isPdfTarget(parsed)) {
    if (contentType !== 'application/pdf') {
      return 'يُسمح فقط بملفات PDF (application/pdf).';
    }
    if (!/\.pdf$/i.test(parsed.fileName)) {
      return 'امتداد الملف يجب أن يكون .pdf.';
    }
    const limit = isDirectFormData ? MAX_FORMDATA_PDF_BYTES : MAX_PDF_BYTES;
    if (sizeBytes > limit) {
      return isDirectFormData
        ? 'حجم ملف PDF كبير جداً للرفع المباشر عبر FormData (الحد 25 ميجابايت). استخدم رابط الرفع الموقع.'
        : 'حجم ملف PDF يتجاوز الحد الأقصى المسموح به للرفعات الجديدة (45 ميجابايت) للبقاء ضمن حدود الخطة المجانية.';
    }
    return null;
  }

  if (!IMAGE_MIME_RE.test(contentType)) {
    return 'يُسمح فقط بصور WebP أو JPEG أو PNG.';
  }
  if (!/\.(webp|jpg|jpeg|png)$/i.test(parsed.fileName)) {
    return 'امتداد الصورة غير مدعوم.';
  }
  if (sizeBytes > MAX_IMAGE_BYTES) {
    return 'حجم الصورة يتجاوز الحد الأقصى (15 ميجابايت).';
  }
  return null;
}

function base64UrlToUint8Array(input: string): Uint8Array<ArrayBuffer> {
  const b64 = input.replace(/-/g, '+').replace(/_/g, '/');
  const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
  const binary = atob(padded);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function decodeJwtPart(part: string): Record<string, unknown> | null {
  try {
    const text = new TextDecoder().decode(base64UrlToUint8Array(part));
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function getFirebasePublicKey(kid: string, forceReload = false): Promise<CryptoKey | null> {
  const now = Date.now();
  if (!forceReload && cachedJwks && cachedJwks.expiresAtMs > now) {
    const hit = cachedJwks.keys.get(kid);
    if (hit) return hit;
  }
  const resp = await fetch(FIREBASE_JWKS_URL);
  if (!resp.ok) return null;

  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const ttlSec = maxAgeMatch ? Math.min(21600, Math.max(60, Number(maxAgeMatch[1]))) : 3600;

  const jwks = (await resp.json()) as {
    keys?: Array<JsonWebKey & { kid?: string }>;
  };
  const map = new Map<string, CryptoKey>();
  for (const jwk of jwks.keys || []) {
    if (!jwk.kid) continue;
    try {
      const key = await crypto.subtle.importKey(
        'jwk',
        jwk,
        { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
        false,
        ['verify']
      );
      map.set(jwk.kid, key);
    } catch {
      // skip malformed key
    }
  }
  cachedJwks = { keys: map, expiresAtMs: now + ttlSec * 1000 };
  return map.get(kid) || null;
}

function extractBearerToken(req: Request): { token: string; hasAuthHeader: boolean; source: 'authorization' | 'x-firebase-token' | 'none' } {
  const authHeader = (req.headers.get('authorization') || '').trim();
  if (authHeader) {
    if (/^Bearer\s+/i.test(authHeader)) {
      const token = authHeader.replace(/^Bearer\s+/i, '').trim();
      if (token) return { token, hasAuthHeader: true, source: 'authorization' };
    }
    return { token: '', hasAuthHeader: true, source: 'authorization' };
  }
  const custom = (req.headers.get('x-firebase-token') || '').trim();
  if (custom) {
    return { token: custom, hasAuthHeader: true, source: 'x-firebase-token' };
  }
  return { token: '', hasAuthHeader: false, source: 'none' };
}

function logAuthDiagnostic(details: Record<string, unknown>): void {
  // Safe non-sensitive diagnostics only — NEVER log token values, keys, or secrets.
  console.warn('[library-storage] auth diagnostic', JSON.stringify(details));
}

async function verifyFirebaseIdToken(req: Request): Promise<VerifyFirebaseResult> {
  const { token: idToken, hasAuthHeader, source } = extractBearerToken(req);
  if (!hasAuthHeader || !idToken) {
    logAuthDiagnostic({ hasAuthHeader, hasToken: false, source, code: 'missing_auth_header', httpStatus: 401 });
    return {
      ok: false,
      status: 401,
      code: 'missing_auth_header',
      error: 'لم يصل رمز التحقق (Authorization: Bearer) مع الطلب.',
    };
  }

  const parts = idToken.split('.');
  if (parts.length !== 3 || idToken.length < 40) {
    logAuthDiagnostic({ hasAuthHeader, hasToken: true, source, code: 'malformed_token', httpStatus: 401 });
    return {
      ok: false,
      status: 401,
      code: 'malformed_token',
      error: 'صيغة رمز Firebase ID Token غير صالحة.',
    };
  }

  const header = decodeJwtPart(parts[0]);
  const claims = decodeJwtPart(parts[1]);
  if (!header || !claims || header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    logAuthDiagnostic({ hasAuthHeader, hasToken: true, source, code: 'malformed_token', httpStatus: 401 });
    return {
      ok: false,
      status: 401,
      code: 'malformed_token',
      error: 'ترويسة رمز Firebase غير مطابقة (مطلوب RS256 مع kid).',
    };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const iss = String(claims.iss || '');
  const aud = String(claims.aud || '');
  const sub = String(claims.sub || '');
  const exp = Number(claims.exp || 0);
  const iat = Number(claims.iat || 0);
  const expectedIss = `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`;

  if (aud !== FIREBASE_PROJECT_ID) {
    logAuthDiagnostic({ hasAuthHeader, hasToken: true, code: 'invalid_audience', expectedProjectId: FIREBASE_PROJECT_ID, httpStatus: 401 });
    return {
      ok: false,
      status: 401,
      code: 'invalid_audience',
      error: 'عدم تطابق معرّف مشروع Firebase (audience) مع إعدادات دالة library-storage.',
    };
  }
  if (iss !== expectedIss) {
    logAuthDiagnostic({ hasAuthHeader, hasToken: true, code: 'invalid_issuer', expectedProjectId: FIREBASE_PROJECT_ID, httpStatus: 401 });
    return {
      ok: false,
      status: 401,
      code: 'invalid_issuer',
      error: 'مصدر رمز Firebase (issuer) غير مطابق للمشروع المعتمد.',
    };
  }
  if (!sub || sub.length > 128) {
    logAuthDiagnostic({ hasAuthHeader, hasToken: true, code: 'invalid_token', httpStatus: 401 });
    return {
      ok: false,
      status: 401,
      code: 'invalid_token',
      error: 'رمز Firebase لا يحتوي على معرّف مستخدم صالح.',
    };
  }
  if (!Number.isFinite(exp) || exp <= nowSec - 5) {
    logAuthDiagnostic({ hasAuthHeader, hasToken: true, code: 'token_expired', expiredBySec: Number.isFinite(exp) ? nowSec - exp : null, httpStatus: 401 });
    return {
      ok: false,
      status: 401,
      code: 'token_expired',
      error: 'انتهت صلاحية رمز Firebase ID Token المؤقت.',
    };
  }
  if (!Number.isFinite(iat) || iat > nowSec + 60) {
    logAuthDiagnostic({ hasAuthHeader, hasToken: true, code: 'invalid_token', httpStatus: 401 });
    return {
      ok: false,
      status: 401,
      code: 'invalid_token',
      error: 'وقت إصدار رمز Firebase غير صالح.',
    };
  }

  let cryptoKey: CryptoKey | null = null;
  try {
    cryptoKey = await getFirebasePublicKey(header.kid, false);
    if (!cryptoKey) {
      cryptoKey = await getFirebasePublicKey(header.kid, true);
    }
  } catch {
    logAuthDiagnostic({ hasAuthHeader, hasToken: true, code: 'firebase_config_error', stage: 'jwks_fetch', httpStatus: 500 });
    return {
      ok: false,
      status: 500,
      code: 'firebase_config_error',
      error: 'تعذر جلب مفاتيح التحقق العامة من Google للتحقق من الرمز.',
    };
  }

  if (!cryptoKey) {
    logAuthDiagnostic({ hasAuthHeader, hasToken: true, code: 'invalid_signature', stage: 'kid_not_found', httpStatus: 401 });
    return {
      ok: false,
      status: 401,
      code: 'invalid_signature',
      error: 'مفتاح توقيع رمز Firebase غير معترف به.',
    };
  }

  const signingInput = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  const signatureBytes = base64UrlToUint8Array(parts[2]);
  const signatureValid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    signatureBytes,
    signingInput
  );
  if (!signatureValid) {
    logAuthDiagnostic({ hasAuthHeader, hasToken: true, code: 'invalid_signature', httpStatus: 401 });
    return {
      ok: false,
      status: 401,
      code: 'invalid_signature',
      error: 'توقيع رمز Firebase ID Token غير صالح.',
    };
  }

  let uid = sub;
  let email = String(claims.email || '').toLowerCase();
  let emailVerified = Boolean(claims.email_verified);

  // Optional extra revocation/disabled check when FIREBASE_API_KEY is configured in Supabase Secrets.
  if (FIREBASE_API_KEY) {
    try {
      const lookupUrl = `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(FIREBASE_API_KEY)}`;
      const resp = await fetch(lookupUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      });
      if (!resp.ok) {
        let lookupErr = '';
        try {
          const errJson = (await resp.json()) as { error?: { message?: string } };
          lookupErr = String(errJson?.error?.message || '');
        } catch {
          lookupErr = '';
        }
        if (/API_KEY_INVALID|API_KEY_HTTP_REFERRER_BLOCKED|PROJECT_NOT_FOUND/i.test(lookupErr)) {
          logAuthDiagnostic({ hasAuthHeader, hasToken: true, code: 'firebase_config_error', stage: 'identity_toolkit', httpStatus: 500 });
          return {
            ok: false,
            status: 500,
            code: 'firebase_config_error',
            error: 'قيمة FIREBASE_API_KEY داخل أسرار Supabase غير صالحة أو مقيّدة.',
          };
        }
        if (/TOKEN_EXPIRED/i.test(lookupErr)) {
          logAuthDiagnostic({ hasAuthHeader, hasToken: true, code: 'token_expired', stage: 'identity_toolkit', httpStatus: 401 });
          return {
            ok: false,
            status: 401,
            code: 'token_expired',
            error: 'انتهت صلاحية رمز Firebase ID Token المؤقت.',
          };
        }
        if (/USER_DISABLED/i.test(lookupErr)) {
          logAuthDiagnostic({ hasAuthHeader, hasToken: true, code: 'user_disabled', httpStatus: 401 });
          return {
            ok: false,
            status: 401,
            code: 'user_disabled',
            error: 'هذا الحساب معطّل في Firebase Authentication.',
          };
        }
        logAuthDiagnostic({ hasAuthHeader, hasToken: true, code: 'invalid_token', stage: 'identity_toolkit', httpStatus: 401 });
        return {
          ok: false,
          status: 401,
          code: 'invalid_token',
          error: 'رفضت خدمة Firebase Authentication التحقق من هذا الرمز.',
        };
      }
      const data = (await resp.json()) as {
        users?: Array<{
          localId?: string;
          email?: string;
          emailVerified?: boolean;
          disabled?: boolean;
        }>;
      };
      const user = data.users?.[0];
      if (!user || !user.localId || user.localId !== sub) {
        logAuthDiagnostic({ hasAuthHeader, hasToken: true, code: 'invalid_token', stage: 'uid_mismatch', httpStatus: 401 });
        return {
          ok: false,
          status: 401,
          code: 'invalid_token',
          error: 'تعذر مطابقة هوية المستخدم مع Firebase Authentication.',
        };
      }
      if (user.disabled === true) {
        logAuthDiagnostic({ hasAuthHeader, hasToken: true, code: 'user_disabled', httpStatus: 401 });
        return {
          ok: false,
          status: 401,
          code: 'user_disabled',
          error: 'هذا الحساب معطّل في Firebase Authentication.',
        };
      }
      uid = user.localId;
      email = String(user.email || email).toLowerCase();
      emailVerified = Boolean(user.emailVerified);
    } catch {
      // Network hiccup reaching Identity Toolkit after valid JWKS signature check — keep signature result?
      // Better fail honestly with 500 rather than falsely saying session expired.
      logAuthDiagnostic({ hasAuthHeader, hasToken: true, code: 'firebase_config_error', stage: 'identity_toolkit_network', httpStatus: 500 });
      return {
        ok: false,
        status: 500,
        code: 'firebase_config_error',
        error: 'تعذر التواصل مع خدمة Firebase Authentication للتحقق من حالة الحساب.',
      };
    }
  }

  return {
    ok: true,
    user: { uid, email, emailVerified, idToken },
  };
}

function firestoreDocUrl(docPath: string): string {
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    FIREBASE_PROJECT_ID
  )}/databases/${encodeURIComponent(FIRESTORE_DATABASE_ID)}/documents/${docPath}`;
}

function getStringField(doc: Record<string, unknown> | null, fieldName: string): string {
  const fields = doc?.fields as Record<string, { stringValue?: string }> | undefined;
  const val = fields?.[fieldName]?.stringValue;
  return typeof val === 'string' ? val : '';
}

function getBooleanField(doc: Record<string, unknown> | null, fieldName: string): boolean {
  const fields = doc?.fields as Record<string, { booleanValue?: boolean }> | undefined;
  return fields?.[fieldName]?.booleanValue === true;
}

function getIntegerField(doc: Record<string, unknown> | null, fieldName: string): number {
  const fields = doc?.fields as
    | Record<string, { integerValue?: string | number; doubleValue?: number }>
    | undefined;
  const entry = fields?.[fieldName];
  if (!entry) return 0;
  if (entry.integerValue !== undefined) {
    const parsed = Number(entry.integerValue);
    return Number.isFinite(parsed) ? Math.floor(parsed) : 0;
  }
  if (typeof entry.doubleValue === 'number' && Number.isFinite(entry.doubleValue)) {
    return Math.floor(entry.doubleValue);
  }
  return 0;
}

function hasValidNonNegativeIntegerField(
  doc: Record<string, unknown> | null,
  fieldName: string
): boolean {
  const fields = doc?.fields as
    | Record<string, { integerValue?: string | number; doubleValue?: number }>
    | undefined;
  const entry = fields?.[fieldName];
  if (!entry) return false;
  const raw = entry.integerValue !== undefined ? Number(entry.integerValue) : entry.doubleValue;
  return typeof raw === 'number' && Number.isSafeInteger(raw) && raw >= 0;
}

async function fetchFirestoreDoc(
  docPath: string,
  bearerToken?: string
): Promise<{ status: number; data: Record<string, unknown> | null }> {
  const headers: Record<string, string> = {};
  if (bearerToken) {
    headers.Authorization = `Bearer ${bearerToken}`;
  }
  try {
    const resp = await fetch(firestoreDocUrl(docPath), { headers });
    if (!resp.ok) {
      return { status: resp.status, data: null };
    }
    const data = (await resp.json()) as Record<string, unknown>;
    return { status: resp.status, data };
  } catch {
    return { status: 503, data: null };
  }
}

/**
 * Resolves authoritative RBAC role from Firestore using the caller's own verified Firebase token.
 * Matches firestore.rules: never trusts client UID, never honors `super_admin` outside /systemConfig/ownership.
 */
async function resolveVerifiedCallerRole(user: VerifiedFirebaseUser): Promise<AdminRole | null> {
  if (!user.emailVerified) return null;

  const ownershipRes = await fetchFirestoreDoc('systemConfig/ownership', user.idToken);
  // Only an explicit missing/denied ownership document may fall through to RBAC.
  // Network, quota, authentication, and server errors must fail closed.
  if (ownershipRes.status !== 200 && ownershipRes.status !== 403) {
    return null;
  }
  if (ownershipRes.status === 200) {
    const ownerUid = getStringField(ownershipRes.data, 'ownerUid');
    if (ownerUid && ownerUid === user.uid) {
      return 'super_admin';
    }
  } else if (ownershipRes.status !== 403 && ownershipRes.status !== 404) {
    // Fail closed on 404, 429, 5xx, network errors (503), or unexpected statuses.
    // HTTP 403 is legitimately returned to editor/viewer accounts because firestore.rules
    // restricts /systemConfig/ownership reads to owner/admin; fallback below never grants super_admin.
    return null;
  }

  const roleRes = await fetchFirestoreDoc(`adminRoles/${user.uid}`, user.idToken);
  if (roleRes.status !== 200 || !roleRes.data) {
    return null;
  }

  const status = getStringField(roleRes.data, 'status');
  if (status !== 'active') {
    return null;
  }

  const role = getStringField(roleRes.data, 'role');
  if (role === 'admin' || role === 'editor' || role === 'viewer') {
    return role;
  }
  return null;
}

interface BookAccessMeta {
  status: string;
  isPaid: boolean;
}

async function hasActivePaidEntitlement(
  bookId: string,
  caller: VerifiedFirebaseUser,
  customerSuspendedCache: Map<string, boolean>,
  entitlementCache: Map<string, boolean>
): Promise<boolean> {
  if (!caller.emailVerified || !caller.uid || !caller.idToken) return false;

  if (entitlementCache.has(bookId)) {
    return entitlementCache.get(bookId) === true;
  }

  let isSuspended = customerSuspendedCache.get(caller.uid);
  if (isSuspended === undefined) {
    const custRes = await fetchFirestoreDoc(`customers/${caller.uid}`, caller.idToken);
    if (custRes.status === 429 || (custRes.status !== 200 && custRes.status !== 404)) {
      entitlementCache.set(bookId, false);
      return false;
    }
    isSuspended = custRes.status === 200 && getStringField(custRes.data, 'status') === 'suspended';
    customerSuspendedCache.set(caller.uid, isSuspended);
  }
  if (isSuspended) {
    entitlementCache.set(bookId, false);
    return false;
  }

  const entId = `${bookId}_${caller.uid}`;
  const entRes = await fetchFirestoreDoc(`bookEntitlements/${entId}`, caller.idToken);
  if (entRes.status !== 200 || !entRes.data) {
    entitlementCache.set(bookId, false);
    return false;
  }

  // Missing or malformed expiry data must fail closed (never silently become permanent).
  if (!hasValidNonNegativeIntegerField(entRes.data, 'expiresAtMs')) {
    entitlementCache.set(bookId, false);
    return false;
  }

  // Do not trust the document ID alone: bind the grant to this exact book and caller.
  const entitlementBookId = getStringField(entRes.data, 'bookId');
  const entitlementUserId = getStringField(entRes.data, 'userId');
  const status = getStringField(entRes.data, 'status');
  const expiresAtMs = getIntegerField(entRes.data, 'expiresAtMs');
  const notExpired = expiresAtMs === 0 || expiresAtMs > Date.now();
  const allowed =
    entitlementBookId === bookId &&
    entitlementUserId === caller.uid &&
    status === 'active' &&
    notExpired;
  entitlementCache.set(bookId, allowed);
  return allowed;
}

function isProtectedPaidBookContentPath(parsed: ParsedStoragePath): boolean {
  // Protects ALL book content paths including 3-segment direct paths `books/{bookId}/{fileName}`
  // while leaving public cover artwork (`books/{bookId}/cover/*` and `covers/{bookId}/*`) allowed.
  return parsed.category === 'books' && parsed.subfolder !== 'cover';
}

type BookAccessMetaResult = {
  status: number;
  meta: BookAccessMeta | null;
};

async function fetchBookAccessMetaWithStatus(
  bookId: string,
  bookMetaCache: Map<string, BookAccessMeta | null>,
  idToken?: string
): Promise<BookAccessMetaResult> {
  const res = await fetchFirestoreDoc(`books/${bookId}`, idToken);
  const meta =
    res.status === 200 && res.data
      ? {
          status: getStringField(res.data, 'status'),
          isPaid: getBooleanField(res.data, 'isPaid'),
        }
      : null;
  if (res.status === 200 || res.status === 404) {
    bookMetaCache.set(bookId, meta);
  }
  return { status: res.status, meta };
}

async function fetchBookAccessMeta(
  bookId: string,
  bookMetaCache: Map<string, BookAccessMeta | null>,
  idToken?: string
): Promise<BookAccessMeta | null> {
  if (bookMetaCache.has(bookId)) {
    return bookMetaCache.get(bookId) ?? null;
  }
  const res = await fetchBookAccessMetaWithStatus(bookId, bookMetaCache, idToken);
  return res.meta;
}

async function verifyNonOwnerCanMutateBookPath(
  parsed: ParsedStoragePath,
  bookMetaCache: Map<string, BookAccessMeta | null>,
  idToken: string,
  operationLabel: 'upload' | 'delete'
): Promise<
  | { ok: true; meta: BookAccessMeta }
  | { ok: false; httpStatus: number; code: string; error: string }
> {
  const res = await fetchBookAccessMetaWithStatus(parsed.entityId, bookMetaCache, idToken);
  if (res.status === 403) {
    return {
      ok: false,
      httpStatus: 403,
      code: 'book_lookup_forbidden',
      error: 'لا تملك صلاحية التحقق من بيانات هذا الكتاب. تم رفض العملية لحماية المحتوى.',
    };
  }
  if (res.status === 404) {
    return {
      ok: false,
      httpStatus: 403,
      code: 'book_not_found',
      error: 'الكتاب غير موجود في قاعدة البيانات. احفظ بيانات الكتاب أولاً قبل رفع أو حذف ملفاته.',
    };
  }
  if (res.status !== 200 || !res.meta) {
    return {
      ok: false,
      httpStatus: 503,
      code: 'book_lookup_unavailable',
      error: 'تعذر التحقق من صلاحيات الكتاب حالياً. تم رفض العملية مؤقتاً لحماية المحتوى.',
    };
  }
  if (res.meta.isPaid) {
    return {
      ok: false,
      httpStatus: 403,
      code: 'paid_book_owner_only',
      error:
        operationLabel === 'delete'
          ? 'حذف ملفات الكتب المدفوعة متاح للمالك الأساسي فقط.'
          : 'رفع أو استبدال ملفات الكتب المدفوعة متاح للمالك الأساسي فقط.',
    };
  }
  return { ok: true, meta: res.meta };
}

async function canPublicReaderReadPath(
  parsed: ParsedStoragePath,
  bookMetaCache: Map<string, BookAccessMeta | null>,
  authorExistsCache: Map<string, boolean>,
  verifiedUser: VerifiedFirebaseUser | null,
  allowFreeDraftForStaff: boolean,
  customerSuspendedCache: Map<string, boolean>,
  entitlementCache: Map<string, boolean>
): Promise<boolean> {
  if (parsed.category === 'authors') {
    if (authorExistsCache.has(parsed.entityId)) {
      return authorExistsCache.get(parsed.entityId) === true;
    }
    const res = await fetchFirestoreDoc(`authors/${parsed.entityId}`);
    const exists = res.status === 200;
    authorExistsCache.set(parsed.entityId, exists);
    return exists;
  }

  const meta = await fetchBookAccessMeta(
    parsed.entityId,
    bookMetaCache,
    allowFreeDraftForStaff ? verifiedUser?.idToken : undefined
  );

  if (!meta || !meta.status) return false;
  // Cover artwork remains visible on the public library shelf for published/coming-soon books.
  // Page thumbnails live under `books/{bookId}/thumbs/*` and MUST obey paid entitlement checks.
  if (
    parsed.category === 'covers' ||
    parsed.subfolder === 'cover'
  ) {
    if (meta.status === 'published' || meta.status === 'coming-soon') return true;
    return allowFreeDraftForStaff &&
      (meta.status === 'draft' || meta.status === 'archived');
  }
  // Free published books are public. Staff may preview only free drafts/archived books.
  if (!meta.isPaid) {
    if (meta.status === 'published') return true;
    return allowFreeDraftForStaff &&
      (meta.status === 'draft' || meta.status === 'archived');
  }

  // Paid book content: ONLY published + active non-expired entitlement for a non-suspended user.
  // (super_admin bypass is handled explicitly by the caller before reaching this helper.)
  if (meta.status !== 'published') return false;
  if (!verifiedUser) return false;

  return hasActivePaidEntitlement(
    parsed.entityId,
    verifiedUser,
    customerSuspendedCache,
    entitlementCache
  );
}

function resolveCategoryExt(contentType: string, rawFileName: string): string {
  if (contentType === 'application/pdf') return 'pdf';
  if (contentType === 'image/webp') return 'webp';
  if (contentType === 'image/png') return 'png';
  if (contentType === 'image/jpeg') return 'jpg';
  const dot = rawFileName.lastIndexOf('.');
  if (dot > 0) {
    const ext = rawFileName.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, '');
    if (['pdf', 'webp', 'png', 'jpg', 'jpeg'].includes(ext)) return ext === 'jpeg' ? 'jpg' : ext;
  }
  return 'bin';
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: getCorsHeaders(req) });
  }

  if (req.method !== 'POST') {
    return jsonResponse(req, 405, { error: 'الطريقة غير مدعومة.' });
  }

  // Verify required server secrets are configured (never log values).
  // Note: FIREBASE_API_KEY is optional because RS256 signatures are verified cryptographically via Google JWKS.
  if (
    !SUPABASE_URL ||
    !SUPABASE_ADMIN_KEY ||
    !FIREBASE_PROJECT_ID ||
    !FIRESTORE_DATABASE_ID
  ) {
    return jsonResponse(req, 500, {
      code: 'firebase_config_error',
      error: 'إعدادات الخادم غير مكتملة على Supabase Edge Function.',
    });
  }

  const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_ADMIN_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const reqContentType = (req.headers.get('content-type') || '').toLowerCase();

  /* ------------------------------------------------------------------------ */
  /*                   Mode A: Unified FormData File Upload                   */
  /* ------------------------------------------------------------------------ */
  if (reqContentType.includes('multipart/form-data')) {
    const authRes = await verifyFirebaseIdToken(req);
    if (!authRes.ok) {
      return jsonResponse(req, authRes.status, {
        code: authRes.code,
        error: authRes.error,
      });
    }
    const user = authRes.user;
    if (!user.emailVerified) {
      return jsonResponse(req, 403, {
        code: 'email_not_verified',
        error: 'يجب أن يكون حساب Google موثّقاً بالبريد الإلكتروني قبل رفع الملفات.',
      });
    }
    const role = await resolveVerifiedCallerRole(user);
    if (!role || !['super_admin', 'admin', 'editor'].includes(role)) {
      return jsonResponse(req, 403, {
        code: 'insufficient_role',
        error: 'لا تملك صلاحية رفع الملفات.',
      });
    }

    let formData: FormData;
    try {
      formData = await req.formData();
    } catch {
      return jsonResponse(req, 400, { error: 'تعذر قراءة بيانات النموذج (FormData غير صالح).' });
    }

    const fileEntry = formData.get('file');
    if (!(fileEntry instanceof File)) {
      return jsonResponse(req, 400, { error: 'حقل الملف (file) مطلوب وغير موجود.' });
    }

    const categoryRaw = String(formData.get('category') || '').trim().toLowerCase();
    const rawPathInput = String(formData.get('path') || '').trim();
    const rawEntityId = String(formData.get('entityId') || '').trim();

    let parsed: ParsedStoragePath | null = null;
    if (rawPathInput) {
      parsed = parseSafePath(rawPathInput);
      if (!parsed) {
        return jsonResponse(req, 400, {
          error: 'مسار التخزين غير صالح. يجب أن يبدأ بـ covers أو authors أو books بدون روابط كاملة.',
        });
      }
      if (categoryRaw && categoryRaw !== parsed.category) {
        return jsonResponse(req, 400, {
          error: 'قيمة category لا تتطابق مع مجلد مسار التخزين المحدد.',
        });
      }
    } else if (categoryRaw === 'covers' || categoryRaw === 'authors' || categoryRaw === 'books') {
      const safeEntityId = rawEntityId.replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 64) || 'general';
      const contentType = String(fileEntry.type || '').trim().toLowerCase();
      const ext = resolveCategoryExt(contentType, fileEntry.name || '');
      const stamp = Date.now();
      const builtPath =
        categoryRaw === 'books'
          ? `books/${safeEntityId}/pdf/book-${stamp}.${ext}`
          : categoryRaw === 'authors'
          ? `authors/${safeEntityId}/photo-${stamp}.${ext}`
          : `covers/${safeEntityId}/cover-${stamp}.${ext}`;
      parsed = parseSafePath(builtPath);
    } else {
      return jsonResponse(req, 400, {
        error: 'قيمة category غير صالحة. القيم المسموحة: covers، authors، books.',
      });
    }

    if (!parsed) {
      return jsonResponse(req, 400, { error: 'تعذر إنشاء مسار تخزين صالح.' });
    }

    const fileContentType = (
      String(formData.get('contentType') || '').trim() ||
      String(fileEntry.type || '').trim()
    ).toLowerCase();

    const constraintErr = validateUploadConstraint(parsed, fileContentType, fileEntry.size, true);
    if (constraintErr) {
      return jsonResponse(req, 400, { error: constraintErr });
    }

    const bookMetaCache = new Map<string, BookAccessMeta | null>();
    let targetBookMeta: BookAccessMeta | null = null;
    if (isProtectedPaidBookContentPath(parsed) && role !== 'super_admin') {
      const check = await verifyNonOwnerCanMutateBookPath(parsed, bookMetaCache, user.idToken, 'upload');
      if (!check.ok) {
        return jsonResponse(req, check.httpStatus, {
          code: check.code,
          error: check.error,
        });
      }
      targetBookMeta = check.meta;
    }

    const objectKey = toSafeObjectKey(parsed);
    const bytes = new Uint8Array(await fileEntry.arrayBuffer());

    const { error: uploadError } = await supabaseAdmin.storage
      .from(STORAGE_BUCKET)
      .upload(objectKey, bytes, {
        contentType: fileContentType,
        upsert: true,
        cacheControl: '31536000',
      });

    if (uploadError) {
      return jsonResponse(req, 500, {
        error: uploadError.message || 'فشل رفع الملف إلى حاوية التخزين.',
      });
    }

    // Never mint a signed read URL for paid book content unless caller is super_admin
    const canMintReadUrl =
      role === 'super_admin' ||
      !isProtectedPaidBookContentPath(parsed) ||
      targetBookMeta?.isPaid === false;

    if (!canMintReadUrl) {
      return jsonResponse(req, 200, {
        storagePath: objectKey,
        path: objectKey,
        category: parsed.category,
        signedUrl: '',
        downloadUrl: '',
        expiresIn: DEFAULT_SIGN_TTL,
        sizeBytes: fileEntry.size,
      });
    }

    const { data: signedData, error: signError } = await supabaseAdmin.storage
      .from(STORAGE_BUCKET)
      .createSignedUrl(objectKey, DEFAULT_SIGN_TTL);

    if (signError || !signedData?.signedUrl) {
      return jsonResponse(req, 500, {
        error: 'تم رفع الملف لكن تعذر إنشاء رابط القراءة المؤقت.',
        storagePath: objectKey,
        path: objectKey,
      });
    }

    return jsonResponse(req, 200, {
      storagePath: objectKey,
      path: objectKey,
      category: parsed.category,
      signedUrl: signedData.signedUrl,
      downloadUrl: signedData.signedUrl,
      expiresIn: DEFAULT_SIGN_TTL,
      sizeBytes: fileEntry.size,
    });
  }

  /* ------------------------------------------------------------------------ */
  /*               Mode B: JSON Actions (large PDF, sign, delete)             */
  /* ------------------------------------------------------------------------ */
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse(req, 400, { error: 'صيغة الطلب غير صالحة (JSON أو FormData مطلوب).' });
  }

  const action = String(body.action || '').trim();

  if (action === 'create-upload-url') {
    const authRes = await verifyFirebaseIdToken(req);
    if (!authRes.ok) {
      return jsonResponse(req, authRes.status, {
        code: authRes.code,
        error: authRes.error,
      });
    }
    const user = authRes.user;
    if (!user.emailVerified) {
      return jsonResponse(req, 403, {
        code: 'email_not_verified',
        error: 'يجب أن يكون حساب Google موثّقاً بالبريد الإلكتروني قبل رفع الملفات.',
      });
    }
    const role = await resolveVerifiedCallerRole(user);
    if (!role || !['super_admin', 'admin', 'editor'].includes(role)) {
      return jsonResponse(req, 403, {
        code: 'insufficient_role',
        error: 'لا تملك صلاحية رفع الملفات.',
      });
    }

    const parsed = parseSafePath(body.path);
    if (!parsed) {
      return jsonResponse(req, 400, {
        error: 'مسار التخزين غير صالح. يجب أن يبدأ بـ covers أو authors أو books بدون روابط كاملة.',
      });
    }

    const contentType = String(body.contentType || '').trim().toLowerCase();
    const sizeBytes = Number(body.sizeBytes || 0);
    const constraintErr = validateUploadConstraint(parsed, contentType, sizeBytes, false);
    if (constraintErr) {
      return jsonResponse(req, 400, { error: constraintErr });
    }

    if (isProtectedPaidBookContentPath(parsed) && role !== 'super_admin') {
      const bookMetaCache = new Map<string, BookAccessMeta | null>();
      const check = await verifyNonOwnerCanMutateBookPath(parsed, bookMetaCache, user.idToken, 'upload');
      if (!check.ok) {
        return jsonResponse(req, check.httpStatus, {
          code: check.code,
          error: check.error,
        });
      }
    }

    const objectKey = toSafeObjectKey(parsed);
    const { data, error } = await supabaseAdmin.storage
      .from(STORAGE_BUCKET)
      .createSignedUploadUrl(objectKey, { upsert: true });

    if (error || !data?.signedUrl) {
      return jsonResponse(req, 500, {
        error: error?.message || 'تعذر إنشاء رابط الرفع المؤقت.',
      });
    }

    return jsonResponse(req, 200, {
      signedUrl: data.signedUrl,
      token: data.token,
      path: objectKey,
      storagePath: objectKey,
      category: parsed.category,
    });
  }

  if (action === 'create-upload-urls') {
    const authRes = await verifyFirebaseIdToken(req);
    if (!authRes.ok) {
      return jsonResponse(req, authRes.status, {
        code: authRes.code,
        error: authRes.error,
      });
    }
    const user = authRes.user;
    if (!user.emailVerified) {
      return jsonResponse(req, 403, {
        code: 'email_not_verified',
        error: 'يجب أن يكون حساب Google موثّقاً بالبريد الإلكتروني قبل رفع الملفات.',
      });
    }
    const role = await resolveVerifiedCallerRole(user);
    if (!role || !['super_admin', 'admin', 'editor'].includes(role)) {
      return jsonResponse(req, 403, {
        code: 'insufficient_role',
        error: 'لا تملك صلاحية رفع الملفات.',
      });
    }

    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0 || rawItems.length > MAX_BATCH_UPLOAD_PATHS_PER_REQUEST) {
      return jsonResponse(req, 400, {
        error: `يجب إرسال قائمة ملفات بين 1 و ${MAX_BATCH_UPLOAD_PATHS_PER_REQUEST}.`,
      });
    }

    // Validate EVERY item strictly before issuing any signed upload URL.
    const validated: Array<{ parsed: ParsedStoragePath; objectKey: string }> = [];
    const bookMetaCache = new Map<string, BookAccessMeta | null>();
    const verifiedBookIds = new Set<string>();

    for (const rawItem of rawItems) {
      if (!rawItem || typeof rawItem !== 'object') {
        return jsonResponse(req, 400, { error: 'عنصر غير صالح في قائمة الرفع المجمّع.' });
      }
      const entry = rawItem as Record<string, unknown>;
      const parsed = parseSafePath(entry.path);
      if (!parsed) {
        return jsonResponse(req, 400, {
          error: 'أحد مسارات التخزين غير صالح. يجب أن يبدأ بـ covers أو authors أو books.',
        });
      }
      if (isPdfTarget(parsed)) {
        return jsonResponse(req, 400, {
          error: 'الرفع المجمّع مخصص للصور فقط. استخدم create-upload-url لملفات PDF.',
        });
      }
      const contentType = String(entry.contentType || '').trim().toLowerCase();
      const sizeBytes = Number(entry.sizeBytes || 0);
      const constraintErr = validateUploadConstraint(parsed, contentType, sizeBytes, false);
      if (constraintErr) {
        return jsonResponse(req, 400, { error: constraintErr });
      }

      if (
        isProtectedPaidBookContentPath(parsed) &&
        role !== 'super_admin' &&
        !verifiedBookIds.has(parsed.entityId)
      ) {
        const check = await verifyNonOwnerCanMutateBookPath(parsed, bookMetaCache, user.idToken, 'upload');
        if (!check.ok) {
          return jsonResponse(req, check.httpStatus, {
            code: check.code,
            error: check.error,
          });
        }
        verifiedBookIds.add(parsed.entityId);
      }

      validated.push({ parsed, objectKey: toSafeObjectKey(parsed) });
    }

    const signedItems: Array<{
      signedUrl: string;
      token: string;
      path: string;
      storagePath: string;
      category: StorageCategory;
    }> = new Array(validated.length);

    let cursor = 0;
    let firstError: string | null = null;
    const workerCount = Math.min(8, validated.length);

    await Promise.all(
      Array.from({ length: workerCount }, async () => {
        while (!firstError) {
          const idx = cursor++;
          if (idx >= validated.length) break;
          const item = validated[idx];
          const { data, error } = await supabaseAdmin.storage
            .from(STORAGE_BUCKET)
            .createSignedUploadUrl(item.objectKey, { upsert: true });
          if (error || !data?.signedUrl) {
            firstError = error?.message || 'تعذر إنشاء رابط رفع مؤقت لأحد الملفات.';
            return;
          }
          signedItems[idx] = {
            signedUrl: data.signedUrl,
            token: data.token,
            path: item.objectKey,
            storagePath: item.objectKey,
            category: item.parsed.category,
          };
        }
      })
    );

    if (firstError) {
      return jsonResponse(req, 500, { error: firstError });
    }

    return jsonResponse(req, 200, { items: signedItems });
  }

  if (action === 'delete') {
    const authRes = await verifyFirebaseIdToken(req);
    if (!authRes.ok) {
      return jsonResponse(req, authRes.status, {
        code: authRes.code,
        error: authRes.error,
      });
    }
    const user = authRes.user;
    if (!user.emailVerified) {
      return jsonResponse(req, 403, {
        code: 'email_not_verified',
        error: 'يجب أن يكون حساب Google موثّقاً بالبريد الإلكتروني قبل حذف الملفات.',
      });
    }
    const role = await resolveVerifiedCallerRole(user);
    // Strict RBAC parity: only Admin and Super Admin may permanently delete storage files.
    if (!role || !['super_admin', 'admin'].includes(role)) {
      return jsonResponse(req, 403, {
        code: 'insufficient_role',
        error: 'الحذف النهائي متاح للمدير أو المالك فقط.',
      });
    }

    const parsed = parseSafePath(body.path);
    if (!parsed) {
      return jsonResponse(req, 400, {
        error: 'مسار الحذف غير صالح. لا يُسمح بتمرير روابط كاملة أو مسارات خارج المجلدات المعتمدة.',
      });
    }

    if (isProtectedPaidBookContentPath(parsed) && role !== 'super_admin') {
      const bookMetaCache = new Map<string, BookAccessMeta | null>();
      const check = await verifyNonOwnerCanMutateBookPath(parsed, bookMetaCache, user.idToken, 'delete');
      if (!check.ok) {
        return jsonResponse(req, check.httpStatus, {
          code: check.code,
          error: check.error,
        });
      }
    }

    const targetKeys = Array.from(new Set([parsed.path, toSafeObjectKey(parsed)]));
    const { error } = await supabaseAdmin.storage
      .from(STORAGE_BUCKET)
      .remove(targetKeys);

    if (error) {
      const msg = String(error.message || '').toLowerCase();
      if (msg.includes('not found')) {
        return jsonResponse(req, 200, { deleted: true, path: parsed.path });
      }
      return jsonResponse(req, 500, {
        error: error.message || 'تعذر حذف الملف من التخزين.',
      });
    }

    return jsonResponse(req, 200, { deleted: true, path: parsed.path });
  }

  if (action === 'sign-read') {
    const rawPaths = Array.isArray(body.paths) ? body.paths : [];
    if (rawPaths.length === 0 || rawPaths.length > MAX_SIGN_PATHS_PER_REQUEST) {
      return jsonResponse(req, 400, {
        error: `يجب إرسال قائمة مسارات بين 1 و ${MAX_SIGN_PATHS_PER_REQUEST}.`,
      });
    }

    const requestedTtl = Number(body.expiresIn || DEFAULT_SIGN_TTL);
    const expiresIn = Math.max(
      MIN_SIGN_TTL,
      Math.min(MAX_SIGN_TTL, Number.isFinite(requestedTtl) ? Math.floor(requestedTtl) : DEFAULT_SIGN_TTL)
    );

    // Optional auth: verify token once.
    // Option (A) strict policy:
    // - ONLY `super_admin` bypasses entitlement checks on paid books.
    // - `admin`/`editor`/`viewer` may preview non-published FREE books, NEVER paid books without entitlement.
    // - Verified buyers with active non-expired entitlements and non-suspended accounts may read paid books.
    let verifiedUser: VerifiedFirebaseUser | null = null;
    let callerRole: AdminRole | null = null;
    let authFailure: { status: number; code: string; error: string } | null = null;
    const { token: maybeToken } = extractBearerToken(req);
    if (maybeToken) {
      const authRes = await verifyFirebaseIdToken(req);
      if (authRes.ok) {
        verifiedUser = authRes.user;
        callerRole = await resolveVerifiedCallerRole(authRes.user);
      } else {
        authFailure = {
          status: authRes.status,
          code: authRes.code,
          error: authRes.error,
        };
      }
    }
    const isSuperAdmin = callerRole === 'super_admin';
    const allowFreeDraftForStaff = Boolean(callerRole);

    const bookMetaCache = new Map<string, BookAccessMeta | null>();
    const authorExistsCache = new Map<string, boolean>();
    const customerSuspendedCache = new Map<string, boolean>();
    const entitlementCache = new Map<string, boolean>();
    const allowedPaths: string[] = [];
    const seen = new Set<string>();

    for (const raw of rawPaths) {
      const parsed = parseSafePath(raw);
      if (!parsed) continue;
      // Only the verified owner may bypass all visibility and entitlement checks.
      if (isSuperAdmin) {
        if (!seen.has(parsed.path)) {
          seen.add(parsed.path);
          allowedPaths.push(parsed.path);
        }
        continue;
      }
      const allowed = await canPublicReaderReadPath(
        parsed,
        bookMetaCache,
        authorExistsCache,
        verifiedUser,
        Boolean(callerRole),
        customerSuspendedCache,
        entitlementCache
      );
      if (allowed && !seen.has(parsed.path)) {
        seen.add(parsed.path);
        allowedPaths.push(parsed.path);
      }
    }

    if (allowedPaths.length === 0) {
      if (authFailure) {
        return jsonResponse(req, authFailure.status, {
          code: authFailure.code,
          error: authFailure.error,
        });
      }
      return jsonResponse(req, 403, {
        code: 'forbidden',
        error: 'لا توجد مسارات مصرح بقراءتها.',
      });
    }

    const { data, error } = await supabaseAdmin.storage
      .from(STORAGE_BUCKET)
      .createSignedUrls(allowedPaths, expiresIn);

    if (error || !data) {
      return jsonResponse(req, 500, {
        error: error?.message || 'تعذر توليد روابط القراءة المؤقتة.',
      });
    }

    const urls: Record<string, string> = {};
    for (const item of data) {
      if (item.path && item.signedUrl) {
        urls[item.path] = item.signedUrl;
      }
    }

    return jsonResponse(req, 200, { urls, expiresIn });
  }

  return jsonResponse(req, 400, { error: 'إجراء غير معروف.' });
});
