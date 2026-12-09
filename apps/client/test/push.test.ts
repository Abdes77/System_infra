// Push on this device (step T07AS12): the order of `enablePush` (permission first, inside the
// click), the refresh when a newer worker waits, a refused server call, `disablePush` and
// `pushState`, against fakes of the browser's push objects and of the API client.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = {
  calls: [] as string[],
  subscribe: vi.fn(),
  unsubscribe: vi.fn(),
  emit: vi.fn(),
};

import {
  base64UrlToBytes,
  disablePush,
  enablePush,
  type PushDeps,
  pushState,
  pushSupported,
} from '../src/pwa/push';

// The API client and the app events, as the shell passes them.
const deps = {
  api: { push: { subscribe: fake.subscribe, unsubscribe: fake.unsubscribe } },
  emitAppEvent: fake.emit,
} as unknown as PushDeps;

const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/device-1';
// 65 bytes, the length of a P-256 public key, written base64url without padding.
const KEY_BYTES = Uint8Array.from({ length: 65 }, (_, i) => (i * 37 + 250) % 256);
const PUBLIC_KEY = Buffer.from(KEY_BYTES).toString('base64url');
const TEXT = { title: 'Neue Benachrichtigungen', body: 'Öffnen Sie den Posteingang' };

type Subscription = { endpoint: string; unsubscribe: () => Promise<boolean> };

interface Device {
  permission: NotificationPermission;
  answer: NotificationPermission;
  subscription: Subscription | null;
  waitingAfterUpdate: boolean;
  messages: unknown[];
  subscribeOptions: { userVisibleOnly: boolean; applicationServerKey: Uint8Array }[];
  registered: boolean;
}

let device: Device;

function makeSubscription(): Subscription {
  return {
    endpoint: ENDPOINT,
    unsubscribe: vi.fn(async () => {
      fake.calls.push('browser.unsubscribe');
      device.subscription = null;
      return true;
    }),
  };
}

function install(): void {
  const registration = {
    waiting: null as unknown,
    installing: null as unknown,
    active: {
      postMessage: (message: unknown) => {
        fake.calls.push('message');
        device.messages.push(message);
      },
    },
    update: vi.fn(async () => {
      fake.calls.push('update');
      if (device.waitingAfterUpdate) registration.waiting = {};
    }),
    pushManager: {
      subscribe: vi.fn(async (options: Device['subscribeOptions'][number]) => {
        fake.calls.push('subscribe');
        device.subscribeOptions.push(options);
        device.subscription = makeSubscription();
        return device.subscription;
      }),
      getSubscription: vi.fn(async () => {
        fake.calls.push('getSubscription');
        return device.subscription;
      }),
    },
  };
  const serviceWorker = {
    get ready() {
      fake.calls.push('ready');
      return Promise.resolve(registration);
    },
    getRegistration: vi.fn(async () => (device.registered ? registration : undefined)),
  };
  vi.stubGlobal('navigator', { serviceWorker, userAgent: 'Test Browser/1.0' });
  vi.stubGlobal('PushManager', class {});
  vi.stubGlobal('Notification', {
    get permission() {
      return device.permission;
    },
    requestPermission: vi.fn(async () => {
      fake.calls.push('permission');
      device.permission = device.answer;
      return device.answer;
    }),
  });
}

