// `reportTouch` (TAB3S05): what a refused act does to a test of the platform and to one of a tenant,
// what two reports at once leave, and what stands when the platform or the process goes away between
// the tenant's commit and the count. `dropMove` against the SQL of migration 4323 on 200 tests.
import { getTenantDb, type SqlRunner, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, tenantDatabases, withConn } from '@erp/db/testing';
import type { OpenTest, VersionKey } from '@erp/experiments';
import {
  columnsOf,
  dropMove,
  forgetOpenTests,
  openTenantTests,
  openTestOf,
  openTests,
  readTenantTest,
  reportTouch,
  stopTenantTest,
  TEST_COLUMNS,
  type TestRow,
  type Touch,
  testRowOf,
} from '@erp/server/experiments';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { deleteTenant } from '../../../server-admin/src/procedures/delete.ts';
import { openSeamForTests } from '../../src/experiments/open.ts';
import { dbFaults } from './faulty-db.ts';
import { asTenantOwner, deleteIndexRows, indexOf, plantTest } from './planted-tests.ts';
import { deletePlatformTests, platformRow, storedPlatformTest } from './platform-tests.ts';
import { forgetPricedKinds, priced, pricedKind, touchesOf } from './priced-kinds.ts';

vi.mock('@erp/db', async (importOriginal) => {
  const { faultyDb } = await import('./faulty-db.ts');
  return faultyDb(await importOriginal<typeof import('@erp/db')>());
});

const NIL = '00000000-0000-0000-0000-000000000000';
const SYSTEM = { userId: null, staffId: null, requestId: 'touch' };
const HOUR = 3_600_000;
const tenants: TestTenant[] = [];
async function newTenant(database?: string): Promise<TestTenant> {
  const made = await createTestTenant(database === undefined ? {} : { database });
  tenants.push(made);
  return made;
}
let t: TestTenant;

beforeAll(async () => {
  t = await newTenant(tenantDatabases().at(-1)?.id);
});
afterEach(() => {
  Object.assign(dbFaults, { killing: false, indexPut: null, touch: null });
});
afterAll(async () => {
  const ids = tenants.map(({ tenantId }) => tenantId);
  await deletePlatformTests();
  await forgetPricedKinds();
  await deleteIndexRows(ids);
  for (const id of ids) await purgeTenant(id);
});

type Refusal = Touch['answer'];
const refusal = (kind: Refusal['kind'] = 'never', code = 'price_floor'): Refusal => ({
  ok: false,
  code,
  kind,
});

interface Event extends Record<string, unknown> {
  event: string;
  origin: string;
  staff_id: string | null;
  detail: Record<string, unknown>;
}
interface Home {
  scope: 'platform' | 'tenant';
  /** Whom a touch is counted for. */
  owner(): string | null;
  where(): Parameters<typeof reportTouch>[0];
  plant(over: Partial<TestRow>): Promise<string>;
  read(id: string): Promise<TestRow>;
  events(id: string): Promise<Event[]>;
  /** What this process knows; `fresh`: it reads now, so that it knows the test. */
  open(fresh?: boolean): Promise<readonly OpenTest[]>;
}
const platformHome: Home = {
  scope: 'platform',
  owner: () => null,
  where: () => ({ scope: 'platform' }),
  plant: async (over) => {
    const id = newId();
    await storedPlatformTest({ id, ...over });
    return id;
  },
  read: async (id) => {
    const [row] = await withConn('migrator', 'platform', (c) =>
      c.query(`select ${TEST_COLUMNS} from platform.experiments where id = $1::uuid`, [id]),
    );
    return testRowOf(row as Record<string, unknown>);
  },
  events: (id) =>
    withConn('migrator', 'platform', (c) =>
      c.query<Event>('select * from platform.experiment_events where test_id = $1::uuid', [id]),
    ),
  open: (fresh = false) => openTests({ fresh }),
};
const db = () => getTenantDb(t.tenantId);
const tenantHome: Home = {
  scope: 'tenant',
  owner: () => t.tenantId,
  where: () => ({ scope: 'tenant', db: db() }),
  plant: (over) => plantTest(t, over),
  read: async (id) => (await readTenantTest(db(), id)) as TestRow,
  events: (id) =>
    asTenantOwner<Event>(
      t,
      `select * from tenant.experiment_events
        where tenant_id = $1::uuid and test_id = $2::uuid and event <> 'created'`,
      [t.tenantId, id],
    ),
  open: (fresh = false) => openTenantTests(db(), { fresh }),
};

