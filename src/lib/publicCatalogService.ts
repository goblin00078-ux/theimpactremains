import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  Timestamp,
  where,
} from 'firebase/firestore';
import {
  extractSupabaseStoragePathFromUrl,
  isSafeStoragePath,
  resolveCanonicalStoragePath,
} from './storagePaths';
import type {
  BookThemeKey,
  CmsAuthorRecord,
  CmsBookPageRecord,
  CmsBookRecord,
  CmsBookStatus,
  CmsChapterRecord,
  LibraryBookEntry,
  LibraryDisplayConfig,
  ReleaseAlertRecord,
  ReleaseAlertStatus,
} from '../types';
import { convertCmsBookToLibraryEntry } from '../data/library';
import { normalizeHexColor } from './colorPalette';
import { db, isFirestoreQuotaError } from './firebase';
import { sanitizeBookId } from './sanitize';

/* -------------------------------------------------------------------------- */
/*          Lean Public Storefront Service (Read-Only, Zero Admin Code)       */
/*                                                                            */
/*  Separated from `cmsService.ts` so first-time library visitors do not      */
/*  download admin CRUD, diagnostics, audit logging, or upload code.          */
/*  Lazy-loads `supabaseStorage.ts` only when private paths need signing.     */
/*                                                                            */
/*  SECURITY: Public-only cache. NEVER caches pdfUrl, pdfStoragePath,         */
/*  pages, tableOfContents, permissions, roles, purchases, entitlements,      */
/*  or customer records in localStorage.                                      */
/* -------------------------------------------------------------------------- */

export const DEFAULT_FEATURED_LIMIT = 3;
export const DEFAULT_SHELVES_PER_PAGE = 6;

const DEFAULT_DISPLAY_CONFIG: LibraryDisplayConfig = {
  featuredLimit: DEFAULT_FEATURED_LIMIT,
  shelvesPerPage: DEFAULT_SHELVES_PER_PAGE,
  showShelfPagination: true,
  updatedBy: '',
  updatedAtMs: 0,
};

const PUBLIC_CACHE_TTL_MS = 15 * 60 * 1000;
const PUBLIC_QUOTA_COOLDOWN_MS = 60 * 1000;

const DISPLAY_CONFIG_STORAGE_KEY = 'athar_library_display_config_v1';
const PUBLIC_CATALOG_STORAGE_KEY = 'athar_library_public_catalog_v1';
const PUBLIC_RELEASE_ALERTS_STORAGE_KEY = 'athar_library_release_alerts_v1';
// Supabase signed read URLs expire at 5 min; only reuse cached signed cover URLs within 4 min.
const PUBLIC_CATALOG_SIGNED_URL_TTL_MS = 4 * 60 * 1000;
const PUBLIC_CATALOG_META_TTL_MS = 24 * 60 * 60 * 1000;
const PUBLIC_ALERTS_SNAPSHOT_TTL_MS = 15 * 60 * 1000;

interface PublicCacheEntry<T> {
  value: T;
  expiresAt: number;
}

interface StoredCatalogSnapshot {
  savedAt: number;
  metaExpiresAt: number;
  signedUrlsExpiresAt: number;
  entries: LibraryBookEntry[];
}

interface StoredAlertsSnapshot {
  expiresAt: number;
  alerts: ReleaseAlertRecord[];
}

function safeLocalStorageGet(key: string): string | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeLocalStorageSet(key: string, value: string): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota or private-mode failures.
  }
}

function safeLocalStorageRemove(key: string): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.removeItem(key);
  } catch {
    // Ignore storage access failures.
  }
}

function isLikelyEphemeralSignedUrl(url: string): boolean {
  const lower = (url || '').trim().toLowerCase();
  if (!lower) return false;
  return (
    lower.includes('/storage/v1/object/sign/') ||
    lower.includes('token=') ||
    lower.includes('x-amz-signature=')
  );
}

function normalizeDisplayConfig(raw: Partial<LibraryDisplayConfig>): LibraryDisplayConfig {
  const rawLimit =
    typeof raw.featuredLimit === 'number' && Number.isFinite(raw.featuredLimit)
      ? Math.round(raw.featuredLimit)
      : DEFAULT_FEATURED_LIMIT;
  const rawShelves =
    typeof raw.shelvesPerPage === 'number' && Number.isFinite(raw.shelvesPerPage)
      ? Math.round(raw.shelvesPerPage)
      : DEFAULT_SHELVES_PER_PAGE;
  return {
    featuredLimit: Math.max(1, Math.min(5, rawLimit)),
    shelvesPerPage: Math.max(1, Math.min(7, rawShelves)),
    showShelfPagination: raw.showShelfPagination !== false,
    updatedBy: '',
    updatedAtMs: typeof raw.updatedAtMs === 'number' && Number.isFinite(raw.updatedAtMs)
      ? raw.updatedAtMs
      : 0,
  };
}

