// The push half of the service worker (docs/design/part-07.md 2.6 and 4.2). A push carries no
// content: the worker shows a neutral text that the app stored on the device when the user turned
// push on (message `PUSH_TEXT`), or the English default, with tag `inbox` so several pushes show as
// one. A click on the notification opens the inbox. The handlers are plain functions that take what
// they need from the worker, so a unit test can drive them; sw.ts registers them.

/** The cache that holds the stored text. It does not start with the precache prefix of sw.ts, so
 * removing the caches of other builds keeps it. */
export const PUSH_TEXT_CACHE = 'push-text';
/** The fixed request under which the text is stored (never fetched). */
export const PUSH_TEXT_REQUEST = '/__push-text';
/** Where a click on a notification goes. */
export const INBOX_PATH = '/inbox';
/** Shown when the app stored no text yet. */
export const DEFAULT_PUSH_TEXT: PushText = { title: 'You have new notifications', body: '' };
/** Characters kept of a stored title or body. */
const TEXT_MAX = 200;

export interface PushText {
  title: string;
  body: string;
}

/** What `showNotification` takes here (`renotify` is not in every version of lib DOM). */
export interface PushNotificationOptions {
  body: string;
  tag: string;
  renotify: boolean;
}

export interface PushCaches {
  open(name: string): Promise<{
    match(request: string): Promise<Response | undefined>;
    put(request: string, response: Response): Promise<void>;
  }>;
}

export interface PushRegistration {
  showNotification(title: string, options: PushNotificationOptions): Promise<void>;
}

export interface PushWindowClient {
  readonly focused?: boolean;
  focus(): Promise<PushWindowClient>;
  navigate(url: string): Promise<PushWindowClient | null>;
}

export interface PushClients {
  matchAll(options: {
    type: 'window';
    includeUncontrolled: boolean;
  }): Promise<readonly PushWindowClient[]>;
  openWindow(url: string): Promise<unknown>;
}

/** The text of a `PUSH_TEXT` message, or null when the message does not hold one. */
function textOf(data: unknown): PushText | null {
  const { title, body } = (data ?? {}) as { title?: unknown; body?: unknown };
  if (typeof title !== 'string' || title.trim() === '') return null;
  if (body !== undefined && typeof body !== 'string') return null;
  return { title: title.slice(0, TEXT_MAX), body: (body ?? '').slice(0, TEXT_MAX) };
}

/** The stored text, or the English default when none is stored or it cannot be read. */
export async function readPushText(caches: PushCaches): Promise<PushText> {
  try {
    const cache = await caches.open(PUSH_TEXT_CACHE);
    const stored = await cache.match(PUSH_TEXT_REQUEST);
    return (stored && textOf(await stored.json())) || DEFAULT_PUSH_TEXT;
  } catch {
    return DEFAULT_PUSH_TEXT;
  }
}

/** The `push` event: no payload is read; shows the stored text with tag `inbox`. */
export async function onPush(worker: {
  caches: PushCaches;
  registration: PushRegistration;
}): Promise<void> {
  const text = await readPushText(worker.caches);
  await worker.registration.showNotification(text.title, {
    body: text.body,
    tag: 'inbox',
    renotify: false,
  });
}

/** The `notificationclick` event: focuses an open window of the app on `/inbox`, or opens it. */
export async function onNotificationClick(
  notification: { close(): void },
  worker: { clients: PushClients },
): Promise<void> {
  notification.close();
  const windows = await worker.clients.matchAll({ type: 'window', includeUncontrolled: false });
  const open = windows.find((client) => client.focused) ?? windows[0];
  if (open) {
    try {
      const focused = await open.focus();
      await focused.navigate(INBOX_PATH);
      return;
    } catch {
      // A window that cannot be focused or navigated: a new one is opened below.
    }
  }
  await worker.clients.openWindow(INBOX_PATH);
}

/** The message `PUSH_TEXT`: stores `{ title, body }` for the next push. Other data is ignored. */
export async function onPushText(caches: PushCaches, data: unknown): Promise<void> {
  const text = textOf(data);
  if (!text) return;
  const cache = await caches.open(PUSH_TEXT_CACHE);
  await cache.put(
    PUSH_TEXT_REQUEST,
    new Response(JSON.stringify(text), { headers: { 'content-type': 'application/json' } }),
  );
}
