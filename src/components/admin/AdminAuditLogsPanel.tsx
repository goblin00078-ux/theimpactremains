import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Download,
  History,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { AuditLogRecord } from '../../types';
import { AUDIT_ACTION_LABELS_AR } from '../../lib/adminAnalytics';
import {
  deleteAuditLog,
  deleteAuditLogsBatch,
  ROLE_LABELS_AR,
  type AdminActor,
} from '../../lib/cmsService';
import { AdminDateTimePicker } from './AdminDateTimePicker';

interface AdminAuditLogsPanelProps {
  actor: AdminActor;
  logs: AuditLogRecord[];
  loading: boolean;
  errorMessage?: string | null;
  onRefresh: () => Promise<void>;
  onToast: (message: string, kind?: 'success' | 'error' | 'info') => void;
}

function escapeCsvCell(value: string): string {
  const str = String(value || '');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function AdminAuditLogsPanel({
  actor,
  logs,
  loading,
  errorMessage = null,
  onRefresh,
  onToast,
}: AdminAuditLogsPanelProps) {
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('all');
  const [actorFilter, setActorFilter] = useState('all');
  const [resultFilter, setResultFilter] = useState<'all' | 'success' | 'failed'>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [confirmTarget, setConfirmTarget] = useState<
    | { mode: 'single'; log: AuditLogRecord }
    | { mode: 'filtered'; count: number }
    | null
  >(null);

  const canDeleteLogs = actor.role === 'super_admin' && Boolean(actor.isSoleOwner);

  const uniqueActions = useMemo(
    () => Array.from(new Set(logs.map((l) => l.action))).sort(),
    [logs]
  );

  const uniqueActors = useMemo(
    () => Array.from(new Set(logs.map((l) => l.actorEmail).filter(Boolean))).sort(),
    [logs]
  );

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    const fromMs = dateFrom ? Date.parse(`${dateFrom}T00:00:00`) : 0;
    const toMs = dateTo ? Date.parse(`${dateTo}T23:59:59.999`) : 0;

    return logs.filter((log) => {
      if (actionFilter !== 'all' && log.action !== actionFilter) return false;
      if (actorFilter !== 'all' && log.actorEmail !== actorFilter) return false;
      if (resultFilter !== 'all') {
        const effective = log.result || 'success';
        if (effective !== resultFilter) return false;
      }
      if (fromMs && log.createdAtMs < fromMs) return false;
      if (toMs && log.createdAtMs > toMs) return false;
      if (!q) return true;
      const actionAr = AUDIT_ACTION_LABELS_AR[log.action] || '';
      return (
        log.action.toLowerCase().includes(q) ||
        actionAr.toLowerCase().includes(q) ||
        log.targetTitle.toLowerCase().includes(q) ||
        log.targetId.toLowerCase().includes(q) ||
        log.actorEmail.toLowerCase().includes(q) ||
        log.details.toLowerCase().includes(q)
      );
    });
  }, [logs, search, actionFilter, actorFilter, resultFilter, dateFrom, dateTo]);

  const handleExportCsv = () => {
    const header =
      'createdAt,actorEmail,actorRole,action,actionLabelAr,targetType,targetId,targetTitle,result,previousValue,nextValue,details\n';
    const rows = filteredLogs
      .map((l) =>
        [
          new Date(l.createdAtMs).toISOString(),
          l.actorEmail,
          l.actorRole,
          l.action,
          AUDIT_ACTION_LABELS_AR[l.action] || l.action,
          l.targetType,
          l.targetId,
          l.targetTitle,
          l.result || 'success',
          l.previousValue || '',
          l.nextValue || '',
          l.details || '',
        ]
          .map(escapeCsvCell)
          .join(',')
      )
      .join('\n');

    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `athar-audit-logs-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleExecuteDelete = async () => {
    if (!canDeleteLogs || !confirmTarget) return;
    setDeleting(true);
    try {
      if (confirmTarget.mode === 'single') {
        await deleteAuditLog(actor, confirmTarget.log.id);
        onToast('تم حذف سجل العملية المحدد.', 'success');
      } else {
        const ids = filteredLogs.map((l) => l.id);
        const count = await deleteAuditLogsBatch(actor, ids);
        onToast(`تم حذف ${count} سجل من سجل العمليات الإدارية.`, 'success');
      }
      setConfirmTarget(null);
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'تعذر حذف السجل.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="min-w-0 space-y-5">
      {errorMessage && (
        <div
          role="alert"
          className="rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-700 dark:text-red-300"
        >
          {errorMessage}
        </div>
      )}

      <div className="luxury-panel min-w-0 space-y-4 rounded-2xl p-3.5 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-[var(--ink)]">
              سجل العمليات الإدارية ({filteredLogs.length} / {logs.length})
            </h3>
            <p className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
              {canDeleteLogs
                ? 'السجلات غير قابلة للتعديل، ويملك المالك الوحيد فقط صلاحية حذفها عند الحاجة.'
                : 'سجل غير قابل للتعديل لحفظ أثر جميع الإجراءات الإدارية (الحذف متاح للمالك الوحيد فقط).'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void onRefresh()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] px-3 py-1.5 text-xs font-medium text-[var(--ink)] hover:border-[var(--accent)] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              تحديث
            </button>
            {filteredLogs.length > 0 && (
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] px-3 py-1.5 text-xs font-medium text-[var(--ink)] hover:border-[var(--accent)]"
              >
                <Download className="h-3.5 w-3.5" />
                تصدير CSV
              </button>
            )}
            {canDeleteLogs && filteredLogs.length > 0 && (
              <button
                type="button"
                onClick={() => setConfirmTarget({ mode: 'filtered', count: filteredLogs.length })}
                disabled={deleting}
                className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/35 bg-red-500/10 px-3 py-1.5 text-xs font-semibold text-red-700 transition hover:bg-red-500/20 disabled:opacity-50 dark:text-red-300"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {filteredLogs.length === logs.length
                  ? `مسح السجل (${logs.length})`
                  : `حذف المعروض (${filteredLogs.length})`}
              </button>
            )}
          </div>
        </div>

        {/* Filters */}
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
          <div className="relative sm:col-span-2 lg:col-span-2">
            <Search className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ink-muted)]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث بالعنوان، البريد، العملية، التفاصيل..."
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] py-2 pl-3 pr-8 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
            />
          </div>

          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-2.5 py-2 text-xs text-[var(--ink)]"
          >
            <option value="all">جميع العمليات</option>
            {uniqueActions.map((act) => (
              <option key={act} value={act}>
                {AUDIT_ACTION_LABELS_AR[act] || act}
              </option>
            ))}
          </select>

          <select
            value={actorFilter}
            onChange={(e) => setActorFilter(e.target.value)}
            className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-2.5 py-2 text-xs text-[var(--ink)]"
          >
            <option value="all">جميع المستخدمين</option>
            {uniqueActors.map((email) => (
              <option key={email} value={email}>
                {email}
              </option>
            ))}
          </select>

          <select
            value={resultFilter}
            onChange={(e) => setResultFilter(e.target.value as 'all' | 'success' | 'failed')}
            className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-2.5 py-2 text-xs text-[var(--ink)]"
          >
            <option value="all">كل النتائج</option>
            <option value="success">ناجحة</option>
            <option value="failed">فاشلة</option>
          </select>
        </div>

        <div className="flex flex-col gap-2 text-[11px] text-[var(--ink-muted)] sm:flex-row sm:flex-wrap sm:items-center">
          <div className="flex w-full min-w-0 items-center gap-1.5 sm:w-auto sm:min-w-[168px]">
            <span className="w-7 shrink-0 sm:w-auto">من:</span>
            <div className="min-w-0 flex-1">
              <AdminDateTimePicker
                mode="date"
                compact
                value={dateFrom}
                onChange={setDateFrom}
                label="من تاريخ"
                placeholder="من تاريخ"
              />
            </div>
          </div>
          <div className="flex w-full min-w-0 items-center gap-1.5 sm:w-auto sm:min-w-[168px]">
            <span className="w-7 shrink-0 sm:w-auto">إلى:</span>
            <div className="min-w-0 flex-1">
              <AdminDateTimePicker
                mode="date"
                compact
                align="left"
                value={dateTo}
                onChange={setDateTo}
                label="إلى تاريخ"
                placeholder="إلى تاريخ"
              />
            </div>
          </div>
          {(search || actionFilter !== 'all' || actorFilter !== 'all' || resultFilter !== 'all' || dateFrom || dateTo) && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setActionFilter('all');
                setActorFilter('all');
                setResultFilter('all');
                setDateFrom('');
                setDateTo('');
              }}
              className="admin-btn-ghost text-[var(--accent)]"
            >
              إعادة ضبط التصفية
            </button>
          )}
        </div>

        {filteredLogs.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border-hairline)] py-12 text-center text-xs text-[var(--ink-muted)]">
            <History className="mb-2 h-6 w-6 opacity-50" />
            {logs.length === 0
              ? 'لا توجد عمليات مسجلة بعد.'
              : 'لا توجد سجلات مطابقة لمعايير البحث والتصفية.'}
          </div>
        ) : (
          <div className="space-y-2">
            {filteredLogs.map((log) => {
              const label = AUDIT_ACTION_LABELS_AR[log.action] || log.action;
              const isFailed = log.result === 'failed';
              return (
                <div
                  key={log.id}
                  className="min-w-0 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-3 text-xs sm:px-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5 sm:gap-2">
                      <span className="font-bold text-[var(--ink)]">{label}</span>
                      <span className="text-[var(--ink-muted)]">•</span>
                      <span className="break-words font-medium text-[var(--ink)]">
                        {log.targetTitle || log.targetId}
                      </span>
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                          isFailed
                            ? 'bg-red-500/12 text-red-700 dark:text-red-300'
                            : 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                        }`}
                      >
                        {isFailed ? 'فشلت' : 'ناجحة'}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="text-[11px] text-[var(--ink-muted)]">
                        {new Date(log.createdAtMs).toLocaleString('ar-SA')}
                      </span>
                      {canDeleteLogs && (
                        <button
                          type="button"
                          onClick={() => setConfirmTarget({ mode: 'single', log })}
                          aria-label="حذف هذا السجل"
                          title="حذف هذا السجل (للمالك فقط)"
                          className="inline-flex min-h-8 min-w-8 items-center justify-center rounded-lg p-2 text-red-600/80 transition hover:bg-red-500/12 hover:text-red-700 dark:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 break-words text-[11px] text-[var(--ink-muted)]">
                    <span className="break-all">
                      بواسطة: <span dir="ltr">{log.actorEmail}</span> ({ROLE_LABELS_AR[log.actorRole]})
                    </span>
                    {log.details && <span className="break-words">— {log.details}</span>}
                  </div>
                  {(log.previousValue || log.nextValue) && (
                    <div className="mt-2 flex flex-wrap items-center gap-2 break-words rounded-lg bg-[var(--surface-solid)] px-2.5 py-1.5 text-[11px]">
                      {log.previousValue && (
                        <span className="break-all text-[var(--ink-muted)]">
                          السابق: <strong className="text-[var(--ink)]">{log.previousValue}</strong>
                        </span>
                      )}
                      {log.previousValue && log.nextValue && (
                        <span className="text-[var(--accent)]">←</span>
                      )}
                      {log.nextValue && (
                        <span className="break-all text-[var(--ink-muted)]">
                          الجديد: <strong className="text-[var(--accent)]">{log.nextValue}</strong>
                        </span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {confirmTarget && canDeleteLogs && (
        <div
          dir="rtl"
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[110] flex items-center justify-center overflow-y-auto bg-black/55 p-3 backdrop-blur-sm sm:p-4"
        >
          <div className="luxury-panel quiet-scroll my-auto max-h-[90dvh] w-full max-w-sm space-y-4 overflow-y-auto rounded-2xl p-4 shadow-2xl sm:p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2 text-red-700 dark:text-red-400">
                <AlertTriangle className="h-5 w-5 shrink-0" />
                <h4 className="text-sm font-bold">تأكيد حذف السجل</h4>
              </div>
              <button
                type="button"
                onClick={() => setConfirmTarget(null)}
                disabled={deleting}
                className="rounded-lg p-1.5 text-[var(--ink-muted)] hover:text-[var(--ink)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs leading-relaxed text-[var(--ink-muted)]">
              {confirmTarget.mode === 'single'
                ? `هل تريد حذف سجل العملية «${
                    AUDIT_ACTION_LABELS_AR[confirmTarget.log.action] || confirmTarget.log.action
                  }» نهائياً؟ لا يمكن التراجع عن هذا الإجراء.`
                : `هل تريد حذف ${confirmTarget.count} سجل من سجل العمليات الإدارية نهائياً؟ لا يمكن التراجع عن هذا الإجراء.`}
            </p>
            <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:items-center sm:justify-end">
              <button
                type="button"
                onClick={() => setConfirmTarget(null)}
                disabled={deleting}
                className="w-full rounded-xl border border-[var(--border-hairline)] px-3.5 py-2.5 text-xs font-medium text-[var(--ink)] sm:w-auto sm:py-2"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={() => void handleExecuteDelete()}
                disabled={deleting}
                className="w-full rounded-xl bg-red-700 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-red-800 disabled:opacity-60 sm:w-auto sm:py-2"
              >
                {deleting ? 'جارٍ الحذف...' : 'تأكيد الحذف'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
