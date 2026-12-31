// A question to the registry on a connection that goes silent: it ends after `REGISTRY_LIMIT_MS`, its
// connection is closed, and the platform's pool of four, which such questions had filled, answers again.
import { type AddressInfo, connect, createServer, type Server } from 'node:net';
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Env } from '../../src/env.ts';
import { NoAnswerError } from '../../src/no-answer.ts';
import { pingDb, REGISTRY_LIMIT_MS } from '../../src/platform-api.ts';
import { databaseUrl, listDatabases, resetRegistryCaches } from '../../src/registry.ts';
import { closeConnections } from '../../src/testing.ts';
import { platformUrlFor } from './scratch.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let door: Server;
let env: Env;
/** The connections that said one of the registry's statements, and those of them still open. */
let asked = 0;
let held = 0;

/** A door to the platform's database: a connection that asks the registry gets no answer any more. */
beforeEach(async () => {
  asked = 0;
  held = 0;
  const real = new URL(platformUrlFor('client'));
  door = createServer((from) => {
    const to = connect(Number(real.port || 5432), real.hostname);
    let dead = false;
    for (const socket of [from, to]) socket.on('error', () => {});
    from.on('data', (data) => {
      if (!dead && /platform_api\.(databases_list|database_|dispatch_)/.test(data.toString())) {
        dead = true;
        asked += 1;
        held += 1;
      }
      if (!dead) to.write(data);
    });
    to.on('data', (data) => from.write(data));
    from.on('close', () => {
      if (dead) held -= 1;
      to.destroy();
    });
    to.on('close', () => from.destroy());
  });
  await new Promise<void>((resolve) => door.listen(0, '127.0.0.1', resolve));
  const url = new URL(real);
  url.hostname = '127.0.0.1';
  url.port = String((door.address() as AddressInfo).port);
  env = {
    PLATFORM_DATABASE_URL: url.toString(),
    TENANT_DATABASE_URL: url.toString(),
    DATABASE_SECRET_KEYS: `k1:${Buffer.alloc(32, 7).toString('base64')}`,
  };
  resetRegistryCaches();
});

afterEach(async () => {
  vi.useRealTimers();
  resetRegistryCaches();
  await closeConnections();
  await new Promise<void>((resolve) => door.close(() => resolve()));
});

it('four that are never answered end, and give the pool of the platform back', async () => {
  const turn = () => new Promise((next) => setImmediate(next));
  /** Turns until `done`, moving the clock by `step` each time. */
  const until = async (done: () => boolean, what: string, step = 0): Promise<void> => {
    const end = performance.now() + 4_000;
    while (!done()) {
      if (performance.now() > end) throw new Error(`waited too long: ${what}`);
      await turn();
      if (step > 0) await vi.advanceTimersByTimeAsync(step);
    }
  };
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const said: unknown[] = [];
  const questions = [
    listDatabases({ role: 'client', env }),
    databaseUrl('silent1', 'client', env),
    databaseUrl('silent2', 'client', env),
    databaseUrl('silent3', 'client', env),
  ].map((question) => question.catch((error: unknown) => void said.push(error)));
  await until(() => asked === 4, 'all four hold a connection');
  await vi.advanceTimersByTimeAsync(REGISTRY_LIMIT_MS - 1_000);
  expect(said).toEqual([]);
  expect(held).toBe(4);
  await vi.advanceTimersByTimeAsync(1_000);
  await until(() => said.length === 4, 'all four end');
  await Promise.all(questions);
  for (const error of said) expect(error).toBeInstanceOf(NoAnswerError);
  // The driver closes a connection whose cancel request brings no answer either.
  await until(() => held === 0, 'the silent connections are closed', 100);
  vi.useRealTimers();
  await expect(pingDb('client', env)).resolves.toBeUndefined();
  expect(asked).toBe(4);
});
