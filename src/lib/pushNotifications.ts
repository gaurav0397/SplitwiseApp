import { deleteDoc, doc, setDoc } from 'firebase/firestore';
import {
  getMessaging,
  getToken,
  isSupported,
  onMessage,
  type Messaging,
} from 'firebase/messaging';
import {
  firebaseConfig,
  getDb,
  getFirebaseApp,
  isFirebaseConfigured,
  trackFirestoreWrite,
} from './firebase';

const VAPID_KEY = (import.meta.env.VITE_FIREBASE_VAPID_KEY ?? '').trim();
const PUSH_SW_SCOPE = '/firebase-cloud-messaging-push-scope';

export const isPushConfigured = Boolean(VAPID_KEY && isFirebaseConfigured);

function pushEnabledKey(groupSlug: string): string {
  return `splitlocal_push_enabled_${groupSlug}`;
}

function pushTokenHashKey(groupSlug: string): string {
  return `splitlocal_push_hash_${groupSlug}`;
}

export function isPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'Notification' in window &&
    'serviceWorker' in navigator
  );
}

/**
 * Returns true on iOS Safari when NOT running as an installed Home Screen PWA.
 * Apple only permits Web Push in standalone Home Screen web apps (iOS 16.4+).
 */
export function isIosNonStandalone(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return false;
  }
  const ua = navigator.userAgent || '';
  const isIos =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (!isIos) return false;

  const displayStandalone = window.matchMedia?.(
    '(display-mode: standalone)',
  ).matches;
  const safariStandalone =
    'standalone' in navigator &&
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone);

  return !displayStandalone && !safariStandalone;
}

export function isGroupAlertsEnabled(groupSlug: string): boolean {
  if (!isPushSupported()) return false;
  if (Notification.permission !== 'granted') return false;
  try {
    return localStorage.getItem(pushEnabledKey(groupSlug)) === 'true';
  } catch {
    return false;
  }
}

export async function hashFcmToken(token: string): Promise<string> {
  if (
    typeof crypto !== 'undefined' &&
    crypto.subtle &&
    typeof TextEncoder !== 'undefined'
  ) {
    const bytes = new TextEncoder().encode(token);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
      .slice(0, 40);
  }

  // Deterministic fallback if crypto.subtle is unavailable
  let hash = 2166136261;
  for (let i = 0; i < token.length; i += 1) {
    hash ^= token.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `tok_${(hash >>> 0).toString(36)}`;
}

function buildMessagingSwUrl(): string {
  const params = new URLSearchParams({
    apiKey: firebaseConfig.apiKey,
    authDomain: firebaseConfig.authDomain,
    projectId: firebaseConfig.projectId,
    storageBucket: firebaseConfig.storageBucket,
    messagingSenderId: firebaseConfig.messagingSenderId,
    appId: firebaseConfig.appId,
  });
  return `/firebase-messaging-sw.js?${params.toString()}`;
}

async function waitForActiveWorker(
  registration: ServiceWorkerRegistration,
): Promise<void> {
  if (registration.active) return;
  const worker = registration.installing ?? registration.waiting;
  if (!worker) return;

  await new Promise<void>((resolve) => {
    const timer = window.setTimeout(resolve, 4000);
    worker.addEventListener('statechange', () => {
      if (worker.state === 'activated') {
        window.clearTimeout(timer);
        resolve();
      }
    });
  });
}

async function getMessagingIfSupported(): Promise<Messaging | null> {
  if (!isFirebaseConfigured || !isPushSupported()) return null;
  const supported = await isSupported().catch(() => false);
  if (!supported) return null;
  return getMessaging(getFirebaseApp());
}

/**
 * Request Notification permission, register /firebase-messaging-sw.js, obtain FCM
 * token, and store { token, memberId, updatedAt } in groups/{groupSlug}/tokens/{tokenHash}.
 */
export async function enableGroupNotifications(
  groupSlug: string,
  memberId: string,
): Promise<string> {
  if (!isPushSupported()) {
    throw new Error('Push notifications are not supported in this browser.');
  }
  if (isIosNonStandalone()) {
    throw new Error(
      'Tap Share -> Add to Home Screen first to enable iPhone push notifications.',
    );
  }
  if (!isPushConfigured) {
    throw new Error(
      'Push notifications require VITE_FIREBASE_VAPID_KEY in your .env file.',
    );
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error(
      permission === 'denied'
        ? 'Notification permission was blocked in browser settings.'
        : 'Notification permission was not granted.',
    );
  }

  const messaging = await getMessagingIfSupported();
  if (!messaging) {
    throw new Error('Firebase Cloud Messaging is not supported on this device.');
  }

  const registration = await navigator.serviceWorker.register(
    buildMessagingSwUrl(),
    { scope: PUSH_SW_SCOPE },
  );
  await waitForActiveWorker(registration);

  const token = await getToken(messaging, {
    vapidKey: VAPID_KEY,
    serviceWorkerRegistration: registration,
  });

  if (!token) {
    throw new Error('Could not obtain a push notification token.');
  }

  const tokenHash = await hashFcmToken(token);
  await trackFirestoreWrite(async () => {
    const db = getDb();
    await setDoc(doc(db, 'groups', groupSlug, 'tokens', tokenHash), {
      token,
      memberId,
      updatedAt: Date.now(),
    });
  });

  try {
    localStorage.setItem(pushEnabledKey(groupSlug), 'true');
    localStorage.setItem(pushTokenHashKey(groupSlug), tokenHash);
  } catch {
    // Ignore storage errors
  }

  return tokenHash;
}

export async function disableGroupNotifications(
  groupSlug: string,
): Promise<void> {
  let tokenHash: string | null = null;
  try {
    tokenHash = localStorage.getItem(pushTokenHashKey(groupSlug));
    localStorage.removeItem(pushEnabledKey(groupSlug));
    localStorage.removeItem(pushTokenHashKey(groupSlug));
  } catch {
    // Ignore
  }

  if (tokenHash && isFirebaseConfigured) {
    await trackFirestoreWrite(async () => {
      const db = getDb();
      await deleteDoc(doc(db, 'groups', groupSlug, 'tokens', tokenHash));
    }).catch(() => {
      // Ignore if already removed or offline
    });
  }
}

export interface ForegroundNotificationPayload {
  title: string;
  body: string;
  url?: string;
}

/**
 * Subscribe to foreground FCM messages so an active screen shows an in-app
 * toast banner instead of duplicate OS popups.
 */
export function subscribeForegroundMessages(
  onAlert: (payload: ForegroundNotificationPayload) => void,
): () => void {
  let unsub: (() => void) | null = null;
  let disposed = false;

  void getMessagingIfSupported().then((messaging) => {
    if (disposed || !messaging) return;
    unsub = onMessage(messaging, (payload) => {
      const title =
        payload.notification?.title ?? payload.data?.title ?? 'SplitLocal';
      const body =
        payload.notification?.body ?? payload.data?.body ?? 'Group updated';
      const url = payload.data?.url;
      onAlert({ title, body, url });
    });
  });

  return () => {
    disposed = true;
    unsub?.();
  };
}

export interface NotifyGroupPayload {
  groupSlug: string;
  title: string;
  body: string;
  url: string;
  excludeMemberId?: string;
}

/**
 * Non-blocking push trigger to the /api/notify Vercel serverless function.
 */
export function sendGroupPushNotification(payload: NotifyGroupPayload): void {
  if (typeof fetch !== 'function') return;
  void fetch('/api/notify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }).catch(() => {
    // Never block or fail local expense/settlement saves if push endpoint is offline
  });
}
