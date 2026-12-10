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

/** The code of a CancelRequest, the first message of the connection that carries it. */
const CANCEL_REQUEST_CODE = 80877102;

/**
 * A TCP relay to the test database whose answers can be held back. A cancel request travels on
 * a connection of its own; `cancelTaken()` resolves once the server has closed such a
 * connection, which it does after it has signalled the query's backend.
 */
async function relay(): Promise<{
  url: string;
  hold(on: boolean): void;
  cancelTaken(): Promise<void>;
  port: number;
}> {
  const real = new URL(loadDbEnv('client', process.env).platformUrl);
  const target = { host: real.hostname, port: Number(real.port || 5432) };
  let held = false;
  const pending: { socket: Socket; data: Buffer }[] = [];
  const sockets: Socket[] = [];
  let cancelClosed: () => void = () => {};
  const cancelDone = new Promise<void>((r) => {
    cancelClosed = r;
  });
  // Half-open sockets: a client that sends its cancel request and closes its side at once
  // still has the request delivered, and the server closes the connection when it is done.
  const server: Server = createServer({ allowHalfOpen: true }, (client) => {
    const upstream = connect({ port: target.port, host: target.host, allowHalfOpen: true });
    sockets.push(client, upstream);
    let first = true;
    let cancel = false;
    client.on('data', (d) => {
      if (first) {
        first = false;
        cancel = d.length >= 8 && d.readInt32BE(4) === CANCEL_REQUEST_CODE;
      }
      upstream.write(d);
    });
    upstream.on('data', (d) => {
      if (held) pending.push({ socket: client, data: d });
      else client.write(d);
    });
    for (const s of [client, upstream]) s.on('error', () => {});
    client.on('end', () => upstream.end());
    upstream.on('end', () => client.end());
    client.on('close', () => upstream.destroy());
    upstream.on('close', () => {
      client.destroy();
      if (cancel) cancelClosed();
    });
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
    cancelTaken: () => cancelDone,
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
    // The ping cancelled its query; that request reaches the server on a connection of its own,
    // and a late one would cancel whatever the pooled connection runs then. Wait until the server
    // has taken it before the next ping.
    await proxy.cancelTaken();
    proxy.hold(false);
    const next = Date.now();
    await pingDb('client', env);
    expect(Date.now() - next).toBeLessThan(1000);
  });
});
