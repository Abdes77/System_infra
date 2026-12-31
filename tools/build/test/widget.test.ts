// @vitest-environment node
// The website chat's two scripts (tools/build/widget.mjs). The client's: its size, what it adds to a
// page and that it runs. The chat's: its size and what is in it; what it does on a page is proven in
// packages/inbox-widget-chat/test. The client's is loaded into an empty JavaScript context that holds only what a test puts there.
//
// The size and self-contained cases are ported from the owner's repository Abdes77/customer-support,
// branch claude/autobuild, commit 5e75fe36b576617e6b0c1c77781239d5c18196c1,
// packages/widget-embed/bundler/bundle.test.ts.
import { execFile } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createContext, runInContext } from 'node:vm';
import { gzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  BUILT_IN_DESIGN_PACKS,
  FIRST_DESIGN_PACK_KEY,
} from '../../../packages/config/src/design/registry.ts';
import type {
  WidgetClient,
  WidgetMessage,
} from '../../../packages/inbox-widget-client/src/index.ts';
import {
  browserFetch,
  browserPut,
  createFakeWidgetServer,
  type FakeWidgetServer,
} from '../../../packages/inbox-widget-client/src/testing/index.ts';
import {
  bundleChat,
  bundleWidget,
  designValues,
  GZIP_BUDGET_BYTES,
  SHORT_NAMES,
} from '../widget.mjs';

interface Script {
  createClient(options: { baseUrl: string; key: string; nameRequired?: boolean }): WidgetClient;
}

type FetchInit = Parameters<ReturnType<typeof browserFetch>>[1];
type PutInit = Parameters<ReturnType<typeof browserPut>>[1] & { method: 'PUT' };
type PageInit = FetchInit | PutInit;

