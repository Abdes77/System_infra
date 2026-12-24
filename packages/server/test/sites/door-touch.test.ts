// `touch` of the door's browser part starts a fetch nobody waits for (`void fresh()` in
// packages/server/src/sites/door/browser/ticket.ts): whatever fails under it, no rejection is left
// without a handler in the visitor's page, and the next touch asks again.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { doorClient } from '../../src/sites/door/browser/ticket.ts';

const place = { versionId: 'v1', pageKey: 'home', sectionId: 's1' };
const good = () => Response.json({ ticket: 'a-ticket' });

/** Long enough for Node to report a rejection without a handler. */
const settle = () => new Promise((done) => setTimeout(done, 20));

const missing = (name: string) => () => {
  vi.stubGlobal(name, undefined);
};
const broken = (name: string) => () => {
  Object.defineProperty(globalThis, name, {
    configurable: true,
    get() {
      throw new DOMException('denied', 'SecurityError');
    },
  });
};

const failures: [string, { fetch?: () => unknown; before?: () => void; now?: () => number }][] = [
  ['fetch rejects', { fetch: () => Promise.reject(new TypeError('Failed to fetch')) }],
  ['fetch rejects with nothing', { fetch: () => Promise.reject(undefined) }],
  [
    'fetch throws at once',
    {
      fetch: () => {
        throw new TypeError('Illegal invocation');
      },
    },
  ],
  ['fetch answers nothing', { fetch: () => undefined }],
  ['fetch was cut off', { fetch: () => Promise.reject(AbortSignal.abort().reason) }],
  ['the answer is no JSON', { fetch: async () => new Response('<html>') }],
  ['the answer is empty', { fetch: async () => new Response(null, { status: 204 }) }],
  ['the answer is null', { fetch: async () => Response.json(null) }],
  ['the answer names no ticket', { fetch: async () => Response.json({ code: 'door_closed' }) }],
  [
    'the body breaks off',
    {
      fetch: async () =>
        new Response(new ReadableStream({ pull: (c) => c.error(new TypeError('network')) })),
    },
  ],
  [
    'the clock throws when the ticket arrives',
    {
      now: () => {
        throw new Error('no clock');
      },
    },
  ],
  ['the browser has no AbortSignal', { before: missing('AbortSignal') }],
  ['the browser has no crypto', { before: missing('crypto'), fetch: async () => new Response('') }],
  [
    'the storage is forbidden',
    {
      before: () => {
        broken('localStorage')();
        broken('sessionStorage')();
      },
      fetch: async () => new Response(''),
    },
  ],
];

const own = ['localStorage', 'sessionStorage'].map(
  (name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const,
);
afterEach(() => {
  vi.unstubAllGlobals();
  for (const [name, was] of own) {
    if (was) Object.defineProperty(globalThis, name, was);
    else Reflect.deleteProperty(globalThis, name);
  }
});

describe('touch of the door', () => {
  it.each(failures)('leaves no unhandled rejection when %s, and asks again', async (_, failure) => {
    const unhandled: unknown[] = [];
    const note = (reason: unknown) => unhandled.push(reason);
    process.on('unhandledRejection', note);
    try {
      let failing = true;
      const request = vi.fn(async () => good());
      const client = doorClient({
        action: '/_s/form',
        door: 'form',
        place,
        fetch: ((...args: []) =>
          failing && failure.fetch ? failure.fetch() : request(...args)) as typeof fetch,
        now: () => (failing && failure.now ? failure.now() : Date.now()),
      });
      failure.before?.();
      expect(() => client.touch()).not.toThrow();
      await settle();
      expect(unhandled).toEqual([]);

      // Nothing of the failure is kept: the next touch fetches a ticket, the one after it none.
      failing = false;
      vi.unstubAllGlobals();
      request.mockClear();
      client.touch();
      await settle();
      client.touch();
      await settle();
      expect(request).toHaveBeenCalledTimes(1);
      expect(unhandled).toEqual([]);
    } finally {
      process.off('unhandledRejection', note);
    }
  });
});