export function readCachedPublicDisplayConfig(): LibraryDisplayConfig | null {
  const raw = safeLocalStorageGet(DISPLAY_CONFIG_STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<LibraryDisplayConfig>;
    if (!parsed || typeof parsed !== 'object') return null;
    if (
      typeof parsed.featuredLimit !== 'number' &&
      typeof parsed.shelvesPerPage !== 'number' &&
      typeof parsed.showShelfPagination !== 'boolean'
    ) {
      return null;
    }
    return normalizeDisplayConfig(parsed);
  } catch {
    safeLocalStorageRemove(DISPLAY_CONFIG_STORAGE_KEY);
    return null;
  }
}

export function persistPublicDisplayConfig(cfg: Partial<LibraryDisplayConfig>): void {
  const normalized = normalizeDisplayConfig(cfg);
  safeLocalStorageSet(DISPLAY_CONFIG_STORAGE_KEY, JSON.stringify(normalized));
}

export function clearCachedPublicDisplayConfig(): void {
  safeLocalStorageRemove(DISPLAY_CONFIG_STORAGE_KEY);
}

function sanitizeBookEntryForPublicSnapshot(entry: LibraryBookEntry): LibraryBookEntry {
  return {
    ...entry,
    pdfDownloadUrl: '',
    pdfStoragePath: '',
    isbnBarcodeUrl: '',
    tableOfContents: [],
    getPageImageUrl: undefined,
    getPageThumbUrl: undefined,
    getPrintedPageLabel: undefined,
    getChapterForPage: undefined,
    estimateRemainingReadingMinutes: undefined,
  };
}

export function readCachedPublicCatalogSnapshot(): LibraryBookEntry[] | null {
  const raw = safeLocalStorageGet(PUBLIC_CATALOG_STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredCatalogSnapshot>;
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.entries)) {
      return null;
    }
    const now = Date.now();
    if (typeof parsed.metaExpiresAt !== 'number' || now >= parsed.metaExpiresAt) {
      safeLocalStorageRemove(PUBLIC_CATALOG_STORAGE_KEY);
      return null;
    }
    const canKeepSignedUrls =
      typeof parsed.signedUrlsExpiresAt === 'number' && now < parsed.signedUrlsExpiresAt;

    const validEntries: LibraryBookEntry[] = [];
    for (const item of parsed.entries) {
      if (!item || typeof item !== 'object' || typeof item.id !== 'string' || !item.id.trim()) {
        continue;
      }
      const clean = sanitizeBookEntryForPublicSnapshot(item);
      if (!canKeepSignedUrls) {
        if (clean.coverThumbUrl && isLikelyEphemeralSignedUrl(clean.coverThumbUrl)) {
          clean.coverThumbUrl = '';
        }
        if (clean.wordmarkDarkUrl && isLikelyEphemeralSignedUrl(clean.wordmarkDarkUrl)) {
          clean.wordmarkDarkUrl = '';
        }
        if (clean.wordmarkLightUrl && isLikelyEphemeralSignedUrl(clean.wordmarkLightUrl)) {
          clean.wordmarkLightUrl = '';
        }
      }
      validEntries.push(clean);
    }
    return validEntries;
  } catch {
    safeLocalStorageRemove(PUBLIC_CATALOG_STORAGE_KEY);
    return null;
  }
}

export function persistPublicCatalogSnapshot(entries: LibraryBookEntry[]): void {
  const now = Date.now();
  const payload: StoredCatalogSnapshot = {
    savedAt: now,
    metaExpiresAt: now + PUBLIC_CATALOG_META_TTL_MS,
    signedUrlsExpiresAt: now + PUBLIC_CATALOG_SIGNED_URL_TTL_MS,
    entries: entries.map(sanitizeBookEntryForPublicSnapshot),
  };
  safeLocalStorageSet(PUBLIC_CATALOG_STORAGE_KEY, JSON.stringify(payload));
}

export function clearCachedPublicCatalogSnapshot(): void {
  safeLocalStorageRemove(PUBLIC_CATALOG_STORAGE_KEY);
}

export function readCachedPublicReleaseAlerts(): ReleaseAlertRecord[] | null {
  const raw = safeLocalStorageGet(PUBLIC_RELEASE_ALERTS_STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredAlertsSnapshot>;
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.alerts)) {
      return null;
    }
    const now = Date.now();
    if (typeof parsed.expiresAt !== 'number' || now >= parsed.expiresAt) {
      safeLocalStorageRemove(PUBLIC_RELEASE_ALERTS_STORAGE_KEY);
      return null;
    }
    return parsed.alerts.filter(
      (a) =>
        a &&
        typeof a === 'object' &&
        typeof a.id === 'string' &&
        a.status === 'published' &&
        typeof a.publishAtMs === 'number' &&
        typeof a.expiresAtMs === 'number' &&
        a.publishAtMs <= now &&
        now < a.expiresAtMs
    );
  } catch {
    safeLocalStorageRemove(PUBLIC_RELEASE_ALERTS_STORAGE_KEY);
    return null;
  }
}

