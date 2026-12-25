# Security Specification — مكتبة الأثر (Digital Library & Multi-Book CMS)

## 1. Data Invariants — Reader Data
1. Every document under `/users/{userId}` and its subcollections (`bookmarks`, `books`, `books/{bookId}/notes`, `wishlist`) is strictly private to the authenticated, email-verified user whose `request.auth.uid == userId`.
2. `ownerId` is immutable after creation and must always equal both `userId` and `request.auth.uid`.
3. `currentPage` and `pageNumber` must be integers strictly within `[1, 2000]`.
4. `viewMode` must be one of `'auto'`, `'single'`, `'spread'`; `theme` must be `'light'` or `'dark'`; `soundEnabled` must be boolean.
5. `createdAt` is immutable and must equal `request.time` on create. `updatedAt` must equal `request.time` on create and update.
6. Explicit max-length guards match `firebase-blueprint.json`. No shadow fields allowed (`hasOnly` / `affectedKeys().hasOnly(...)`).
7. Listing `/users` globally is forbidden. Subcollection queries require `ownerId == request.auth.uid` and parent document ownership verification.

## 2. Sole Ownership & RBAC Invariants
1. **No hardcoded owner emails in client-exposed React/TypeScript code** (`BOOTSTRAPPED_SUPER_ADMIN_EMAIL` removed).
2. **Single authoritative owner**: Stored at `/systemConfig/ownership` (`ownerUid`, `ownerEmail`, `transferVersion`, `initializedBy`, `initializedAt`, `updatedAt`).
3. **No first-user auto-claim**: `allow create, delete: if false;` on `/systemConfig/ownership`. Initial owner must be created in Firebase Console or via trusted Admin SDK environment (on Standard/Blaze projects).
4. **No browser-only ownership hijack**: `allow update` on `/systemConfig/ownership` is only possible inside an atomic two-party `writeBatch`:
   - Current owner (`isSoleOwner()` + `isRecentAuth()` within 10 min) creates `/ownershipTransfers/active` (`pending_recipient`, expires in 24h).
   - Incoming recipient signs in with the exact verified Google email and updates status to `accepted_by_recipient`, binding their real `toUid`.
   - Current owner re-authenticates (`isRecentAuth()`) and commits the atomic batch updating `ownership`, promoting `toUid` in `adminRoles`, deleting old owner's `adminRoles` doc, marking transfer `completed`, and appending an immutable `auditLogs` entry.
5. **Hierarchy enforcement**:
   - `super_admin` (sole owner) manages `admin`, `editor`, `viewer`.
   - `admin` manages `editor` and `viewer` only (never `admin` or `super_admin`).
   - `editor` edits drafts/pages/chapters; can publish/unpublish only if explicitly granted `canPublish == true`; cannot delete books/pages/chapters/categories/authors or manage users.
   - `viewer` has read-only access to non-public catalog data; cannot modify or delete anything.
6. **Verified Invite-to-UID binding (`/adminInvites/{sha256Email}`)**: Adding a team member creates a pending expiring invitation (never grants active privileges by email alone). Privileges bind to the user's real Firebase Auth UID only after verified Google sign-in and explicit acceptance in an atomic batch.
7. **Account Suspension**: Setting `adminRoles/{uid}.status = 'suspended'` immediately blocks access inside Firestore Rules (`isActiveRoleDoc()`).
8. **Audit Log Integrity (`/auditLogs/{logId}`)**: Append-only (`update, delete: if false`). Rules enforce `actorUid == request.auth.uid`, `actorEmail.lower() == request.auth.token.email.lower()`, and `actorRole == effectiveCallerRole()`.
9. **Storage Rules (`storage.rules`)**: Validates verified Firebase Auth Custom Claims (`request.auth.token.role`), blocks dangerous/executable/HTML/SVG filenames, enforces MIME types and size limits, and restricts deletes to `admin` / `super_admin`. Note: because Firestore is a **named** database (`ai-studio-586a6bd3-c4c1-42f4-8fc3-97de37086931`), `storage.rules` cannot call `firestore.get()`.

## 3. Adversarial Test Cases (All Must Return PERMISSION_DENIED)
1. Unauthenticated read of `/users/alice`, `/adminRoles`, `/auditLogs`, `/systemConfig/ownership`.
2. Regular user attempts to create `/systemConfig/ownership` (first-user auto-claim).
3. Regular user attempts to create `/adminRoles/{ownUid}` with `role: 'admin'` or `'super_admin'` without a valid pending invite.
4. Invited `editor` attempts to accept invite while escalating `role` to `'admin'` or `'super_admin'`.
5. Suspended `admin` (`status: 'suspended'`) attempts to update a book or list `adminRoles`.
6. Active `admin` attempts to modify/delete the sole owner's record, create another `admin`, or promote themselves to `super_admin`.
7. Active `editor` (with `canPublish: false`) attempts to set a book's status to `'published'` or delete a book/page/chapter.
8. Active `viewer` attempts to create/update/delete any book, page, chapter, category, author, or role.
9. Caller attempts to write an `auditLogs` entry claiming `actorRole: 'super_admin'` when their real role is `'editor'`.
10. Caller attempts to update or delete any `auditLogs` entry.
11. Current owner attempts to update `/systemConfig/ownership` directly without a recipient-accepted `/ownershipTransfers/active` record or without fresh Google re-authentication (`auth_time` > 10m).
12. Recipient attempts to finalize ownership transfer themselves before the current owner confirms.
13. Random user attempts to accept an ownership transfer addressed to a different email.
14. Uploading `.svg`, `.html`, `.js`, or `.exe` to Firebase Storage.
15. Non-admin `editor` attempting to delete a cover, PDF, or page file from Firebase Storage.
