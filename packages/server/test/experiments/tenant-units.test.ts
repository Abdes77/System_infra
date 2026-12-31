// Who got which version of a tenant's own test (TAB1S07): what `noteTenantUnits` takes, what it
// leaves out, what it answers, and that it never spoils the change of its caller. `pnpm test:split`
// runs it with the platform, the tenants `a` and `b`, and the tenant `far` in three databases.
import {
  type Actor,
  commitChange,
  getTenantDb,
  type TenantDb,
  type TenantWriteTx,
  type TestTenant,
} from '@erp/db';
import { newId } from '@erp/db/id';
import {
  closeConnections,
  createTestTenant,
  poolProbe,
  purgeTenant,
  tenantDatabases,
  withConn,
} from '@erp/db/testing';
import type { TestInput, VersionKey } from '@erp/experiments';
import {
  columnsOf,
  createTenantTest,
  noteTenantUnits,
  setTenantShares,
  startTenantTest,
  type TestRow,
} from '@erp/server/experiments';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { goal, testInput } from '../../../server-admin/test/experiments/stories/input.ts';
import { standIns, useStandInKinds } from './stand-in-kinds.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const HOUR = 3_600_000;
const STAFF: Actor = { userId: null, staffId: newId(), requestId: 'tenant-units' };
const started = new Date(Date.now() - 2 * HOUR);
const iso = (ms: number) => new Date(ms).toISOString();
const seen = iso(started.getTime() + HOUR);

type Rows = Parameters<typeof noteTenantUnits>[2];
interface Tenant extends TestTenant {
  db: TenantDb;
}
const tenants: Tenant[] = [];
async function newTenant(database = 'main'): Promise<Tenant> {
  const t = await createTestTenant({ database });
  const tenant = { ...t, db: getTenantDb(t.tenantId) };
  tenants.push(tenant);
  return tenant;
}
let a: Tenant;
let b: Tenant;
let far: Tenant;
let undoKinds: () => void;
beforeAll(async () => {
  undoKinds = useStandInKinds();
  a = await newTenant();
  b = await newTenant();
  far = await newTenant(tenantDatabases().at(-1)?.id);
});
afterAll(async () => {
  undoKinds();
  const ids = tenants.map((t) => t.tenantId);
  await withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.experiment_index where tenant_id = any($1::uuid[])', [ids]),
  );
  for (const id of ids) await purgeTenant(id);
});

/** A test that began two hours ago: 9,000 and 1,000 parts. */
async function running(t: Tenant, over: Partial<TestInput> = {}): Promise<string> {
  const { testId } = await createTenantTest(
    t.db,
    STAFF,
    testInput(standIns().tenant.key, { ...over }),
  );
  await startTenantTest(t.db, STAFF, testId, { rev: 1, now: started });
  return testId;
}

/** Runs one statement as the owner of the tenant's tables, for this tenant. */
const asOwner = (t: Tenant, text: string, params: unknown[]) =>
  withConn('migrator', t.target, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    const rows = await c.query(text, params);
    await c.query('commit');
    return rows;
  });
const unitsOf = (t: Tenant, id: string) =>
  asOwner(
    t,
    `select * from tenant.experiment_units
      where tenant_id = $1::uuid and test_id = $2::uuid order by unit`,
    [t.tenantId, id],
  );
async function change(t: Tenant, id: string, over: Partial<TestRow>): Promise<void> {
  const { names, marks, params } = columnsOf(over, 2);
  await asOwner(
    t,
    `update tenant.experiments set ${names.map((name, i) => `${name} = ${marks[i]}`).join(', ')}
      where tenant_id = $1::uuid and id = $2::uuid`,
    [t.tenantId, id, ...params],
  );
}