beforeEach(() => {
  fake.calls.length = 0;
  fake.subscribe.mockReset().mockImplementation(async () => {
    fake.calls.push('api.subscribe');
    return { ok: true };
  });
  fake.unsubscribe.mockReset().mockImplementation(async () => {
    fake.calls.push('api.unsubscribe');
    return { ok: true };
  });
  fake.emit.mockReset();
  device = {
    permission: 'default',
    answer: 'granted',
    subscription: null,
    waitingAfterUpdate: false,
    messages: [],
    subscribeOptions: [],
    registered: true,
  };
  install();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('pushSupported', () => {
  it('needs a service worker, PushManager and Notification', () => {
    expect(pushSupported()).toBe(true);
    Reflect.deleteProperty(globalThis, 'PushManager');
    Reflect.deleteProperty(window, 'PushManager');
    expect(pushSupported()).toBe(false);
  });

  it('is false without a service worker', () => {
    vi.stubGlobal('navigator', { userAgent: 'Old Browser' });
    expect(pushSupported()).toBe(false);
  });
});

describe('base64UrlToBytes', () => {
  it('decodes a base64url key without padding', () => {
    expect(PUBLIC_KEY).not.toMatch(/[+/=]/);
    expect([...base64UrlToBytes(PUBLIC_KEY)]).toEqual([...KEY_BYTES]);
  });
});

describe('enablePush', () => {
  it('asks permission first, then ready, update, message, subscribe and the API', async () => {
    await expect(enablePush(PUBLIC_KEY, TEXT, deps)).resolves.toBe('on');
    expect(fake.calls).toEqual([
      'permission',
      'ready',
      'update',
      'message',
      'subscribe',
      'api.subscribe',
    ]);
    expect(device.subscribeOptions).toHaveLength(1);
    expect(device.subscribeOptions[0]?.userVisibleOnly).toBe(true);
    expect([...(device.subscribeOptions[0]?.applicationServerKey ?? [])]).toEqual([...KEY_BYTES]);
    expect(fake.subscribe).toHaveBeenCalledWith({
      endpoint: ENDPOINT,
      userAgent: 'Test Browser/1.0',
    });
  });

  it('asks the permission before anything is awaited (the click activation)', async () => {
    const pending = enablePush(PUBLIC_KEY, TEXT, deps);
    expect(fake.calls).toEqual(['permission']);
    await pending;
  });

  it('posts PUSH_TEXT with the given text to the active worker', async () => {
    await enablePush(PUBLIC_KEY, TEXT, deps);
    expect(device.messages).toEqual([{ type: 'PUSH_TEXT', title: TEXT.title, body: TEXT.body }]);
  });

  it('does nothing after a refused permission', async () => {
    device.answer = 'denied';
    await expect(enablePush(PUBLIC_KEY, TEXT, deps)).resolves.toBe('denied');
    expect(fake.calls).toEqual(['permission']);
    expect(fake.subscribe).not.toHaveBeenCalled();
  });

  it('does nothing after a dismissed prompt', async () => {
    device.answer = 'default';
    await expect(enablePush(PUBLIC_KEY, TEXT, deps)).resolves.toBe('denied');
    expect(fake.calls).toEqual(['permission']);
  });

  it('shows the refresh prompt and does not subscribe when a newer worker waits', async () => {
    device.waitingAfterUpdate = true;
    await expect(enablePush(PUBLIC_KEY, TEXT, deps)).resolves.toBe('refresh');
    expect(fake.emit).toHaveBeenCalledWith('refresh-required');
    expect(fake.calls).toEqual(['permission', 'ready', 'update']);
    expect(device.subscription).toBeNull();
    expect(fake.subscribe).not.toHaveBeenCalled();
  });

  it('unsubscribes the browser again when the server refuses the subscription', async () => {
    fake.subscribe.mockImplementation(async () => {
      fake.calls.push('api.subscribe');
      throw Object.assign(new Error('push is off'), { code: 'VALIDATION' });
    });
    await expect(enablePush(PUBLIC_KEY, TEXT, deps)).resolves.toBe('failed');
    expect(fake.calls.slice(-2)).toEqual(['api.subscribe', 'browser.unsubscribe']);
    expect(device.subscription).toBeNull();
  });

  it('drops a subscription made with another key and subscribes again, once', async () => {
    const old = makeSubscription();
    device.subscription = old;
    const registration = await navigator.serviceWorker.ready;
    fake.calls.length = 0;
    vi.mocked(registration.pushManager.subscribe).mockImplementationOnce(async () => {
      fake.calls.push('subscribe');
      throw new DOMException('another applicationServerKey', 'InvalidStateError');
    });
    await expect(enablePush(PUBLIC_KEY, TEXT, deps)).resolves.toBe('on');
    expect(fake.calls).toEqual([
      'permission',
      'ready',
      'update',
      'message',
      'subscribe',
      'getSubscription',
      'browser.unsubscribe',
      'subscribe',
      'api.subscribe',
    ]);
    expect(old.unsubscribe).toHaveBeenCalledOnce();
    expect(fake.subscribe).toHaveBeenCalledOnce();
  });

  it('fails without retrying when subscribe is refused and no subscription exists', async () => {
    const registration = await navigator.serviceWorker.ready;
    fake.calls.length = 0;
    vi.mocked(registration.pushManager.subscribe).mockImplementation(async () => {
      fake.calls.push('subscribe');
      throw new DOMException('push service unreachable', 'AbortError');
    });
    await expect(enablePush(PUBLIC_KEY, TEXT, deps)).resolves.toBe('failed');
    expect(fake.calls.slice(-2)).toEqual(['subscribe', 'getSubscription']);
    expect(fake.subscribe).not.toHaveBeenCalled();
  });

  it('answers unsupported without asking anything when push is missing', async () => {
    Reflect.deleteProperty(globalThis, 'PushManager');
    Reflect.deleteProperty(window, 'PushManager');
    await expect(enablePush(PUBLIC_KEY, TEXT, deps)).resolves.toBe('unsupported');
    expect(fake.calls).toEqual([]);
  });
});

describe('disablePush', () => {
  it('unsubscribes the browser and the server', async () => {
    device.permission = 'granted';
    device.subscription = makeSubscription();
    await disablePush(deps);
    expect(fake.calls).toEqual(['getSubscription', 'browser.unsubscribe', 'api.unsubscribe']);
    expect(fake.unsubscribe).toHaveBeenCalledWith({ endpoint: ENDPOINT });
  });

  it('tries the server even when the browser side fails, and swallows both errors', async () => {
    const subscription = makeSubscription();
    subscription.unsubscribe = vi.fn(async () => {
      fake.calls.push('browser.unsubscribe');
      throw new Error('gone');
    });
    device.subscription = subscription;
    fake.unsubscribe.mockImplementation(async () => {
      fake.calls.push('api.unsubscribe');
      throw new Error('offline');
    });
    await expect(disablePush(deps)).resolves.toBeUndefined();
    expect(fake.calls).toEqual(['getSubscription', 'browser.unsubscribe', 'api.unsubscribe']);
  });

  it('calls nothing without a subscription', async () => {
    await disablePush(deps);
    expect(fake.calls).toEqual(['getSubscription']);
    expect(fake.unsubscribe).not.toHaveBeenCalled();
  });

  it('calls nothing without a registered worker', async () => {
    device.registered = false;
    await disablePush(deps);
    expect(fake.calls).toEqual([]);
    expect(fake.unsubscribe).not.toHaveBeenCalled();
  });
});

describe('pushState', () => {
  it('is unsupported without PushManager', async () => {
    Reflect.deleteProperty(globalThis, 'PushManager');
    Reflect.deleteProperty(window, 'PushManager');
    await expect(pushState()).resolves.toBe('unsupported');
  });

  it('is denied when the permission was refused', async () => {
    device.permission = 'denied';
    await expect(pushState()).resolves.toBe('denied');
  });

  it('is off before the permission was asked', async () => {
    device.permission = 'default';
    await expect(pushState()).resolves.toBe('off');
  });

  it('is off when granted without a subscription', async () => {
    device.permission = 'granted';
    await expect(pushState()).resolves.toBe('off');
  });

  it('is on when granted with a subscription', async () => {
    device.permission = 'granted';
    device.subscription = makeSubscription();
    await expect(pushState()).resolves.toBe('on');
  });
});
