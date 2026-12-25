/**
 * Reference Firebase Cloud Function (2nd Gen / Admin SDK) to sync:
 *  - `/systemConfig/ownership` -> `{ role: 'super_admin', owner: true }`
 *  - `/adminRoles/{uid}` -> `{ role: 'admin' | 'editor' | 'viewer' }` (or `{ role: null }` when suspended/deleted)
 *
 * IMPORTANT:
 * - Requires a user-owned Standard Google Cloud / Firebase project with Blaze billing (for Cloud Functions)
 *   and IAM permissions (`roles/firebaseauth.admin` + `roles/datastore.viewer`).
 * - Will NOT run on a Google-hosted Starter Tier project.
 * - Never commit or paste a Service Account Private Key in chat or source control.
 *   Use Application Default Credentials (`gcloud auth application-default login`) locally,
 *   or the default Cloud Functions runtime identity when deployed.
 *
 * Why needed?
 * This app uses a named Firestore database (`ai-studio-586a6bd3-c4c1-42f4-8fc3-97de37086931`).
 * Firebase Storage Security Rules cannot call `firestore.get()` on a named database,
 * so `storage.rules` verifies `request.auth.token.role` Custom Claims.
 */
/*
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { getApps, getApp, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

const DATABASE_ID = 'ai-studio-586a6bd3-c4c1-42f4-8fc3-97de37086931';
const app = getApps().length ? getApp() : initializeApp();
const adminDb = getFirestore(app, DATABASE_ID);
const adminAuth = getAuth(app);

export const syncOwnershipClaim = onDocumentWritten(
  {
    document: 'systemConfig/ownership',
    database: DATABASE_ID,
  },
  async (event) => {
    const beforeOwnerUid = event.data?.before.data()?.ownerUid as string | undefined;
    const afterOwnerUid = event.data?.after.data()?.ownerUid as string | undefined;

    if (beforeOwnerUid && beforeOwnerUid !== afterOwnerUid) {
      await adminAuth.setCustomUserClaims(beforeOwnerUid, { role: null, owner: false });
      await adminAuth.revokeRefreshTokens(beforeOwnerUid);
    }

    if (afterOwnerUid) {
      await adminAuth.setCustomUserClaims(afterOwnerUid, { role: 'super_admin', owner: true });
      await adminAuth.revokeRefreshTokens(afterOwnerUid);
    }
  }
);

export const syncAdminRoleClaim = onDocumentWritten(
  {
    document: 'adminRoles/{uid}',
    database: DATABASE_ID,
  },
  async (event) => {
    const uid = event.params.uid;
    const ownershipSnap = await adminDb.doc('systemConfig/ownership').get();
    const ownerUid = ownershipSnap.exists ? (ownershipSnap.data()?.ownerUid as string | undefined) : undefined;

    // Never downgrade the active sole owner via adminRoles changes
    if (ownerUid && uid === ownerUid) {
      await adminAuth.setCustomUserClaims(uid, { role: 'super_admin', owner: true });
      return;
    }

    const afterData = event.data?.after.data();
    if (!afterData || afterData.status === 'suspended') {
      await adminAuth.setCustomUserClaims(uid, { role: null, owner: false });
      await adminAuth.revokeRefreshTokens(uid);
      return;
    }

    const role = afterData.role;
    if (['admin', 'editor', 'viewer'].includes(role)) {
      await adminAuth.setCustomUserClaims(uid, { role, owner: false });
      await adminAuth.revokeRefreshTokens(uid);
    } else {
      await adminAuth.setCustomUserClaims(uid, { role: null, owner: false });
      await adminAuth.revokeRefreshTokens(uid);
    }
  }
);
*/
export {};
