// The pieces of `pnpm rehearse:upgrade` that decide K4, without a database or a browser: the
// switch proxy sends later requests to the new build while open ones finish on the old one, the
// client API's shutdown answers every open request before the process ends, and the load counts
// every non-2xx answer and every connection error as failed.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { shutdown } from '../../../apps/client/server/index.ts';
import { closeConnections, restoreProcessEnv } from '../../../packages/db/src/testing.ts';
import { hostRequest, keepAliveAgent } from '../lib.mjs';
import { createLoad, MIX, percentiles } from '../load.mjs';
import { cacheControl, createSwitchProxy, fileOf } from '../proxy.mjs';
import { nextBuildId } from '../upgrade.mjs';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

type Handler = (req: IncomingMessage, res: ServerResponse) => void;

async function listen(server: Server): Promise<number> {
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  return (server.address() as AddressInfo).port;
}

/** An API stand-in that answers `/api/slow` after `ms` and everything else at once. */
async function api(name: string, ms = 0): Promise<{ server: Server; port: number }> {
  const handler: Handler = (req, res) => {
    const answer = () => res.writeHead(200, { 'content-type': 'text/plain' }).end(name);
    if (req.url === '/api/slow') setTimeout(answer, ms);
    else answer();
  };
  const server = createServer(handler);
  const port = await listen(server);
  cleanups.push(() => new Promise((r) => server.close(() => r(undefined))));
  return { server, port };
}

function buildDir(name: string): string {
  const dir = mkdtempSync(join(tmpdir(), `rehearse-${name}-`));
  mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, 'index.html'), `<html>${name}</html>`);
  writeFileSync(join(dir, 'assets', `main-${name}.js`), `console.log('${name}')`);
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

async function proxyOn() {
  const proxy = createSwitchProxy();
  const port = await listen(proxy.server);
  cleanups.push(() => proxy.close());
  return { proxy, port };
}

describe('switch proxy', () => {
  it('serves the files of the active build, the start page for client routes', async () => {
    const { proxy, port } = await proxyOn();
    const a = await api('A');
    proxy.use({ name: 'A', dir: buildDir('A'), apiPort: a.port });
    const host = `acme.localhost:${port}`;
    const asset = await hostRequest(port, host, '/assets/main-A.js');
    expect(asset.status).toBe(200);
    expect(asset.headers['cache-control']).toContain('immutable');
    const route = await hostRequest(port, host, '/p/some-page');
    expect(route.text).toBe('<html>A</html>');
    expect(route.headers['cache-control']).toBe('no-cache');
    expect((await hostRequest(port, host, '/assets/missing.js')).status).toBe(404);
    expect((await hostRequest(port, host, '/api/x')).text).toBe('A');
  });

  it('sends later requests to the new build while open ones finish on the old one', async () => {
    const { proxy, port } = await proxyOn();
    const a = await api('A', 300);
    const b = await api('B');
    proxy.use({ name: 'A', dir: buildDir('A'), apiPort: a.port });
    const host = `acme.localhost:${port}`;
    const open = [1, 2, 3].map(() => hostRequest(port, host, '/api/slow'));
    await new Promise((r) => setTimeout(r, 50));
    expect(proxy.inFlight('A')).toBe(3);
    proxy.use({ name: 'B', dir: buildDir('B'), apiPort: b.port });
    const after = await hostRequest(port, host, '/api/x');
    expect(after.text).toBe('B');
    expect(after.headers['x-rehearsal-build']).toBe('B');
    expect((await hostRequest(port, host, '/')).text).toBe('<html>B</html>');
    const answers = await Promise.all(open);
    expect(answers.map((r) => `${r.status} ${r.text}`)).toEqual(['200 A', '200 A', '200 A']);
    expect(proxy.inFlight('A')).toBe(0);
  });

  it('names the build in a 502 and counts the failed request as over', async () => {
    const { proxy, port } = await proxyOn();
    const gone = createServer();
    const apiPort = await listen(gone);
    await new Promise((r) => gone.close(r));
    proxy.use({ name: 'A', dir: buildDir('A'), apiPort });
    const answer = await hostRequest(port, `acme.localhost:${port}`, '/api/x');
    expect(answer.status).toBe(502);
    expect(answer.text).toContain('proxy: A failed:');
    expect(answer.headers['x-rehearsal-build']).toBe('A');
    expect(proxy.inFlight('A')).toBe(0);
  });

  it('opens a new connection instead of using one the API is about to close', async () => {
    const { proxy, port } = await proxyOn();
    const a = await api('A');
    a.server.keepAliveTimeout = 2_000;
    let connections = 0;
    a.server.on('connection', () => connections++);
    proxy.use({ name: 'A', dir: buildDir('A'), apiPort: a.port });
    const host = `acme.localhost:${port}`;
    expect((await hostRequest(port, host, '/api/x')).status).toBe(200);
    // The API says `timeout=2` and closes after 3 s at the latest; from 1 s on it is not used.
    await new Promise((r) => setTimeout(r, 1_300));
    expect((await hostRequest(port, host, '/api/x')).status).toBe(200);
    expect(connections).toBe(2);
  });

  it('keeps every request inside the build folder', () => {
    const dir = buildDir('C');
    expect(fileOf(dir, '/index.html')).toBe(join(dir, 'index.html'));
    expect(fileOf(dir, '/../../etc/passwd')).toBeNull();
    expect(fileOf(dir, '/%2e%2e/%2e%2e/etc/passwd')).toBeNull();
    expect(fileOf(dir, '/assets')).toBeNull();
    expect(cacheControl('/sw.js')).toBe('no-cache');
  });
});

