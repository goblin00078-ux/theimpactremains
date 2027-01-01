
/**
 * Cloudflare Worker for «مكتبة الأثر»
 *
 * - Serves the React SPA through worker-og.
 * - Sends admin invitations through Gmail API.
 * - Provides secure Google OAuth setup endpoints.
 * - Preserves Firebase authentication and Firestore authorization.
 */

import ogAssetWorker from './worker-og';

export interface WorkerEnv {
  ASSETS: { fetch(request: Request): Promise<Response> };

  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GOOGLE_REFRESH_TOKEN?: string;
  GOOGLE_OAUTH_STATE_SECRET?: string;
  GMAIL_TOKEN_ENCRYPTION_KEY?: string;
  GMAIL_TOKENS?: {
    get(key: string): Promise<string | null>;
    put(key: string, value: string): Promise<void>;
  };

  OAUTH_TICKETS?: {
    idFromName(name: string): unknown;
    get(id: unknown): { fetch(request: Request): Promise<Response> };
  };

  FIREBASE_PROJECT_ID?: string;
  FIRESTORE_DATABASE_ID?: string;
  FIREBASE_API_KEY?: string;

  ALLOWED_ORIGINS?: string;
  SITE_URL?: string;
}

const DEFAULT_FIREBASE_PROJECT_ID = 'uplifted-climber-r3zd3';
const DEFAULT_FIRESTORE_DATABASE_ID =
  'ai-studio-586a6bd3-c4c1-42f4-8fc3-97de37086931';

const DEFAULT_SITE_ORIGIN =
  'https://theimpactremains.goblin00078.workers.dev';

const GOOGLE_SCOPE = 'https://www.googleapis.com/auth/gmail.send';
const GOOGLE_CALLBACK_PATH = '/oauth/google/callback';
const GOOGLE_AUTHORIZE_PATH = '/oauth/google/authorize';

const FIREBASE_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

const DEFAULT_ALLOWED_ORIGINS = [
  DEFAULT_SITE_ORIGIN,
  'https://ais-dev-f7qlu3lkdtf34u546f5wiu-1008149850100.europe-west2.run.app',
  'https://ais-pre-f7qlu3lkdtf34u546f5wiu-1008149850100.europe-west2.run.app',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
];

const INVITE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const IDEMPOTENCY_KEY_RE = /^[a-zA-Z0-9:_-]{8,120}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const IN_FLIGHT_OR_RECENT_TTL_MS = 60 * 1000;
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const OAUTH_TICKET_TTL_MS = 60 * 1000;

const recentInviteSends = new Map<
  string,
  { id: string; expiresAtMs: number }
>();

const ROLE_LABELS_AR: Record<string, string> = {
  super_admin: 'المالك الأساسي (Super Admin)',
  admin: 'مدير عام (Admin)',
  editor: 'محرر محتوى (Editor)',
  viewer: 'مراجع (Viewer)',
};

let cachedJwks: {
  keys: Map<string, CryptoKey>;
  expiresAtMs: number;
} | null = null;

/* -------------------------------------------------------------------------- */
/* Configuration and responses                                                */
/* -------------------------------------------------------------------------- */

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

function getCorsHeaders(
  req: Request,
  env: WorkerEnv
): Record<string, string> {
  const allowed = buildAllowedOrigins(env);

  const origin = (req.headers.get('origin') || '')
    .trim()
    .replace(/\/+$/, '');

  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, content-type',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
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

function htmlResponse(
  status: number,
  html: string,
  extraHeaders: Record<string, string> = {}
): Response {
  return new Response(html, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store, max-age=0',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy':
        "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      ...extraHeaders,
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

function getSiteOrigin(env: WorkerEnv): string {
  const configured = (env.SITE_URL || '').trim().replace(/\/+$/, '');

  if (/^https:\/\/[^/]+$/i.test(configured)) {
    return configured;
  }

  return DEFAULT_SITE_ORIGIN;
}

function getGoogleCallbackUrl(env: WorkerEnv): string {
  return `${getSiteOrigin(env)}${GOOGLE_CALLBACK_PATH}`;
}

/* -------------------------------------------------------------------------- */
/* Encoding helpers                                                           */
/* -------------------------------------------------------------------------- */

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

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';

  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }

  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function utf8ToBase64(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = '';

  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }

  return btoa(binary);
}

function decodeJwtPart(part: string): Record<string, unknown> | null {
  try {
    const text = new TextDecoder().decode(
      base64UrlToUint8Array(part)
    );

    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function getCookie(req: Request, name: string): string {
  const cookieHeader = req.headers.get('cookie') || '';

  for (const item of cookieHeader.split(';')) {
    const [key, ...value] = item.trim().split('=');

    if (key === name) {
      return value.join('=');
    }
  }

  return '';
}

/* -------------------------------------------------------------------------- */
/* Firebase token verification                                                */
/* -------------------------------------------------------------------------- */

async function getFirebasePublicKey(
  kid: string,
  forceReload = false
): Promise<CryptoKey | null> {
  const now = Date.now();

  if (!forceReload && cachedJwks && cachedJwks.expiresAtMs > now) {
    const hit = cachedJwks.keys.get(kid);

    if (hit) return hit;
  }

  const resp = await fetch(FIREBASE_JWKS_URL);

  if (!resp.ok) return null;

  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);

  const ttlSec = maxAgeMatch
    ? Math.min(21600, Math.max(60, Number(maxAgeMatch[1])))
    : 3600;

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
        {
          name: 'RSASSA-PKCS1-v1_5',
          hash: 'SHA-256',
        },
        false,
        ['verify']
      );

      map.set(jwk.kid, key);
    } catch {
      // Ignore malformed public keys.
    }
  }

  cachedJwks = {
    keys: map,
    expiresAtMs: now + ttlSec * 1000,
  };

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
  | {
      ok: false;
      status: number;
      code: string;
      error: string;
    };

