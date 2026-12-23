// The open tests as a process knows them (TAB1S07): how often they are read, how old an answer says
// it is, what a failed read leaves, and that no tenant hears of another one. The clock and the
// reads are seams here; the last part reads the database.
import { type Actor, getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, tenantDatabases, withConn } from '@erp/db/testing';
import type { OpenTest } from '@erp/experiments';
import { settleReports } from '@erp/jobs';
import { resetReportThrottle } from '@erp/jobs/testing';
import {
  createTenantTest,
  openTenantTests,
  openTest,
  openTestOf,
  openTests,
  readTenantTest,
  startTenantTest,
  type TestRow,
} from '@erp/server/experiments';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { testInput } from '../../../server-admin/test/experiments/stories/input.ts';
import { openSeamForTests } from '../../src/experiments/open.ts';
import {
  changePlatformTest,
  deletePlatformTests,
  platformRow,
  storedPlatformTest,
} from './platform-tests.ts';
import { standIns, useStandInKinds } from './stand-in-kinds.ts';

const T0 = Date.parse('2026-12-23T10:00:00.000Z');
const iso = (after: number) => new Date(T0 + after).toISOString();
const testOf = (scope: 'platform' | 'tenant' = 'platform') =>
  openTestOf(platformRow(), scope) as OpenTest;

/** The clock of the seam. */
let now = T0;
/** The reads that were begun and not answered yet, oldest first. */
interface Asked {
  db?: TenantDb;
  answer(tests: readonly OpenTest[]): void;
  fail(error?: Error): void;
}
let asked: Asked[] = [];
let begun = 0;
const reports: string[] = [];
let undo: () => void;

const asks = (db?: TenantDb) =>
  new Promise<readonly OpenTest[]>((answer, reject) => {
    begun += 1;
    asked.push({
      ...(db ? { db } : {}),
      answer,
      fail: (error = Object.assign(new Error('secret words'), { code: 'ECONNREFUSED' })) =>
        reject(error),
    });
  });
/** The next read that was begun. */
async function nextRead(): Promise<Asked> {
  await vi.waitFor(() => expect(asked.length).toBeGreaterThan(0));
  return asked.shift() as Asked;
}
/** Lets everything that can go on go on. */
const settled = () => new Promise((resolve) => setImmediate(resolve));

