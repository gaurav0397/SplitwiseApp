import { onAuthStateChanged } from 'firebase/auth';
import { useEffect, useState } from 'react';
import {
  ensureAnonymousSignIn,
  getFirebaseAuth,
  isFirebaseConfigured,
} from '../lib/firebase';

export interface AuthState {
  uid: string | null;
  authReady: boolean;
  authError: string | null;
}

export function useAuth(): AuthState {
  const [state, setState] = useState<AuthState>({
    uid: null,
    authReady: !isFirebaseConfigured,
    authError: isFirebaseConfigured
      ? null
      : 'Firebase environment variables are missing.',
  });

  useEffect(() => {
    if (!isFirebaseConfigured) return;

    const auth = getFirebaseAuth();
    let cancelled = false;

    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (cancelled) return;
      if (user) {
        setState({ uid: user.uid, authReady: true, authError: null });
      } else {
        ensureAnonymousSignIn().catch((err: unknown) => {
          if (cancelled) return;
          const message =
            err instanceof Error
              ? err.message
              : 'Failed to sign in anonymously.';
          setState({ uid: null, authReady: true, authError: message });
        });
      }
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  return state;
}
