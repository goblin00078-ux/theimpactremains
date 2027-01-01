import { useMemo, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Eye,
  Info,
  RefreshCw,
  Users,
} from 'lucide-react';
import type { AnalyticsEventRecord, CmsBookRecord } from '../../types';
import { aggregateAnalytics } from '../../lib/adminAnalytics';

interface AdminAnalyticsPanelProps {
  events: AnalyticsEventRecord[];
  books: CmsBookRecord[];
  loading: boolean;
  errorMessage?: string | null;
  onRefresh: () => Promise<void>;
}

export function AdminAnalyticsPanel({
  events,
  books,
  loading,
  errorMessage = null,
  onRefresh,
}: AdminAnalyticsPanelProps) {
  const [period, setPeriod] = useState<7 | 30 | 90>(30);
  const [bookIdFilter, setBookIdFilter] = useState('all');

  const bookTitleMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const b of books) map.set(b.id, b.title);
    return map;
  }, [books]);

  const availableBookIds = useMemo(() => {
    const set = new Set<string>();
    for (const b of books) set.add(b.id);
    for (const e of events) if (e.bookId) set.add(e.bookId);
    return Array.from(set).sort();
  }, [books, events]);

  const analytics = useMemo(
    () => aggregateAnalytics(events, period, { bookIdFilter }),
    [events, period, bookIdFilter]
  );

  const maxDailyValue = useMemo(() => {
    const maxVal = analytics.dailySeries.reduce(
      (acc, p) => Math.max(acc, p.bookViews + p.readStarts),
      0
    );
    return Math.max(1, maxVal);
  }, [analytics.dailySeries]);

  // Show every Nth x-axis label cleanly so labels don't collide
  const labelStride = period === 7 ? 1 : period === 30 ? 5 : 15;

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

      {/* Controls */}
      <div className="luxury-panel flex flex-col gap-3 rounded-2xl p-3.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:p-4">
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          {([7, 30, 90] as const).map((days) => (
            <button
              key={days}
              type="button"
              onClick={() => setPeriod(days)}
              className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                period === days
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'border-[var(--border-hairline)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              آخر {days} يومًا
            </button>
          ))}
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <select
            value={bookIdFilter}
            onChange={(e) => setBookIdFilter(e.target.value)}
            className="min-w-0 flex-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)] sm:w-auto sm:flex-none sm:py-1.5"
          >
            <option value="all">جميع الكتب</option>
            {availableBookIds.map((id) => (
              <option key={id} value={id}>
                {bookTitleMap.get(id) || id}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => void onRefresh()}
            disabled={loading}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] px-3 py-2 text-xs font-medium text-[var(--ink)] hover:border-[var(--accent)] disabled:opacity-50 sm:py-1.5"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            تحديث
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3 lg:grid-cols-6">
        {[
          { label: 'مشاهدات اليوم', value: analytics.todayViews, icon: Eye },
          { label: 'آخر 7 أيام', value: analytics.weekViews, icon: BarChart3 },
          { label: 'آخر 30 يومًا', value: analytics.monthViews, icon: BarChart3 },
          { label: 'مرات بدء القراءة', value: analytics.totalReadStarts, icon: BookOpen },
          { label: 'مشاهدات الصفحات', value: analytics.totalPageViews, icon: Eye },
          { label: 'زوار فريدون / قراء نشطون', value: `${analytics.uniqueVisitors} / ${analytics.activeReaders}`, icon: Users },
        ].map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div key={kpi.label} className="luxury-panel min-w-0 rounded-2xl p-3 sm:p-4">
              <div className="flex items-start justify-between gap-1.5 text-[11px] leading-snug text-[var(--ink-muted)]">
                <span className="min-w-0">{kpi.label}</span>
                <Icon className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
              </div>
              <div className="mt-1.5 font-mono-num text-lg font-bold text-[var(--ink)] sm:text-xl">
                {kpi.value}
              </div>
            </div>
          );
        })}
      </div>

      {/* Privacy & Methodology Notice */}
      <div className="flex items-start gap-2.5 rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-4 py-3 text-[11px] leading-relaxed text-[var(--ink-muted)]">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" />
        <p>
          <strong className="text-[var(--ink)]">حماية الخصوصية ومنع التكرار:</strong>{' '}
          لا يتم تخزين البريد الإلكتروني أو عنوان IP أو معرّف المستخدم الشخصي في سجل المشاهدات.
          يُستخدم مفتاح جلسة مجهول ومشفّر (SHA-256) يتجدد يوميًا مع معرّف مستند ثابت يمنع مضاعفة المشاهدات عند إعادة تحميل الصفحة.
          «القارئ النشط» هو الزائر الذي بدأ القراءة فعليًا أو استعرض صفحة لأكثر من 1.5 ثانية.
        </p>
      </div>

      {/* SVG Bar Chart */}
      <div className="luxury-panel min-w-0 rounded-2xl p-3.5 sm:p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-[var(--ink)]">
            المشاهدات وبدء القراءة اليومي (آخر {period} يومًا)
          </h3>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-[var(--ink-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 shrink-0 rounded-sm bg-[var(--accent)]" />
              مشاهدات الكتب ({analytics.totalBookViews})
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 shrink-0 rounded-sm bg-emerald-500/80" />
              بدء القراءة ({analytics.totalReadStarts})
            </span>
          </div>
        </div>

        {events.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border-hairline)] py-12 text-center text-xs text-[var(--ink-muted)]">
            <BarChart3 className="mb-2 h-6 w-6 opacity-50" />
            لا توجد مشاهدات مسجلة في الفترة المختارة بعد. تبدأ الإحصاءات بالظهور فور فتح القراء للكتب.
          </div>
        ) : (
          <div className="w-full overflow-x-auto">
            <svg
              viewBox="0 0 720 220"
              className="h-56 w-full min-w-[460px]"
              role="img"
              aria-label="رسم بياني للمشاهدات اليومية"
            >
              {/* Grid lines */}
              {[0, 0.5, 1].map((t) => {
                const y = 185 - t * 155;
                return (
                  <g key={t}>
                    <line
                      x1="24"
                      x2="704"
                      y1={y}
                      y2={y}
                      stroke="currentColor"
                      strokeOpacity="0.1"
                      strokeDasharray={t === 0 ? undefined : '4 4'}
                    />
                    <text
                      x="18"
                      y={y + 4}
                      textAnchor="end"
                      className="fill-[var(--ink-muted)] text-[10px]"
                    >
                      {Math.round(maxDailyValue * t)}
                    </text>
                  </g>
                );
              })}

              {/* Bars */}
              {analytics.dailySeries.map((point, idx) => {
                const count = analytics.dailySeries.length;
                const plotWidth = 670;
                const step = plotWidth / Math.max(1, count);
                const barWidth = Math.max(3, Math.min(28, step * 0.65));
                const x = 32 + idx * step + (step - barWidth) / 2;
                const bvH = (point.bookViews / maxDailyValue) * 155;
                const rsH = (point.readStarts / maxDailyValue) * 155;
                const showLabel = idx % labelStride === 0 || idx === count - 1;

                return (
                  <g key={point.dateKey}>
                    <title>
                      {`${point.dateKey}: ${point.bookViews} مشاهدة، ${point.readStarts} بدء قراءة، ${point.pageViews} صفحة`}
                    </title>
                    {bvH > 0 && (
                      <rect
                        x={x}
                        y={185 - bvH}
                        width={barWidth}
                        height={Math.max(2, bvH)}
                        rx="3"
                        fill="var(--accent)"
                      />
                    )}
                    {rsH > 0 && (
                      <rect
                        x={x}
                        y={185 - bvH - rsH}
                        width={barWidth}
                        height={Math.max(2, rsH)}
                        rx="3"
                        fill="#10b981"
                        fillOpacity="0.82"
                      />
                    )}
                    {showLabel && (
                      <text
                        x={x + barWidth / 2}
                        y="206"
                        textAnchor="middle"
                        className="fill-[var(--ink-muted)] text-[10px]"
                      >
                        {point.label}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>
        )}
      </div>

      {/* Top Books Table / Mobile Cards */}
      <div className="luxury-panel min-w-0 rounded-2xl p-3.5 sm:p-5">
        <h3 className="mb-3 text-sm font-bold text-[var(--ink)]">
          الكتب الأكثر مشاهدة (آخر {period} يومًا)
        </h3>
        {analytics.topBooks.length === 0 ? (
          <div className="py-8 text-center text-xs text-[var(--ink-muted)]">
            لا توجد بيانات كتب لهذه الفترة بعد.
          </div>
        ) : (
          <>
            <div className="space-y-2.5 md:hidden">
              {analytics.topBooks.map((row) => (
                <div
                  key={row.bookId}
                  className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] p-3 text-xs"
                >
                  <div className="mb-2 break-words font-bold text-[var(--ink)]">
                    {bookTitleMap.get(row.bookId) || row.bookId}
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div className="rounded-lg bg-[var(--surface-solid)] px-2.5 py-1.5">
                      <div className="text-[10px] text-[var(--ink-muted)]">مشاهدات الكتاب</div>
                      <div className="font-mono-num mt-0.5 font-bold text-[var(--ink)]">{row.bookViews}</div>
                    </div>
                    <div className="rounded-lg bg-[var(--surface-solid)] px-2.5 py-1.5">
                      <div className="text-[10px] text-[var(--ink-muted)]">بدء القراءة</div>
                      <div className="font-mono-num mt-0.5 font-bold text-[var(--ink)]">{row.readStarts}</div>
                    </div>
                    <div className="rounded-lg bg-[var(--surface-solid)] px-2.5 py-1.5">
                      <div className="text-[10px] text-[var(--ink-muted)]">مشاهدات الصفحات</div>
                      <div className="font-mono-num mt-0.5 font-bold text-[var(--ink)]">{row.pageViews}</div>
                    </div>
                    <div className="rounded-lg bg-[var(--surface-solid)] px-2.5 py-1.5">
                      <div className="text-[10px] text-[var(--ink-muted)]">زوار فريدون</div>
                      <div className="font-mono-num mt-0.5 font-bold text-[var(--accent)]">{row.uniqueVisitors}</div>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[560px] text-right text-xs">
                <thead className="border-b border-[var(--border-hairline)] text-[var(--ink-muted)]">
                  <tr>
                    <th className="px-3 py-2.5 font-semibold">الكتاب</th>
                    <th className="px-3 py-2.5 font-semibold">مشاهدات الكتاب</th>
                    <th className="px-3 py-2.5 font-semibold">بدء القراءة</th>
                    <th className="px-3 py-2.5 font-semibold">مشاهدات الصفحات</th>
                    <th className="px-3 py-2.5 font-semibold">زوار فريدون</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)]">
                  {analytics.topBooks.map((row) => (
                    <tr key={row.bookId} className="hover:bg-[var(--surface-elevated)]/60">
                      <td className="px-3 py-2.5 font-semibold text-[var(--ink)]">
                        {bookTitleMap.get(row.bookId) || row.bookId}
                      </td>
                      <td className="px-3 py-2.5 font-mono-num">{row.bookViews}</td>
                      <td className="px-3 py-2.5 font-mono-num">{row.readStarts}</td>
                      <td className="px-3 py-2.5 font-mono-num">{row.pageViews}</td>
                      <td className="px-3 py-2.5 font-mono-num text-[var(--accent)]">
                        {row.uniqueVisitors}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
