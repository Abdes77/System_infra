// @vitest-environment node
// The server entry of the staff workspace (docs/design/part-19.md 2.36, 4.5), as the hosting calls
// it: without either of its two names every path answers 503, and with both every other hostname
// 404. No database: that the address answers for its workspace is proven by `check:deploy-build`
// and in the browser.
import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

const HOST = 'work.example.test';
const TENANT_HOST = 'one.ws.example.test';
const PATHS = [
  '/api/health',
  '/api/health/ready',
  '/api/rpc/me/get',
  '/api/auth/get-session',
  '/api/auth/stripe/webhook',
  '/api/branding/colors',
  '/api/design/default',
  '/api/manifest.webmanifest',
  '/api/internal/cron',
  '/api/v1/openapi.json',
  '/api/nothing-here',
  '/',
];

let entry: typeof import('../server/index.ts');
// The API behind the entry is large: its first load has a hook's time, not a case's.
beforeAll(async () => {
  entry = await import('../server/index.ts');
}, 60_000);
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function names(host: string | undefined, tenantHost: string | undefined): void {
  vi.stubEnv('WORKSPACE_HOST', host);
  vi.stubEnv('WORKSPACE_TENANT_HOST', tenantHost);
}

/** The status and the text of every path at `host`, by GET and by POST. */
async function answers(host: string): Promise<{ call: string; status: number; text: string }[]> {
  const fetch = entry.hostedFetch();
  const calls = PATHS.flatMap((path) => ['GET', 'POST'].map((method) => ({ method, path })));
  return Promise.all(
    calls.map(async ({ method, path }) => {
      const res = await fetch(new Request(`https://${host}${path}`, { method }));
      return { call: `${method} ${path}`, status: res.status, text: await res.text() };
    }),
  );
}

describe('without its names', () => {
  it.each([
    ['neither', undefined, undefined],
    ['WORKSPACE_HOST missing', undefined, TENANT_HOST],
    ['WORKSPACE_TENANT_HOST missing', HOST, undefined],
    ['WORKSPACE_HOST blank', '  ', TENANT_HOST],
    ['WORKSPACE_TENANT_HOST blank', HOST, ''],
  ])('%s: every path answers 503 workspace-not-configured, at every host', async (_, a, b) => {
    names(a, b);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    for (const host of [HOST, TENANT_HOST, 'app.erp.test']) {
      for (const { call, status, text } of await answers(host)) {
        expect(status, `${call} at ${host}`).toBe(503);
        expect(JSON.parse(text), call).toEqual({ ok: false, reason: 'workspace-not-configured' });
      }
    }
  });
});

describe('with its names', () => {
  it('every other hostname answers 404 on every path, and no answer names a host', async () => {
    names(`${HOST}:5175`, TENANT_HOST);
    for (const host of [TENANT_HOST, 'two.ws.example.test', 'app.erp.test', `x.${HOST}`]) {
      for (const { call, status, text } of await answers(host)) {
        expect(status, `${call} at ${host}`).toBe(404);
        for (const name of [HOST, TENANT_HOST]) expect(text, call).not.toContain(name);
      }
    }
  });

  it('its own hostname is not refused', async () => {
    names(HOST, TENANT_HOST);
    // The health check asks the database, which this test does not need: 200 with it, 503 without.
    const res = await entry.hostedFetch()(new Request(`https://${HOST}/api/health`));
    expect([200, 503]).toContain(res.status);
  });

  it.each([
    ['https://work.example.test', TENANT_HOST, 'workspace.host is not a hostname'],
    [HOST, 'one ws', 'workspace.tenantHost is not a hostname'],
    [HOST, HOST, 'are the same host'],
    ['app.erp.test', TENANT_HOST, 'workspace.host is a platform address'],
  ])('%s for %s is refused at the start', (host, tenantHost, reason) => {
    names(host, tenantHost);
    expect(() => entry.hostedFetch()).toThrow(reason);
  });
});

describe('server/hosted.ts', () => {
  it('a wrong sign-in configuration is refused when it loads, as in the client', async () => {
    names(HOST, TENANT_HOST);
    vi.stubEnv('APP_ENV', 'production');
    vi.stubEnv('GOOGLE_OIDC_DISCOVERY_URL', 'http://127.0.0.1/google');
    // A query of its own: the module that failed to load is not the one the next case loads.
    // @ts-expect-error a path with a query has no types
    const loaded = import('../server/hosted.ts?wrong-sign-in');
    await expect(loaded).rejects.toThrow(
      'GOOGLE_OIDC_DISCOVERY_URL may be set only in a local environment',
    );
  });

  /** Serves the listener as the host's launcher does and asks it one path. */
  async function ask(listener: Parameters<typeof createServer>[1], host: string) {
    const server: Server = createServer(listener);
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    try {
      return await new Promise<{ status?: number; text: string }>((done, fail) => {
        const { port } = server.address() as AddressInfo;
        const req = request({ port, host: '127.0.0.1', path: '/api/health', headers: { host } });
        req.on('error', fail);
        req.on('response', (res) => {
          let text = '';
          res.on('data', (chunk) => {
            text += chunk;
          });
          res.on('end', () => done({ status: res.statusCode, text }));
        });
        req.end();
      });
    } finally {
      await new Promise((done) => server.close(done));
    }
  }

  it('is a listener that answers 503 without the names', async () => {
    names(undefined, undefined);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { default: listener } = await import('../server/hosted.ts');
    const { status, text } = await ask(listener, HOST);
    expect(status).toBe(503);
    expect(JSON.parse(text)).toEqual({ ok: false, reason: 'workspace-not-configured' });
  });
});
