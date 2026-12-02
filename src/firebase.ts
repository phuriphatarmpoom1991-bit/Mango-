import { initializeApp } from 'firebase/app';
import type { User } from 'firebase/auth';
import { getAuth, GoogleAuthProvider, signInWithPopup } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export interface SafeSignInResult {
  user: User | null;
  cancelled: boolean;
  errorMessage: string | null;
}

let activeSignInPromise: Promise<SafeSignInResult> | null = null;

export async function signInWithGoogleSafe(): Promise<SafeSignInResult> {
  if (activeSignInPromise) {
    return activeSignInPromise;
  }

  activeSignInPromise = (async () => {
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      return {
        user: cred.user,
        cancelled: false,
        errorMessage: null,
      };
    } catch (err: unknown) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      const message = err instanceof Error ? err.message : '';

      if (
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/cancelled-popup-request' ||
        message.includes('popup-closed-by-user') ||
        message.includes('cancelled-popup-request')
      ) {
        return {
          user: null,
          cancelled: true,
          errorMessage: null,
        };
      }

      if (code === 'auth/popup-blocked' || message.includes('popup-blocked')) {
        return {
          user: null,
          cancelled: false,
          errorMessage:
            'เบราว์เซอร์บล็อกหน้าต่างเข้าสู่ระบบ กรุณาอนุญาตป๊อปอัป (Pop-up) แล้วลองใหม่อีกครั้ง',
        };
      }

      if (code === 'auth/unauthorized-domain') {
        return {
          user: null,
          cancelled: false,
          errorMessage:
            'โดเมนนี้ยังไม่ได้รับอนุญาตในการตั้งค่า Firebase Auth กรุณาตรวจสอบ Authorized Domains',
        };
      }

      if (code === 'auth/network-request-failed') {
        return {
          user: null,
          cancelled: false,
          errorMessage: 'การเชื่อมต่อเครือข่ายขัดข้อง กรุณาลองใหม่อีกครั้ง',
        };
      }

      return {
        user: null,
        cancelled: false,
        errorMessage: 'ไม่สามารถเข้าสู่ระบบด้วย Google ได้ กรุณาลองใหม่อีกครั้ง',
      };
    } finally {
      activeSignInPromise = null;
    }
  })();

  return activeSignInPromise;
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes('the client is offline')
    ) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();