async function verifyFirebaseToken(
  req: Request,
  env: WorkerEnv
): Promise<VerifyResult> {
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
    return {
      ok: false,
      status: 401,
      code: 'malformed_token',
      error: 'صيغة رمز Firebase غير صالحة.',
    };
  }

  const header = decodeJwtPart(parts[0]);
  const claims = decodeJwtPart(parts[1]);

  if (
    !header ||
    !claims ||
    header.alg !== 'RS256' ||
    typeof header.kid !== 'string' ||
    !header.kid
  ) {
    return {
      ok: false,
      status: 401,
      code: 'malformed_token',
      error: 'ترويسة رمز Firebase غير صالحة.',
    };
  }

  const projectId = (
    env.FIREBASE_PROJECT_ID || DEFAULT_FIREBASE_PROJECT_ID
  ).trim();

  const nowSec = Math.floor(Date.now() / 1000);

  const iss = String(claims.iss || '');
  const aud = String(claims.aud || '');
  const sub = String(claims.sub || '');
  const exp = Number(claims.exp || 0);
  const iat = Number(claims.iat || 0);

  if (aud !== projectId) {
    return {
      ok: false,
      status: 401,
      code: 'invalid_audience',
      error: 'عدم تطابق معرّف مشروع Firebase.',
    };
  }

  if (iss !== `https://securetoken.google.com/${projectId}`) {
    return {
      ok: false,
      status: 401,
      code: 'invalid_issuer',
      error: 'مصدر رمز Firebase غير مطابق.',
    };
  }

  if (!sub || sub.length > 128) {
    return {
      ok: false,
      status: 401,
      code: 'invalid_token',
      error: 'معرّف المستخدم غير صالح.',
    };
  }

  if (!Number.isFinite(exp) || exp <= nowSec - 5) {
    return {
      ok: false,
      status: 401,
      code: 'token_expired',
      error: 'انتهت صلاحية رمز التحقق المؤقت.',
    };
  }

  if (!Number.isFinite(iat) || iat > nowSec + 60) {
    return {
      ok: false,
      status: 401,
      code: 'invalid_token',
      error: 'وقت إصدار الرمز غير صالح.',
    };
  }

  let cryptoKey: CryptoKey | null = null;

  try {
    cryptoKey =
      (await getFirebasePublicKey(header.kid, false)) ||
      (await getFirebasePublicKey(header.kid, true));
  } catch {
    return {
      ok: false,
      status: 500,
      code: 'firebase_config_error',
      error: 'تعذر جلب مفاتيح التحقق من Google.',
    };
  }

  if (!cryptoKey) {
    return {
      ok: false,
      status: 401,
      code: 'invalid_signature',
      error: 'مفتاح التوقيع غير معترف به.',
    };
  }

  const validSig = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    base64UrlToUint8Array(parts[2]),
    new TextEncoder().encode(`${parts[0]}.${parts[1]}`)
  );

  if (!validSig) {
    return {
      ok: false,
      status: 401,
      code: 'invalid_signature',
      error: 'توقيع الرمز غير صالح.',
    };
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
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ idToken }),
        }
      );

      if (!resp.ok) {
        return {
          ok: false,
          status: 401,
          code: 'invalid_token',
          error: 'رفضت Firebase التحقق من هذا الحساب.',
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

      const u = data.users?.[0];

      if (!u || u.localId !== sub || u.disabled === true) {
        return {
          ok: false,
          status: 401,
          code: 'user_disabled',
          error: 'الحساب غير متاح أو معطّل.',
        };
      }

      uid = u.localId;
      email = String(u.email || email).toLowerCase();
      emailVerified = Boolean(u.emailVerified);
    } catch {
      return {
        ok: false,
        status: 500,
        code: 'firebase_config_error',
        error: 'تعذر التحقق من حالة الحساب.',
      };
    }
  }

  return {
    ok: true,
    user: {
      uid,
      email,
      emailVerified,
      idToken,
    },
  };
}

/* -------------------------------------------------------------------------- */
/* Firestore authorization                                                    */
/* -------------------------------------------------------------------------- */

