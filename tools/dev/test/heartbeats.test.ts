// The local stack is ready only after the first heartbeat of each worker it started
// (tools/dev/heartbeats.mjs, T12HS07b): against `jobs.workers` of the test database, with rows of this
// file; and the source of tools/dev/stack.mjs, which waits for every worker before it starts the client
// app, the one that whoever starts a stack waits for.
import { readFileSync } from 'node:fs';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { commandEnv, loadDbEnv } from '../../../packages/db/src/env.ts';
import { newId } from '../../../packages/db/src/id.ts';
import { closeConnections, withConn } from '../../../packages/db/src/testing.ts';
import { firstHeartbeats } from '../heartbeats.mjs';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const url = loadDbEnv('dispatch', commandEnv(undefined)).tenantUrls.main as string;
// The workers of other test files share the table: the stack of this file starts in a year they do not
// know, and its rows were last seen long ago, so that nobody takes them for live ones.
const SINCE = Date.UTC(2190, 0, 1);
const stack = [
  { name: 'worker', kind: 'worker', since: SINCE },
  { name: 'staff worker', kind: 'staff', since: SINCE },
];
const ids: string[] = [];
const beat = (kind: string, startedAt: number) =>
  withConn('dispatch', 'tenant', async (c) => {
    const id = newId();
    ids.push(id);
    await c.query(
      `insert into jobs.workers (id, kind, queues, started_at, seen_at)
       values ($1::uuid, $2, '{}', $3::timestamptz, '2000-01-01Z')`,
      [id, kind, new Date(startedAt).toISOString()],
    );
  });
afterEach(async () => {
  await withConn('dispatch', 'tenant', (c) =>
    c.query('delete from jobs.workers where id = any($1::uuid[])', [ids.splice(0)]),
  );
});

describe('the first heartbeats of a stack', () => {
  it('are there once every worker wrote one, not before', async () => {
    let ready = false;
    const waiting = firstHeartbeats(url, stack, { limitMs: 20_000 }).then(() => {
      ready = true;
    });
    await beat('staff', SINCE + 5);
    await new Promise((done) => setTimeout(done, 800));
    expect(ready).toBe(false);
    await beat('worker', SINCE);
    await waiting;
    expect(ready).toBe(true);
  });

  it('that never come end the wait with the name of the worker that is missing', async () => {
    await beat('worker', SINCE + 5);
    await expect(firstHeartbeats(url, stack, { limitMs: 600 })).rejects.toThrow(
      /^no first heartbeat within 0\.6 s from: staff worker$/,
    );
  });

  it('are not those of an earlier stack', async () => {
    await beat('worker', SINCE - 1);
    await beat('staff', SINCE - 1);
    await expect(firstHeartbeats(url, stack, { limitMs: 600 })).rejects.toThrow(
      'from: worker, staff worker',
    );
  });

  it('are waited for while the database does not answer, and its code is told at the end', async () => {
    const nowhere = 'postgres://erp_dispatch:x@127.0.0.1:1/none';
    await expect(firstHeartbeats(nowhere, stack, { limitMs: 600 })).rejects.toThrow(
      'from: worker, staff worker (ECONNREFUSED)',
    );
  });

  it('of no worker are not asked for', async () => {
    await firstHeartbeats('postgres://nobody@127.0.0.1:1/none', []);
  });
});

describe('tools/dev/stack.mjs', () => {
  const source = readFileSync(new URL('../stack.mjs', import.meta.url), 'utf8');

  it('starts each worker so that it is waited for, and the client app only after the wait', () => {
    const files = [...source.matchAll(/'(apps\/[^']*\/(?:worker|main)\.ts)'/g)].map((m) => m[1]);
    const waited = [...source.matchAll(/\bworker\('[^']+', '(\w+)', '([^']+)'/g)];
    expect(waited.map((m) => [m[1], m[2]])).toEqual([
      ['worker', 'apps/worker/src/main.ts'],
      ['staff', 'apps/admin/server/worker.ts'],
    ]);
    expect(files).toEqual(waited.map((m) => m[2]));
    expect(source).toMatch(/const worker = [^\n]+\n\s+workers\.push\(\{ name, kind, since: /);
    const wait = source.indexOf('firstHeartbeats(env.DISPATCH_TENANT_DATABASE_URL, workers)');
    expect(wait).toBeGreaterThan(source.lastIndexOf("worker('"));
    expect(source.search(/start\(\s*'client app'/)).toBeGreaterThan(wait);
  });
});
