// `/widget/v1/chat.js`, the website chat's script as a customer's website loads it (TUI18S19): the
// plugin of tools/build/chat-plugin.mjs in Vite's two servers and its build, on a small folder of
// its own, and what apps/client/vercel.json makes of the same address on the hosting. The file of
// the real build and the service worker's list are in e2e/pwa/widget-script.spec.ts.
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import {
  createServer as createHttpServer,
  type IncomingHttpHeaders,
  request,
  type Server,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { getTransformedRoutes } from '@vercel/routing-utils';
import { Window } from 'happy-dom';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { closeConnections } from '../../../packages/db/src/testing.ts';
import { serverOptions, viteOf } from '../../dev/vite-app.mjs';
import { CHAT_HEADERS, CHAT_PATH, chatScript } from '../chat-plugin.mjs';
import { bundleChat, CHAT_SOURCES, GZIP_BUDGET_BYTES } from '../widget.mjs';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllGlobals();
  await closeConnections();
  vi.resetModules();
});

const repoRoot = join(import.meta.dirname, '..', '..', '..');
const HOSTS = ['acme.ws.localhost:3000', 'globex.ws.localhost:3000'] as const;
const SESSION = 'better-auth.session_token=abc.def';
/** What the page of the app holds, in the small folder. */
const APP_PAGE = 'the page of the app';
const EXPECTED = {
  'content-type': 'text/javascript; charset=utf-8',
  'cache-control': 'public, max-age=3600',
  'x-content-type-options': 'nosniff',
  'cross-origin-resource-policy': 'cross-origin',
};

interface Answer {
  status: number;
  headers: IncomingHttpHeaders;
  body: string;
}
type Plugin = ReturnType<typeof chatScript>;

let dir: string;
let bytes: string;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'chat-served-'));
  writeFileSync(join(dir, 'index.html'), `<!doctype html><p>${APP_PAGE}</p>`);
  bytes = (await bundleChat()).code;
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** A port nothing listens on now. */
async function freePort(): Promise<number> {
  const probe: Server = createHttpServer();
  await new Promise<void>((done) => probe.listen(0, '127.0.0.1', done));
  const { port } = probe.address() as AddressInfo;
  await new Promise((done) => probe.close(done));
  return port;
}

function get(port: number, path: string, headers: Record<string, string> = {}): Promise<Answer> {
  return new Promise((done, failed) => {
    const all = { host: HOSTS[0], ...headers };
    const req = request({ host: '127.0.0.1', port, path, agent: false, headers: all }, (res) => {
      const parts: Buffer[] = [];
      res.on('data', (part: Buffer) => parts.push(part));
      res.on('error', failed);
      res.on('end', () =>
        done({
          status: res.statusCode ?? 0,
          headers: res.headers,
          body: Buffer.concat(parts).toString('utf8'),
        }),
      );
    });
    req.on('error', failed);
    req.end();
  });
}

const config = (plugin: Plugin) => ({
  root: dir,
  configFile: false as const,
  logLevel: 'silent' as const,
  plugins: [plugin],
});

async function withDevServer<T>(plugin: Plugin, use: (port: number) => Promise<T>): Promise<T> {
  const { createServer } = await viteOf('client');
  const port = await freePort();
  const server = await createServer({ ...config(plugin), server: serverOptions(port, 9) });
  try {
    await server.listen();
    return await use(port);
  } finally {
    await server.close();
  }
}

async function withPreview<T>(plugin: Plugin, use: (port: number) => Promise<T>): Promise<T> {
  const { preview } = await viteOf('client');
  const port = await freePort();
  const options = { host: '127.0.0.1', port, strictPort: true, allowedHosts: true as const };
  const server = await preview({ ...config(plugin), preview: { ...options, cors: false } });
  try {
    return await use(port);
  } finally {
    await server.close();
  }
}

