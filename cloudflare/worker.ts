/**
 * Cloudflare Worker runtime entry point for «مكتبة الأثر» (`theimpactremains`).
 *
 * Responsibilities:
 * 1. Serves the built React SPA (`dist/`) through `env.ASSETS` by delegating to `./worker-og`
 *    (preserving SPA fallback, `/admin` noindex headers, security headers, immutable caching,
 *    and dynamic OpenGraph tags for `?book=<id>`).
 * 2. Provides a hardened server-side API route `POST /api/admin/send-invite` that sends
 *    invitation emails via Resend using `env.RESEND_API_KEY` (never exposed to client code).
 *
 * Security model for `POST /api/admin/send-invite`:
 * - Exact Origin allowlist for CORS (never `*` on authenticated routes).
 * - Mandatory Firebase ID Token verification via Google's official public JWKS (RS256,
 *   issuer, audience, expiry, sub, email_verified) + optional Identity Toolkit lookup
 *   when `env.FIREBASE_API_KEY` is configured.
 * - Mandatory real-time Firestore RBAC verification (`systemConfig/ownership` or active
 *   `adminRoles/{uid}` with `role === 'admin'`) using the caller's OWN Bearer token.
 * - Mandatory Firestore invite existence check (`adminInvites/{inviteId}` must exist,
 *   have `status === 'pending'`, and not be expired) so even an authorized admin cannot
 *   use this endpoint to send arbitrary emails.
 * - Strict HTML escaping and trusted-origin invite URL generation.
 */

import ogAssetWorker from './worker-og';

export interface WorkerEnv {
  ASSETS: { fetch(request: Request): Promise<Response> };
  RESEND_API_KEY?: string;
  RESEND_FROM_EMAIL?: string;
  FIREBASE_PROJECT_ID?: string;
  FIRESTORE_DATABASE_ID?: string;
  FIREBASE_API_KEY?: string;
  ALLOWED_ORIGINS?: string;
  SITE_URL?: string;
}

const DEFAULT_FIREBASE_PROJECT_ID = 'uplifted-climber-r3zd3';
const DEFAULT_FIRESTORE_DATABASE_ID = 'ai-studio-586a6bd3-c4c1-42f4-8fc3-97de37086931';
const DEFAULT_SITE_ORIGIN = 'https://theimpactremains.goblin00078.workers.dev';
const DEFAULT_FROM_ADDRESS = 'onboarding@resend.dev';
const DEFAULT_FROM_EMAIL = `مكتبة الأثر <${DEFAULT_FROM_ADDRESS}>`;
const IDEMPOTENCY_KEY_RE = /^[a-zA-Z0-9:_-]{8,120}$/;
const IN_FLIGHT_OR_RECENT_TTL_MS = 60 * 1000;
const recentInviteSends = new Map<string, { id: string; expiresAtMs: number }>();
const FIREBASE_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

const DEFAULT_ALLOWED_ORIGINS = [
  'https://theimpactremains.goblin00078.workers.dev',
  'https://ais-dev-f7qlu3lkdtf34u546f5wiu-1008149850100.europe-west2.run.app',
  'https://ais-pre-f7qlu3lkdtf34u546f5wiu-1008149850100.europe-west2.run.app',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
];

const INVITE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const ROLE_LABELS_AR: Record<string, string> = {
  super_admin: 'المالك الأساسي (Super Admin)',
  admin: 'مدير عام (Admin)',
  editor: 'محرر محتوى (Editor)',
  viewer: 'مراجع (Viewer)',
};

let cachedJwks: { keys: Map<string, CryptoKey>; expiresAtMs: number } | null = null;

