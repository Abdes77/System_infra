// @vitest-environment node
// The website chat's script (tools/build/widget.mjs): its size, what it adds to a page and that it
// runs. It is loaded into an empty JavaScript context that holds only what a test puts there.
//
// The size and self-contained cases are ported from the owner's repository Abdes77/customer-support,
// branch claude/autobuild, commit 5e75fe36b576617e6b0c1c77781239d5c18196c1,
// packages/widget-embed/bundler/bundle.test.ts.
import { createContext, runInContext } from 'node:vm';
import { gzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import type {
  WidgetClient,
  WidgetMessage,
} from '../../../packages/inbox-widget-client/src/index.ts';
import {
  browserFetch,
  createFakeWidgetServer,
  type FakeWidgetServer,
} from '../../../packages/inbox-widget-client/src/testing/index.ts';
import { bundleWidget } from '../widget.mjs';

interface Script {
  createClient(options: { baseUrl: string; key: string }): WidgetClient;
}

let code: string;
beforeAll(async () => {
  ({ code } = await bundleWidget());
});

const settle = async (): Promise<void> => {
  for (let i = 0; i < 50; i++) await new Promise<void>((resolve) => setImmediate(resolve));
};

/**
 * A page with what the script needs of a browser. Its `fetch` and timers refuse a `this` that is
 * not the page's global object, as a browser's do, and time passes only when a test runs a timer.
 */
function createPage(server: FakeWidgetServer, storage: 'works' | 'absent' | 'throws' = 'works') {
  const calls: string[] = [];
  const entries = new Map<string, string>();
  const timers = new Map<number, { ms: number; run: () => void }>();
  let nextId = 1;
  let global: unknown;
  const own = (self: unknown) => {
    if (self !== global) throw new TypeError('Illegal invocation');
  };
  const net = browserFetch(server.handle, { origin: server.site });
  const sandbox: Record<string, unknown> = {
    AbortController,
    URL,
    URLSearchParams,
    fetch: function (this: unknown, url: string, init: Parameters<typeof net>[1]) {
      own(this);
      calls.push(`${init.method} ${new URL(url).pathname}`);
      return net(url, init);
    },
    setTimeout: function (this: unknown, run: () => void, ms: number) {
      own(this);
      calls.push('setTimeout');
      timers.set(nextId, { ms, run });
      return nextId++;
    },
    clearTimeout: function (this: unknown, id: number) {
      own(this);
      timers.delete(id);
    },
  };
  if (storage === 'works') {
    sandbox.localStorage = {
      getItem: (k: string) => {
        calls.push('getItem');
        return entries.get(k) ?? null;
      },
      setItem: (k: string, v: string) => {
        calls.push('setItem');
        entries.set(k, v);
      },
      removeItem: (k: string) => void entries.delete(k),
    };
  }
  const context = createContext(sandbox);
  const pageGlobal: object = runInContext('globalThis', context);
  global = pageGlobal;
  if (storage === 'throws') {
    // On the context's own global object: `node:vm` swallows what a getter of the sandbox throws,
    // and the script would read `undefined`.
    Object.defineProperty(pageGlobal, 'localStorage', {
      configurable: true,
      enumerable: true,
      get: () => {
        calls.push('localStorage refused');
        throw new Error('SecurityError');
      },
    });
  }
  const names = (): string[] => runInContext('Object.getOwnPropertyNames(globalThis)', context);
  return {
    calls,
    entries,
    names,
    /** Runs a line of the page's own code. */
    run: (source: string): unknown => runInContext(source, context),
    load(): Script {
      runInContext(code, context);
      return runInContext('VanyreWidget', context);
    },
    /** Runs the timers of this length, as when their time has passed. */
    async pass(ms: number) {
      for (const [id, timer] of [...timers]) {
        if (timer.ms !== ms) continue;
        timers.delete(id);
        timer.run();
      }
      await settle();
    },
  };
}

/** A started client of the page and the list it last told. */
async function open(server: FakeWidgetServer, script: Script) {
  const client = script.createClient({ baseUrl: server.base, key: server.key });
  let messages: readonly WidgetMessage[] = [];
  client.onMessages((latest) => {
    messages = latest;
  });
  const answer = await client.start();
  await settle();
  return { client, answer, texts: () => messages.map((m) => `${m.body} (${m.state})`) };
}

describe('the script of pnpm build:widget', () => {
  it('bundle-size: at most 15 KiB gzipped, and the sizes told are those of the code', async () => {
    const bundle = await bundleWidget();
    expect(bundle.rawBytes).toBe(Buffer.byteLength(bundle.code));
    expect(bundle.gzipBytes).toBe(gzipSync(bundle.code, { level: 9 }).length);
    expect(bundle.gzipBytes).toBeGreaterThan(0);
    expect(bundle.gzipBytes).toBeLessThanOrEqual(15 * 1024);
  });

  it('bundle-one-global: loading adds VanyreWidget and no other global', () => {
    const page = createPage(createFakeWidgetServer());
    const before = page.names();
    page.load();
    const after = page.names();
    expect(after.filter((name) => !before.includes(name))).toEqual(['VanyreWidget']);
    expect(before.filter((name) => !after.includes(name))).toEqual([]);
  });

  it('bundle-only-create-client: the global has createClient and nothing else', () => {
    const script = createPage(createFakeWidgetServer()).load();
    expect(Object.keys(script)).toEqual(['createClient']);
    expect(typeof script.createClient).toBe('function');
  });

  it('bundle-runs: starts, sends and lists with the page fetch, storage and timers', async () => {
    const server = createFakeWidgetServer();
    const page = createPage(server);
    const { client, answer, texts } = await open(server, page.load());
    expect(answer.resumed).toBe(false);
    expect(page.entries.size).toBe(1);

    const { messageId } = await client.send('hello');
    await server.store(messageId);
    const listed = page.calls.filter((c) => c === 'GET /api/inbox/widget/messages').length;
    expect(texts()).toEqual(['hello (sent)']);
    await page.pass(3000);
    expect(page.calls.filter((c) => c === 'GET /api/inbox/widget/messages').length).toBeGreaterThan(
      listed,
    );
    expect(texts()).toEqual(['hello (sent)']);
    expect(server.messages().map((m) => m.body)).toEqual(['hello']);
    client.stop();
  });

  it('bundle-quiet: loading and createClient make no call of the page', async () => {
    const server = createFakeWidgetServer();
    for (const storage of ['works', 'absent'] as const) {
      const page = createPage(server, storage);
      const script = page.load();
      await settle();
      expect(page.calls).toEqual([]);
      script.createClient({ baseUrl: server.base, key: server.key });
      await settle();
      expect(page.calls).toEqual([]);
    }
    expect(server.calls).toEqual([]);
  });

  it.each(['throws', 'absent'] as const)(
    'bundle-no-storage: with a localStorage that is %s the session lives in memory',
    async (storage) => {
      const server = createFakeWidgetServer();
      const page = createPage(server, storage);
      if (storage === 'throws') expect(() => page.run('localStorage')).toThrow('SecurityError');
      else expect(page.run('typeof localStorage')).toBe('undefined');
      page.calls.length = 0;
      const { client, answer } = await open(server, page.load());
      expect(answer.resumed).toBe(false);
      const { messageId } = await client.send('hello');
      expect(messageId).not.toBe('');
      client.stop();
      expect((await client.start()).resumed).toBe(true);
      client.stop();
      if (storage === 'throws') expect(page.calls).toContain('localStorage refused');
    },
  );

  it('bundle-self-contained: one IIFE that imports nothing and touches no HTML', () => {
    expect(code).toMatch(/^"use strict";var VanyreWidget=\(\(\)=>\{/);
    expect(code).not.toMatch(/\bimport\b|\brequire\s*\(|\beval\b|innerHTML|\bdocument\b/);
    expect(code).toContain('credentials:"omit"');
  });

  it('bundle-same-twice: the same sources give the same bytes', async () => {
    const [first, second] = [await bundleWidget(), await bundleWidget()];
    expect(second.code).toBe(first.code);
    expect(second.sha256).toBe(first.sha256);
    expect(first.sha256).toMatch(/^[0-9a-f]{64}$/);
  });
});
