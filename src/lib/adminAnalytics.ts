import type {
  AnalyticsEventRecord,
  AnalyticsEventType,
  ReleaseAlertRecord,
  ReleaseAlertStatus,
} from '../types';

export const AUDIT_ACTION_LABELS_AR: Record<string, string> = {
  book_created: 'إنشاء كتاب',
  book_updated: 'تعديل كتاب',
  book_published: 'نشر كتاب',
  book_draft: 'إرجاع لمسودة',
  'book_coming-soon': 'تعيين كقريبًا',
  book_archived: 'أرشفة كتاب',
  book_deleted: 'حذف كتاب',
  pdf_uploaded: 'رفع ملف PDF',
  pdf_pages_converted: 'تحويل صفحات PDF',
  pages_uploaded: 'رفع صفحات صور',
  pages_reordered: 'إعادة ترتيب الصفحات',
  page_deleted: 'حذف صفحة',
  chapter_created: 'إضافة فصل',
  chapter_updated: 'تعديل فصل',
  chapter_deleted: 'حذف فصل',
  chapters_reordered: 'ترتيب الفهرس',
  category_created: 'إضافة تصنيف',
  category_updated: 'تعديل تصنيف',
  category_deleted: 'حذف تصنيف',
  category_reassigned: 'نقل كتب بين التصنيفات',
  author_created: 'إضافة مؤلف',
  author_updated: 'تعديل مؤلف',
  author_deleted: 'حذف مؤلف',
  author_renamed_books: 'تحديث اسم المؤلف بالكتب',
  alert_created: 'إنشاء تنبيه إصدار',
  alert_updated: 'تعديل تنبيه إصدار',
  alert_published: 'نشر تنبيه إصدار',
  alert_archived: 'أرشفة تنبيه إصدار',
  alert_deleted: 'حذف تنبيه إصدار',
  subscription_deleted: 'حذف اشتراك تنبيه',
  role_assigned: 'تعيين صلاحية',
  role_updated: 'تعديل صلاحية',
  role_suspended: 'إيقاف عضو',
  role_reactivated: 'إعادة تفعيل عضو',
  role_revoked: 'سحب صلاحية',
  admin_replaced: 'استبدال عضو إداري',
  invite_created: 'إرسال دعوة',
  invite_accepted: 'قبول دعوة',
  invite_revoked: 'إلغاء دعوة',
  invite_deleted: 'حذف دعوة',
  ownership_transfer_started: 'بدء نقل ملكية',
  ownership_transfer_initiated: 'بدء نقل ملكية',
  ownership_transfer_accepted: 'قبول استلام ملكية',
  ownership_transfer_cancelled: 'إلغاء نقل ملكية',
  ownership_transferred: 'إتمام نقل ملكية',
  customer_created: 'إضافة مستخدم',
  customer_updated: 'تعديل بيانات مستخدم',
  customer_suspended: 'إيقاف مستخدم',
  customer_reactivated: 'تفعيل مستخدم',
  customer_download_permission_updated: 'تعديل صلاحية تحميل الكتب',
  customer_deleted: 'حذف مستخدم',
  purchase_request_approved: 'تأكيد شراء وإتاحة كتاب',
  purchase_request_rejected: 'رفض طلب شراء',
  purchase_request_deleted: 'حذف طلب شراء',
  entitlement_granted: 'إتاحة كتاب لمستخدم',
  entitlement_revoked: 'سحب صلاحية كتاب',
  entitlement_deleted: 'حذف صلاحية كتاب',
};

export const ALERT_STATUS_LABELS_AR: Record<ReleaseAlertStatus, string> = {
  draft: 'مسودة',
  scheduled: 'مجدول',
  published: 'منشور',
  expired: 'منتهي',
  archived: 'مؤرشف',
};

