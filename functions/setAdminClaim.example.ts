/**
 * Reference Firebase Cloud Function (2nd Gen / Admin SDK) to sync Firestore `adminRoles/{uid}`
 * into Firebase Auth Custom Claims (`{ role: 'admin' | 'editor' | 'viewer' }`).
 *
 * Why needed?
 * This app uses a named Firestore database (`ai-studio-586a6bd3-c4c1-42f4-8fc3-97de37086931`).
 * Firebase Storage Security Rules cannot call `firestore.get()` on a named database,
 * so `storage.rules` verifies the owner email directly AND trusts `request.auth.token.role`
 * for additional editors/admins.
 *
 * Deploy inside a separate `functions/` Firebase package using `firebase deploy --only functions`.
 */
/*
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

initializeApp();

const DATABASE_ID = 'ai-studio-586a6bd3-c4c1-42f4-8fc3-97de37086931';

export const syncAdminRoleClaim = onDocumentWritten(
  {
    document: 'adminRoles/{uid}',
    database: DATABASE_ID,
  },
  async (event) => {
    const uid = event.params.uid;
    const afterData = event.data?.after.data();
    const auth = getAuth();

    if (!afterData) {
      await auth.setCustomUserClaims(uid, { role: null });
      return;
    }

    const role = afterData.role;
    if (['super_admin', 'admin', 'editor', 'viewer'].includes(role)) {
      await auth.setCustomUserClaims(uid, { role });
    }
  }
);
*/
export {};
