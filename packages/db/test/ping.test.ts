// pingDb: `select 1` on the pooled platform connection of a role, with a limit on the answer.

import type { AddressInfo } from 'node:net';
import { connect, createServer, type Server, type Socket } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadDbEnv } from '../src/env.ts';
import { pingDb } from '../src/platform-api.ts';

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  vi.useRealTimers();
  for (const c of cleanups.splice(0).reverse()) await c();
});

/** Variables for a platform URL (the tenant URL is never used by a ping). */
const envFor = (url: string) => ({ PLATFORM_DATABASE_URL: url, TENANT_DATABASE_URL: url });

/** The protocol code of a CancelRequest packet (16 bytes: length, code, pid, secret). */
const CANCEL_REQUEST_CODE = 80877102;

/** A promise with its resolve function, for events the test waits on. */
function signal(): { promise: Promise<void>; fire(): void } {
  let fire = () => {};
  const promise = new Promise<void>((r) => {
    fire = r;
  });
  return { promise, fire };
}

/**
 * A TCP relay to the test database whose answers can be held back. It reports two events the
 * test waits on instead of racing them: an answer was held, and a cancel request reached the
 * server and the server finished with it (the server closes a cancel connection after it has
 * signalled the backend).
 */
async function relay(): Promise<{
  url: string;
  hold(on: boolean): void;
  answerHeld(): Promise<void>;
  cancelServed(): Promise<void>;
}> {
  const real = new URL(loadDbEnv('client', process.env).platformUrl);
  const target = { host: real.hostname, port: Number(real.port || 5432) };
  let held = false;
  let heldAnswer = signal();
  const cancelDone = signal();
  const pending: { socket: Socket; data: Buffer }[] = [];
  const sockets: Socket[] = [];
  // Half-open on both sides: postgres.js sends a cancel with `end()`, and the relay must pass
  // that end on and wait for the server's own end, instead of closing the server side itself.
  const server: Server = createServer({ allowHalfOpen: true }, (client) => {
    const upstream = connect({ port: target.port, host: target.host, allowHalfOpen: true });
    sockets.push(client, upstream);
    let first = true;
    let isCancel = false;
    client.on('data', (d) => {
      if (first) {
        first = false;
        isCancel = d.length === 16 && d.readInt32BE(4) === CANCEL_REQUEST_CODE;
      }
      upstream.write(d);
    });
    upstream.on('data', (d) => {
      if (held) {
        pending.push({ socket: client, data: d });
        heldAnswer.fire();
      } else client.write(d);
    });
    for (const s of [client, upstream]) s.on('error', () => {});
    client.on('end', () => upstream.end());
    upstream.on('end', () => {
      // The server ended the cancel connection itself, which it does only after it has
      // signalled the backend.
      if (isCancel) cancelDone.fire();
      client.end();
    });
    client.on('close', () => upstream.destroy());
    upstream.on('close', () => client.destroy());
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  cleanups.push(() => {
    for (const s of sockets) s.destroy();
    server.close();
  });
  real.hostname = '127.0.0.1';
  real.port = String((server.address() as AddressInfo).port);
  return {
    url: real.toString(),
    hold(on) {
      held = on;
      if (on) heldAnswer = signal();
      else for (const p of pending.splice(0)) p.socket.write(p.data);
    },
    answerHeld: () => heldAnswer.promise,
    cancelServed: () => cancelDone.promise,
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
    // A first ping opens the connection through the relay. It also creates the pool, which keeps
    // the real timers it found then; only the limit of pingDb runs on the fake clock below.
    await pingDb('client', env);
    proxy.hold(true);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let settled = false;
    const slow = pingDb('client', env, 300);
    slow.then(
      () => (settled = true),
      () => (settled = true),
    );
    // The database has answered; the relay holds the answer back, so the ping must wait.
    await proxy.answerHeld();
    await vi.advanceTimersByTimeAsync(299);
    // setImmediate is not faked: waiting for it lets every pending promise step run first.
    await new Promise((r) => setImmediate(r));
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await expect(slow).rejects.toThrow(/did not answer within 300 ms/);
    vi.useRealTimers();
    // pingDb cancelled the query: the cancel request reached the server, which is done with it,
    // so it can no longer cancel the next query on that backend.
    await proxy.cancelServed();
    // The stale answer is released, and the pool answers the next ping within its limit.
    proxy.hold(false);
    await expect(pingDb('client', env)).resolves.toBeUndefined();
  });
});
