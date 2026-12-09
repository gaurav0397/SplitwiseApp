import {
  getApp,
  getApps,
  initializeApp,
  type FirebaseApp,
} from 'firebase/app';
import { getAuth, signInAnonymously, type Auth } from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  type Firestore,
} from 'firebase/firestore';

export const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY ?? '',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN ?? '',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID ?? '',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET ?? '',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID ?? '',
  appId: import.meta.env.VITE_FIREBASE_APP_ID ?? '',
};

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId,
);

let app: FirebaseApp | null = null;
let dbInstance: Firestore | null = null;
let authInstance: Auth | null = null;

if (isFirebaseConfigured) {
  if (getApps().length === 0) {
    app = initializeApp(firebaseConfig);
    dbInstance = initializeFirestore(app, {
      localCache: persistentLocalCache(),
      experimentalAutoDetectLongPolling: true,
    });
  } else {
    app = getApp();
    dbInstance = getFirestore(app);
  }
  authInstance = getAuth(app);
}

let activeFirestoreWrites = 0;

export function hasActiveFirestoreWrites(): boolean {
  return activeFirestoreWrites > 0;
}

export async function trackFirestoreWrite<T>(
  operation: () => Promise<T>,
): Promise<T> {
  activeFirestoreWrites += 1;
  try {
    return await operation();
  } finally {
    activeFirestoreWrites = Math.max(0, activeFirestoreWrites - 1);
  }
}

export function getFirebaseApp(): FirebaseApp {
  if (!app) {
    throw new Error(
      'Firebase is not configured. Add VITE_FIREBASE_* values to your .env file.',
    );
  }
  return app;
}

export function getDb(): Firestore {
  if (!dbInstance) {
    throw new Error(
      'Firebase is not configured. Add VITE_FIREBASE_* values to your .env file.',
    );
  }
  return dbInstance;
}

export function getFirebaseAuth(): Auth {
  if (!authInstance) {
    throw new Error(
      'Firebase Auth is not configured. Add VITE_FIREBASE_* values to your .env file.',
    );
  }
  return authInstance;
}

export async function ensureAnonymousSignIn(): Promise<string> {
  const auth = getFirebaseAuth();
  if (auth.currentUser) {
    return auth.currentUser.uid;
  }
  const credential = await signInAnonymously(auth);
  return credential.user.uid;
}
