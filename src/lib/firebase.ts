import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  reauthenticateWithPopup,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  query,
  where,
  limit,
  serverTimestamp,
  type Firestore,
  type Timestamp,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type { BookmarkItem, ReaderPreferences, ThemeMode, ViewMode } from '../types';
import { isValidEmailAddress, sanitizeBookId, sanitizePlainText } from './sanitize';

// Blueprint validation constants synced verbatim from firebase-blueprint.json
export const FIELD_LIMITS = {
  ownerId: 128,
  displayName: 100,
  label: 120,
  note: 1000,
  minPage: 1,
  maxPage: 2000,
} as const;

const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;

export const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

// Optional Firebase App Check (lazy-loaded only once VITE_FIREBASE_APPCHECK_SITE_KEY is configured)
const appCheckSiteKey = (import.meta.env.VITE_FIREBASE_APPCHECK_SITE_KEY || '').trim();
if (typeof window !== 'undefined' && appCheckSiteKey) {
  void import('firebase/app-check')
    .then(({ initializeAppCheck, ReCaptchaV3Provider }) => {
      try {
        initializeAppCheck(app, {
          provider: new ReCaptchaV3Provider(appCheckSiteKey),
          isTokenAutoRefreshEnabled: true,
        });
      } catch {
        // Skip if already initialized in dev mode
      }
    })
    .catch(() => {
      // Optional enhancement; do not break app startup if chunk load fails
    });
}

function initDb(): Firestore {
  try {
    // Force WebChannel long-polling in browser environments so proxies/iframes
    // that buffer streaming responses don't trigger a 10s timeout into offline mode.
    const settings =
      typeof window !== 'undefined' ? { experimentalForceLongPolling: true } : {};
    return initializeFirestore(app, settings, firebaseConfig.firestoreDatabaseId);
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

export const db = initDb();
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

// In-memory cache of existing `users/{uid}/books/{bookId}` docs to avoid a redundant getDoc on every page turn
const existingBookProgressDocs = new Set<string>();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: Array<{
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }>;
  };
}

export function isFirestoreQuotaError(error: unknown): boolean {
  if (!error) return false;
  const code = String((error as { code?: unknown } | null)?.code || '').toLowerCase();
  if (code === 'resource-exhausted') return true;
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return msg.includes('quota exceeded') || msg.includes('resource-exhausted');
}

export function isFirestoreNetworkError(error: unknown): boolean {
  if (!error) return false;
  const code = String((error as { code?: unknown } | null)?.code || '').toLowerCase();
  if (
    code === 'unavailable' ||
    code === 'deadline-exceeded' ||
    code === 'network-request-failed'
  ) {
    return true;
  }
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return (
    msg.includes('the client is offline') ||
    msg.includes('failed to get document because') ||
    msg.includes('could not reach cloud firestore backend') ||
    msg.includes('failed to fetch') ||
    msg.includes('load failed') ||
    msg.includes('network error') ||
    msg.includes('err_quic') ||
    msg.includes('quic_network_idle_timeout') ||
    msg.includes('quic_packet_write_error')
  );
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  if (isFirestoreQuotaError(error)) {
    console.warn('[Firestore quota exceeded]', { operationType, path });
    throw new Error('خدمة قاعدة البيانات غير متاحة مؤقتاً بسبب بلوغ الحد اليومي المجاني.');
  }
  if (isFirestoreNetworkError(error)) {
    console.warn('[Firestore network error]', {
      operationType,
      path,
      code: (error as { code?: unknown } | null)?.code ?? 'network',
    });
    throw new Error('تعذر الاتصال بقاعدة البيانات مؤقتاً. تحقق من اتصال الإنترنت وأعد المحاولة.');
  }
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) ?? [],
    },
    operationType,
    path,
  };
  console.error('[Firestore diagnostic]', errInfo);
  throw new Error('تعذر إتمام العملية. يرجى المحاولة مرة أخرى.');
}