/** A change of the caller's own, in which `apply` runs. */
const inChange = <T>(t: Tenant, apply: (tx: TenantWriteTx) => Promise<T>): Promise<T> =>
  commitChange(t.db, {
    actor: STAFF,
    action: 'experiments.test_note',
    object: { kind: 'experiment', id: t.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply,
    audit: () => ({}),
    events: () => [{ topic: 'experiments.test_note', payload: {} }],
  });
const note = (t: Tenant, id: string, rows: Rows) =>
  inChange(t, (tx) => noteTenantUnits(tx, id, rows));

const visitor = () => `visitor:${newId()}`;
const row = (version: VersionKey = 'a', over: Partial<Rows[number]> = {}): Rows[number] => ({
  unit: visitor(),
  version,
  stage: 1,
  seenAt: seen,
  ...over,
});
/** What a call is refused with, caught inside the change, which then still commits. */
async function refusedInChange(t: Tenant, id: string, rows: Rows): Promise<unknown> {
  const { error, still } = await inChange(t, async (tx) => {
    const [result] = await Promise.allSettled([noteTenantUnits(tx, id, rows)]);
    const [alive] = await tx.query('select 1 as still');
    return { error: result.status === 'rejected' ? result.reason : null, still: alive?.still };
  });
  expect(still, 'the change goes on').toBe(1);
  return error;
}

describe('noteTenantUnits', () => {
  it('takes 500 rows and refuses 501', async () => {
    const id = await running(a);
    const rows = Array.from({ length: 501 }, (_, i) => row(i % 10 === 0 ? 'b' : 'a'));
    expect(await refusedInChange(a, id, rows)).toMatchObject({
      name: 'ExperimentError',
      code: 'too_many',
    });
    expect(await unitsOf(a, id)).toEqual([]);

    const taken = rows.slice(0, 500);
    const stored = taken.map(({ unit, version }) => ({
      unit,
      version,
      stage: 1,
      share: version === 'a' ? 9000 : 1000,
    }));
    expect(await note(a, id, taken)).toEqual({ added: 500, stored });
    const was = await unitsOf(a, id);
    expect(was).toHaveLength(500);
    // Handed in again, a repeated row changes nothing.
    expect(await note(a, id, taken)).toEqual({ added: 0, stored });
    expect(await unitsOf(a, id)).toEqual(was);
  });

  it('answers the stored version of a unit that had another one', async () => {
    const id = await running(a);
    const [had, fresh] = [visitor(), visitor()];
    await note(a, id, [row('b', { unit: had })]);
    await setTenantShares(a.db, STAFF, id, { a: 5000, b: 5000 });
    expect(
      await note(a, id, [
        row('a', { unit: had, stage: 2 }),
        row('a', { unit: fresh, stage: 2 }),
        // Twice in one call: the first row counts.
        row('b', { unit: fresh, stage: 2 }),
      ]),
    ).toEqual({
      added: 1,
      stored: [
        { unit: had, version: 'b', stage: 1, share: 1000 },
        { unit: fresh, version: 'a', stage: 2, share: 5000 },
      ],
    });
    expect(await unitsOf(a, id)).toHaveLength(2);
  });

  it('writes the share of the stage, the time it was seen and when its first goal is due', async () => {
    const id = await running(a, {
      goals: [goal('late', { afterHours: 336 }), goal('first', { afterHours: 1.5, role: 'shown' })],
    });
    const given = { ...row('b'), share: 7777, counted: false, tenant_id: b.tenantId };
    await note(a, id, [given]);
    expect(await unitsOf(a, id)).toEqual([
      {
        tenant_id: a.tenantId,
        test_id: id,
        unit: given.unit,
        version: 'b',
        stage: 1,
        share: 1000,
        counted: true,
        seen_at: new Date(seen),
        goals_done: 0,
        due_at: new Date(Date.parse(seen) + 1.5 * HOUR),
      },
    ]);
  });

  it('leaves out every row that does not hold, and takes the others', async () => {
    const id = await running(a, { shares: { a: 10_000, b: 0 } });
    const good = row('a', { unit: `odd "name", {with} 'marks' \\ NULL` });
    const wrong = [
      row('b'),
      row('c'),
      row('constructor' as VersionKey),
      row('a', { stage: 2 }),
      row('a', { stage: 0 }),
      row('a', { stage: 1.5 }),
      row('a', { seenAt: iso(started.getTime() - 1) }),
      row('a', { seenAt: iso(Date.now() + HOUR) }),
      row('a', { seenAt: 'yesterday' }),
      row('a', { seenAt: '' }),
    ];
    // The bad row of a unit does not stand in the way of its good one.
    const rows = [...wrong, row('b', { unit: good.unit }), good];
    const stored = [{ unit: good.unit, version: 'a', stage: 1, share: 10_000 }];
    expect(await note(a, id, rows)).toEqual({ added: 1, stored });
    expect(await note(a, id, rows)).toEqual({ added: 0, stored });
    expect(await unitsOf(a, id)).toHaveLength(1);
    expect(await note(a, id, wrong)).toEqual({ added: 0, stored: [] });
    expect(await note(a, id, [])).toEqual({ added: 0, stored: [] });
  });

  it('takes a unit seen while the change runs, and by the given clock', async () => {
    const id = await running(a);
    const [mine, later] = [row(), row('a', { seenAt: iso(Date.now() + HOUR) })];
    const { added } = await inChange(a, (tx) =>
      noteTenantUnits(tx, id, [{ ...mine, seenAt: iso(Date.now()) }]),
    );
    expect(added).toBe(1);
    const now = new Date(later.seenAt);
    expect(await inChange(a, (tx) => noteTenantUnits(tx, id, [later], { now }))).toMatchObject({
      added: 1,
    });
  });

  it('takes new units only of a test that is open for them when they were seen', async () => {
    const { testId: draft } = await createTenantTest(a.db, STAFF, testInput(standIns().tenant.key));
    expect(await note(a, draft, [row()])).toEqual({ added: 0, stored: [] });

    const id = await running(a);
    const kept = row();
    await note(a, id, [kept]);
    const stored = [{ unit: kept.unit, version: 'a', stage: 1, share: 9000 }];
    // The intake ended when this unit was seen; one seen a millisecond before is still taken.
    await change(a, id, { intakeUntil: seen });
    expect(await note(a, id, [kept, row()])).toEqual({ added: 0, stored });
    const before = iso(Date.parse(seen) - 1);
    expect(await note(a, id, [row('a', { seenAt: before })])).toMatchObject({ added: 1 });

    await change(a, id, { state: 'waits' });
    expect(await note(a, id, [kept, row('a', { seenAt: before })])).toEqual({ added: 0, stored });
    await change(a, id, { state: 'watching', winner: 'a' });
    expect(await note(a, id, [row()])).toMatchObject({ added: 1 });
    await change(a, id, { state: 'ended', endedAt: iso(Date.now()), outcome: 'stopped' });
    expect(await note(a, id, [kept, row('a', { seenAt: before })])).toEqual({ added: 0, stored });
  });

  it.each([
    ['an e-mail address', 'visitor:someone@example.com'],
    ['121 characters', 'x'.repeat(121)],
    ['no character', ''],
    ['a NUL', 'visitor:\u0000'],
  ])('a unit with %s refuses the whole call before a write', async (_what, unit) => {
    const id = await running(a);
    const error = await refusedInChange(a, id, [row(), row('a', { unit }), row()]);
    expect(error).toBeInstanceOf(TypeError);
    expect(String(error)).not.toContain('someone');
    expect(await unitsOf(a, id)).toEqual([]);
  });

  it('stands or falls with the change of its caller', async () => {
    const id = await running(a);
    const failing = inChange(a, async (tx) => {
      expect(await noteTenantUnits(tx, id, [row()])).toMatchObject({ added: 1 });
      throw new Error('the caller failed');
    });
    await expect(failing).rejects.toThrow('the caller failed');
    expect(await unitsOf(a, id)).toEqual([]);
  });
});

describe('a test of another tenant', () => {
  it.each<[string, () => Tenant]>([
    ['in the same database', () => b],
    ['in the furthest database of the run', () => far],
  ])('%s is not_found, like an unknown one, and gets no unit', async (_where, of) => {
    const other = of();
    const id = await running(other);
    const theirs = row('b');
    await note(other, id, [theirs]);
    const was = await unitsOf(other, id);
    for (const foreign of [id, newId(), 'not-an-id']) {
      expect(await refusedInChange(a, foreign, [theirs, row()])).toMatchObject({
        name: 'ExperimentError',
        code: 'not_found',
      });
      expect(await refusedInChange(a, foreign, [])).toMatchObject({ code: 'not_found' });
    }
    expect(await unitsOf(other, id)).toEqual(was);
  });
});

describe('changes at once', () => {
  /** Waits until `n` changes wait for a unit that another one has inserted. */
  const waiting = (n: number) =>
    expect
      .poll(
        async () => {
          const [found] = await poolProbe<{ n: number }>(
            a.databaseId,
            `select count(*)::int as n from pg_stat_activity
              where datname = current_database() and wait_event_type = 'Lock'
                and query like '%insert into tenant.experiment_units%'`,
          );
          return found?.n;
        },
        { timeout: 5_000 },
      )
      .toBe(n);
  const rowsOf = (version: VersionKey, units: string[]) =>
    units.map((unit) => row(version, { unit }));

  it('the second waits for the first and answers what that one stored', async () => {
    const id = await running(a);
    const units = Array.from({ length: 20 }, visitor);
    let second: ReturnType<typeof note> | undefined;
    const first = await inChange(a, async (tx) => {
      const answer = await noteTenantUnits(tx, id, rowsOf('b', units));
      second = note(a, id, rowsOf('a', units));
      second.catch(() => {});
      await waiting(1);
      return answer;
    });
    expect(first.added).toBe(20);
    expect(await second).toEqual({ added: 0, stored: first.stored });
  });

  it('with the same units in another order do not wait for each other in a circle', async () => {
    const id = await running(a);
    // The middle one is taken by a change that fails while the two others wait.
    const units = Array.from({ length: 3 }, visitor).sort() as [string, string, string];
    let both: ReturnType<typeof note>[] = [];
    const holding = inChange(a, async (tx) => {
      await noteTenantUnits(tx, id, rowsOf('a', [units[1]]));
      both = [note(a, id, rowsOf('a', units)), note(a, id, rowsOf('b', [...units].reverse()))];
      for (const call of both) call.catch(() => {});
      await waiting(2);
      throw new Error('the caller failed');
    });
    await expect(holding).rejects.toThrow('the caller failed');
    const [one, two] = await Promise.all(both);
    expect([one?.added, two?.added].sort()).toEqual([0, 3]);
    expect([...(two?.stored ?? [])].reverse()).toEqual(one?.stored);
    expect(await unitsOf(a, id)).toHaveLength(3);
  });
});

describe('the texts of a test of a tenant', () => {
  it('with a NUL or half a surrogate pair are refused by name, before anything is written', async () => {
    for (const name of ['a\u0000b', 'half \ud83d']) {
      const input = testInput(standIns().tenant.key, { name });
      await expect(createTenantTest(a.db, STAFF, input)).rejects.toMatchObject({
        code: 'invalid',
        issues: [{ path: 'name', code: 'characters' }],
      });
    }
  });
});
