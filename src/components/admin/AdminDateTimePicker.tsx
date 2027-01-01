import { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight, Clock, X } from 'lucide-react';

export interface AdminDateTimePickerProps {
  value: string;
  onChange: (value: string) => void;
  mode?: 'date' | 'datetime';
  disabled?: boolean;
  placeholder?: string;
  label?: string;
  id?: string;
  align?: 'right' | 'left';
  compact?: boolean;
}

const ARABIC_MONTHS = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
];

// Week starting Saturday (RTL-friendly Arabic calendar)
const ARABIC_WEEKDAYS = ['س', 'ح', 'ن', 'ث', 'ر', 'خ', 'ج'];

function pad2(n: number): string {
  return String(Math.floor(Math.max(0, n))).padStart(2, '0');
}

function formatDateValue(year: number, monthIndex: number, day: number): string {
  return `${year}-${pad2(monthIndex + 1)}-${pad2(day)}`;
}

function formatDateTimeValue(
  year: number,
  monthIndex: number,
  day: number,
  hour: number,
  minute: number
): string {
  return `${formatDateValue(year, monthIndex, day)}T${pad2(hour)}:${pad2(minute)}`;
}

function parsePickerValue(value: string): {
  datePart: string;
  year: number;
  monthIndex: number;
  day: number;
  hour: number;
  minute: number;
  hasValue: boolean;
} {
  const now = new Date();
  const trimmed = (value || '').trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(trimmed);
  if (!match) {
    return {
      datePart: '',
      year: now.getFullYear(),
      monthIndex: now.getMonth(),
      day: now.getDate(),
      hour: now.getHours(),
      minute: now.getMinutes(),
      hasValue: false,
    };
  }
  const year = Math.max(1970, Math.min(2100, Number(match[1])));
  const monthIndex = Math.max(0, Math.min(11, Number(match[2]) - 1));
  const day = Math.max(1, Math.min(31, Number(match[3])));
  const hour = match[4] !== undefined ? Math.max(0, Math.min(23, Number(match[4]))) : 9;
  const minute = match[5] !== undefined ? Math.max(0, Math.min(59, Number(match[5]))) : 0;
  return {
    datePart: formatDateValue(year, monthIndex, day),
    year,
    monthIndex,
    day,
    hour,
    minute,
    hasValue: true,
  };
}