/** The one answer everybody gets: a visitor, a member who is signed in, on every workspace. */
async function provesTheScript(port: number): Promise<void> {
  for (const host of HOSTS) {
    for (const more of [{}, { cookie: SESSION }, { origin: 'http://localhost:4000' }]) {
      const answer = await get(port, CHAT_PATH, { host, ...more });
      expect(answer.status).toBe(200);
      expect(answer.headers).toMatchObject(EXPECTED);
      expect(answer.headers['set-cookie']).toBeUndefined();
      expect(answer.headers['access-control-allow-origin']).toBeUndefined();
      expect(answer.headers.vary ?? '').not.toMatch(/cookie|\*/i);
      expect(answer.body === bytes, 'the bytes of bundleChat()').toBe(true);
    }
  }
  expect((await get(port, `${CHAT_PATH}?v=2`)).body === bytes).toBe(true);
}

/** Nothing else is under `/widget/`; beside it the app's own page answers as before. */
async function provesTheRest(port: number): Promise<void> {
  for (const path of [
    '/widget/v1/other.js',
    '/widget/v1/chat.js.map',
    '/widget/v2/chat.js',
    '/widget/v1/',
    '/widget/',
  ]) {
    const answer = await get(port, path, { accept: 'text/html' });
    expect(answer.status, path).toBe(404);
    expect(answer.body, path).not.toContain(APP_PAGE);
    expect(answer.headers['content-type'], path).toBe('text/plain; charset=utf-8');
    expect(answer.headers['cache-control'], path).toBeUndefined();
    expect(answer.headers['cross-origin-resource-policy'], path).toBeUndefined();
  }
  for (const path of ['/', '/widgets', '/widget', '/settings/channels']) {
    const answer = await get(port, path, { accept: 'text/html' });
    expect(answer.status, path).toBe(200);
    expect(answer.body, path).toContain(APP_PAGE);
  }
}

describe('the development server', () => {
  it('gives one script to everybody, with its headers, and nothing else under /widget/', async () => {
    await withDevServer(chatScript(), async (port) => {
      await provesTheScript(port);
      await provesTheRest(port);
    });
  });

  it('makes the script once, and again after a source changed or an attempt failed', async () => {
    const source = join(dir, 'sources');
    const nested = join(source, 'nested');
    mkdirSync(nested, { recursive: true });
    writeFileSync(join(nested, 'a.ts'), 'one');
    let made = 0;
    let broken = false;
    const make = async () => {
      made += 1;
      if (broken) throw new Error('a source that cannot be read');
      return { ...(await bundleChat()), code: `/* ${made} */` };
    };
    await withDevServer(chatScript({ make, sources: [source] }), async (port) => {
      const both = await Promise.all([get(port, CHAT_PATH), get(port, CHAT_PATH)]);
      expect(both.map((answer) => answer.body)).toEqual(['/* 1 */', '/* 1 */']);
      expect((await get(port, CHAT_PATH)).body).toBe('/* 1 */');
      writeFileSync(join(nested, 'a.ts'), 'three');
      expect((await get(port, CHAT_PATH)).body).toBe('/* 2 */');
      writeFileSync(join(nested, 'b.ts'), 'a new file');
      expect((await get(port, CHAT_PATH)).body).toBe('/* 3 */');
      broken = true;
      writeFileSync(join(nested, 'b.ts'), 'a broken file');
      expect((await get(port, CHAT_PATH)).status).toBe(500);
      broken = false;
      expect((await get(port, CHAT_PATH)).body).toBe('/* 5 */');
      // Another text of the same length: only the file's time tells.
      const same = join(nested, 'a.ts');
      writeFileSync(same, 'seven');
      utimesSync(same, new Date(), new Date(statSync(same).mtimeMs + 5000));
      expect((await get(port, CHAT_PATH)).body).toBe('/* 6 */');
    });
  });
});

