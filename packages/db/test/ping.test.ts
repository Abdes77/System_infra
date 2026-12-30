// pingDb: `select 1` on the pooled platform connection of a role, with a limit on the answer.

import type { AddressInfo } from 'node:net';
import { connect, createServer, type Server, type Socket } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { loadDbEnv } from '../src/env.ts';
import { pingDb, platformApi } from '../src/platform-api.ts';

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

/** Variables for a platform URL (the tenant URL is never used by a ping). */
const envFor = (url: string) => ({ PLATFORM_DATABASE_URL: url, TENANT_DATABASE_URL: url });

/** The protocol code of a CancelRequest packet (16 bytes: length, code, pid, secret). */
const CANCEL_REQUEST_CODE = 80877102;

/**
 * A TCP relay to the test database whose answers can be held back. It also counts the simple
 * queries sent on each connection, can hold cancel requests back on their way to the server, and
 * reports when the server has served one (it closes a cancel connection once it has signalled
 * the backend).
 */
async function relay(): Promise<{
  url: string;
  hold(on: boolean): void;
  port: number;
  holdCancels(on: boolean): void;
  queriesOn(conn: number): number;
  lastQueryConn(): number;
  cancelServed(): Promise<void>;
}> {
  const real = new URL(loadDbEnv('client', process.env).platformUrl);
  const target = { host: real.hostname, port: Number(real.port || 5432) };
  let held = false;
  const pending: (() => void)[] = [];
  const sockets: Socket[] = [];
  let cancelsHeld = false;
  const heldCancels: (() => void)[] = [];
  const queries = new Map<number, number>();
  let lastQuery = 0;
  let conns = 0;
  let served = () => {};
  const cancelDone = new Promise<void>((r) => {
    served = r;
  });
  // Half-open sockets: a client that has sent its last bytes still waits for the server to close,
  // as it would without the relay (a cancel request is answered only by the server closing).
  const server: Server = createServer({ allowHalfOpen: true }, (client) => {
    const upstream = connect({ port: target.port, host: target.host, allowHalfOpen: true });
    sockets.push(client, upstream);
    const id = ++conns;
    let first = true;
    let cancelHeld = false;
    let clientEnded = false;
    client.on('data', (d) => {
      if (first && d.length === 16 && d.readInt32BE(4) === CANCEL_REQUEST_CODE) {
        first = false;
        upstream.on('close', () => served());
        if (!cancelsHeld) return upstream.write(d);
        cancelHeld = true;
        heldCancels.push(() => {
          cancelHeld = false;
          upstream.write(d);
          if (clientEnded) upstream.end();
        });
        return;
      }
      first = false;
      if (d[0] === 0x51) {
        queries.set(id, (queries.get(id) ?? 0) + 1);
        lastQuery = id;
      }
      upstream.write(d);
    });
    client.on('end', () => {
      clientEnded = true;
      if (!cancelHeld) upstream.end();
    });
    upstream.on('data', (d) => {
      if (held) pending.push(() => client.write(d));
      else client.write(d);
    });
    upstream.on('end', () => {
      if (held) pending.push(() => client.end());
      else client.end();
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
      if (!on) for (const flush of pending.splice(0)) flush();
    },
    holdCancels(on) {
      cancelsHeld = on;
      if (!on) for (const send of heldCancels.splice(0)) send();
    },
    queriesOn: (conn) => queries.get(conn) ?? 0,
    lastQueryConn: () => lastQuery,
    cancelServed: () => cancelDone,
  };
}

// The assistant asks for this word at every action, on the pool every request uses (TAS8S11r).
describe('assistant_mode', () => {
  it('F-46: a read that takes too long is cancelled and gives its connection back', async () => {
    const proxy = await relay();
    const api = platformApi('client', envFor(proxy.url));
    const word = await api.assistant_mode();
    proxy.hold(true);
    const started = Date.now();
    await expect(api.assistant_mode()).rejects.toThrow(/did not answer within 4000 ms/);
    expect(Date.now() - started).toBeLessThan(6000);
    // The server was asked to stop, so the connection can be used again.
    await proxy.cancelServed();
    proxy.hold(false);
    const slow = proxy.lastQueryConn();
    await expect(api.assistant_mode()).resolves.toBe(word);
    expect(proxy.lastQueryConn()).toBe(slow);
  }, 20_000);
});

// Every request of the personal layer asks for the switch, on the pool every request uses (TUP5S03).
describe('personal_switch', () => {
  it('a read that takes longer than 4 s is cancelled and gives its connection back', async () => {
    const proxy = await relay();
    const api = platformApi('client', envFor(proxy.url));
    const value = await api.personal_switch();
    proxy.hold(true);
    const started = Date.now();
    await expect(api.personal_switch()).rejects.toThrow(/did not answer within 4000 ms/);
    expect(Date.now() - started).toBeLessThan(6000);
    // The server was asked to stop, so the connection can be used again.
    await proxy.cancelServed();
    proxy.hold(false);
    const slow = proxy.lastQueryConn();
    await expect(api.personal_switch()).resolves.toEqual(value);
    expect(proxy.lastQueryConn()).toBe(slow);
  }, 20_000);
});

// The touch after a write shares the reader of the two others, with a limit of its own (part 30, 3.4).
// That a call the server is working on is cancelled is held by registry/touch.test.ts.
describe('database_touch', () => {
  it('a call that takes longer than 5 s, not the 4 s of personal_switch, is given up and the next one answers', async () => {
    const proxy = await relay();
    const api = platformApi('client', envFor(proxy.url));
    await expect(api.database_touch('no such database')).resolves.toBeUndefined();
    proxy.hold(true);
    await expect(api.database_touch('no such database')).rejects.toThrow(
      /did not answer within 5000 ms/,
    );
    proxy.hold(false);
    await expect(api.database_touch('no such database')).resolves.toBeUndefined();
  }, 20_000);
});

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
    // pingDb cancelled the query: the cancel request reached the server, which is done with it,
    // so it can no longer cancel the next query on that backend.
    await proxy.cancelServed();
    // The stale answer is released, and the pool answers the next ping within its limit.
    proxy.hold(false);
    const next = Date.now();
    await expect(pingDb('client', env)).resolves.toBeUndefined();
    expect(Date.now() - next).toBeLessThan(1000);
  });

  it('rejects when no connection is ready within the limit, and the pool answers the next ping', async () => {
    const proxy = await relay();
    const env = envFor(proxy.url);
    // The server's answers are held from the start: the ping's connection never gets ready, so
    // the ping is still waiting for its connection when the limit passes.
    proxy.hold(true);
    const started = Date.now();
    await expect(pingDb('client', env, 300)).rejects.toThrow(/did not answer within 300 ms/);
    expect(Date.now() - started).toBeLessThan(2000);
    proxy.hold(false);
    const next = Date.now();
    await expect(pingDb('client', env)).resolves.toBeUndefined();
    expect(Date.now() - next).toBeLessThan(1000);
  });

  it('keeps a timed-out ping off its connection until the server has served the cancel', async () => {
    const proxy = await relay();
    const env = envFor(proxy.url);
    await pingDb('client', env);
    proxy.hold(true);
    // The cancel request reaches the server only when the test lets it: the late cancel.
    proxy.holdCancels(true);
    await expect(pingDb('client', env, 300)).rejects.toThrow(/did not answer within 300 ms/);
    const slow = proxy.lastQueryConn();
    const sent = proxy.queriesOn(slow);
    proxy.hold(false);
    // The pool answers the next ping while the cancel is still on its way, and it does not send
    // it on the backend that cancel is meant for.
    await expect(pingDb('client', env)).resolves.toBeUndefined();
    expect(proxy.lastQueryConn()).not.toBe(slow);
    expect(proxy.queriesOn(slow)).toBe(sent);
    proxy.holdCancels(false);
    await proxy.cancelServed();
    // Once the cancel is served, the connection is back in the pool and the pings answer.
    await expect(pingDb('client', env)).resolves.toBeUndefined();
  });
});