function buildAllowedOrigins(env: WorkerEnv): Set<string> {
  const extra = (env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  const siteOrigin = (env.SITE_URL || '').trim().replace(/\/+$/, '');
  const list = [...DEFAULT_ALLOWED_ORIGINS, ...extra];
  if (siteOrigin && /^https:\/\/[^/]+$/i.test(siteOrigin)) {
    list.push(siteOrigin);
  }
  return new Set(list);
}

function getCorsHeaders(req: Request, env: WorkerEnv): Record<string, string> {
  const allowed = buildAllowedOrigins(env);
  const origin = (req.headers.get('origin') || '').trim().replace(/\/+$/, '');
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
  if (origin && allowed.has(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

function jsonResponse(
  req: Request,
  env: WorkerEnv,
  status: number,
  body: Record<string, unknown>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...getCorsHeaders(req, env),
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    },
  });
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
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

interface VerifiedUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  idToken: string;
}

type VerifyResult =
  | { ok: true; user: VerifiedUser }
  | { ok: false; status: number; code: string; error: string };

async function verifyFirebaseToken(req: Request, env: WorkerEnv): Promise<VerifyResult> {
  const authHeader = (req.headers.get('authorization') || '').trim();
  if (!/^Bearer\s+/i.test(authHeader)) {
    return {
      ok: false,
      status: 401,
      code: 'missing_auth_header',
      error: 'رمز التحقق (Authorization: Bearer) مطلوب.',
    };
  }
  const idToken = authHeader.replace(/^Bearer\s+/i, '').trim();
  const parts = idToken.split('.');
  if (parts.length !== 3 || idToken.length < 40) {
    return { ok: false, status: 401, code: 'malformed_token', error: 'صيغة رمز Firebase غير صالحة.' };
  }

  const header = decodeJwtPart(parts[0]);
  const claims = decodeJwtPart(parts[1]);
  if (!header || !claims || header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    return { ok: false, status: 401, code: 'malformed_token', error: 'ترويسة رمز Firebase غير صالحة.' };
  }

  const projectId = (env.FIREBASE_PROJECT_ID || DEFAULT_FIREBASE_PROJECT_ID).trim();
  const nowSec = Math.floor(Date.now() / 1000);
  const iss = String(claims.iss || '');
  const aud = String(claims.aud || '');
  const sub = String(claims.sub || '');
  const exp = Number(claims.exp || 0);
  const iat = Number(claims.iat || 0);

  if (aud !== projectId) {
    return { ok: false, status: 401, code: 'invalid_audience', error: 'عدم تطابق معرّف مشروع Firebase.' };
  }
  if (iss !== `https://securetoken.google.com/${projectId}`) {
    return { ok: false, status: 401, code: 'invalid_issuer', error: 'مصدر رمز Firebase غير مطابق.' };
  }
  if (!sub || sub.length > 128) {
    return { ok: false, status: 401, code: 'invalid_token', error: 'معرّف المستخدم غير صالح.' };
  }
  if (!Number.isFinite(exp) || exp <= nowSec - 5) {
    return { ok: false, status: 401, code: 'token_expired', error: 'انتهت صلاحية رمز التحقق المؤقت.' };
  }
  if (!Number.isFinite(iat) || iat > nowSec + 60) {
    return { ok: false, status: 401, code: 'invalid_token', error: 'وقت إصدار الرمز غير صالح.' };
  }

  let cryptoKey: CryptoKey | null = null;
  try {
    cryptoKey = (await getFirebasePublicKey(header.kid, false)) || (await getFirebasePublicKey(header.kid, true));
  } catch {
    return { ok: false, status: 500, code: 'firebase_config_error', error: 'تعذر جلب مفاتيح التحقق من Google.' };
  }
  if (!cryptoKey) {
    return { ok: false, status: 401, code: 'invalid_signature', error: 'مفتاح التوقيع غير معترف به.' };
  }

  const validSig = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    base64UrlToUint8Array(parts[2]),
    new TextEncoder().encode(`${parts[0]}.${parts[1]}`)
  );
  if (!validSig) {
    return { ok: false, status: 401, code: 'invalid_signature', error: 'توقيع الرمز غير صالح.' };
  }

  let uid = sub;
  let email = String(claims.email || '').toLowerCase();
  let emailVerified = Boolean(claims.email_verified);

  const apiKey = (env.FIREBASE_API_KEY || '').trim();
  if (apiKey) {
    try {
      const resp = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken }),
        }
      );
      if (!resp.ok) {
        return { ok: false, status: 401, code: 'invalid_token', error: 'رفضت Firebase التحقق من هذا الحساب.' };
      }
      const data = (await resp.json()) as {
        users?: Array<{ localId?: string; email?: string; emailVerified?: boolean; disabled?: boolean }>;
      };
      const u = data.users?.[0];
      if (!u || u.localId !== sub || u.disabled === true) {
        return { ok: false, status: 401, code: 'user_disabled', error: 'الحساب غير متاح أو معطّل.' };
      }
      uid = u.localId;
      email = String(u.email || email).toLowerCase();
      emailVerified = Boolean(u.emailVerified);
    } catch {
      return { ok: false, status: 500, code: 'firebase_config_error', error: 'تعذر التحقق من حالة الحساب.' };
    }
  }

  return { ok: true, user: { uid, email, emailVerified, idToken } };
}

