# Vireya Ceylon Firestore Security Specification

## 1. Data Invariants
1. Only verified administrators (`admins/{uid}` or verified bootstrap emails `mchethiyabandara@gmail.com` and `vireyaceylon@gmail.com`) may create, update, or delete `admins`, `siteSettings`, `siteTexts`, `siteImages`, `packages`, `destinations`, or `gallery`, or delete `inquiries`.
2. Public visitors may only read `Published` documents in `siteTexts`, `siteImages`, `packages`, `destinations`, and `gallery`, plus `siteSettings/hero` via single-document `get`.
3. `inquiries` contain PII (`fullName`, `email`, `country`) and may ONLY be read by an administrator or the verified creator (`ownerId == request.auth.uid`).
4. Inquiry creation requires authenticated verified users (`request.auth.token.email_verified == true`), `ownerId == request.auth.uid`, initial `stage == 'New'`, and server timestamps (`createdAt == request.time`, `updatedAt == request.time`).
5. Once an inquiry reaches terminal `stage == 'Archived'`, non-admin updates are blocked.
6. All document IDs must match `^[a-zA-Z0-9_-]+$` and be at most 128 characters.
7. Every `siteImages` document must enforce `r2Key` (`^[a-zA-Z0-9][a-zA-Z0-9/_.-]*$`), `url` strictly matching `/r2/...`, allowed image MIME type (`image/jpeg`, `image/png`, `image/webp`, `image/avif`), and positive `sizeBytes` up to 15 MB.
8. Public `reviews` contain zero PII, restrict `rating` to integer `1..5`, enforce strict length limits (`authorName` 2..80, `location` <= 80, `journey` <= 100, `comment` 5..1000), mandate `status == 'Published'` and `createdAt == request.time` on public `create`, and restrict `update`/`delete` solely to verified admins.

## 2. Dirty Dozen Adversarial Payloads
1. **Unverified Admin Email Spoof**: Auth token with `email == 'mchethiyabandara@gmail.com'` or `'vireyaceylon@gmail.com'` and `email_verified == false` attempting `write` to `/packages/pkg1` -> `PERMISSION_DENIED`.
2. **Shadow Field Injection on Package**: Admin/user writing `isFeatured: true` ghost key to `/packages/pkg1` -> `PERMISSION_DENIED`.
3. **Oversized ID Poisoning**: Attempting `create` at `/packages/` + 200-char string -> `PERMISSION_DENIED`.
4. **Draft Package Leak via List**: Unauthenticated `list` on `/packages` without `where('status', '==', 'Published')` -> `PERMISSION_DENIED`.
5. **PII Blanket Read**: Non-admin user reading `/inquiries/inq1` owned by another UID -> `PERMISSION_DENIED`.
6. **PII List Scrape**: Non-admin user listing `/inquiries` without `where('ownerId', '==', uid)` -> `PERMISSION_DENIED`.
7. **Inquiry Owner Spoofing**: Signed-in user creating `/inquiries/inq1` with `ownerId: 'other-uid'` -> `PERMISSION_DENIED`.
8. **Inquiry Stage Skipping on Create**: User creating `/inquiries/inq1` with `stage: 'Replied'` -> `PERMISSION_DENIED`.
9. **Client Timestamp Forgery**: Creating `/inquiries/inq1` with backdated `createdAt` instead of `request.time` -> `PERMISSION_DENIED`.
10. **Immutable Field Mutation**: Updating `/inquiries/inq1` attempting to change `createdAt` or `ownerId` -> `PERMISSION_DENIED`.
11. **Terminal State Bypass**: Non-admin updating `/inquiries/inq1` when `existing().stage == 'Archived'` -> `PERMISSION_DENIED`.
12. **URL Scheme / Non-R2 Injection in Gallery & SiteImages**: Writing `javascript:alert(1)`, `data:image/png;base64,...`, or local path `/images/x.png` into `siteImages/{id}.url` or `gallery/{id}.url` -> `PERMISSION_DENIED`.
13. **Review Rating / Shadow Field / Mutation Bypass**: Public user submitting `rating: 6` or `rating: 4.5`, injecting a ghost `verified: true` key, backdating `createdAt`, or updating/deleting an existing `/reviews/{id}` document -> `PERMISSION_DENIED`.
