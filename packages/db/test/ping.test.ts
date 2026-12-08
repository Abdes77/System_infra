// pingDb: `select 1` on the pooled platform connection of a role, with a limit on the answer.

import type { AddressInfo } from 'node:net';
import { connect, createServer, type Server, type Socket } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { loadDbEnv } from '../src/env.ts';
import { pingDb } from '../src/platform-api.ts';

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

/** Variables for a platform URL (the tenant URL is never used by a ping). */
const envFor = (url: string) => ({ PLATFORM_DATABASE_URL: url, TENANT_DATABASE_URL: url });

/** A TCP relay to the test database whose answers can be held back. */
async function relay(): Promise<{ url: string; hold(on: boolean): void; port: number }> {
  const real = new URL(loadDbEnv('client', process.env).platformUrl);
  const target = { host: real.hostname, port: Number(real.port || 5432) };
  let held = false;
  const pending: { socket: Socket; data: Buffer }[] = [];
  const sockets: Socket[] = [];
  const server: Server = createServer((client) => {
    const upstream = connect(target.port, target.host);
    sockets.push(client, upstream);
    client.on('data', (d) => upstream.write(d));
    upstream.on('data', (d) => {
      if (held) pending.push({ socket: client, data: d });
      else client.write(d);
    });
    for (const s of [client, upstream]) s.on('error', () => {});
    client.on('close', () => upstream.destroy());
    upstream.on('close', () => client.destroy());
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  cleanups.push(() => {
    for (const s of sockets) s.destroy();
    server.close();
  });
  const port = (server.address() as AddressInfo).port;
  real.hostname = '127.0.0.1';
  real.port = String(port);
  return {
    url: real.toString(),
    port,
    hold(on) {
      held = on;
      if (!on) for (const p of pending.splice(0)) p.socket.write(p.data);
    },
  };
}

describe('pingDb', () => {
  it('resolves for the client role and the admin role', async () => {
    await expect(pingDb('client')).resolves.toBeUndefined();
    await expect(pingDb('admin')).resolves.toBeUndefined();
  });

  it('rejects for a platform URL on a closed port', async () => {
    const url = 'postgres://erp_client:nope@127.0.0.1:1/nothing';
    await expect(pingDb('client', envFor(url))).rejects.toThrow();
  });

  it('rejects when the database is slower than the limit, and the pool answers the next ping', async () => {
    const proxy = await relay();
    const env = envFor(proxy.url);
    // A first ping opens the connection through the relay.
    await pingDb('client', env);
    proxy.hold(true);
    const started = Date.now();
    await expect(pingDb('client', env, 300)).rejects.toThrow(/did not answer within 300 ms/);
    expect(Date.now() - started).toBeLessThan(2000);
    proxy.hold(false);
    const next = Date.now();
    await pingDb('client', env);
    expect(Date.now() - next).toBeLessThan(1000);
  });
});