function firestoreDocUrl(env: WorkerEnv, docPath: string): string {
  const projectId = (env.FIREBASE_PROJECT_ID || DEFAULT_FIREBASE_PROJECT_ID).trim();
  const dbId = (env.FIRESTORE_DATABASE_ID || DEFAULT_FIRESTORE_DATABASE_ID).trim();
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(dbId)}/documents/${docPath}`;
}

function getStringField(doc: Record<string, unknown> | null, key: string): string {
  const fields = doc?.fields as Record<string, { stringValue?: string }> | undefined;
  return typeof fields?.[key]?.stringValue === 'string' ? fields[key].stringValue! : '';
}

function getTimestampMs(doc: Record<string, unknown> | null, key: string): number {
  const fields = doc?.fields as Record<string, { timestampValue?: string }> | undefined;
  const raw = fields?.[key]?.timestampValue;
  if (!raw) return 0;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : 0;
}

async function fetchFirestoreDoc(
  env: WorkerEnv,
  docPath: string,
  bearerToken: string
): Promise<{ status: number; data: Record<string, unknown> | null }> {
  const resp = await fetch(firestoreDocUrl(env, docPath), {
    headers: { Authorization: `Bearer ${bearerToken}` },
  });
  if (!resp.ok) return { status: resp.status, data: null };
  return { status: resp.status, data: (await resp.json()) as Record<string, unknown> };
}

async function isAuthorizedAdmin(env: WorkerEnv, user: VerifiedUser): Promise<boolean> {
  if (!user.emailVerified) return false;
  const ownershipRes = await fetchFirestoreDoc(env, 'systemConfig/ownership', user.idToken);
  if (ownershipRes.status === 200 && getStringField(ownershipRes.data, 'ownerUid') === user.uid) {
    return true;
  }
  const roleRes = await fetchFirestoreDoc(env, `adminRoles/${user.uid}`, user.idToken);
  if (roleRes.status !== 200 || !roleRes.data) return false;
  const status = getStringField(roleRes.data, 'status') || 'active';
  const role = getStringField(roleRes.data, 'role');
  return status === 'active' && role === 'admin';
}

function resolveFromEmail(rawFrom?: string): { from: string; isSandboxSender: boolean } {
  const cleaned = (rawFrom || '').trim();
  if (!cleaned) {
    return { from: DEFAULT_FROM_EMAIL, isSandboxSender: true };
  }
  const bracketMatch = cleaned.match(/^([^<>]{1,80})<\s*([^\s@<>]+@[^\s@<>]+\.[^\s@<>]+)\s*>$/);
  if (bracketMatch) {
    const emailPart = bracketMatch[2].toLowerCase();
    return {
      from: `${bracketMatch[1].trim()} <${emailPart}>`,
      isSandboxSender: emailPart === DEFAULT_FROM_ADDRESS || emailPart.endsWith('@resend.dev'),
    };
  }
  if (EMAIL_RE.test(cleaned)) {
    const emailPart = cleaned.toLowerCase();
    return {
      from: emailPart,
      isSandboxSender: emailPart === DEFAULT_FROM_ADDRESS || emailPart.endsWith('@resend.dev'),
    };
  }
  return { from: DEFAULT_FROM_EMAIL, isSandboxSender: true };
}

function classifyResendError(
  status: number,
  errName: string,
  errMessage: string
): { httpStatus: number; code: string; error: string } {
  const combined = `${errName} ${errMessage}`.toLowerCase();

  if (
    status === 429 ||
    combined.includes('rate_limit') ||
    combined.includes('too many requests')
  ) {
    return {
      httpStatus: 429,
      code: 'resend_rate_limited',
      error: 'تم تجاوز حد الإرسال المؤقت لدى Resend. انتظر قليلاً ثم أعد المحاولة.',
    };
  }

  if (
    combined.includes('only send testing emails') ||
    combined.includes('verify a domain') ||
    combined.includes('domain is not verified') ||
    combined.includes('resend.dev') ||
    (status === 403 && combined.includes('validation_error'))
  ) {
    return {
      httpStatus: 403,
      code: 'resend_sandbox_restricted',
      error:
        'رفضت Resend الإرسال بسبب قيود الخطة المجانية باستخدام onboarding@resend.dev: لا يُسمح بالإرسال إلا إلى عنوان البريد المرتبط بحساب Resend نفسه حتى يتم توثيق نطاق خاص. تم حفظ الدعوة بنجاح ويمكنك مشاركة رابطها يدوياً عبر النسخ أو واتساب.',
    };
  }

  if (
    status === 401 ||
    combined.includes('invalid_api_key') ||
    combined.includes('api key is invalid') ||
    combined.includes('missing_api_key')
  ) {
    return {
      httpStatus: 502,
      code: 'resend_invalid_api_key',
      error:
        'مفتاح RESEND_API_KEY غير صالح أو منتهي الصلاحية في إعدادات Cloudflare Worker. تم حفظ الدعوة ويمكنك مشاركة رابطها يدوياً.',
    };
  }

  return {
    httpStatus: 502,
    code: 'resend_delivery_failed',
    error:
      'تعذر إرسال البريد عبر Resend حالياً. تم حفظ الدعوة بنجاح ويمكنك مشاركة رابطها يدوياً.',
  };
}

function resolveTrustedOrigin(req: Request, env: WorkerEnv): string {
  const allowed = buildAllowedOrigins(env);
  const reqOrigin = (req.headers.get('origin') || '').trim().replace(/\/+$/, '');
  if (reqOrigin && allowed.has(reqOrigin)) return reqOrigin;
  const siteUrl = (env.SITE_URL || '').trim().replace(/\/+$/, '');
  if (siteUrl && /^https:\/\/[^/]+$/i.test(siteUrl)) return siteUrl;
  return DEFAULT_SITE_ORIGIN;
}

async function handleSendInvite(req: Request, env: WorkerEnv): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: getCorsHeaders(req, env) });
  }
  if (req.method !== 'POST') {
    return jsonResponse(req, env, 405, { code: 'method_not_allowed', error: 'الطريقة غير مدعومة.' });
  }

  const resendApiKey = (env.RESEND_API_KEY || '').trim();
  if (!resendApiKey) {
    return jsonResponse(req, env, 503, {
      code: 'resend_not_configured',
      error: 'مفتاح RESEND_API_KEY غير مضاف بعد ضمن Runtime Secrets في Cloudflare Worker.',
    });
  }

  const authRes = await verifyFirebaseToken(req, env);
  if (!authRes.ok) {
    return jsonResponse(req, env, authRes.status, {
      code: authRes.code,
      error: authRes.error,
    });
  }
  const user = authRes.user;
  if (!user.emailVerified) {
    return jsonResponse(req, env, 403, {
      code: 'email_not_verified',
      error: 'يجب أن يكون حساب Google موثّقاً لإرسال الدعوات.',
    });
  }

  const adminOk = await isAuthorizedAdmin(env, user);
  if (!adminOk) {
    return jsonResponse(req, env, 403, {
      code: 'insufficient_role',
      error: 'إرسال الدعوات عبر البريد متاح للمالك أو المدير العام فقط.',
    });
  }

  let payload: Record<string, unknown>;
  try {
    payload = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse(req, env, 400, { code: 'invalid_json', error: 'صيغة الطلب غير صالحة.' });
  }

  const inviteId = String(payload.inviteId || '').trim();
  if (!INVITE_ID_RE.test(inviteId)) {
    return jsonResponse(req, env, 400, { code: 'invalid_invite_id', error: 'معرّف الدعوة غير صالح.' });
  }

  // Strictly load the invite from Firestore using caller's OWN Bearer token to prevent arbitrary spam.
  const inviteRes = await fetchFirestoreDoc(env, `adminInvites/${inviteId}`, user.idToken);
  if (inviteRes.status !== 200 || !inviteRes.data) {
    return jsonResponse(req, env, 404, {
      code: 'invite_not_found',
      error: 'تعذر العثور على سجل الدعوة في Firestore.',
    });
  }

  const inviteStatus = getStringField(inviteRes.data, 'status');
  const inviteEmail = getStringField(inviteRes.data, 'email').trim().toLowerCase();
  const inviteRole = getStringField(inviteRes.data, 'role');
  const inviteName = getStringField(inviteRes.data, 'displayName').trim().slice(0, 100);
  const expiresAtMs = getTimestampMs(inviteRes.data, 'expiresAt');

  if (inviteStatus !== 'pending') {
    return jsonResponse(req, env, 409, {
      code: 'invite_not_pending',
      error: 'لا يمكن إرسال بريد لدعوة ليست في حالة الانتظار.',
    });
  }
  if (!EMAIL_RE.test(inviteEmail) || inviteEmail.length > 160) {
    return jsonResponse(req, env, 400, {
      code: 'invalid_email',
      error: 'البريد الإلكتروني المسجّل في الدعوة غير صالح.',
    });
  }
  if (!expiresAtMs || expiresAtMs <= Date.now()) {
    return jsonResponse(req, env, 409, {
      code: 'invite_expired',
      error: 'انتهت صلاحية هذه الدعوة.',
    });
  }

  const inviteUpdatedAtMs = getTimestampMs(inviteRes.data, 'updatedAt') || expiresAtMs;
  const rawIdempotencyKey = String(payload.idempotencyKey || '').trim();
  const idempotencyKey = IDEMPOTENCY_KEY_RE.test(rawIdempotencyKey)
    ? rawIdempotencyKey
    : `invite-${inviteId}-${Math.floor(inviteUpdatedAtMs / 1000)}`;

  // Short-lived per-isolate dedup guard to avoid duplicate Resend sends on burst retries
  const nowMs = Date.now();
  for (const [k, v] of recentInviteSends.entries()) {
    if (v.expiresAtMs <= nowMs) recentInviteSends.delete(k);
  }
  const existingSend = recentInviteSends.get(idempotencyKey);
  if (existingSend && existingSend.expiresAtMs > nowMs) {
    return jsonResponse(req, env, 200, {
      ok: true,
      id: existingSend.id,
      email: inviteEmail,
      deduplicated: true,
    });
  }

  const trustedOrigin = resolveTrustedOrigin(req, env);
  const inviteUrl = `${trustedOrigin}/admin?invite=${encodeURIComponent(inviteId)}`;
  const roleLabel = ROLE_LABELS_AR[inviteRole] || 'عضو فريق';
  const greetingName = inviteName ? ` ${escapeHtml(inviteName)}` : '';
  const safeUrl = escapeHtml(inviteUrl);
  const safeEmail = escapeHtml(inviteEmail);
  const safeRole = escapeHtml(roleLabel);
  const expiryDateAr = escapeHtml(new Date(expiresAtMs).toLocaleDateString('ar-SA'));

  const { from: fromEmail, isSandboxSender } = resolveFromEmail(env.RESEND_FROM_EMAIL);
  const html = `
