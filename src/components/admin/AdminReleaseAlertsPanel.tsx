import { useMemo, useState } from 'react';
import {
  Archive,
  Bell,
  Clock,
  Download,
  Edit3,
  Info,
  Mail,
  Plus,
  Send,
  Sparkles,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CmsBookRecord,
  ReleaseAlertRecord,
  ReleaseAlertStatus,
  ReleaseSubscriptionRecord,
} from '../../types';
import {
  ALERT_STATUS_LABELS_AR,
  computeEffectiveAlertStatus,
} from '../../lib/adminAnalytics';
import {
  formatBookPrice,
  getEffectiveBookPrice,
  isNewBadgeActive,
} from '../../lib/bookPricing';
import {
  adminDeleteReleaseSubscription,
  canManageAdminActions,
  deleteReleaseAlert,
  saveReleaseAlert,
  updateReleaseAlertStatus,
  type AdminActor,
} from '../../lib/cmsService';
import { AdminDateTimePicker } from './AdminDateTimePicker';

function toDateTimeLocal(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

function fromDateTimeLocal(val: string): number {
  if (!val) return 0;
  const parsed = Date.parse(val);
  return Number.isFinite(parsed) ? parsed : 0;
}

const STATUS_BADGE_CLASSES: Record<ReleaseAlertStatus, string> = {
  draft: 'border-neutral-400/40 bg-neutral-500/10 text-neutral-600 dark:text-neutral-300',
  scheduled: 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  published: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  expired: 'border-red-400/40 bg-red-500/10 text-red-700 dark:text-red-300',
  archived: 'border-slate-400/40 bg-slate-500/10 text-slate-600 dark:text-slate-300',
};

interface AdminReleaseAlertsPanelProps {
  actor: AdminActor;
  alerts: ReleaseAlertRecord[];
  subscribers: ReleaseSubscriptionRecord[];
  books: CmsBookRecord[];
  alertsError?: string | null;
  subscribersError?: string | null;
  onRefresh: () => Promise<void>;
  onSubscribersChanged: (next: ReleaseSubscriptionRecord[]) => void;
  onEditBook?: (book: CmsBookRecord) => void;
  onToast: (message: string, kind?: 'success' | 'error' | 'info') => void;
}

interface BookBadgeAlertItem {
  id: string;
  book: CmsBookRecord;
  kind: 'new' | 'promo';
  state: 'active' | 'scheduled' | 'expired';
  label: string;
  detail: string;
  endsAtMs: number;
  startsAtMs: number;
}

const BADGE_STATE_META: Record<
  BookBadgeAlertItem['state'],
  { label: string; className: string }
> = {
  active: {
    label: 'نشطة الآن',
    className: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  },
  scheduled: {
    label: 'مجدولة',
    className: 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  },
  expired: {
    label: 'منتهية',
    className: 'border-red-400/40 bg-red-500/10 text-red-700 dark:text-red-300',
  },
};

export function AdminReleaseAlertsPanel({
  actor,
  alerts,
  subscribers,
  books,
  alertsError = null,
  subscribersError = null,
  onRefresh,
  onSubscribersChanged,
  onEditBook,
  onToast,
}: AdminReleaseAlertsPanelProps) {
  const canManage = canManageAdminActions(actor.role);
  const [tab, setTab] = useState<'alerts' | 'badges' | 'subscribers'>('alerts');

  const [editing, setEditing] = useState<ReleaseAlertRecord | null>(null);
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [bookId, setBookId] = useState('');
  const [status, setStatus] = useState<ReleaseAlertStatus>('draft');
  const [publishAtLocal, setPublishAtLocal] = useState(() => toDateTimeLocal(Date.now()));
  const [expiresAtLocal, setExpiresAtLocal] = useState(() =>
    toDateTimeLocal(Date.now() + 14 * 86_400_000)
  );
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pendingDeleteAlertId, setPendingDeleteAlertId] = useState<string | null>(null);
  const [pendingDeleteSubId, setPendingDeleteSubId] = useState<string | null>(null);

  const bookTitleMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const b of books) map.set(b.id, b.title);
    return map;
  }, [books]);

  const nowMs = Date.now();

  const badgeAlerts = useMemo<BookBadgeAlertItem[]>(() => {
    const items: BookBadgeAlertItem[] = [];
    for (const b of books) {
      if (b.badgeNewEnabled) {
        const until = Number(b.badgeNewUntilMs || 0);
        const active = isNewBadgeActive(b, nowMs);
        items.push({
          id: `new:${b.id}`,
          book: b,
          kind: 'new',
          state: active ? 'active' : 'expired',
          label: 'شارة جديد',
          detail:
            until > 0
              ? `تنتهي: ${new Date(until).toLocaleString('ar-SA')}`
              : 'مفعّلة بدون تاريخ انتهاء',
          startsAtMs: 0,
          endsAtMs: until,
        });
      }
      if (b.promoEnabled) {
        const startsAt = Number(b.promoStartsAtMs || 0);
        const endsAt = Number(b.promoEndsAtMs || 0);
        const eff = getEffectiveBookPrice(b, nowMs);
        const state: BookBadgeAlertItem['state'] = eff.promoActive
          ? 'active'
          : startsAt > nowMs
          ? 'scheduled'
          : endsAt > 0 && endsAt <= nowMs
          ? 'expired'
          : 'active';
        const priceSummary =
          b.isPaid && eff.hasDiscount
            ? `${formatBookPrice(eff.currentPrice, b.currency)} بدلاً من ${formatBookPrice(eff.originalPrice, b.currency)}`
            : b.isPaid && b.promoPrice && b.promoPrice > 0
            ? `سعر العرض: ${formatBookPrice(b.promoPrice, b.currency)}`
            : 'شارة عرض ترويجي على الغلاف';
        items.push({
          id: `promo:${b.id}`,
          book: b,
          kind: 'promo',
          state,
          label: b.promoLabel?.trim() || 'عرض خاص',
          detail: eff.remainingLabelAr ? `${priceSummary} · ${eff.remainingLabelAr}` : priceSummary,
          startsAtMs: startsAt,
          endsAtMs: endsAt,
        });
      }
    }
    const order: Record<BookBadgeAlertItem['state'], number> = {
      active: 0,
      scheduled: 1,
      expired: 2,
    };
    return items.sort((a, b) => order[a.state] - order[b.state]);
  }, [books, nowMs]);

  const activeBadgeCount = useMemo(
    () => badgeAlerts.filter((item) => item.state === 'active').length,
    [badgeAlerts]
  );

  const resetForm = () => {
    setEditing(null);
    setTitle('');
    setMessage('');
    setBookId('');
    setStatus('draft');
    setPublishAtLocal(toDateTimeLocal(Date.now()));
    setExpiresAtLocal(toDateTimeLocal(Date.now() + 14 * 86_400_000));
    setFormError(null);
  };

  const startEdit = (alert: ReleaseAlertRecord) => {
    setEditing(alert);
    setTitle(alert.title);
    setMessage(alert.message);
    setBookId(alert.bookId);
    setStatus(alert.status);
    setPublishAtLocal(toDateTimeLocal(alert.publishAtMs));
    setExpiresAtLocal(toDateTimeLocal(alert.expiresAtMs));
    setFormError(null);
  };

  const handleSave = async () => {
    if (!canManage) return;
    const cleanTitle = title.trim();
    const cleanMessage = message.trim();
    if (!cleanTitle) {
      setFormError('عنوان التنبيه مطلوب.');
      return;
    }
    if (!cleanMessage) {
      setFormError('نص التنبيه مطلوب.');
      return;
    }
    const publishAtMs = fromDateTimeLocal(publishAtLocal) || Date.now();
    const expiresAtMs = fromDateTimeLocal(expiresAtLocal);
    if (!expiresAtMs || expiresAtMs <= publishAtMs) {
      setFormError('يجب تحديد تاريخ انتهاء يكون بعد تاريخ النشر.');
      return;
    }

    const normalizedTitle = cleanTitle.toLowerCase();
    const hasDuplicate = alerts.some(
      (a) =>
        a.id !== editing?.id &&
        a.status !== 'archived' &&
        a.title.trim().toLowerCase() === normalizedTitle &&
        (a.bookId || '') === (bookId || '')
    );
    if (hasDuplicate) {
      setFormError('يوجد تنبيه نشط أو مسودة بنفس العنوان والكتاب. عدّل التنبيه الموجود أو أرشفه أولاً لمنع التكرار.');
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      await saveReleaseAlert(
        actor,
        {
          id: editing?.id || `alert-${Date.now()}`,
          title: cleanTitle,
          message: cleanMessage,
          bookId,
          status,
          publishAtMs,
          expiresAtMs,
        },
        !editing
      );
      await onRefresh();
      resetForm();
      onToast(editing ? 'تم تحديث تنبيه الإصدار.' : 'تم إنشاء تنبيه الإصدار.', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر حفظ التنبيه.';
      setFormError(msg);
      onToast(msg, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleQuickStatus = async (alert: ReleaseAlertRecord, nextStatus: ReleaseAlertStatus) => {
    if (!canManage) return;
    setBusyId(alert.id);
    try {
      await updateReleaseAlertStatus(actor, alert, nextStatus);
      await onRefresh();
      onToast(
        nextStatus === 'published'
          ? 'تم نشر التنبيه للقراء.'
          : nextStatus === 'archived'
          ? 'تمت أرشفة التنبيه.'
          : 'تم تحديث حالة التنبيه.',
        'success'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر تحديث حالة التنبيه.';
      onToast(msg, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteAlert = async (alert: ReleaseAlertRecord) => {
    if (!canManage) return;
    setBusyId(alert.id);
    try {
      await deleteReleaseAlert(actor, alert);
      setPendingDeleteAlertId(null);
      if (editing?.id === alert.id) resetForm();
      await onRefresh();
      onToast('تم حذف التنبيه.', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر حذف التنبيه.';
      onToast(msg, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const csvCell = (val: string): string => {
    const safe = /^[=+\-@\t\r]/.test(val) ? `'${val}` : val;
    return `"${safe.replace(/"/g, '""')}"`;
  };

  const handleExportSubscribersCsv = () => {
    const header = 'email,bookId,ownerId,createdAt\n';
    const rows = subscribers
      .map(
        (s) =>
          `${csvCell(s.email)},${csvCell(s.bookId)},${csvCell(s.ownerId)},${csvCell(
            new Date(s.createdAtMs).toISOString()
          )}`
      )
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `athar-release-subscribers-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="min-w-0 space-y-5">
      {/* Sub-tabs */}
      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
        <button
          type="button"
          onClick={() => setTab('alerts')}
          className={`inline-flex max-w-full items-center gap-1.5 rounded-xl border px-3 py-2 text-[11px] font-semibold transition sm:gap-2 sm:px-3.5 sm:text-xs ${
            tab === 'alerts'
              ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
              : 'border-[var(--border-hairline)] bg-[var(--surface-solid)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
          }`}
        >
          <Bell className="h-3.5 w-3.5" />
          التنبيهات داخل التطبيق ({alerts.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('badges')}
          className={`inline-flex max-w-full items-center gap-1.5 rounded-xl border px-3 py-2 text-[11px] font-semibold transition sm:gap-2 sm:px-3.5 sm:text-xs ${
            tab === 'badges'
              ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
              : 'border-[var(--border-hairline)] bg-[var(--surface-solid)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
          }`}
        >
          <Tag className="h-3.5 w-3.5 shrink-0" />
          تنبيهات الشارات والعروض ({badgeAlerts.length})
          {activeBadgeCount > 0 && (
            <span className="font-mono-num shrink-0 rounded-full bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
              {activeBadgeCount}
            </span>
          )}
        </button>
        {canManage && (
          <button
            type="button"
            onClick={() => setTab('subscribers')}
            className={`inline-flex max-w-full items-center gap-1.5 rounded-xl border px-3 py-2 text-[11px] font-semibold transition sm:gap-2 sm:px-3.5 sm:text-xs ${
              tab === 'subscribers'
                ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'border-[var(--border-hairline)] bg-[var(--surface-solid)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            <Mail className="h-3.5 w-3.5" />
            مشتركو البريد ({subscribers.length})
          </button>
        )}
      </div>

      {/* Honest limitation banner */}
      {tab !== 'badges' && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-4 py-3 text-xs text-[var(--ink-muted)]">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" />
          <p className="leading-relaxed">
            التنبيهات المنشورة هنا تظهر مباشرة كشريط إعلاني داخل صفحة المكتبة للقراء ضمن الفترة المحددة فقط، مع حفظ حالة الإغلاق لكل متصفح حتى لا يتكرر التنبيه.
            <strong className="text-[var(--ink)]"> لا يتم إرسال رسائل بريد إلكتروني تلقائية أو إشعارات دفع (Push)</strong>{' '}
            لأن ذلك يتطلب خادمًا خلفيًا موثوقًا غير مفعّل حاليًا؛ يمكنك تصدير قائمة المشتركين بصيغة CSV للاستخدام اليدوي.
          </p>
        </div>
      )}

      {tab === 'badges' ? (
        <div className="luxury-panel space-y-4 rounded-2xl p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-bold text-[var(--ink)]">
                <Tag className="h-4 w-4 text-[var(--accent)]" />
                تنبيهات شارة «جديد» والعروض الترويجية ({badgeAlerts.length})
              </h3>
              <p className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                متابعة فورية لكل الكتب التي تحمل شارة «جديد» أو عرض خصم، وحالتها الزمنية الحالية.
              </p>
            </div>
          </div>

          {badgeAlerts.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border-hairline)] py-12 text-center text-xs text-[var(--ink-muted)]">
              <Sparkles className="mb-2 h-6 w-6 opacity-50" />
              لا توجد شارات «جديد» أو عروض ترويجية مفعّلة على أي كتاب حالياً.
            </div>
          ) : (
            <div className="space-y-2.5">
              {badgeAlerts.map((item) => {
                const stateMeta = BADGE_STATE_META[item.state];
                return (
                  <div
                    key={item.id}
                    className="flex flex-col gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] p-3.5 text-xs sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      <span
                        className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
                          item.kind === 'new'
                            ? 'border-emerald-500/30 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                            : 'border-rose-500/30 bg-rose-500/12 text-rose-700 dark:text-rose-300'
                        }`}
                      >
                        {item.kind === 'new' ? (
                          <Sparkles className="h-4 w-4" />
                        ) : (
                          <Tag className="h-4 w-4" />
                        )}
                      </span>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-bold text-[var(--ink)]">{item.book.title}</span>
                          <span
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-semibold ${
                              item.kind === 'new'
                                ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
                                : 'border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                            }`}
                          >
                            {item.label}
                          </span>
                          <span
                            className={`inline-flex rounded-md border px-2 py-0.5 text-[10px] font-semibold ${stateMeta.className}`}
                          >
                            {stateMeta.label}
                          </span>
                        </div>
                        <p className="text-[11px] leading-relaxed text-[var(--ink-muted)]">
                          {item.detail}
                        </p>
                        {(item.startsAtMs > 0 || item.endsAtMs > 0) && (
                          <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] text-[var(--ink-muted)]">
                            {item.startsAtMs > 0 && (
                              <span className="inline-flex items-center gap-1">
                                <Clock className="h-3 w-3 shrink-0" />
                                يبدأ: {new Date(item.startsAtMs).toLocaleString('ar-SA')}
                              </span>
                            )}
                            {item.endsAtMs > 0 && (
                              <span className="inline-flex items-center gap-1">
                                <Clock className="h-3 w-3 shrink-0" />
                                ينتهي: {new Date(item.endsAtMs).toLocaleString('ar-SA')}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    {onEditBook && (
                      <button
                        type="button"
                        onClick={() => onEditBook(item.book)}
                        className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-solid)] px-3 py-2 text-[11px] font-semibold text-[var(--accent)] transition hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        تعديل الكتاب
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : tab === 'alerts' ? (
        <div className="space-y-4">
          {badgeAlerts.length > 0 && (
            <div className="luxury-panel flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-[var(--accent)]/25 bg-[var(--accent-soft)]/35 px-4 py-3 text-xs">
              <div className="flex min-w-0 items-center gap-2">
                <Tag className="h-4 w-4 shrink-0 text-[var(--accent)]" />
                <span className="font-semibold text-[var(--ink)]">
                  لديك {activeBadgeCount} شارة/عرض نشط حالياً
                  {badgeAlerts.length > activeBadgeCount
                    ? ` (إجمالي ${badgeAlerts.length} تنبيه شارات)`
                    : ''}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setTab('badges')}
                className="rounded-lg border border-[var(--accent)]/40 bg-[var(--surface-solid)] px-3 py-1 text-[11px] font-semibold text-[var(--accent)] transition hover:bg-[var(--accent-soft)]"
              >
                عرض تنبيهات الشارات
              </button>
            </div>
          )}
          {alertsError && (
            <div
              role="alert"
              className="rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-700 dark:text-red-300"
            >
              {alertsError}
            </div>
          )}

          <div className="grid gap-4 sm:gap-5 lg:grid-cols-3">
            {/* Create / Edit Form */}
            <div className="luxury-panel h-fit min-w-0 space-y-3 rounded-2xl p-3.5 sm:p-5">
              <div className="flex items-center justify-between">
                <h3 className="flex items-center gap-2 text-sm font-bold text-[var(--ink)]">
                  {editing ? <Edit3 className="h-4 w-4 text-[var(--accent)]" /> : <Plus className="h-4 w-4 text-[var(--accent)]" />}
                  {editing ? 'تعديل التنبيه' : 'إنشاء تنبيه إصدار'}
                </h3>
                {editing && (
                  <button
                    type="button"
                    onClick={resetForm}
                    className="rounded-lg p-1 text-[var(--ink-muted)] hover:text-[var(--ink)]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>

              {formError && (
                <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-300">
                  {formError}
                </div>
              )}

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-[var(--ink-muted)]">عنوان التنبيه *</label>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  disabled={!canManage}
                  placeholder="مثال: صدر الآن كتاب جديد!"
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)] disabled:opacity-60"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-[var(--ink-muted)]">نص الرسالة *</label>
                <textarea
                  rows={3}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  disabled={!canManage}
                  placeholder="تفاصيل مختصرة عن الإصدار الجديد..."
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)] disabled:opacity-60"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-[var(--ink-muted)]">الكتاب المرتبط (اختياري)</label>
                <select
                  value={bookId}
                  onChange={(e) => setBookId(e.target.value)}
                  disabled={!canManage}
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)]"
                >
                  <option value="">بدون ربط بكتاب محدد</option>
                  {books.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.title}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-1">
                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-[var(--ink-muted)]">تاريخ ووقت النشر</label>
                  <AdminDateTimePicker
                    mode="datetime"
                    value={publishAtLocal}
                    onChange={setPublishAtLocal}
                    disabled={!canManage}
                    label="تاريخ ووقت النشر"
                    placeholder="اختر موعد النشر"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-[var(--ink-muted)]">تاريخ ووقت الانتهاء</label>
                  <AdminDateTimePicker
                    mode="datetime"
                    value={expiresAtLocal}
                    onChange={setExpiresAtLocal}
                    disabled={!canManage}
                    label="تاريخ ووقت الانتهاء"
                    placeholder="اختر موعد الانتهاء"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-[var(--ink-muted)]">الحالة</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as ReleaseAlertStatus)}
                  disabled={!canManage}
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)]"
                >
                  <option value="draft">مسودة (مخفي)</option>
                  <option value="scheduled">مجدول</option>
                  <option value="published">منشور (يظهر ضمن الفترة)</option>
                  <option value="archived">مؤرشف</option>
                </select>
              </div>

              <button
                type="button"
                disabled={!canManage || saving}
                onClick={() => void handleSave()}
                className="admin-btn-primary w-full !py-2"
              >
                {saving ? 'جارٍ الحفظ...' : editing ? 'حفظ التعديلات' : 'إنشاء التنبيه'}
              </button>
              {!canManage && (
                <p className="text-[11px] text-[var(--ink-muted)]">
                  إدارة تنبيهات الإصدار مخصصة للمديرين والمالك فقط.
                </p>
              )}
            </div>

            {/* Alerts List */}
            <div className="luxury-panel min-w-0 space-y-3 rounded-2xl p-3.5 sm:p-5 lg:col-span-2">
              <h3 className="text-sm font-bold text-[var(--ink)]">
                قائمة التنبيهات ({alerts.length})
              </h3>
              {alerts.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border-hairline)] py-12 text-center text-xs text-[var(--ink-muted)]">
                  <Bell className="mb-2 h-6 w-6 opacity-50" />
                  لا توجد تنبيهات إصدار مضافة بعد.
                </div>
              ) : (
                <div className="space-y-3">
                  {alerts.map((alert) => {
                    const effectiveStatus = computeEffectiveAlertStatus(alert, nowMs);
                    const linkedBookTitle = alert.bookId ? bookTitleMap.get(alert.bookId) || alert.bookId : '';
                    return (
                      <div
                        key={alert.id}
                        className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] p-3 text-xs sm:p-4"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-bold text-[var(--ink)]">{alert.title}</span>
                              <span
                                className={`inline-flex rounded-md border px-2 py-0.5 text-[10px] font-semibold ${STATUS_BADGE_CLASSES[effectiveStatus]}`}
                              >
                                {ALERT_STATUS_LABELS_AR[effectiveStatus]}
                              </span>
                            </div>
                            <p className="leading-relaxed text-[var(--ink-muted)]">{alert.message}</p>
                            <div className="flex flex-wrap gap-x-4 gap-y-1 text-[10px] text-[var(--ink-muted)]">
                              <span>
                                النشر: {new Date(alert.publishAtMs).toLocaleString('ar-SA')}
                              </span>
                              <span>
                                الانتهاء: {new Date(alert.expiresAtMs).toLocaleString('ar-SA')}
                              </span>
                              {linkedBookTitle && (
                                <span className="font-medium text-[var(--accent)]">
                                  كتاب: {linkedBookTitle}
                                </span>
                              )}
                            </div>
                          </div>

                          {canManage && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {alert.status !== 'published' && effectiveStatus !== 'expired' && (
                                <button
                                  type="button"
                                  disabled={busyId === alert.id}
                                  onClick={() => void handleQuickStatus(alert, 'published')}
                                  className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300"
                                >
                                  <Send className="h-3 w-3" />
                                  نشر
                                </button>
                              )}
                              {alert.status !== 'archived' && (
                                <button
                                  type="button"
                                  disabled={busyId === alert.id}
                                  onClick={() => void handleQuickStatus(alert, 'archived')}
                                  className="inline-flex min-h-8 min-w-8 items-center justify-center rounded-lg border border-[var(--border-hairline)] p-2 text-[var(--ink-muted)] hover:text-[var(--ink)]"
                                  title="أرشفة"
                                  aria-label="أرشفة"
                                >
                                  <Archive className="h-3.5 w-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => startEdit(alert)}
                                className="inline-flex min-h-8 min-w-8 items-center justify-center rounded-lg border border-[var(--border-hairline)] p-2 text-[var(--accent)] hover:bg-[var(--accent-soft)]"
                                title="تعديل"
                                aria-label="تعديل"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                              {pendingDeleteAlertId === alert.id ? (
                                <div className="flex flex-wrap items-center gap-1">
                                  <button
                                    type="button"
                                    disabled={busyId === alert.id}
                                    onClick={() => void handleDeleteAlert(alert)}
                                    className="min-h-8 rounded-lg bg-red-600 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                                  >
                                    تأكيد الحذف
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busyId === alert.id}
                                    onClick={() => setPendingDeleteAlertId(null)}
                                    className="min-h-8 rounded-lg border border-[var(--border-hairline)] px-2.5 py-1 text-[10px] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                                  >
                                    إلغاء
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  disabled={busyId === alert.id}
                                  onClick={() => setPendingDeleteAlertId(alert.id)}
                                  className="inline-flex min-h-8 min-w-8 items-center justify-center rounded-lg border border-red-500/25 p-2 text-red-600 hover:bg-red-500/10"
                                  title="حذف"
                                  aria-label="حذف"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="luxury-panel min-w-0 space-y-4 rounded-2xl p-3.5 sm:p-5">
          {subscribersError && (
            <div
              role="alert"
              className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-700 dark:text-red-300"
            >
              {subscribersError}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[var(--ink)]">
              المشتركون في التنبيهات ({subscribers.length})
            </h3>
            {subscribers.length > 0 && (
              <button
                type="button"
                onClick={handleExportSubscribersCsv}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] px-3 py-1.5 text-xs font-medium hover:border-[var(--border-strong)]"
              >
                <Download className="h-3.5 w-3.5" />
                تصدير CSV
              </button>
            )}
          </div>
          {subscribers.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--ink-muted)]">
              لا توجد اشتراكات حالياً.
            </div>
          ) : (
            <>
              <div className="space-y-2.5 md:hidden">
                {subscribers.map((s) => (
                  <div
                    key={s.id}
                    className="space-y-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] p-3 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="break-all font-semibold text-[var(--ink)]" dir="ltr">
                          {s.email}
                        </div>
                        <div className="text-[11px] text-[var(--ink-muted)]">
                          {bookTitleMap.get(s.bookId) || s.bookId}
                        </div>
                        <div className="text-[10px] text-[var(--ink-muted)]">
                          {new Date(s.createdAtMs).toLocaleDateString('ar-SA')}
                        </div>
                      </div>
                      {pendingDeleteSubId === s.id ? (
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await adminDeleteReleaseSubscription(actor, s);
                                onSubscribersChanged(subscribers.filter((x) => x.id !== s.id));
                                setPendingDeleteSubId(null);
                                onToast('تم حذف الاشتراك.', 'success');
                              } catch (err) {
                                const msg = err instanceof Error ? err.message : 'تعذر حذف الاشتراك.';
                                onToast(msg, 'error');
                              }
                            }}
                            className="min-h-8 rounded-lg bg-red-600 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-red-700"
                          >
                            تأكيد
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingDeleteSubId(null)}
                            className="min-h-8 rounded-lg border border-[var(--border-hairline)] px-2.5 py-1 text-[10px] text-[var(--ink-muted)]"
                          >
                            إلغاء
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setPendingDeleteSubId(s.id)}
                          className="inline-flex min-h-8 min-w-8 shrink-0 items-center justify-center rounded-lg border border-red-500/25 p-2 text-red-600 hover:bg-red-500/10"
                          title="حذف الاشتراك"
                          aria-label="حذف الاشتراك"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <div className="hidden overflow-x-auto md:block">
                <table className="w-full min-w-[540px] text-right text-xs">
                  <thead className="border-b border-[var(--border-hairline)] text-[var(--ink-muted)]">
                    <tr>
                      <th className="py-2.5">البريد الإلكتروني</th>
                      <th className="py-2.5">الكتاب</th>
                      <th className="py-2.5">التاريخ</th>
                      <th className="py-2.5">حذف</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-hairline)]">
                    {subscribers.map((s) => (
                      <tr key={s.id}>
                        <td className="py-2.5 font-medium" dir="ltr">
                          {s.email}
                        </td>
                        <td className="py-2.5 text-[var(--ink-muted)]">
                          {bookTitleMap.get(s.bookId) || s.bookId}
                        </td>
                        <td className="py-2.5 text-[var(--ink-muted)]">
                          {new Date(s.createdAtMs).toLocaleDateString('ar-SA')}
                        </td>
                        <td className="py-2.5">
                          {pendingDeleteSubId === s.id ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await adminDeleteReleaseSubscription(actor, s);
                                    onSubscribersChanged(subscribers.filter((x) => x.id !== s.id));
                                    setPendingDeleteSubId(null);
                                    onToast('تم حذف الاشتراك.', 'success');
                                  } catch (err) {
                                    const msg = err instanceof Error ? err.message : 'تعذر حذف الاشتراك.';
                                    onToast(msg, 'error');
                                  }
                                }}
                                className="rounded-md bg-red-600 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-red-700"
                              >
                                تأكيد
                              </button>
                              <button
                                type="button"
                                onClick={() => setPendingDeleteSubId(null)}
                                className="rounded-md border border-[var(--border-hairline)] px-2 py-0.5 text-[10px] text-[var(--ink-muted)]"
                              >
                                إلغاء
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setPendingDeleteSubId(s.id)}
                              className="text-red-600 hover:opacity-80"
                              title="حذف الاشتراك"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