export function persistPublicReleaseAlerts(alerts: ReleaseAlertRecord[]): void {
  const payload: StoredAlertsSnapshot = {
    expiresAt: Date.now() + PUBLIC_ALERTS_SNAPSHOT_TTL_MS,
    alerts: alerts.map((a) => ({
      id: a.id,
      title: a.title,
      message: a.message,
      bookId: a.bookId,
      status: a.status,
      publishAtMs: a.publishAtMs,
      expiresAtMs: a.expiresAtMs,
      createdBy: '',
      createdAtMs: a.createdAtMs,
      updatedAtMs: a.updatedAtMs,
    })),
  };
  safeLocalStorageSet(PUBLIC_RELEASE_ALERTS_STORAGE_KEY, JSON.stringify(payload));
}

export function clearCachedPublicReleaseAlerts(): void {
  safeLocalStorageRemove(PUBLIC_RELEASE_ALERTS_STORAGE_KEY);
}

let publicQuotaCooldownUntil = 0;

function isPublicQuotaCooldownActive(): boolean {
  return Date.now() < publicQuotaCooldownUntil;
}

function recordPublicQuotaError(): void {
  publicQuotaCooldownUntil = Date.now() + PUBLIC_QUOTA_COOLDOWN_MS;
}

let publicDisplayConfigCache: PublicCacheEntry<LibraryDisplayConfig> | null = null;
let inFlightDisplayConfig: Promise<LibraryDisplayConfig> | null = null;

let publicAuthorsCache: PublicCacheEntry<CmsAuthorRecord[]> | null = null;
let inFlightAuthors: Promise<CmsAuthorRecord[]> | null = null;

let publicReleaseAlertsCache: PublicCacheEntry<ReleaseAlertRecord[]> | null = null;
let inFlightReleaseAlerts: Promise<ReleaseAlertRecord[]> | null = null;

let publicCatalogCache: PublicCacheEntry<LibraryBookEntry[]> | null = null;
let inFlightPublicCatalog: Promise<LibraryBookEntry[]> | null = null;

const publicBookRecordsCache = new Map<string, PublicCacheEntry<CmsBookRecord>>();
const publicBookContentCache = new Map<string, PublicCacheEntry<LibraryBookEntry>>();
const publicMissingBookIdsCache = new Map<string, number>();
const inFlightBookContent = new Map<string, Promise<LibraryBookEntry | null>>();

const publicBookPagesCache = new Map<string, PublicCacheEntry<CmsBookPageRecord[]>>();
const inFlightBookPages = new Map<string, Promise<CmsBookPageRecord[]>>();

const publicBookChaptersCache = new Map<string, PublicCacheEntry<CmsChapterRecord[]>>();
const inFlightBookChapters = new Map<string, Promise<CmsChapterRecord[]>>();

export function invalidatePublicDisplayConfigCache(): void {
  publicDisplayConfigCache = null;
  clearCachedPublicDisplayConfig();
}

export function invalidatePublicAuthorsCache(): void {
  publicAuthorsCache = null;
}

export function invalidatePublicReleaseAlertsCache(): void {
  publicReleaseAlertsCache = null;
  clearCachedPublicReleaseAlerts();
}

export function invalidatePublicCatalogCache(bookId?: string): void {
  publicCatalogCache = null;
  clearCachedPublicCatalogSnapshot();
  if (bookId) {
    publicBookRecordsCache.delete(bookId);
    publicBookContentCache.delete(bookId);
    publicMissingBookIdsCache.delete(bookId);
    publicBookPagesCache.delete(bookId);
    publicBookChaptersCache.delete(bookId);
  } else {
    publicBookRecordsCache.clear();
    publicBookContentCache.clear();
    publicMissingBookIdsCache.clear();
    publicBookPagesCache.clear();
    publicBookChaptersCache.clear();
  }
}

export function invalidateAllPublicCaches(): void {
  invalidatePublicCatalogCache();
  invalidatePublicDisplayConfigCache();
  invalidatePublicAuthorsCache();
  invalidatePublicReleaseAlertsCache();
}

export function buildPurchaseKey(bookId: string, userId: string): string {
  const safeBook = sanitizeBookId(bookId);
  const safeUser = String(userId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeBook || !safeUser) return '';
  return `${safeBook}__${safeUser}`;
}

