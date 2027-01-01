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
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  deleteFileFromSupabaseStorage,
  extractSupabaseStoragePathFromUrl,
  isSupabaseStoragePath,
  signSupabaseReadUrls,
  uploadFileToSupabaseStorage,
  type SupabaseUploadHandle,
  type SupabaseUploadProgressInfo,
  type SupabaseUploadState,
} from './supabaseStorage';
import {
  normalizeStoragePath,
  resolveCanonicalStoragePath,
} from './storagePaths';
import type {
  AdminInviteRecord,
  AdminInviteStatus,
  AdminMemberStatus,
  AdminRole,
  AdminRoleRecord,
  AnalyticsEventRecord,
  AnalyticsEventType,
  AuditLogRecord,
  AuditLogResult,
  BookEntitlementRecord,
  BookEntitlementSource,
  BookEntitlementStatus,
  BookPurchaseRequestRecord,
  BookThemeKey,
  CmsAuthorRecord,
  CmsBookPageRecord,
  CmsBookRecord,
  CmsBookStatus,
  CmsCategoryRecord,
  CmsChapterRecord,
  CustomerRecord,
  CustomerStatus,
  LibraryBookEntry,
  LibraryDisplayConfig,
  OwnershipConfigRecord,
  OwnershipTransferRecord,
  OwnershipTransferStatus,
  PurchaseRequestStatus,
  ReleaseAlertRecord,
  ReleaseAlertStatus,
  ReleaseSubscriptionRecord,
} from '../types';
import { convertCmsBookToLibraryEntry } from '../data/library';
import { getEffectiveBookPrice } from './bookPricing';
import { normalizeHexColor } from './colorPalette';
import { getDaysAgoDateKeyUTC, scrubSensitiveText } from './adminAnalytics';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  auth,
  db,
  handleFirestoreError,
  isFirestoreNetworkError,
  isFirestoreQuotaError,
  OperationType,
} from './firebase';
import { isValidEmailAddress, sanitizeBookId, sanitizePlainText } from './sanitize';
import {
  canEditContent,
  canManageAdminActions,
  canManageRoles,
  canManageTargetRole,
  canPublishContent,
  canManageUsersSection,
  computeInviteIdForEmail,
  getAssignableRoles,
  isAuthRecent,
  isSoleOwnerRole,
  MEMBER_STATUS_LABELS_AR,
  resolveEffectiveRole,
  ROLE_LABELS_AR,
} from './roleLogic';
import {
  clearCachedPublicCatalogSnapshot,
  clearCachedPublicDisplayConfig,
  clearCachedPublicReleaseAlerts,
  persistPublicDisplayConfig,
  readCachedPublicDisplayConfig,
} from './publicCatalogService';

/* -------------------------------------------------------------------------- */
/*          Public-Only In-Memory Cache & Single-Flight Deduplication         */
/*                                                                            */
/*  SECURITY: NEVER cache ownership, adminRoles, invites, transfers,          */
/*  customers, bookPurchaseRequests, or bookEntitlements.                     */
/*  No localStorage/sessionStorage is used for any permissions or data.       */
/* -------------------------------------------------------------------------- */

const PUBLIC_CACHE_TTL_MS = 15 * 60 * 1000;
// Signed image URLs expire after five minutes; image-bearing caches must not outlive them.
const PUBLIC_SIGNED_IMAGE_CACHE_TTL_MS = 3 * 60 * 1000;
const PUBLIC_QUOTA_COOLDOWN_MS = 60 * 1000;