// Startup getDocFromServer('test/connection') is intentionally disabled to avoid
// burning an uncached server read unit on every single visit under the free quota.

export async function signInWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function reauthenticateWithGoogle(user: User): Promise<User> {
  const result = await reauthenticateWithPopup(user, googleProvider);
  await result.user.getIdToken(true);
  return result.user;
}

export async function signOutReader(): Promise<void> {
  existingBookProgressDocs.clear();
  await firebaseSignOut(auth);
}

export type FirebaseTokenErrorCode =
  | 'auth/not-signed-in'
  | 'auth/email-not-verified'
  | 'auth/token-refresh-failed';

export class FirebaseAuthTokenError extends Error {
  code: FirebaseTokenErrorCode;

  constructor(code: FirebaseTokenErrorCode, message: string) {
    super(message);
    this.name = 'FirebaseAuthTokenError';
    this.code = code;
  }
}

let authReadyPromise: Promise<User | null> | null = null;

/**
 * Waits once for Firebase Auth to finish restoring persisted browser session
 * before checking `auth.currentUser`. Never clears or mutates the session.
 */
export function waitForAuthReady(timeoutMs: number = 8000): Promise<User | null> {
  if (auth.currentUser) {
    return Promise.resolve(auth.currentUser);
  }
  if (!authReadyPromise) {
    authReadyPromise = new Promise<User | null>((resolve) => {
      let settled = false;
      const done = (u: User | null) => {
        if (settled) return;
        settled = true;
        resolve(u);
      };

      const timer =
        typeof window !== 'undefined'
          ? window.setTimeout(() => done(auth.currentUser), timeoutMs)
          : null;

      if (typeof auth.authStateReady === 'function') {
        auth
          .authStateReady()
          .then(() => {
            if (timer !== null && typeof window !== 'undefined') {
              window.clearTimeout(timer);
            }
            done(auth.currentUser);
          })
          .catch(() => {
            if (timer !== null && typeof window !== 'undefined') {
              window.clearTimeout(timer);
            }
            done(auth.currentUser);
          });
      } else {
        const unsub = auth.onAuthStateChanged(
          (u) => {
            if (timer !== null && typeof window !== 'undefined') {
              window.clearTimeout(timer);
            }
            unsub();
            done(u);
          },
          () => {
            if (timer !== null && typeof window !== 'undefined') {
              window.clearTimeout(timer);
            }
            unsub();
            done(auth.currentUser);
          }
        );
      }
    }).finally(() => {
      // Allow re-awaiting if currentUser becomes null later before signing in again
      if (!auth.currentUser) {
        authReadyPromise = null;
      }
    });
  }
  return authReadyPromise;
}

/**
 * Unified Firebase ID Token getter for all privileged Storage and Worker API calls.
 * - Waits for Auth initialization (`authStateReady` / `onAuthStateChanged`).
 * - Always asks Firebase SDK directly (no manual token variable cache).
 * - Never signs out the user automatically on failure.
 */
export async function getFreshFirebaseIdToken(options?: {
  forceRefresh?: boolean;
  required?: boolean;
}): Promise<{ token: string | null; user: User | null }> {
  const required = options?.required ?? true;
  const forceRefresh = options?.forceRefresh ?? false;

  const user = (await waitForAuthReady()) || auth.currentUser;
  if (!user) {
    if (required) {
      throw new FirebaseAuthTokenError(
        'auth/not-signed-in',
        'لا يوجد حساب Google مسجل الدخول حالياً. يرجى تسجيل الدخول أولاً.'
      );
    }
    return { token: null, user: null };
  }

  if (required && !user.emailVerified) {
    throw new FirebaseAuthTokenError(
      'auth/email-not-verified',
      'يجب أن يكون حساب Google موثّقاً بالبريد الإلكتروني قبل تنفيذ هذه العملية.'
    );
  }

  try {
    const token = await user.getIdToken(forceRefresh);
    if (!token && required) {
      throw new FirebaseAuthTokenError(
        'auth/token-refresh-failed',
        'تعذر الحصول على رمز التحقق من Firebase Auth.'
      );
    }
    return { token: token || null, user };
  } catch (err) {
    if (err instanceof FirebaseAuthTokenError) throw err;
    if (required) {
      throw new FirebaseAuthTokenError(
        'auth/token-refresh-failed',
        'تعذر تجديد رمز التحقق من Firebase Auth. تحقق من الاتصال بالإنترنت ثم أعد المحاولة.'
      );
    }
    return { token: null, user };
  }
}

