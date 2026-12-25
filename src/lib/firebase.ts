import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import {
  initializeFirestore,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  query,
  where,
  limit,
  serverTimestamp,
  type Timestamp,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type { BookmarkItem, ReaderPreferences, ThemeMode, ViewMode } from '../types';
import { TOTAL_PAGES } from '../data/bookData';

// Blueprint validation constants synced verbatim from firebase-blueprint.json
export const FIELD_LIMITS = {
  ownerId: 128,
  displayName: 100,
  label: 120,
  note: 1000,
  minPage: 1,
  maxPage: TOTAL_PAGES,
} as const;

const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;

const app = initializeApp(firebaseConfig);
export const db = initializeFirestore(
  app,
  { experimentalAutoDetectLongPolling: true },
  firebaseConfig.firestoreDatabaseId
);
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();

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
    userId?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error('حدث خطأ أثناء مزامنة بيانات القراءة.');
}

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

export async function signInWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signOutReader(): Promise<void> {
  await firebaseSignOut(auth);
}

function clampPage(page: number): number {
  const rounded = Math.round(page);
  if (!Number.isFinite(rounded)) return 1;
  return Math.max(FIELD_LIMITS.minPage, Math.min(FIELD_LIMITS.maxPage, rounded));
}

function sanitizeText(value: string, maxLen: number): string {
  return value.trim().slice(0, maxLen);
}

export function getBookmarkDocId(pageNumber: number): string {
  return `page-${String(clampPage(pageNumber)).padStart(2, '0')}`;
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
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveCloudProgress(user: User, page: number): Promise<void> {
  assertValidUid(user.uid);
  const path = `users/${user.uid}`;
  const docRef = doc(db, 'users', user.uid);
  try {
    await updateDoc(docRef, {
      currentPage: clampPage(page),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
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
