import { initializeApp } from 'firebase/app';
import {
  browserPopupRedirectResolver,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  type User,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export function isEmbeddedIframe(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

function getFirebaseErrorCode(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err && typeof err.code === 'string') {
    return err.code;
  }
  return '';
}

function waitForAuthUser(timeoutMs: number): Promise<User | null> {
  if (auth.currentUser) return Promise.resolve(auth.currentUser);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (u: User | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      unsub();
      resolve(u);
    };
    const unsub = onAuthStateChanged(auth, (u) => {
      if (u) finish(u);
    });
    const timer = window.setTimeout(() => finish(auth.currentUser), timeoutMs);
  });
}

export interface FormattedAuthError {
  code: string;
  message: string;
  suggestRedirect: boolean;
}

export function formatAuthError(err: unknown): FormattedAuthError {
  const code = getFirebaseErrorCode(err);
  const embedded = isEmbeddedIframe();
  const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';

  if (code === 'auth/popup-closed-by-user') {
    return {
      code,
      message: embedded
        ? 'Google closed the sign-in popup before returning your account. Try again, disable popup/tracking blockers for this site, or open the app in a separate browser tab.'
        : 'The Google sign-in popup closed before finishing. Try again, allow popups/third-party cookies for this site, or use Redirect sign-in below.',
      suggestRedirect: !embedded,
    };
  }
  if (code === 'auth/popup-blocked') {
    return {
      code,
      message: embedded
        ? 'Your browser blocked the Google sign-in popup. Allow popups for this site and try again.'
        : 'Your browser blocked the Google sign-in popup. Allow popups or use Redirect sign-in below.',
      suggestRedirect: !embedded,
    };
  }
  if (code === 'auth/cancelled-popup-request') {
    return {
      code,
      message: 'Another sign-in popup was already open. Please try signing in once.',
      suggestRedirect: false,
    };
  }
  if (code === 'auth/unauthorized-domain') {
    return {
      code,
      message: `Domain "${host}" is not authorized for Google Sign-In. Add it in Firebase Console → Authentication → Settings → Authorized domains.`,
      suggestRedirect: false,
    };
  }
  if (code === 'auth/network-request-failed') {
    return {
      code,
      message: 'Network error during Google sign-in. Check your connection and try again.',
      suggestRedirect: false,
    };
  }
  return {
    code,
    message: err instanceof Error ? err.message : 'Google sign-in failed. Please try again.',
    suggestRedirect: !embedded && code.startsWith('auth/popup'),
  };
}

/**
 * Resilient Google popup sign-in.
 * Waits briefly if Firebase reports auth/popup-closed-by-user or cancelled-popup-request
 * because cross-origin OAuth handoff events (especially after clicking "Continue" in
 * iframes, Safari, Firefox, or mobile browsers) can arrive right after the popup closes.
 */
export async function signInWithGoogle(): Promise<User> {
  try {
    const cred = await signInWithPopup(auth, googleProvider, browserPopupRedirectResolver);
    return cred.user;
  } catch (err) {
    const code = getFirebaseErrorCode(err);
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      const recoveredUser = await waitForAuthUser(3000);
      if (recoveredUser) {
        return recoveredUser;
      }
    }
    throw err;
  }
}

export async function signInWithGoogleRedirect(): Promise<void> {
  await signInWithRedirect(auth, googleProvider, browserPopupRedirectResolver);
}

export async function checkGoogleRedirectResult(): Promise<User | null> {
  if (isEmbeddedIframe()) return null;
  const result = await getRedirectResult(auth, browserPopupRedirectResolver);
  return result?.user ?? null;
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
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: Array<{
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }>;
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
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
        auth.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function parseFirestoreErrorMessage(err: unknown): string {
  if (!(err instanceof Error)) return 'Database request failed. Please try again.';
  try {
    const parsed = JSON.parse(err.message) as { error?: string };
    if (parsed.error) {
      if (parsed.error.toLowerCase().includes('quota exceeded')) {
        return 'Daily database quota exceeded. Quota resets at midnight Pacific.';
      }
      if (parsed.error.toLowerCase().includes('permission')) {
        return 'You do not have permission for this action. Please sign in with a verified Google account.';
      }
      return parsed.error;
    }
  } catch {
    // not JSON
  }
  return err.message;
}

let connectionChecked = false;
export async function testConnection(): Promise<void> {
  if (connectionChecked) return;
  connectionChecked = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration: client is offline.');
    }
    // Expected permission denial on /test/connection when rules are locked down
  }
}