/** A text file as a page offers one. */
function noteOf(content = 'a note\n') {
  const bytes = new TextEncoder().encode(content);
  return { name: 'note.txt', type: '', size: bytes.byteLength, bytes: async () => bytes };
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
function createPage(
  server: FakeWidgetServer,
  storage: 'works' | 'absent' | 'throws' = 'works',
  /** What a page that is not secure lacks. */
  crypto: object | undefined = { subtle: globalThis.crypto.subtle },
) {
  const calls: string[] = [];
  const entries = new Map<string, string>();
  const timers = new Map<number, { ms: number; run: () => void }>();
  let nextId = 1;
  let global: unknown;
  const own = (self: unknown) => {
    if (self !== global) throw new TypeError('Illegal invocation');
  };
  const net = browserFetch(server.handle, { origin: server.site });
  const putNet = browserPut(server.handle, { origin: server.site });
  /** What `fetch` was given for a file. */
  const puts: { url: string; init: PutInit }[] = [];
  const sandbox: Record<string, unknown> = {
    AbortController,
    URL,
    URLSearchParams,
    fetch: function (this: unknown, url: string, init: PageInit) {
      own(this);
      calls.push(`${init.method} ${new URL(url).pathname}`);
      if (init.method !== 'PUT') return net(url, init);
      puts.push({ url, init });
      return putNet(url, init);
    },
    ...(crypto && { crypto }),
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
    puts,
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

  it('bundle-file: sends a file with the page crypto and fetch, and nothing of the visitor beside it', async () => {
    const server = createFakeWidgetServer();
    const page = createPage(server);
    const { client, texts } = await open(server, page.load());
    page.calls.length = 0;
    await client.sendFile(noteOf(), 'see this');
    await settle();
    expect(texts()).toEqual(['see this (sent)']);
    expect(server.messages()).toMatchObject([{ body: 'see this', file: 'note.txt' }]);
    const [upload] = server.uploads();
    const path = '/api/inbox/widget/messages';
    expect(page.calls.filter((c) => c.includes(' /'))).toEqual([
      `POST ${path}`,
      `PUT /t/${upload?.fileId}`,
      `POST ${path}`,
    ]);
    expect(page.puts).toHaveLength(1);
    const [{ init }] = page.puts as [{ init: PutInit }];
    const { body, headers, signal, ...rest } = init;
    expect({ ...rest }).toEqual({
      method: 'PUT',
      credentials: 'omit',
      mode: 'cors',
      redirect: 'error',
    });
    expect(Object.keys(headers).sort()).toEqual([
      'content-type',
      'if-none-match',
      'x-amz-checksum-sha256',
    ]);
    expect(new TextDecoder().decode(body)).toBe('a note\n');
    expect(signal.aborted).toBe(false);
    client.stop();
  });

  it.each([
    ['no crypto', null],
    ['no crypto.subtle', {}],
  ])(
    'bundle-not-secure: with %s a file is rejected without a call, and texts go',
    async (_n, crypto) => {
      const server = createFakeWidgetServer();
      const page = createPage(server, 'works', crypto as object);
      const { client, texts } = await open(server, page.load());
      page.calls.length = 0;
      const failure = await client.sendFile(noteOf()).then(
        () => null,
        (error) => error,
      );
      expect([failure.code, failure.field, failure.problem]).toEqual([
        'invalid_input',
        'file',
        undefined,
      ]);
      expect(page.calls).toEqual([]);
      expect(texts()).toEqual([]);
      await client.send('hello');
      expect(texts()).toEqual(['hello (sent)']);
      client.stop();
    },
  );

  it('bundle-peek: a look at the stored conversation is one list, and a name can be required', async () => {
    const server = createFakeWidgetServer();
    const page = createPage(server);
    const script = page.load();
    const { client } = await open(server, script);
    const { messageId } = await client.send('hello');
    await server.store(messageId);
    await page.pass(3000);
    client.stop();
    await server.reply(messageId, 'good day', 'member', 'sent');
    const options = { baseUrl: server.base, key: server.key, nameRequired: true };
    const back = script.createClient(options);
    page.calls.length = 0;
    expect(back.hasStoredSession()).toBe(true);
    expect({ ...(await back.peek()) }).toEqual({ alive: true, unread: true });
    expect(page.calls.filter((c) => c.includes('/api/'))).toEqual([
      'GET /api/inbox/widget/messages',
    ]);
    server.advance(25 * 60 * 60 * 1000);
    let status = '';
    back.onMessages((_messages, latest) => {
      status = latest;
    });
    await back.start();
    expect(status).toBe('profile');
    expect(page.entries.size).toBe(0);
    await back.start({ name: 'Ada' });
    expect(status).toBe('live');
    back.stop();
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
    // The type of a Word file ends in the word `document`: this one name is no use of the page's.
    const word = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    expect(code.split(word)).toHaveLength(2);
    expect(code.replace(word, '')).not.toMatch(
      /\bimport\b|\brequire\s*\(|\beval\b|innerHTML|\bdocument\b/,
    );
    expect(code).toContain('credentials:"omit"');
  });

  it('bundle-same-twice: the same sources give the same bytes', async () => {
    const [first, second] = [await bundleWidget(), await bundleWidget()];
    expect(second.code).toBe(first.code);
    expect(second.sha256).toBe(first.sha256);
    expect(first.sha256).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('the script and the built-ins of the page', () => {
  /**
   * Remembers every property of every built-in of the page; the function it returns names what was
   * added, removed or changed since. What `createPage` lends from Node is left out.
   */
  const WATCH = `(() => {
    const lent = ['AbortController', 'URL', 'URLSearchParams', 'fetch', 'setTimeout', 'clearTimeout', 'localStorage', 'crypto'];
    const { ownKeys, getOwnPropertyDescriptor } = Reflect;
    const seen = new Map();
    const walk = (object, path) => {
      if (seen.has(object)) return;
      const members = new Map();
      seen.set(object, { path, members });
      for (const key of ownKeys(object)) {
        if (object === globalThis && lent.includes(key)) continue;
        const property = getOwnPropertyDescriptor(object, key);
        members.set(key, property);
        for (const value of [property.value, property.get, property.set]) {
          if (typeof value === 'function' || (typeof value === 'object' && value !== null)) {
            walk(value, path + '.' + String(key));
          }
        }
      }
    };
    walk(globalThis, 'page');
    return () => {
      const changes = [];
      for (const [object, { path, members }] of seen) {
        const now = ownKeys(object).filter((k) => object !== globalThis || !lent.includes(k));
        for (const key of now) if (!members.has(key)) changes.push('added ' + path + '.' + String(key));
        for (const [key, was] of members) {
          const is = getOwnPropertyDescriptor(object, key);
          const same = is && ['value', 'get', 'set', 'writable', 'enumerable', 'configurable']
            .every((name) => Object.is(is[name], was[name]));
          if (!same) changes.push('changed ' + path + '.' + String(key));
        }
      }
      return { changes, objects: seen.size };
    };
  })()`;

  /** Lets the page parse its answers itself, so that they are made of its own arrays and objects. */
  function ownAnswers(page: ReturnType<typeof createPage>) {
    const install = page.run(`(textOf) => {
      const inner = fetch;
      const { parse } = JSON;
      fetch = async function (url, init) {
        const answer = await inner.call(globalThis, url, init);
        const { status, headers } = answer;
        return { status, headers, json: async () => parse(await textOf(answer)) };
      };
    }`) as (textOf: (answer: { json(): Promise<unknown> }) => Promise<string>) => void;
    install(async (answer) => JSON.stringify(await answer.json()));
  }

  /** Start, send, a reply, a file, a lost call and the end, as a visitor lives through them. */
  async function conversation(
    server: FakeWidgetServer,
    page: ReturnType<typeof createPage>,
    script: Script,
  ) {
    const { client, texts } = await open(server, script);
    const { messageId } = await client.send('hello');
    await server.store(messageId);
    await server.reply(messageId, 'good day', 'member', 'sent');
    await page.pass(3000);
    await client.sendFile(noteOf(), 'a file');
    server.setOffline(true);
    const failed = await client.send('lost').catch((error: { code: string }) => error.code);
    await settle();
    server.setOffline(false);
    const shown = texts();
    client.stop();
    return { failed, shown };
  }
  const LIVED = {
    failed: 'unreachable',
    shown: ['hello (sent)', 'good day (sent)', 'a file (sent)', 'lost (failed)'],
  };

  it('attack-globals: loading and a whole conversation add one name and change no built-in', async () => {
    const server = createFakeWidgetServer();
    const page = createPage(server);
    ownAnswers(page);
    const changes = page.run(WATCH) as () => { changes: string[]; objects: number };
    const script = page.load();
    expect(changes().changes).toEqual(['added page.VanyreWidget']);
    expect(changes().objects).toBeGreaterThan(500);
    expect(await conversation(server, page, script)).toEqual(LIVED);
    expect([...changes().changes]).toEqual(['added page.VanyreWidget']);
    // The watch sees what it is there for.
    page.run('Array.prototype.last = 1; JSON.parse = () => 1; delete Math.max;');
    expect([...changes().changes].sort()).toEqual([
      'added page.Array.prototype.last',
      'added page.VanyreWidget',
      'changed page.JSON.parse',
      'changed page.Math.max',
    ]);
  });

  const WORKS: Record<string, string> = {
    'more members on the prototypes, all enumerable': `
      for (const proto of [Array.prototype, String.prototype, Function.prototype, Map.prototype]) {
        proto.each = function (f) { for (const x of this) f(x); return this; };
        proto.last = function () { return this[this.length - 1]; };
        proto.clone = proto.contains = proto.extend = function () { return this; };
      }`,
    'methods of Array.prototype of its own': `
      const define = (name, f) => { Array.prototype[name] = f; };
      define('map', function (f, self) { const out = []; for (let i = 0; i < this.length; i++) out[i] = f.call(self, this[i], i, this); return out; });
      define('filter', function (f, self) { const out = []; for (let i = 0; i < this.length; i++) { const x = this[i]; if (f.call(self, x, i, this)) out[out.length] = x; } return out; });
      define('find', function (f, self) { for (let i = 0; i < this.length; i++) if (f.call(self, this[i], i, this)) return this[i]; });
      define('some', function (f, self) { for (let i = 0; i < this.length; i++) if (f.call(self, this[i], i, this)) return true; return false; });
      define('every', function (f, self) { for (let i = 0; i < this.length; i++) if (!f.call(self, this[i], i, this)) return false; return true; });
      define('forEach', function (f, self) { for (let i = 0; i < this.length; i++) f.call(self, this[i], i, this); });
      define('includes', function (x) { for (let i = 0; i < this.length; i++) if (this[i] === x) return true; return false; });
      define('push', function (x) { this[this.length] = x; return this.length; });
      define('shift', function () { return this.splice(0, 1)[0]; });
      Array.from = (list) => { const out = []; for (let i = 0; i < list.length; i++) out[i] = list[i]; return out; };`,
    'a toJSON on the prototypes of lists and texts': `
      Array.prototype.toJSON = String.prototype.toJSON = function () { return '"' + this + '"'; };`,
    'a JSON.parse that turns texts into dates': `
      const inner = JSON.parse;
      JSON.parse = (text) => inner(text, (_k, v) => typeof v === 'string' && /^\\d{4}-/.test(v) ? new Date(v) : v);`,
    'a JSON.parse that wraps what it read': `
      const inner = JSON.parse;
      JSON.parse = (text) => ({ ok: true, data: inner(text) });`,
    'a JSON.parse that answers nothing': `JSON.parse = () => undefined;`,
    'an Array.prototype.sort that answers nothing': `
      const inner = Array.prototype.sort;
      Array.prototype.sort = function (f) { inner.call(this, f); };`,
    'a JSON.parse that throws': `JSON.parse = () => { throw new Error('not here'); };`,
  };

  it.each(Object.entries(WORKS))(
    'attack-globals: works on a page with %s',
    async (_what, patch) => {
      const server = createFakeWidgetServer();
      const page = createPage(server);
      ownAnswers(page);
      page.run(`{${patch}}`);
      const script = page.load();
      expect(await conversation(server, page, script)).toEqual(LIVED);
      page.run(`{${patch}}`);
      const next = createFakeWidgetServer();
      const again = createPage(next);
      ownAnswers(again);
      const early = again.load();
      again.run(`{${patch}}`);
      expect(await conversation(next, again, early)).toEqual(LIVED);
    },
  );

  const BREAKS: Record<string, string> = {
    'a JSON.stringify that throws': `JSON.stringify = () => { throw new Error('not here'); };`,
    'an Array.prototype.map that throws': `
      Array.prototype.map = () => { throw new Error('not here'); };`,
  };

  it.each(Object.entries(BREAKS))(
    'attack-globals: fails with a code, and then is quiet, on a page with %s',
    async (_what, patch) => {
      const server = createFakeWidgetServer();
      const page = createPage(server);
      ownAnswers(page);
      const script = page.load();
      page.run(`{${patch}}`);
      const client = script.createClient({ baseUrl: server.base, key: server.key });
      const codeOf = (error: { code?: string }) => error.code ?? `no code: ${error}`;
      // Twice: the first failure leaves nothing behind that makes the second look like a success.
      for (let i = 0; i < 2; i++) {
        expect(await client.start().then(() => 'started', codeOf)).toBe('unreachable');
      }
      expect(await client.send('hello').then(() => 'sent', codeOf)).toBe('not_started');
      await settle();
      const calls = page.calls.length;
      await page.pass(3000);
      await page.pass(15_000);
      expect(page.calls).toHaveLength(calls);
    },
  );
});

describe('the chat’s script of pnpm build:widget', () => {
  let chat: Awaited<ReturnType<typeof bundleChat>>;
  beforeAll(async () => {
    chat = await bundleChat();
  });

  it('chat-size: at most 15 KiB gzipped, and the sizes told are those of the code', () => {
    expect(GZIP_BUDGET_BYTES).toBe(15_360);
    expect(chat.rawBytes).toBe(Buffer.byteLength(chat.code));
    expect(chat.gzipBytes).toBe(gzipSync(chat.code, { level: 9 }).length);
    expect(chat.gzipBytes).toBeGreaterThan(0);
    expect(chat.gzipBytes).toBeLessThanOrEqual(15_360);
  });

  it.each([
    [15_360, 0],
    [15_361, 1],
  ])('chat-over-budget: at %i bytes the command ends with exit code %i', async (bytes, code) => {
    // Only what gzip gives for the chat's script is replaced, before the command starts.
    const gzip = `import zlib from 'node:zlib';
      import { syncBuiltinESMExports } from 'node:module';
      const real = zlib.gzipSync;
      zlib.gzipSync = (text, options) =>
        String(text).includes('vanyre-chat') ? Buffer.alloc(${bytes}) : real(text, options);
      syncBuiltinESMExports();`;
    const command = fileURLToPath(new URL('../widget.mjs', import.meta.url));
    const args = ['--import', `data:text/javascript,${encodeURIComponent(gzip)}`, command];
    const ended = await new Promise<{ code: unknown; stdout: string; stderr: string }>((done) => {
      execFile(process.execPath, args, (error, stdout, stderr) =>
        done({ code: error ? error.code : 0, stdout, stderr }),
      );
    });
    expect(ended.code).toBe(code);
    expect(ended.stdout).toMatch(/^KW2: \d+ bytes gzipped of 15360$/m);
    expect(ended.stdout).toMatch(new RegExp(`^KW3: ${bytes} bytes gzipped of 15360$`, 'm'));
    expect(ended.stderr.includes('the script of KW3 is over its size budget')).toBe(code === 1);
  });

  it('chat-same-twice: the same sources give the same bytes', async () => {
    const again = await bundleChat();
    expect(again.code).toBe(chat.code);
    expect(again.sha256).toBe(chat.sha256);
    expect(chat.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('chat-imports: made of the chat’s and the client’s sources and nothing else', () => {
    const inputs = Object.keys(chat.metafile.inputs);
    const ours =
      /^packages\/(inbox-widget-chat\/(src\/[\w/-]+\.ts|locales\/en\.json)|inbox-widget-client\/src\/(?!testing\/)[\w/-]+\.ts)$/;
    expect(inputs.filter((file) => !ours.test(file))).toEqual([]);
    expect(inputs).toContain('packages/inbox-widget-chat/src/entry.ts');
    expect(inputs).toContain('packages/inbox-widget-client/src/browser.ts');
    // Nothing is left to load at run time either.
    const outputs = Object.values(chat.metafile.outputs);
    expect(outputs).toHaveLength(1);
    expect(outputs[0]?.imports).toEqual([]);
  });

  it('chat-self-contained: one IIFE without a name, a source map, markup or code from text', () => {
    expect(chat.code).toMatch(/^"use strict";\(\(\)=>\{/);
    expect(chat.code).toMatch(/\}\)\(\);$/);
    expect(chat.code).not.toMatch(/sourceMappingURL|sourcesContent/);
    expect(chat.code).not.toMatch(
      /(inner|outer)HTML|insertAdjacentHTML|setHTML|DOMParser|createContextualFragment|document\.write|\beval\b|\bFunction\(|\bimport\b|\brequire\s*\(/,
    );
    expect(chat.code).not.toContain('__CHAT_');
  });

  it('chat-ascii: it reads the same in whatever encoding the page is', () => {
    expect(chat.code).not.toMatch(/[^\n\x20-\x7e]/);
    // Its texts have signs that are not ASCII.
    expect(chat.code).toContain('\\u2026');
  });

  it('chat-safe-minifier: no option that trades what the sources say for bytes', () => {
    const source = readFileSync(new URL('../widget.mjs', import.meta.url), 'utf8');
    const given = /await minify\(code, (\{[\s\S]*?\n {2}\})\);/.exec(source)?.[1] ?? '';
    expect(given).toContain('compress: {');
    // `unsafe` and its kin, and those that take a page's getters, functions or calls for harmless.
    expect(given).not.toMatch(/\b(unsafe\w*|pure_\w+|drop_\w+|props)\b/);
  });

  it('chat-no-credentials: every call says credentials: omit', () => {
    // The client's transport and its upload, the only two places that call.
    expect(chat.code.match(/credentials:/g)).toHaveLength(2);
    expect(chat.code.match(/credentials:"omit"/g)).toHaveLength(2);
  });

  it('chat-loads-nothing: its only addresses are the name of SVG and those the client judges', () => {
    expect(chat.code.match(/https?:\/\/[\w.-]+[\w/]*/g)).toEqual(['http://www.w3.org/2000/svg']);
    expect(chat.code).not.toMatch(/@import|@font-face|\burl\(/);
  });

  it('chat-design: the values its styles name are those of the pack a list shows first', () => {
    const pack = BUILT_IN_DESIGN_PACKS.find(({ key }) => key === FIRST_DESIGN_PACK_KEY);
    const light = pack?.colors.light as unknown as Record<string, string>;
    const named = [...new Set([...chat.code.matchAll(/var\(--([\w-]+)/g)].map((m) => m[1] ?? ''))];
    expect(named).toContain('primary');
    for (const name of named) {
      const value = name === 'shadow-lg' ? pack?.shadows.lg : light[name];
      expect(value).toBeTruthy();
      expect(chat.code).toContain(`--${name}:${value}`);
    }
  });
});

describe('short names of the chat’s script', () => {
  const packages = fileURLToPath(new URL('../../../packages/', import.meta.url));
  const read = (path: string) => readFileSync(`${packages}${path}`, 'utf8');
  const words = (text: string) => new Set(text.match(/[\w$]+/g));
  /** The sources that go into the script, without their comments. */
  const sources = ['inbox-widget-chat', 'inbox-widget-client'].flatMap((name) =>
    readdirSync(`${packages}${name}/src`)
      .filter((file) => file.endsWith('.ts'))
      .map((file) => read(`${name}/src/${file}`).replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '')),
  );

  it('are members of the sources, and none is left in the script', async () => {
    expect(SHORT_NAMES.length).toBeGreaterThan(0);
    expect(new Set(SHORT_NAMES).size).toBe(SHORT_NAMES.length);
    const { code: script } = await bundleChat();
    for (const name of SHORT_NAMES) {
      const member = new RegExp(`\\.${name}\\b`);
      expect([name, sources.some((source) => member.test(source))]).toEqual([name, true]);
      expect([name, words(script).has(name)]).toEqual([name, false]);
    }
  });

  it('stand in no call, answer, stored entry or catalog, and are written nowhere as a text', () => {
    // The bodies and answers, what is given to and read of the page, and the entry of the storage.
    const shared = ['wire', 'ports', 'browser', 'store'].map((file) =>
      read(`inbox-widget-client/src/${file}.ts`),
    );
    const outside = words(shared.join('\n').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ''));
    // The rule knows what it is there for.
    for (const name of ['messageId', 'expiresAt', 'digest', 'token', 'seen']) {
      expect(outside).toContain(name);
    }
    const quoted = new Set(
      sources.flatMap((source) =>
        [...source.matchAll(/(['"`])([\w-]+)\1/g)].map((m) => m[2] ?? ''),
      ),
    );
    expect(quoted).toContain('too_many_files');
    const catalog = words(read('inbox-widget-chat/locales/en.json'));
    for (const among of [outside, quoted, catalog]) {
      expect(SHORT_NAMES.filter((name) => among.has(name))).toEqual([]);
    }
  });

  it('are the name of nothing a browser has', async () => {
    // Every declaration of the language and the browser that TypeScript brings.
    const typescript = createRequire(import.meta.url).resolve('typescript/package.json');
    const finder = join(dirname(typescript), 'lib', 'getExePath.js');
    const { default: exePath } = await import(pathToFileURL(finder).href);
    const lib = dirname(exePath());
    const files = readdirSync(lib).filter((file) => /^lib\..*\.d\.ts$/.test(file));
    const browser = words(files.map((file) => readFileSync(join(lib, file), 'utf8')).join('\n'));
    for (const name of ['adoptedStyleSheets', 'getItem', 'retry', 'flat']) {
      expect(browser).toContain(name);
    }
    expect(SHORT_NAMES.filter((name) => browser.has(name))).toEqual([]);
  });

  it('are never absent from their object, where a page’s Object.prototype would answer', () => {
    // An optional member is written `name?:` in a type.
    const optional = new Set(
      sources.flatMap((source) => [...source.matchAll(/(\w+)\?:/g)].map((m) => m[1] ?? '')),
    );
    expect(optional).toContain('askAgain');
    expect(SHORT_NAMES.filter((name) => optional.has(name))).toEqual([]);
  });
});

describe('designValues', () => {
  const pack = {
    key: 'p',
    colors: { light: { card: 'C', 'card-foreground': 'F', ring: 'R' }, dark: { card: 'D' } },
    shadows: { lg: 'S' },
  };

  it('gives each value the styles name once, the light ones, in the order of the styles', () => {
    const css =
      'a{color:var(--card-foreground);top:var( --card );left:var(--card)}b{x:var(--shadow-lg)}';
    expect(designValues(css, pack)).toBe('--card-foreground:F;--card:C;--shadow-lg:S');
    expect(designValues('a{color:red}', pack)).toBe('');
  });

  it('leaves out what the styles set themselves, and not a name that only ends like it', () => {
    expect(designValues('a{--ring:1px;top:var(--ring)}', pack)).toBe('');
    expect(designValues('a{--my-ring:1px;top:var(--my-ring);left:var(--ring)}', pack)).toBe(
      '--ring:R',
    );
  });

  it('refuses a name the pack does not have', () => {
    expect(() => designValues('a{color:var(--crad)}', pack)).toThrow(
      'the design pack p has no --crad',
    );
    expect(() => designValues('a{x:var(--shadow-xl)}', pack)).toThrow('--shadow-xl');
  });
});