function formatTime12hAr(hour: number, minute: number): string {
  const period = hour >= 12 ? 'م' : 'ص';
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${h12}:${pad2(minute)} ${period}`;
}

function formatDisplayValue(value: string, mode: 'date' | 'datetime'): string {
  const parsed = parsePickerValue(value);
  if (!parsed.hasValue) return '';
  const dateLabel = `${parsed.day} ${ARABIC_MONTHS[parsed.monthIndex]} ${parsed.year}`;
  if (mode === 'date') return dateLabel;
  return `${dateLabel} • ${formatTime12hAr(parsed.hour, parsed.minute)}`;
}

export function AdminDateTimePicker({
  value,
  onChange,
  mode = 'date',
  disabled = false,
  placeholder,
  label,
  id,
  align = 'right',
  compact = false,
}: AdminDateTimePickerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  const parsed = useMemo(() => parsePickerValue(value), [value]);
  const [viewYear, setViewYear] = useState(parsed.year);
  const [viewMonth, setViewMonth] = useState(parsed.monthIndex);
  const [draftDate, setDraftDate] = useState(parsed.datePart);
  const [draftHour, setDraftHour] = useState(parsed.hour);
  const [draftMinute, setDraftMinute] = useState(parsed.minute);

  useEffect(() => {
    if (!open) return;
    setViewYear(parsed.year);
    setViewMonth(parsed.monthIndex);
    setDraftDate(parsed.datePart);
    setDraftHour(parsed.hour);
    setDraftMinute(parsed.minute);
  }, [open, parsed.year, parsed.monthIndex, parsed.datePart, parsed.hour, parsed.minute]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (containerRef.current && !containerRef.current.contains(target)) {
        // Only auto-close desktop popover via outside click; mobile uses backdrop
        if (window.innerWidth >= 640) {
          setOpen(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onMouseDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onMouseDown);
    };
  }, [open]);

  const today = new Date();
  const todayKey = formatDateValue(today.getFullYear(), today.getMonth(), today.getDate());

  const calendarCells = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1);
    // Convert JS Sunday=0..Saturday=6 into Saturday=0..Friday=6
    const startOffset = (firstDay.getDay() + 1) % 7;
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells: Array<{ key: string; day: number | null }> = [];
    for (let i = 0; i < startOffset; i += 1) {
      cells.push({ key: `empty-${i}`, day: null });
    }
    for (let d = 1; d <= daysInMonth; d += 1) {
      cells.push({ key: formatDateValue(viewYear, viewMonth, d), day: d });
    }
    return cells;
  }, [viewYear, viewMonth]);

  const goPrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const goNextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const commitDate = (dateStr: string, hour = draftHour, minute = draftMinute) => {
    if (!dateStr) {
      onChange('');
      return;
    }
    if (mode === 'date') {
      onChange(dateStr);
    } else {
      onChange(`${dateStr}T${pad2(hour)}:${pad2(minute)}`);
    }
  };

  const handleSelectDay = (dateKey: string) => {
    setDraftDate(dateKey);
    if (mode === 'date') {
      commitDate(dateKey);
      setOpen(false);
    } else {
      commitDate(dateKey, draftHour, draftMinute);
    }
  };

  const handleQuickPreset = (kind: 'today' | 'tomorrow' | 'week') => {
    const base = new Date();
    if (kind === 'tomorrow') {
      base.setDate(base.getDate() + 1);
      if (mode === 'datetime') {
        base.setHours(9, 0, 0, 0);
      }
    } else if (kind === 'week') {
      base.setDate(base.getDate() + 7);
      if (mode === 'datetime') {
        base.setHours(9, 0, 0, 0);
      }
    }
    const y = base.getFullYear();
    const m = base.getMonth();
    const d = base.getDate();
    const h = base.getHours();
    const min = base.getMinutes();
    const nextDate = formatDateValue(y, m, d);
    setViewYear(y);
    setViewMonth(m);
    setDraftDate(nextDate);
    setDraftHour(h);
    setDraftMinute(min);
    onChange(mode === 'date' ? nextDate : formatDateTimeValue(y, m, d, h, min));
    if (mode === 'date') {
      setOpen(false);
    }
  };

  const handleHourChange = (nextHour: number) => {
    const clamped = Math.max(0, Math.min(23, nextHour));
    setDraftHour(clamped);
    const activeDate = draftDate || todayKey;
    if (!draftDate) setDraftDate(activeDate);
    commitDate(activeDate, clamped, draftMinute);
  };

  const handleMinuteChange = (nextMinute: number) => {
    const clamped = Math.max(0, Math.min(59, nextMinute));
    setDraftMinute(clamped);
    const activeDate = draftDate || todayKey;
    if (!draftDate) setDraftDate(activeDate);
    commitDate(activeDate, draftHour, clamped);
  };

  const displayText = formatDisplayValue(value, mode);
  const resolvedPlaceholder =
    placeholder || (mode === 'date' ? 'اختر التاريخ' : 'اختر التاريخ والوقت');

  return (
    <div ref={containerRef} className="relative w-full min-w-0">
      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          if (!disabled) setOpen((prev) => !prev);
        }}
        className={`flex w-full items-center justify-between gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-elevated)] text-right text-[var(--ink)] transition hover:border-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-50 ${
          compact ? 'px-2.5 py-1.5 text-xs' : 'px-3 py-2 text-xs sm:text-[13px]'
        } ${open ? 'border-[var(--accent)]' : ''}`}
      >
        <span className="flex min-w-0 items-center gap-2">
          {mode === 'datetime' ? (
            <Clock className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
          ) : (
            <Calendar className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
          )}
          <span
            className={`truncate ${
              displayText ? 'font-medium text-[var(--ink)]' : 'text-[var(--ink-muted)]'
            }`}
          >
            {displayText || resolvedPlaceholder}
          </span>
        </span>
        {displayText && !disabled && (
          <span
            role="button"
            tabIndex={0}
            aria-label="مسح التاريخ"
            onClick={(e) => {
              e.stopPropagation();
              onChange('');
              setDraftDate('');
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                e.stopPropagation();
                onChange('');
                setDraftDate('');
              }
            }}
            className="rounded p-0.5 text-[var(--ink-muted)] transition hover:bg-[var(--surface-solid)] hover:text-[var(--ink)]"
          >
            <X className="h-3 w-3" />
          </span>
        )}
      </button>

      {open && (
        <>
          {/* Mobile backdrop */}
          <div
            className="fixed inset-0 z-[70] bg-black/45 backdrop-blur-[2px] sm:hidden"
            onClick={() => setOpen(false)}
            aria-hidden="true"
          />

          <div
            role="dialog"
            aria-modal="true"
            aria-label={label || resolvedPlaceholder}
            dir="rtl"
            className={`luxury-panel fixed inset-x-3 top-1/2 z-[71] mx-auto max-h-[88dvh] w-auto max-w-[330px] -translate-y-1/2 overflow-y-auto quiet-scroll rounded-2xl p-3.5 text-[var(--ink)] sm:absolute sm:inset-x-auto sm:top-[calc(100%+6px)] sm:z-[60] sm:mx-0 sm:w-[304px] sm:translate-y-0 ${
              align === 'left' ? 'sm:left-0' : 'sm:right-0'
            }`}
          >
            {/* Mobile sheet header */}
            <div className="mb-2.5 flex items-center justify-between border-b border-[var(--border-hairline)] pb-2 sm:hidden">
              <span className="text-xs font-bold text-[var(--ink)]">
                {label || resolvedPlaceholder}
              </span>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="admin-btn-ghost h-7 w-7 !p-0"
                aria-label="إغلاق"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Quick presets */}
            <div className="mb-3 flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleQuickPreset('today')}
                className="admin-btn !px-2 !py-1 !text-[11px]"
              >
                {mode === 'datetime' ? 'الآن' : 'اليوم'}
              </button>
              <button
                type="button"
                onClick={() => handleQuickPreset('tomorrow')}
                className="admin-btn !px-2 !py-1 !text-[11px]"
              >
                {mode === 'datetime' ? 'غداً 9 ص' : 'غداً'}
              </button>
              <button
                type="button"
                onClick={() => handleQuickPreset('week')}
                className="admin-btn !px-2 !py-1 !text-[11px]"
              >
                بعد أسبوع
              </button>
              {value && (
                <button
                  type="button"
                  onClick={() => {
                    onChange('');
                    setDraftDate('');
                    setOpen(false);
                  }}
                  className="admin-btn-danger mr-auto !px-2 !py-1 !text-[11px]"
                >
                  مسح
                </button>
              )}
            </div>

            {/* Month & Year Navigation */}
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={goPrevMonth}
                className="admin-btn-icon !h-7 !w-7"
                aria-label="الشهر السابق"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
              <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--ink)]">
                <span>{ARABIC_MONTHS[viewMonth]}</span>
                <span className="font-mono-num text-[var(--ink-muted)]">{viewYear}</span>
              </div>
              <button
                type="button"
                onClick={goNextMonth}
                className="admin-btn-icon !h-7 !w-7"
                aria-label="الشهر التالي"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Weekday headers */}
            <div className="mb-1 grid grid-cols-7 gap-1 text-center text-[10px] font-semibold text-[var(--ink-muted)]">
              {ARABIC_WEEKDAYS.map((wd) => (
                <div key={wd} className="py-1">
                  {wd}
                </div>
              ))}
            </div>

            {/* Days grid */}
            <div className="grid grid-cols-7 gap-1">
              {calendarCells.map((cell) => {
                if (cell.day === null) {
                  return <div key={cell.key} className="h-8" />;
                }
                const isSelected = draftDate === cell.key;
                const isToday = todayKey === cell.key;
                return (
                  <button
                    key={cell.key}
                    type="button"
                    onClick={() => handleSelectDay(cell.key)}
                    className={`font-mono-num flex h-8 items-center justify-center rounded-lg text-xs transition ${
                      isSelected
                        ? 'bg-[var(--accent)] font-bold text-white dark:text-[#111316]'
                        : isToday
                        ? 'border border-[var(--accent)]/60 bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                        : 'text-[var(--ink)] hover:bg-[var(--surface-elevated)]'
                    }`}
                  >
                    {cell.day}
                  </button>
                );
              })}
            </div>

            {/* Time picker section */}
            {mode === 'datetime' && (
              <div className="mt-3 space-y-2.5 border-t border-[var(--border-hairline)] pt-3">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="inline-flex items-center gap-1 font-semibold text-[var(--ink)]">
                    <Clock className="h-3 w-3 text-[var(--accent)]" />
                    الوقت
                  </span>
                  <span className="font-mono-num font-semibold text-[var(--accent)]">
                    {formatTime12hAr(draftHour, draftMinute)}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-[10px] text-[var(--ink-muted)]">
                      الساعة (00–23)
                    </label>
                    <select
                      value={draftHour}
                      onChange={(e) => handleHourChange(Number(e.target.value))}
                      className="font-mono-num w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-2.5 py-1.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                    >
                      {Array.from({ length: 24 }, (_, h) => (
                        <option key={h} value={h}>
                          {pad2(h)} ({h % 12 === 0 ? 12 : h % 12} {h >= 12 ? 'م' : 'ص'})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] text-[var(--ink-muted)]">
                      الدقيقة (00–59)
                    </label>
                    <select
                      value={draftMinute}
                      onChange={(e) => handleMinuteChange(Number(e.target.value))}
                      className="font-mono-num w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-2.5 py-1.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                    >
                      {Array.from({ length: 60 }, (_, m) => (
                        <option key={m} value={m}>
                          {pad2(m)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  {[0, 15, 30, 45].map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => handleMinuteChange(m)}
                      className={`font-mono-num flex-1 rounded-lg border py-1 text-[11px] transition ${
                        draftMinute === m
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                          : 'border-[var(--border-hairline)] text-[var(--ink-muted)] hover:border-[var(--accent)] hover:text-[var(--ink)]'
                      }`}
                    >
                      :{pad2(m)}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Footer confirm action */}
            <div className="mt-3 flex items-center justify-end gap-2 border-t border-[var(--border-hairline)] pt-2.5">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="admin-btn-primary w-full sm:w-auto"
              >
                تم
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
