import { FirebaseAuthTokenError, auth, getFreshFirebaseIdToken } from './firebase';

export interface SendInviteEmailResult {
  ok: boolean;
  code?: string;
  message: string;
  deduplicated?: boolean;
  sandboxSender?: boolean;
}

const inFlightInviteSends = new Map<string, Promise<SendInviteEmailResult>>();

async function executeSendInvite(
  inviteId: string,
  idempotencyKey: string,
  hasRetried: boolean
): Promise<SendInviteEmailResult> {
  let token: string | null = null;
  try {
    const res = await getFreshFirebaseIdToken({ required: true, forceRefresh: hasRetried });
    token = res.token;
  } catch (err) {
    if (err instanceof FirebaseAuthTokenError) {
      return { ok: false, code: err.code, message: err.message };
    }
    return { ok: false, code: 'auth/token-refresh-failed', message: 'تعذر الحصول على رمز التحقق.' };
  }

  let resp: Response;
  try {
    resp = await fetch('/api/admin/send-invite', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ inviteId, idempotencyKey }),
    });
  } catch {
    return {
      ok: false,
      code: 'network_error',
      message: 'تعذر الاتصال بخادم إرسال البريد. يمكنك مشاركة رابط الدعوة يدوياً.',
    };
  }

  let body: Record<string, unknown> | null = null;
  try {
    body = (await resp.json()) as Record<string, unknown>;
  } catch {
    body = null;
  }

  if (resp.ok) {
    const deduplicated = Boolean(body?.deduplicated);
    const sandboxSender = Boolean(body?.sandboxSender);
    return {
      ok: true,
      deduplicated,
      sandboxSender,
      message: deduplicated
        ? 'تم إرسال بريد هذه الدعوة مسبقاً منذ لحظات (تم منع التكرار).'
        : 'تم قبول إرسال بريد الدعوة عبر Resend بنجاح.',
    };
  }

  const code = String(body?.code || '');
  const serverMsg = String(body?.error || '');

  if (
    !hasRetried &&
    resp.status === 401 &&
    auth.currentUser &&
    (code === 'token_expired' || code === 'invalid_token' || code === 'invalid_signature')
  ) {
    return executeSendInvite(inviteId, idempotencyKey, true);
  }

  if (resp.status === 404 || code === 'not_found') {
    return {
      ok: false,
      code: 'endpoint_unavailable',
      message: 'تم حفظ الدعوة، لكن نقطة إرسال البريد غير مفعّلة في هذه البيئة. شارك الرابط يدوياً.',
    };
  }

  return {
    ok: false,
    code: code || `http_${resp.status}`,
    sandboxSender: Boolean(body?.sandboxSender),
    message: serverMsg || 'تعذر إرسال بريد الدعوة تلقائياً. يمكنك مشاركة الرابط يدوياً.',
  };
}

/**
 * Calls the Cloudflare Worker runtime endpoint `POST /api/admin/send-invite`
 * using the unified Firebase ID Token lifecycle (waits for Auth ready, fetches
 * a fresh token on each call, retries once on `token_expired`, never signs out).
 * Coalesces simultaneous requests for the same `inviteId` and passes a stable
 * `idempotencyKey` to avoid duplicate emails.
 */
export function sendAdminInviteEmail(inviteId: string): Promise<SendInviteEmailResult> {
  const cleanId = (inviteId || '').trim();
  const existing = inFlightInviteSends.get(cleanId);
  if (existing) {
    return existing;
  }

  // Bucketed to 1-minute window so double-clicks deduplicate while intentional later resends still work.
  const minuteBucket = Math.floor(Date.now() / 60000);
  const idempotencyKey = `invite-${cleanId}-${minuteBucket}`;

  const task = executeSendInvite(cleanId, idempotencyKey, false).finally(() => {
    inFlightInviteSends.delete(cleanId);
  });
  inFlightInviteSends.set(cleanId, task);
  return task;
}
