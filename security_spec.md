# Security Specification — يبقى الأثر (Digital Flipbook Reader)

## 1. Data Invariants
1. Every document under `/users/{userId}` and `/users/{userId}/bookmarks/{bookmarkId}` is strictly private to the authenticated, email-verified user whose `request.auth.uid == userId`.
2. `ownerId` is immutable after creation and must always equal both `userId` (the path wildcard) and `request.auth.uid`.
3. `currentPage` and `pageNumber` must be integers strictly within `[1, 90]`.
4. `viewMode` must be one of `'auto'`, `'single'`, `'spread'`.
5. `theme` must be one of `'light'`, `'dark'`.
6. `soundEnabled` must be a boolean.
7. `createdAt` is immutable and must equal `request.time` on create. `updatedAt` must equal `request.time` on both create and update.
8. Every string has an explicit maximum length guard matching `firebase-blueprint.json` (`displayName <= 100`, `label <= 120`, `note <= 1000`, `ownerId <= 128`).
9. Document IDs must match `^[a-zA-Z0-9_\-]+$` and be at most 128 characters.
10. No shadow fields are allowed on create (`hasOnly`) or update (`affectedKeys().hasOnly(...)`).
11. Listing `/users` globally is forbidden. Listing `/users/{userId}/bookmarks` is restricted to `isOwner(userId)` AND explicitly evaluates `resource.data.ownerId == request.auth.uid`.
12. Accessing a bookmark requires verifying the parent `/users/{userId}` document exists and belongs to the authenticated user (Master Gate).

## 2. The "Dirty Dozen" Adversarial Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated read of `/users/alice`**: `{}` (no auth) -> Denied.
2. **Cross-user read of `/users/alice` by `bob`**: `auth.uid = 'bob'` -> Denied.
3. **Global list of `/users`**: `list('/users')` as authenticated user -> Denied.
4. **Identity spoofing on create `/users/alice`**: `{ ownerId: 'bob', ... }` -> Denied.
5. **Shadow field on create `/users/alice`**: `{ ..., isAdmin: true }` -> Denied.
6. **Out-of-range page on `/users/alice`**: `{ ..., currentPage: 999 }` -> Denied.
7. **Invalid enum on `/users/alice`**: `{ ..., viewMode: 'carousel' }` -> Denied.
8. **Timestamp forgery on create `/users/alice`**: `{ ..., createdAt: '2020-01-01T00:00:00Z' }` -> Denied.
9. **Immutable field tampering on update `/users/alice`**: `{ ownerId: 'charlie' }` -> Denied.
10. **Value poisoning on update `/users/alice/bookmarks/page-05`**: `{ note: '<1500 chars>' }` -> Denied.
11. **ID poisoning on `/users/alice/bookmarks/invalid$id!`**: invalid characters -> Denied.
12. **Unverified email write to `/users/alice`**: `auth.token.email_verified = false` -> Denied.

## 3. Release Subscriptions (`releaseSubscriptions/{subId}`) Invariants
13. Anonymous or unverified writes to `/releaseSubscriptions/{subId}` -> Denied (`isVerifiedUser()` required).
14. Spoofed `ownerId`, mismatched `email != request.auth.token.email.lower()`, or non-deterministic `subId != bookId + '_' + uid` -> Denied (prevents duplicate spam and subscribing other people's emails).
15. Listing or updating `/releaseSubscriptions` -> Denied. `get` and `delete` are strictly owner-only (`existing().ownerId == request.auth.uid`).
16. Allowing unauthenticated (signed-out) email subscriptions safely with rate-limiting and CAPTCHA requires a trusted backend (Cloud Function or Cloudflare Worker + Turnstile).