/** An open test of three versions of a kind of its own, as a process knows it. */
async function planted(home: Home, over: Partial<TestRow> = {}) {
  const kind = pricedKind(home.scope);
  const id = await home.plant({
    kind,
    versions: priced({}, {}, {}),
    stages: [
      {
        no: 1,
        from: new Date(Date.now() - HOUR).toISOString(),
        shares: { a: 5_000, b: 3_000, c: 2_000 },
      },
    ],
    ...over,
  });
  const row = await home.read(id);
  return { kind, id, row, test: openTestOf(row, home.scope) };
}
const report = (
  home: Home,
  { kind, test }: { kind: string; test: OpenTest | null },
  key: VersionKey = 'b',
  answer = refusal(),
  now = new Date(),
) => reportTouch(home.where(), { kind, test, key, answer }, now);
const out = { droppedAt: new Date().toISOString(), dropCode: 'shares' };

describe.each([
  ['platform', platformHome],
  ['tenant', tenantHome],
] as const)('reportTouch, %s', (_name, home) => {
  it.each<[string, Partial<TestRow>]>([
    ['runs', {}],
    ['waits', { state: 'waits', winner: 'b' }],
  ])('a `never` limit drops the version of a test that %s', async (_what, over) => {
    const { kind, id, row, test } = await planted(home, over);
    // This process knows the test, and nothing of the drop.
    const known = async (fresh?: boolean) => (await home.open(fresh)).find((one) => one.id === id);
    expect((await known(true))?.versions[1]?.droppedAt).toBeNull();
    expect(await report(home, { kind, test })).toBe('dropped');

    const after = await home.read(id);
    const { updatedAt } = after;
    expect(after).toEqual({
      ...row,
      versions: row.versions.map((v) =>
        v.key === 'b' ? { ...v, droppedAt: updatedAt, dropCode: 'price_floor' } : v,
      ),
      stages: [...row.stages, { no: 2, from: updatedAt, shares: { a: 8_000, b: 0, c: 2_000 } }],
      rev: 3,
      updatedAt,
    });
    expect(await home.events(id)).toMatchObject([
      {
        event: 'dropped',
        origin: 'watch',
        staff_id: null,
        detail: { rev: 3, stage: 2, version: 'b', code: 'price_floor' },
      },
    ]);
    expect(await touchesOf(kind)).toEqual([
      { testId: id, tenantId: home.owner(), version: 'b', code: 'price_floor', n: 1 },
    ]);
    expect((await known())?.versions[1]?.dropCode).toBe('price_floor');
  });

  it('nobody who asks after it hears an older list, also when callers waited behind a read', async () => {
    const { kind, id, test } = await planted(home);
    /** Each read holds back what the rows said when it began. */
    const ends: (() => void)[] = [];
    const read = async () => {
      const row = await home.read(id);
      await new Promise<void>((resolve) => ends.push(resolve));
      return [openTestOf(row, home.scope) as OpenTest];
    };
    const undo = openSeamForTests({ platform: read, tenant: read });
    const begun = (n: number) => vi.waitFor(() => expect(ends).toHaveLength(n));
    const code = async (list: Promise<readonly OpenTest[]>) =>
      (await list)[0]?.versions[1]?.dropCode ?? null;
    try {
      const running = code(home.open());
      await begun(1);
      const waiting = code(home.open(true));
      expect(await report(home, { kind, test })).toBe('dropped');
      // All three share a read: it begins after the call of the one with `fresh`.
      const after = [home.open(true), home.open(), home.open()].map(code);
      await begun(2);
      // The one from before the touch ends first, and those who waited behind it read anew.
      ends[0]?.();
      expect(await running).toBeNull();
      await begun(3);
      ends[2]?.();
      expect(await waiting).toBe('price_floor');
      ends[1]?.();
      expect(await Promise.all(after)).toEqual(['price_floor', 'price_floor', 'price_floor']);
      expect(await code(home.open())).toBe('price_floor');
      expect(ends).toHaveLength(3);
    } finally {
      undo();
    }
  });

  it('a `never` limit wants the return of a winner that is watched, once', async () => {
    const { kind, id, row, test } = await planted(home, {
      state: 'watching',
      winner: 'b',
    });
    await home.open(true);
    expect(await report(home, { kind, test })).toBe('return_wanted');
    const after = await home.read(id);
    const { updatedAt } = after;
    expect(after).toEqual({ ...row, returnWanted: 'price_floor', rev: 3, updatedAt });
    const seen = (await home.open()).find((one) => one.id === id);
    expect(seen?.returnWanted).toBe('price_floor');
    // Another code later, by a process that knows and by one that does not: the first code stays.
    for (const one of [test, seen ?? null]) {
      const again = report(home, { kind, test: one }, 'b', refusal('never', 'reviewed'));
      expect(await again).toBe('return_wanted');
    }
    expect(await home.read(id)).toEqual(after);
    expect(await home.events(id)).toMatchObject([
      {
        event: 'return_wanted',
        origin: 'watch',
        detail: { rev: 3, version: 'b', code: 'price_floor' },
      },
    ]);
    expect((await touchesOf(kind)).map(({ code, n }) => [code, n])).toEqual([
      ['price_floor', 1],
      ['reviewed', 2],
    ]);
  });

  it.each<[string, Partial<TestRow>, VersionKey, Refusal['kind']]>([
    ['a limit that is counted', {}, 'b', 'most'],
    ['a fact that is missing', {}, 'b', 'fact_missing'],
    ['a value that is missing', {}, 'b', 'limit_missing'],
    ['the version in use', {}, 'a', 'never'],
    ['another version while a winner is watched', { state: 'watching', winner: 'b' }, 'c', 'never'],
    ['a kind that watches itself', { watchedBy: 'kind' }, 'b', 'never'],
    ['a version the test does not have', {}, 'd', 'never'],
    [
      'a version that is out',
      { versions: priced({}, {}, {}).map((v) => (v.key === 'b' ? { ...v, ...out } : v)) },
      'b',
      'never',
    ],
  ])('%s: counted, and nothing else', async (_what, over, key, kind) => {
    const one = await planted(home, over);
    expect(await report(home, one, key, refusal(kind))).toBe('counted');
    expect(await report(home, one, key, refusal(kind))).toBe('counted');
    expect(await home.read(one.id)).toEqual(one.row);
    expect(await home.events(one.id)).toEqual([]);
    expect(await touchesOf(one.kind)).toEqual([
      { testId: one.id, tenantId: home.owner(), version: key, code: 'price_floor', n: 2 },
    ]);
  });

  it('two reports at once: one drop, one stage, two counts', async () => {
    const one = await planted(home);
    const both = await Promise.all([report(home, one), report(home, one)]);
    expect(both.sort()).toEqual(['counted', 'dropped']);
    const { rev, stages } = await home.read(one.id);
    expect([rev, stages.length]).toEqual([3, 2]);
    expect(await home.events(one.id)).toHaveLength(1);
    expect(await touchesOf(one.kind)).toMatchObject([{ version: 'b', n: 2 }]);
  });

  it('without an open test: counted for its owner', async () => {
    const kind = pricedKind(home.scope);
    expect(await report(home, { kind, test: null }, 'a', refusal('most'))).toBe('counted');
    expect(await report(home, { kind, test: null }, 'a')).toBe('counted');
    expect(await touchesOf(kind)).toEqual([
      {
        testId: home.owner() ?? NIL,
        tenantId: home.owner(),
        version: 'a',
        code: 'price_floor',
        n: 2,
      },
    ]);
  });

  it('a test of the other home is refused before anything is written', async () => {
    const one = await planted(home);
    const other = home === platformHome ? tenantHome : platformHome;
    await expect(report(other, one)).rejects.toThrow(TypeError);
    expect(await home.read(one.id)).toEqual(one.row);
    expect(await touchesOf(one.kind)).toEqual([]);
  });

  it('a platform that is away is heard, and what this process knew is forgotten all the same', async () => {
    const one = await planted(home);
    await home.open(true);
    dbFaults.touch = async () => {
      throw new Error('the platform is away');
    };
    await expect(report(home, one)).rejects.toThrow('the platform is away');
    expect(await touchesOf(one.kind)).toEqual([]);
    const isOut = home === tenantHome;
    const known = (await home.open()).find((test) => test.id === one.id);
    expect(known?.versions[1]?.droppedAt !== null).toBe(isOut);
    expect((await home.read(one.id)).rev).toBe(isOut ? 3 : 2);
  });
});