function firestoreDocUrl(
  env: WorkerEnv,
  docPath: string
): string {
  const projectId = (
    env.FIREBASE_PROJECT_ID || DEFAULT_FIREBASE_PROJECT_ID
  ).trim();

  const dbId = (
    env.FIRESTORE_DATABASE_ID || DEFAULT_FIRESTORE_DATABASE_ID
  ).trim();

  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(
    dbId
  )}/documents/${docPath}`;
}

function getStringField(
  doc: Record<string, unknown> | null,
  key: string
): string {
  const fields = doc?.fields as
    | Record<string, { stringValue?: string }>
    | undefined;

  return typeof fields?.[key]?.stringValue === 'string'
    ? fields[key].stringValue!
    : '';
}

function getTimestampMs(
  doc: Record<string, unknown> | null,
  key: string
): number {
  const fields = doc?.fields as
    | Record<string, { timestampValue?: string }>
    | undefined;

  const raw = fields?.[key]?.timestampValue;

  if (!raw) return 0;

  const ms = Date.parse(raw);

  return Number.isFinite(ms) ? ms : 0;
}

async function fetchFirestoreDoc(
  env: WorkerEnv,
  docPath: string,
  bearerToken: string
): Promise<{
  status: number;
  data: Record<string, unknown> | null;
}> {
  const resp = await fetch(firestoreDocUrl(env, docPath), {
    headers: {
      Authorization: `Bearer ${bearerToken}`,
    },
  });

  if (!resp.ok) {
    return {
      status: resp.status,
      data: null,
    };
  }

  return {
    status: resp.status,
    data: (await resp.json()) as Record<string, unknown>,
  };
}

async function isAuthorizedAdmin(
  env: WorkerEnv,
  user: VerifiedUser
): Promise<boolean> {
  if (!user.emailVerified) return false;

  const ownershipRes = await fetchFirestoreDoc(
    env,
    'systemConfig/ownership',
    user.idToken
  );

  if (
    ownershipRes.status === 200 &&
    getStringField(ownershipRes.data, 'ownerUid') === user.uid
  ) {
    return true;
  }

  const roleRes = await fetchFirestoreDoc(
    env,
    `adminRoles/${user.uid}`,
    user.idToken
  );

  if (roleRes.status !== 200 || !roleRes.data) {
    return false;
  }

  const status = getStringField(roleRes.data, 'status');

  const role = getStringField(roleRes.data, 'role');

  return status === 'active' && role === 'admin';
}

async function isOwner(
  env: WorkerEnv,
  user: VerifiedUser
): Promise<boolean> {
  if (!user.emailVerified) return false;

  const ownershipRes = await fetchFirestoreDoc(
    env,
    'systemConfig/ownership',
    user.idToken
  );

  return (
    ownershipRes.status === 200 &&
    getStringField(ownershipRes.data, 'ownerUid') === user.uid
  );
}

/* -------------------------------------------------------------------------- */
/* Google OAuth setup                                                         */
/* -------------------------------------------------------------------------- */

async function signOAuthState(
  payload: string,
  secret: string
): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    {
      name: 'HMAC',
      hash: 'SHA-256',
    },
    false,
    ['sign']
  );

  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(payload)
  );

  return bytesToBase64Url(new Uint8Array(signature));
}

function constantTimeEqual(left: string, right: string): boolean {
  const a = new TextEncoder().encode(left);
  const b = new TextEncoder().encode(right);

  if (a.length !== b.length) return false;

  // Constant-time comparison; SubtleCrypto has no timingSafeEqual method.
  let difference = 0;

  for (let i = 0; i < a.length; i++) {
    difference |= a[i] ^ b[i];
  }

  return difference === 0;
}

async function verifyOAuthStateSignature(
  payload: string,
  signature: string,
  secret: string
): Promise<boolean> {
  const expected = await signOAuthState(payload, secret);
  return constantTimeEqual(expected, signature);
}

function createGoogleAuthorizationUrl(
  env: WorkerEnv,
  state: string
): string {
  const googleUrl = new URL(
    'https://accounts.google.com/o/oauth2/v2/auth'
  );

  googleUrl.searchParams.set(
    'client_id',
    (env.GOOGLE_CLIENT_ID || '').trim()
  );
  googleUrl.searchParams.set(
    'redirect_uri',
    getGoogleCallbackUrl(env)
  );
  googleUrl.searchParams.set('response_type', 'code');
  googleUrl.searchParams.set('scope', GOOGLE_SCOPE);
  googleUrl.searchParams.set('access_type', 'offline');
  googleUrl.searchParams.set('prompt', 'consent');
  googleUrl.searchParams.set('include_granted_scopes', 'true');
  googleUrl.searchParams.set('state', state);

  return googleUrl.toString();
}

/**
 * POST endpoint:
 * Authenticates the Firebase owner and returns a short-lived URL.
 * The frontend must navigate to authorizationUrl using window.location.assign().
 */
async function handleGoogleOAuthStart(
  req: Request,
  env: WorkerEnv
): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: getCorsHeaders(req, env),
    });
  }

  if (req.method !== 'POST') {
    return jsonResponse(req, env, 405, {
      code: 'method_not_allowed',
      error: 'الطريقة غير مدعومة.',
    });
  }

  const clientId = (env.GOOGLE_CLIENT_ID || '').trim();
  const stateSecret = (env.GOOGLE_OAUTH_STATE_SECRET || '').trim();

  if (!clientId || !stateSecret) {
    return jsonResponse(req, env, 503, {
      code: 'google_oauth_not_configured',
      error: 'إعدادات Google OAuth غير مكتملة في Cloudflare.',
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

  if (!(await isOwner(env, user))) {
    return jsonResponse(req, env, 403, {
      code: 'owner_only',
      error: 'ربط Gmail متاح للمالك الأساسي فقط.',
    });
  }

  const nonceBytes = crypto.getRandomValues(new Uint8Array(32));
  const nonce = bytesToBase64Url(nonceBytes);
  const issuedAt = Date.now();
  const ticketId = bytesToBase64Url(
    crypto.getRandomValues(new Uint8Array(24))
  );

  const statePayload = JSON.stringify({
    uid: user.uid,
    nonce,
    issuedAt,
  });

  const encodedStatePayload = bytesToBase64Url(
    new TextEncoder().encode(statePayload)
  );

  const stateSignature = await signOAuthState(
    encodedStatePayload,
    stateSecret
  );

  const state = `${encodedStatePayload}.${stateSignature}`;

  // A short-lived signed ticket carries the OAuth state to a top-level
  // Worker navigation, where the nonce cookie can be set as a first-party cookie.
  const ticketPayload = JSON.stringify({
    uid: user.uid,
    ticketId,
    state,
    nonce,
    issuedAt,
  });

  const encodedTicketPayload = bytesToBase64Url(
    new TextEncoder().encode(ticketPayload)
  );

  const ticketSignature = await signOAuthState(
    encodedTicketPayload,
    stateSecret
  );

  const ticket = `${encodedTicketPayload}.${ticketSignature}`;

  if (!env.OAUTH_TICKETS) {
    return jsonResponse(req, env, 503, {
      code: 'oauth_ticket_store_unavailable',
      error: 'خدمة حماية التفويض غير مهيأة.',
    });
  }

  try {
    const ticketStore = env.OAUTH_TICKETS.get(
      env.OAUTH_TICKETS.idFromName(ticketId)
    );

    const storeResponse = await ticketStore.fetch(
      new Request('https://oauth-ticket.internal/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ticketId,
          expiresAt: issuedAt + OAUTH_TICKET_TTL_MS,
        }),
      })
    );

    if (!storeResponse.ok) {
      return jsonResponse(req, env, 503, {
        code: 'oauth_ticket_creation_failed',
        error: 'تعذر إنشاء تذكرة التفويض الآمنة. أعد المحاولة.',
      });
    }
  } catch {
    return jsonResponse(req, env, 503, {
      code: 'oauth_ticket_store_unavailable',
      error: 'تعذر الاتصال بخدمة حماية التفويض.',
    });
  }

  const authorizationUrl = new URL(
    GOOGLE_AUTHORIZE_PATH,
    getSiteOrigin(env)
  );

  authorizationUrl.searchParams.set('ticket', ticket);

  return jsonResponse(req, env, 200, {
    ok: true,
    authorizationUrl: authorizationUrl.toString(),
  });
}

/**
 * GET endpoint:
 * Validates the short-lived signed ticket, sets the nonce cookie on the
 * Worker origin, then redirects the browser to Google's consent screen.
 */
async function handleGoogleOAuthAuthorize(
  req: Request,
  env: WorkerEnv
): Promise<Response> {
  if (req.method !== 'GET') {
    return htmlResponse(405, '<h2>الطريقة غير مدعومة.</h2>');
  }

  const secret = (env.GOOGLE_OAUTH_STATE_SECRET || '').trim();
  const clientId = (env.GOOGLE_CLIENT_ID || '').trim();

  if (!secret || !clientId) {
    return htmlResponse(
      503,
      '<h2>إعدادات Google OAuth غير مكتملة.</h2>'
    );
  }

  const url = new URL(req.url);
  const ticket = url.searchParams.get('ticket') || '';
  const parts = ticket.split('.');

  if (parts.length !== 2) {
    return htmlResponse(400, '<h2>رابط التفويض غير صالح.</h2>');
  }

  const [encodedPayload, signature] = parts;

  const validTicket = await verifyOAuthStateSignature(
    encodedPayload,
    signature,
    secret
  );

  if (!validTicket) {
    return htmlResponse(400, '<h2>فشل التحقق من رابط التفويض.</h2>');
  }

  let ticketData: {
    uid?: string;
    ticketId?: string;
    state?: string;
    nonce?: string;
    issuedAt?: number;
  };

  try {
    ticketData = JSON.parse(
      new TextDecoder().decode(
        base64UrlToUint8Array(encodedPayload)
      )
    );
  } catch {
    return htmlResponse(400, '<h2>بيانات التفويض غير صالحة.</h2>');
  }

  const ticketUid = String(ticketData.uid || "");
  const issuedAt = Number(ticketData.issuedAt || 0);
  const nonce = String(ticketData.nonce || '');
  const state = String(ticketData.state || '');

  if (
    !ticketUid ||
    !state ||
    !nonce ||
    !issuedAt ||
    Date.now() - issuedAt > OAUTH_TICKET_TTL_MS ||
    Date.now() < issuedAt
  ) {
    return htmlResponse(
      400,
      '<h2>انتهت صلاحية رابط التفويض. أعد المحاولة من لوحة الإدارة.</h2>'
    );
  }

  const stateParts = state.split('.');

  if (stateParts.length !== 2) {
    return htmlResponse(400, '<h2>حالة OAuth غير صالحة.</h2>');
  }

  const stateValid = await verifyOAuthStateSignature(
    stateParts[0],
    stateParts[1],
    secret
  );

  if (!stateValid) {
    return htmlResponse(400, '<h2>فشل التحقق من حالة OAuth.</h2>');
  }

  let stateData: {
    uid?: string;
    nonce?: string;
    issuedAt?: number;
  };

  try {
    stateData = JSON.parse(
      new TextDecoder().decode(
        base64UrlToUint8Array(stateParts[0])
      )
    );
  } catch {
    return htmlResponse(400, '<h2>بيانات حالة OAuth غير صالحة.</h2>');
  }

  if (
    !stateData.uid ||
    stateData.uid !== ticketUid ||
    stateData.nonce !== nonce ||
    !stateData.issuedAt ||
    Date.now() - stateData.issuedAt > OAUTH_STATE_TTL_MS ||
    Date.now() < stateData.issuedAt
  ) {
    return htmlResponse(400, '<h2>انتهت صلاحية جلسة التفويض.</h2>');
  }

  const ticketId = String(ticketData.ticketId || '');

  if (!/^[A-Za-z0-9_-]{32,64}$/.test(ticketId)) {
    return htmlResponse(400, '<h2>معرّف تذكرة التفويض غير صالح.</h2>');
  }

  if (!env.OAUTH_TICKETS) {
    return htmlResponse(503, '<h2>خدمة حماية التفويض غير مهيأة.</h2>');
  }

  try {
    const ticketStore = env.OAUTH_TICKETS.get(
      env.OAUTH_TICKETS.idFromName(ticketId)
    );

    const consumeResponse = await ticketStore.fetch(
      new Request('https://oauth-ticket.internal/consume', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ticketId }),
      })
    );

    if (!consumeResponse.ok) {
      return htmlResponse(
        400,
        '<h2>هذه التذكرة استُخدمت سابقاً أو انتهت صلاحيتها. ابدأ الربط من لوحة الإدارة مجدداً.</h2>'
      );
    }
  } catch {
    return htmlResponse(
      503,
      '<h2>تعذر التحقق من تذكرة التفويض. حاول مجدداً.</h2>'
    );
  }

  const googleUrl = createGoogleAuthorizationUrl(env, state);

  return new Response(null, {
    status: 302,
    headers: {
      Location: googleUrl,
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'Set-Cookie':
        `google_oauth_nonce=${nonce}; HttpOnly; Secure; SameSite=Lax; Path=${GOOGLE_CALLBACK_PATH}; Max-Age=600`,
    },
  });
}

async function handleGoogleOAuthCallback(
  req: Request,
  env: WorkerEnv
): Promise<Response> {
  if (req.method !== 'GET') {
    return htmlResponse(405, '<h2>طريقة الطلب غير مسموح بها.</h2>');
  }

  const url = new URL(req.url);

  const code = url.searchParams.get('code') || '';
  const state = url.searchParams.get('state') || '';
  const googleError = url.searchParams.get('error') || '';

  const clearCookie =
    `google_oauth_nonce=; HttpOnly; Secure; SameSite=Lax; Path=${GOOGLE_CALLBACK_PATH}; Max-Age=0`;

  if (googleError) {
    return htmlResponse(
      400,
      '<h2>تم إلغاء ربط Gmail أو رفض الإذن.</h2>',
      { 'Set-Cookie': clearCookie }
    );
  }

  if (!code || !state || !env.GOOGLE_OAUTH_STATE_SECRET) {
    return htmlResponse(
      400,
      '<h2>بيانات OAuth غير مكتملة.</h2>',
      { 'Set-Cookie': clearCookie }
    );
  }

  const parts = state.split('.');

  if (parts.length !== 2) {
    return htmlResponse(
      400,
      '<h2>حالة OAuth غير صالحة.</h2>',
      { 'Set-Cookie': clearCookie }
    );
  }

  const [encodedPayload, signature] = parts;

  const validSignature = await verifyOAuthStateSignature(
    encodedPayload,
    signature,
    env.GOOGLE_OAUTH_STATE_SECRET
  );

  if (!validSignature) {
    return htmlResponse(
      400,
      '<h2>فشل التحقق الأمني من OAuth.</h2>',
      { 'Set-Cookie': clearCookie }
    );
  }

  let stateData: {
    uid?: string;
    nonce?: string;
    issuedAt?: number;
  };

  try {
    stateData = JSON.parse(
      new TextDecoder().decode(
        base64UrlToUint8Array(encodedPayload)
      )
    );
  } catch {
    return htmlResponse(
      400,
      '<h2>بيانات OAuth غير صالحة.</h2>',
      { 'Set-Cookie': clearCookie }
    );
  }

  const cookieNonce = getCookie(req, 'google_oauth_nonce');

  if (
    !cookieNonce ||
    typeof stateData.nonce !== 'string' ||
    !constantTimeEqual(cookieNonce, stateData.nonce) ||
    !stateData.uid ||
    !stateData.issuedAt ||
    Date.now() - stateData.issuedAt > OAUTH_STATE_TTL_MS ||
    Date.now() < stateData.issuedAt
  ) {
    return htmlResponse(
      400,
      '<h2>انتهت صلاحية جلسة الربط أو فشل التحقق منها. أعد المحاولة.</h2>',
      { 'Set-Cookie': clearCookie }
    );
  }

  const clientId = (env.GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = (env.GOOGLE_CLIENT_SECRET || '').trim();

  if (!clientId || !clientSecret) {
    return htmlResponse(
      503,
      '<h2>إعدادات Google OAuth غير مكتملة.</h2>',
      { 'Set-Cookie': clearCookie }
    );
  }

  try {
    const tokenResp = await fetch(
      'https://oauth2.googleapis.com/token',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: getGoogleCallbackUrl(env),
          grant_type: 'authorization_code',
        }),
      }
    );

    const tokenData = (await tokenResp.json()) as {
      refresh_token?: string;
      error?: string;
      error_description?: string;
    };

    if (!tokenResp.ok) {
      return htmlResponse(
        502,
        `<h2>فشل الحصول على تصريح Google.</h2><p>${escapeHtml(
          tokenData.error_description || tokenData.error || 'حاول إعادة الربط.'
        )}</p>`,
        { 'Set-Cookie': clearCookie }
      );
    }

    if (tokenData.refresh_token) {
      await saveGmailRefreshToken(env, tokenData.refresh_token);
    } else {
      const existingToken = await readStoredGmailRefreshToken(env);
      if (!existingToken) {
        return htmlResponse(
          502,
          '<h2>لم تُصدر Google رمز تحديث جديدًا ولا يوجد رمز محفوظ. أعد الربط مع تفعيل الموافقة.</h2>',
          { 'Set-Cookie': clearCookie }
        );
      }

      // Migrate the legacy secret into encrypted KV storage.
      await saveGmailRefreshToken(env, existingToken);
    }

    const destination = `${getSiteOrigin(env)}/admin?gmail=connected`;
    return new Response(null, {
      status: 303,
      headers: {
        Location: destination,
        'Set-Cookie': clearCookie,
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
      },
    });
  } catch {
    return htmlResponse(
      502,
      '<h2>تعذر الاتصال بخدمة Google OAuth. حاول مرة أخرى.</h2>',
      { 'Set-Cookie': clearCookie }
    );
  }
}

/* -------------------------------------------------------------------------- */
/* Gmail API                                                                  */
/* -------------------------------------------------------------------------- */

const GMAIL_REFRESH_TOKEN_KV_KEY = 'gmail:refresh-token';

async function getGmailCryptoKey(env: WorkerEnv): Promise<CryptoKey> {
  const secret = (env.GMAIL_TOKEN_ENCRYPTION_KEY || '').trim();
  if (!secret) {
    throw new Error('Gmail token encryption key is not configured.');
  }

  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(secret)
  );

  return crypto.subtle.importKey(
    'raw',
    digest,
    { name: 'AES-GCM' },
    false,
    ['encrypt', 'decrypt']
  );
}

async function encryptGmailRefreshToken(
  env: WorkerEnv,
  refreshToken: string
): Promise<string> {
  const key = await getGmailCryptoKey(env);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(refreshToken)
  );

  return JSON.stringify({
    version: 1,
    iv: bytesToBase64Url(iv),
    ciphertext: bytesToBase64Url(new Uint8Array(encrypted)),
  });
}

async function decryptGmailRefreshToken(
  env: WorkerEnv,
  stored: string
): Promise<string | null> {
  try {
    const record = JSON.parse(stored) as {
      version?: number;
      iv?: string;
      ciphertext?: string;
    };

    if (
      record.version !== 1 ||
      !record.iv ||
      !record.ciphertext
    ) {
      return null;
    }

    const key = await getGmailCryptoKey(env);
    const decrypted = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: base64UrlToUint8Array(record.iv),
      },
      key,
      base64UrlToUint8Array(record.ciphertext)
    );

    return new TextDecoder().decode(decrypted) || null;
  } catch {
    return null;
  }
}

async function readStoredGmailRefreshToken(
  env: WorkerEnv
): Promise<string | null> {
  if (env.GMAIL_TOKENS) {
    const stored = await env.GMAIL_TOKENS.get(
      GMAIL_REFRESH_TOKEN_KV_KEY
    );

    if (stored) {
      const decrypted = await decryptGmailRefreshToken(env, stored);
      if (decrypted) return decrypted;
    }
  }

  // Temporary backward-compatible fallback.
  return (env.GOOGLE_REFRESH_TOKEN || '').trim() || null;
}

async function saveGmailRefreshToken(
  env: WorkerEnv,
  refreshToken: string
): Promise<void> {
  if (!env.GMAIL_TOKENS) {
    throw new Error('GMAIL_TOKENS KV binding is not configured.');
  }

  const encrypted = await encryptGmailRefreshToken(env, refreshToken);
  await env.GMAIL_TOKENS.put(GMAIL_REFRESH_TOKEN_KV_KEY, encrypted);
}

async function getGmailAccessToken(
  env: WorkerEnv
): Promise<string | null> {
  const clientId = (env.GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = (env.GOOGLE_CLIENT_SECRET || '').trim();
  const refreshToken = await readStoredGmailRefreshToken(env);

  if (!clientId || !clientSecret || !refreshToken) {
    return null;
  }

  const resp = await fetch(
    'https://oauth2.googleapis.com/token',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
        grant_type: 'refresh_token',
      }),
    }
  );

  if (!resp.ok) {
    let errorCode = `http_${resp.status}`;
    try {
      const errBody = (await resp.json()) as { error?: unknown };
      if (typeof errBody.error === 'string' && /^[a-z0-9_.-]{1,64}$/i.test(errBody.error)) {
        errorCode = errBody.error;
      }
    } catch {
      // ignore non-JSON body
    }
    console.warn('[GmailOAuth] Access token refresh failed:', errorCode);
    return null;
  }

  const data = (await resp.json()) as {
    access_token?: string;
  };

  return data.access_token || null;
}

function wrapBase64(value: string): string {
  return value.match(/.{1,76}/g)?.join('\r\n') || value;
}

function createMimeMessage(
  to: string,
  subject: string,
  html: string,
  text: string
): string {
  const boundary = `boundary_${crypto.randomUUID().replace(/-/g, '')}`;

  const safeTo = to.replace(/[\r\n]+/g, '').trim();
  const safeSubject = subject.replace(/[\r\n]+/g, ' ').trim();
  if (!EMAIL_RE.test(safeTo)) {
    throw new Error('Invalid recipient email address.');
  }

  const encodedSubject = `=?UTF-8?B?${utf8ToBase64(safeSubject)}?=`;

  const textBase64 = wrapBase64(utf8ToBase64(text));
  const htmlBase64 = wrapBase64(utf8ToBase64(html));

  return [
    `To: ${safeTo}`,
    `Subject: ${encodedSubject}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    textBase64,
    `--${boundary}`,
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    htmlBase64,
    `--${boundary}--`,
    '',
  ].join('\r\n');
}

