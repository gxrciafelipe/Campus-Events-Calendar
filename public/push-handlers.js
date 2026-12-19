// Push and notification-click handlers, pulled into the generated service worker with
// importScripts (see vite.config.ts). Plain JavaScript: the worker has no build step of its own.
//
// Payload the sender (supabase/functions/send-reminders) uses, as JSON:
//   { "title": string, "body": string, "day"?: "yyyy-mm-dd", "eventId"?: string }
// A click opens the day view /day/<day> when the payload names a day (the daily digest),
// otherwise /event/<eventId>.

const EVENT_ID = /^[0-9a-f-]{36}$/i;
const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

/** The in-app path a notification opens, or the calendar if the payload names nothing valid. */
function targetPath(data) {
  const day = data && typeof data.day === 'string' ? data.day : '';
  if (DAY_KEY.test(day)) return '/day/' + day;
  const id = data && typeof data.eventId === 'string' ? data.eventId : '';
  return EVENT_ID.test(id) ? '/event/' + id : '/';
}

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const title = typeof data.title === 'string' && data.title !== '' ? data.title : 'Event today';
  const body = typeof data.body === 'string' ? data.body : '';
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      data: { day: data.day, eventId: data.eventId },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(targetPath(event.notification.data), self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const open = windows.find((client) => 'focus' in client && 'navigate' in client);
      if (open) return open.navigate(url).then((client) => (client ? client.focus() : undefined));
      return self.clients.openWindow(url);
    }),
  );
});
