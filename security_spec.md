# Firestore Security Specification

## 1. Data Invariants
1. **Identity & Email Verification**: Every read and write requires an authenticated user with a verified email (`request.auth != null && request.auth.token.email_verified == true`).
2. **Debtor PII Isolation**: Customers may only read/list their own debtor applications (`resource.data.applicantUid == request.auth.uid`). Only the verified owner/admin (`isAdmin()`) can read/list all debtors, update approval/payment statuses, or delete records.
3. **Immutable Audit Fields**: `applicantUid`, `applicantEmail`, `createdAt` on `/debtors/{debtorId}`, and `createdByUid`, `createdAt` on `/notifications/{notificationId}` cannot be changed after creation.
4. **Server Timestamp Integrity**: `createdAt`, `updatedAt`, and `paidAt` must strictly equal `request.time`.
5. **Payment Ledger Master Gate**: Every payment in `/debtors/{debtorId}/payments/{paymentId}` must reference an existing parent debtor document and match `debtorId`.
6. **Atomic New-Application Notification**: Non-admin users can only create notifications of type `new_application` with `isRead: false` when atomically creating the referenced `/debtors/{debtorId}` document in the same batch (`existsAfter`).
7. **Strict Schema Enforcement**: No shadow/extra fields are allowed on any collection (`hasAll` + `hasOnly` on create, `affectedKeys().hasOnly()` on update).
8. **Chat & Slip Integrity**: Messages in `/debtors/{debtorId}/messages/{messageId}` are strictly scoped to the parent debtor's `applicantUid` and `isAdmin()`. Customers cannot set `verifiedByOwner: true` or spoof `senderRole: 'owner'`. Customers may create `slip_submitted` notifications only for their own existing debtor record.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated Debtor Read**: Unauthenticated client calls `getDocs(collection(db, 'debtors'))` -> DENIED.
2. **Unverified Email Write**: Authenticated user with `email_verified: false` attempts to create `/debtors/d1` -> DENIED.
3. **Applicant Spoofing**: User A attempts to create `/debtors/d2` with `applicantUid: 'user_b'` -> DENIED.
4. **Self-Approval Escalation**: Non-admin user creates `/debtors/d3` with `approvalStatus: 'approved'` or `approvedAmount: 50000` -> DENIED.
5. **Shadow Ghost Field Injection**: User creates `/debtors/d4` including extra field `isVip: true` -> DENIED.
6. **Cross-Tenant PII Read**: Non-admin User A attempts `getDoc(doc(db, 'debtors', 'user_b_debtor'))` -> DENIED.
7. **Client Query Bypass / Blanket List**: Non-admin User A queries `collection(db, 'debtors')` without `where('applicantUid', '==', uid)` -> DENIED.
8. **Fake Timestamp Backdating**: User creates `/debtors/d5` with client-supplied `createdAt: Timestamp(2020-01-01)` instead of `serverTimestamp()` -> DENIED.
9. **ID Poisoning / Resource Exhaustion**: User creates `/debtors/<1500-char-invalid-id>` or `fullName` > 120 chars -> DENIED.
10. **Non-Admin Payment Status Tampering**: Non-admin User A attempts to update `paymentStatus: 'paid'` on their own debtor record -> DENIED.
11. **Orphaned Payment Write**: Admin attempts to create `/debtors/nonexistent_id/payments/p1` -> DENIED.
12. **Fake Notification Spoof**: Non-admin user creates `/notifications/n1` with `type: 'payment_received'` or `type: 'slip_submitted'` referencing someone else's `debtorId` -> DENIED.