describe('the build and its preview', () => {
  const file = () => join(dir, 'dist', CHAT_PATH);
  const build = async (plugin: Plugin) => (await viteOf('client')).build(config(plugin));

  it('hold the same bytes under the fixed name, with the same answers', async () => {
    await build(chatScript());
    expect(readFileSync(file(), 'utf8') === bytes).toBe(true);
    expect(existsSync(`${file()}.map`)).toBe(false);
    await withPreview(chatScript(), async (port) => {
      await provesTheScript(port);
      await provesTheRest(port);
      rmSync(file());
      expect((await get(port, CHAT_PATH, { accept: 'text/html' })).status).toBe(404);
    });
  });

  it('are found in the folder the app builds into, whatever its name', async () => {
    const { build: buildApp, preview } = await viteOf('client');
    const port = await freePort();
    const other = { ...config(chatScript()), build: { outDir: 'elsewhere' } };
    await buildApp(other);
    rmSync(join(dir, 'dist'), { recursive: true, force: true });
    const server = await preview({
      ...other,
      preview: { host: '127.0.0.1', port, strictPort: true, allowedHosts: true, cors: false },
    });
    try {
      const answer = await get(port, CHAT_PATH);
      expect(answer.status).toBe(200);
      expect(answer.body === bytes).toBe(true);
    } finally {
      await server.close();
    }
  });

  it('fails when the script is over KW3, and passes at the limit', async () => {
    const of = (gzipBytes: number) => async () => ({ ...(await bundleChat()), gzipBytes });
    await build(chatScript({ make: of(GZIP_BUDGET_BYTES) }));
    await expect(build(chatScript({ make: of(GZIP_BUDGET_BYTES + 1) }))).rejects.toThrow(
      `${GZIP_BUDGET_BYTES + 1} bytes gzipped, over KW3 (${GZIP_BUDGET_BYTES})`,
    );
  });
});

describe('what the script is made of', () => {
  it('is all under CHAT_SOURCES, whose change makes it again', async () => {
    const { metafile } = await bundleChat();
    const inputs = Object.keys(metafile.inputs);
    expect(inputs.length).toBeGreaterThan(10);
    const outside = inputs.filter(
      (input) =>
        !CHAT_SOURCES.some((source) => !relative(source, join(repoRoot, input)).startsWith('..')),
    );
    expect(outside).toEqual([]);
  });

  it('is part of what decides whether a cached build of the client is used again', () => {
    const turbo = JSON.parse(readFileSync(join(repoRoot, 'apps/client/turbo.json'), 'utf8'));
    const named = (turbo.tasks.build.inputs as string[]).map((input) =>
      input.replace(/\/\*\*$/, ''),
    );
    const sources = [
      ...CHAT_SOURCES,
      join(repoRoot, 'tools/build/widget.mjs'),
      join(repoRoot, 'tools/build/chat-plugin.mjs'),
    ].map((source) => `$TURBO_ROOT$/${relative(repoRoot, source)}`);
    expect(named.sort()).toEqual(['$TURBO_DEFAULT$', ...sources].sort());
  });
});

type Route = {
  src?: string;
  dest?: string;
  handle?: string;
  status?: number;
  headers?: Record<string, string>;
};
type VercelJson = {
  redirects?: unknown[];
  cleanUrls?: boolean;
  trailingSlash?: boolean;
  headers: { source: string; headers: { key: string; value: string }[] }[];
  rewrites: { source: string; destination: string }[];
};
const vercel = JSON.parse(
  readFileSync(join(repoRoot, 'apps/client/vercel.json'), 'utf8'),
) as VercelJson;

/** The rules of the hosting, by Vercel's own code. */
function rulesOf(part: Partial<VercelJson>): Route[] {
  const { routes, error } = getTransformedRoutes(part);
  expect(error).toBeNull();
  return routes as Route[];
}
const matches = (route: Route, path: string) =>
  route.src !== undefined && new RegExp(route.src).test(path);

/** The headers `path` gets: every entry that matches, a later one over an earlier one. */
function headersOf(path: string): Record<string, string> {
  const all: Record<string, string> = {};
  for (const route of rulesOf({ headers: vercel.headers })) {
    if (!matches(route, path)) continue;
    for (const [name, value] of Object.entries(route.headers ?? {}))
      all[name.toLowerCase()] = value;
  }
  return all;
}

/** Whether `/index.html` answers `path` when no file has that name. */
const servedBy = (rewrites: VercelJson['rewrites']) => {
  const rules = rulesOf({ rewrites }).filter((route) => route.dest === '/index.html');
  expect(rules).toHaveLength(1);
  return (path: string) => matches(rules[0] as Route, path);
};

