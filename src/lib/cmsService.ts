import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import {
  deleteObject,
  getDownloadURL,
  ref,
  uploadBytesResumable,
  type UploadTask,
} from 'firebase/storage';
import type {
  AdminRole,
  AdminRoleRecord,
  AuditLogRecord,
  BookThemeKey,
  CmsAuthorRecord,
  CmsBookPageRecord,
  CmsBookRecord,
  CmsBookStatus,
  CmsCategoryRecord,
  CmsChapterRecord,
  LibraryBookEntry,
  ReleaseSubscriptionRecord,
} from '../types';
import { convertCmsBookToLibraryEntry } from '../data/library';
import { db, handleFirestoreError, OperationType, storage } from './firebase';
import { isValidEmailAddress, sanitizeBookId, sanitizePlainText } from './sanitize';

export const BOOTSTRAPPED_SUPER_ADMIN_EMAIL = 'goblin00078@gmail.com';

export const ROLE_LABELS_AR: Record<AdminRole, string> = {
  super_admin: 'المالك / مدير أعلى',
  admin: 'مدير',
  editor: 'محرر',
  viewer: 'عارض فقط',
};

export const STATUS_LABELS_AR: Record<CmsBookStatus, string> = {
  draft: 'مسودة',
  published: 'منشور',
  'coming-soon': 'قريباً',
  archived: 'مؤرشف',
};

export interface AdminActor {
  uid: string;
  email: string;
  role: AdminRole;
}

function toMillis(val: unknown): number {
  const ts = val as Timestamp | undefined;
  if (ts && typeof ts.toMillis === 'function') return ts.toMillis();
  return Date.now();
}

function sanitizeUrl(url: string): string {
  const trimmed = (url || '').trim().slice(0, 1000);
  if (
    trimmed === '' ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('./') ||
    trimmed.startsWith('/')
  ) {
    return trimmed;
  }
  return '';
}

function sanitizeSlug(raw: string, fallback = 'book'): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return cleaned || fallback;
}

function sanitizeStoragePath(path: string): string {
  return (path || '').trim().slice(0, 400);
}

export function canEditContent(role: AdminRole | null): boolean {
  return role === 'super_admin' || role === 'admin' || role === 'editor';
}

export function canManageAdminActions(role: AdminRole | null): boolean {
  return role === 'super_admin' || role === 'admin';
}

export function canManageRoles(role: AdminRole | null): boolean {
  return role === 'super_admin';
}

/**
 * Resolves the verified caller's RBAC role without ever trusting client-stored values.
 */
export async function fetchMyAdminRole(user: User | null): Promise<AdminRole | null> {
  if (!user || !user.emailVerified) return null;
  if (user.email && user.email.toLowerCase() === BOOTSTRAPPED_SUPER_ADMIN_EMAIL) {
    return 'super_admin';
  }
  try {
    const snap = await getDoc(doc(db, 'adminRoles', user.uid));
    if (!snap.exists()) return null;
    const role = snap.data().role;
    if (role === 'super_admin' || role === 'admin' || role === 'editor' || role === 'viewer') {
      return role;
    }
    return null;
  } catch {
    return null;
  }
}

/* -------------------------------------------------------------------------- */
/*                                 Audit Logs                                 */
/* -------------------------------------------------------------------------- */