function clampPage(page: number, maxPage: number = FIELD_LIMITS.maxPage): number {
  const rounded = Math.round(page);
  if (!Number.isFinite(rounded)) return 1;
  const upper = Math.max(1, Math.min(FIELD_LIMITS.maxPage, Math.floor(maxPage)));
  return Math.max(FIELD_LIMITS.minPage, Math.min(upper, rounded));
}

function sanitizeText(value: string, maxLen: number): string {
  return sanitizePlainText(value, maxLen);
}

export function getBookmarkDocId(pageNumber: number): string {
  const safe = clampPage(pageNumber);
  return `page-${safe < 100 ? String(safe).padStart(2, '0') : String(safe)}`;
}

function assertValidUid(uid: string): void {
  if (typeof uid !== 'string' || uid.length > FIELD_LIMITS.ownerId || !ID_PATTERN.test(uid)) {
    throw new Error('Invalid user identifier');
  }
}

export interface CloudReaderProfile {
  currentPage: number;
  prefs: ReaderPreferences;
  displayName: string;
}

export async function ensureAndLoadReaderProfile(
  user: User,
  fallbackPage: number,
  fallbackPrefs: ReaderPreferences
): Promise<CloudReaderProfile> {
  assertValidUid(user.uid);
  const path = `users/${user.uid}`;
  const docRef = doc(db, 'users', user.uid);
  let activeOp: OperationType = OperationType.GET;
  try {
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      const data = snap.data();
      const viewMode: ViewMode =
        data.viewMode === 'auto' || data.viewMode === 'single' || data.viewMode === 'spread'
          ? data.viewMode
          : fallbackPrefs.viewMode;
      const theme: ThemeMode =
        data.theme === 'dark' || data.theme === 'light'
          ? data.theme
          : fallbackPrefs.theme;
      const soundEnabled =
        typeof data.soundEnabled === 'boolean' ? data.soundEnabled : fallbackPrefs.soundEnabled;
      if (data.theme !== 'dark' && data.theme !== 'light') {
        activeOp = OperationType.UPDATE;
        await updateDoc(docRef, {
          viewMode,
          theme,
          soundEnabled,
          updatedAt: serverTimestamp(),
        });
      }
      return {
        currentPage: clampPage(typeof data.currentPage === 'number' ? data.currentPage : fallbackPage),
        prefs: { viewMode, theme, soundEnabled },
        displayName:
          typeof data.displayName === 'string'
            ? sanitizeText(data.displayName, FIELD_LIMITS.displayName) || 'قارئ'
            : sanitizeText(user.displayName || 'قارئ', FIELD_LIMITS.displayName) || 'قارئ',
      };
    }

    const displayName = sanitizeText(user.displayName || 'قارئ', FIELD_LIMITS.displayName) || 'قارئ';
    const initialPage = clampPage(fallbackPage);
    activeOp = OperationType.CREATE;
    await setDoc(docRef, {
      ownerId: user.uid,
      displayName,
      currentPage: initialPage,
      viewMode: fallbackPrefs.viewMode,
      theme: fallbackPrefs.theme,
      soundEnabled: fallbackPrefs.soundEnabled,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return {
      currentPage: initialPage,
      prefs: fallbackPrefs,
      displayName,
    };
  } catch (error) {
    handleFirestoreError(error, activeOp, path);
  }
}

export async function saveCloudProgress(user: User, page: number): Promise<void> {
  assertValidUid(user.uid);
  const safePage = clampPage(page);
  const path = `users/${user.uid}`;
  const docRef = doc(db, 'users', user.uid);
  try {
    await updateDoc(docRef, {
      currentPage: safePage,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    const code = (error as { code?: string } | null)?.code;
    if (code === 'not-found') {
      try {
        await setDoc(docRef, {
          ownerId: user.uid,
          displayName: sanitizeText(user.displayName || 'قارئ', FIELD_LIMITS.displayName) || 'قارئ',
          currentPage: safePage,
          viewMode: 'auto',
          theme: 'light',
          soundEnabled: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return;
      } catch (createError) {
        handleFirestoreError(createError, OperationType.CREATE, path);
      }
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveCloudPreferences(
  user: User,
  prefs: ReaderPreferences
): Promise<void> {
  assertValidUid(user.uid);
  const path = `users/${user.uid}`;
  const docRef = doc(db, 'users', user.uid);
  try {
    await updateDoc(docRef, {
      viewMode: prefs.viewMode,
      theme: prefs.theme,
      soundEnabled: prefs.soundEnabled,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    const code = (error as { code?: string } | null)?.code;
    if (code === 'not-found') {
      try {
        await setDoc(docRef, {
          ownerId: user.uid,
          displayName: sanitizeText(user.displayName || 'قارئ', FIELD_LIMITS.displayName) || 'قارئ',
          currentPage: 1,
          viewMode: prefs.viewMode,
          theme: prefs.theme,
          soundEnabled: prefs.soundEnabled,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return;
      } catch (createError) {
        handleFirestoreError(createError, OperationType.CREATE, path);
      }
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function loadCloudBookmarks(user: User): Promise<BookmarkItem[]> {
  assertValidUid(user.uid);
  const path = `users/${user.uid}/bookmarks`;
  try {
    const q = query(
      collection(db, 'users', user.uid, 'bookmarks'),
      where('ownerId', '==', user.uid),
      limit(90)
    );
    const snap = await getDocs(q);
    const items: BookmarkItem[] = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data();
      const updated = data.updatedAt as Timestamp | undefined;
      items.push({
        id: docSnap.id,
        pageNumber: clampPage(typeof data.pageNumber === 'number' ? data.pageNumber : 1),
        label: typeof data.label === 'string' ? sanitizeText(data.label, FIELD_LIMITS.label) : '',
        note: typeof data.note === 'string' ? sanitizeText(data.note, FIELD_LIMITS.note) : '',
        updatedAtMs: updated && typeof updated.toMillis === 'function' ? updated.toMillis() : Date.now(),
      });
    });
    return items.sort((a, b) => a.pageNumber - b.pageNumber);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function upsertCloudBookmark(
  user: User,
  pageNumber: number,
  label: string,
  note: string,
  isExisting: boolean
): Promise<BookmarkItem> {
  assertValidUid(user.uid);
  const safePage = clampPage(pageNumber);
  const docId = getBookmarkDocId(safePage);
  const path = `users/${user.uid}/bookmarks/${docId}`;
  const docRef = doc(db, 'users', user.uid, 'bookmarks', docId);
  const safeLabel = sanitizeText(label, FIELD_LIMITS.label) || `صفحة ${safePage}`;
  const safeNote = sanitizeText(note, FIELD_LIMITS.note);

  try {
    if (isExisting) {
      await updateDoc(docRef, {
        label: safeLabel,
        note: safeNote,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(docRef, {
        ownerId: user.uid,
        pageNumber: safePage,
        label: safeLabel,
        note: safeNote,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return {
      id: docId,
      pageNumber: safePage,
      label: safeLabel,
      note: safeNote,
      updatedAtMs: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, isExisting ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteCloudBookmark(user: User, pageNumber: number): Promise<void> {
  assertValidUid(user.uid);
  const docId = getBookmarkDocId(pageNumber);
  const path = `users/${user.uid}/bookmarks/${docId}`;
  try {
    await deleteDoc(doc(db, 'users', user.uid, 'bookmarks', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export interface CloudBookProgress {
  currentPage: number;
  completed: boolean;
  updatedAtMs: number;
}

export async function loadCloudBookProgress(
  user: User,
  bookId: string
): Promise<CloudBookProgress | null> {
  assertValidUid(user.uid);
  const safeBookId = sanitizeBookId(bookId);
  if (!safeBookId) return null;
  const cacheKey = `${user.uid}:${safeBookId}`;
  const path = `users/${user.uid}/books/${safeBookId}`;
  const docRef = doc(db, 'users', user.uid, 'books', safeBookId);
  try {
    const snap = await getDoc(docRef);
    if (!snap.exists()) return null;
    existingBookProgressDocs.add(cacheKey);
    const data = snap.data();
    const updated = data.updatedAt as Timestamp | undefined;
    return {
      currentPage: clampPage(typeof data.currentPage === 'number' ? data.currentPage : 1),
      completed: Boolean(data.completed),
      updatedAtMs: updated && typeof updated.toMillis === 'function' ? updated.toMillis() : 0,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveCloudBookProgress(
  user: User,
  bookId: string,
  pageNumber: number,
  completed: boolean
): Promise<void> {
  assertValidUid(user.uid);
  const safeBookId = sanitizeBookId(bookId);
  if (!safeBookId) return;
  const safePage = Math.max(1, Math.min(2000, Math.round(pageNumber)));
  const cacheKey = `${user.uid}:${safeBookId}`;
  const path = `users/${user.uid}/books/${safeBookId}`;
  const docRef = doc(db, 'users', user.uid, 'books', safeBookId);
  try {
    if (existingBookProgressDocs.has(cacheKey)) {
      await updateDoc(docRef, {
        currentPage: safePage,
        completed: Boolean(completed),
        updatedAt: serverTimestamp(),
      });
      return;
    }

    const existing = await getDoc(docRef);
    if (existing.exists()) {
      await updateDoc(docRef, {
        currentPage: safePage,
        completed: Boolean(completed),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(docRef, {
        ownerId: user.uid,
        bookId: safeBookId,
        currentPage: safePage,
        completed: Boolean(completed),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    existingBookProgressDocs.add(cacheKey);
  } catch (error) {
    const code = (error as { code?: string } | null)?.code;
    if (code === 'not-found') {
      existingBookProgressDocs.delete(cacheKey);
      try {
        await setDoc(docRef, {
          ownerId: user.uid,
          bookId: safeBookId,
          currentPage: safePage,
          completed: Boolean(completed),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        existingBookProgressDocs.add(cacheKey);
        return;
      } catch (createError) {
        handleFirestoreError(createError, OperationType.CREATE, path);
      }
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadCloudWishlist(user: User): Promise<string[]> {
  assertValidUid(user.uid);
  const path = `users/${user.uid}/wishlist`;
  try {
    const q = query(
      collection(db, 'users', user.uid, 'wishlist'),
      where('ownerId', '==', user.uid),
      limit(50)
    );
    const snap = await getDocs(q);
    const ids: string[] = [];
    snap.forEach((docSnap) => {
      const safe = sanitizeBookId(docSnap.id);
      if (safe) ids.push(safe);
    });
    return ids;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function toggleCloudWishlist(
  user: User,
  bookId: string,
  save: boolean
): Promise<void> {
  assertValidUid(user.uid);
  const safeBookId = sanitizeBookId(bookId);
  if (!safeBookId) return;
  const path = `users/${user.uid}/wishlist/${safeBookId}`;
  const docRef = doc(db, 'users', user.uid, 'wishlist', safeBookId);
  try {
    if (save) {
      await setDoc(docRef, {
        ownerId: user.uid,
        bookId: safeBookId,
        createdAt: serverTimestamp(),
      });
    } else {
      await deleteDoc(docRef);
    }
  } catch (error) {
    handleFirestoreError(error, save ? OperationType.CREATE : OperationType.DELETE, path);
  }
}

export function getReleaseSubscriptionDocId(bookId: string, uid: string): string {
  return `${bookId}_${uid}`;
}

export async function subscribeToReleaseAlert(user: User, bookId: string): Promise<void> {
  assertValidUid(user.uid);
  if (!user.emailVerified || !user.email) {
    throw new Error('يرجى تسجيل الدخول بحساب Google موثّق لتفعيل تنبيه البريد.');
  }
  const safeBookId = sanitizeBookId(bookId);
  const cleanEmail = user.email.trim().toLowerCase().slice(0, 160);
  if (!safeBookId || !isValidEmailAddress(cleanEmail)) {
    throw new Error('تعذر التحقق من بيانات الاشتراك.');
  }
  const subId = getReleaseSubscriptionDocId(safeBookId, user.uid);
  const path = `releaseSubscriptions/${subId}`;
  try {
    await setDoc(doc(db, 'releaseSubscriptions', subId), {
      ownerId: user.uid,
      bookId: safeBookId,
      email: cleanEmail,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function unsubscribeFromReleaseAlert(user: User, bookId: string): Promise<void> {
  assertValidUid(user.uid);
  const safeBookId = sanitizeBookId(bookId);
  if (!safeBookId) return;
  const subId = getReleaseSubscriptionDocId(safeBookId, user.uid);
  const path = `releaseSubscriptions/${subId}`;
  try {
    await deleteDoc(doc(db, 'releaseSubscriptions', subId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Deletes all user-owned Firestore documents (bookmarks, books/notes, wishlist, profile).
 */
export async function deleteAllReaderCloudData(
  user: User,
  subscribedBookIds: string[] = []
): Promise<void> {
  assertValidUid(user.uid);
  const path = `users/${user.uid}`;
  try {
    const bookmarkSnap = await getDocs(
      query(
        collection(db, 'users', user.uid, 'bookmarks'),
        where('ownerId', '==', user.uid),
        limit(200)
      )
    );
    await Promise.all(bookmarkSnap.docs.map((d) => deleteDoc(d.ref)));

    const wishlistSnap = await getDocs(
      query(
        collection(db, 'users', user.uid, 'wishlist'),
        where('ownerId', '==', user.uid),
        limit(100)
      )
    );
    await Promise.all(wishlistSnap.docs.map((d) => deleteDoc(d.ref)));

    const booksSnap = await getDocs(
      query(
        collection(db, 'users', user.uid, 'books'),
        where('ownerId', '==', user.uid),
        limit(100)
      )
    );
    for (const bookDoc of booksSnap.docs) {
      const notesSnap = await getDocs(
        query(
          collection(db, 'users', user.uid, 'books', bookDoc.id, 'notes'),
          where('ownerId', '==', user.uid),
          where('bookId', '==', bookDoc.id),
          limit(200)
        )
      );
      await Promise.all(notesSnap.docs.map((n) => deleteDoc(n.ref)));
      await deleteDoc(bookDoc.ref);
    }

    for (const rawBookId of subscribedBookIds) {
      const safeBookId = sanitizeBookId(rawBookId);
      if (!safeBookId) continue;
      try {
        await deleteDoc(
          doc(db, 'releaseSubscriptions', getReleaseSubscriptionDocId(safeBookId, user.uid))
        );
      } catch {
        // Ignore if subscription document does not exist
      }
    }

    await deleteDoc(doc(db, 'users', user.uid));
    existingBookProgressDocs.clear();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