function toMillis(val: unknown): number {
  const ts = val as Timestamp | undefined;
  if (ts && typeof ts.toMillis === 'function') return ts.toMillis();
  return Date.now();
}

async function lazySignSupabaseReadUrls(paths: string[]): Promise<Map<string, string>> {
  if (paths.length === 0) return new Map();
  const { signSupabaseReadUrls } = await import('./supabaseStorage');
  return signSupabaseReadUrls(paths);
}

async function hydrateBookSignedUrls(
  records: CmsBookRecord[],
  options?: { includePdf?: boolean }
): Promise<CmsBookRecord[]> {
  if (records.length === 0) return records;
  const includePdf = options?.includePdf ?? true;
  const paths: string[] = [];
  for (const r of records) {
    const coverPath =
      resolveCanonicalStoragePath(r.coverStoragePath) ||
      extractSupabaseStoragePathFromUrl(r.coverUrl);
    const thumbPath =
      resolveCanonicalStoragePath(r.coverThumbStoragePath) ||
      extractSupabaseStoragePathFromUrl(r.coverThumbUrl);
    const pdfPath = includePdf
      ? resolveCanonicalStoragePath(r.pdfStoragePath) ||
        extractSupabaseStoragePathFromUrl(r.pdfUrl)
      : '';
    const barcodePath =
      resolveCanonicalStoragePath(r.isbnBarcodeStoragePath || '') ||
      extractSupabaseStoragePathFromUrl(r.isbnBarcodeUrl || '');
    if (coverPath) paths.push(coverPath);
    if (thumbPath) paths.push(thumbPath);
    if (pdfPath) paths.push(pdfPath);
    if (barcodePath) paths.push(barcodePath);
  }
  if (paths.length === 0) {
    return records.map((record) => ({
      ...record,
      pdfUrl: includePdf && !record.isPaid ? record.pdfUrl : '',
    }));
  }
  const signedMap = await lazySignSupabaseReadUrls(paths);

  return records.map((r) => {
    const coverPath =
      resolveCanonicalStoragePath(r.coverStoragePath) ||
      extractSupabaseStoragePathFromUrl(r.coverUrl);
    const thumbPath =
      resolveCanonicalStoragePath(r.coverThumbStoragePath) ||
      extractSupabaseStoragePathFromUrl(r.coverThumbUrl);
    const pdfPath = includePdf
      ? resolveCanonicalStoragePath(r.pdfStoragePath) ||
        extractSupabaseStoragePathFromUrl(r.pdfUrl)
      : '';
    const barcodePath =
      resolveCanonicalStoragePath(r.isbnBarcodeStoragePath || '') ||
      extractSupabaseStoragePathFromUrl(r.isbnBarcodeUrl || '');
    return {
      ...r,
      coverUrl: (coverPath && signedMap.get(coverPath)) || r.coverUrl,
      coverThumbUrl: (thumbPath && signedMap.get(thumbPath)) || r.coverThumbUrl,
      pdfUrl: includePdf
        ? pdfPath
          ? signedMap.get(pdfPath) || ''
          : r.isPaid
            ? ''
            : r.pdfUrl
        : '',
      isbnBarcodeUrl: (barcodePath && signedMap.get(barcodePath)) || r.isbnBarcodeUrl,
    };
  });
}

async function hydratePagesSignedUrls(
  pages: CmsBookPageRecord[],
  options?: { isPaid?: boolean }
): Promise<CmsBookPageRecord[]> {
  if (pages.length === 0) return pages;
  const isPaidBook = Boolean(options?.isPaid);
  const paths: string[] = [];
  for (const p of pages) {
    const imgPath =
      resolveCanonicalStoragePath(p.storagePath) ||
      extractSupabaseStoragePathFromUrl(p.imageUrl);
    const thumbPath =
      resolveCanonicalStoragePath(p.thumbStoragePath) ||
      extractSupabaseStoragePathFromUrl(p.thumbUrl);
    if (imgPath) paths.push(imgPath);
    if (thumbPath) paths.push(thumbPath);
  }
  if (paths.length === 0) {
    if (isPaidBook) {
      return pages.map((p) => ({ ...p, imageUrl: '', thumbUrl: '' }));
    }
    return pages;
  }
  const signedMap = await lazySignSupabaseReadUrls(paths);

  return pages.map((p) => {
    const imgPath =
      resolveCanonicalStoragePath(p.storagePath) ||
      extractSupabaseStoragePathFromUrl(p.imageUrl);
    const thumbPath =
      resolveCanonicalStoragePath(p.thumbStoragePath) ||
      extractSupabaseStoragePathFromUrl(p.thumbUrl);
    return {
      ...p,
      imageUrl: imgPath ? signedMap.get(imgPath) || '' : isPaidBook ? '' : p.imageUrl,
      thumbUrl: thumbPath ? signedMap.get(thumbPath) || '' : isPaidBook ? '' : p.thumbUrl,
    };
  });
}