describe('the hosting (apps/client/vercel.json)', () => {
  it('sends the same four headers, once and on that one path', () => {
    const entries = vercel.headers.filter((entry) => entry.source.includes('widget'));
    expect(entries.map((entry) => entry.source)).toEqual([CHAT_PATH]);
    const own = Object.fromEntries((entries[0]?.headers ?? []).map((h) => [h.key, h.value]));
    expect(own).toEqual(CHAT_HEADERS);
    expect(headersOf(CHAT_PATH)).toMatchObject(EXPECTED);
    for (const path of ['/', '/widget/v1/other.js', '/widget/v1/chat.js/x', '/widget/v1/chatxjs']) {
      expect(headersOf(path)['cross-origin-resource-policy'], path).toBeUndefined();
      expect(headersOf(path)['cache-control'], path).toBeUndefined();
    }
  });

  it('adds nothing for every path that would stop a script on another site, or a cookie', () => {
    // A policy, a frame rule and a permission concern a page or a worker, never a classic script.
    const added = Object.keys(headersOf(CHAT_PATH)).filter((name) => !(name in EXPECTED));
    expect(added.sort()).toEqual([
      'content-security-policy',
      'permissions-policy',
      'referrer-policy',
      'strict-transport-security',
      'x-frame-options',
    ]);
  });

  it('has the page of the app for everything but /api/ and /widget/', () => {
    const served = servedBy(vercel.rewrites);
    for (const path of ['/widget/v1/other.js', '/widget/v2/chat.js', '/widget/', '/api/health']) {
      expect(served(path), path).toBe(false);
    }
    for (const path of ['/', '/settings/channels', '/widgets', '/widget', '/apis', '/x/widget/y']) {
      expect(served(path), path).toBe(true);
    }
  });

  it('sends nothing under /widget/ anywhere else: to no function, no page, no other address', () => {
    // Every kind of rule the file can hold, not only the ones it has today.
    const { rewrites, headers, redirects, cleanUrls, trailingSlash } = vercel;
    const rules = rulesOf({
      rewrites,
      headers,
      ...(redirects && { redirects }),
      ...(cleanUrls !== undefined && { cleanUrls }),
      ...(trailingSlash !== undefined && { trailingSlash }),
    });
    for (const path of [CHAT_PATH, '/widget/v1/other.js', '/widget/v2/chat.js', '/widget/v1/x']) {
      const found = rules.filter((rule) => matches(rule, path));
      expect(found.length, path).toBeGreaterThan(0);
      // Only entries that add headers and pass the request on.
      expect(
        found.filter((rule) => rule.dest !== undefined || rule.status !== undefined),
        path,
      ).toEqual([]);
    }
  });

  it('still serves every address of the app', async () => {
    const before = servedBy([{ source: '/((?!api/).*)', destination: '/index.html' }]);
    const now = servedBy(vercel.rewrites);
    const addresses = await addressesOfTheApp();
    expect(addresses.length).toBeGreaterThan(20);
    expect(addresses).toEqual(expect.arrayContaining(['/', '/p/example', '/settings/channels']));
    expect(addresses.filter((path) => !before(path))).toEqual([]);
    expect(addresses.filter((path) => !now(path))).toEqual([]);
  }, 30_000);
});

/**
 * The app's addresses from its own router, with an example for each parameter. The app is browser
 * code: it is loaded with a window, which is gone again before anything else of this file runs.
 */
async function addressesOfTheApp(): Promise<string[]> {
  const window = new Window({ url: `http://${HOSTS[0]}/` });
  for (const name of ['window', 'self']) vi.stubGlobal(name, window);
  for (const name of ['document', 'location', 'localStorage'] as const) {
    vi.stubGlobal(name, window[name]);
  }
  for (const name of ['__APP_ENV__', '__BUILD_ID__']) vi.stubGlobal(name, 'test');
  try {
    const { router } = await import('../../../apps/client/src/router.tsx');
    return Object.keys(router.routesByPath).map((path) => path.replace(/\$\w+/g, 'example'));
  } finally {
    vi.unstubAllGlobals();
    await window.happyDOM.close();
  }
}