async function sendGmailMessage(
  accessToken: string,
  to: string,
  subject: string,
  html: string,
  text: string
): Promise<
  | { ok: true; id: string }
  | { ok: false; status: number; message: string }
> {
  const mime = createMimeMessage(to, subject, html, text);

  const raw = bytesToBase64Url(
    new TextEncoder().encode(mime)
  );

  const resp = await fetch(
    'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ raw }),
    }
  );

  if (!resp.ok) {
    let message = '';

    try {
      const data = (await resp.json()) as {
        error?: { message?: string };
      };

      message = String(data.error?.message || '');
    } catch {
      message = '';
    }

    return {
      ok: false,
      status: resp.status,
      message,
    };
  }

  const data = (await resp.json()) as {
    id?: string;
  };

  const id = String(data.id || '').trim();

  if (!id) {
    return {
      ok: false,
      status: 502,
      message: 'Gmail لم يُرجع معرّف الرسالة.',
    };
  }

  return {
    ok: true,
    id,
  };
}


/* -------------------------------------------------------------------------- */
/* Admin Gmail connection and test                                            */
/* -------------------------------------------------------------------------- */

async function authorizeGmailAdmin(
  req: Request,
  env: WorkerEnv
): Promise<
  | { ok: true; user: VerifiedUser }
  | { ok: false; response: Response }
