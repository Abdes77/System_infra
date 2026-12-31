// The API servers keep an idle connection longer than a proxy in front of them does
// (`src/api-server.ts`), each of the three, and a stop does not wait for it. No database: the
// check of the database role is a stand-in.
import { Agent, get, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { closeConnections } from '@erp/db/testing';
import { serve } from '@hono/node-server';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { start as startAdmin } from '../../../../apps/admin/server/index.ts';
import { start as startClient } from '../../../../apps/client/server/index.ts';
import { start as startPortal } from '../../../../apps/portal/server/index.ts';
import { API_SERVER_OPTIONS } from '../../src/api-server.ts';
import { shutdown } from '../../src/shutdown.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const started = vi.hoisted(() => [] as Server[]);

vi.mock('@hono/node-server', async (original) => {
  const real = await original<typeof import('@hono/node-server')>();
  return {
    ...real,
    serve: (options: Parameters<typeof real.serve>[0]) => {
      const server = real.serve({ ...options, hostname: '127.0.0.1' });
      started.push(server as Server);
      return server;
    },
  };
});
vi.mock('@erp/db', async (original) => ({
  ...(await original<typeof import('@erp/db')>()),
  assertSafeDbRole: async () => {},
}));

/** The longest a hosted proxy we know of keeps an idle connection: 75 s (nginx's default too). */
const PROXY_IDLE_MS = 75_000;

afterEach(() => {
  for (const server of started.splice(0)) {
    server.close();
    server.closeAllConnections();
  }
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('an API server', () => {
  it.each([
    ['client', startClient],
    ['admin', startAdmin],
    ['portal', startPortal],
  ])('of %s outlasts the proxy', async (_name, start) => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.stubEnv('TENANT_SECRETS_KEYS', ''); // the staff API refuses to run beside it
    // `start` adds its own signal listeners; none may stay in this process.
    const once = vi.spyOn(process, 'once').mockReturnValue(process);
    await start(0);
    once.mockRestore();
    expect(started).toHaveLength(1);
    const { keepAliveTimeout, headersTimeout } = started[0] as Server;
    expect(keepAliveTimeout).toBeGreaterThan(PROXY_IDLE_MS);
    expect(headersTimeout).toBeGreaterThan(keepAliveTimeout);
  });

  it('closes its idle connections at once when it stops', async () => {
    const server = serve({
      fetch: () => new Response('ok'),
      port: 0,
      serverOptions: API_SERVER_OPTIONS,
    }) as Server;
    if (!server.listening) await new Promise((r) => server.once('listening', r));
    const { port } = server.address() as AddressInfo;
    const agent = new Agent({ keepAlive: true });
    const answer = await new Promise<IncomingMessage>((resolve, reject) => {
      get({ host: '127.0.0.1', port, agent }, (res) =>
        res.resume().on('end', () => resolve(res)),
      ).on('error', reject);
    });
    expect(answer.headers['keep-alive']).toBe('timeout=120');
    expect(await new Promise((r) => server.getConnections((_, n) => r(n)))).toBe(1);
    // Long before the 30 s after which `shutdown` would cut whatever is left.
    await shutdown(server);
    expect(await new Promise((r) => server.getConnections((_, n) => r(n)))).toBe(0);
    agent.destroy();
  });
});
