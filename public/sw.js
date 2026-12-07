const CACHE_NAME = 'messenger-v1';

self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }

  const title = data.title || 'New Message';
  const options = {
    body: data.body || data.text || 'You have a new message.',
    icon: '/uploads/avatars/default.png',
    badge: '/uploads/avatars/default.png',
    tag: data.messageId || 'message',
    data: {
      url: '/',
      from: data.from,
      messageId: data.messageId,
      group: data.group,
    },
    actions: [
      { action: 'open', title: 'Open' },
      { action: 'close', title: 'Close' },
    ],
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  if (event.action === 'close') {
    return;
  }

  const urlToOpen = event.notification.data.url || '/';
  const promiseChain = clients.matchAll({
    type: 'window',
    includeUncontrolled: true,
  }).then((windowClients) => {
    for (const client of windowClients) {
      if (client.url.includes(urlToOpen) || client.url.includes(self.location.origin)) {
        return client.focus();
      }
    }
    if (clients.openWindow) {
      return clients.openWindow(urlToOpen);
    }
  });

  event.waitUntil(promiseChain);
});