> {
  const authRes = await verifyFirebaseToken(req, env);

  if (!authRes.ok) {
    return {
      ok: false,
      response: jsonResponse(req, env, authRes.status, {
        ok: false,
        code: authRes.code,
        error: authRes.error,
      }),
    };
  }

  if (!(await isOwner(env, authRes.user))) {
    return {
      ok: false,
      response: jsonResponse(req, env, 403, {
        ok: false,
        code: 'owner_only',
        error: 'هذه العملية متاحة لمالك المشروع فقط.',
      }),
    };
  }

  if (!authRes.user.emailVerified || !authRes.user.email.trim()) {
    return {
      ok: false,
      response: jsonResponse(req, env, 403, {
        ok: false,
        code: 'verified_owner_email_required',
        error: 'يجب أن يكون بريد المالك موثقاً.',
      }),
    };
  }

  return { ok: true, user: authRes.user };
}

async function handleAdminGmailStatus(
  req: Request,
  env: WorkerEnv
): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: getCorsHeaders(req, env),
    });
  }

  if (req.method !== 'GET') {
    return jsonResponse(req, env, 405, {
      ok: false,
      error: 'طريقة الطلب غير مسموح بها.',
    });
  }

  const auth = await authorizeGmailAdmin(req, env);
  if (!auth.ok) return auth.response;

  try {
    const accessToken = await getGmailAccessToken(env);

    return jsonResponse(req, env, 200, {
      ok: true,
      connected: Boolean(accessToken),
    });
  } catch {
    return jsonResponse(req, env, 502, {
      ok: false,
      connected: false,
      error: 'تعذر التحقق من اتصال Gmail حالياً.',
    });
  }
}