describe('a touch of a tenant', () => {
  it('of a test that ended in between is only counted', async () => {
    const one = await planted(tenantHome);
    await stopTenantTest(db(), SYSTEM, one.id, { outcome: 'stopped', code: 'by_hand' });
    expect(await report(tenantHome, one)).toBe('counted');
    expect(await tenantHome.read(one.id)).toMatchObject({ state: 'ended', rev: 3 });
    expect(await touchesOf(one.kind)).toMatchObject([{ n: 1 }]);
  });

  it('beside a stop: one order or the other, and both are counted', async () => {
    for (let round = 0; round < 6; round += 1) {
      const one = await planted(tenantHome);
      const [effect] = await Promise.all([
        report(tenantHome, one),
        stopTenantTest(db(), SYSTEM, one.id, { outcome: 'stopped', code: 'by_hand' }),
      ]);
      const { state, rev, versions } = await tenantHome.read(one.id);
      expect(state).toBe('ended');
      const isOut = versions[1]?.droppedAt !== null;
      expect(effect).toBe(isOut ? 'dropped' : 'counted');
      expect(rev).toBe(isOut ? 4 : 3);
      expect(await touchesOf(one.kind)).toMatchObject([{ n: 1 }]);
    }
  });

  it('whose process is killed after the commit: the drop and its index row stand, the next report counts', async () => {
    const one = await planted(tenantHome);
    let reached = () => {};
    const counting = new Promise<void>((resolve) => {
      reached = resolve;
    });
    dbFaults.touch = () => {
      reached();
      return new Promise(() => {});
    };
    void report(tenantHome, one);
    await counting;
    dbFaults.touch = null;
    expect((await tenantHome.read(one.id)).versions[1]?.dropCode).toBe('price_floor');
    expect((await indexOf(t.tenantId))[one.id]).toMatchObject({ state: 'running', rev: 3 });
    expect(await touchesOf(one.kind)).toEqual([]);
    expect(await report(tenantHome, one)).toBe('counted');
    expect(await touchesOf(one.kind)).toMatchObject([{ n: 1 }]);
    expect(await tenantHome.events(one.id)).toHaveLength(1);
  });

  it('whose process is killed inside the change leaves nothing', async () => {
    const one = await planted(tenantHome);
    dbFaults.killing = true;
    await expect(report(tenantHome, one)).rejects.toThrow('the process died');
    dbFaults.killing = false;
    expect(await tenantHome.read(one.id)).toEqual(one.row);
    expect(await tenantHome.events(one.id)).toEqual([]);
    expect(await touchesOf(one.kind)).toEqual([]);
  });

  it('leaves codes and ids only: no name, subject or content, and to the platform the count', async () => {
    const mine = await newTenant();
    const own = getTenantDb(mine.tenantId);
    const kind = pricedKind('tenant');
    const words = { subject: 'secret-subject', name: 'secret name' };
    const id = await plantTest(mine, {
      ...words,
      kind,
      versions: priced({}, {}).map((v) => ({ ...v, ref: `secret-${v.ref}`, content: 'secret' })),
    });
    const test = openTestOf((await readTenantTest(own, id)) as TestRow, 'tenant');
    const touch = { kind, test, key: 'b', answer: refusal() } as const;
    await reportTouch({ scope: 'tenant', db: own }, touch, new Date());
    const rows = (table: string) =>
      asTenantOwner(mine, `select * from tenant.${table} where tenant_id = $1::uuid`, [
        mine.tenantId,
      ]);
    const audits = [...(await rows('audit_log')), ...(await rows('audit_log_v2'))];
    const outbox = [...(await rows('outbox')), ...(await rows('outbox_v2'))];
    expect(audits).toMatchObject([
      {
        action: 'experiments.touch',
        actor_user_id: null,
        actor_staff_id: null,
        object_id: id,
        detail: { rev: 3, stage: 2, version: 'b', code: 'price_floor', state: 'running' },
      },
    ]);
    expect(outbox).toMatchObject([
      { topic: 'experiments.touch', payload: { testId: id, state: 'running', rev: 3 } },
    ]);
    const counted = await withConn('migrator', 'platform', (c) =>
      c.query('select * from platform.experiment_touches where kind = $1', [kind]),
    );
    expect(counted).toHaveLength(1);
    const events = await rows('experiment_events');
    expect(JSON.stringify([audits, outbox, counted, events])).not.toContain('secret');
  });

  it('goes with the tenant: with a test and without one', async () => {
    const mine = await newTenant();
    const own = getTenantDb(mine.tenantId);
    const kind = pricedKind('tenant');
    const id = await plantTest(mine, { kind, versions: priced({}, {}) });
    const test = openTestOf((await readTenantTest(own, id)) as TestRow, 'tenant');
    for (const one of [test, null]) {
      await reportTouch(
        { scope: 'tenant', db: own },
        { kind, test: one, key: 'b', answer: refusal() },
        new Date(),
      );
    }
    const counted = await touchesOf(kind);
    expect(counted.map(({ tenantId }) => tenantId)).toEqual([mine.tenantId, mine.tenantId]);
    await deleteTenant(mine.tenantId);
    expect(await touchesOf(kind)).toEqual([]);
  });
});

