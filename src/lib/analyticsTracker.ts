import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from './firebase';
import { sanitizeBookId } from './sanitize';
import { buildAnalyticsEventId, getDateKeyUTC } from './adminAnalytics';
import type { AnalyticsEventType } from '../types';

// Version 2: prevents old failed attempts from blocking retries.
const SESSION_SEED_KEY = 'athar_anon_session_v2';
const SENT_CACHE_KEY = 'athar_analytics_sent_v2';

// In-memory fallback when sessionStorage is unavailable.
let memorySeed = '';
const memorySent = new Set<string>();
const inFlightEvents = new Set<string>();

let cachedVisitorDay = '';
let cachedVisitorKey = '';

/**
 * Generates or retrieves an anonymous session seed.
 * This value is never sent directly to Firestore.
 */
function getSessionSeed(): string {
  try {
    const existing = window.sessionStorage.getItem(SESSION_SEED_KEY);

    if (existing && /^[a-f0-9]{16,64}$/.test(existing)) {
      return existing;
    }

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

/**
 * Creates a daily anonymous visitor key using SHA-256.
 */
async function getDailyVisitorKey(dateKey: string): Promise<string> {
  if (cachedVisitorDay === dateKey && cachedVisitorKey) {
    return cachedVisitorKey;
  }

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

/**
 * Checks whether an event was successfully sent earlier in this session.
 */
function wasEventSent(eventId: string): boolean {
  if (memorySent.has(eventId)) {
    return true;
  }

  try {
    const raw = window.sessionStorage.getItem(SENT_CACHE_KEY);

    if (!raw) {
      return false;
    }

    const arr: unknown = JSON.parse(raw);

    return Array.isArray(arr) && arr.includes(eventId);
  } catch {
    return false;
  }
}

/**
 * Marks an event as sent.
 * IMPORTANT: Call this only after Firestore confirms success.
 */
function markEventSent(eventId: string): void {
  memorySent.add(eventId);

  try {
    const raw = window.sessionStorage.getItem(SENT_CACHE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];

    const list = Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string')
      : [];

    if (!list.includes(eventId)) {
      const next = [...list.slice(-199), eventId];

      window.sessionStorage.setItem(
        SENT_CACHE_KEY,
        JSON.stringify(next)
      );
    }
  } catch {
    // The in-memory cache remains available.
  }
}

/**
 * Logs the error without exposing visitor identifiers or personal data.
 */
function reportAnalyticsError(
  error: unknown,
  eventType: AnalyticsEventType,
  bookId: string
): void {
  const firebaseError = error as {
    code?: string;
    message?: string;
  };

  console.error('[Athar Analytics] Failed to record event:', {
    eventType,
    bookId,
    errorCode: firebaseError?.code || 'unknown',
    errorMessage:
      firebaseError?.message ||
      (error instanceof Error ? error.message : String(error)),
  });
}

/**
 * Records one privacy-safe analytics event.
 */
async function recordEvent(
  eventType: AnalyticsEventType,
  bookId: string,
  pageNumber: number = 0
): Promise<void> {
  if (typeof window === 'undefined') {
    return;
  }

  const safeBookId = sanitizeBookId(bookId);

  if (!safeBookId) {
    console.warn('[Athar Analytics] Invalid book ID.');
    return;
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    console.warn('[Athar Analytics] Browser is offline. Event not sent.');
    return;
  }

  let eventId = '';

  try {
    const dateKey = getDateKeyUTC(Date.now());
    const visitorKey = await getDailyVisitorKey(dateKey);

    const safePage =
      eventType === 'page_view'
        ? Math.max(1, Math.min(2000, Math.floor(pageNumber || 1)))
        : 0;

    eventId = buildAnalyticsEventId(
      dateKey,
      eventType,
      safeBookId,
      visitorKey,
      safePage
    );

    // Do not send an event already confirmed in this session.
    if (wasEventSent(eventId)) {
      return;
    }

    // Prevent simultaneous duplicate requests.
    if (inFlightEvents.has(eventId)) {
      return;
    }

    inFlightEvents.add(eventId);

    try {
      await setDoc(doc(db, 'analyticsEvents', eventId), {
        dateKey,
        eventType,
        bookId: safeBookId,
        pageNumber: safePage,
        visitorKey,
        createdAt: serverTimestamp(),
      });

      // Only mark as sent after Firestore confirms success.
      markEventSent(eventId);

      console.info('[Athar Analytics] Event recorded successfully:', {
        eventType,
        bookId: safeBookId,
        pageNumber: safePage,
      });
    } finally {
      inFlightEvents.delete(eventId);
    }
  } catch (error) {
    if (eventId) {
      inFlightEvents.delete(eventId);
    }

    // Do not cache failed events. A later attempt can retry.
    reportAnalyticsError(error, eventType, safeBookId);
  }
}

/**
 * Records a book view.
 */
export function trackBookView(bookId: string): void {
  void recordEvent('book_view', bookId, 0);
}

/**
 * Records the beginning of reading.
 */
export function trackReadStart(bookId: string): void {
  void recordEvent('read_start', bookId, 0);
}

/**
 * Records a page view.
 */
export function trackPageView(
  bookId: string,
  pageNumber: number
): void {
  void recordEvent('page_view', bookId, pageNumber);
}