async function hydrateAuthorsSignedUrls(
  authors: CmsAuthorRecord[]
): Promise<CmsAuthorRecord[]> {
  if (authors.length === 0) return authors;
  const paths: string[] = [];
  for (const a of authors) {
    const photoPath =
      extractSupabaseStoragePathFromUrl(a.photoUrl) ||
      (isSafeStoragePath(a.photoUrl) ? a.photoUrl.trim() : '');
    if (photoPath) paths.push(photoPath);
  }
  if (paths.length === 0) return authors;
  const signedMap = await lazySignSupabaseReadUrls(paths);
  if (signedMap.size === 0) return authors;

  return authors.map((a) => {
    const photoPath =
      extractSupabaseStoragePathFromUrl(a.photoUrl) ||
      (isSafeStoragePath(a.photoUrl) ? a.photoUrl.trim() : '');
    return {
      ...a,
      photoUrl: (photoPath && signedMap.get(photoPath)) || a.photoUrl,
    };
  });
}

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
    showPdfDownload: data.showPdfDownload !== false,
    showShareQr: data.showShareQr !== false,
    isPaid: Boolean(data.isPaid),
    price:
      typeof data.price === 'number' && Number.isFinite(data.price)
        ? Math.max(0, Math.min(100000, Math.round(data.price * 100) / 100))
        : 0,
    currency: String(data.currency || 'SAR').trim().toUpperCase().slice(0, 12) || 'SAR',
    whatsappNumber: (() => {
      const digits = String(data.whatsappNumber || '').replace(/\D/g, '');
      return digits.length >= 8 && digits.length <= 15 ? digits : '';
    })(),
    badgeNewEnabled: Boolean(data.badgeNewEnabled),
    badgeNewUntilMs:
      typeof data.badgeNewUntilMs === 'number' &&
      Number.isFinite(data.badgeNewUntilMs) &&
      data.badgeNewUntilMs > 0
        ? Math.floor(data.badgeNewUntilMs)
        : 0,
    promoEnabled: Boolean(data.promoEnabled),
    promoLabel: String(data.promoLabel || '').slice(0, 40),
    promoPrice:
      typeof data.promoPrice === 'number' && Number.isFinite(data.promoPrice)
        ? Math.max(0, Math.min(100000, Math.round(data.promoPrice * 100) / 100))
        : 0,
    promoStartsAtMs:
      typeof data.promoStartsAtMs === 'number' &&
      Number.isFinite(data.promoStartsAtMs) &&
      data.promoStartsAtMs > 0
        ? Math.floor(data.promoStartsAtMs)
        : 0,
    promoEndsAtMs:
      typeof data.promoEndsAtMs === 'number' &&
      Number.isFinite(data.promoEndsAtMs) &&
      data.promoEndsAtMs > 0
        ? Math.floor(data.promoEndsAtMs)
        : 0,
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
    isbnBarcodeUrl: String(data.isbnBarcodeUrl || ''),
    isbnBarcodeStoragePath: String(data.isbnBarcodeStoragePath || ''),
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
    customColor: normalizeHexColor(typeof data.customColor === 'string' ? data.customColor : ''),
    scheduledPublishAt: String(data.scheduledPublishAt || ''),
    createdBy: String(data.createdBy || ''),
    createdAtMs: toMillis(data.createdAt),
    updatedAtMs: toMillis(data.updatedAt),
  };
}

export async function getLibraryDisplayConfig(options?: {
  useCache?: boolean;
}): Promise<LibraryDisplayConfig> {
  const useCache = options?.useCache ?? true;
  if (useCache) {
    if (publicDisplayConfigCache && Date.now() < publicDisplayConfigCache.expiresAt) {
      return publicDisplayConfigCache.value;
    }
    if (isPublicQuotaCooldownActive()) {
      return publicDisplayConfigCache?.value ?? DEFAULT_DISPLAY_CONFIG;
    }
    if (inFlightDisplayConfig) {
      return inFlightDisplayConfig;
    }
  }

  const run = (async (): Promise<LibraryDisplayConfig> => {
    try {
      const snap = await getDoc(doc(db, 'systemConfig', 'display'));
      if (!snap.exists()) {
        const value = { ...DEFAULT_DISPLAY_CONFIG };
        publicDisplayConfigCache = { value, expiresAt: Date.now() + PUBLIC_CACHE_TTL_MS };
        persistPublicDisplayConfig(value);
        return value;
      }
      const data = snap.data();
      const rawLimit =
        typeof data.featuredLimit === 'number'
          ? Math.round(data.featuredLimit)
          : DEFAULT_FEATURED_LIMIT;
      const rawShelves =
        typeof data.shelvesPerPage === 'number'
          ? Math.round(data.shelvesPerPage)
          : DEFAULT_SHELVES_PER_PAGE;

      const value: LibraryDisplayConfig = {
        featuredLimit: Math.max(1, Math.min(5, rawLimit)),
        shelvesPerPage: Math.max(1, Math.min(7, rawShelves)),
        showShelfPagination: data.showShelfPagination !== false,
        updatedBy: String(data.updatedBy || ''),
        updatedAtMs: toMillis(data.updatedAt),
      };
      publicDisplayConfigCache = { value, expiresAt: Date.now() + PUBLIC_CACHE_TTL_MS };
      persistPublicDisplayConfig(value);
      return value;
    } catch (error) {
      if (isFirestoreQuotaError(error)) {
        recordPublicQuotaError();
      }
      return publicDisplayConfigCache?.value ?? { ...DEFAULT_DISPLAY_CONFIG };
    }
  })().finally(() => {
    if (useCache) {
      inFlightDisplayConfig = null;
    }
  });

  if (useCache) {
    inFlightDisplayConfig = run;
  }
  return run;
}

