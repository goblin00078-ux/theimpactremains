import { useMemo, useState } from 'react';
import {
  Download,
  History,
  RefreshCw,
  Search,
} from 'lucide-react';
import type { AuditLogRecord } from '../../types';
import { AUDIT_ACTION_LABELS_AR } from '../../lib/adminAnalytics';
import { ROLE_LABELS_AR } from '../../lib/cmsService';

interface AdminAuditLogsPanelProps {
  logs: AuditLogRecord[];
  loading: boolean;
  errorMessage?: string | null;
  onRefresh: () => Promise<void>;
}

function escapeCsvCell(value: string): string {
  return `"${String(value || '').replace(/"/g, '""')}"`;
}

export function AdminAuditLogsPanel({
  logs,
  loading,
  errorMessage = null,
  onRefresh,
}: AdminAuditLogsPanelProps) {
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('all');
  const [actorFilter, setActorFilter] = useState('all');
  const [resultFilter, setResultFilter] = useState<'all' | 'success' | 'failed'>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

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
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      {errorMessage && (
        <div
          role="alert"
          className="rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-700 dark:text-red-300"
        >
          {errorMessage}
        </div>
      )}

      <div className="luxury-panel space-y-4 rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-[var(--ink)]">
              سجل العمليات الإدارية ({filteredLogs.length} / {logs.length})
            </h3>
            <p className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
              سجل غير قابل للتعديل أو الحذف لحفظ أثر جميع الإجراءات الإدارية دون تخزين كلمات مرور أو رموز سرية.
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

        <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--ink-muted)]">
          <label className="flex items-center gap-1.5">
            <span>من:</span>
            <input
              type="date"
              dir="ltr"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-2 py-1 text-xs text-[var(--ink)]"
            />
          </label>
          <label className="flex items-center gap-1.5">
            <span>إلى:</span>
            <input
              type="date"
              dir="ltr"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-2 py-1 text-xs text-[var(--ink)]"
            />
          </label>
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
              className="font-semibold text-[var(--accent)] hover:underline"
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
                  className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-4 py-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-[var(--ink)]">{label}</span>
                      <span className="text-[var(--ink-muted)]">•</span>
                      <span className="font-medium text-[var(--ink)]">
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
                    <span className="text-[11px] text-[var(--ink-muted)]">
                      {new Date(log.createdAtMs).toLocaleString('ar-SA')}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[var(--ink-muted)]">
                    <span>
                      بواسطة: <span dir="ltr">{log.actorEmail}</span> ({ROLE_LABELS_AR[log.actorRole]})
                    </span>
                    {log.details && <span>— {log.details}</span>}
                  </div>
                  {(log.previousValue || log.nextValue) && (
                    <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-[var(--surface-solid)] px-2.5 py-1.5 text-[11px]">
                      {log.previousValue && (
                        <span className="text-[var(--ink-muted)]">
                          السابق: <strong className="text-[var(--ink)]">{log.previousValue}</strong>
                        </span>
                      )}
                      {log.previousValue && log.nextValue && (
                        <span className="text-[var(--accent)]">←</span>
                      )}
                      {log.nextValue && (
                        <span className="text-[var(--ink-muted)]">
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
    </div>
  );
}