async function handleAdminGmailTest(
  req: Request,
  env: WorkerEnv
): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: getCorsHeaders(req, env),
    });
  }

  if (req.method !== 'POST') {
    return jsonResponse(req, env, 405, {
      ok: false,
      error: 'طريقة الطلب غير مسموح بها.',
    });
  }

  const auth = await authorizeGmailAdmin(req, env);
  if (!auth.ok) return auth.response;

  const recipient = auth.user.email.trim();

  try {
    const accessToken = await getGmailAccessToken(env);

    if (!accessToken) {
      return jsonResponse(req, env, 503, {
        ok: false,
        code: 'gmail_not_connected',
        error: 'Gmail غير متصل. تأكد من ربط Gmail وإعداد أسرار Google وKV في Cloudflare.',
      });
    }

    const result = await sendGmailMessage(
      accessToken,
      recipient,
      'اختبار اتصال Gmail - مكتبة الأثر',
      '<div dir="rtl" style="font-family:Arial,sans-serif;line-height:1.8"><h2>تم الاتصال بنجاح</h2><p>هذه رسالة اختبار من لوحة الإدارة للتأكد من أن إرسال Gmail يعمل بصورة صحيحة.</p></div>',
      'تم الاتصال بنجاح. هذه رسالة اختبار من لوحة الإدارة للتأكد من أن إرسال Gmail يعمل بصورة صحيحة.'
    );

    if (!result.ok) {
      return jsonResponse(req, env, result.status, {
        ok: false,
        code: 'gmail_send_failed',
        error: result.message || 'تعذر إرسال رسالة الاختبار عبر Gmail.',
      });
    }

    return jsonResponse(req, env, 200, {
      ok: true,
      sent: true,
      email: recipient,
    });
  } catch {
    return jsonResponse(req, env, 502, {
      ok: false,
      code: 'gmail_test_failed',
      error: 'حدث خطأ أثناء اختبار إرسال Gmail.',
    });
  }
}

/* -------------------------------------------------------------------------- */
/* Invitation email                                                           */
/* -------------------------------------------------------------------------- */

function resolveTrustedOrigin(
  req: Request,
  env: WorkerEnv
): string {
  const allowed = buildAllowedOrigins(env);

  const reqOrigin = (req.headers.get('origin') || '')
    .trim()
    .replace(/\/+$/, '');

  if (reqOrigin && allowed.has(reqOrigin)) {
    return reqOrigin;
  }

  return getSiteOrigin(env);
}