export async function listPublicCatalogBooks(options?: {
  useCache?: boolean;
}): Promise<LibraryBookEntry[]> {
  const useCache = options?.useCache ?? true;
  if (useCache) {
    if (publicCatalogCache && Date.now() < publicCatalogCache.expiresAt) {
      return publicCatalogCache.value;
    }
    if (isPublicQuotaCooldownActive()) {
      return publicCatalogCache?.value ?? [];
    }
    if (inFlightPublicCatalog) {
      return inFlightPublicCatalog;
    }
  }

  const run = (async (): Promise<LibraryBookEntry[]> => {
    try {
      const q = query(
        collection(db, 'books'),
        where('status', 'in', ['published', 'coming-soon']),
        limit(100)
      );
      const snap = await getDocs(q);
      if (snap.empty) {
        publicCatalogCache = { value: [], expiresAt: Date.now() + PUBLIC_CACHE_TTL_MS };
        persistPublicCatalogSnapshot([]);
        return [];
      }

      const rawRecords = snap.docs.map((d) =>
        mapDocToCmsBook(d.id, d.data() as Record<string, unknown>)
      );
      const records = await hydrateBookSignedUrls(rawRecords, { includePdf: false });
      const expiresAt = Date.now() + PUBLIC_CACHE_TTL_MS;
      for (const rec of records) {
        if (!rec.isPaid) {
          publicBookRecordsCache.set(rec.id, { value: rec, expiresAt });
        }
      }

      const entries = records.map((rec) => convertCmsBookToLibraryEntry(rec, [], []));
      publicCatalogCache = { value: entries, expiresAt };
      persistPublicCatalogSnapshot(entries);
      return entries;
    } catch (error) {
      if (isFirestoreQuotaError(error)) {
        recordPublicQuotaError();
        console.warn('[PublicCatalog] Quota exceeded while loading catalog metadata.');
      }
      return publicCatalogCache?.value ?? [];
    }
  })().finally(() => {
    if (useCache) {
      inFlightPublicCatalog = null;
    }
  });

  if (useCache) {
    inFlightPublicCatalog = run;
  }
  return run;
}

async function listPublicBookPages(
  bookId: string,
  options?: { useCache?: boolean; isPaid?: boolean }
): Promise<CmsBookPageRecord[]> {
  const safeId = sanitizeBookId(bookId);
  if (!safeId) return [];
  const useCache = options?.useCache ?? false;
  if (useCache) {
    const cached = publicBookPagesCache.get(safeId);
    if (cached && Date.now() < cached.expiresAt) {
      return cached.value;
    }
    const existing = inFlightBookPages.get(safeId);
    if (existing) {
      return existing;
    }
  }
  const run = (async (): Promise<CmsBookPageRecord[]> => {
    try {
      const snap = await getDocs(query(collection(db, 'books', safeId, 'pages'), limit(2000)));
      const sorted = snap.docs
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
      const hydrated = await hydratePagesSignedUrls(sorted, { isPaid: options?.isPaid });
      if (useCache) {
        publicBookPagesCache.set(safeId, {
          value: hydrated,
          expiresAt: Date.now() + PUBLIC_CACHE_TTL_MS,
        });
      }
      return hydrated;
    } catch (error) {
      if (isFirestoreQuotaError(error)) {
        recordPublicQuotaError();
      }
      throw error;
    }
  })().finally(() => {
    if (useCache) {
      inFlightBookPages.delete(safeId);
    }
  });

  if (useCache) {
    inFlightBookPages.set(safeId, run);
  }
  return run;
}