describe('forgetOpenTests', () => {
  it('a read that began before does not bring the old list back, and other lists stay', async () => {
    const [mine, theirs] = [getTenantDb(newId()), getTenantDb(newId())];
    const list = (tenantId: string) => [
      openTestOf(platformRow({ subject: tenantId }), 'tenant') as OpenTest,
    ];
    const answers: ((tests: readonly OpenTest[]) => void)[] = [];
    const undo = openSeamForTests({
      platform: async () => [],
      tenant: () => new Promise((resolve) => answers.push(resolve)),
    });
    const begun = (n: number) => vi.waitFor(() => expect(answers).toHaveLength(n));
    try {
      const other = openTenantTests(theirs);
      await begun(1);
      answers[0]?.(list('theirs'));
      await other;
      const old = openTenantTests(mine);
      await begun(2);
      forgetOpenTests(mine.tenantId.toUpperCase());
      const now = openTenantTests(mine);
      await begun(3);
      answers[2]?.(list('new'));
      expect((await now)[0]?.subject).toBe('new');
      answers[1]?.(list('old'));
      await old;
      expect((await openTenantTests(mine))[0]?.subject).toBe('new');
      const platform = await openTests();
      forgetOpenTests();
      expect(await openTests()).not.toBe(platform);
      expect(await openTenantTests(theirs)).toBe(await other);
      expect(answers).toHaveLength(3);
    } finally {
      undo();
    }
  });
});

