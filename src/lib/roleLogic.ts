import type { AdminMemberStatus, AdminRole } from '../types';

export const ROLE_LABELS_AR: Record<AdminRole, string> = {
  super_admin: 'المالك الأساسي (Super Admin)',
  admin: 'مدير',
  editor: 'محرر',
  viewer: 'مشاهد فقط',
};

export const MEMBER_STATUS_LABELS_AR: Record<AdminMemberStatus, string> = {
  active: 'نشط',
  suspended: 'موقوف',
};

export function canEditContent(role: AdminRole | null): boolean {
  return role === 'super_admin' || role === 'admin' || role === 'editor';
}

export function canPublishContent(role: AdminRole | null, canPublishFlag: boolean = false): boolean {
  if (role === 'super_admin' || role === 'admin') return true;
  if (role === 'editor' && canPublishFlag) return true;
  return false;
}

export function canManageAdminActions(role: AdminRole | null): boolean {
  return role === 'super_admin' || role === 'admin';
}

export function canManageUsersSection(role: AdminRole | null): boolean {
  return role === 'super_admin' || role === 'admin';
}

export function canManageRoles(role: AdminRole | null): boolean {
  return role === 'super_admin' || role === 'admin';
}

export function isSoleOwnerRole(role: AdminRole | null): boolean {
  return role === 'super_admin';
}

export function getAssignableRoles(actorRole: AdminRole | null): Array<Exclude<AdminRole, 'super_admin'>> {
  if (actorRole === 'super_admin') return ['admin', 'editor', 'viewer'];
  if (actorRole === 'admin') return ['editor', 'viewer'];
  return [];
}

/**
 * Enforces strict RBAC hierarchy:
 * - Never allows assigning/editing/revoking `super_admin` through normal role management.
 * - `super_admin` manages `admin`, `editor`, `viewer`.
 * - `admin` manages `editor` and `viewer` only.
 */
export function canManageTargetRole(
  actorRole: AdminRole | null,
  targetRole: AdminRole,
  actorUid?: string,
  targetUid?: string,
  ownerUid?: string
): boolean {
  if (!actorRole) return false;
  if (targetRole === 'super_admin') return false;
  if (ownerUid && targetUid && targetUid === ownerUid) return false;
  if (actorUid && targetUid && actorUid === targetUid) return false;
  if (actorRole === 'super_admin') {
    return targetRole === 'admin' || targetRole === 'editor' || targetRole === 'viewer';
  }
  if (actorRole === 'admin') {
    return targetRole === 'editor' || targetRole === 'viewer';
  }
  return false;
}

/**
 * Resolves effective role strictly without ever trusting client-stored values or hardcoded emails.
 */
export function resolveEffectiveRole(input: {
  emailVerified: boolean;
  uid: string;
  ownershipOwnerUid: string | null;
  roleDoc?: { role?: unknown; status?: unknown; canPublish?: unknown } | null;
}): {
  role: AdminRole | null;
  status: 'active' | 'suspended' | 'none' | 'unverified';
  canPublish: boolean;
  isSoleOwner: boolean;
} {
  if (!input.emailVerified || !input.uid) {
    return { role: null, status: 'unverified', canPublish: false, isSoleOwner: false };
  }
  if (input.ownershipOwnerUid && input.ownershipOwnerUid === input.uid) {
    return { role: 'super_admin', status: 'active', canPublish: true, isSoleOwner: true };
  }
  if (!input.roleDoc) {
    return { role: null, status: 'none', canPublish: false, isSoleOwner: false };
  }
  const statusRaw = input.roleDoc.status;
  if (statusRaw === 'suspended') {
    return { role: null, status: 'suspended', canPublish: false, isSoleOwner: false };
  }
  // Firestore rules accept only an explicit active status (or a missing status,
  // which defaults to active). Reject every other unexpected status.
  if (statusRaw !== undefined && statusRaw !== 'active') {
    return { role: null, status: 'none', canPublish: false, isSoleOwner: false };
  }
  const roleRaw = input.roleDoc.role;
  // Never honor `super_admin` from adminRoles if ownership document does not match caller UID
  if (roleRaw === 'admin') {
    return { role: 'admin', status: 'active', canPublish: true, isSoleOwner: false };
  }
  if (roleRaw === 'editor') {
    return {
      role: 'editor',
      status: 'active',
      canPublish: Boolean(input.roleDoc.canPublish),
      isSoleOwner: false,
    };
  }
  if (roleRaw === 'viewer') {
    return { role: 'viewer', status: 'active', canPublish: false, isSoleOwner: false };
  }
  return { role: null, status: 'none', canPublish: false, isSoleOwner: false };
}

/**
 * Computes a deterministic Firestore-safe document ID for an email address using SHA-256 hex.
 */
export async function computeInviteIdForEmail(email: string): Promise<string> {
  const normalized = email.trim().toLowerCase();
  const encoder = new TextEncoder();
  const data = encoder.encode(normalized);
  const digest = await crypto.subtle.digest('SHA-256', data);
  const hex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `inv_${hex.slice(0, 48)}`;
}

export function isAuthRecent(authTimeSeconds: number | undefined, maxAgeSeconds = 600): boolean {
  if (typeof authTimeSeconds !== 'number' || !Number.isFinite(authTimeSeconds)) return false;
  const nowSeconds = Math.floor(Date.now() / 1000);
  return nowSeconds - authTimeSeconds <= maxAgeSeconds;
}