export async function listPublicBookChapters(
  bookId: string,
  options?: { useCache?: boolean }
): Promise<CmsChapterRecord[]> {
  const safeId = sanitizeBookId(bookId);
  if (!safeId) return [];
  const useCache = options?.useCache ?? false;
  if (useCache) {
    const cached = publicBookChaptersCache.get(safeId);
    if (cached && Date.now() < cached.expiresAt) {
      return cached.value;
    }
    const existing = inFlightBookChapters.get(safeId);
    if (existing) {
      return existing;
    }
  }
  const run = (async (): Promise<CmsChapterRecord[]> => {
    try {
      const snap = await getDocs(query(collection(db, 'books', safeId, 'chapters'), limit(500)));
      const sorted = snap.docs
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
      if (useCache) {
        publicBookChaptersCache.set(safeId, {
          value: sorted,
          expiresAt: Date.now() + PUBLIC_CACHE_TTL_MS,
        });
      }
      return sorted;
    } catch (error) {
      if (isFirestoreQuotaError(error)) {
        recordPublicQuotaError();
      }
      throw error;
    }
  })().finally(() => {
    if (useCache) {
      inFlightBookChapters.delete(safeId);
    }
  });

  if (useCache) {
    inFlightBookChapters.set(safeId, run);
  }
  return run;
}

export async function loadPublicBookContent(
  bookId: string,
  options?: { useCache?: boolean }
): Promise<LibraryBookEntry | null> {
  const safeId = sanitizeBookId(bookId);
  if (!safeId) return null;
  const useCache = options?.useCache ?? true;

  if (useCache) {
    const missingUntil = publicMissingBookIdsCache.get(safeId);
    if (missingUntil && Date.now() < missingUntil) {
      return null;
    }
    const cached = publicBookContentCache.get(safeId);
    if (cached && Date.now() < cached.expiresAt) {
      return cached.value;
    }
    if (isPublicQuotaCooldownActive()) {
      return cached?.value ?? null;
    }
    const existing = inFlightBookContent.get(safeId);
    if (existing) {
      return existing;
    }
  }

  const run = (async (): Promise<LibraryBookEntry | null> => {
    try {
      const cachedRec = publicBookRecordsCache.get(safeId);
      let record: CmsBookRecord | null =
        useCache &&
        cachedRec &&
        Date.now() < cachedRec.expiresAt &&
        !cachedRec.value.isPaid &&
        !cachedRec.value.pdfStoragePath
          ? cachedRec.value
          : null;

      if (!record) {
        const snap = await getDoc(doc(db, 'books', safeId));
        if (!snap.exists()) {
          if (useCache) {
            publicMissingBookIdsCache.set(safeId, Date.now() + 5 * 60 * 1000);
          }
          return null;
        }
        publicMissingBookIdsCache.delete(safeId);
        const raw = mapDocToCmsBook(snap.id, snap.data() as Record<string, unknown>);
        if (raw.status !== 'published' && raw.status !== 'coming-soon') {
          if (useCache) {
            publicMissingBookIdsCache.set(safeId, Date.now() + 5 * 60 * 1000);
          }
          return null;
        }
        const [hydrated] = await hydrateBookSignedUrls([raw], { includePdf: true });
        record = hydrated ?? raw;
        if (!raw.isPaid) {
          publicBookRecordsCache.set(safeId, {
            value: record,
            expiresAt: Date.now() + PUBLIC_CACHE_TTL_MS,
          });
        }
      }

      if (record.status !== 'published') {
        const entry = convertCmsBookToLibraryEntry(record, [], []);
        publicBookContentCache.set(safeId, {
          value: entry,
          expiresAt: Date.now() + PUBLIC_CACHE_TTL_MS,
        });
        return entry;
      }

      const [pages, chapters] = await Promise.all([
        listPublicBookPages(safeId, {
          useCache: useCache && !record.isPaid,
          isPaid: Boolean(record.isPaid),
        }),
        listPublicBookChapters(safeId, { useCache: useCache && !record.isPaid }),
      ]);
      const entry = convertCmsBookToLibraryEntry(record, pages, chapters);
      if (!record.isPaid) {
        publicBookContentCache.set(safeId, {
          value: entry,
          expiresAt: Date.now() + PUBLIC_CACHE_TTL_MS,
        });
      }
      return entry;
    } catch (error) {
      if (isFirestoreQuotaError(error)) {
        recordPublicQuotaError();
        console.warn('[PublicBook] Quota exceeded while loading book content:', safeId);
      }
      return publicBookContentCache.get(safeId)?.value ?? null;
    }
  })().finally(() => {
    if (useCache) {
      inFlightBookContent.delete(safeId);
    }
  });

  if (useCache) {
    inFlightBookContent.set(safeId, run);
  }
  return run;
}