interface PublicCacheEntry<T> {
  value: T;
  expiresAt: number;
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

// Concurrent single-flight deduplication ONLY (zero TTL caching across calls).
// Strictly separate maps so lightweight button checks never share promises with AdminDashboard.
const inFlightAdminAccessByUid = new Map<string, Promise<ResolvedAdminAccess>>();
const inFlightLightAdminAccessByUid = new Map<string, Promise<ResolvedAdminAccess>>();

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

export {
  canEditContent,
  canManageAdminActions,
  canManageRoles,
  canManageTargetRole,
  canManageUsersSection,
  canPublishContent,
  computeInviteIdForEmail,
  getAssignableRoles,
  isAuthRecent,
  isSoleOwnerRole,
  MEMBER_STATUS_LABELS_AR,
  ROLE_LABELS_AR,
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
  canPublish?: boolean;
  isSoleOwner?: boolean;
}

export type AdminAccessDiagnostic =
  | 'none'
  | 'network_error'
  | 'role_without_ownership'
  | 'permission_denied'
  | 'quota_exceeded'
  | 'other_error';

export interface AdminAccessDiagnosticDetails {
  databaseId: string;
  ownershipStatus: string;
  roleStatus: string;
}

export interface ResolvedAdminAccess {
  role: AdminRole | null;
  status: 'active' | 'suspended' | 'none' | 'unverified';
  canPublish: boolean;
  isSoleOwner: boolean;
  ownership: OwnershipConfigRecord | null;
  pendingInvite: AdminInviteRecord | null;
  pendingTransfer: OwnershipTransferRecord | null;
  diagnosticCode?: AdminAccessDiagnostic;
  diagnosticDetails?: AdminAccessDiagnosticDetails;
}

function toMillis(val: unknown): number {
  const ts = val as Timestamp | undefined;
  if (ts && typeof ts.toMillis === 'function') return ts.toMillis();
  return Date.now();
}

function sanitizeUrl(url: string): string {
  const trimmed = (url || '').replace(/[\r\n]+/g, '').trim().slice(0, 1000);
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
  const norm = normalizeStoragePath(path);
  if (norm.ok) return norm.value.path;
  return (path || '').trim().slice(0, 400);
}

function mapDocToOwnership(data: Record<string, unknown>): OwnershipConfigRecord {
  return {
    ownerUid: String(data.ownerUid || ''),
    ownerEmail: String(data.ownerEmail || ''),
    transferVersion: typeof data.transferVersion === 'number' ? Math.floor(data.transferVersion) : 1,
    initializedBy: String(data.initializedBy || ''),
    initializedAtMs: toMillis(data.initializedAt),
    updatedAtMs: toMillis(data.updatedAt),
  };
}

function mapDocToTransfer(data: Record<string, unknown>): OwnershipTransferRecord {
  const rawStatus = data.status;
  const status: OwnershipTransferStatus =
    rawStatus === 'accepted_by_recipient' ||
    rawStatus === 'completed' ||
    rawStatus === 'cancelled'
      ? rawStatus
      : 'pending_recipient';
  return {
    fromUid: String(data.fromUid || ''),
    fromEmail: String(data.fromEmail || ''),
    toEmail: String(data.toEmail || ''),
    toUid: String(data.toUid || ''),
    status,
    recipientAcceptedAtMs:
      typeof data.recipientAcceptedAtMs === 'number' ? Math.floor(data.recipientAcceptedAtMs) : 0,
    completedAtMs: typeof data.completedAtMs === 'number' ? Math.floor(data.completedAtMs) : 0,
    createdAtMs: toMillis(data.createdAt),
    updatedAtMs: toMillis(data.updatedAt),
    expiresAtMs: toMillis(data.expiresAt),
  };
}

function mapDocToInvite(id: string, data: Record<string, unknown>): AdminInviteRecord {
  const rawRole = data.role;
  const role: Exclude<AdminRole, 'super_admin'> =
    rawRole === 'admin' || rawRole === 'editor' ? rawRole : 'viewer';
  const rawStatus = data.status;
  const status: AdminInviteStatus =
    rawStatus === 'accepted' || rawStatus === 'revoked' ? rawStatus : 'pending';
  return {
    id,
    email: String(data.email || ''),
    displayName: String(data.displayName || ''),
    role,
    canPublish: Boolean(data.canPublish),
    status,
    invitedByUid: String(data.invitedByUid || ''),
    invitedByEmail: String(data.invitedByEmail || ''),
    acceptedByUid: String(data.acceptedByUid || ''),
    createdAtMs: toMillis(data.createdAt),
    updatedAtMs: toMillis(data.updatedAt),
    expiresAtMs: toMillis(data.expiresAt),
  };
}

export async function isUserAuthRecent(user: User, maxAgeSeconds: number = 600): Promise<boolean> {
  try {
    const tokenResult = await user.getIdTokenResult();
    const rawAuthTime = tokenResult.claims.auth_time;
    const authTimeSec = typeof rawAuthTime === 'number' ? rawAuthTime : Number(rawAuthTime);
    return isAuthRecent(authTimeSec, maxAgeSeconds);
  } catch {
    return false;
  }
}

export async function fetchOwnershipConfig(): Promise<OwnershipConfigRecord | null> {
  try {
    const snap = await getDoc(doc(db, 'systemConfig', 'ownership'));
    if (!snap.exists()) return null;
    return mapDocToOwnership(snap.data() as Record<string, unknown>);
  } catch {
    return null;
  }
}

export async function fetchActiveOwnershipTransfer(): Promise<OwnershipTransferRecord | null> {
  try {
    const snap = await getDoc(doc(db, 'ownershipTransfers', 'active'));
    if (!snap.exists()) return null;
    return mapDocToTransfer(snap.data() as Record<string, unknown>);
  } catch {
    return null;
  }
}

async function fetchPendingInviteForUser(user: User): Promise<AdminInviteRecord | null> {
  if (!user.emailVerified || !user.email) return null;
  try {
    const inviteId = await computeInviteIdForEmail(user.email);
    const snap = await getDoc(doc(db, 'adminInvites', inviteId));
    if (!snap.exists()) return null;
    const rec = mapDocToInvite(snap.id, snap.data() as Record<string, unknown>);
    if (
      rec.status === 'pending' &&
      rec.email.toLowerCase() === user.email.toLowerCase() &&
      rec.expiresAtMs > Date.now()
    ) {
      return rec;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Resolves the verified caller's RBAC access strictly from Firestore ownership/roles.
 * Zero hardcoded emails, zero localStorage/sessionStorage trust, zero first-user auto-claim.
 */
export async function fetchMyAdminAccess(
  user: User | null,
  options?: { includePendingFlows?: boolean }
): Promise<ResolvedAdminAccess> {
  if (!user) {
    return {
      role: null,
      status: 'none',
      canPublish: false,
      isSoleOwner: false,
      ownership: null,
      pendingInvite: null,
      pendingTransfer: null,
    };
  }
  if (!user.emailVerified) {
    return {
      role: null,
      status: 'unverified',
      canPublish: false,
      isSoleOwner: false,
      ownership: null,
      pendingInvite: null,
      pendingTransfer: null,
    };
  }

  const includePendingFlows = options?.includePendingFlows !== false;
  const inFlightMap = includePendingFlows
    ? inFlightAdminAccessByUid
    : inFlightLightAdminAccessByUid;

  // Single-flight deduplication only: concurrent callers share the live Firestore read,
  // and the promise is removed immediately on completion (no permission caching).
  const existingInFlight = inFlightMap.get(user.uid);
  if (existingInFlight) {
    return existingInFlight;
  }

  const run = (async (): Promise<ResolvedAdminAccess> => {
    let ownership: OwnershipConfigRecord | null = null;
    let ownershipNetworkError = false;
    let ownershipQuotaError = false;
    let ownershipErrorCode = '';
    let ownershipStatus = 'missing';
    try {
      const ownershipSnap = await getDoc(doc(db, 'systemConfig', 'ownership'));
      if (ownershipSnap.exists()) {
        ownership = mapDocToOwnership(ownershipSnap.data() as Record<string, unknown>);
        ownershipStatus = ownership.ownerUid === user.uid ? 'matched' : 'mismatch';
      }
    } catch (err) {
      ownership = null;
      const code = String((err as { code?: unknown } | null)?.code || 'unknown');
      ownershipErrorCode = code;
      ownershipStatus = code;
      if (isFirestoreQuotaError(err)) {
        ownershipQuotaError = true;
      } else if (isFirestoreNetworkError(err)) {
        ownershipNetworkError = true;
      }
      console.warn('Admin access check failed on systemConfig/ownership:', code);
    }

    // Fail closed immediately on quota exhaustion or network outage without
    // firing doomed follow-up reads against adminRoles, ownershipTransfers, or adminInvites.
    if (ownershipQuotaError || ownershipNetworkError) {
      return {
        role: null,
        status: 'none',
        canPublish: false,
        isSoleOwner: false,
        ownership: null,
        pendingInvite: null,
        pendingTransfer: null,
        diagnosticCode: ownershipQuotaError ? 'quota_exceeded' : 'network_error',
        diagnosticDetails: {
          databaseId: firebaseConfig.firestoreDatabaseId,
          ownershipStatus,
          roleStatus: 'skipped',
        },
      };
    }

    let roleDoc: Record<string, unknown> | null = null;
    let roleNetworkError = false;
    let roleQuotaError = false;
    let roleErrorCode = '';
    let roleStatus = ownership?.ownerUid === user.uid ? 'skipped_owner' : 'missing';
    if (ownership?.ownerUid !== user.uid) {
      try {
        const roleSnap = await getDoc(doc(db, 'adminRoles', user.uid));
        if (roleSnap.exists()) {
          roleDoc = roleSnap.data() as Record<string, unknown>;
          roleStatus = 'present';
        }
      } catch (err) {
        roleDoc = null;
        const code = String((err as { code?: unknown } | null)?.code || 'unknown');
        roleErrorCode = code;
        roleStatus = code;
        if (isFirestoreQuotaError(err)) {
          roleQuotaError = true;
        } else if (isFirestoreNetworkError(err)) {
          roleNetworkError = true;
        }
        console.warn('Admin access check failed on adminRoles/{uid}:', code);
      }
    }

    // If ownership did not match and adminRoles failed with quota/network error,
    // fail closed without firing doomed transfer/invite reads.
    if (ownership?.ownerUid !== user.uid && (roleQuotaError || roleNetworkError)) {
      return {
        role: null,
        status: 'none',
        canPublish: false,
        isSoleOwner: false,
        ownership,
        pendingInvite: null,
        pendingTransfer: null,
        diagnosticCode: roleQuotaError ? 'quota_exceeded' : 'network_error',
        diagnosticDetails: {
          databaseId: firebaseConfig.firestoreDatabaseId,
          ownershipStatus,
          roleStatus,
        },
      };
    }

    const resolved = resolveEffectiveRole({
      emailVerified: user.emailVerified,
      uid: user.uid,
      ownershipOwnerUid: ownership?.ownerUid ?? null,
      roleDoc,
    });

    let diagnosticCode: AdminAccessDiagnostic = 'none';
    if (!resolved.role && resolved.status === 'none') {
      if (roleDoc && roleDoc.role === 'super_admin' && !ownership?.ownerUid) {
        diagnosticCode = 'role_without_ownership';
      } else if (ownershipNetworkError || roleNetworkError) {
        diagnosticCode = 'network_error';
      } else if (
        ownershipQuotaError ||
        roleQuotaError ||
        ownershipErrorCode === 'resource-exhausted' ||
        roleErrorCode === 'resource-exhausted'
      ) {
        diagnosticCode = 'quota_exceeded';
      } else if (
        ownershipErrorCode === 'permission-denied' ||
        roleErrorCode === 'permission-denied'
      ) {
        diagnosticCode = 'permission_denied';
      } else if (ownershipErrorCode || roleErrorCode) {
        diagnosticCode = 'other_error';
      }
    }

    let pendingTransfer: OwnershipTransferRecord | null = null;
    let pendingInvite: AdminInviteRecord | null = null;
    if (includePendingFlows) {
      const userEmailLower = (user.email || '').trim().toLowerCase();
      if (resolved.isSoleOwner) {
        pendingTransfer = await fetchActiveOwnershipTransfer();
      } else if (!ownershipNetworkError && !ownershipQuotaError && !roleQuotaError) {
        const transfer = await fetchActiveOwnershipTransfer();
        if (
          transfer &&
          transfer.toEmail.toLowerCase() === userEmailLower &&
          (transfer.status === 'pending_recipient' || transfer.status === 'accepted_by_recipient') &&
          transfer.expiresAtMs > Date.now()
        ) {
          pendingTransfer = transfer;
        }
      }

      if (
        !resolved.role &&
        resolved.status === 'none' &&
        !roleNetworkError &&
        !roleQuotaError &&
        !ownershipQuotaError
      ) {
        pendingInvite = await fetchPendingInviteForUser(user);
      }
    }

    return {
      ...resolved,
      ownership,
      pendingInvite,
      pendingTransfer,
      diagnosticCode,
      diagnosticDetails: {
        databaseId: firebaseConfig.firestoreDatabaseId,
        ownershipStatus,
        roleStatus,
      },
    };
  })().finally(() => {
    inFlightMap.delete(user.uid);
  });

  inFlightMap.set(user.uid, run);
  return run;
}

export async function fetchMyAdminRole(user: User | null): Promise<AdminRole | null> {
  const access = await fetchMyAdminAccess(user);
  return access.role;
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
  details: string = '',
  meta?: {
    result?: AuditLogResult;
    previousValue?: string;
    nextValue?: string;
  }
): Promise<void> {
  if (!canEditContent(actor.role)) return;
  const logId = `log-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const payload: Record<string, unknown> = {
    actorUid: actor.uid,
    actorEmail: sanitizePlainText(actor.email.toLowerCase(), 160),
    actorRole: actor.role,
    action: sanitizePlainText(action, 80) || 'action',
    targetType: sanitizePlainText(targetType, 40) || 'item',
    targetId: sanitizePlainText(targetId, 128),
    targetTitle: scrubSensitiveText(sanitizePlainText(targetTitle, 180), 180),
    details: scrubSensitiveText(details, 500),
    createdAt: serverTimestamp(),
  };
  if (meta?.result === 'success' || meta?.result === 'failed') {
    payload.result = meta.result;
  }
  if (typeof meta?.previousValue === 'string' && meta.previousValue.trim()) {
    payload.previousValue = scrubSensitiveText(meta.previousValue, 500);
  }
  if (typeof meta?.nextValue === 'string' && meta.nextValue.trim()) {
    payload.nextValue = scrubSensitiveText(meta.nextValue, 500);
  }
  try {
    await setDoc(doc(db, 'auditLogs', logId), payload);
  } catch {
    // Do not break primary action if audit write fails
  }
}

export async function listAuditLogs(maxCount: number = 150): Promise<AuditLogRecord[]> {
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
      const rawResult = data.result;
      const result: AuditLogResult | undefined =
        rawResult === 'success' || rawResult === 'failed' ? rawResult : undefined;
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
        ...(result ? { result } : {}),
        ...(typeof data.previousValue === 'string' && data.previousValue
          ? { previousValue: data.previousValue }
          : {}),
        ...(typeof data.nextValue === 'string' && data.nextValue
          ? { nextValue: data.nextValue }
          : {}),
        createdAtMs: toMillis(data.createdAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function deleteAuditLog(actor: AdminActor, logId: string): Promise<void> {
  if (!actor.isSoleOwner) {
    throw new Error('حذف سجل العمليات الإدارية مسموح للمالك الوحيد للمكتبة فقط.');
  }
  const safeId = sanitizePlainText(logId, 128);
  if (!safeId) return;
  const path = `auditLogs/${safeId}`;
  try {
    await deleteDoc(doc(db, 'auditLogs', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteAuditLogsBatch(
  actor: AdminActor,
  logIds: string[]
): Promise<number> {
  if (!actor.isSoleOwner) {
    throw new Error('حذف سجل العمليات الإدارية مسموح للمالك الوحيد للمكتبة فقط.');
  }
  const uniqueIds = Array.from(
    new Set(logIds.map((id) => sanitizePlainText(id, 128)).filter(Boolean))
  );
  if (uniqueIds.length === 0) return 0;

  let deleted = 0;
  try {
    for (let i = 0; i < uniqueIds.length; i += 400) {
      const chunk = uniqueIds.slice(i, i + 400);
      const batch = writeBatch(db);
      for (const id of chunk) {
        batch.delete(doc(db, 'auditLogs', id));
      }
      await batch.commit();
      deleted += chunk.length;
    }
    return deleted;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'auditLogs');
  }
}

/* -------------------------------------------------------------------------- */
/*                               Display Config                               */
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
        return value;
      }
      const data = snap.data();
      const rawLimit = typeof data.featuredLimit === 'number'
        ? Math.round(data.featuredLimit)
        : DEFAULT_FEATURED_LIMIT;
      const rawShelves = typeof data.shelvesPerPage === 'number'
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

export async function saveLibraryDisplayConfig(
  actor: AdminActor,
  featuredLimit: number
): Promise<LibraryDisplayConfig> {
  if (!canManageAdminActions(actor.role)) {
    throw new Error('تعديل إعدادات العرض الرئيسية متاح للمدير أو المالك فقط.');
  }
  const clamped = Math.max(1, Math.min(5, Math.round(featuredLimit || DEFAULT_FEATURED_LIMIT)));
  const path = 'systemConfig/display';
  try {
    await setDoc(doc(db, 'systemConfig', 'display'), {
      featuredLimit: clamped,
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    }, { merge: true });
    const prev = publicDisplayConfigCache?.value ?? readCachedPublicDisplayConfig() ?? DEFAULT_DISPLAY_CONFIG;
    const nextConfig: LibraryDisplayConfig = {
      featuredLimit: clamped,
      shelvesPerPage: prev.shelvesPerPage,
      showShelfPagination: prev.showShelfPagination,
      updatedBy: actor.uid,
      updatedAtMs: Date.now(),
    };
    publicDisplayConfigCache = { value: nextConfig, expiresAt: Date.now() + PUBLIC_CACHE_TTL_MS };
    persistPublicDisplayConfig(nextConfig);
    await writeAuditLog(
      actor,
      'display_config_updated',
      'config',
      'display',
      'إعدادات العرض الرئيسية',
      `Featured showcase limit: ${clamped}`,
      { result: 'success', nextValue: String(clamped) }
    );
    return nextConfig;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveLibraryShelvesPerPage(
  actor: AdminActor,
  shelvesPerPage: number
): Promise<number> {
  if (!canManageAdminActions(actor.role)) {
    throw new Error('تعديل إعدادات العرض الرئيسية متاح للمدير أو المالك فقط.');
  }

  const clamped = Math.max(1, Math.min(7, Math.round(shelvesPerPage)));
  const path = 'systemConfig/display';

  try {
    await setDoc(doc(db, 'systemConfig', 'display'), {
      shelvesPerPage: clamped,
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    }, { merge: true });
    const prev = publicDisplayConfigCache?.value ?? readCachedPublicDisplayConfig() ?? DEFAULT_DISPLAY_CONFIG;
    const nextConfig: LibraryDisplayConfig = {
      ...prev,
      shelvesPerPage: clamped,
      updatedBy: actor.uid,
      updatedAtMs: Date.now(),
    };
    publicDisplayConfigCache = { value: nextConfig, expiresAt: Date.now() + PUBLIC_CACHE_TTL_MS };
    persistPublicDisplayConfig(nextConfig);

    await writeAuditLog(
      actor,
      'display_config_updated',
      'config',
      'display',
      'إعدادات عرض الأرفف',
      `Shelves per page: ${clamped}`,
      { result: 'success', nextValue: String(clamped) }
    );

    return clamped;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}


export async function saveLibraryShelfPaginationVisibility(
  actor: AdminActor,
  showShelfPagination: boolean
): Promise<boolean> {
  if (!canManageAdminActions(actor.role)) {
    throw new Error('تعديل إعدادات العرض الرئيسية متاح للمدير أو المالك فقط.');
  }

  const path = 'systemConfig/display';
  try {
    await setDoc(doc(db, 'systemConfig', 'display'), {
      showShelfPagination,
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    }, { merge: true });
    const prev = publicDisplayConfigCache?.value ?? readCachedPublicDisplayConfig() ?? DEFAULT_DISPLAY_CONFIG;
    const nextConfig: LibraryDisplayConfig = {
      ...prev,
      showShelfPagination,
      updatedBy: actor.uid,
      updatedAtMs: Date.now(),
    };
    publicDisplayConfigCache = { value: nextConfig, expiresAt: Date.now() + PUBLIC_CACHE_TTL_MS };
    persistPublicDisplayConfig(nextConfig);

    await writeAuditLog(
      actor,
      'display_config_updated',
      'config',
      'display',
      'إظهار أزرار ترقيم الأرفف',
      `Shelf pagination visibility: ${showShelfPagination ? 'visible' : 'hidden'}`,
      { result: 'success', nextValue: String(showShelfPagination) }
    );

    return showShelfPagination;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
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
        const rawRole = data.role;
        const role: AdminRole =
          rawRole === 'super_admin' || rawRole === 'admin' || rawRole === 'editor'
            ? rawRole
            : 'viewer';
        const status: AdminMemberStatus = data.status === 'suspended' ? 'suspended' : 'active';
        return {
          uid: String(data.uid || d.id),
          email: String(data.email || ''),
          displayName: String(data.displayName || ''),
          role,
          status,
          canPublish: role === 'super_admin' || role === 'admin' ? true : Boolean(data.canPublish),
          acceptedFromInviteId:
            typeof data.acceptedFromInviteId === 'string' ? data.acceptedFromInviteId : '',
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

export async function listAdminInvites(): Promise<AdminInviteRecord[]> {
  const path = 'adminInvites';
  try {
    const snap = await getDocs(query(collection(db, 'adminInvites'), limit(100)));
    return snap.docs
      .map((d) => mapDocToInvite(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createAdminInvite(
  actor: AdminActor,
  payload: {
    email: string;
    displayName: string;
    role: Exclude<AdminRole, 'super_admin'>;
    canPublish: boolean;
    expiresInDays?: number;
  }
): Promise<AdminInviteRecord> {
  const cleanEmail = payload.email.trim().toLowerCase();
  if (!isValidEmailAddress(cleanEmail)) {
    throw new Error('البريد الإلكتروني غير صالح.');
  }
  if (!canManageTargetRole(actor.role, payload.role)) {
    throw new Error('لا تملك صلاحية إضافة مستخدم بهذا الدور.');
  }
  const inviteId = await computeInviteIdForEmail(cleanEmail);
  const path = `adminInvites/${inviteId}`;
  const docRef = doc(db, 'adminInvites', inviteId);
  const days = Math.max(1, Math.min(14, Math.floor(payload.expiresInDays ?? 7)));
  const expiresAtDate = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  const normalizedCanPublish = payload.role === 'admin' ? true : payload.role === 'editor' ? Boolean(payload.canPublish) : false;

  try {
    const existing = await getDoc(docRef);
    const common = {
      id: inviteId,
      email: cleanEmail,
      displayName: sanitizePlainText(payload.displayName, 100),
      role: payload.role,
      canPublish: normalizedCanPublish,
      status: 'pending' as AdminInviteStatus,
      invitedByUid: actor.uid,
      invitedByEmail: actor.email.trim().toLowerCase(),
      acceptedByUid: '',
      updatedAt: serverTimestamp(),
      expiresAt: Timestamp.fromDate(expiresAtDate),
    };
    if (existing.exists()) {
      await updateDoc(docRef, {
        displayName: common.displayName,
        role: common.role,
        canPublish: common.canPublish,
        status: common.status,
        invitedByUid: common.invitedByUid,
        invitedByEmail: common.invitedByEmail,
        acceptedByUid: '',
        updatedAt: serverTimestamp(),
        expiresAt: common.expiresAt,
      });
    } else {
      await setDoc(docRef, {
        ...common,
        createdAt: serverTimestamp(),
      });
    }
    await writeAuditLog(
      actor,
      'invite_created',
      'invite',
      inviteId,
      cleanEmail,
      `Role: ${payload.role}, canPublish: ${normalizedCanPublish}`
    );
    return {
      ...common,
      createdAtMs: Date.now(),
      updatedAtMs: Date.now(),
      expiresAtMs: expiresAtDate.getTime(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function revokeAdminInvite(
  actor: AdminActor,
  invite: AdminInviteRecord
): Promise<void> {
  if (!canManageTargetRole(actor.role, invite.role)) {
    throw new Error('لا تملك صلاحية إلغاء هذه الدعوة.');
  }
  const path = `adminInvites/${invite.id}`;
  try {
    await updateDoc(doc(db, 'adminInvites', invite.id), {
      status: 'revoked',
      acceptedByUid: '',
      expiresAt: Timestamp.fromDate(new Date(Date.now() + 60 * 60 * 1000)),
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog(actor, 'invite_revoked', 'invite', invite.id, invite.email, `Role: ${invite.role}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteAdminInvite(
  actor: AdminActor,
  invite: AdminInviteRecord
): Promise<void> {
  if (!canManageTargetRole(actor.role, invite.role)) {
    throw new Error('لا تملك صلاحية حذف هذه الدعوة.');
  }
  const path = `adminInvites/${invite.id}`;
  try {
    await deleteDoc(doc(db, 'adminInvites', invite.id));
    await writeAuditLog(actor, 'invite_deleted', 'invite', invite.id, invite.email);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Atomic invite acceptance: binds the invited role strictly to the caller's real Firebase Auth UID.
 */
export async function acceptAdminInvite(user: User, invite: AdminInviteRecord): Promise<void> {
  if (!user.emailVerified || !user.email) {
    throw new Error('يجب توثيق بريد Google قبل تفعيل الصلاحية.');
  }
  const cleanEmail = user.email.trim().toLowerCase();
  if (cleanEmail !== invite.email.toLowerCase()) {
    throw new Error('البريد الإلكتروني الحالي لا يطابق بريد الدعوة.');
  }
  const batch = writeBatch(db);
  const roleRef = doc(db, 'adminRoles', user.uid);
  const inviteRef = doc(db, 'adminInvites', invite.id);
  const logRef = doc(db, 'auditLogs', `log-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);

  batch.set(roleRef, {
    uid: user.uid,
    email: cleanEmail,
    displayName: sanitizePlainText(invite.displayName || user.displayName || cleanEmail, 100),
    role: invite.role,
    status: 'active',
    canPublish: invite.canPublish,
    acceptedFromInviteId: invite.id,
    assignedBy: invite.invitedByUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.update(inviteRef, {
    status: 'accepted',
    acceptedByUid: user.uid,
    updatedAt: serverTimestamp(),
  });

  batch.set(logRef, {
    actorUid: user.uid,
    actorEmail: cleanEmail,
    actorRole: invite.role,
    action: 'invite_accepted',
    targetType: 'role',
    targetId: user.uid,
    targetTitle: cleanEmail,
    details: `Accepted invite ${invite.id} as ${invite.role}`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `adminInvites/${invite.id}`);
  }
}

export async function saveAdminRole(
  actor: AdminActor,
  payload: {
    uid: string;
    email: string;
    displayName: string;
    role: Exclude<AdminRole, 'super_admin'>;
    status?: AdminMemberStatus;
    canPublish?: boolean;
  },
  isExisting: boolean,
  ownerUid?: string
): Promise<void> {
  const cleanUid = payload.uid.trim();
  const cleanEmail = payload.email.trim().toLowerCase();
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(cleanUid)) {
    throw new Error('معرّف المستخدم (UID) غير صالح.');
  }
  if (!isValidEmailAddress(cleanEmail)) {
    throw new Error('البريد الإلكتروني غير صالح.');
  }
  if (!canManageTargetRole(actor.role, payload.role, actor.uid, cleanUid, ownerUid)) {
    throw new Error('لا تملك صلاحية تعديل هذا الحساب أو منحه هذا الدور.');
  }
  const normalizedStatus: AdminMemberStatus = payload.status === 'suspended' ? 'suspended' : 'active';
  const normalizedCanPublish =
    payload.role === 'admin' ? true : payload.role === 'editor' ? Boolean(payload.canPublish) : false;

  const path = `adminRoles/${cleanUid}`;
  const docRef = doc(db, 'adminRoles', cleanUid);
  try {
    if (isExisting) {
      const updatePayload: Record<string, unknown> = {
        displayName: sanitizePlainText(payload.displayName, 100),
        role: payload.role,
        status: normalizedStatus,
        canPublish: normalizedCanPublish,
        assignedBy: actor.uid,
        updatedAt: serverTimestamp(),
      };
      if (actor.role === 'super_admin') {
        updatePayload.email = cleanEmail;
      }
      await updateDoc(docRef, updatePayload);
    } else {
      await setDoc(docRef, {
        uid: cleanUid,
        email: cleanEmail,
        displayName: sanitizePlainText(payload.displayName, 100),
        role: payload.role,
        status: 'active',
        canPublish: normalizedCanPublish,
        acceptedFromInviteId: '',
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
      `Role: ${payload.role}, status: ${normalizedStatus}, canPublish: ${normalizedCanPublish}`
    );
  } catch (error) {
    handleFirestoreError(error, isExisting ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function updateAdminMemberStatus(
  actor: AdminActor,
  member: AdminRoleRecord,
  newStatus: AdminMemberStatus,
  ownerUid?: string
): Promise<void> {
  if (!canManageTargetRole(actor.role, member.role, actor.uid, member.uid, ownerUid)) {
    throw new Error('لا تملك صلاحية تغيير حالة هذا الحساب.');
  }
  const path = `adminRoles/${member.uid}`;
  try {
    await updateDoc(doc(db, 'adminRoles', member.uid), {
      status: newStatus,
      assignedBy: actor.uid,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog(
      actor,
      newStatus === 'suspended' ? 'role_suspended' : 'role_reactivated',
      'role',
      member.uid,
      member.email,
      `Changed status to ${newStatus}`
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteAdminRole(
  actor: AdminActor,
  uid: string,
  email: string,
  targetRole: AdminRole,
  ownerUid?: string
): Promise<void> {
  if (!canManageTargetRole(actor.role, targetRole, actor.uid, uid, ownerUid)) {
    throw new Error('لا تملك صلاحية سحب صلاحية هذا الحساب أو حذف المالك الأساسي.');
  }
  const path = `adminRoles/${uid}`;
  try {
    await deleteDoc(doc(db, 'adminRoles', uid));
    await writeAuditLog(actor, 'role_revoked', 'role', uid, email, `Revoked ${targetRole} access`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Replaces an existing admin/editor/viewer by revoking the old UID record and creating a verified pending invite for the replacement email.
 * Never modifies or deletes any books, pages, chapters, or reader data.
 */
export async function replaceAdminMember(
  actor: AdminActor,
  oldMember: AdminRoleRecord,
  replacement: { email: string; displayName: string; role: Exclude<AdminRole, 'super_admin'>; canPublish: boolean },
  ownerUid?: string
): Promise<AdminInviteRecord> {
  if (!canManageTargetRole(actor.role, oldMember.role, actor.uid, oldMember.uid, ownerUid)) {
    throw new Error('لا تملك صلاحية استبدال هذا الحساب.');
  }
  if (!canManageTargetRole(actor.role, replacement.role)) {
    throw new Error('لا تملك صلاحية تعيين الدور الجديد.');
  }
  const cleanEmail = replacement.email.trim().toLowerCase();
  if (!isValidEmailAddress(cleanEmail)) {
    throw new Error('البريد الإلكتروني للبديل غير صالح.');
  }
  await deleteDoc(doc(db, 'adminRoles', oldMember.uid));
  const invite = await createAdminInvite(actor, replacement);
  await writeAuditLog(
    actor,
    'admin_replaced',
    'role',
    oldMember.uid,
    `${oldMember.email} -> ${cleanEmail}`,
    `Revoked ${oldMember.role}, invited ${replacement.role}`
  );
  return invite;
}

/* -------------------------------------------------------------------------- */
/*                      Two-Party Atomic Ownership Transfer                   */
/* -------------------------------------------------------------------------- */

export async function initiateOwnershipTransfer(
  actor: AdminActor,
  targetEmail: string
): Promise<OwnershipTransferRecord> {
  if (actor.role !== 'super_admin' || !actor.isSoleOwner) {
    throw new Error('فقط المالك الأساسي يمكنه بدء عملية نقل الملكية.');
  }
  const cleanTarget = targetEmail.trim().toLowerCase();
  if (!isValidEmailAddress(cleanTarget)) {
    throw new Error('البريد الإلكتروني للمالك الجديد غير صالح.');
  }
  if (cleanTarget === actor.email.trim().toLowerCase()) {
    throw new Error('لا يمكن نقل الملكية إلى البريد الإلكتروني الحالي نفسه.');
  }
  const expiresAtDate = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const transferRef = doc(db, 'ownershipTransfers', 'active');
  const payload = {
    fromUid: actor.uid,
    fromEmail: actor.email.trim().toLowerCase(),
    toEmail: cleanTarget,
    toUid: '',
    status: 'pending_recipient' as OwnershipTransferStatus,
    recipientAcceptedAtMs: 0,
    completedAtMs: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    expiresAt: Timestamp.fromDate(expiresAtDate),
  };

  try {
    const existing = await getDoc(transferRef);
    if (existing.exists()) {
      await updateDoc(transferRef, payload);
    } else {
      await setDoc(transferRef, payload);
    }
    await writeAuditLog(
      actor,
      'ownership_transfer_initiated',
      'ownership',
      'active',
      cleanTarget,
      'Awaiting verified Google login and acceptance by recipient'
    );
    return {
      fromUid: payload.fromUid,
      fromEmail: payload.fromEmail,
      toEmail: payload.toEmail,
      toUid: '',
      status: 'pending_recipient',
      recipientAcceptedAtMs: 0,
      completedAtMs: 0,
      createdAtMs: Date.now(),
      updatedAtMs: Date.now(),
      expiresAtMs: expiresAtDate.getTime(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'ownershipTransfers/active');
  }
}

export async function acceptOwnershipTransfer(user: User): Promise<void> {
  if (!user.emailVerified || !user.email) {
    throw new Error('يجب تسجيل الدخول بحساب Google موثّق.');
  }
  const transferRef = doc(db, 'ownershipTransfers', 'active');
  try {
    await updateDoc(transferRef, {
      status: 'accepted_by_recipient',
      toUid: user.uid,
      recipientAcceptedAtMs: Date.now(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'ownershipTransfers/active');
  }
}

export async function cancelOwnershipTransfer(actor?: AdminActor): Promise<void> {
  const transferRef = doc(db, 'ownershipTransfers', 'active');
  try {
    await updateDoc(transferRef, {
      status: 'cancelled',
      updatedAt: serverTimestamp(),
    });
    if (actor && actor.role === 'super_admin') {
      await writeAuditLog(
        actor,
        'ownership_transfer_cancelled',
        'ownership',
        'active',
        'ownership',
        'Transfer request cancelled'
      );
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'ownershipTransfers/active');
  }
}

/**
 * Atomically executes Step 3 of ownership transfer:
 * 1) Updates /systemConfig/ownership to the verified accepted recipient UID & increments transferVersion
 * 2) Promotes recipient in /adminRoles/{toUid} to active super_admin
 * 3) Deletes previous owner's /adminRoles/{fromUid} entry immediately
 * 4) Marks /ownershipTransfers/active as completed
 * 5) Appends an immutable auditLogs entry
 */
export async function finalizeOwnershipTransfer(
  actor: AdminActor,
  ownership: OwnershipConfigRecord,
  transfer: OwnershipTransferRecord
): Promise<void> {
  if (actor.role !== 'super_admin' || !actor.isSoleOwner) {
    throw new Error('فقط المالك الحالي يمكنه تأكيد نقل الملكية.');
  }
  if (transfer.status !== 'accepted_by_recipient' || !transfer.toUid) {
    throw new Error('لم يتم قبول طلب النقل من المالك الجديد بعد.');
  }

  const newOwnerRoleRef = doc(db, 'adminRoles', transfer.toUid);
  const existingNewOwnerRole = await getDoc(newOwnerRoleRef);

  const batch = writeBatch(db);
  const ownershipRef = doc(db, 'systemConfig', 'ownership');
  const transferRef = doc(db, 'ownershipTransfers', 'active');
  const oldOwnerRoleRef = doc(db, 'adminRoles', actor.uid);
  const logRef = doc(db, 'auditLogs', `log-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);

  batch.update(ownershipRef, {
    ownerUid: transfer.toUid,
    ownerEmail: transfer.toEmail.toLowerCase(),
    transferVersion: ownership.transferVersion + 1,
    updatedAt: serverTimestamp(),
  });

  if (existingNewOwnerRole.exists()) {
    batch.update(newOwnerRoleRef, {
      email: transfer.toEmail.toLowerCase(),
      role: 'super_admin',
      status: 'active',
      canPublish: true,
      assignedBy: actor.uid,
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(newOwnerRoleRef, {
      uid: transfer.toUid,
      email: transfer.toEmail.toLowerCase(),
      displayName: sanitizePlainText(transfer.toEmail.split('@')[0] || 'المالك الجديد', 100),
      role: 'super_admin',
      status: 'active',
      canPublish: true,
      acceptedFromInviteId: '',
      assignedBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  batch.delete(oldOwnerRoleRef);

  batch.update(transferRef, {
    status: 'completed',
    completedAtMs: Date.now(),
    updatedAt: serverTimestamp(),
  });

  batch.set(logRef, {
    actorUid: actor.uid,
    actorEmail: actor.email.trim().toLowerCase(),
    actorRole: 'super_admin',
    action: 'ownership_transferred',
    targetType: 'ownership',
    targetId: transfer.toUid,
    targetTitle: transfer.toEmail,
    details: `Transferred from ${actor.uid} to ${transfer.toUid} (v${ownership.transferVersion + 1})`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'systemConfig/ownership');
  }
}

/* -------------------------------------------------------------------------- */
/*                               Storage Helpers                              */
/* -------------------------------------------------------------------------- */

export type UploadTaskState = SupabaseUploadState;
export type UploadProgressInfo = SupabaseUploadProgressInfo;
export type ActiveUploadHandle = SupabaseUploadHandle;

export function uploadFileToStorage(
  storagePath: string,
  fileOrBlob: File | Blob,
  contentType: string,
  onProgress?: (percent: number, info?: UploadProgressInfo) => void
): ActiveUploadHandle {
  return uploadFileToSupabaseStorage(storagePath, fileOrBlob, contentType, onProgress);
}

export interface StorageDeleteOutcome {
  deleted: boolean;
  skipped: boolean;
  error?: string;
}

/**
 * Deletes a previously stored PDF only after a new PDF has safely replaced it in Firestore
 * and only when the caller holds Admin/Super Admin deletion rights.
 */
export async function cleanupReplacedPdfPath(
  actor: AdminActor,
  oldStoragePath: string,
  newStoragePath: string
): Promise<StorageDeleteOutcome> {
  if (!canManageAdminActions(actor.role)) return { deleted: false, skipped: true };
  const cleanOld = resolveCanonicalStoragePath(oldStoragePath);
  const cleanNew = resolveCanonicalStoragePath(newStoragePath);
  if (!cleanOld || cleanOld === cleanNew) return { deleted: false, skipped: true };
  const parsed = normalizeStoragePath(cleanOld);
  if (!parsed.ok || parsed.value.category !== 'books') return { deleted: false, skipped: true };
  return safeDeleteStoragePath(parsed.value.path);
}

/**
 * Deletes a previously stored cover, barcode, or thumbnail only after its replacement is saved in Firestore
 * and only when the caller holds Admin/Super Admin deletion rights.
 * Supports both canonical `covers/{bookId}/...` and legacy `books/{bookId}/(cover|thumbs)/...`.
 */
export async function cleanupReplacedCoverPath(
  actor: AdminActor,
  oldStoragePath: string,
  newStoragePath: string
): Promise<StorageDeleteOutcome> {
  if (!canManageAdminActions(actor.role)) return { deleted: false, skipped: true };
  const cleanOld = resolveCanonicalStoragePath(oldStoragePath);
  const cleanNew = resolveCanonicalStoragePath(newStoragePath);
  if (!cleanOld || cleanOld === cleanNew) return { deleted: false, skipped: true };
  const parsed = normalizeStoragePath(cleanOld);
  if (!parsed.ok) return { deleted: false, skipped: true };
  const isCoverLocation =
    parsed.value.category === 'covers' ||
    (parsed.value.category === 'books' &&
      (parsed.value.subfolder === 'cover' || parsed.value.subfolder === 'thumbs'));
  if (!isCoverLocation) return { deleted: false, skipped: true };
  return safeDeleteStoragePath(parsed.value.path);
}

/**
 * Deletes a previously stored page image or thumbnail only after its replacement is saved in Firestore
 * and only when the caller holds Admin/Super Admin deletion rights.
 */
export async function cleanupReplacedPagePaths(
  actor: AdminActor,
  oldStoragePath: string,
  oldThumbStoragePath: string,
  newStoragePath: string,
  newThumbStoragePath: string
): Promise<StorageDeleteOutcome[]> {
  if (!canManageAdminActions(actor.role)) return [];
  const results: StorageDeleteOutcome[] = [];
  const cleanOld = resolveCanonicalStoragePath(oldStoragePath);
  const cleanNew = resolveCanonicalStoragePath(newStoragePath);
  if (cleanOld && cleanOld !== cleanNew) {
    const parsed = normalizeStoragePath(cleanOld);
    if (parsed.ok && parsed.value.category === 'books' && parsed.value.subfolder === 'pages') {
      results.push(await safeDeleteStoragePath(parsed.value.path));
    }
  }
  const cleanOldThumb = resolveCanonicalStoragePath(oldThumbStoragePath);
  const cleanNewThumb = resolveCanonicalStoragePath(newThumbStoragePath);
  if (cleanOldThumb && cleanOldThumb !== cleanNewThumb) {
    const parsed = normalizeStoragePath(cleanOldThumb);
    if (
      parsed.ok &&
      (parsed.value.category === 'covers' ||
        (parsed.value.category === 'books' && parsed.value.subfolder === 'thumbs'))
    ) {
      results.push(await safeDeleteStoragePath(parsed.value.path));
    }
  }
  return results;
}

/**
 * Deletes a previously stored Supabase author photo only after the author record is updated/deleted
 * and only when the caller holds Admin/Super Admin deletion rights.
 */
export async function cleanupReplacedAuthorPhotoUrl(
  actor: AdminActor,
  oldPhotoUrlOrPath: string,
  newPhotoUrlOrPath: string
): Promise<StorageDeleteOutcome> {
  if (!canManageAdminActions(actor.role)) return { deleted: false, skipped: true };
  const oldPath = resolveCanonicalStoragePath(oldPhotoUrlOrPath);
  const newPath = resolveCanonicalStoragePath(newPhotoUrlOrPath);
  if (!oldPath || oldPath === newPath) return { deleted: false, skipped: true };
  const parsed = normalizeStoragePath(oldPath);
  if (!parsed.ok || parsed.value.category !== 'authors') return { deleted: false, skipped: true };
  return safeDeleteStoragePath(parsed.value.path);
}

/**
 * Safely deletes a Supabase Storage object via `library-storage` Edge Function.
 * Ignores legacy Firebase/external URLs so Firestore deletions never fail during gradual migration.
 * Never swallows real deletion errors silently — returns `{ deleted: false, error }` for UI warnings.
 */
export async function safeDeleteStoragePath(storagePathOrUrl: string): Promise<StorageDeleteOutcome> {
  const canonicalPath = resolveCanonicalStoragePath(storagePathOrUrl);
  if (!canonicalPath) return { deleted: false, skipped: true };
  try {
    const deleted = await deleteFileFromSupabaseStorage(canonicalPath);
    return { deleted, skipped: !deleted };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'تعذر حذف الملف من التخزين.';
    return { deleted: false, skipped: false, error: message };
  }
}

/**
 * Hydrates fresh short-lived Signed URLs for books whose assets are stored in the private Supabase bucket.
 * Leaves legacy Firebase Storage URLs and local static paths untouched.
 */
async function hydrateBookSignedUrls(
  records: CmsBookRecord[],
  options?: { includePdf?: boolean }
): Promise<CmsBookRecord[]> {
  if (records.length === 0) return records;
  const includePdf = options?.includePdf ?? true;
  const paths: string[] = [];
  for (const r of records) {
    const coverPath = resolveCanonicalStoragePath(r.coverStoragePath)
      || extractSupabaseStoragePathFromUrl(r.coverUrl);
    const thumbPath = resolveCanonicalStoragePath(r.coverThumbStoragePath)
      || extractSupabaseStoragePathFromUrl(r.coverThumbUrl);
    const pdfPath = includePdf
      ? (resolveCanonicalStoragePath(r.pdfStoragePath)
        || extractSupabaseStoragePathFromUrl(r.pdfUrl))
      : '';
    const barcodePath = resolveCanonicalStoragePath(r.isbnBarcodeStoragePath || '')
      || extractSupabaseStoragePathFromUrl(r.isbnBarcodeUrl || '');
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
  const signedMap = await signSupabaseReadUrls(paths);

  return records.map((r) => {
    const coverPath = resolveCanonicalStoragePath(r.coverStoragePath)
      || extractSupabaseStoragePathFromUrl(r.coverUrl);
    const thumbPath = resolveCanonicalStoragePath(r.coverThumbStoragePath)
      || extractSupabaseStoragePathFromUrl(r.coverThumbUrl);
    const pdfPath = includePdf
      ? (resolveCanonicalStoragePath(r.pdfStoragePath)
        || extractSupabaseStoragePathFromUrl(r.pdfUrl))
      : '';
    const barcodePath = resolveCanonicalStoragePath(r.isbnBarcodeStoragePath || '')
      || extractSupabaseStoragePathFromUrl(r.isbnBarcodeUrl || '');
    return {
      ...r,
      coverUrl: coverPath ? (signedMap.get(coverPath) || '') : r.coverUrl,
      coverThumbUrl: thumbPath ? (signedMap.get(thumbPath) || '') : r.coverThumbUrl,
      // Public catalog hydration must never retain a stale/legacy PDF URL.
      // Private PDF URLs are hydrated only on the authorized book-content path.
      // Paid books must never fall back to an unsigned legacy/local URL when signing is denied.
      pdfUrl: includePdf
        ? (pdfPath
          ? (signedMap.get(pdfPath) || '')
          : (r.isPaid ? '' : r.pdfUrl))
        : '',
      isbnBarcodeUrl: barcodePath ? (signedMap.get(barcodePath) || '') : r.isbnBarcodeUrl,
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
    const imgPath = resolveCanonicalStoragePath(p.storagePath)
      || extractSupabaseStoragePathFromUrl(p.imageUrl);
    const thumbPath = resolveCanonicalStoragePath(p.thumbStoragePath)
      || extractSupabaseStoragePathFromUrl(p.thumbUrl);
    if (imgPath) paths.push(imgPath);
    if (thumbPath) paths.push(thumbPath);
  }
  if (paths.length === 0) {
    if (isPaidBook) {
      return pages.map((p) => ({ ...p, imageUrl: '', thumbUrl: '' }));
    }
    return pages;
  }
  const signedMap = await signSupabaseReadUrls(paths);

  return pages.map((p) => {
    const imgPath = resolveCanonicalStoragePath(p.storagePath)
      || extractSupabaseStoragePathFromUrl(p.imageUrl);
    const thumbPath = resolveCanonicalStoragePath(p.thumbStoragePath)
      || extractSupabaseStoragePathFromUrl(p.thumbUrl);
    return {
      ...p,
      imageUrl: imgPath ? (signedMap.get(imgPath) || '') : (isPaidBook ? '' : p.imageUrl),
      thumbUrl: thumbPath ? (signedMap.get(thumbPath) || '') : (isPaidBook ? '' : p.thumbUrl),
    };
  });
}

async function hydrateAuthorsSignedUrls(authors: CmsAuthorRecord[]): Promise<CmsAuthorRecord[]> {
  if (authors.length === 0) return authors;
  const paths: string[] = [];
  for (const a of authors) {
    const photoPath = resolveCanonicalStoragePath(a.photoStoragePath || '')
      || extractSupabaseStoragePathFromUrl(a.photoUrl)
      || (isSupabaseStoragePath(a.photoUrl) ? a.photoUrl.trim() : '');
    if (photoPath) paths.push(photoPath);
  }
  if (paths.length === 0) return authors;
  const signedMap = await signSupabaseReadUrls(paths);

  return authors.map((a) => {
    const photoPath = resolveCanonicalStoragePath(a.photoStoragePath || '')
      || extractSupabaseStoragePathFromUrl(a.photoUrl)
      || (isSupabaseStoragePath(a.photoUrl) ? a.photoUrl.trim() : '');
    return {
      ...a,
      photoStoragePath: photoPath || a.photoStoragePath || '',
      // Never return an expired signed URL when refresh failed.
      photoUrl: photoPath ? (signedMap.get(photoPath) || '') : a.photoUrl,
    };
  });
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
  let canvas: HTMLCanvasElement | null = null;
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

    canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('تعذر تجهيز Canvas.');
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const targetCanvas = canvas;
    const blob = await new Promise<Blob | null>((resolve) =>
      targetCanvas.toBlob(resolve, 'image/webp', quality)
    );
    if (blob) return blob;

    // Fallback to JPEG if WebP encoding unsupported
    const jpegBlob = await new Promise<Blob | null>((resolve) =>
      targetCanvas.toBlob(resolve, 'image/jpeg', 0.84)
    );
    if (!jpegBlob) throw new Error('تعذر ضغط الصورة المصغرة.');
    return jpegBlob;
  } finally {
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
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
      typeof data.badgeNewUntilMs === 'number' && Number.isFinite(data.badgeNewUntilMs) && data.badgeNewUntilMs > 0
        ? Math.floor(data.badgeNewUntilMs)
        : 0,
    promoEnabled: Boolean(data.promoEnabled),
    promoLabel: String(data.promoLabel || '').slice(0, 40),
    promoPrice:
      typeof data.promoPrice === 'number' && Number.isFinite(data.promoPrice)
        ? Math.max(0, Math.min(100000, Math.round(data.promoPrice * 100) / 100))
        : 0,
    promoStartsAtMs:
      typeof data.promoStartsAtMs === 'number' && Number.isFinite(data.promoStartsAtMs) && data.promoStartsAtMs > 0
        ? Math.floor(data.promoStartsAtMs)
        : 0,
    promoEndsAtMs:
      typeof data.promoEndsAtMs === 'number' && Number.isFinite(data.promoEndsAtMs) && data.promoEndsAtMs > 0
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
        publicCatalogCache = { value: [], expiresAt: Date.now() + PUBLIC_SIGNED_IMAGE_CACHE_TTL_MS };
        return [];
      }

      const rawRecords = snap.docs.map((d) =>
        mapDocToCmsBook(d.id, d.data() as Record<string, unknown>)
      );
      const records = await hydrateBookSignedUrls(rawRecords, { includePdf: false });
      const expiresAt = Date.now() + PUBLIC_SIGNED_IMAGE_CACHE_TTL_MS;
      for (const rec of records) {
        if (!rec.isPaid) {
          publicBookRecordsCache.set(rec.id, { value: rec, expiresAt });
        }
      }

      // Lazy-load pages and chapters only when a reader actually opens a book,
      // preventing hundreds of unnecessary Firestore reads on every library visit.
      const entries = records.map((rec) => convertCmsBookToLibraryEntry(rec, [], []));
      publicCatalogCache = { value: entries, expiresAt };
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

/**
 * Lazily fetches a published public book's pages and chapters when the reader opens it.
 * Uses strictly public in-memory caching and never caches access entitlements.
 */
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
            expiresAt: Date.now() + PUBLIC_SIGNED_IMAGE_CACHE_TTL_MS,
          });
        }
      }

      if (record.status !== 'published') {
        const entry = convertCmsBookToLibraryEntry(record, [], []);
        publicBookContentCache.set(safeId, {
          value: entry,
          expiresAt: Date.now() + PUBLIC_SIGNED_IMAGE_CACHE_TTL_MS,
        });
        return entry;
      }

      const [pages, chapters] = await Promise.all([
        listBookPages(safeId, { useCache: useCache && !record.isPaid, isPaid: Boolean(record.isPaid) }),
        listBookChapters(safeId, { useCache: useCache && !record.isPaid }),
      ]);
      const entry = convertCmsBookToLibraryEntry(record, pages, chapters);
      if (!record.isPaid) {
        publicBookContentCache.set(safeId, {
          value: entry,
          expiresAt: Date.now() + PUBLIC_SIGNED_IMAGE_CACHE_TTL_MS,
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

export async function listAllCatalogBooks(): Promise<CmsBookRecord[]> {
  const path = 'books';
  try {
    const snap = await getDocs(query(collection(db, 'books'), limit(200)));
    const sorted = snap.docs
      .map((d) => mapDocToCmsBook(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => a.sortOrder - b.sortOrder || b.updatedAtMs - a.updatedAtMs);
    return await hydrateBookSignedUrls(sorted);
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
    const [hydrated] = await hydrateBookSignedUrls([
      mapDocToCmsBook(snap.id, snap.data() as Record<string, unknown>),
    ]);
    return hydrated;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

const CATALOG_BOOK_REQUIRED_KEYS = [
  'id', 'slug', 'orderNumber', 'sortOrder', 'status', 'featuredOnHome',
  'offlineEnabled', 'title', 'subtitle', 'author', 'publisher', 'category',
  'keywords', 'summary', 'year', 'edition', 'city', 'language', 'isbn',
  'depositNumber', 'totalPages', 'printedPagesCount', 'coverUrl',
  'coverThumbUrl', 'coverStoragePath', 'coverThumbStoragePath', 'pdfUrl',
  'pdfStoragePath', 'pdfFilename', 'wordmarkDarkUrl', 'wordmarkLightUrl',
  'themeKey', 'scheduledPublishAt', 'createdBy', 'createdAt', 'updatedAt',
] as const;

const CATALOG_BOOK_ALLOWED_KEYS = new Set<string>([
  ...CATALOG_BOOK_REQUIRED_KEYS,
  'showPdfDownload',
  'showShareQr',
  'isPaid',
  'price',
  'currency',
  'whatsappNumber',
  'badgeNewEnabled',
  'badgeNewUntilMs',
  'promoEnabled',
  'promoLabel',
  'promoPrice',
  'promoStartsAtMs',
  'promoEndsAtMs',
  'isbnBarcodeUrl',
  'isbnBarcodeStoragePath',
  'customColor',
]);

function isFirestoreTimestampLike(val: unknown): boolean {
  return (
    val instanceof Timestamp ||
    (typeof val === 'object' && val !== null && typeof (val as { toMillis?: unknown }).toMillis === 'function')
  );
}

function checkSafeUrlRule(val: unknown): boolean {
  return (
    typeof val === 'string' &&
    val.length <= 1000 &&
    (val === '' || /^https:\/\/.*$/.test(val) || /^\.\/.*$/.test(val) || /^\/.*$/.test(val))
  );
}

/**
 * Logs non-sensitive rule-check diagnostics (key names, types, lengths, predicate booleans only)
 * when a CatalogBook update fails, without ever logging emails, UIDs, URLs, or text content.
 */
function logCatalogBookRuleDiagnostics(
  source: 'saveCatalogBook' | 'updateCatalogBookStatus' | 'updateCatalogBookFeatured',
  bookId: string,
  actor: AdminActor,
  existingData: Record<string, unknown> | null,
  patch: Record<string, unknown>,
  rawError?: unknown
): void {
  try {
    const merged: Record<string, unknown> = { ...(existingData ?? {}), ...patch };
    const failedChecks: string[] = [];
    const addedKeys = Object.keys(patch).filter(
      (k) => !existingData || !(k in existingData)
    );
    const errorCode = String((rawError as { code?: unknown } | null)?.code || 'unknown');

    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(bookId)) failedChecks.push('bookId:invalid');
    if (!['super_admin', 'admin', 'editor'].includes(actor.role)) {
      failedChecks.push(`actorRole:${actor.role}`);
    }

    const keys = Object.keys(merged);
    const missingRequired = CATALOG_BOOK_REQUIRED_KEYS.filter((k) => !(k in merged));
    const extraKeys = keys.filter((k) => !CATALOG_BOOK_ALLOWED_KEYS.has(k));
    if (missingRequired.length > 0) failedChecks.push(`hasAll:missing(${missingRequired.join(',')})`);
    if (extraKeys.length > 0) failedChecks.push(`hasOnly:extra(${extraKeys.join(',')})`);

    if (merged.id !== bookId) failedChecks.push('id:mismatch');
    if (typeof merged.slug !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(merged.slug)) {
      failedChecks.push(`slug:${typeof merged.slug}`);
    }
    if (typeof merged.orderNumber !== 'string' || merged.orderNumber.length > 12) {
      failedChecks.push(`orderNumber:${typeof merged.orderNumber}`);
    }
    if (
      typeof merged.sortOrder !== 'number' ||
      !Number.isInteger(merged.sortOrder) ||
      merged.sortOrder < 0 ||
      merged.sortOrder > 10000
    ) {
      failedChecks.push(`sortOrder:${typeof merged.sortOrder}:${String(merged.sortOrder)}`);
    }
    if (
      typeof merged.status !== 'string' ||
      !['draft', 'published', 'coming-soon', 'archived'].includes(merged.status)
    ) {
      failedChecks.push(`status:${String(merged.status)}`);
    }
    if (typeof merged.featuredOnHome !== 'boolean') failedChecks.push('featuredOnHome:notBool');
    if (typeof merged.offlineEnabled !== 'boolean') failedChecks.push('offlineEnabled:notBool');
    if ('showPdfDownload' in merged && typeof merged.showPdfDownload !== 'boolean') {
      failedChecks.push(`showPdfDownload:${typeof merged.showPdfDownload}`);
    }
    if ('showShareQr' in merged && typeof merged.showShareQr !== 'boolean') {
      failedChecks.push(`showShareQr:${typeof merged.showShareQr}`);
    }
    if ('isPaid' in merged && typeof merged.isPaid !== 'boolean') {
      failedChecks.push(`isPaid:${typeof merged.isPaid}`);
    }
    if (
      'price' in merged &&
      (typeof merged.price !== 'number' || !Number.isFinite(merged.price) || merged.price < 0 || merged.price > 100000)
    ) {
      failedChecks.push(`price:${typeof merged.price}:${String(merged.price)}`);
    }
    if ('currency' in merged && (typeof merged.currency !== 'string' || merged.currency.length > 12)) {
      failedChecks.push(`currency:${typeof merged.currency}`);
    }
    if (
      'whatsappNumber' in merged &&
      (typeof merged.whatsappNumber !== 'string' ||
        merged.whatsappNumber.length > 20 ||
        (merged.whatsappNumber !== '' && !/^\d{8,15}$/.test(merged.whatsappNumber)))
    ) {
      failedChecks.push('whatsappNumber:invalid');
    }
    if ('badgeNewEnabled' in merged && typeof merged.badgeNewEnabled !== 'boolean') {
      failedChecks.push('badgeNewEnabled:notBool');
    }
    if (
      'badgeNewUntilMs' in merged &&
      (typeof merged.badgeNewUntilMs !== 'number' || !Number.isInteger(merged.badgeNewUntilMs) || merged.badgeNewUntilMs < 0)
    ) {
      failedChecks.push(`badgeNewUntilMs:${typeof merged.badgeNewUntilMs}`);
    }
    if ('promoEnabled' in merged && typeof merged.promoEnabled !== 'boolean') {
      failedChecks.push('promoEnabled:notBool');
    }
    if ('promoLabel' in merged && (typeof merged.promoLabel !== 'string' || merged.promoLabel.length > 40)) {
      failedChecks.push('promoLabel:invalid');
    }
    if (
      'promoPrice' in merged &&
      (typeof merged.promoPrice !== 'number' || !Number.isFinite(merged.promoPrice) || merged.promoPrice < 0 || merged.promoPrice > 100000)
    ) {
      failedChecks.push(`promoPrice:${typeof merged.promoPrice}`);
    }
    if (
      'promoStartsAtMs' in merged &&
      (typeof merged.promoStartsAtMs !== 'number' || !Number.isInteger(merged.promoStartsAtMs) || merged.promoStartsAtMs < 0)
    ) {
      failedChecks.push(`promoStartsAtMs:${typeof merged.promoStartsAtMs}`);
    }
    if (
      'promoEndsAtMs' in merged &&
      (typeof merged.promoEndsAtMs !== 'number' || !Number.isInteger(merged.promoEndsAtMs) || merged.promoEndsAtMs < 0)
    ) {
      failedChecks.push(`promoEndsAtMs:${typeof merged.promoEndsAtMs}`);
    }
    if (merged.isPaid === true && merged.pdfUrl !== '') {
      failedChecks.push('paidBook:nonEmptyPdfUrl');
    }
    if (typeof merged.title !== 'string' || merged.title.length < 1 || merged.title.length > 180) {
      failedChecks.push(`title:len=${typeof merged.title === 'string' ? merged.title.length : typeof merged.title}`);
    }
    if (typeof merged.subtitle !== 'string' || merged.subtitle.length > 240) {
      failedChecks.push(`subtitle:len=${typeof merged.subtitle === 'string' ? merged.subtitle.length : typeof merged.subtitle}`);
    }
    if (typeof merged.author !== 'string' || merged.author.length < 1 || merged.author.length > 140) {
      failedChecks.push(`author:len=${typeof merged.author === 'string' ? merged.author.length : typeof merged.author}`);
    }
    if (typeof merged.publisher !== 'string' || merged.publisher.length > 140) {
      failedChecks.push('publisher:invalid');
    }
    if (typeof merged.category !== 'string' || merged.category.length > 120) {
      failedChecks.push('category:invalid');
    }
    if (!Array.isArray(merged.keywords) || merged.keywords.length > 20) {
      failedChecks.push('keywords:invalid');
    } else if (
      merged.keywords.length > 0 &&
      (typeof merged.keywords[0] !== 'string' || merged.keywords[0].length > 60)
    ) {
      failedChecks.push('keywords[0]:invalid');
    }
    if (typeof merged.summary !== 'string' || merged.summary.length > 2000) {
      failedChecks.push(`summary:len=${typeof merged.summary === 'string' ? merged.summary.length : typeof merged.summary}`);
    }
    for (const [k, max] of [
      ['year', 40],
      ['edition', 60],
      ['city', 80],
      ['language', 32],
      ['isbn', 40],
      ['depositNumber', 60],
      ['coverStoragePath', 400],
      ['coverThumbStoragePath', 400],
      ['pdfStoragePath', 400],
      ['pdfFilename', 180],
      ['scheduledPublishAt', 64],
      ['createdBy', 128],
    ] as const) {
      const v = merged[k];
      if (typeof v !== 'string' || v.length > max) {
        failedChecks.push(`${k}:${typeof v === 'string' ? `len=${v.length}` : typeof v}`);
      }
    }
    for (const k of ['totalPages', 'printedPagesCount'] as const) {
      const v = merged[k];
      if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > 2000) {
        failedChecks.push(`${k}:${typeof v}:${String(v)}`);
      }
    }
    for (const k of ['coverUrl', 'coverThumbUrl', 'pdfUrl', 'wordmarkDarkUrl', 'wordmarkLightUrl'] as const) {
      if (!checkSafeUrlRule(merged[k])) {
        const v = merged[k];
        failedChecks.push(`${k}:isSafeUrl(type=${typeof v},len=${typeof v === 'string' ? v.length : -1})`);
      }
    }
    if ('isbnBarcodeUrl' in merged && !checkSafeUrlRule(merged.isbnBarcodeUrl)) {
      const v = merged.isbnBarcodeUrl;
      failedChecks.push(`isbnBarcodeUrl:isSafeUrl(type=${typeof v},len=${typeof v === 'string' ? v.length : -1})`);
    }
    if (
      'isbnBarcodeStoragePath' in merged &&
      (typeof merged.isbnBarcodeStoragePath !== 'string' || merged.isbnBarcodeStoragePath.length > 400)
    ) {
      failedChecks.push('isbnBarcodeStoragePath:invalid');
    }
    if (
      typeof merged.themeKey !== 'string' ||
      !['brass', 'lapis', 'cedar'].includes(merged.themeKey)
    ) {
      failedChecks.push(`themeKey:${String(merged.themeKey)}`);
    }
    if (
      'customColor' in merged &&
      (typeof merged.customColor !== 'string' || !/^$|^#[0-9a-fA-F]{6}$/.test(merged.customColor))
    ) {
      failedChecks.push('customColor:invalid');
    }
    if (!existingData) {
      failedChecks.push('existingDoc:missingOrUnloaded');
    } else {
      if (existingData.id !== merged.id) failedChecks.push('immutable:id');
      if (existingData.createdBy !== merged.createdBy) failedChecks.push('immutable:createdBy');
      if (!isFirestoreTimestampLike(existingData.createdAt)) {
        failedChecks.push(`createdAt:${typeof existingData.createdAt}`);
      }
      if (actor.role === 'editor' && (existingData.status === 'archived' || merged.status === 'archived')) {
        failedChecks.push('editor:archivedTransition');
      }
      if (
        actor.role === 'editor' &&
        !actor.canPublish &&
        existingData.status !== merged.status &&
        !(
          ['draft', 'coming-soon'].includes(String(existingData.status)) &&
          ['draft', 'coming-soon'].includes(String(merged.status))
        )
      ) {
        failedChecks.push('editor:cannotPublishStatusChange');
      }
    }

    console.error('[Firestore CatalogBook rule check]', {
      source,
      bookId,
      databaseId: firebaseConfig.firestoreDatabaseId,
      errorCode,
      errorMessage: rawError instanceof Error ? rawError.message.slice(0, 200) : '',
      actorRole: actor.role,
      actorCanPublish: Boolean(actor.canPublish),
      actorIsSoleOwner: Boolean(actor.isSoleOwner),
      existingKeyCount: existingData ? Object.keys(existingData).length : null,
      existingStatus: existingData && typeof existingData.status === 'string' ? existingData.status : null,
      targetStatus: typeof patch.status === 'string' ? patch.status : null,
      patchKeys: Object.keys(patch),
      changedKeys: existingData
        ? Object.keys(patch).filter((k) => {
            if (k === 'updatedAt') return false;
            return JSON.stringify(existingData[k]) !== JSON.stringify(patch[k]);
          })
        : [],
      addedKeys,
      failedChecks,
    });
  } catch {
    // Never let diagnostics mask the original Firestore error
  }
}

function formatCatalogBookWriteError(
  error: unknown,
  actor: AdminActor,
  targetStatus: CmsBookStatus,
  previousStatus?: string
): string {
  const code = String((error as { code?: unknown } | null)?.code || '').toLowerCase();
  const message = error instanceof Error ? error.message : '';

  if (code === 'permission-denied' || /missing or insufficient permissions/i.test(message)) {
    if (actor.role === 'editor' && (targetStatus === 'archived' || previousStatus === 'archived')) {
      return 'ليس لدى دور المحرر صلاحية أرشفة الكتب أو تعديل كتاب مؤرشف. يتطلب هذا الإجراء صلاحية مدير أو المالك.';
    }
    if (
      actor.role === 'editor' &&
      !actor.canPublish &&
      previousStatus &&
      previousStatus !== targetStatus &&
      !(['draft', 'coming-soon'].includes(previousStatus) && ['draft', 'coming-soon'].includes(targetStatus))
    ) {
      return 'لا تملك صلاحية تغيير حالة النشر لهذا الكتاب. يتطلب هذا الإجراء صلاحية النشر أو مدير.';
    }
    return `رفضت قاعدة البيانات حفظ الحالة «${STATUS_LABELS_AR[targetStatus]}» (permission-denied). تحقّق من صلاحيات الحساب ومطابقة قواعد Firestore المنشورة مع الكود الحالي.`;
  }

  if (code === 'unavailable' || code === 'deadline-exceeded') {
    return 'تعذر الاتصال بقاعدة البيانات حالياً. تحقّق من الإنترنت وأعد المحاولة.';
  }

  if (code === 'invalid-argument') {
    return 'بعض بيانات الكتاب غير صالحة للحفظ. راجع الحقول وأعد المحاولة.';
  }

  if (code === 'not-found') {
    return 'تعذر العثور على سجل الكتاب في قاعدة البيانات.';
  }

  if (message && !/^تعذر إتمام العملية\./.test(message)) {
    return message;
  }

  return 'تعذر إتمام العملية. يرجى المحاولة مرة أخرى.';
}

function buildEffectiveCatalogPayload(
  payload: Record<string, unknown>,
  existingData: Record<string, unknown> | null
): Record<string, unknown> {
  const optionalEmptyOmitKeys = [
    'whatsappNumber',
    'customColor',
    'isbnBarcodeUrl',
    'isbnBarcodeStoragePath',
    'promoLabel',
  ] as const;

  const optionalFalseOmitKeys = [
    'badgeNewEnabled',
    'promoEnabled',
  ] as const;

  const optionalZeroOmitKeys = [
    'badgeNewUntilMs',
    'promoPrice',
    'promoStartsAtMs',
    'promoEndsAtMs',
  ] as const;

  const cleaned: Record<string, unknown> = { ...payload };
  for (const key of optionalEmptyOmitKeys) {
    const val = cleaned[key];
    const alreadyExists = Boolean(existingData && key in existingData);
    if (val === '' && !alreadyExists) {
      delete cleaned[key];
    }
  }
  for (const key of optionalFalseOmitKeys) {
    const alreadyExists = Boolean(existingData && key in existingData);
    if (cleaned[key] === false && !alreadyExists) {
      delete cleaned[key];
    }
  }
  for (const key of optionalZeroOmitKeys) {
    const alreadyExists = Boolean(existingData && key in existingData);
    if (cleaned[key] === 0 && !alreadyExists) {
      delete cleaned[key];
    }
  }
  // Never invent pricing keys on legacy free books where they were absent —
  // prevents false pricingFieldsUnchanged() permission-denied errors for admins/editors.
  if (existingData && existingData.isPaid !== true && cleaned.isPaid !== true) {
    for (const key of ['isPaid', 'price', 'currency'] as const) {
      if (!(key in existingData)) {
        delete cleaned[key];
      }
    }
  }
  return cleaned;
}

async function refreshCatalogBookWriterAuth(actor: AdminActor): Promise<void> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('انتهت جلسة تسجيل الدخول. سجّل الدخول مجدداً ثم أعد حفظ الكتاب.');
  }

  if (user.uid !== actor.uid) {
    throw new Error('تغيّر حساب تسجيل الدخول. أعد تحميل لوحة الإدارة ثم حاول الحفظ مجدداً.');
  }

  await user.reload();
  const tokenResult = await user.getIdTokenResult(true);
  const tokenUid = typeof tokenResult.claims.sub === 'string' ? tokenResult.claims.sub : '';
  const tokenEmailVerified = tokenResult.claims.email_verified === true;

  if (user.uid !== actor.uid || tokenUid !== actor.uid) {
    throw new Error('تعذر مطابقة حساب Firebase الحالي مع منفذ عملية الحفظ. أعد تحميل لوحة الإدارة.');
  }

  if (user.emailVerified !== true || !tokenEmailVerified) {
    throw new Error('Firebase لم يؤكد توثيق البريد في رمز الدخول الحالي. حدّث جلسة الدخول ثم أعد المحاولة.');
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
  const coverStoragePath = resolveCanonicalStoragePath(book.coverStoragePath)
    || resolveCanonicalStoragePath(book.coverUrl)
    || sanitizeStoragePath(book.coverStoragePath);
  const coverThumbStoragePath = resolveCanonicalStoragePath(book.coverThumbStoragePath)
    || resolveCanonicalStoragePath(book.coverThumbUrl)
    || sanitizeStoragePath(book.coverThumbStoragePath);
  const isbnBarcodeStoragePath = resolveCanonicalStoragePath(book.isbnBarcodeStoragePath || '')
    || resolveCanonicalStoragePath(book.isbnBarcodeUrl || '')
    || sanitizeStoragePath(book.isbnBarcodeStoragePath || '');

  const payload = {
    id: safeId,
    slug: sanitizeSlug(book.slug || safeId, safeId),
    orderNumber: sanitizePlainText(book.orderNumber || '01', 12) || '01',
    sortOrder: Math.max(0, Math.min(10000, Math.floor(book.sortOrder || 0))),
    status: book.status,
    featuredOnHome: Boolean(book.featuredOnHome),
    offlineEnabled: Boolean(book.offlineEnabled),
    showPdfDownload: book.showPdfDownload !== false,
    showShareQr: book.showShareQr !== false,
    isPaid: Boolean(book.isPaid),
    price: book.isPaid
      ? Math.max(
          0,
          Math.min(
            100000,
            Math.round((Number.isFinite(Number(book.price)) ? Number(book.price) : 0) * 100) / 100
          )
        )
      : 0,
    currency:
      sanitizePlainText(String(book.currency || 'SAR').trim().toUpperCase(), 12) || 'SAR',
    whatsappNumber: (() => {
      const digits = String(book.whatsappNumber || '').replace(/\D/g, '');
      return digits.length >= 8 && digits.length <= 15 ? digits : '';
    })(),
    badgeNewEnabled: Boolean(book.badgeNewEnabled),
    badgeNewUntilMs:
      typeof book.badgeNewUntilMs === 'number' && Number.isFinite(book.badgeNewUntilMs) && book.badgeNewUntilMs > 0
        ? Math.floor(book.badgeNewUntilMs)
        : 0,
    promoEnabled: Boolean(book.promoEnabled),
    promoLabel: sanitizePlainText(book.promoLabel || '', 40),
    promoPrice:
      book.isPaid && typeof book.promoPrice === 'number' && Number.isFinite(book.promoPrice)
        ? Math.max(0, Math.min(100000, Math.round(book.promoPrice * 100) / 100))
        : 0,
    promoStartsAtMs:
      typeof book.promoStartsAtMs === 'number' && Number.isFinite(book.promoStartsAtMs) && book.promoStartsAtMs > 0
        ? Math.floor(book.promoStartsAtMs)
        : 0,
    promoEndsAtMs:
      typeof book.promoEndsAtMs === 'number' && Number.isFinite(book.promoEndsAtMs) && book.promoEndsAtMs > 0
        ? Math.floor(book.promoEndsAtMs)
        : 0,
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
    isbnBarcodeUrl: isbnBarcodeStoragePath ? '' : sanitizeUrl(book.isbnBarcodeUrl || ''),
    isbnBarcodeStoragePath,
    depositNumber: sanitizePlainText(book.depositNumber, 60),
    totalPages: Math.max(0, Math.min(2000, Math.floor(book.totalPages || 0))),
    printedPagesCount: Math.max(0, Math.min(2000, Math.floor(book.printedPagesCount || 0))),
    coverUrl: coverStoragePath ? '' : sanitizeUrl(book.coverUrl),
    coverThumbUrl: coverThumbStoragePath ? '' : sanitizeUrl(book.coverThumbUrl),
    coverStoragePath,
    coverThumbStoragePath,
    pdfUrl: (() => {
      // Paid books must never persist raw external/legacy or signed PDF URLs;
      // read URLs are always minted dynamically on verified entitlement checks.
      if (book.isPaid) return '';
      const cleanPdfStoragePath = sanitizeStoragePath(book.pdfStoragePath);
      const rawPdfUrl = sanitizeUrl(book.pdfUrl);
      if (
        cleanPdfStoragePath &&
        (extractSupabaseStoragePathFromUrl(rawPdfUrl) ||
          rawPdfUrl.includes('/storage/v1/object/sign/'))
      ) {
        return '';
      }
      return rawPdfUrl;
    })(),
    pdfStoragePath: sanitizeStoragePath(book.pdfStoragePath),
    pdfFilename: sanitizePlainText(book.pdfFilename, 180),
    wordmarkDarkUrl: sanitizeUrl(book.wordmarkDarkUrl),
    wordmarkLightUrl: sanitizeUrl(book.wordmarkLightUrl),
    themeKey: book.themeKey,
    customColor: normalizeHexColor(book.customColor || ''),
    scheduledPublishAt: sanitizePlainText(book.scheduledPublishAt, 64),
    createdBy: isNew ? actor.uid : book.createdBy || actor.uid,
    updatedAt: serverTimestamp(),
  };

  const path = `books/${safeId}`;
  const docRef = doc(db, 'books', safeId);
  let loadedExistingData: Record<string, unknown> | null = null;
  let effectivePatch: Record<string, unknown> = payload;
  let saveStage = 'prepare';

  try {
    saveStage = 'refresh-auth';
    await refreshCatalogBookWriterAuth(actor);

    if (isNew) {
      saveStage = 'check-existing-book';
      const existingNew = await getDoc(docRef);
      if (existingNew.exists()) {
        throw new Error('يوجد كتاب مسجل بالفعل بهذا المعرّف. اختر معرّفاً مختلفاً أو قم بتحرير الكتاب الموجود.');
      }
      saveStage = 'create-book';
      const createPayload = buildEffectiveCatalogPayload(
        {
          ...payload,
          createdAt: serverTimestamp(),
        },
        null
      );
      effectivePatch = createPayload;
      await setDoc(docRef, createPayload);
    } else {
      saveStage = 'read-existing-book';
      const existing = await getDoc(docRef);
      if (!existing.exists()) {
        saveStage = 'create-book-from-edit';
        const createPayload = buildEffectiveCatalogPayload(
          {
            ...payload,
            createdBy: actor.uid,
            createdAt: serverTimestamp(),
          },
          null
        );
        effectivePatch = createPayload;
        await setDoc(docRef, createPayload);
      } else {
        const existingData = existing.data() as Record<string, unknown>;
        loadedExistingData = existingData;
        const preservedCreatedBy =
          typeof existingData.createdBy === 'string' ? existingData.createdBy : actor.uid;
        const preservePaidContentRefs =
          existingData.isPaid === true && actor.role !== 'super_admin';
        effectivePatch = buildEffectiveCatalogPayload(
          {
            ...payload,
            createdBy: preservedCreatedBy,
            ...(preservePaidContentRefs
              ? {
                  pdfStoragePath: String(existingData.pdfStoragePath || ''),
                  pdfUrl: String(existingData.pdfUrl || ''),
                  pdfFilename: String(existingData.pdfFilename || ''),
                  totalPages:
                    typeof existingData.totalPages === 'number'
                      ? Math.floor(existingData.totalPages)
                      : 0,
                  printedPagesCount:
                    typeof existingData.printedPagesCount === 'number'
                      ? Math.floor(existingData.printedPagesCount)
                      : 0,
                }
              : {}),
          },
          existingData
        );
        // Editors/admins may update paid-book metadata, but cannot replace or detach its protected content
        // or alter its pricing/discount fields.
        if (Boolean(existingData.isPaid) && actor.role !== 'super_admin') {
          effectivePatch = {
            ...effectivePatch,
            isPaid: true,
            price: typeof existingData.price === 'number' ? existingData.price : 0,
            currency: typeof existingData.currency === 'string' ? existingData.currency : '',
            whatsappNumber: String(existingData.whatsappNumber || ''),
            promoEnabled: Boolean(existingData.promoEnabled),
            promoPrice: typeof existingData.promoPrice === 'number' ? existingData.promoPrice : 0,
            promoStartsAtMs:
              typeof existingData.promoStartsAtMs === 'number' ? Math.floor(existingData.promoStartsAtMs) : 0,
            promoEndsAtMs:
              typeof existingData.promoEndsAtMs === 'number' ? Math.floor(existingData.promoEndsAtMs) : 0,
            pdfStoragePath: String(existingData.pdfStoragePath || ''),
            pdfUrl: String(existingData.pdfUrl || ''),
            pdfFilename: String(existingData.pdfFilename || ''),
            totalPages: Number(existingData.totalPages || 0),
            printedPagesCount: Number(existingData.printedPagesCount || 0),
          };
        }
        saveStage = 'update-book';
        await updateDoc(docRef, effectivePatch);
      }
    }
    invalidatePublicCatalogCache(safeId);
    saveStage = 'write-audit-log';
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
    console.error('[CatalogBook save failure stage]', {
      stage: saveStage,
      targetStatus: book.status,
      previousStatus: loadedExistingData ? String(loadedExistingData.status || '') : null,
      code: (error as { code?: string })?.code || 'unknown',
    });
    if (loadedExistingData) {
      logCatalogBookRuleDiagnostics('saveCatalogBook', safeId, actor, loadedExistingData, effectivePatch, error);
    }
    try {
      handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
    } catch {
      throw new Error(
        formatCatalogBookWriteError(
          error,
          actor,
          book.status,
          loadedExistingData ? String(loadedExistingData.status || '') : undefined
        )
      );
    }
  }
}

export async function updateCatalogBookStatus(
  actor: AdminActor,
  book: CmsBookRecord,
  newStatus: CmsBookStatus
): Promise<void> {
  const path = `books/${book.id}`;
  const patch = {
    status: newStatus,
    updatedAt: serverTimestamp(),
  };
  let previousStatus: string | undefined = book.status;
  try {
    await refreshCatalogBookWriterAuth(actor);
    await updateDoc(doc(db, 'books', book.id), patch);
    invalidatePublicCatalogCache(book.id);
    await writeAuditLog(
      actor,
      `book_${newStatus}`,
      'book',
      book.id,
      book.title,
      `Changed status from ${book.status} to ${newStatus}`,
      { result: 'success', previousValue: book.status, nextValue: newStatus }
    );
  } catch (error) {
    if (!isFirestoreQuotaError(error) && !isFirestoreNetworkError(error)) {
      try {
        const snap = await getDoc(doc(db, 'books', book.id));
        const existingData = snap.exists() ? (snap.data() as Record<string, unknown>) : null;
        if (existingData && typeof existingData.status === 'string') {
          previousStatus = existingData.status;
        }
        logCatalogBookRuleDiagnostics(
          'updateCatalogBookStatus',
          book.id,
          actor,
          existingData,
          patch,
          error
        );
      } catch {
        // Ignore diagnostic read failure
      }
    }
    try {
      handleFirestoreError(error, OperationType.UPDATE, path);
    } catch {
      throw new Error(formatCatalogBookWriteError(error, actor, newStatus, previousStatus));
    }
  }
}

export async function updateCatalogBookFeatured(
  actor: AdminActor,
  book: CmsBookRecord,
  featured: boolean
): Promise<void> {
  const path = `books/${book.id}`;
  const patch = {
    featuredOnHome: featured,
    updatedAt: serverTimestamp(),
  };
  try {
    await updateDoc(doc(db, 'books', book.id), patch);
    invalidatePublicCatalogCache(book.id);
    await writeAuditLog(
      actor,
      featured ? 'book_featured' : 'book_unfeatured',
      'book',
      book.id,
      book.title,
      `featuredOnHome: ${featured}`,
      { result: 'success', previousValue: String(book.featuredOnHome), nextValue: String(featured) }
    );
  } catch (error) {
    if (!isFirestoreQuotaError(error) && !isFirestoreNetworkError(error)) {
      try {
        const snap = await getDoc(doc(db, 'books', book.id));
        logCatalogBookRuleDiagnostics(
          'updateCatalogBookFeatured',
          book.id,
          actor,
          snap.exists() ? (snap.data() as Record<string, unknown>) : null,
          patch,
          error
        );
      } catch {
        // Ignore diagnostic read failure
      }
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCatalogBookAndFiles(
  actor: AdminActor,
  book: CmsBookRecord,
  allBooks?: CmsBookRecord[]
): Promise<{
  deletedPages: number;
  deletedChapters: number;
  skippedSharedPaths: number;
  failedStorageDeletes: number;
}> {
  const path = `books/${book.id}`;
  if (book.isPaid && actor.role !== 'super_admin') {
    throw new Error('حذف الكتب المدفوعة وملفاتها متاح للمالك الأساسي فقط.');
  }
  try {
    const [pages, chapters, catalog] = await Promise.all([
      listBookPages(book.id),
      listBookChapters(book.id),
      allBooks ? Promise.resolve(allBooks) : listAllCatalogBooks().catch(() => [] as CmsBookRecord[]),
    ]);

    // Never delete a Storage object still referenced by another book in the catalog
    const sharedPaths = new Set<string>();
    for (const other of catalog) {
      if (other.id === book.id) continue;
      for (const candidate of [
        other.coverStoragePath,
        other.coverThumbStoragePath,
        other.pdfStoragePath,
        other.isbnBarcodeStoragePath,
      ]) {
        const norm = resolveCanonicalStoragePath(candidate);
        if (norm) sharedPaths.add(norm);
      }
    }

    const candidatePaths = new Set<string>();
    for (const raw of [
      book.coverStoragePath,
      book.coverThumbStoragePath,
      book.pdfStoragePath,
      book.isbnBarcodeStoragePath,
    ]) {
      const norm = resolveCanonicalStoragePath(raw);
      if (norm) candidatePaths.add(norm);
    }
    for (const p of pages) {
      const sp = resolveCanonicalStoragePath(p.storagePath);
      const tp = resolveCanonicalStoragePath(p.thumbStoragePath);
      if (sp) candidatePaths.add(sp);
      if (tp) candidatePaths.add(tp);
    }

    const safeToDelete: string[] = [];
    let skippedSharedPaths = 0;
    for (const sp of candidatePaths) {
      if (sharedPaths.has(sp)) {
        skippedSharedPaths += 1;
      } else {
        safeToDelete.push(sp);
      }
    }

    // Delete Firestore subcollections and book document first so a failed DB write never orphans/wipes Storage assets
    for (const p of pages) {
      await deleteDoc(doc(db, 'books', book.id, 'pages', p.id));
    }
    for (const ch of chapters) {
      await deleteDoc(doc(db, 'books', book.id, 'chapters', ch.id));
    }

    await deleteDoc(doc(db, 'books', book.id));
    invalidatePublicCatalogCache(book.id);

    const deleteResults = await Promise.all(safeToDelete.map((sp) => safeDeleteStoragePath(sp)));
    const failedStorageDeletes = deleteResults.filter((r) => !r.deleted && !r.skipped).length;

    await writeAuditLog(
      actor,
      'book_deleted',
      'book',
      book.id,
      book.title,
      `Deleted ${pages.length} pages, ${chapters.length} chapters, ${safeToDelete.length} files (skipped ${skippedSharedPaths} shared, failed ${failedStorageDeletes})`,
      { result: 'success', previousValue: book.status, nextValue: 'deleted' }
    );
    return {
      deletedPages: pages.length,
      deletedChapters: chapters.length,
      skippedSharedPaths,
      failedStorageDeletes,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/* -------------------------------------------------------------------------- */
/*                             Book Pages (Dynamic)                           */
/* -------------------------------------------------------------------------- */

export async function listBookPages(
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
  const path = `books/${safeId}/pages`;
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
          expiresAt: Date.now() + PUBLIC_SIGNED_IMAGE_CACHE_TTL_MS,
        });
      }
      return hydrated;
    } catch (error) {
      if (isFirestoreQuotaError(error)) {
        recordPublicQuotaError();
      }
      handleFirestoreError(error, OperationType.LIST, path);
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

function buildBookPagePayload(
  safeBookId: string,
  page: Omit<CmsBookPageRecord, 'createdAtMs' | 'updatedAtMs'>
) {
  const cleanStoragePath = sanitizeStoragePath(page.storagePath);
  const cleanThumbStoragePath = sanitizeStoragePath(page.thumbStoragePath);
  const rawImageUrl = sanitizeUrl(page.imageUrl);
  const rawThumbUrl = sanitizeUrl(page.thumbUrl);
  const safeImageUrl =
    cleanStoragePath &&
    (extractSupabaseStoragePathFromUrl(rawImageUrl) ||
      rawImageUrl.includes('/storage/v1/object/sign/'))
      ? ''
      : rawImageUrl;
  const safeThumbUrl =
    cleanThumbStoragePath &&
    (extractSupabaseStoragePathFromUrl(rawThumbUrl) ||
      rawThumbUrl.includes('/storage/v1/object/sign/'))
      ? ''
      : rawThumbUrl;
  return {
    bookId: safeBookId,
    pageNumber: Math.max(1, Math.min(2000, Math.floor(page.pageNumber))),
    imageUrl: safeImageUrl,
    thumbUrl: safeThumbUrl,
    storagePath: cleanStoragePath,
    thumbStoragePath: cleanThumbStoragePath,
    fileName: sanitizePlainText(page.fileName, 180),
    sizeBytes: Math.max(0, Math.min(52428800, Math.floor(page.sizeBytes || 0))),
    updatedAt: serverTimestamp(),
  };
}

export async function upsertBookPage(
  actor: AdminActor,
  page: Omit<CmsBookPageRecord, 'createdAtMs' | 'updatedAtMs'>,
  options?: { knownExists?: boolean }
): Promise<void> {
  const safeBookId = sanitizeBookId(page.bookId);
  if (!safeBookId) throw new Error('معرّف الكتاب غير صالح.');
  const docRef = doc(db, 'books', safeBookId, 'pages', page.id);
  const path = `books/${safeBookId}/pages/${page.id}`;
  try {
    const exists =
      options?.knownExists !== undefined
        ? options.knownExists
        : (await getDoc(docRef)).exists();
    const payload = buildBookPagePayload(safeBookId, page);
    if (exists) {
      await updateDoc(docRef, payload);
    } else {
      await setDoc(docRef, {
        ...payload,
        createdAt: serverTimestamp(),
      });
    }
    invalidatePublicCatalogCache(safeBookId);
    if (actor.uid) {
      // Quiet write — batch uploads log once after completion
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * Batch-upserts book page metadata in Firestore using `writeBatch` (chunks of 400).
 * Eliminates N redundant `getDoc` reads when `existingPageIds` is supplied by the caller.
 * Uses `update` for existing docs (preserving `createdAt` per firestore.rules) and `set` for new ones.
 */
export async function upsertBookPagesBatch(
  actor: AdminActor,
  bookId: string,
  records: Array<Omit<CmsBookPageRecord, 'createdAtMs' | 'updatedAtMs'>>,
  existingPageIds: ReadonlySet<string>
): Promise<void> {
  if (records.length === 0) return;
  const safeBookId = sanitizeBookId(bookId);
  if (!safeBookId) throw new Error('معرّف الكتاب غير صالح.');
  const path = `books/${safeBookId}/pages`;
  try {
    const chunkSize = 400;
    for (let i = 0; i < records.length; i += chunkSize) {
      const slice = records.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      for (const page of slice) {
        const docRef = doc(db, 'books', safeBookId, 'pages', page.id);
        const payload = buildBookPagePayload(safeBookId, page);
        if (existingPageIds.has(page.id)) {
          batch.update(docRef, payload);
        } else {
          batch.set(docRef, {
            ...payload,
            createdAt: serverTimestamp(),
          });
        }
      }
      await batch.commit();
    }
    invalidatePublicCatalogCache(safeBookId);
    if (actor.uid) {
      // Quiet batch write — caller logs a single audit entry on completion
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
    invalidatePublicCatalogCache(safeBookId);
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
    await deleteDoc(doc(db, 'books', safeBookId, 'pages', page.id));
    invalidatePublicCatalogCache(safeBookId);
    if (page.storagePath) await safeDeleteStoragePath(page.storagePath);
    if (page.thumbStoragePath) await safeDeleteStoragePath(page.thumbStoragePath);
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

export async function deleteAllBookPages(
  actor: AdminActor,
  bookId: string,
  pages: CmsBookPageRecord[],
  onProgress?: (deletedDocs: number, total: number) => void
): Promise<{ deletedPages: number; failedStorageDeletes: number }> {
  const safeBookId = sanitizeBookId(bookId);
  if (!safeBookId || pages.length === 0) {
    return { deletedPages: 0, failedStorageDeletes: 0 };
  }
  const path = `books/${safeBookId}/pages`;
  try {
    const CHUNK_SIZE = 400;
    let deletedDocs = 0;
    for (let i = 0; i < pages.length; i += CHUNK_SIZE) {
      const slice = pages.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const page of slice) {
        batch.delete(doc(db, 'books', safeBookId, 'pages', page.id));
      }
      await batch.commit();
      deletedDocs += slice.length;
      onProgress?.(deletedDocs, pages.length);
    }

    invalidatePublicCatalogCache(safeBookId);

    const uniquePaths = new Set<string>();
    for (const p of pages) {
      const sp = resolveCanonicalStoragePath(p.storagePath);
      const tp = resolveCanonicalStoragePath(p.thumbStoragePath);
      if (sp) uniquePaths.add(sp);
      if (tp) uniquePaths.add(tp);
    }

    const allPaths = Array.from(uniquePaths);
    let failedStorageDeletes = 0;
    const DELETE_CONCURRENCY = 8;
    for (let i = 0; i < allPaths.length; i += DELETE_CONCURRENCY) {
      const chunk = allPaths.slice(i, i + DELETE_CONCURRENCY);
      const results = await Promise.all(chunk.map((sp) => safeDeleteStoragePath(sp)));
      failedStorageDeletes += results.filter((r) => !r.deleted && !r.skipped).length;
    }

    await writeAuditLog(
      actor,
      'pages_bulk_deleted',
      'book',
      safeBookId,
      safeBookId,
      `Deleted ${deletedDocs} pages (failed storage deletes: ${failedStorageDeletes})`
    );

    return { deletedPages: deletedDocs, failedStorageDeletes };
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/* -------------------------------------------------------------------------- */
/*                               Chapters (TOC)                               */
/* -------------------------------------------------------------------------- */

export async function listBookChapters(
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
  const path = `books/${safeId}/chapters`;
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
      handleFirestoreError(error, OperationType.LIST, path);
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
    invalidatePublicCatalogCache(safeBookId);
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
    invalidatePublicCatalogCache(safeBookId);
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
    invalidatePublicCatalogCache(safeBookId);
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

export async function reassignBooksCategory(
  actor: AdminActor,
  fromName: string,
  toName: string,
  booksToUpdate?: CmsBookRecord[]
): Promise<number> {
  const cleanFrom = sanitizePlainText(fromName, 120);
  const cleanTo = sanitizePlainText(toName, 120);
  if (!cleanFrom || !cleanTo || cleanFrom === cleanTo) return 0;
  try {
    const all = booksToUpdate ?? (await listAllCatalogBooks());
    const matched = all.filter((b) => b.category.trim() === cleanFrom);
    if (matched.length === 0) return 0;
    const chunkSize = 400;
    for (let i = 0; i < matched.length; i += chunkSize) {
      const batch = writeBatch(db);
      for (const b of matched.slice(i, i + chunkSize)) {
        batch.update(doc(db, 'books', b.id), {
          category: cleanTo,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }
    invalidatePublicCatalogCache();
    await writeAuditLog(
      actor,
      'category_reassigned',
      'category',
      cleanFrom,
      `${cleanFrom} → ${cleanTo}`,
      `Reassigned ${matched.length} books`,
      { result: 'success', previousValue: cleanFrom, nextValue: cleanTo }
    );
    return matched.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'books');
  }
}

export async function saveCategory(
  actor: AdminActor,
  cat: { id: string; name: string; slug: string; description: string; orderIndex: number },
  isNew: boolean,
  options?: { previousName?: string; syncBooks?: boolean; books?: CmsBookRecord[] }
): Promise<{ syncedBooks: number }> {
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
    let syncedBooks = 0;
    if (
      !isNew &&
      options?.syncBooks &&
      options.previousName &&
      options.previousName.trim() !== cleanName
    ) {
      syncedBooks = await reassignBooksCategory(actor, options.previousName, cleanName, options.books);
    }
    await writeAuditLog(
      actor,
      isNew ? 'category_created' : 'category_updated',
      'category',
      safeId,
      cleanName,
      syncedBooks > 0 ? `Updated ${syncedBooks} linked books` : '',
      {
        result: 'success',
        previousValue: options?.previousName || '',
        nextValue: cleanName,
      }
    );
    return { syncedBooks };
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteCategory(actor: AdminActor, id: string, name: string): Promise<void> {
  const path = `categories/${id}`;
  try {
    await deleteDoc(doc(db, 'categories', id));
    await writeAuditLog(actor, 'category_deleted', 'category', id, name, '', {
      result: 'success',
      previousValue: name,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function listAuthors(options?: { useCache?: boolean }): Promise<CmsAuthorRecord[]> {
  const useCache = options?.useCache ?? true;
  if (useCache) {
    if (publicAuthorsCache && Date.now() < publicAuthorsCache.expiresAt) {
      return hydrateAuthorsSignedUrls(publicAuthorsCache.value);
    }
    if (isPublicQuotaCooldownActive()) {
      return publicAuthorsCache ? hydrateAuthorsSignedUrls(publicAuthorsCache.value) : [];
    }
    if (inFlightAuthors) {
      return inFlightAuthors;
    }
  }
  const path = 'authors';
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
            photoStoragePath: String(data.photoStoragePath || ''),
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
      publicAuthorsCache = { value: hydrated, expiresAt: Date.now() + PUBLIC_SIGNED_IMAGE_CACHE_TTL_MS };
      return hydrated;
    } catch (error) {
      if (isFirestoreQuotaError(error)) {
        recordPublicQuotaError();
        if (useCache) {
          console.warn('[Authors] Quota exceeded while loading authors list.');
          return publicAuthorsCache ? hydrateAuthorsSignedUrls(publicAuthorsCache.value) : [];
        }
      }
      handleFirestoreError(error, OperationType.LIST, path);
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

export async function renameAuthorOnBooks(
  actor: AdminActor,
  fromName: string,
  toName: string,
  booksToUpdate?: CmsBookRecord[]
): Promise<number> {
  const cleanFrom = sanitizePlainText(fromName, 140);
  const cleanTo = sanitizePlainText(toName, 140);
  if (!cleanFrom || !cleanTo || cleanFrom === cleanTo) return 0;
  try {
    const all = booksToUpdate ?? (await listAllCatalogBooks());
    const matched = all.filter((b) => b.author.trim() === cleanFrom);
    if (matched.length === 0) return 0;
    const chunkSize = 400;
    for (let i = 0; i < matched.length; i += chunkSize) {
      const batch = writeBatch(db);
      for (const b of matched.slice(i, i + chunkSize)) {
        batch.update(doc(db, 'books', b.id), {
          author: cleanTo,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }
    await writeAuditLog(
      actor,
      'author_renamed_books',
      'author',
      cleanFrom,
      `${cleanFrom} → ${cleanTo}`,
      `Updated author name on ${matched.length} books`,
      { result: 'success', previousValue: cleanFrom, nextValue: cleanTo }
    );
    return matched.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'books');
  }
}

export async function saveAuthor(
  actor: AdminActor,
  author: { id: string; name: string; bio: string; photoUrl: string; photoStoragePath?: string; whatsappNumber?: string },
  isNew: boolean,
  options?: { previousName?: string; syncBooks?: boolean; books?: CmsBookRecord[] }
): Promise<{ syncedBooks: number }> {
  const cleanName = sanitizePlainText(author.name, 140);
  if (!cleanName) throw new Error('اسم المؤلف مطلوب.');
  const safeId = sanitizeSlug(author.id, `author-${Date.now()}`);
  const path = `authors/${safeId}`;
  const docRef = doc(db, 'authors', safeId);
  try {
    const photoStoragePath = resolveCanonicalStoragePath(author.photoStoragePath || '')
      || resolveCanonicalStoragePath(author.photoUrl);
    const payload = {
      name: cleanName,
      bio: sanitizePlainText(author.bio, 1000),
      photoUrl: photoStoragePath ? '' : sanitizeUrl(author.photoUrl),
      photoStoragePath,
      whatsappNumber: (() => {
        const digits = String(author.whatsappNumber || '').replace(/\D/g, '');
        return digits.length >= 8 && digits.length <= 15 ? digits : '';
      })(),
      updatedAt: serverTimestamp(),
    };
    if (isNew) {
      await setDoc(docRef, { ...payload, createdAt: serverTimestamp() });
    } else {
      await updateDoc(docRef, payload);
    }
    invalidatePublicAuthorsCache();
    let syncedBooks = 0;
    if (
      !isNew &&
      options?.syncBooks &&
      options.previousName &&
      options.previousName.trim() !== cleanName
    ) {
      syncedBooks = await renameAuthorOnBooks(actor, options.previousName, cleanName, options.books);
      invalidatePublicCatalogCache();
    }
    await writeAuditLog(
      actor,
      isNew ? 'author_created' : 'author_updated',
      'author',
      safeId,
      cleanName,
      syncedBooks > 0 ? `Updated ${syncedBooks} linked books` : '',
      {
        result: 'success',
        previousValue: options?.previousName || '',
        nextValue: cleanName,
      }
    );
    return { syncedBooks };
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteAuthor(
  actor: AdminActor,
  id: string,
  name: string,
  photoUrl: string = ''
): Promise<StorageDeleteOutcome | null> {
  const path = `authors/${id}`;
  try {
    await deleteDoc(doc(db, 'authors', id));
    invalidatePublicAuthorsCache();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
  let photoCleanup: StorageDeleteOutcome | null = null;
  if (photoUrl) {
    photoCleanup = await cleanupReplacedAuthorPhotoUrl(actor, photoUrl, '');
  }
  await writeAuditLog(actor, 'author_deleted', 'author', id, name, '', {
    result: 'success',
    previousValue: name,
  });
  return photoCleanup;
}

/* -------------------------------------------------------------------------- */
/*                       In-App Release Alerts (CMS)                          */
/* -------------------------------------------------------------------------- */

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

export async function listAllReleaseAlerts(): Promise<ReleaseAlertRecord[]> {
  const path = 'releaseAlerts';
  try {
    const snap = await getDocs(query(collection(db, 'releaseAlerts'), limit(150)));
    return snap.docs
      .map((d) => mapDocToReleaseAlert(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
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

export async function saveReleaseAlert(
  actor: AdminActor,
  alert: {
    id: string;
    title: string;
    message: string;
    bookId: string;
    status: ReleaseAlertStatus;
    publishAtMs: number;
    expiresAtMs: number;
  },
  isNew: boolean
): Promise<ReleaseAlertRecord> {
  const cleanTitle = sanitizePlainText(alert.title, 140);
  const cleanMessage = sanitizePlainText(alert.message, 600);
  if (!cleanTitle) throw new Error('عنوان التنبيه مطلوب.');
  if (!cleanMessage) throw new Error('نص التنبيه مطلوب.');
  const safeBookId = alert.bookId ? sanitizeBookId(alert.bookId) || '' : '';
  const publishMs = Number.isFinite(alert.publishAtMs) && alert.publishAtMs > 0
    ? alert.publishAtMs
    : Date.now();
  const expiresMs = Number.isFinite(alert.expiresAtMs) && alert.expiresAtMs > publishMs
    ? alert.expiresAtMs
    : 0;
  if (expiresMs <= publishMs) {
    throw new Error('يجب أن يكون تاريخ انتهاء التنبيه بعد تاريخ النشر.');
  }
  const safeId = sanitizeSlug(alert.id, `alert-${Date.now()}`);
  const path = `releaseAlerts/${safeId}`;
  const docRef = doc(db, 'releaseAlerts', safeId);

  try {
    const common = {
      title: cleanTitle,
      message: cleanMessage,
      bookId: safeBookId,
      status: alert.status,
      publishAt: Timestamp.fromMillis(publishMs),
      expiresAt: Timestamp.fromMillis(expiresMs),
      updatedAt: serverTimestamp(),
    };
    let createdBy = actor.uid;
    if (isNew) {
      await setDoc(docRef, {
        ...common,
        createdBy: actor.uid,
        createdAt: serverTimestamp(),
      });
    } else {
      const existing = await getDoc(docRef);
      if (!existing.exists()) {
        await setDoc(docRef, {
          ...common,
          createdBy: actor.uid,
          createdAt: serverTimestamp(),
        });
      } else {
        createdBy = String(existing.data().createdBy || actor.uid);
        await updateDoc(docRef, common);
      }
    }
    invalidatePublicReleaseAlertsCache();
    await writeAuditLog(
      actor,
      isNew ? 'alert_created' : 'alert_updated',
      'alert',
      safeId,
      cleanTitle,
      `Status: ${alert.status}${safeBookId ? `, book: ${safeBookId}` : ''}`,
      { result: 'success', nextValue: alert.status }
    );
    return {
      id: safeId,
      title: cleanTitle,
      message: cleanMessage,
      bookId: safeBookId,
      status: alert.status,
      publishAtMs: publishMs,
      expiresAtMs: expiresMs,
      createdBy,
      createdAtMs: Date.now(),
      updatedAtMs: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function updateReleaseAlertStatus(
  actor: AdminActor,
  alert: ReleaseAlertRecord,
  newStatus: ReleaseAlertStatus
): Promise<void> {
  const path = `releaseAlerts/${alert.id}`;
  try {
    await updateDoc(doc(db, 'releaseAlerts', alert.id), {
      status: newStatus,
      updatedAt: serverTimestamp(),
    });
    invalidatePublicReleaseAlertsCache();
    await writeAuditLog(
      actor,
      newStatus === 'published'
        ? 'alert_published'
        : newStatus === 'archived'
        ? 'alert_archived'
        : 'alert_updated',
      'alert',
      alert.id,
      alert.title,
      `Changed status from ${alert.status} to ${newStatus}`,
      { result: 'success', previousValue: alert.status, nextValue: newStatus }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteReleaseAlert(
  actor: AdminActor,
  alert: ReleaseAlertRecord
): Promise<void> {
  const path = `releaseAlerts/${alert.id}`;
  try {
    await deleteDoc(doc(db, 'releaseAlerts', alert.id));
    invalidatePublicReleaseAlertsCache();
    await writeAuditLog(actor, 'alert_deleted', 'alert', alert.id, alert.title, '', {
      result: 'success',
      previousValue: alert.status,
    });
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
      `Book: ${sub.bookId}`,
      { result: 'success' }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/* -------------------------------------------------------------------------- */
/*                         Privacy-Safe Analytics                             */
/* -------------------------------------------------------------------------- */

export async function listAnalyticsEvents(daysBack: number = 90): Promise<AnalyticsEventRecord[]> {
  const path = 'analyticsEvents';
  try {
    const clampedDays = Math.max(1, Math.min(180, daysBack));
    const startKey = getDaysAgoDateKeyUTC(clampedDays - 1);
    const readCap = clampedDays <= 7 ? 500 : clampedDays <= 30 ? 1000 : 1500;
    const q = query(
      collection(db, 'analyticsEvents'),
      where('dateKey', '>=', startKey),
      limit(readCap)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        const rawType = data.eventType;
        const eventType: AnalyticsEventType =
          rawType === 'read_start' || rawType === 'page_view' ? rawType : 'book_view';
        return {
          id: d.id,
          dateKey: String(data.dateKey || ''),
          eventType,
          bookId: String(data.bookId || ''),
          pageNumber: typeof data.pageNumber === 'number' ? Math.floor(data.pageNumber) : 0,
          visitorKey: String(data.visitorKey || ''),
          createdAtMs: toMillis(data.createdAt),
        };
      })
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

/* -------------------------------------------------------------------------- */
/*              Customers, Purchase Requests & Paid Entitlements              */
/* -------------------------------------------------------------------------- */

function sanitizePhone(raw: string): string {
  const cleaned = String(raw || '').replace(/[^0-9+\-\s]/g, '').trim().slice(0, 24);
  return cleaned.length >= 6 ? cleaned : '';
}

function sanitizeEntityDocId(raw: string): string {
  const cleaned = String(raw || '').trim();
  return /^[a-zA-Z0-9_-]{1,128}$/.test(cleaned) ? cleaned : '';
}

export function buildPurchaseKey(bookId: string, userId: string): string {
  const safeBookId = sanitizeBookId(bookId);
  const safeUid = sanitizeEntityDocId(userId);
  if (!safeBookId || !safeUid) return '';
  const key = `${safeBookId}_${safeUid}`;
  return key.length <= 128 ? key : '';
}

function mapDocToCustomer(id: string, data: Record<string, unknown>): CustomerRecord {
  const status: CustomerStatus = data.status === 'suspended' ? 'suspended' : 'active';
  return {
    uid: String(data.uid || id),
    email: String(data.email || ''),
    displayName: String(data.displayName || ''),
    photoUrl: String(data.photoUrl || ''),
    phone: String(data.phone || ''),
    status,
    allowDownload: data.allowDownload !== false,
    notes: String(data.notes || ''),
    lastPurchaseRequestAtMs: data.lastPurchaseRequestAt ? toMillis(data.lastPurchaseRequestAt) : undefined,
    createdAtMs: toMillis(data.createdAt),
    updatedAtMs: toMillis(data.updatedAt),
  };
}

function mapDocToPurchaseRequest(id: string, data: Record<string, unknown>): BookPurchaseRequestRecord {
  const rawStatus = data.status;
  const status: PurchaseRequestStatus =
    rawStatus === 'approved' || rawStatus === 'rejected' ? rawStatus : 'pending';
  return {
    id: String(data.id || id),
    bookId: String(data.bookId || ''),
    bookTitle: String(data.bookTitle || ''),
    bookPrice:
      typeof data.bookPrice === 'number' && Number.isFinite(data.bookPrice)
        ? Math.max(0, Math.min(100000, Math.round(data.bookPrice * 100) / 100))
        : 0,
    currency: String(data.currency || 'SAR').trim().toUpperCase().slice(0, 12) || 'SAR',
    userId: String(data.userId || ''),
    userEmail: String(data.userEmail || ''),
    userName: String(data.userName || ''),
    userPhone: String(data.userPhone || ''),
    channel: 'whatsapp',
    status,
    adminNote: String(data.adminNote || ''),
    reviewedBy: String(data.reviewedBy || ''),
    reviewedAtMs: typeof data.reviewedAtMs === 'number' ? Math.max(0, Math.floor(data.reviewedAtMs)) : 0,
    requestCount: typeof data.requestCount === 'number' ? Math.max(1, Math.floor(data.requestCount)) : 1,
    createdAtMs: toMillis(data.createdAt),
    updatedAtMs: toMillis(data.updatedAt),
  };
}

function mapDocToEntitlement(id: string, data: Record<string, unknown>): BookEntitlementRecord {
  const status: BookEntitlementStatus = data.status === 'revoked' ? 'revoked' : 'active';
  const source: BookEntitlementSource =
    data.source === 'manual_grant' ? 'manual_grant' : 'purchase_request';
  return {
    id: String(data.id || id),
    bookId: String(data.bookId || ''),
    bookTitle: String(data.bookTitle || ''),
    userId: String(data.userId || ''),
    userEmail: String(data.userEmail || ''),
    userName: String(data.userName || ''),
    status,
    source,
    requestId: String(data.requestId || ''),
    grantedBy: String(data.grantedBy || ''),
    expiresAtMs: typeof data.expiresAtMs === 'number' ? Math.max(0, Math.floor(data.expiresAtMs)) : 0,
    note: String(data.note || ''),
    createdAtMs: toMillis(data.createdAt),
    updatedAtMs: toMillis(data.updatedAt),
  };
}

export async function upsertOwnCustomerProfile(
  user: User,
  phone: string = ''
): Promise<CustomerRecord> {
  if (!user.emailVerified) {
    throw new Error('يرجى التحقق من بريدك الإلكتروني عبر Google لإتمام الطلب.');
  }
  const safeUid = sanitizeEntityDocId(user.uid);
  const safeEmail = sanitizePlainText((user.email || '').toLowerCase(), 160);
  if (!safeUid || !isValidEmailAddress(safeEmail)) {
    throw new Error('بيانات الحساب غير مكتملة لتسجيل الطلب.');
  }
  const cleanName = sanitizePlainText(user.displayName || safeEmail.split('@')[0] || 'مستخدم', 120);
  const cleanPhoto = sanitizeUrl(user.photoURL || '');
  const cleanPhone = sanitizePhone(phone);
  const path = `customers/${safeUid}`;
  const docRef = doc(db, 'customers', safeUid);

  try {
    const snap = await getDoc(docRef);
    if (!snap.exists()) {
      const payload = {
        uid: safeUid,
        email: safeEmail,
        displayName: cleanName,
        photoUrl: cleanPhoto,
        phone: cleanPhone,
        status: 'active' as CustomerStatus,
        notes: '',
        lastPurchaseRequestAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(docRef, payload);
      return {
        uid: safeUid,
        email: safeEmail,
        displayName: cleanName,
        photoUrl: cleanPhoto,
        phone: cleanPhone,
        status: 'active',
        notes: '',
        lastPurchaseRequestAtMs: Date.now(),
        createdAtMs: Date.now(),
        updatedAtMs: Date.now(),
      };
    }

    const existing = snap.data() as Record<string, unknown>;
    const existingPhone = sanitizePhone(String(existing.phone || ''));
    const patch = {
      displayName: cleanName,
      photoUrl: cleanPhoto,
      phone: cleanPhone || existingPhone,
      email: safeEmail,
      lastPurchaseRequestAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await updateDoc(docRef, patch);
    return mapDocToCustomer(safeUid, { ...existing, ...patch });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function submitBookPurchaseRequest(
  user: User,
  book: LibraryBookEntry,
  phone: string = ''
): Promise<BookPurchaseRequestRecord> {
  if (!user.emailVerified) {
    throw new Error('يرجى التحقق من بريدك الإلكتروني عبر Google لإتمام الطلب.');
  }
  const safeBookId = sanitizeBookId(book.id);
  const safeUid = sanitizeEntityDocId(user.uid);
  const requestId = buildPurchaseKey(safeBookId, safeUid);
  const safeEmail = sanitizePlainText((user.email || '').toLowerCase(), 160);
  if (!safeBookId || !safeUid || !requestId || !isValidEmailAddress(safeEmail)) {
    throw new Error('تعذر تجهيز بيانات طلب الشراء لهذا الكتاب.');
  }

  // Ensure customer directory record exists so admin always sees the buyer.
  await upsertOwnCustomerProfile(user, phone);

  const cleanName = sanitizePlainText(user.displayName || safeEmail.split('@')[0] || 'مستخدم', 120);
  const cleanPhone = sanitizePhone(phone);
  const cleanTitle = sanitizePlainText(book.title, 180) || safeBookId;
  const effectivePrice = getEffectiveBookPrice(book).currentPrice;
  const safePrice =
    typeof effectivePrice === 'number' && Number.isFinite(effectivePrice)
      ? Math.max(0, Math.min(100000, Math.round(effectivePrice * 100) / 100))
      : 0;
  const cleanCurrency = sanitizePlainText(String(book.currency || 'SAR').toUpperCase(), 12) || 'SAR';
  const path = `bookPurchaseRequests/${requestId}`;
  const docRef = doc(db, 'bookPurchaseRequests', requestId);

  try {
    const snap = await getDoc(docRef);
    if (!snap.exists()) {
      const payload = {
        id: requestId,
        bookId: safeBookId,
        bookTitle: cleanTitle,
        bookPrice: safePrice,
        currency: cleanCurrency,
        userId: safeUid,
        userEmail: safeEmail,
        userName: cleanName,
        userPhone: cleanPhone,
        channel: 'whatsapp' as const,
        status: 'pending' as PurchaseRequestStatus,
        adminNote: '',
        reviewedBy: '',
        reviewedAtMs: 0,
        requestCount: 1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(docRef, payload);
      return {
        ...payload,
        createdAtMs: Date.now(),
        updatedAtMs: Date.now(),
      };
    }

    const existing = snap.data() as Record<string, unknown>;
    const existingStatus = String(existing.status || 'pending');
    if (existingStatus === 'approved') {
      return mapDocToPurchaseRequest(requestId, existing);
    }

    const nextCount = Math.min(
      1000,
      Math.max(1, (typeof existing.requestCount === 'number' ? Math.floor(existing.requestCount) : 1) + 1)
    );
    const patch = {
      status: 'pending' as PurchaseRequestStatus,
      userName: cleanName,
      userPhone: cleanPhone || sanitizePhone(String(existing.userPhone || '')),
      requestCount: nextCount,
      updatedAt: serverTimestamp(),
    };
    await updateDoc(docRef, patch);
    return mapDocToPurchaseRequest(requestId, { ...existing, ...patch });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadMyPurchaseAccess(userId: string): Promise<{
  suspended: boolean;
  allowDownload: boolean;
  unlockedBookIds: string[];
  pendingBookIds: string[];
  errorCode?: 'quota_exceeded' | 'network_error';
}> {
  const safeUid = sanitizeEntityDocId(userId);
  if (!safeUid) {
    return { suspended: false, allowDownload: true, unlockedBookIds: [], pendingBookIds: [] };
  }
  let quotaError = false;
  let networkError = false;
  const captureErr = (label: string, err: unknown) => {
    if (isFirestoreQuotaError(err)) {
      quotaError = true;
      console.warn(`[PurchaseAccess] Quota exceeded while reading ${label}.`);
    } else if (isFirestoreNetworkError(err)) {
      networkError = true;
      console.warn(`[PurchaseAccess] Network error while reading ${label}.`);
    } else {
      console.warn(`[PurchaseAccess] Failed to read ${label}:`, (err as { code?: unknown } | null)?.code ?? 'unknown');
    }
    return null;
  };
  try {
    const [customerSnap, entSnap, reqSnap] = await Promise.all([
      getDoc(doc(db, 'customers', safeUid)).catch((err) => captureErr('customers/{uid}', err)),
      getDocs(
        query(collection(db, 'bookEntitlements'), where('userId', '==', safeUid), limit(200))
      ).catch((err) => captureErr('bookEntitlements', err)),
      getDocs(
        query(collection(db, 'bookPurchaseRequests'), where('userId', '==', safeUid), limit(200))
      ).catch((err) => captureErr('bookPurchaseRequests', err)),
    ]);

    const customerData = customerSnap?.exists()
      ? (customerSnap.data() as Record<string, unknown>)
      : null;
    const suspended = Boolean(customerData && customerData.status === 'suspended');
    const allowDownload = suspended ? false : customerData?.allowDownload !== false;
    const now = Date.now();
    const unlockedBookIds: string[] = [];
    if (!suspended && entSnap) {
      for (const d of entSnap.docs) {
        const rec = mapDocToEntitlement(d.id, d.data() as Record<string, unknown>);
        const notExpired = rec.expiresAtMs === 0 || rec.expiresAtMs > now;
        if (rec.status === 'active' && notExpired && rec.bookId) {
          unlockedBookIds.push(rec.bookId);
        }
      }
    }

    const pendingBookIds: string[] = [];
    if (reqSnap) {
      for (const d of reqSnap.docs) {
        const rec = mapDocToPurchaseRequest(d.id, d.data() as Record<string, unknown>);
        if (rec.status === 'pending' && rec.bookId) {
          pendingBookIds.push(rec.bookId);
        }
      }
    }

    const errorCode = quotaError ? 'quota_exceeded' : networkError ? 'network_error' : undefined;
    return {
      suspended,
      allowDownload,
      unlockedBookIds,
      pendingBookIds,
      ...(errorCode ? { errorCode } : {}),
    };
  } catch (err) {
    if (isFirestoreQuotaError(err)) {
      console.warn('[PurchaseAccess] Quota exceeded while loading purchase access.');
      return { suspended: false, allowDownload: true, unlockedBookIds: [], pendingBookIds: [], errorCode: 'quota_exceeded' };
    }
    if (isFirestoreNetworkError(err)) {
      console.warn('[PurchaseAccess] Network error while loading purchase access.');
      return { suspended: false, allowDownload: true, unlockedBookIds: [], pendingBookIds: [], errorCode: 'network_error' };
    }
    return { suspended: false, allowDownload: true, unlockedBookIds: [], pendingBookIds: [] };
  }
}

export async function listCustomers(): Promise<CustomerRecord[]> {
  const path = 'customers';
  try {
    const snap = await getDocs(query(collection(db, 'customers'), limit(300)));
    return snap.docs
      .map((d) => mapDocToCustomer(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listBookPurchaseRequests(): Promise<BookPurchaseRequestRecord[]> {
  const path = 'bookPurchaseRequests';
  try {
    const snap = await getDocs(query(collection(db, 'bookPurchaseRequests'), limit(300)));
    return snap.docs
      .map((d) => mapDocToPurchaseRequest(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listBookEntitlements(): Promise<BookEntitlementRecord[]> {
  const path = 'bookEntitlements';
  try {
    const snap = await getDocs(query(collection(db, 'bookEntitlements'), limit(500)));
    return snap.docs
      .map((d) => mapDocToEntitlement(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function adminSaveCustomer(
  actor: AdminActor,
  input: {
    uid: string;
    email: string;
    displayName: string;
    phone?: string;
    status?: CustomerStatus;
    allowDownload?: boolean;
    notes?: string;
  },
  isNew: boolean
): Promise<CustomerRecord> {
  if (!canManageAdminActions(actor.role)) {
    throw new Error('إدارة المستخدمين متاحة للمدير أو المالك فقط.');
  }
  const safeUid = sanitizeEntityDocId(input.uid);
  const safeEmail = sanitizePlainText((input.email || '').toLowerCase(), 160);
  if (!safeUid) throw new Error('معرّف المستخدم (UID) مطلوب ويجب أن يكون صالحاً.');
  if (!isValidEmailAddress(safeEmail)) throw new Error('البريد الإلكتروني غير صالح.');
  const cleanName = sanitizePlainText(input.displayName || safeEmail.split('@')[0], 120);
  const cleanPhone = sanitizePhone(input.phone || '');
  const cleanNotes = sanitizePlainText(input.notes || '', 500);
  const nextStatus: CustomerStatus = input.status === 'suspended' ? 'suspended' : 'active';
  const nextAllowDownload = input.allowDownload !== false;
  const path = `customers/${safeUid}`;
  const docRef = doc(db, 'customers', safeUid);

  try {
    const snap = await getDoc(docRef);
    if (!snap.exists()) {
      const payload = {
        uid: safeUid,
        email: safeEmail,
        displayName: cleanName,
        photoUrl: '',
        phone: cleanPhone,
        status: nextStatus,
        allowDownload: nextAllowDownload,
        notes: cleanNotes,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(docRef, payload);
      await writeAuditLog(actor, 'customer_created', 'customer', safeUid, safeEmail, cleanName, {
        result: 'success',
      });
      return {
        ...payload,
        createdAtMs: Date.now(),
        updatedAtMs: Date.now(),
      };
    }
    const existing = snap.data() as Record<string, unknown>;
    const resolvedAllowDownload =
      typeof input.allowDownload === 'boolean'
        ? input.allowDownload
        : existing.allowDownload !== false;
    const patch = {
      email: safeEmail,
      displayName: cleanName,
      phone: cleanPhone,
      status: nextStatus,
      allowDownload: resolvedAllowDownload,
      notes: cleanNotes,
      updatedAt: serverTimestamp(),
    };
    await updateDoc(docRef, patch);
    await writeAuditLog(
      actor,
      existing.status !== nextStatus
        ? nextStatus === 'suspended'
          ? 'customer_suspended'
          : 'customer_reactivated'
        : 'customer_updated',
      'customer',
      safeUid,
      safeEmail,
      `Status: ${nextStatus}, allowDownload: ${resolvedAllowDownload}`,
      {
        result: 'success',
        previousValue: String(existing.status || 'active'),
        nextValue: nextStatus,
      }
    );
    return mapDocToCustomer(safeUid, { ...existing, ...patch });
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function adminToggleCustomerStatus(
  actor: AdminActor,
  customer: CustomerRecord,
  nextStatus: CustomerStatus
): Promise<void> {
  if (!canManageAdminActions(actor.role)) {
    throw new Error('تعديل حالة المستخدم متاح للمدير أو المالك فقط.');
  }
  const path = `customers/${customer.uid}`;
  try {
    await updateDoc(doc(db, 'customers', customer.uid), {
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog(
      actor,
      nextStatus === 'suspended' ? 'customer_suspended' : 'customer_reactivated',
      'customer',
      customer.uid,
      customer.email,
      `Changed status from ${customer.status} to ${nextStatus}`,
      { result: 'success', previousValue: customer.status, nextValue: nextStatus }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminSetCustomerAllowDownload(
  actor: AdminActor,
  customer: CustomerRecord,
  allowDownload: boolean
): Promise<void> {
  if (!canManageAdminActions(actor.role)) {
    throw new Error('تعديل صلاحية تحميل الكتب متاح للمدير أو المالك فقط.');
  }
  const path = `customers/${customer.uid}`;
  const prevAllowed = customer.allowDownload !== false;
  try {
    await updateDoc(doc(db, 'customers', customer.uid), {
      allowDownload: Boolean(allowDownload),
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog(
      actor,
      'customer_download_permission_updated',
      'customer',
      customer.uid,
      customer.email,
      allowDownload ? 'السماح بتحميل الكتب (PDF)' : 'منع تحميل الكتب (PDF)',
      {
        result: 'success',
        previousValue: String(prevAllowed),
        nextValue: String(Boolean(allowDownload)),
      }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminDeleteCustomer(actor: AdminActor, customer: CustomerRecord): Promise<void> {
  if (!canManageAdminActions(actor.role)) {
    throw new Error('حذف سجل المستخدم متاح للمدير أو المالك فقط.');
  }
  const path = `customers/${customer.uid}`;
  try {
    await deleteDoc(doc(db, 'customers', customer.uid));
    await writeAuditLog(actor, 'customer_deleted', 'customer', customer.uid, customer.email, '', {
      result: 'success',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function adminApprovePurchaseRequest(
  actor: AdminActor,
  request: BookPurchaseRequestRecord,
  options?: { adminNote?: string; expiresAtMs?: number }
): Promise<void> {
  if (!canManageAdminActions(actor.role)) {
    throw new Error('تأكيد الشراء وإتاحة الكتب متاح للمدير أو المالك فقط.');
  }
  const entId = buildPurchaseKey(request.bookId, request.userId);
  if (!entId) throw new Error('معرّف الصلاحية غير صالح.');
  const cleanNote = sanitizePlainText(options?.adminNote || '', 500);
  const safeExpires =
    typeof options?.expiresAtMs === 'number' && Number.isFinite(options.expiresAtMs) && options.expiresAtMs > 0
      ? Math.floor(options.expiresAtMs)
      : 0;
  const reqRef = doc(db, 'bookPurchaseRequests', request.id);
  const entRef = doc(db, 'bookEntitlements', entId);

  try {
    const existingEnt = await getDoc(entRef);
    const batch = writeBatch(db);
    batch.update(reqRef, {
      status: 'approved' as PurchaseRequestStatus,
      adminNote: cleanNote,
      reviewedBy: actor.uid,
      reviewedAtMs: Date.now(),
      updatedAt: serverTimestamp(),
    });
    if (!existingEnt.exists()) {
      batch.set(entRef, {
        id: entId,
        bookId: request.bookId,
        bookTitle: sanitizePlainText(request.bookTitle, 180) || request.bookId,
        userId: request.userId,
        userEmail: sanitizePlainText(request.userEmail.toLowerCase(), 160),
        userName: sanitizePlainText(request.userName, 120),
        status: 'active' as BookEntitlementStatus,
        source: 'purchase_request' as BookEntitlementSource,
        requestId: request.id,
        grantedBy: actor.uid,
        expiresAtMs: safeExpires,
        note: cleanNote,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.update(entRef, {
        bookTitle: sanitizePlainText(request.bookTitle, 180) || request.bookId,
        userEmail: sanitizePlainText(request.userEmail.toLowerCase(), 160),
        userName: sanitizePlainText(request.userName, 120),
        status: 'active' as BookEntitlementStatus,
        source: 'purchase_request' as BookEntitlementSource,
        requestId: request.id,
        grantedBy: actor.uid,
        expiresAtMs: safeExpires,
        note: cleanNote,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    await writeAuditLog(
      actor,
      'purchase_request_approved',
      'purchase_request',
      request.id,
      `${request.userEmail} — ${request.bookTitle}`,
      cleanNote || 'Approved & unlocked book',
      { result: 'success', previousValue: request.status, nextValue: 'approved' }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `bookPurchaseRequests/${request.id}`);
  }
}

export async function adminRejectPurchaseRequest(
  actor: AdminActor,
  request: BookPurchaseRequestRecord,
  adminNote: string = ''
): Promise<void> {
  if (!canManageAdminActions(actor.role)) {
    throw new Error('رفض طلب الشراء متاح للمدير أو المالك فقط.');
  }
  const cleanNote = sanitizePlainText(adminNote, 500);
  const path = `bookPurchaseRequests/${request.id}`;
  try {
    await updateDoc(doc(db, 'bookPurchaseRequests', request.id), {
      status: 'rejected' as PurchaseRequestStatus,
      adminNote: cleanNote,
      reviewedBy: actor.uid,
      reviewedAtMs: Date.now(),
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog(
      actor,
      'purchase_request_rejected',
      'purchase_request',
      request.id,
      `${request.userEmail} — ${request.bookTitle}`,
      cleanNote,
      { result: 'success', previousValue: request.status, nextValue: 'rejected' }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminDeletePurchaseRequest(
  actor: AdminActor,
  request: BookPurchaseRequestRecord
): Promise<void> {
  if (!canManageAdminActions(actor.role)) {
    throw new Error('حذف طلب الشراء متاح للمدير أو المالك فقط.');
  }
  const path = `bookPurchaseRequests/${request.id}`;
  try {
    await deleteDoc(doc(db, 'bookPurchaseRequests', request.id));
    await writeAuditLog(
      actor,
      'purchase_request_deleted',
      'purchase_request',
      request.id,
      `${request.userEmail} — ${request.bookTitle}`,
      '',
      { result: 'success' }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function adminGrantBookEntitlement(
  actor: AdminActor,
  input: {
    userId: string;
    userEmail: string;
    userName: string;
    bookId: string;
    bookTitle: string;
    expiresAtMs?: number;
    note?: string;
    source?: BookEntitlementSource;
    requestId?: string;
  }
): Promise<BookEntitlementRecord> {
  if (!canManageAdminActions(actor.role)) {
    throw new Error('إتاحة الكتب للمستخدمين متاحة للمدير أو المالك فقط.');
  }
  const safeBookId = sanitizeBookId(input.bookId);
  const safeUid = sanitizeEntityDocId(input.userId);
  const entId = buildPurchaseKey(safeBookId, safeUid);
  const safeEmail = sanitizePlainText((input.userEmail || '').toLowerCase(), 160);
  if (!entId || !isValidEmailAddress(safeEmail)) {
    throw new Error('بيانات المستخدم أو الكتاب غير صالحة.');
  }
  const cleanTitle = sanitizePlainText(input.bookTitle, 180) || safeBookId;
  const cleanName = sanitizePlainText(input.userName, 120);
  const cleanNote = sanitizePlainText(input.note || '', 500);
  const safeExpires =
    typeof input.expiresAtMs === 'number' && Number.isFinite(input.expiresAtMs) && input.expiresAtMs > 0
      ? Math.floor(input.expiresAtMs)
      : 0;
  const source: BookEntitlementSource = input.source || 'manual_grant';
  const requestId = sanitizePlainText(input.requestId || '', 128);
  const path = `bookEntitlements/${entId}`;
  const entRef = doc(db, 'bookEntitlements', entId);

  try {
    const snap = await getDoc(entRef);
    if (!snap.exists()) {
      const payload = {
        id: entId,
        bookId: safeBookId,
        bookTitle: cleanTitle,
        userId: safeUid,
        userEmail: safeEmail,
        userName: cleanName,
        status: 'active' as BookEntitlementStatus,
        source,
        requestId,
        grantedBy: actor.uid,
        expiresAtMs: safeExpires,
        note: cleanNote,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(entRef, payload);
      await writeAuditLog(
        actor,
        'entitlement_granted',
        'entitlement',
        entId,
        `${safeEmail} — ${cleanTitle}`,
        cleanNote || 'Manual grant',
        { result: 'success', nextValue: 'active' }
      );
      return {
        ...payload,
        createdAtMs: Date.now(),
        updatedAtMs: Date.now(),
      };
    }

    const patch = {
      bookTitle: cleanTitle,
      userEmail: safeEmail,
      userName: cleanName,
      status: 'active' as BookEntitlementStatus,
      source,
      requestId,
      grantedBy: actor.uid,
      expiresAtMs: safeExpires,
      note: cleanNote,
      updatedAt: serverTimestamp(),
    };
    await updateDoc(entRef, patch);
    await writeAuditLog(
      actor,
      'entitlement_granted',
      'entitlement',
      entId,
      `${safeEmail} — ${cleanTitle}`,
      cleanNote || 'Reactivated grant',
      { result: 'success', nextValue: 'active' }
    );
    return mapDocToEntitlement(entId, { ...(snap.data() as Record<string, unknown>), ...patch });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function adminSetEntitlementStatus(
  actor: AdminActor,
  entitlement: BookEntitlementRecord,
  nextStatus: BookEntitlementStatus
): Promise<void> {
  if (!canManageAdminActions(actor.role)) {
    throw new Error('تعديل صلاحية الكتاب متاح للمدير أو المالك فقط.');
  }
  const path = `bookEntitlements/${entitlement.id}`;
  try {
    await updateDoc(doc(db, 'bookEntitlements', entitlement.id), {
      status: nextStatus,
      grantedBy: actor.uid,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog(
      actor,
      nextStatus === 'active' ? 'entitlement_granted' : 'entitlement_revoked',
      'entitlement',
      entitlement.id,
      `${entitlement.userEmail} — ${entitlement.bookTitle}`,
      `Changed from ${entitlement.status} to ${nextStatus}`,
      { result: 'success', previousValue: entitlement.status, nextValue: nextStatus }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminDeleteEntitlement(
  actor: AdminActor,
  entitlement: BookEntitlementRecord
): Promise<void> {
  if (!canManageAdminActions(actor.role)) {
    throw new Error('حذف صلاحية الكتاب متاح للمدير أو المالك فقط.');
  }
  const path = `bookEntitlements/${entitlement.id}`;
  try {
    await deleteDoc(doc(db, 'bookEntitlements', entitlement.id));
    await writeAuditLog(
      actor,
      'entitlement_deleted',
      'entitlement',
      entitlement.id,
      `${entitlement.userEmail} — ${entitlement.bookTitle}`,
      '',
      { result: 'success' }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