export async function writeAuditLog(
  actor: AdminActor,
  action: string,
  targetType: string,
  targetId: string,
  targetTitle: string,
  details: string = ''
): Promise<void> {
  if (!canEditContent(actor.role)) return;
  const logId = `log-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    await setDoc(doc(db, 'auditLogs', logId), {
      actorUid: actor.uid,
      actorEmail: sanitizePlainText(actor.email, 160),
      actorRole: actor.role,
      action: sanitizePlainText(action, 80) || 'action',
      targetType: sanitizePlainText(targetType, 40) || 'item',
      targetId: sanitizePlainText(targetId, 128),
      targetTitle: sanitizePlainText(targetTitle, 180),
      details: sanitizePlainText(details, 500),
      createdAt: serverTimestamp(),
    });
  } catch {
    // Do not break primary action if audit write fails
  }
}

export async function listAuditLogs(maxCount: number = 100): Promise<AuditLogRecord[]> {
  const path = 'auditLogs';
  try {
    const q = query(
      collection(db, 'auditLogs'),
      orderBy('createdAt', 'desc'),
      limit(Math.min(200, Math.max(10, maxCount)))
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        actorUid: String(data.actorUid || ''),
        actorEmail: String(data.actorEmail || ''),
        actorRole: (data.actorRole as AdminRole) || 'viewer',
        action: String(data.action || ''),
        targetType: String(data.targetType || ''),
        targetId: String(data.targetId || ''),
        targetTitle: String(data.targetTitle || ''),
        details: String(data.details || ''),
        createdAtMs: toMillis(data.createdAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

/* -------------------------------------------------------------------------- */
/*                                 RBAC Roles                                 */
/* -------------------------------------------------------------------------- */

export async function listAdminRoles(): Promise<AdminRoleRecord[]> {
  const path = 'adminRoles';
  try {
    const snap = await getDocs(query(collection(db, 'adminRoles'), limit(100)));
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          uid: String(data.uid || d.id),
          email: String(data.email || ''),
          displayName: String(data.displayName || ''),
          role: (data.role as AdminRole) || 'viewer',
          assignedBy: String(data.assignedBy || ''),
          createdAtMs: toMillis(data.createdAt),
          updatedAtMs: toMillis(data.updatedAt),
        };
      })
      .sort((a, b) => a.email.localeCompare(b.email));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveAdminRole(
  actor: AdminActor,
  payload: { uid: string; email: string; displayName: string; role: AdminRole },
  isExisting: boolean
): Promise<void> {
  const cleanUid = payload.uid.trim();
  const cleanEmail = payload.email.trim().toLowerCase();
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(cleanUid)) {
    throw new Error('معرّف المستخدم (UID) غير صالح.');
  }
  if (!isValidEmailAddress(cleanEmail)) {
    throw new Error('البريد الإلكتروني غير صالح.');
  }
  const path = `adminRoles/${cleanUid}`;
  const docRef = doc(db, 'adminRoles', cleanUid);
  try {
    if (isExisting) {
      await updateDoc(docRef, {
        email: cleanEmail,
        displayName: sanitizePlainText(payload.displayName, 100),
        role: payload.role,
        assignedBy: actor.uid,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(docRef, {
        uid: cleanUid,
        email: cleanEmail,
        displayName: sanitizePlainText(payload.displayName, 100),
        role: payload.role,
        assignedBy: actor.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await writeAuditLog(
      actor,
      isExisting ? 'role_updated' : 'role_assigned',
      'role',
      cleanUid,
      cleanEmail,
      `Role: ${payload.role}`
    );
  } catch (error) {
    handleFirestoreError(error, isExisting ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteAdminRole(actor: AdminActor, uid: string, email: string): Promise<void> {
  const path = `adminRoles/${uid}`;
  try {
    await deleteDoc(doc(db, 'adminRoles', uid));
    await writeAuditLog(actor, 'role_revoked', 'role', uid, email, 'Revoked admin access');
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/* -------------------------------------------------------------------------- */
/*                               Storage Helpers                              */
/* -------------------------------------------------------------------------- */

export interface ActiveUploadHandle {
  promise: Promise<{ downloadUrl: string; storagePath: string; sizeBytes: number }>;
  cancel: () => void;
}

export function uploadFileToStorage(
  storagePath: string,
  fileOrBlob: File | Blob,
  contentType: string,
  onProgress?: (percent: number) => void
): ActiveUploadHandle {
  const storageRef = ref(storage, storagePath);
  const task: UploadTask = uploadBytesResumable(storageRef, fileOrBlob, {
    contentType,
    cacheControl: 'public, max-age=31536000, immutable',
  });

  const promise = new Promise<{ downloadUrl: string; storagePath: string; sizeBytes: number }>(
    (resolve, reject) => {
      task.on(
        'state_changed',
        (snapshot) => {
          if (snapshot.totalBytes > 0 && onProgress) {
            onProgress(Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100));
          }
        },
        (err) => {
          reject(err);
        },
        async () => {
          try {
            const downloadUrl = await getDownloadURL(task.snapshot.ref);
            resolve({
              downloadUrl,
              storagePath,
              sizeBytes: fileOrBlob.size,
            });
          } catch (err) {
            reject(err);
          }
        }
      );
    }
  );

  return {
    promise,
    cancel: () => {
      try {
        task.cancel();
      } catch {
        // ignore cancel errors
      }
    },
  };
}

export async function safeDeleteStoragePath(storagePath: string): Promise<void> {
  const cleaned = sanitizeStoragePath(storagePath);
  if (!cleaned) return;
  try {
    await deleteObject(ref(storage, cleaned));
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code === 'storage/object-not-found') return;
    console.warn('Could not delete storage object:', cleaned, err);
  }
}

/**
 * Generates an optimized WebP thumbnail in the browser using Canvas (zero server cost).
 */
export async function generateWebpThumbnail(
  file: File,
  maxWidth: number = 360,
  quality: number = 0.82
): Promise<Blob> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('تعذر قراءة الصورة لتوليد المصغرة.'));
      el.src = objectUrl;
    });

    const scale = img.naturalWidth > maxWidth ? maxWidth / img.naturalWidth : 1;
    const targetW = Math.max(1, Math.round(img.naturalWidth * scale));
    const targetH = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('تعذر تجهيز Canvas.');
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/webp', quality)
    );
    if (blob) return blob;

    // Fallback to JPEG if WebP encoding unsupported
    const jpegBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.84)
    );
    if (!jpegBlob) throw new Error('تعذر ضغط الصورة المصغرة.');
    return jpegBlob;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/* -------------------------------------------------------------------------- */
/*                                 Books CRUD                                 */
/* -------------------------------------------------------------------------- */

function mapDocToCmsBook(id: string, data: Record<string, unknown>): CmsBookRecord {
  const themeRaw = data.themeKey;
  const themeKey: BookThemeKey =
    themeRaw === 'lapis' || themeRaw === 'cedar' ? themeRaw : 'brass';
  const statusRaw = data.status;
  const status: CmsBookStatus =
    statusRaw === 'published' ||
    statusRaw === 'coming-soon' ||
    statusRaw === 'archived'
      ? statusRaw
      : 'draft';

  return {
    id,
    slug: String(data.slug || id),
    orderNumber: String(data.orderNumber || '01'),
    sortOrder: typeof data.sortOrder === 'number' ? Math.floor(data.sortOrder) : 10,
    status,
    featuredOnHome: Boolean(data.featuredOnHome),
    offlineEnabled: data.offlineEnabled !== false,
    title: String(data.title || ''),
    subtitle: String(data.subtitle || ''),
    author: String(data.author || ''),
    publisher: String(data.publisher || ''),
    category: String(data.category || ''),
    keywords: Array.isArray(data.keywords)
      ? data.keywords.filter((k): k is string => typeof k === 'string').slice(0, 20)
      : [],
    summary: String(data.summary || ''),
    year: String(data.year || ''),
    edition: String(data.edition || ''),
    city: String(data.city || ''),
    language: String(data.language || 'ar'),
    isbn: String(data.isbn || ''),
    depositNumber: String(data.depositNumber || ''),
    totalPages: typeof data.totalPages === 'number' ? Math.floor(data.totalPages) : 0,
    printedPagesCount:
      typeof data.printedPagesCount === 'number' ? Math.floor(data.printedPagesCount) : 0,
    coverUrl: String(data.coverUrl || ''),
    coverThumbUrl: String(data.coverThumbUrl || ''),
    coverStoragePath: String(data.coverStoragePath || ''),
    coverThumbStoragePath: String(data.coverThumbStoragePath || ''),
    pdfUrl: String(data.pdfUrl || ''),
    pdfStoragePath: String(data.pdfStoragePath || ''),
    pdfFilename: String(data.pdfFilename || ''),
    wordmarkDarkUrl: String(data.wordmarkDarkUrl || ''),
    wordmarkLightUrl: String(data.wordmarkLightUrl || ''),
    themeKey,
    scheduledPublishAt: String(data.scheduledPublishAt || ''),
    createdBy: String(data.createdBy || ''),
    createdAtMs: toMillis(data.createdAt),
    updatedAtMs: toMillis(data.updatedAt),
  };
}

export async function listPublicCatalogBooks(): Promise<LibraryBookEntry[]> {
  try {
    const q = query(
      collection(db, 'books'),
      where('status', 'in', ['published', 'coming-soon']),
      limit(100)
    );
    const snap = await getDocs(q);
    if (snap.empty) return [];

    const records = snap.docs.map((d) =>
      mapDocToCmsBook(d.id, d.data() as Record<string, unknown>)
    );

    const entries = await Promise.all(
      records.map(async (rec) => {
        if (rec.status !== 'published') {
          return convertCmsBookToLibraryEntry(rec, [], []);
        }
        try {
          const [pages, chapters] = await Promise.all([
            listBookPages(rec.id),
            listBookChapters(rec.id),
          ]);
          return convertCmsBookToLibraryEntry(rec, pages, chapters);
        } catch {
          return convertCmsBookToLibraryEntry(rec, [], []);
        }
      })
    );
    return entries;
  } catch {
    return [];
  }
}

export async function listAllCatalogBooks(): Promise<CmsBookRecord[]> {
  const path = 'books';
  try {
    const snap = await getDocs(query(collection(db, 'books'), limit(200)));
    return snap.docs
      .map((d) => mapDocToCmsBook(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => a.sortOrder - b.sortOrder || b.updatedAtMs - a.updatedAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function getCatalogBook(bookId: string): Promise<CmsBookRecord | null> {
  const safeId = sanitizeBookId(bookId);
  if (!safeId) return null;
  const path = `books/${safeId}`;
  try {
    const snap = await getDoc(doc(db, 'books', safeId));
    if (!snap.exists()) return null;
    return mapDocToCmsBook(snap.id, snap.data() as Record<string, unknown>);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveCatalogBook(
  actor: AdminActor,
  book: Omit<CmsBookRecord, 'createdBy' | 'createdAtMs' | 'updatedAtMs'> & {
    createdBy?: string;
  },
  isNew: boolean
): Promise<CmsBookRecord> {
  const safeId = sanitizeBookId(book.id);
  if (!safeId) {
    throw new Error('معرّف الكتاب يجب أن يحتوي أحرفاً إنجليزية وأرقاماً وشرطة (-) فقط.');
  }
  const cleanTitle = sanitizePlainText(book.title, 180);
  const cleanAuthor = sanitizePlainText(book.author, 140);
  if (!cleanTitle) throw new Error('عنوان الكتاب مطلوب.');
  if (!cleanAuthor) throw new Error('اسم المؤلف مطلوب.');

  const cleanKeywords = book.keywords
    .map((k) => sanitizePlainText(k, 60))
    .filter(Boolean)
    .slice(0, 20);

  const payload = {
    id: safeId,
    slug: sanitizeSlug(book.slug || safeId, safeId),
    orderNumber: sanitizePlainText(book.orderNumber || '01', 12) || '01',
    sortOrder: Math.max(0, Math.min(10000, Math.floor(book.sortOrder || 0))),
    status: book.status,
    featuredOnHome: Boolean(book.featuredOnHome),
    offlineEnabled: Boolean(book.offlineEnabled),
    title: cleanTitle,
    subtitle: sanitizePlainText(book.subtitle, 240),
    author: cleanAuthor,
    publisher: sanitizePlainText(book.publisher, 140),
    category: sanitizePlainText(book.category, 120),
    keywords: cleanKeywords,
    summary: sanitizePlainText(book.summary, 2000),
    year: sanitizePlainText(book.year, 40),
    edition: sanitizePlainText(book.edition, 60),
    city: sanitizePlainText(book.city, 80),
    language: sanitizePlainText(book.language || 'ar', 32) || 'ar',
    isbn: sanitizePlainText(book.isbn, 40),
    depositNumber: sanitizePlainText(book.depositNumber, 60),
    totalPages: Math.max(0, Math.min(2000, Math.floor(book.totalPages || 0))),
    printedPagesCount: Math.max(0, Math.min(2000, Math.floor(book.printedPagesCount || 0))),
    coverUrl: sanitizeUrl(book.coverUrl),
    coverThumbUrl: sanitizeUrl(book.coverThumbUrl),
    coverStoragePath: sanitizeStoragePath(book.coverStoragePath),
    coverThumbStoragePath: sanitizeStoragePath(book.coverThumbStoragePath),
    pdfUrl: sanitizeUrl(book.pdfUrl),
    pdfStoragePath: sanitizeStoragePath(book.pdfStoragePath),
    pdfFilename: sanitizePlainText(book.pdfFilename, 180),
    wordmarkDarkUrl: sanitizeUrl(book.wordmarkDarkUrl),
    wordmarkLightUrl: sanitizeUrl(book.wordmarkLightUrl),
    themeKey: book.themeKey,
    scheduledPublishAt: sanitizePlainText(book.scheduledPublishAt, 64),
    createdBy: isNew ? actor.uid : book.createdBy || actor.uid,
    updatedAt: serverTimestamp(),
  };

  const path = `books/${safeId}`;
  const docRef = doc(db, 'books', safeId);
  try {
    if (isNew) {
      await setDoc(docRef, {
        ...payload,
        createdAt: serverTimestamp(),
      });
    } else {
      const existing = await getDoc(docRef);
      if (!existing.exists()) {
        await setDoc(docRef, {
          ...payload,
          createdBy: actor.uid,
          createdAt: serverTimestamp(),
        });
      } else {
        await updateDoc(docRef, {
          ...payload,
          createdBy: String(existing.data().createdBy || actor.uid),
        });
      }
    }
    await writeAuditLog(
      actor,
      isNew ? 'book_created' : 'book_updated',
      'book',
      safeId,
      cleanTitle,
      `Status: ${book.status}, Pages: ${payload.totalPages}`
    );
    return {
      ...payload,
      createdAtMs: Date.now(),
      updatedAtMs: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function updateCatalogBookStatus(
  actor: AdminActor,
  book: CmsBookRecord,
  newStatus: CmsBookStatus
): Promise<void> {
  const path = `books/${book.id}`;
  try {
    await updateDoc(doc(db, 'books', book.id), {
      status: newStatus,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog(
      actor,
      `book_${newStatus}`,
      'book',
      book.id,
      book.title,
      `Changed status from ${book.status} to ${newStatus}`
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCatalogBookAndFiles(
  actor: AdminActor,
  book: CmsBookRecord
): Promise<{ deletedPages: number; deletedChapters: number }> {
  const path = `books/${book.id}`;
  try {
    const [pages, chapters] = await Promise.all([
      listBookPages(book.id),
      listBookChapters(book.id),
    ]);

    // Clean Storage assets best-effort (skip empty / local paths)
    const storagePaths: string[] = [];
    if (book.coverStoragePath) storagePaths.push(book.coverStoragePath);
    if (book.coverThumbStoragePath) storagePaths.push(book.coverThumbStoragePath);
    if (book.pdfStoragePath) storagePaths.push(book.pdfStoragePath);
    for (const p of pages) {
      if (p.storagePath) storagePaths.push(p.storagePath);
      if (p.thumbStoragePath) storagePaths.push(p.thumbStoragePath);
    }
    await Promise.all(storagePaths.map((sp) => safeDeleteStoragePath(sp)));

    // Delete Firestore subcollections in chunks
    for (const p of pages) {
      await deleteDoc(doc(db, 'books', book.id, 'pages', p.id));
    }
    for (const ch of chapters) {
      await deleteDoc(doc(db, 'books', book.id, 'chapters', ch.id));
    }

    await deleteDoc(doc(db, 'books', book.id));
    await writeAuditLog(
      actor,
      'book_deleted',
      'book',
      book.id,
      book.title,
      `Deleted ${pages.length} pages, ${chapters.length} chapters, and ${storagePaths.length} storage files`
    );
    return { deletedPages: pages.length, deletedChapters: chapters.length };
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/* -------------------------------------------------------------------------- */
/*                             Book Pages (Dynamic)                           */
/* -------------------------------------------------------------------------- */

export async function listBookPages(bookId: string): Promise<CmsBookPageRecord[]> {
  const safeId = sanitizeBookId(bookId);
  if (!safeId) return [];
  const path = `books/${safeId}/pages`;
  try {
    const snap = await getDocs(query(collection(db, 'books', safeId, 'pages'), limit(2000)));
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          bookId: safeId,
          pageNumber: typeof data.pageNumber === 'number' ? Math.floor(data.pageNumber) : 1,
          imageUrl: String(data.imageUrl || ''),
          thumbUrl: String(data.thumbUrl || ''),
          storagePath: String(data.storagePath || ''),
          thumbStoragePath: String(data.thumbStoragePath || ''),
          fileName: String(data.fileName || ''),
          sizeBytes: typeof data.sizeBytes === 'number' ? Math.floor(data.sizeBytes) : 0,
          createdAtMs: toMillis(data.createdAt),
          updatedAtMs: toMillis(data.updatedAt),
        };
      })
      .sort((a, b) => a.pageNumber - b.pageNumber);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function upsertBookPage(
  actor: AdminActor,
  page: Omit<CmsBookPageRecord, 'createdAtMs' | 'updatedAtMs'>
): Promise<void> {
  const safeBookId = sanitizeBookId(page.bookId);
  if (!safeBookId) throw new Error('معرّف الكتاب غير صالح.');
  const docRef = doc(db, 'books', safeBookId, 'pages', page.id);
  const path = `books/${safeBookId}/pages/${page.id}`;
  try {
    const existing = await getDoc(docRef);
    const payload = {
      bookId: safeBookId,
      pageNumber: Math.max(1, Math.min(2000, Math.floor(page.pageNumber))),
      imageUrl: sanitizeUrl(page.imageUrl),
      thumbUrl: sanitizeUrl(page.thumbUrl),
      storagePath: sanitizeStoragePath(page.storagePath),
      thumbStoragePath: sanitizeStoragePath(page.thumbStoragePath),
      fileName: sanitizePlainText(page.fileName, 180),
      sizeBytes: Math.max(0, Math.min(52428800, Math.floor(page.sizeBytes || 0))),
      updatedAt: serverTimestamp(),
    };
    if (existing.exists()) {
      await updateDoc(docRef, payload);
    } else {
      await setDoc(docRef, {
        ...payload,
        createdAt: serverTimestamp(),
      });
    }
    if (actor.uid) {
      // Quiet write — batch uploads log once after completion
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function reorderBookPages(
  actor: AdminActor,
  bookId: string,
  orderedPages: CmsBookPageRecord[]
): Promise<void> {
  const safeBookId = sanitizeBookId(bookId);
  if (!safeBookId) return;
  const path = `books/${safeBookId}/pages`;
  try {
    const chunkSize = 400;
    for (let i = 0; i < orderedPages.length; i += chunkSize) {
      const batch = writeBatch(db);
      const slice = orderedPages.slice(i, i + chunkSize);
      slice.forEach((p, idx) => {
        const newNum = i + idx + 1;
        batch.update(doc(db, 'books', safeBookId, 'pages', p.id), {
          pageNumber: newNum,
          updatedAt: serverTimestamp(),
        });
      });
      await batch.commit();
    }
    await updateDoc(doc(db, 'books', safeBookId), {
      totalPages: orderedPages.length,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog(
      actor,
      'pages_reordered',
      'book',
      safeBookId,
      safeBookId,
      `Reordered ${orderedPages.length} pages`
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteBookPage(
  actor: AdminActor,
  bookId: string,
  page: CmsBookPageRecord
): Promise<void> {
  const safeBookId = sanitizeBookId(bookId);
  const path = `books/${safeBookId}/pages/${page.id}`;
  try {
    if (page.storagePath) await safeDeleteStoragePath(page.storagePath);
    if (page.thumbStoragePath) await safeDeleteStoragePath(page.thumbStoragePath);
    await deleteDoc(doc(db, 'books', safeBookId, 'pages', page.id));
    await writeAuditLog(
      actor,
      'page_deleted',
      'page',
      page.id,
      `صفحة ${page.pageNumber}`,
      `Book: ${safeBookId}`
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/* -------------------------------------------------------------------------- */
/*                               Chapters (TOC)                               */
/* -------------------------------------------------------------------------- */

export async function listBookChapters(bookId: string): Promise<CmsChapterRecord[]> {
  const safeId = sanitizeBookId(bookId);
  if (!safeId) return [];
  const path = `books/${safeId}/chapters`;
  try {
    const snap = await getDocs(query(collection(db, 'books', safeId, 'chapters'), limit(500)));
    return snap.docs
      .map((d) => {
        const data = d.data();
        const sectionRaw = data.section;
        const section: 'front' | 'chapter' | 'back' =
          sectionRaw === 'front' || sectionRaw === 'back' ? sectionRaw : 'chapter';
        return {
          id: d.id,
          bookId: safeId,
          title: String(data.title || ''),
          pdfPage: typeof data.pdfPage === 'number' ? Math.floor(data.pdfPage) : 1,
          printedPage: typeof data.printedPage === 'number' ? Math.floor(data.printedPage) : 0,
          section,
          orderIndex: typeof data.orderIndex === 'number' ? Math.floor(data.orderIndex) : 0,
          createdAtMs: toMillis(data.createdAt),
          updatedAtMs: toMillis(data.updatedAt),
        };
      })
      .sort((a, b) => a.orderIndex - b.orderIndex || a.pdfPage - b.pdfPage);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveBookChapter(
  actor: AdminActor,
  bookId: string,
  chapter: Omit<CmsChapterRecord, 'bookId' | 'createdAtMs' | 'updatedAtMs'>,
  isNew: boolean
): Promise<void> {
  const safeBookId = sanitizeBookId(bookId);
  if (!safeBookId) throw new Error('معرّف الكتاب غير صالح.');
  const cleanTitle = sanitizePlainText(chapter.title, 180);
  if (!cleanTitle) throw new Error('عنوان الفصل مطلوب.');
  const docRef = doc(db, 'books', safeBookId, 'chapters', chapter.id);
  const path = `books/${safeBookId}/chapters/${chapter.id}`;
  try {
    const payload = {
      bookId: safeBookId,
      title: cleanTitle,
      pdfPage: Math.max(1, Math.min(2000, Math.floor(chapter.pdfPage || 1))),
      printedPage: Math.max(0, Math.min(2000, Math.floor(chapter.printedPage || 0))),
      section: chapter.section,
      orderIndex: Math.max(0, Math.min(1000, Math.floor(chapter.orderIndex || 0))),
      updatedAt: serverTimestamp(),
    };
    if (isNew) {
      await setDoc(docRef, { ...payload, createdAt: serverTimestamp() });
    } else {
      await updateDoc(docRef, payload);
    }
    await writeAuditLog(
      actor,
      isNew ? 'chapter_created' : 'chapter_updated',
      'chapter',
      chapter.id,
      cleanTitle,
      `Book: ${safeBookId}, Page: ${payload.pdfPage}`
    );
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteBookChapter(
  actor: AdminActor,
  bookId: string,
  chapterId: string,
  chapterTitle: string
): Promise<void> {
  const safeBookId = sanitizeBookId(bookId);
  const path = `books/${safeBookId}/chapters/${chapterId}`;
  try {
    await deleteDoc(doc(db, 'books', safeBookId, 'chapters', chapterId));
    await writeAuditLog(actor, 'chapter_deleted', 'chapter', chapterId, chapterTitle, `Book: ${safeBookId}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function reorderBookChapters(
  actor: AdminActor,
  bookId: string,
  orderedChapters: CmsChapterRecord[]
): Promise<void> {
  const safeBookId = sanitizeBookId(bookId);
  const path = `books/${safeBookId}/chapters`;
  try {
    const batch = writeBatch(db);
    orderedChapters.forEach((ch, idx) => {
      batch.update(doc(db, 'books', safeBookId, 'chapters', ch.id), {
        orderIndex: idx,
        updatedAt: serverTimestamp(),
      });
    });
    await batch.commit();
    await writeAuditLog(
      actor,
      'chapters_reordered',
      'book',
      safeBookId,
      safeBookId,
      `Reordered ${orderedChapters.length} chapters`
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/* -------------------------------------------------------------------------- */
/*                            Categories & Authors                            */
/* -------------------------------------------------------------------------- */

export async function listCategories(): Promise<CmsCategoryRecord[]> {
  const path = 'categories';
  try {
    const snap = await getDocs(query(collection(db, 'categories'), limit(200)));
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          name: String(data.name || ''),
          slug: String(data.slug || d.id),
          description: String(data.description || ''),
          orderIndex: typeof data.orderIndex === 'number' ? Math.floor(data.orderIndex) : 0,
          createdAtMs: toMillis(data.createdAt),
          updatedAtMs: toMillis(data.updatedAt),
        };
      })
      .sort((a, b) => a.orderIndex - b.orderIndex || a.name.localeCompare(b.name, 'ar'));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveCategory(
  actor: AdminActor,
  cat: { id: string; name: string; slug: string; description: string; orderIndex: number },
  isNew: boolean
): Promise<void> {
  const cleanName = sanitizePlainText(cat.name, 80);
  if (!cleanName) throw new Error('اسم التصنيف مطلوب.');
  const cleanSlug = sanitizeSlug(cat.slug || cat.id, `cat-${Date.now()}`);
  const safeId = sanitizeSlug(cat.id || cleanSlug, cleanSlug);
  const path = `categories/${safeId}`;
  const docRef = doc(db, 'categories', safeId);
  try {
    const payload = {
      name: cleanName,
      slug: cleanSlug,
      description: sanitizePlainText(cat.description, 300),
      orderIndex: Math.max(0, Math.min(1000, Math.floor(cat.orderIndex || 0))),
      updatedAt: serverTimestamp(),
    };
    if (isNew) {
      await setDoc(docRef, { ...payload, createdAt: serverTimestamp() });
    } else {
      await updateDoc(docRef, payload);
    }
    await writeAuditLog(actor, isNew ? 'category_created' : 'category_updated', 'category', safeId, cleanName);
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteCategory(actor: AdminActor, id: string, name: string): Promise<void> {
  const path = `categories/${id}`;
  try {
    await deleteDoc(doc(db, 'categories', id));
    await writeAuditLog(actor, 'category_deleted', 'category', id, name);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function listAuthors(): Promise<CmsAuthorRecord[]> {
  const path = 'authors';
  try {
    const snap = await getDocs(query(collection(db, 'authors'), limit(200)));
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          name: String(data.name || ''),
          bio: String(data.bio || ''),
          photoUrl: String(data.photoUrl || ''),
          createdAtMs: toMillis(data.createdAt),
          updatedAtMs: toMillis(data.updatedAt),
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveAuthor(
  actor: AdminActor,
  author: { id: string; name: string; bio: string; photoUrl: string },
  isNew: boolean
): Promise<void> {
  const cleanName = sanitizePlainText(author.name, 140);
  if (!cleanName) throw new Error('اسم المؤلف مطلوب.');
  const safeId = sanitizeSlug(author.id, `author-${Date.now()}`);
  const path = `authors/${safeId}`;
  const docRef = doc(db, 'authors', safeId);
  try {
    const payload = {
      name: cleanName,
      bio: sanitizePlainText(author.bio, 1000),
      photoUrl: sanitizeUrl(author.photoUrl),
      updatedAt: serverTimestamp(),
    };
    if (isNew) {
      await setDoc(docRef, { ...payload, createdAt: serverTimestamp() });
    } else {
      await updateDoc(docRef, payload);
    }
    await writeAuditLog(actor, isNew ? 'author_created' : 'author_updated', 'author', safeId, cleanName);
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteAuthor(actor: AdminActor, id: string, name: string): Promise<void> {
  const path = `authors/${id}`;
  try {
    await deleteDoc(doc(db, 'authors', id));
    await writeAuditLog(actor, 'author_deleted', 'author', id, name);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/* -------------------------------------------------------------------------- */
/*                           Release Subscriptions                            */
/* -------------------------------------------------------------------------- */

export async function listReleaseSubscriptions(): Promise<ReleaseSubscriptionRecord[]> {
  const path = 'releaseSubscriptions';
  try {
    const snap = await getDocs(query(collection(db, 'releaseSubscriptions'), limit(500)));
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ownerId: String(data.ownerId || ''),
          bookId: String(data.bookId || ''),
          email: String(data.email || ''),
          createdAtMs: toMillis(data.createdAt),
        };
      })
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function adminDeleteReleaseSubscription(
  actor: AdminActor,
  sub: ReleaseSubscriptionRecord
): Promise<void> {
  const path = `releaseSubscriptions/${sub.id}`;
  try {
    await deleteDoc(doc(db, 'releaseSubscriptions', sub.id));
    await writeAuditLog(
      actor,
      'subscription_deleted',
      'subscription',
      sub.id,
      sub.email,
      `Book: ${sub.bookId}`
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