export async function listAuthors(options?: {
  useCache?: boolean;
}): Promise<CmsAuthorRecord[]> {
  const useCache = options?.useCache ?? true;
  if (useCache) {
    if (publicAuthorsCache && Date.now() < publicAuthorsCache.expiresAt) {
      return publicAuthorsCache.value;
    }
    if (isPublicQuotaCooldownActive()) {
      return publicAuthorsCache?.value ?? [];
    }
    if (inFlightAuthors) {
      return inFlightAuthors;
    }
  }
  const run = (async (): Promise<CmsAuthorRecord[]> => {
    try {
      const snap = await getDocs(query(collection(db, 'authors'), limit(200)));
      const sorted = snap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            name: String(data.name || ''),
            bio: String(data.bio || ''),
            photoUrl: String(data.photoUrl || ''),
            whatsappNumber: (() => {
              const digits = String(data.whatsappNumber || '').replace(/\D/g, '');
              return digits.length >= 8 && digits.length <= 15 ? digits : '';
            })(),
            createdAtMs: toMillis(data.createdAt),
            updatedAtMs: toMillis(data.updatedAt),
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name, 'ar'));
      const hydrated = await hydrateAuthorsSignedUrls(sorted);
      publicAuthorsCache = { value: hydrated, expiresAt: Date.now() + PUBLIC_CACHE_TTL_MS };
      return hydrated;
    } catch (error) {
      if (isFirestoreQuotaError(error)) {
        recordPublicQuotaError();
        if (useCache) {
          console.warn('[Authors] Quota exceeded while loading authors list.');
          return publicAuthorsCache?.value ?? [];
        }
      }
      throw error;
    }
  })().finally(() => {
    if (useCache) {
      inFlightAuthors = null;
    }
  });

  if (useCache) {
    inFlightAuthors = run;
  }
  return run;
}

function mapDocToReleaseAlert(id: string, data: Record<string, unknown>): ReleaseAlertRecord {
  const rawStatus = data.status;
  const status: ReleaseAlertStatus =
    rawStatus === 'scheduled' ||
    rawStatus === 'published' ||
    rawStatus === 'expired' ||
    rawStatus === 'archived'
      ? rawStatus
      : 'draft';
  return {
    id,
    title: String(data.title || ''),
    message: String(data.message || ''),
    bookId: String(data.bookId || ''),
    status,
    publishAtMs: toMillis(data.publishAt),
    expiresAtMs: toMillis(data.expiresAt),
    createdBy: String(data.createdBy || ''),
    createdAtMs: toMillis(data.createdAt),
    updatedAtMs: toMillis(data.updatedAt),
  };
}

export async function listActivePublicReleaseAlerts(options?: {
  useCache?: boolean;
}): Promise<ReleaseAlertRecord[]> {
  const useCache = options?.useCache ?? true;
  if (useCache) {
    if (publicReleaseAlertsCache && Date.now() < publicReleaseAlertsCache.expiresAt) {
      return publicReleaseAlertsCache.value;
    }
    if (isPublicQuotaCooldownActive()) {
      return publicReleaseAlertsCache?.value ?? [];
    }
    if (inFlightReleaseAlerts) {
      return inFlightReleaseAlerts;
    }
  }
  const run = (async (): Promise<ReleaseAlertRecord[]> => {
    try {
      const now = Date.now();
      const clockToleranceMs = 2 * 60 * 1000;
      const publishCutoff = Timestamp.fromMillis(now - clockToleranceMs);
      const expiryCutoff = Timestamp.fromMillis(now + clockToleranceMs);
      const q = query(
        collection(db, 'releaseAlerts'),
        where('status', '==', 'published'),
        where('publishAt', '<=', publishCutoff),
        where('expiresAt', '>', expiryCutoff),
        limit(15)
      );
      const snap = await getDocs(q);
      const list = snap.empty
        ? []
        : snap.docs
            .map((d) => mapDocToReleaseAlert(d.id, d.data() as Record<string, unknown>))
            .filter((a) => a.publishAtMs <= now && now < a.expiresAtMs)
            .sort((a, b) => b.publishAtMs - a.publishAtMs);
      publicReleaseAlertsCache = { value: list, expiresAt: Date.now() + PUBLIC_CACHE_TTL_MS };
      persistPublicReleaseAlerts(list);
      return list;
    } catch (error) {
      if (isFirestoreQuotaError(error)) {
        recordPublicQuotaError();
        console.warn('[ReleaseAlerts] Quota exceeded while loading public alerts.');
      } else {
        console.error('[ReleaseAlerts] Failed to load public alerts:', error);
      }
      return publicReleaseAlertsCache?.value ?? [];
    }
  })().finally(() => {
    if (useCache) {
      inFlightReleaseAlerts = null;
    }
  });

  if (useCache) {
    inFlightReleaseAlerts = run;
  }
  return run;
}
