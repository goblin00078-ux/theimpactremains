import { useCallback, useEffect, useRef, useState } from 'react';
import { Mail, RefreshCw, Send, ShieldCheck } from 'lucide-react';
import { getFreshFirebaseIdToken } from '../../lib/firebase';

const WORKER_ORIGIN = 'https://theimpactremains.goblin00078.workers.dev';

function getApiBase(): string {
  if (typeof window !== 'undefined' && window.location.origin === WORKER_ORIGIN) {
    return '';
  }
  return WORKER_ORIGIN;
}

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
  const mountedRef = useRef(true);
  const statusAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      statusAbortRef.current?.abort();
      statusAbortRef.current = null;
    };
  }, []);

  const request = useCallback(
    async (
      path: string,
      method = 'GET',
      options?: { signal?: AbortSignal; forceRefresh?: boolean; hasRetried?: boolean }
    ): Promise<Record<string, unknown>> => {
      const { token } = await getFreshFirebaseIdToken({
        required: true,
        forceRefresh: options?.forceRefresh ?? false,
      });

      const response = await fetch(`${getApiBase()}${path}`, {
        method,
        signal: options?.signal,
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        ...(method === 'POST' ? { body: JSON.stringify({}) } : {}),
      });

      if (response.status === 401 && !options?.hasRetried && !options?.signal?.aborted) {
        return request(path, method, {
          signal: options?.signal,
          forceRefresh: true,
          hasRetried: true,
        });
      }

      const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      if (!response.ok || data.ok === false) {
        throw new Error(String(data.message || data.error || 'تعذر تنفيذ الطلب.'));
      }
      return data;
    },
    []
  );

  const refreshStatus = useCallback(async () => {
    statusAbortRef.current?.abort();
    const controller = new AbortController();
    statusAbortRef.current = controller;

    if (mountedRef.current) {
      setLoading(true);
      setMessage('');
    }
    try {
      const data = (await request('/api/admin/gmail/status', 'GET', {
        signal: controller.signal,
      })) as GmailStatus;
      if (!mountedRef.current || controller.signal.aborted) return;
      setConnected(data.connected === true);
      setMessage(
        data.connected
          ? 'حساب Gmail متصل وجاهز للإرسال.'
          : 'لم يكتمل ربط Gmail بعد. ابدأ عملية الربط.'
      );
    } catch (error) {
      if (
        !mountedRef.current ||
        controller.signal.aborted ||
        (error instanceof Error && error.name === 'AbortError')
      ) {
        return;
      }
      setConnected(false);
      setMessage(
        error instanceof Error
          ? error.message
          : 'تعذر التحقق من حالة Gmail.'
      );
    } finally {
      if (mountedRef.current && statusAbortRef.current === controller) {
        statusAbortRef.current = null;
        setLoading(false);
      }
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
      if (!data.authorizationUrl || typeof data.authorizationUrl !== 'string') {
        throw new Error('لم يُرجع الخادم رابط موافقة Google.');
      }
      window.location.assign(data.authorizationUrl);
    } catch (error) {
      if (mountedRef.current) {
        setMessage(error instanceof Error ? error.message : 'تعذر بدء الربط.');
        setLoading(false);
      }
    }
  };

  const testEmail = async () => {
    setTesting(true);
    setMessage('');
    try {
      await request('/api/admin/gmail/test', 'POST');
      if (mountedRef.current) {
        setMessage(`تم إرسال رسالة الاختبار إلى ${email}.`);
      }
    } catch (error) {
      if (mountedRef.current) {
        setMessage(
          error instanceof Error ? error.message : 'فشل إرسال رسالة الاختبار.'
        );
      }
    } finally {
      if (mountedRef.current) {
        setTesting(false);
      }
    }
  };

  return (
    <section className="min-w-0 space-y-5 sm:space-y-6" dir="rtl">
      <div>
        <h2 className="text-lg font-bold sm:text-xl">ربط Gmail</h2>
        <p className="mt-1 text-xs text-[var(--ink-muted)] sm:text-sm">
          ربط حساب Gmail لإرسال رسائل الإدارة من خلال Google.
        </p>
      </div>

      <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-solid)] p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="shrink-0 rounded-xl bg-[var(--accent)]/10 p-2.5 sm:p-3">
            <Mail className="h-5 w-5 text-[var(--accent)] sm:h-6 sm:w-6" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-bold sm:text-base">حساب Gmail الإداري</h3>
            <p className="break-all text-xs text-[var(--ink-muted)] sm:text-sm" dir="ltr">
              {email}
            </p>
          </div>
          <span
            className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1 text-xs font-semibold ${
              connected
                ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                : 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
            }`}
          >
            {connected ? 'متصل' : 'غير متصل'}
          </span>
        </div>

        <div className="mt-5 flex flex-wrap gap-2 sm:gap-3">
          <button
            type="button"
            disabled={loading}
            onClick={() => void connectGmail()}
            className="admin-btn-primary flex-1 !py-2 sm:flex-none"
          >
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
            {loading ? 'جارٍ التنفيذ...' : 'ربط حساب Gmail'}
          </button>

          <button
            type="button"
            disabled={loading}
            onClick={() => void refreshStatus()}
            className="admin-btn flex-1 !py-2 sm:flex-none"
          >
            <RefreshCw className="h-3.5 w-3.5 shrink-0" />
            تحديث الحالة
          </button>

          <button
            type="button"
            disabled={!connected || testing}
            onClick={() => void testEmail()}
            className="admin-btn w-full !py-2 disabled:opacity-50 sm:w-auto"
          >
            <Send className="h-3.5 w-3.5 shrink-0" />
            {testing ? 'جارٍ الإرسال...' : 'إرسال رسالة اختبار'}
          </button>
        </div>

        {message && (
          <p role="status" className="mt-4 break-words rounded-xl bg-[var(--canvas)] p-3 text-xs sm:text-sm">
            {message}
          </p>
        )}
      </div>

      <div className="rounded-2xl border border-[var(--border-hairline)] p-3.5 text-xs leading-6 text-[var(--ink-muted)] sm:p-4 sm:text-sm sm:leading-7">
        <strong className="text-[var(--ink)]">ملاحظة مهمة:</strong>{' '}
        يتم حفظ رمز تحديث Gmail تلقائيًا داخل Cloudflare KV بعد موافقة Google، مع تشفيره قبل التخزين. لا تحتاج إلى نسخ أي رموز أو إضافتها يدويًا إلى Cloudflare.
      </div>
    </section>
  );
}