export function getDateKeyUTC(timestampMs: number): string {
  const d = new Date(timestampMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getDaysAgoDateKeyUTC(daysBack: number, nowMs = Date.now()): string {
  const safeDays = Math.max(0, Math.floor(daysBack));
  return getDateKeyUTC(nowMs - safeDays * 86_400_000);
}

/**
 * Computes effective runtime status for a release alert without requiring a backend cron job.
 */
export function computeEffectiveAlertStatus(
  alert: Pick<ReleaseAlertRecord, 'status' | 'publishAtMs' | 'expiresAtMs'>,
  nowMs: number = Date.now()
): ReleaseAlertStatus {
  if (alert.status === 'archived') return 'archived';
  if (alert.status === 'draft') return 'draft';
  if (alert.expiresAtMs > 0 && nowMs >= alert.expiresAtMs) return 'expired';
  if (alert.status === 'scheduled' || (alert.publishAtMs > 0 && nowMs < alert.publishAtMs)) {
    return 'scheduled';
  }
  return 'published';
}

export function isAlertVisibleToReader(
  alert: ReleaseAlertRecord,
  nowMs: number,
  dismissedIds: Set<string>
): boolean {
  if (dismissedIds.has(alert.id)) return false;
  if (alert.status !== 'published') return false;
  return computeEffectiveAlertStatus(alert, nowMs) === 'published';
}

const SENSITIVE_PATTERNS: RegExp[] = [
  /Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi,
  /AIza[0-9A-Za-z\-_]{20,}/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
  /(password|passcode|secret|private_key|privateKey|idToken|refreshToken|accessToken)\s*[:=]\s*[^\s,;]+/gi,
];

/**
 * Redacts accidental secrets, tokens, or passwords before writing audit logs.
 */
export function scrubSensitiveText(raw: string, maxLen = 500): string {
  if (typeof raw !== 'string') return '';
  let cleaned = raw;
  for (const re of SENSITIVE_PATTERNS) {
    cleaned = cleaned.replace(re, '[REDACTED]');
  }
  return cleaned
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/[<>]/g, '')
    .trim()
    .slice(0, maxLen);
}

/**
 * Generates deterministic Firestore doc ID for deduplicating refreshes and duplicate views.
 */
export function buildAnalyticsEventId(
  dateKey: string,
  eventType: AnalyticsEventType,
  bookId: string,
  visitorKey: string,
  pageNumber: number = 0
): string {
  const shortType =
    eventType === 'book_view' ? 'bv' : eventType === 'read_start' ? 'rs' : 'pv';
  if (eventType === 'page_view') {
    const safePage = Math.max(1, Math.min(2000, Math.floor(pageNumber || 1)));
    return `${dateKey}_${shortType}_${bookId}_${safePage}_${visitorKey}`;
  }
  return `${dateKey}_${shortType}_${bookId}_${visitorKey}`;
}

export interface DailyAnalyticsPoint {
  dateKey: string;
  label: string;
  bookViews: number;
  readStarts: number;
  pageViews: number;
  uniqueVisitors: number;
}

export interface TopBookAnalyticsRow {
  bookId: string;
  bookViews: number;
  readStarts: number;
  pageViews: number;
  uniqueVisitors: number;
}

export interface AggregatedAnalytics {
  totalBookViews: number;
  totalReadStarts: number;
  totalPageViews: number;
  uniqueVisitors: number;
  activeReaders: number;
  todayViews: number;
  weekViews: number;
  monthViews: number;
  dailySeries: DailyAnalyticsPoint[];
  topBooks: TopBookAnalyticsRow[];
}

export function aggregateAnalytics(
  events: AnalyticsEventRecord[],
  daysWindow: number,
  options: { bookIdFilter?: string; nowMs?: number } = {}
): AggregatedAnalytics {
  const nowMs = options.nowMs ?? Date.now();
  const safeWindow = Math.max(1, Math.min(180, Math.floor(daysWindow)));
  const startKey = getDaysAgoDateKeyUTC(safeWindow - 1, nowMs);
  const todayKey = getDateKeyUTC(nowMs);
  const weekStartKey = getDaysAgoDateKeyUTC(6, nowMs);
  const monthStartKey = getDaysAgoDateKeyUTC(29, nowMs);
  const bookFilter = options.bookIdFilter && options.bookIdFilter !== 'all' ? options.bookIdFilter : '';

  const filteredByBook = bookFilter
    ? events.filter((e) => e.bookId === bookFilter)
    : events;

  // Today / 7d / 30d quick counters (book_view + read_start represent book engagement)
  let todayViews = 0;
  let weekViews = 0;
  let monthViews = 0;
  for (const e of filteredByBook) {
    if (e.eventType === 'book_view') {
      if (e.dateKey === todayKey) todayViews += 1;
      if (e.dateKey >= weekStartKey) weekViews += 1;
      if (e.dateKey >= monthStartKey) monthViews += 1;
    }
  }

  const inWindow = filteredByBook.filter((e) => e.dateKey >= startKey && e.dateKey <= todayKey);

  let totalBookViews = 0;
  let totalReadStarts = 0;
  let totalPageViews = 0;
  const uniqueVisitorSet = new Set<string>();
  const activeReaderSet = new Set<string>();

  const dayMap = new Map<
    string,
    { bookViews: number; readStarts: number; pageViews: number; visitors: Set<string> }
  >();
  for (let i = safeWindow - 1; i >= 0; i--) {
    const dk = getDaysAgoDateKeyUTC(i, nowMs);
    dayMap.set(dk, { bookViews: 0, readStarts: 0, pageViews: 0, visitors: new Set() });
  }

  const bookMap = new Map<
    string,
    { bookViews: number; readStarts: number; pageViews: number; visitors: Set<string> }
  >();

  for (const e of inWindow) {
    if (e.visitorKey) {
      uniqueVisitorSet.add(e.visitorKey);
    }
    const dayBucket = dayMap.get(e.dateKey);
    if (dayBucket && e.visitorKey) dayBucket.visitors.add(e.visitorKey);

    let bookBucket = bookMap.get(e.bookId);
    if (!bookBucket) {
      bookBucket = { bookViews: 0, readStarts: 0, pageViews: 0, visitors: new Set() };
      bookMap.set(e.bookId, bookBucket);
    }
    if (e.visitorKey) bookBucket.visitors.add(e.visitorKey);

    if (e.eventType === 'book_view') {
      totalBookViews += 1;
      if (dayBucket) dayBucket.bookViews += 1;
      bookBucket.bookViews += 1;
    } else if (e.eventType === 'read_start') {
      totalReadStarts += 1;
      if (e.visitorKey) activeReaderSet.add(e.visitorKey);
      if (dayBucket) dayBucket.readStarts += 1;
      bookBucket.readStarts += 1;
    } else if (e.eventType === 'page_view') {
      totalPageViews += 1;
      if (e.visitorKey) activeReaderSet.add(e.visitorKey);
      if (dayBucket) dayBucket.pageViews += 1;
      bookBucket.pageViews += 1;
    }
  }

  const dailySeries: DailyAnalyticsPoint[] = Array.from(dayMap.entries()).map(([dateKey, b]) => ({
    dateKey,
    label: `${dateKey.slice(5, 7)}/${dateKey.slice(8, 10)}`,
    bookViews: b.bookViews,
    readStarts: b.readStarts,
    pageViews: b.pageViews,
    uniqueVisitors: b.visitors.size,
  }));

  const topBooks: TopBookAnalyticsRow[] = Array.from(bookMap.entries())
    .map(([bookId, b]) => ({
      bookId,
      bookViews: b.bookViews,
      readStarts: b.readStarts,
      pageViews: b.pageViews,
      uniqueVisitors: b.visitors.size,
    }))
    .sort((a, b) => b.bookViews - a.bookViews || b.readStarts - a.readStarts || b.pageViews - a.pageViews);

  return {
    totalBookViews,
    totalReadStarts,
    totalPageViews,
    uniqueVisitors: uniqueVisitorSet.size,
    activeReaders: activeReaderSet.size,
    todayViews,
    weekViews,
    monthViews,
    dailySeries,
    topBooks,
  };
}
