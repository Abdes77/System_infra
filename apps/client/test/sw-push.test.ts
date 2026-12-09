// The push listeners of the service worker (step T07AS12): `push` shows the stored text or the
// English default with tag `inbox`, `notificationclick` opens the inbox, `PUSH_TEXT` stores the
// text, against fakes of the cache storage, the registration and the window clients.
import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_PUSH_TEXT,
  INBOX_PATH,
  onNotificationClick,
  onPush,
  onPushText,
  PUSH_TEXT_CACHE,
  type PushCaches,
  type PushClients,
  type PushNotificationOptions,
  type PushWindowClient,
} from '../src/pwa/sw-push';

function fakeCaches() {
  const stores = new Map<string, Map<string, Response>>();
  const caches: PushCaches = {
    open: async (name) => {
      const store = stores.get(name) ?? new Map<string, Response>();
      stores.set(name, store);
      return {
        match: async (request) => store.get(request)?.clone(),
        put: async (request, response) => {
          store.set(request, response);
        },
      };
    },
  };
  return { caches, stores };
}

function fakeRegistration() {
  const shown: { title: string; options: PushNotificationOptions }[] = [];
  return {
    shown,
    registration: {
      showNotification: async (title: string, options: PushNotificationOptions) => {
        shown.push({ title, options });
      },
    },
  };
}

function fakeWindow(focused = false) {
  const calls: string[] = [];
  const client: PushWindowClient = {
    focused,
    focus: vi.fn(async () => {
      calls.push('focus');
      return client;
    }),
    navigate: vi.fn(async (url: string) => {
      calls.push(`navigate ${url}`);
      return client;
    }),
  };
  return { client, calls };
}

function fakeClients(windows: PushWindowClient[]) {
  const clients: PushClients = {
    matchAll: vi.fn(async () => windows),
    openWindow: vi.fn(async () => null),
  };
  return clients;
}

describe('push', () => {
  it('shows the English default with tag inbox when no text is stored', async () => {
    const { caches } = fakeCaches();
    const { registration, shown } = fakeRegistration();
    await onPush({ caches, registration });
    expect(shown).toEqual([
      {
        title: 'You have new notifications',
        options: { body: DEFAULT_PUSH_TEXT.body, tag: 'inbox', renotify: false },
      },
    ]);
  });

  it('shows the text that PUSH_TEXT stored', async () => {
    const { caches, stores } = fakeCaches();
    await onPushText(caches, {
      type: 'PUSH_TEXT',
      title: 'Neue Benachrichtigungen',
      body: 'Hallo',
    });
    expect(stores.get(PUSH_TEXT_CACHE)?.size).toBe(1);
    const { registration, shown } = fakeRegistration();
    await onPush({ caches, registration });
    expect(shown).toEqual([
      {
        title: 'Neue Benachrichtigungen',
        options: { body: 'Hallo', tag: 'inbox', renotify: false },
      },
    ]);
  });

  it('a later PUSH_TEXT replaces the stored text', async () => {
    const { caches } = fakeCaches();
    await onPushText(caches, { type: 'PUSH_TEXT', title: 'First', body: '' });
    await onPushText(caches, { type: 'PUSH_TEXT', title: 'Second', body: 'b' });
    const { registration, shown } = fakeRegistration();
    await onPush({ caches, registration });
    expect(shown[0]?.title).toBe('Second');
  });

  it('ignores a PUSH_TEXT without a title and keeps the default', async () => {
    const { caches, stores } = fakeCaches();
    await onPushText(caches, { type: 'PUSH_TEXT', title: 42 });
    await onPushText(caches, null);
    expect(stores.get(PUSH_TEXT_CACHE)?.size ?? 0).toBe(0);
    const { registration, shown } = fakeRegistration();
    await onPush({ caches, registration });
    expect(shown[0]?.title).toBe('You have new notifications');
  });

  it('falls back to the default when the cache cannot be read', async () => {
    const caches: PushCaches = { open: async () => Promise.reject(new Error('no cache')) };
    const { registration, shown } = fakeRegistration();
    await onPush({ caches, registration });
    expect(shown[0]?.title).toBe(DEFAULT_PUSH_TEXT.title);
    expect(shown[0]?.options.tag).toBe('inbox');
  });

  it('keeps the push-text cache apart from the precaches of builds', () => {
    expect(PUSH_TEXT_CACHE).toBe('push-text');
    expect(PUSH_TEXT_CACHE.startsWith('erp-precache-')).toBe(false);
  });
});

describe('notificationclick', () => {
  it('closes the notification, focuses an open window and navigates it to /inbox', async () => {
    const close = vi.fn();
    const first = fakeWindow();
    const clients = fakeClients([first.client]);
    await onNotificationClick({ close }, { clients });
    expect(close).toHaveBeenCalledOnce();
    expect(first.calls).toEqual(['focus', `navigate ${INBOX_PATH}`]);
    expect(INBOX_PATH).toBe('/inbox');
    expect(clients.openWindow).not.toHaveBeenCalled();
  });

  it('prefers the focused window', async () => {
    const other = fakeWindow(false);
    const focused = fakeWindow(true);
    const clients = fakeClients([other.client, focused.client]);
    await onNotificationClick({ close: () => {} }, { clients });
    expect(other.calls).toEqual([]);
    expect(focused.calls).toEqual(['focus', 'navigate /inbox']);
  });

  it('opens /inbox when no window of the app is open', async () => {
    const close = vi.fn();
    const clients = fakeClients([]);
    await onNotificationClick({ close }, { clients });
    expect(close).toHaveBeenCalledOnce();
    expect(clients.openWindow).toHaveBeenCalledWith('/inbox');
  });

  it('opens /inbox when the open window cannot be navigated', async () => {
    const stuck = fakeWindow();
    stuck.client.navigate = vi.fn(async () => Promise.reject(new TypeError('not controlled')));
    const clients = fakeClients([stuck.client]);
    await onNotificationClick({ close: () => {} }, { clients });
    expect(clients.openWindow).toHaveBeenCalledWith('/inbox');
  });
});
