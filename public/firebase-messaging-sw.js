/* eslint-disable no-undef */
importScripts('https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js');

(function initFirebaseMessagingSw() {
  try {
    const params = new URL(self.location.href).searchParams;
    const apiKey = params.get('apiKey') || '';
    const authDomain = params.get('authDomain') || '';
    const projectId = params.get('projectId') || '';
    const storageBucket = params.get('storageBucket') || '';
    const messagingSenderId = params.get('messagingSenderId') || '';
    const appId = params.get('appId') || '';

    if (apiKey && projectId && messagingSenderId && appId) {
      if (!firebase.apps.length) {
        firebase.initializeApp({
          apiKey,
          authDomain,
          projectId,
          storageBucket,
          messagingSenderId,
          appId,
        });
      }

      const messaging = firebase.messaging();
      messaging.onBackgroundMessage((payload) => {
        const title =
          (payload.notification && payload.notification.title) ||
          (payload.data && payload.data.title) ||
          'SplitLocal';
        const body =
          (payload.notification && payload.notification.body) ||
          (payload.data && payload.data.body) ||
          'Group activity updated';
        const url = (payload.data && payload.data.url) || '/';

        return self.registration.showNotification(title, {
          body,
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          data: { url },
        });
      });
    }
  } catch (err) {
    // Ignore initialization errors when inspected directly without config params
    console.warn('[firebase-messaging-sw] init skipped:', err);
  }
})();

self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const data = event.notification && event.notification.data;
  const fcmMsg = data && data.FCM_MSG;
  const targetPath =
    (data && data.url) ||
    (fcmMsg && fcmMsg.data && fcmMsg.data.url) ||
    (fcmMsg && fcmMsg.fcmOptions && fcmMsg.fcmOptions.link) ||
    '/';

  const resolvedUrl = new URL(targetPath, self.location.origin).href;

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then(async (clientList) => {
        for (const client of clientList) {
          if (client.url.startsWith(self.location.origin) && 'focus' in client) {
            if ('navigate' in client && client.url !== resolvedUrl) {
              try {
                await client.navigate(resolvedUrl);
              } catch {
                // Ignore navigation error and still focus client
              }
            }
            return client.focus();
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(resolvedUrl);
        }
        return undefined;
      }),
  );
});
