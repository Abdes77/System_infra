// The headers of the hosted apps for the local servers (tools/build/app-headers.mjs): what
// `headersFor` reads from vercel.json, and that the servers send the Permissions-Policy of it,
// and no other header of it.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { headersFor, permissionsPolicy } from '../app-headers.mjs';
import { repoRoot } from '../functions.mjs';

type Rule = { source: string; headers: { key: string; value: string }[]; [more: string]: unknown };
type ViteServer = {
  listen(): Promise<unknown>;
  close(): Promise<void>;
  httpServer: { address(): AddressInfo };
};
type Vite = {
  createServer(config: object): Promise<ViteServer>;
  preview(config: object): Promise<ViteServer>;
};

const POLICY = 'Permissions-Policy';
/** A value no app has, so that an answer with it can only come from the temporary file. */
const OWN = 'camera=(self), usb=()';
let root: string;

const put = (rel: string, text: string) => {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), text);
};
const rules = (...headers: Rule[]) => put('apps/demo/vercel.json', JSON.stringify({ headers }));
const rule = (source: string, key: string, value: string): Rule => ({
  source,
  headers: [{ key, value }],
});

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'app-headers-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('headersFor', () => {
  it('gives every path of an app the headers of /(.*), as they stand in its vercel.json', () => {
    for (const app of ['client', 'admin', 'portal']) {
      const config = JSON.parse(readFileSync(join(repoRoot, `apps/${app}/vercel.json`), 'utf8'));
      const all = (config.headers as Rule[]).find((h) => h.source === '/(.*)')?.headers ?? [];
      const expected = Object.fromEntries(all.map((h) => [h.key, h.value]));
      expect(Object.keys(expected).length).toBeGreaterThanOrEqual(6);
      for (const path of ['/', '/records/a/b', '/api/health', '/?next=/sw.js', '/#/index.html']) {
        expect(headersFor(app, path), `${app} ${path}`).toEqual(expected);
      }
    }
  });

  it('adds the cache rule of /assets/, /index.html and /sw.js, on those paths only', () => {
    const cache = (path: string) => headersFor('client', path)['Cache-Control'];
    expect(cache('/assets/index-abc.js')).toBe('public, max-age=31536000, immutable');
    expect(cache('/assets/fonts/a.woff2?v=1')).toBe('public, max-age=31536000, immutable');
    expect(cache('/index.html')).toBe('no-cache');
    expect(cache('/sw.js')).toBe('no-cache');
    for (const path of ['/', '/assets', '/my/assets/a.js', '/index.html/x', '/swxjs']) {
      expect(cache(path), path).toBeUndefined();
    }
    expect(headersFor('client', '/assets/index-abc.js')[POLICY]).toBe(
      headersFor('client', '/')[POLICY],
    );
  });

  it('a later rule wins, however the name is written, and an earlier one does not', () => {
    rules(
      rule('/assets/(.*)', 'X-First', 'narrow'),
      rule('/(.*)', 'X-First', 'wide'),
      rule('/(.*)', 'X-Last', 'wide'),
      rule('/assets/(.*)', 'x-last', 'narrow'),
    );
    expect(headersFor('demo', '/assets/a.js', root)).toEqual({
      'X-First': 'wide',
      'x-last': 'narrow',
    });
    expect(headersFor('demo', '/a.js', root)).toEqual({ 'X-First': 'wide', 'X-Last': 'wide' });
  });

  it('refuses what it cannot answer: a condition, a broken pattern, an unknown app', () => {
    rules({ ...rule('/(.*)', POLICY, OWN), has: [{ type: 'header', key: 'x-a' }] });
    expect(() => headersFor('demo', '/', root)).toThrow('a header rule with a condition');
    rules(rule('/(', POLICY, OWN));
    expect(() => headersFor('demo', '/', root)).toThrow('apps/demo/vercel.json: Header at index 0');
    expect(() => headersFor('nobody', '/', root)).toThrow('ENOENT');
  });
});

/** The Permissions-Policy and the content policy of an answer of a local server. */
async function policies(port: number, path: string) {
  const res = await fetch(`http://127.0.0.1:${port}${path}`);
  await res.arrayBuffer();
  return {
    status: res.status,
    permissions: res.headers.get(POLICY),
    content: res.headers.get('Content-Security-Policy'),
  };
}

describe('the local servers', () => {
  it('Vite sends the Permissions-Policy of the file, and no content policy, when it develops and when it previews', async () => {
    const vitePath = createRequire(join(repoRoot, 'apps/client/package.json')).resolve('vite');
    const vite = (await import(pathToFileURL(vitePath).href)) as Vite;
    rules({
      source: '/(.*)',
      headers: [
        { key: 'Content-Security-Policy', value: "script-src 'self'" },
        { key: POLICY, value: OWN },
      ],
    });
    put('apps/demo/index.html', '<!doctype html><title>demo</title>');
    put('apps/demo/dist/index.html', '<!doctype html><title>demo</title>');
    const common = {
      root: join(root, 'apps/demo'),
      configFile: false,
      logLevel: 'silent',
      plugins: [permissionsPolicy('demo', root)],
    };
    const place = { host: '127.0.0.1', port: 0 };
    const develop = await vite.createServer({ ...common, server: { ...place, ws: false } });
    try {
      await develop.listen();
      const preview = await vite.preview({ ...common, preview: place });
      try {
        for (const server of [develop, preview]) {
          for (const path of ['/', '/a/deep/path', '/index.html?x=1']) {
            expect(await policies(server.httpServer.address().port, path)).toEqual({
              status: 200,
              permissions: OWN,
              content: null,
            });
          }
        }
      } finally {
        await preview.close();
      }
    } finally {
      await develop.close();
    }
  }, 60_000);

  it.each(['client', 'admin'])(
    'tools/dev/vite-app.mjs %s sends the value of the app, for /api too',
    async (app) => {
      const api = createServer((_req, res) => res.end('api'));
      const free = createServer();
      await Promise.all(
        [api, free].map((s) => new Promise<void>((r) => s.listen(0, '127.0.0.1', r))),
      );
      const { port } = free.address() as AddressInfo;
      await new Promise((r) => free.close(r));
      const apiPort = (api.address() as AddressInfo).port;
      const run = spawn(
        process.execPath,
        ['tools/dev/vite-app.mjs', app, String(port), String(apiPort)],
        { cwd: repoRoot, stdio: ['ignore', 'pipe', 'pipe'] },
      );
      const ended = new Promise((r) => run.once('exit', r));
      try {
        let said = '';
        await new Promise<void>((ready, failed) => {
          const hear = (chunk: Buffer) => {
            said += chunk;
            if (said.includes(`listening on ${port}`)) ready();
          };
          run.stdout.on('data', hear);
          run.stderr.on('data', hear);
          run.once('exit', () => failed(new Error(`the server ended: ${said}`)));
        });
        const permissions = headersFor(app, '/')[POLICY];
        expect(permissions).toBeTruthy();
        // The apps' own Vite configuration answers `/locales/`.
        for (const path of ['/', '/api/health', '/locales/en.json']) {
          expect(await policies(port, path)).toEqual({ status: 200, permissions, content: null });
        }
      } finally {
        run.kill('SIGTERM');
        await ended;
        await new Promise((r) => api.close(r));
      }
    },
    60_000,
  );
});
