// The service worker of the installable app (docs/ARCHITECTURE.md section 14).
//
// - It precaches every file of its own build: the list is written into this file after the build
//   (`precache` in vite.config.ts), lazy chunks and locale files included. Each build has a cache
//   of its own, named by its build id, so a session keeps every file of the build it started with.
// - A navigation goes to the network first, so a new build is seen; the precached shell answers
//   only when the network fails. `/api/*` is never answered or cached: the worker does not touch
//   it, nor any request that is not a same-origin GET.
// - A new worker waits. The caches of the other builds are removed when it activates, which
//   happens after a reload (see register.ts), never under a page that still runs the old build.
// - A push shows the neutral text the app stored (message `PUSH_TEXT`) and a click opens the inbox
//   (sw-push.ts). Its cache `push-text` is not a build's cache and is kept across builds.

import {
  onNotificationClick,
  onPush,
  onPushText,
  type PushClients,
  type PushRegistration,
} from './sw-push';

interface ExtendableEvent extends Event {
  waitUntil(promise: Promise<unknown>): void;
}
interface FetchEvent extends ExtendableEvent {
  readonly request: Request;
  respondWith(response: Promise<Response> | Response): void;
}
interface MessageEvent extends ExtendableEvent {
  readonly data: unknown;
}
interface NotificationEvent extends ExtendableEvent {
  readonly notification: { close(): void };
}
interface WorkerScope {
  location: Location;
  registration: PushRegistration;
  clients: PushClients & { claim(): Promise<void> };
  skipWaiting(): Promise<void>;
  addEventListener(
    type: 'install' | 'activate' | 'push',
    listener: (event: ExtendableEvent) => void,
  ): void;
  addEventListener(type: 'fetch', listener: (event: FetchEvent) => void): void;
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void;
  addEventListener(type: 'notificationclick', listener: (event: NotificationEvent) => void): void;
}
declare const self: WorkerScope;
declare const __BUILD_ID__: string;

const PREFIX = 'erp-precache-';
const CACHE = `${PREFIX}${__BUILD_ID__}`;
const SHELL = '/index.html';

/** Replaced by `precache` in vite.config.ts: the paths of every file of the build, space apart. */
const FILES: string[] = '__PRECACHE_FILES__'.split(' ').filter(Boolean);

async function precache(): Promise<void> {
  const cache = await caches.open(CACHE);
  await Promise.all(
    FILES.map(async (path) => {
      // A file under /assets/ is named by its content: the copy another build kept is the same.
      const kept = path.startsWith('/assets/') ? await caches.match(path) : undefined;
      if (kept) return cache.put(path, kept);
      const response = await fetch(path, { cache: 'reload' });
      if (!response.ok) throw new Error(`precache: ${path} answered ${response.status}`);
      return cache.put(path, response);
    }),
  );
}

/** Removes the precaches of other builds; other caches (`push-text`) do not have the prefix. */
async function removeOtherBuilds(): Promise<void> {
  for (const name of await caches.keys()) {
    if (name.startsWith(PREFIX) && name !== CACHE) await caches.delete(name);
  }
  await self.clients.claim();
}

async function navigate(request: Request): Promise<Response> {
  try {
    return await fetch(request);
  } catch (error) {
    const shell = await (await caches.open(CACHE)).match(SHELL);
    if (shell) return shell;
    throw error;
  }
}

self.addEventListener('install', (event) => event.waitUntil(precache()));
self.addEventListener('activate', (event) => event.waitUntil(removeOtherBuilds()));
self.addEventListener('message', (event) => {
  const type = (event.data as { type?: string } | null)?.type;
  if (type === 'SKIP_WAITING') void self.skipWaiting();
  if (type === 'PUSH_TEXT') event.waitUntil(onPushText(caches, event.data));
});
self.addEventListener('push', (event) =>
  event.waitUntil(onPush({ caches, registration: self.registration })),
);
self.addEventListener('notificationclick', (event) =>
  event.waitUntil(onNotificationClick(event.notification, { clients: self.clients })),
);
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return;
  if (request.mode === 'navigate') {
    event.respondWith(navigate(request));
    return;
  }
  if (FILES.includes(url.pathname)) {
    event.respondWith(
      caches
        .open(CACHE)
        .then((cache) => cache.match(url.pathname))
        .then((hit) => hit ?? fetch(request)),
    );
  }
});