describe('keepAliveAgent', () => {
  it('uses a connection again, drops an idle one, and cuts no slow request', async () => {
    const { server, port } = await api('A', 300);
    let connections = 0;
    server.on('connection', () => connections++);
    const patient = keepAliveAgent(1, 60_000);
    cleanups.push(() => patient.destroy());
    for (let i = 0; i < 2; i++) await hostRequest(port, 'localhost', '/x', { agent: patient });
    expect(connections).toBe(1);

    const quick = keepAliveAgent(1, 50);
    cleanups.push(() => quick.destroy());
    const slow = await hostRequest(port, 'localhost', '/api/slow', { agent: quick });
    expect(`${slow.status} ${slow.text}`).toBe('200 A');
    await new Promise((r) => setTimeout(r, 200));
    await hostRequest(port, 'localhost', '/x', { agent: quick });
    expect(connections).toBe(3);
  });
});

describe('client API shutdown', () => {
  it('answers the open requests, takes no new connection, then ends', async () => {
    const server = createServer((req, res) => {
      setTimeout(() => res.writeHead(200).end('done'), req.url === '/slow' ? 300 : 0);
    });
    const port = await listen(server);
    const open = [1, 2, 3].map(() => hostRequest(port, 'localhost', '/slow'));
    await new Promise((r) => setTimeout(r, 50));
    let ended = false;
    const stopping = shutdown(server).then(() => {
      ended = true;
    });
    await expect(hostRequest(port, 'localhost', '/new', { timeoutMs: 1000 })).rejects.toThrow();
    const answers = await Promise.all(open);
    expect(answers.map((r) => `${r.status} ${r.text}`)).toEqual([
      '200 done',
      '200 done',
      '200 done',
    ]);
    await stopping;
    expect(ended).toBe(true);
  });
});

describe('load', () => {
  type Answer = { status: number; data?: unknown; text: string; build?: string };
  const session = (answer: (procedure: string) => Answer | Promise<Answer>) => ({
    email: 'x@test',
    host: 'acme.localhost',
    call: async (procedure: string) => answer(procedure),
  });
  const state = (s: ReturnType<typeof session>) => ({
    session: s,
    writtenType: 't',
    nameField: 'f',
    listedType: 'l',
    readIds: ['r1'],
    idle: [] as { id: string; version: number }[],
  });

  it('counts every non-2xx answer and every error as failed', async () => {
    let n = 0;
    const flaky = session(() => {
      n++;
      if (n % 5 === 0) return { status: 409, text: '{"code":"CONFLICT"}' };
      if (n % 7 === 0) throw new Error('socket hang up');
      return { status: 200, data: { id: `id${n}`, version: 1, rows: [] }, text: '{}', build: 'A' };
    });
    const load = createLoad([state(flaky)], { rate: 500 });
    load.start();
    await new Promise((r) => setTimeout(r, 200));
    const stats = await load.stop();
    expect(stats.total).toBe(n);
    const expected = Array.from({ length: n }, (_, i) => i + 1).filter(
      (i) => i % 5 === 0 || i % 7 === 0,
    ).length;
    expect(stats.failed).toBe(expected);
    expect(stats.failures[0]).toMatchObject({ status: 409 });
    expect(stats.failures.some((f: { error: string }) => f.error === 'socket hang up')).toBe(true);
    expect(stats.byBuild.A).toBe(n - expected);
  });

  it('mixes reads and writes and updates only records no request is changing', async () => {
    const calls: string[] = [];
    let version = 0;
    const ok = session(async (procedure) => {
      calls.push(procedure);
      await new Promise((r) => setTimeout(r, 5));
      return { status: 200, data: { id: 'c1', version: ++version, rows: [] }, text: '{}' };
    });
    const load = createLoad([state(ok)], { rate: 400 });
    load.start();
    await new Promise((r) => setTimeout(r, 300));
    const stats = await load.stop();
    expect(stats.failed).toBe(0);
    expect(new Set(calls)).toEqual(
      new Set([
        'records.list',
        'records.get',
        'records.create',
        'records.update',
        'me.get',
        'config.resolved',
      ]),
    );
    const writes = MIX.filter((op: string) => op === 'create' || op === 'update').length;
    expect(writes / MIX.length).toBeCloseTo(0.3);
    expect(percentiles([5, 1, 3, 2, 4])).toEqual({ p50: 3, p95: 5, max: 5 });
  });
});

describe('build ids', () => {
  it('gives build B an id that sorts after build A', () => {
    const now = new Date('2026-12-07T10:00:00Z');
    const a = nextBuildId('20261207T095959Z-abcdef1', now);
    expect(a.startsWith('20261207T100000Z-')).toBe(true);
    const b = nextBuildId(a, now);
    expect(b > a).toBe(true);
    expect(b.startsWith('20261207T100001Z-')).toBe(true);
    expect(nextBuildId('20261231T235959Z-abcdef1', now).startsWith('20270101T000000Z-')).toBe(true);
  });
});
