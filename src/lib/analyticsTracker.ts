import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db, isFirestoreQuotaError } from './firebase';
import { sanitizeBookId } from './sanitize';
import { buildAnalyticsEventId, getDateKeyUTC } from './adminAnalytics';
import type { AnalyticsEventType } from '../types';

const SESSION_SEED_KEY = 'athar_anon_session_v1';
const SENT_CACHE_KEY = 'athar_analytics_sent_v1';
const ANALYTICS_QUOTA_COOLDOWN_MS = 60 * 1000;

// In-memory cache as fallback when sessionStorage is blocked
let memorySeed = '';
const memorySent = new Set<string>();
let cachedVisitorDay = '';
let cachedVisitorKey = '';
let quotaCooldownUntil = 0;

function getSessionSeed(): string {
  try {
    const existing = window.sessionStorage.getItem(SESSION_SEED_KEY);
    if (existing && /^[a-f0-9]{16,64}$/.test(existing)) return existing;
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    const hex = Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    window.sessionStorage.setItem(SESSION_SEED_KEY, hex);
    return hex;
  } catch {
    if (!memorySeed) {
      const bytes = new Uint8Array(16);
      crypto.getRandomValues(bytes);
      memorySeed = Array.from(bytes)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
    return memorySeed;
  }
}

async function getDailyVisitorKey(dateKey: string): Promise<string> {
  if (cachedVisitorDay === dateKey && cachedVisitorKey) return cachedVisitorKey;
  const seed = getSessionSeed();
  const data = new TextEncoder().encode(`${dateKey}:${seed}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  const hex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 24);
  cachedVisitorDay = dateKey;
  cachedVisitorKey = hex;
  return hex;
}

function wasEventSent(eventId: string): boolean {
  if (memorySent.has(eventId)) return true;
  try {
    const raw = window.sessionStorage.getItem(SENT_CACHE_KEY);
    if (!raw) return false;
    const arr = JSON.parse(raw);
    return Array.isArray(arr) && arr.includes(eventId);
  } catch {
    return false;
  }
}

function markEventSent(eventId: string): void {
  memorySent.add(eventId);
  try {
    const raw = window.sessionStorage.getItem(SENT_CACHE_KEY);
    const arr = raw ? (JSON.parse(raw) as unknown) : [];
    const list = Array.isArray(arr) ? arr.filter((x): x is string => typeof x === 'string') : [];
    if (!list.includes(eventId)) {
      const next = [...list.slice(-199), eventId];
      window.sessionStorage.setItem(SENT_CACHE_KEY, JSON.stringify(next));
    }
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

async function recordEvent(
  eventType: AnalyticsEventType,
  bookId: string,
  pageNumber: number = 0
): Promise<void> {
  if (typeof window === 'undefined') return;
  const safeBookId = sanitizeBookId(bookId);
  if (!safeBookId) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  if (Date.now() < quotaCooldownUntil) return;

  try {
    const dateKey = getDateKeyUTC(Date.now());
    const visitorKey = await getDailyVisitorKey(dateKey);
    const safePage =
      eventType === 'page_view'
        ? Math.max(1, Math.min(2000, Math.floor(pageNumber || 1)))
        : 0;
    const eventId = buildAnalyticsEventId(dateKey, eventType, safeBookId, visitorKey, safePage);
    if (wasEventSent(eventId)) return;

    markEventSent(eventId);
    await setDoc(doc(db, 'analyticsEvents', eventId), {
      dateKey,
      eventType,
      bookId: safeBookId,
      pageNumber: safePage,
      visitorKey,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    if (isFirestoreQuotaError(err)) {
      quotaCooldownUntil = Date.now() + ANALYTICS_QUOTA_COOLDOWN_MS;
    }
    // Analytics must NEVER interrupt reading or surface errors to readers.
    // Already-exists errors on duplicate eventId are expected dedupe behavior.
  }
}

export function trackBookView(bookId: string): void {
  void recordEvent('book_view', bookId, 0);
}

export function trackReadStart(bookId: string): void {
  void recordEvent('read_start', bookId, 0);
}

export function trackPageView(bookId: string, pageNumber: number): void {
  void recordEvent('page_view', bookId, pageNumber);
}
