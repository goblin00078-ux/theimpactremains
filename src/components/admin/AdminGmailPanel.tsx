import { useCallback, useEffect, useState } from 'react';
import { Mail, RefreshCw, Send, ShieldCheck } from 'lucide-react';
import { getFreshFirebaseIdToken } from '../../lib/firebase';

const WORKER_URL = 'https://theimpactremains.goblin00078.workers.dev';

type GmailStatus = {
  connected?: boolean;
  ok?: boolean;
  message?: string;
};

export function AdminGmailPanel({ email }: { email: string }) {
  const [loading, setLoading] = useState(false);
  const [testing, setTesting] = useState(false);
  const [connected, setConnected] = useState(false);
  const [message, setMessage] = useState('');

  const request = useCallback(async (path: string, method = 'GET') => {
    const { token } = await getFreshFirebaseIdToken({
      required: true,
      forceRefresh: true,
    });

    const response = await fetch(`${WORKER_URL}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      ...(method === 'POST' ? { body: JSON.stringify({}) } : {}),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.ok === false) {
      throw new Error(data.message || data.error || 'تعذر تنفيذ الطلب.');
    }
    return data;
  }, []);

  const refreshStatus = useCallback(async () => {
    setLoading(true);
    setMessage('');
    try {
      const data = (await request('/api/admin/gmail/status')) as GmailStatus;
      setConnected(data.connected === true);
      setMessage(
        data.connected
          ? 'حساب Gmail متصل وجاهز للإرسال.'
          : 'لم يكتمل ربط Gmail بعد. ابدأ عملية الربط.'
      );
    } catch (error) {
      setConnected(false);
      setMessage(
        error instanceof Error
          ? error.message
          : 'تعذر التحقق من حالة Gmail.'
      );
    } finally {
      setLoading(false);
    }
  }, [request]);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  const connectGmail = async () => {
    setLoading(true);
    setMessage('');
    try {
      const data = await request('/oauth/google/start', 'POST');
      if (!data.authorizationUrl) {
        throw new Error('لم يُرجع الخادم رابط موافقة Google.');
      }
      window.location.assign(data.authorizationUrl);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'تعذر بدء الربط.');
      setLoading(false);
    }
  };

  const testEmail = async () => {
    setTesting(true);
    setMessage('');
    try {
      await request('/api/admin/gmail/test', 'POST');
      setMessage(`تم إرسال رسالة الاختبار إلى ${email}.`);
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : 'فشل إرسال رسالة الاختبار.'
      );
    } finally {
      setTesting(false);
    }
  };

  return (
    <section className="space-y-6" dir="rtl">
      <div>
        <h2 className="text-xl font-bold">ربط Gmail</h2>
        <p className="mt-1 text-sm text-[var(--muted)]">
          ربط حساب Gmail لإرسال رسائل الإدارة من خلال Google.
        </p>
      </div>

      <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-solid)] p-5">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-[var(--accent)]/10 p-3">
            <Mail className="h-6 w-6 text-[var(--accent)]" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="font-bold">حساب Gmail الإداري</h3>
            <p className="truncate text-sm text-[var(--muted)]">{email}</p>
          </div>
          <span className={`rounded-full px-3 py-1 text-xs font-semibold ${
            connected
              ? 'bg-emerald-500/10 text-emerald-600'
              : 'bg-amber-500/10 text-amber-600'
          }`}>
            {connected ? 'متصل' : 'غير متصل'}
          </span>
        </div>

        <div className="mt-5 flex flex-wrap gap-3">
          <button
            type="button"
            disabled={loading}
            onClick={() => void connectGmail()}
            className="btn-brass inline-flex items-center gap-2 rounded-xl px-4 py-3 text-sm font-bold disabled:opacity-50"
          >
            <ShieldCheck className="h-4 w-4" />
            {loading ? 'جارٍ التنفيذ...' : 'ربط حساب Gmail'}
          </button>

          <button
            type="button"
            disabled={loading}
            onClick={() => void refreshStatus()}
            className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-hairline)] px-4 py-3 text-sm font-semibold disabled:opacity-50"
          >
            <RefreshCw className="h-4 w-4" />
            تحديث الحالة
          </button>

          <button
            type="button"
            disabled={!connected || testing}
            onClick={() => void testEmail()}
            className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-hairline)] px-4 py-3 text-sm font-semibold disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            {testing ? 'جارٍ الإرسال...' : 'إرسال رسالة اختبار'}
          </button>
        </div>

        {message && (
          <p role="status" className="mt-4 rounded-xl bg-[var(--canvas)] p-3 text-sm">
            {message}
          </p>
        )}
      </div>

      <div className="rounded-2xl border border-[var(--border-hairline)] p-4 text-sm leading-7 text-[var(--muted)]">
        <strong className="text-[var(--ink)]">ملاحظة مهمة:</strong>
        ملاحظة مهمة: يتم حفظ رمز تحديث Gmail تلقائيًا داخل Cloudflare KV بعد موافقة Google، مع تشفيره قبل التخزين. لا تحتاج إلى نسخ أي رموز أو إضافتها يدويًا إلى Cloudflare.
      </div>
    </section>
  );
}