beforeEach(() => {
  now = T0;
  asked = [];
  begun = 0;
  reports.length = 0;
  resetReportThrottle();
  vi.stubEnv('SENTRY_DSN', 'https://key@sentry.invalid/1');
  vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
    reports.push(init.body);
    return new Response();
  });
  undo = openSeamForTests({ clock: () => now, platform: () => asks(), tenant: (db) => asks(db) });
});
afterEach(() => {
  undo();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const dbOf = (tenantId = newId()): TenantDb => getTenantDb(tenantId);

describe.each<[string, () => (opts?: { fresh?: boolean }) => ReturnType<typeof openTests>]>([
  ['openTests', () => openTests],
  [
    'openTenantTests',
    () => {
      const db = dbOf();
      return (opts) => openTenantTests(db, opts);
    },
  ],
])('%s', (_name, make) => {
  /** The list is read once, at T0. */
  async function withList(tests: readonly OpenTest[] = [testOf()]) {
    const open = make();
    const first = open();
    (await nextRead()).answer(tests);
    return { open, list: await first };
  }

  it('makes one read for 50 callers at once, and none for 10 seconds', async () => {
    const open = make();
    const callers = Array.from({ length: 50 }, () => open());
    await settled();
    // And for one who comes while it runs.
    now += 5_000;
    callers.push(open());
    const tests = [testOf(), testOf()];
    (await nextRead()).answer(tests);
    const lists = await Promise.all(callers);
    expect(new Set(lists).size).toBe(1);
    expect([...(lists[0] ?? [])]).toEqual(tests);
    // The time the read began, not when it ended.
    expect(lists[0]?.readAt).toBe(iso(0));

    now = T0 + 9_999;
    expect(await open()).toBe(lists[0]);
    expect(begun).toBe(1);
    now = T0 + 10_000;
    const second = open();
    (await nextRead()).answer([]);
    expect(await second).toHaveLength(0);
    expect((await second).readAt).toBe(iso(10_000));
    expect(begun).toBe(2);
  });

  it('reads again when the clock was set back', async () => {
    const { open } = await withList();
    now = T0 - 1;
    const second = open();
    (await nextRead()).answer([]);
    expect((await second).readAt).toBe(iso(-1));
    now = T0 + 5_000;
    expect(await open()).toBe(await second);
  });

  it('answers a frozen list of frozen tests', async () => {
    const { list } = await withList();
    const [test] = list;
    for (const part of [
      list,
      test,
      test?.stages,
      test?.stages[0]?.shares,
      test?.versions[0],
      test?.versions[0]?.content,
      test?.waived,
    ]) {
      expect(part).toBeDefined();
      expect(Object.isFrozen(part)).toBe(true);
    }
    expect(() => Object.assign(list, { readAt: iso(HOUR) })).toThrow(TypeError);
  });

  it('answers the old list with its old time when a read fails, and tries again at the next call', async () => {
    const { open, list } = await withList();
    now = T0 + 11_000;
    for (const _ of [1, 2, 3]) {
      const callers = [open(), open()];
      (await nextRead()).fail();
      for (const answer of await Promise.all(callers)) expect(answer).toBe(list);
      expect(list.readAt).toBe(iso(0));
      now += 1_000;
    }
    expect(begun).toBe(4);
    await settleReports();
    expect(reports).toHaveLength(1);
    expect(reports[0]).toContain('were not read (ECONNREFUSED)');
    expect(reports[0]).not.toContain('secret words');

    const next = open();
    (await nextRead()).answer([]);
    expect((await next).readAt).toBe(iso(14_000));
  });

  it('throws when a read fails without an old list, for every caller, and tries again', async () => {
    const open = make();
    const callers = Promise.allSettled([open(), open()]);
    (await nextRead()).fail();
    for (const result of await callers) {
      expect(result).toMatchObject({ status: 'rejected', reason: { code: 'ECONNREFUSED' } });
    }
    const next = open();
    (await nextRead()).answer([]);
    expect(await next).toHaveLength(0);
  });

  it('fresh reads now, each call for itself, and what it read is kept', async () => {
    const { open, list } = await withList();
    now += 1;
    const one = open({ fresh: true });
    await settled();
    now += 1;
    const two = open({ fresh: true });
    await settled();
    expect(begun).toBe(3);
    // The one that began later ends first; the older one does not replace it.
    const [first, second] = [await nextRead(), await nextRead()];
    second.answer([]);
    expect((await two).readAt).toBe(iso(2));
    first.answer([testOf()]);
    expect((await one).readAt).toBe(iso(1));
    expect(await open()).toBe(await two);
    expect(await open()).not.toBe(list);
    expect(begun).toBe(3);
  });

  it('fresh throws when its read fails, also with an old list, which stays', async () => {
    const { open, list } = await withList();
    const fresh = open({ fresh: true });
    fresh.catch(() => {});
    (await nextRead()).fail();
    await expect(fresh).rejects.toMatchObject({ code: 'ECONNREFUSED' });
    expect(await open()).toBe(list);

    // One who shares the fresh read without asking for it gets the old list.
    now += 10_000;
    const again = open({ fresh: true });
    again.catch(() => {});
    const beside = open();
    (await nextRead()).fail();
    await expect(again).rejects.toMatchObject({ code: 'ECONNREFUSED' });
    expect(await beside).toBe(list);
    expect(asked).toHaveLength(0);
  });

  it('does not wait for a read that has hung for 10 seconds', async () => {
    const open = make();
    const hanging = open();
    const stuck = await nextRead();
    now += 10_000;
    const second = open();
    (await nextRead()).answer([]);
    expect((await second).readAt).toBe(iso(10_000));
    stuck.answer([testOf()]);
    expect((await hanging).readAt).toBe(iso(0));
    expect(await open()).toBe(await second);
  });
});

const HOUR = 3_600_000;

describe('openTest', () => {
  it('answers one test with the time of the list, null when it is not open', async () => {
    const test = testOf();
    const found = openTest(test.id);
    (await nextRead()).answer([testOf(), test]);
    expect(await found).toEqual({ ...test, readAt: iso(0) });
    expect(Object.isFrozen(await found)).toBe(true);
    expect(await openTest(newId())).toBeNull();
    expect(begun).toBe(1);
    const fresh = openTest(test.id, { fresh: true });
    (await nextRead()).answer([]);
    expect(await fresh).toBeNull();
  });
});

describe('two tenants', () => {
  it('never hear of each other’s tests, whichever read ends or fails first', async () => {
    const [x, y] = [dbOf(), dbOf()];
    const [ofX, ofY] = [testOf('tenant'), testOf('tenant')];
    const [listX, listY] = [openTenantTests(x), openTenantTests(y)];
    const reads = [await nextRead(), await nextRead()];
    expect(reads.map((r) => r.db?.tenantId)).toEqual([x.tenantId, y.tenantId]);
    reads[1]?.answer([ofY]);
    reads[0]?.answer([ofX]);
    expect((await listX).map((t) => t.id)).toEqual([ofX.id]);
    expect((await listY).map((t) => t.id)).toEqual([ofY.id]);

    // Another handle of the same tenant shares its list.
    expect(await openTenantTests(dbOf(x.tenantId))).toBe(await listX);
    // A failed read answers this tenant's own old list, and a third tenant nothing.
    now += 10_000;
    const [old, none] = [openTenantTests(y), openTenantTests(dbOf())];
    none.catch(() => {});
    (await nextRead()).fail();
    (await nextRead()).fail();
    expect(await old).toBe(await listY);
    await expect(none).rejects.toMatchObject({ code: 'ECONNREFUSED' });
    // The platform's list is another one again.
    const platform = openTests();
    (await nextRead()).answer([]);
    expect(await platform).toHaveLength(0);
  });

  it('are two of at most 1,000 that are kept', async () => {
    const dbs = Array.from({ length: 1_001 }, () => dbOf());
    const ask = async (db: TenantDb | undefined) => {
      const before = begun;
      const list = openTenantTests(db as TenantDb);
      await settled();
      for (const read of asked.splice(0)) read.answer([]);
      await list;
      return begun - before;
    };
    for (const db of dbs.slice(0, 1_000)) await ask(db);
    expect(await ask(dbs[0])).toBe(0);
    // The one asked for longest ago makes room.
    expect(await ask(dbs[1_000])).toBe(1);
    expect(await ask(dbs[0])).toBe(0);
    expect(await ask(dbs[1])).toBe(1);
  });
});

describe('from the database', () => {
  const tenantIds: string[] = [];
  let undoKinds = () => {};
  afterAll(async () => {
    undoKinds();
    await deletePlatformTests();
    await withConn('migrator', 'platform', (c) =>
      c.query('delete from platform.experiment_index where tenant_id = any($1::uuid[])', [
        tenantIds,
      ]),
    );
    for (const id of tenantIds) await purgeTenant(id);
  });

  it('the platform’s open tests, without their goals', async () => {
    undo();
    const test = await storedPlatformTest({ limitsRev: 3, waived: ['price.floor'] });
    const before = Date.now();
    const list = await openTests({ fresh: true });
    expect(Date.parse(list.readAt)).toBeGreaterThanOrEqual(before);
    expect(list.find((t) => t.id === test.id)).toEqual(test);
    expect(await openTest(test.id)).toEqual({ ...test, readAt: list.readAt });

    await changePlatformTest(test.id, {
      state: 'ended',
      endedAt: new Date().toISOString(),
      outcome: 'stopped',
    });
    expect(await openTest(test.id)).not.toBeNull();
    expect(await openTest(test.id, { fresh: true })).toBeNull();
  });

  it('each tenant’s own open tests, in one database and in another', async () => {
    undo();
    undoKinds = useStandInKinds();
    const actor: Actor = { userId: null, staffId: newId(), requestId: 'open' };
    const open: OpenTest[] = [];
    const dbs: TenantDb[] = [];
    for (const database of ['main', 'main', tenantDatabases().at(-1)?.id]) {
      const { tenantId } = await createTestTenant({ database: database ?? 'main' });
      tenantIds.push(tenantId);
      const db = getTenantDb(tenantId);
      dbs.push(db);
      const [id] = await Promise.all(
        [1, 2].map(async () => {
          const input = testInput(standIns().tenant.key);
          return (await createTenantTest(db, actor, input)).testId;
        }),
      );
      await startTenantTest(db, actor, id as string, { rev: 1 });
      open.push(
        openTestOf((await readTenantTest(db, id as string)) as TestRow, 'tenant') as OpenTest,
      );
    }
    const lists = await Promise.all(dbs.map((db) => openTenantTests(db)));
    expect(lists.map((list) => [...list])).toEqual(open.map((test) => [test]));
  });
});
