
import {
  FirebaseAuthTokenError,
  auth,
  getFreshFirebaseIdToken,
} from './firebase';

export interface SendInviteEmailResult {
  ok: boolean;
  code?: string;
  message: string;
  deduplicated?: boolean;
  sandboxSender?: boolean;
}

const inFlightInviteSends = new Map<
  string,
  Promise<SendInviteEmailResult>
>();

async function executeSendInvite(
  inviteId: string,
  idempotencyKey: string,
  hasRetried: boolean
): Promise<SendInviteEmailResult> {
  let token: string | null = null;

  try {
    const res = await getFreshFirebaseIdToken({
      required: true,
      forceRefresh: hasRetried,
    });

    token = res.token;
  } catch (err) {
    if (err instanceof FirebaseAuthTokenError) {
      return {
        ok: false,
        code: err.code,
        message: err.message,
      };
    }

    return {
      ok: false,
      code: 'auth/token-refresh-failed',
      message: 'تعذر الحصول على رمز التحقق.',
    };
  }

  let resp: Response;

  try {
    resp = await fetch('/api/admin/send-invite', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        inviteId,
        idempotencyKey,
      }),
    });
  } catch {
    return {
      ok: false,
      code: 'network_error',
      message:
        'تعذر الاتصال بخادم Gmail. تم الاحتفاظ بالدعوة ويمكنك مشاركة رابطها يدوياً.',
    };
  }

  let body: Record<string, unknown> | null = null;

  try {
    body = (await resp.json()) as Record<string, unknown>;
  } catch {
    body = null;
  }

  const code = String(body?.code || '');
  const serverMsg = String(body?.error || '');

  // لا نعتبر الطلب ناجحاً لمجرد أن HTTP أعاد 200.
  if (resp.ok && body?.ok === true) {
    const deduplicated = Boolean(body.deduplicated);
    const provider = String(body.provider || '');

    // حماية من تشغيل نسخة قديمة تستخدم مزوداً آخر.
    if (provider && provider !== 'gmail') {
      return {
        ok: false,
        code: 'wrong_email_provider',
        message:
          'الخادم لا يستخدم Gmail حالياً. تحقق من نشر آخر نسخة من Cloudflare Worker.',
      };
    }

    return {
      ok: true,
      deduplicated,
      message: deduplicated
        ? 'تم إرسال بريد هذه الدعوة مسبقاً. تم منع الإرسال المكرر.'
        : 'تم إرسال دعوة الانضمام بنجاح عبر Gmail.',
    };
  }

  // إعادة المحاولة مرة واحدة عند انتهاء صلاحية Firebase Token.
  if (
    !hasRetried &&
    resp.status === 401 &&
    auth.currentUser &&
    (
      code === 'token_expired' ||
      code === 'invalid_token' ||
      code === 'invalid_signature'
    )
  ) {
    return executeSendInvite(
      inviteId,
      idempotencyKey,
      true
    );
  }

  if (resp.status === 404 || code === 'not_found') {
    return {
      ok: false,
      code: 'endpoint_unavailable',
      message:
        'مسار إرسال Gmail غير متاح في النسخة المنشورة. تحقق من نشر Cloudflare Worker.',
    };
  }

  // اكتشاف النسخة القديمة التي ما زالت تستدعي Resend.
  if (
    /resend\.dev|onboarding@resend|resend/i.test(serverMsg)
  ) {
    return {
      ok: false,
      code: 'legacy_resend_worker',
      message:
        'الخادم المنشور ما زال يستخدم Resend بدلاً من Gmail. يجب نشر نسخة Cloudflare Worker الجديدة التي تستخدم Gmail API.',
    };
  }

  if (
    code === 'gmail_not_configured' ||
    code === 'gmail_auth_failed'
  ) {
    return {
      ok: false,
      code,
      message:
        'Gmail غير مكتمل الإعداد. تحقق من GOOGLE_CLIENT_ID و GOOGLE_CLIENT_SECRET و GOOGLE_REFRESH_TOKEN في Cloudflare.',
    };
  }

  if (
    code === 'gmail_delivery_failed' ||
    code === 'gmail_rate_limited' ||
    code === 'gmail_network_error'
  ) {
    return {
      ok: false,
      code,
      message:
        serverMsg ||
        'تعذر إرسال الدعوة عبر Gmail. الدعوة محفوظة ويمكنك مشاركة رابطها يدوياً.',
    };
  }

  return {
    ok: false,
    code: code || `http_${resp.status}`,
    message:
      serverMsg ||
      'تعذر إرسال الدعوة عبر Gmail. يمكنك مشاركة رابط الدعوة يدوياً.',
  };
}

/**
 * إرسال دعوات الإدارة عبر Gmail API من خلال Cloudflare Worker.
 *
 * - يستخدم Firebase ID Token حديثاً.
 * - يعيد المحاولة مرة واحدة عند انتهاء صلاحية الرمز.
 * - يمنع الطلبات المتزامنة المكررة.
 * - يستخدم Idempotency Key.
 * - لا يعتبر Resend مزوداً صالحاً.
 * - يحافظ على سجل الدعوة في Firestore.
 */
export function sendAdminInviteEmail(
  inviteId: string
): Promise<SendInviteEmailResult> {
  const cleanId = (inviteId || '').trim();

  if (!cleanId) {
    return Promise.resolve({
      ok: false,
      code: 'invalid_invite_id',
      message: 'معرّف الدعوة غير صالح.',
    });
  }

  const existing = inFlightInviteSends.get(cleanId);

  if (existing) {
    return existing;
  }

  // نافذة دقيقة لمنع النقر المزدوج.
  const minuteBucket = Math.floor(Date.now() / 60000);

  const idempotencyKey =
    `invite-${cleanId}-${minuteBucket}`;

  const task = executeSendInvite(
    cleanId,
    idempotencyKey,
    false
  ).finally(() => {
    inFlightInviteSends.delete(cleanId);
  });

  inFlightInviteSends.set(cleanId, task);

  return task;
}