<!doctype html>
<html lang="ar" dir="rtl">
  <body style="font-family: 'Segoe UI', Tahoma, Arial, sans-serif; background:#f7f4ee; color:#1c1917; padding:24px; direction:rtl; text-align:right;">
    <div style="max-width:560px; margin:0 auto; background:#ffffff; border:1px solid #e7e0d4; border-radius:16px; padding:28px;">
      <h1 style="margin:0 0 12px; font-size:20px; color:#1c1917;">دعوة للانضمام إلى إدارة «مكتبة الأثر»</h1>
      <p style="margin:0 0 14px; font-size:14px; line-height:1.8;">مرحباً${greetingName}،</p>
      <p style="margin:0 0 16px; font-size:14px; line-height:1.8;">
        تمت دعوتك للانضمام إلى فريق إدارة منصة <strong>مكتبة الأثر</strong> بصلاحية:
        <strong>${safeRole}</strong>.
      </p>
      <p style="margin:22px 0;">
        <a href="${safeUrl}" style="display:inline-block; background:#8b5e34; color:#ffffff; text-decoration:none; padding:12px 24px; border-radius:10px; font-size:14px; font-weight:bold;">
          قبول الدعوة والدخول إلى لوحة الإدارة
        </a>
      </p>
      <p style="margin:0 0 8px; font-size:12px; color:#57534e; line-height:1.7;">
        سجّل الدخول بحساب Google المطابق للبريد: <span dir="ltr">${safeEmail}</span>.
      </p>
      <p style="margin:0; font-size:12px; color:#78716c;">
        تنتهي صلاحية الدعوة بتاريخ: ${expiryDateAr}.
      </p>
    </div>
  </body>
