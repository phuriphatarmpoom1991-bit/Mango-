import { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { OWNER_EMAIL } from '../types';

export type SecurityRole = 'guest' | 'customer' | 'admin';
export type AppView = 'customer-apply' | 'admin-backoffice';

export const CUSTOMER_APPLY_PATH = '/apply';
export const ADMIN_BACKOFFICE_PATH = '/admin';

export function normalizePathname(pathname: string): string {
  const trimmed = pathname.replace(/\/+$/, '');
  return trimmed === '' ? '/' : trimmed;
}

export function isBackofficePath(pathname: string): boolean {
  const normalized = normalizePathname(pathname);
  return (
    normalized === ADMIN_BACKOFFICE_PATH ||
    normalized.startsWith(`${ADMIN_BACKOFFICE_PATH}/`)
  );
}

export function isExplicitCustomerPath(pathname: string): boolean {
  const normalized = normalizePathname(pathname);
  return (
    normalized === CUSTOMER_APPLY_PATH ||
    normalized.startsWith(`${CUSTOMER_APPLY_PATH}/`)
  );
}

export interface SecurityFilterState {
  role: SecurityRole;
  isAdmin: boolean;
  canAccessBackoffice: boolean;
  canSeeBackofficeMenu: boolean;
  checkingRole: boolean;
}

/**
 * Security Filter Hook
 * Evaluates Firebase Auth identity + Firestore /admins/{uid} lookup.
 * Ensures unauthenticated users ("guest") and regular customers ("customer")
 * are strictly isolated to the Customer Apply view with zero back-office access.
 */
export function useSecurityFilter(
  user: User | null,
  authReady: boolean
): SecurityFilterState {
  const [firestoreAdminFlag, setFirestoreAdminFlag] = useState(false);
  const [checkingRole, setCheckingRole] = useState(false);

  const isPrimaryOwner = Boolean(
    user?.emailVerified &&
      user.email?.toLowerCase() === OWNER_EMAIL.toLowerCase()
  );

  useEffect(() => {
    if (!authReady) {
      return;
    }

    if (!user || !user.emailVerified) {
      setFirestoreAdminFlag(false);
      setCheckingRole(false);
      return;
    }

    if (isPrimaryOwner) {
      setFirestoreAdminFlag(true);
      setCheckingRole(false);
      return;
    }

    let cancelled = false;
    setCheckingRole(true);

    getDoc(doc(db, 'admins', user.uid))
      .then((snap) => {
        if (!cancelled) {
          setFirestoreAdminFlag(snap.exists());
          setCheckingRole(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setFirestoreAdminFlag(false);
          setCheckingRole(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [user, authReady, isPrimaryOwner]);

  const isAdmin = Boolean(
    user?.emailVerified && (isPrimaryOwner || firestoreAdminFlag)
  );

  const role: SecurityRole = !user
    ? 'guest'
    : isAdmin
      ? 'admin'
      : 'customer';

  return {
    role,
    isAdmin,
    canAccessBackoffice: isAdmin,
    canSeeBackofficeMenu: isAdmin,
    checkingRole: !authReady || checkingRole,
  };
}

/**
 * Resolves which view is permitted under the active Security Filter.
 * - Guests on / or /apply -> strictly 'customer-apply' (back-office hidden)
 * - Authenticated non-admin customers on ANY route -> strictly 'customer-apply'
 * - Guests on /admin -> 'admin-backoffice' (renders isolated sign-in gate only, zero menu/data)
 * - Verified Admins on /apply -> 'customer-apply' (previewing customer view)
 * - Verified Admins on / or /admin -> 'admin-backoffice'
 */
export function resolveFilteredView(
  pathname: string,
  security: SecurityFilterState
): AppView {
  if (security.role === 'admin') {
    return isExplicitCustomerPath(pathname)
      ? 'customer-apply'
      : 'admin-backoffice';
  }

  if (security.role === 'guest' && isBackofficePath(pathname)) {
    return 'admin-backoffice';
  }

  return 'customer-apply';
}