describe('dropMove and the SQL of 4323', () => {
  /** Numbers from 0 to 1 that are the same in every run (mulberry32). */
  function numbers(seed: number): () => number {
    let a = seed;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let x = Math.imul(a ^ (a >>> 15), 1 | a);
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
      return ((x ^ (x >>> 14)) >>> 0) / 4_294_967_296;
    };
  }

  /** An open test with 2 to 4 versions and 1 to 5 stages, and a challenger that is not out. */
  function generated(next: () => number): { row: TestRow; version: VersionKey } {
    const upTo = (n: number) => Math.floor(next() * n);
    const count = 2 + upTo(3);
    const drop = 1 + upTo(count - 1);
    const versions = priced(...Array.from({ length: count }, (_, i) => ({ price: i }))).map(
      (v, i) => (i > 0 && i !== drop && next() < 0.3 ? { ...v, ...out } : v),
    );
    // The newest stage may begin after the clock of the database.
    const last = Date.now() + (next() < 0.2 ? HOUR : -HOUR);
    const length = 1 + upTo(5);
    const stages = Array.from({ length }, (_, i) => {
      const shares: Partial<Record<VersionKey, number>> = {};
      let rest = 10_000;
      for (const v of versions.slice(1)) {
        const share = v.droppedAt === null ? upTo(rest + 1) : 0;
        rest -= share;
        // A version without a share may be missing.
        if (share > 0 || next() < 0.5) shares[v.key] = share;
      }
      const from = new Date(last - (length - 1 - i) * HOUR + upTo(1_000)).toISOString();
      return { no: i + 1, from, shares: { a: rest, ...shares } };
    });
    const state = next() < 0.5 ? 'running' : 'waits';
    const row = platformRow({ versions, stages, state, rev: 1 + upTo(20) });
    return { row, version: versions[drop]?.key as VersionKey };
  }

  async function dropInSql(c: SqlRunner, row: TestRow, version: VersionKey) {
    const { names, marks, params } = columnsOf(row);
    await c.query(
      `insert into platform.experiments (${names.join(', ')}) values (${marks.join(', ')})`,
      params,
    );
    const [answer] = await c.query(
      `select platform_api.experiment_touch($1::text, $2::uuid, $3::text, 'floor', true, null) as effect`,
      [row.kind, row.id, version],
    );
    expect(answer?.effect).toBe('dropped');
    const [after] = await c.query(
      `select ${TEST_COLUMNS} from platform.experiments where id = $1::uuid`,
      [row.id],
    );
    const [event] = await c.query(
      'select event, detail, origin, staff_id, at from platform.experiment_events where test_id = $1::uuid',
      [row.id],
    );
    return { after: testRowOf(after as Record<string, unknown>), event };
  }

  it('leave the same row and the same event, on 200 tests', async () => {
    const next = numbers(4_323);
    let ahead = 0;
    await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        for (let i = 0; i < 200; i += 1) {
          const { row, version } = generated(next);
          const { after, event } = await dropInSql(c, row, version);
          const from = row.stages.at(-1)?.from ?? '';
          const isAhead = Date.parse(from) > Date.now();
          if (isAhead) ahead += 1;
          // The clock of the database, unless the newest stage is ahead of it.
          const now = isAhead ? new Date() : new Date(after.updatedAt);
          const move = dropMove(row, { version, code: 'floor' }, now, row.rev);
          expect({ ...row, ...move.set }, JSON.stringify(row)).toEqual(after);
          expect({
            event: move.event.event,
            detail: move.event.detail,
            origin: move.event.origin,
            staff_id: move.event.staffId,
            at: new Date(move.event.at),
          }).toEqual(event);
        }
      } finally {
        await c.query('rollback');
      }
    });
    expect(ahead).toBeGreaterThan(10);
  });

  it('refuses what is no challenger that runs, and a caller who saw another rev', () => {
    const now = new Date();
    const row = platformRow({ versions: priced({}, {}) });
    const codeOf = (of: TestRow, version: VersionKey = 'b', seen?: number) => {
      try {
        dropMove(of, { version, code: 'floor' }, now, seen);
      } catch (error) {
        return (error as { code: string }).code;
      }
      return 'dropped';
    };
    expect(codeOf(row, 'b', row.rev)).toBe('dropped');
    expect(codeOf(row, 'b', row.rev + 1)).toBe('changed_since');
    expect(codeOf({ ...row, state: 'ended' }, 'b', row.rev + 1)).toBe('wrong_state');
    expect([codeOf(row, 'a'), codeOf(row, 'd')]).toEqual(['invalid', 'invalid']);
    const [a, b] = row.versions;
    expect(codeOf({ ...row, versions: [a, { ...b, ...out }] as TestRow['versions'] })).toBe(
      'version_dropped',
    );
  });
});