</html>`.trim();

  const text = `دعوة للانضمام إلى إدارة «مكتبة الأثر»\n\nالصلاحية: ${roleLabel}\nافتح الرابط وسجّل الدخول بحساب Google (${inviteEmail}):\n${inviteUrl}\n\nتنتهي الصلاحية: ${new Date(expiresAtMs).toLocaleDateString('ar-SA')}`;

  try {
    const resendResp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [inviteEmail],
        subject: 'دعوة لإدارة منصة مكتبة الأثر',
        html,
        text,
      }),
    });

    if (!resendResp.ok) {
      let resendErrName = '';
      let resendErrMessage = '';
      try {
        const errJson = (await resendResp.json()) as { name?: string; message?: string };
        resendErrName = String(errJson?.name || '');
        resendErrMessage = String(errJson?.message || '');
      } catch {
        resendErrName = '';
        resendErrMessage = '';
      }
      const classified = classifyResendError(resendResp.status, resendErrName, resendErrMessage);
      console.warn(
        '[worker] resend send failed',
        JSON.stringify({
          status: resendResp.status,
          resendError: resendErrName || 'unknown',
          mappedCode: classified.code,
          sandboxSender: isSandboxSender,
        })
      );
      return jsonResponse(req, env, classified.httpStatus, {
        code: classified.code,
        error: classified.error,
        sandboxSender: isSandboxSender,
      });
    }

    let resendData: { id?: string } | null = null;
    try {
      resendData = (await resendResp.json()) as { id?: string };
    } catch {
      resendData = null;
    }
    const emailId = String(resendData?.id || '').trim();
    if (!emailId) {
      return jsonResponse(req, env, 502, {
        code: 'resend_invalid_response',
        error: 'لم تؤكد Resend استلام رسالة الدعوة (معرّف الرسالة مفقود). يمكنك مشاركة الرابط يدوياً.',
      });
    }

    recentInviteSends.set(idempotencyKey, {
      id: emailId,
      expiresAtMs: Date.now() + IN_FLIGHT_OR_RECENT_TTL_MS,
    });

    return jsonResponse(req, env, 200, {
      ok: true,
      id: emailId,
      email: inviteEmail,
      sandboxSender: isSandboxSender,
      deduplicated: false,
    });
  } catch {
    return jsonResponse(req, env, 502, {
      code: 'resend_network_error',
      error: 'تعذر الاتصال بخدمة Resend لإرسال الدعوة. تم حفظ الدعوة ويمكنك مشاركة رابطها يدوياً.',
    });
  }
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/api/admin/send-invite') {
      return handleSendInvite(request, env);
    }

    if (url.pathname.startsWith('/api/')) {
      return jsonResponse(request, env, 404, {
        code: 'not_found',
        error: 'المسار البرمجي غير موجود.',
      });
    }

    return ogAssetWorker.fetch(request, env);
  },
};