async function handleSendInvite(
  req: Request,
  env: WorkerEnv
): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: getCorsHeaders(req, env),
    });
  }

  if (req.method !== 'POST') {
    return jsonResponse(req, env, 405, {
      code: 'method_not_allowed',
      error: 'الطريقة غير مدعومة.',
    });
  }

  if (
    !env.GOOGLE_CLIENT_ID ||
    !env.GOOGLE_CLIENT_SECRET
  ) {
    return jsonResponse(req, env, 503, {
      code: 'gmail_not_configured',
      error:
        'إعدادات Gmail غير مكتملة في Cloudflare Worker Secrets.',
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
    return jsonResponse(req, env, 400, {
      code: 'invalid_json',
      error: 'صيغة الطلب غير صالحة.',
    });
  }

  const inviteId = String(payload.inviteId || '').trim();

  if (!INVITE_ID_RE.test(inviteId)) {
    return jsonResponse(req, env, 400, {
      code: 'invalid_invite_id',
      error: 'معرّف الدعوة غير صالح.',
    });
  }

  // Read the invitation using the caller's own Firebase token.
  const inviteRes = await fetchFirestoreDoc(
    env,
    `adminInvites/${inviteId}`,
    user.idToken
  );

  if (inviteRes.status !== 200 || !inviteRes.data) {
    return jsonResponse(req, env, 404, {
      code: 'invite_not_found',
      error: 'تعذر العثور على سجل الدعوة في Firestore.',
    });
  }

  const inviteStatus = getStringField(
    inviteRes.data,
    'status'
  );

  const inviteEmail = getStringField(
    inviteRes.data,
    'email'
  ).trim().toLowerCase();

  const inviteRole = getStringField(
    inviteRes.data,
    'role'
  );

  const inviteName = getStringField(
    inviteRes.data,
    'displayName'
  ).trim().slice(0, 100);

  const expiresAtMs = getTimestampMs(
    inviteRes.data,
    'expiresAt'
  );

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

  const inviteUpdatedAtMs =
    getTimestampMs(inviteRes.data, 'updatedAt') ||
    expiresAtMs;

  const rawIdempotencyKey = String(
    payload.idempotencyKey || ''
  ).trim();

  const idempotencyKey = IDEMPOTENCY_KEY_RE.test(
    rawIdempotencyKey
  )
    ? rawIdempotencyKey
    : `invite-${inviteId}-${Math.floor(inviteUpdatedAtMs / 1000)}`;

  const nowMs = Date.now();

  for (const [key, value] of recentInviteSends.entries()) {
    if (value.expiresAtMs <= nowMs) {
      recentInviteSends.delete(key);
    }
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

  const inviteUrl =
    `${trustedOrigin}/admin?invite=${encodeURIComponent(inviteId)}`;

  const roleLabel =
    ROLE_LABELS_AR[inviteRole] || 'عضو فريق';

  const greetingName = inviteName
    ? ` ${escapeHtml(inviteName)}`
    : '';

  const safeUrl = escapeHtml(inviteUrl);
  const safeEmail = escapeHtml(inviteEmail);
  const safeRole = escapeHtml(roleLabel);

  const expiryDateAr = escapeHtml(
    new Date(expiresAtMs).toLocaleDateString('ar-SA')
  );

  const html = `
<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
</head>
<body style="margin:0;padding:30px 14px;background:#f4f1eb;color:#29251f;font-family:Tahoma,Arial,sans-serif;direction:rtl;text-align:right;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">
    تمت دعوتك للانضمام إلى فريق مكتبة الأثر. راجع تفاصيل الدعوة بأمان.
  </div>
  <div style="max-width:540px;margin:0 auto;background:#ffffff;border:1px solid #e8e1d7;border-radius:18px;overflow:hidden;">
    <div style="padding:25px 28px;background:#493522;color:#ffffff;">
      <div style="font-size:13px;color:#e8d5b8;">منصة المعرفة والمحتوى</div>
      <h1 style="margin:9px 0 0;font-size:25px;">مكتبة الأثر</h1>
    </div>
    <div style="padding:28px;">
      <h2 style="margin:0 0 18px;font-size:21px;color:#493522;">دعوة للانضمام إلى فريق الإدارة</h2>
      <p style="font-size:15px;line-height:2;">مرحباً${greetingName}،</p>
      <p style="font-size:15px;line-height:2;">
        أرسل إليك فريق <strong>مكتبة الأثر</strong> دعوة للانضمام إلى إدارة المنصة.
        هذه هي تفاصيل الدعوة:
      </p>
      <div style="margin:22px 0;padding:17px;background:#faf7f2;border:1px solid #eee5d9;border-radius:12px;">
        <p style="margin:0 0 12px;font-size:13px;color:#756b60;">البريد المدعو</p>
        <p style="margin:0 0 17px;font-size:15px;font-weight:bold;direction:ltr;text-align:right;">${safeEmail}</p>
        <p style="margin:0 0 8px;font-size:13px;color:#756b60;">الصلاحية الممنوحة</p>
        <p style="margin:0;font-size:15px;font-weight:bold;">${safeRole}</p>
      </div>
      <p style="margin:25px 0;text-align:center;">
        <a href="${safeUrl}" style="display:inline-block;padding:14px 25px;background:#8b5e34;color:#ffffff;text-decoration:none;border-radius:9px;font-size:15px;font-weight:bold;">
          مراجعة الدعوة وقبولها
        </a>
      </p>
      <p style="font-size:13px;line-height:2;color:#625b52;">
        لقبول الدعوة، افتح الرابط وسجّل الدخول باستخدام حساب Google المرتبط بالبريد المدعو أعلاه.
      </p>
      <p style="font-size:12px;line-height:1.9;color:#756b60;">
        تنتهي صلاحية هذه الدعوة بتاريخ: <strong>${expiryDateAr}</strong>.
      </p>
      <div style="margin-top:22px;padding-top:18px;border-top:1px solid #eee8df;">
        <p style="font-size:12px;line-height:1.9;color:#756b60;">
          إذا لم تكن تتوقع هذه الدعوة، يمكنك تجاهل الرسالة. لا تشارك رابط الدعوة مع أي شخص آخر.
        </p>
      </div>
    </div>
    <div style="padding:16px 25px;background:#faf8f4;text-align:center;color:#8a8177;font-size:11px;">
      رسالة آلية مرسلة من منصة مكتبة الأثر.
    </div>
  </div>
</body>
</html>`.trim();

  const text =
    `دعوة للانضمام إلى فريق إدارة مكتبة الأثر\n\n` +
    `مرحباً${inviteName ? ` ${inviteName}` : ''}،\n\n` +
    `أرسل إليك فريق مكتبة الأثر دعوة للانضمام إلى إدارة المنصة.\n\n` +
    `البريد المدعو: ${inviteEmail}\n` +
    `الصلاحية: ${roleLabel}\n\n` +
    `لمراجعة الدعوة وقبولها، افتح الرابط التالي:\n${inviteUrl}\n\n` +
    `سجّل الدخول باستخدام حساب Google المرتبط بالبريد المدعو.\n` +
    `تنتهي صلاحية الدعوة بتاريخ: ${new Date(expiresAtMs).toLocaleDateString('ar-SA')}\n\n` +
    `إذا لم تكن تتوقع هذه الدعوة، يمكنك تجاهل الرسالة.`;

  try {
    const accessToken = await getGmailAccessToken(env);

    if (!accessToken) {
      return jsonResponse(req, env, 502, {
        code: 'gmail_auth_failed',
        error:
          'تعذر الحصول على رمز وصول من Google. تحقق من إعدادات Gmail OAuth وRefresh Token.',
      });
    }

    const result = await sendGmailMessage(
      accessToken,
      inviteEmail,
      'دعوة لإدارة منصة مكتبة الأثر',
      html,
      text
    );

    if (!result.ok) {
      const rateLimited = result.status === 429;

      console.warn(
        '[worker] Gmail delivery failed',
        JSON.stringify({
          status: result.status,
          message: result.message.slice(0, 200),
        })
      );

      return jsonResponse(
        req,
        env,
        rateLimited ? 429 : 502,
        {
          code: rateLimited
            ? 'gmail_rate_limited'
            : 'gmail_delivery_failed',
          error: rateLimited
            ? 'تم تجاوز حد الإرسال لدى Gmail. حاول لاحقاً.'
            : 'تعذر إرسال الدعوة عبر Gmail. تم حفظ الدعوة ويمكنك مشاركة الرابط يدوياً.',
        }
      );
    }

    recentInviteSends.set(idempotencyKey, {
      id: result.id,
      expiresAtMs:
        Date.now() + IN_FLIGHT_OR_RECENT_TTL_MS,
    });

    return jsonResponse(req, env, 200, {
      ok: true,
      id: result.id,
      email: inviteEmail,
      deduplicated: false,
      provider: 'gmail',
    });
  } catch {
    return jsonResponse(req, env, 502, {
      code: 'gmail_network_error',
      error:
        'تعذر الاتصال بخدمة Gmail لإرسال الدعوة. تم حفظ الدعوة ويمكنك مشاركة رابطها يدوياً.',
    });
  }
}

/* -------------------------------------------------------------------------- */
/* One-time OAuth ticket storage                                              */
/* -------------------------------------------------------------------------- */

interface OAuthTicketStorage {
  kv: {
    get<T = unknown>(key: string): T | undefined;
    put<T>(key: string, value: T): void;
    delete(key: string): boolean;
  };
  transactionSync<T>(callback: () => T): T;
  setAlarm(scheduledTime: number): Promise<void>;
}

interface OAuthTicketState {
  storage: OAuthTicketStorage;
}

export class OAuthTicketStore {
  constructor(private readonly ctx: OAuthTicketState) {}

  async fetch(request: Request): Promise<Response> {
    if (request.method !== 'POST') {
      return new Response(null, { status: 405 });
    }

    const path = new URL(request.url).pathname;

    let body: { ticketId?: string; expiresAt?: number };

    try {
      body = await request.json() as {
        ticketId?: string;
        expiresAt?: number;
      };
    } catch {
      return new Response(null, { status: 400 });
    }

    const ticketId = String(body.ticketId || '');

    if (!/^[A-Za-z0-9_-]{32,64}$/.test(ticketId)) {
      return new Response(null, { status: 400 });
    }

    if (path === '/create') {
      const expiresAt = Number(body.expiresAt);

      if (
        !Number.isFinite(expiresAt) ||
        expiresAt <= Date.now() ||
        expiresAt > Date.now() + 120_000
      ) {
        return new Response(null, { status: 400 });
      }

      const created = this.ctx.storage.transactionSync(() => {
        if (this.ctx.storage.kv.get('ticket')) {
          return false;
        }

        this.ctx.storage.kv.put('ticket', {
          expiresAt,
        });

        return true;
      });

      if (!created) {
        return new Response(null, { status: 409 });
      }

      try {
        await this.ctx.storage.setAlarm(expiresAt);
      } catch {
        this.ctx.storage.transactionSync(() => {
          this.ctx.storage.kv.delete('ticket');
        });

        return new Response(null, { status: 503 });
      }

      return new Response(null, { status: 204 });
    }

    if (path === '/consume') {
      const consumed = this.ctx.storage.transactionSync(() => {
        const record = this.ctx.storage.kv.get<{ expiresAt: number }>(
          'ticket'
        );

        if (!record) {
          return false;
        }

        // Delete inside the same atomic transaction.
        this.ctx.storage.kv.delete('ticket');

        return (
          Number.isFinite(record.expiresAt) &&
          record.expiresAt > Date.now()
        );
      });

      return new Response(null, {
        status: consumed ? 204 : 410,
      });
    }

    return new Response(null, { status: 404 });
  }

  async alarm(): Promise<void> {
    this.ctx.storage.transactionSync(() => {
      this.ctx.storage.kv.delete('ticket');
    });
  }
}

/* -------------------------------------------------------------------------- */
/* Main Worker                                                                */
/* -------------------------------------------------------------------------- */

export default {
  async fetch(
    request: Request,
    env: WorkerEnv
  ): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/api/admin/gmail/status') {
      return handleAdminGmailStatus(request, env);
    }

    if (url.pathname === '/api/admin/gmail/test') {
      return handleAdminGmailTest(request, env);
    }

    if (url.pathname === '/api/admin/send-invite') {
      return handleSendInvite(request, env);
    }

    if (url.pathname === '/oauth/google/start') {
      return handleGoogleOAuthStart(request, env);
    }

    if (url.pathname === GOOGLE_AUTHORIZE_PATH) {
      return handleGoogleOAuthAuthorize(request, env);
    }

    if (url.pathname === GOOGLE_CALLBACK_PATH) {
      return handleGoogleOAuthCallback(request, env);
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
