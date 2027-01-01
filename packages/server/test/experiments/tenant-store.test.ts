// The tenant home of the tests (TAB1S06), where no story tells it: who may move a test, what a move
// leaves beside the row and what a refusal leaves, tests of another tenant, a platform that is away
// after the commit, and the index rows written again. `pnpm test:split` runs it with the platform,
// the tenants `a` and `b`, and the tenant `far` in three databases.
import { type Actor, getTenantDb, platformApi, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  closeConnections,
  createTestTenant,
  poolProbe,
  purgeTenant,
  tenantDatabases,
  withConn,
} from '@erp/db/testing';
import type { TestInput } from '@erp/experiments';
import { settleReports } from '@erp/jobs';
import { resetReportThrottle } from '@erp/jobs/testing';
import {
  createTenantTest,
  type ExperimentError,
  readTenantTest,
  replaceTenantDraft,
  resendIndexRows,
  setTenantShares,
  startTenantTest,
  stopTenantTest,
  TEST_COLUMNS,
  type TestRow,
} from '@erp/server/experiments';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { goal, testInput, version } from '../../../server-admin/test/experiments/stories/input.ts';
import { dbFaults } from './faulty-db.ts';
import { standIns, standInUses, useStandInKinds } from './stand-in-kinds.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await closeConnections();
  vi.resetModules();
});

vi.mock('@erp/db', async (importOriginal) => {
  const { faultyDb } = await import('./faulty-db.ts');
  return faultyDb(await importOriginal<typeof import('@erp/db')>());
});
/** The gate a case put in the place of a real one, for what the home does with its answer or meanwhile. */
const gates = vi.hoisted(() => ({
  opened: {} as Partial<
    Pick<typeof import('../../src/experiments/gates.ts'), 'startGate' | 'stageGate'>
  >,
}));
vi.mock('../../src/experiments/gates.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/experiments/gates.ts')>();
  const { opened } = gates;
  const { startGate, stageGate } = real;
  return {
    ...real,
    startGate: (...args: Parameters<typeof startGate>) => (opened.startGate ?? startGate)(...args),
    stageGate: (...args: Parameters<typeof stageGate>) => (opened.stageGate ?? stageGate)(...args),
  };
});

const KIND = standIns().tenant.key;
const HOUR = 3_600_000;
const STAFF: Actor = { userId: null, staffId: newId(), requestId: 'tenant-store' };
const SYSTEM: Actor = { userId: null, staffId: null, requestId: 'tenant-store' };
const PERSON: Actor = { userId: newId(), staffId: null, requestId: 'tenant-store' };
const STOPPED = { outcome: 'stopped', code: 'by_hand' } as const;
const SHARES = { a: 8000, b: 2000 };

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
/** The bodies of the reports that were sent. */
const reports: string[] = [];

beforeAll(async () => {
  undoKinds = useStandInKinds();
  a = await newTenant();
  b = await newTenant();
  far = await newTenant(tenantDatabases().at(-1)?.id);
});
beforeEach(() => {
  reports.length = 0;
  resetReportThrottle();
  vi.stubEnv('SENTRY_DSN', 'https://key@sentry.invalid/1');
  vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
    reports.push(init.body);
    return new Response();
  });
});
afterEach(() => {
  dbFaults.killing = false;
  dbFaults.indexPut = null;
  gates.opened.startGate = undefined;
  gates.opened.stageGate = undefined;
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
afterAll(async () => {
  undoKinds();
  const ids = tenants.map((t) => t.tenantId);
  await withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.experiment_index where tenant_id = any($1::uuid[])', [ids]),
  );
  for (const id of ids) await purgeTenant(id);
});

const openGate = (gate: typeof gates.opened) => Object.assign(gates.opened, gate);

const create = async (t: Tenant, over: Partial<TestInput> = {}, actor = STAFF): Promise<string> =>
  (await createTenantTest(t.db, actor, testInput(KIND, over))).testId;
async function running(t: Tenant, over: Partial<TestInput> = {}, now = new Date()) {
  const id = await create(t, over);
  await startTenantTest(t.db, STAFF, id, { rev: 1, now });
  return id;
}
async function read(t: Tenant, id: string): Promise<TestRow> {
  const row = await readTenantTest(t.db, id);
  expect(row).not.toBeNull();
  return row as TestRow;
}

/** Runs one statement as the owner of the tenant's tables, for this tenant. */
const asOwner = <R extends Record<string, unknown>>(
  t: Tenant,
  text: string,
  params: unknown[] = [],
): Promise<R[]> =>
  withConn('migrator', t.target, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    const rows = await c.query<R>(text, params);
    await c.query('commit');
    return rows;
  });

interface Audit extends Record<string, unknown> {
  action: string;
  actor_staff_id: string | null;
  object_kind: string;
  object_id: string;
  detail: Record<string, unknown>;
}
const audits = (t: Tenant): Promise<Audit[]> => {
  const columns = 'id, action, actor_user_id, actor_staff_id, object_kind, object_id, detail';
  return asOwner(
    t,
    `select ${columns} from tenant.audit_log where tenant_id = $1::uuid
     union all select ${columns} from tenant.audit_log_v2 where tenant_id = $1::uuid
     order by id`,
    [t.tenantId],
  );
};
const outbox = (t: Tenant): Promise<{ topic: string; payload: unknown }[]> =>
  asOwner(
    t,
    `select id, topic, payload from tenant.outbox where tenant_id = $1::uuid
     union all select id, topic, payload from tenant.outbox_v2 where tenant_id = $1::uuid
     order by id`,
    [t.tenantId],
  );
interface EventRow extends Record<string, unknown> {
  event: string;
  detail: Record<string, unknown>;
  origin: string;
  staff_id: string | null;
}
const events = (t: Tenant): Promise<EventRow[]> =>
  asOwner(t, 'select * from tenant.experiment_events where tenant_id = $1::uuid order by id', [
    t.tenantId,
  ]);
const indexRows = (t: Tenant) =>
  withConn('admin', 'platform', (c) =>
    c.query('select * from platform.experiment_index where tenant_id = $1::uuid order by test_id', [
      t.tenantId,
    ]),
  );
const dropIndexRows = (t: Tenant) =>
  withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.experiment_index where tenant_id = $1::uuid', [t.tenantId]),
  );

/** Everything a move may write for a tenant. */
const everything = async (t: Tenant) => ({
  tests: await asOwner(
    t,
    'select * from tenant.experiments where tenant_id = $1::uuid order by id',
    [t.tenantId],
  ),
  events: await events(t),
  audits: await audits(t),
  outbox: await outbox(t),
  index: await indexRows(t),
});
/** Runs `fn` and expects that nothing of the tenant changed. */
async function changesNothing(t: Tenant, fn: () => Promise<void>): Promise<void> {
  const before = await everything(t);
  await fn();
  expect(await everything(t)).toEqual(before);
}

/** The refusal `call` ends with. */
async function refusal(call: Promise<unknown>): Promise<ExperimentError> {
  const [result] = await Promise.allSettled([call]);
  if (result.status === 'fulfilled') throw new Error('no refusal');
  return result.reason as ExperimentError;
}
const code = async (call: Promise<unknown>) => (await refusal(call)).code;

/** Every move of a stored test, given its id, in the order of a life. */
const movesOf = (db: TenantDb, actor: Actor, over: Partial<TestInput> = {}) => ({
  replace: (id: string) => replaceTenantDraft(db, actor, id, 1, testInput(KIND, over)),
  start: (id: string) => startTenantTest(db, actor, id, { rev: 2 }),
  shares: (id: string) => setTenantShares(db, actor, id, SHARES),
  stop: (id: string) => stopTenantTest(db, actor, id, STOPPED),
});
async function everyMove(t: Tenant, actor: Actor, over: Partial<TestInput> = {}): Promise<string> {
  const id = await create(t, over, actor);
  for (const move of Object.values(movesOf(t.db, actor, over))) await move(id);
  return id;
}

/** What the driver throws for a platform nobody answers for. */
const awayPut: NonNullable<typeof dbFaults.indexPut> = async () => {
  throw Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:1'), { code: 'ECONNREFUSED' });
};

describe('a move', () => {
  it.each([
    ['staff', STAFF, 'staff'],
    ['the system', SYSTEM, 'kind'],
  ])('of %s leaves one event, one audit row and one outbox entry', async (_who, actor, origin) => {
    const t = await newTenant();
    // An answer without a revision, as the audit row shows.
    openGate({ startGate: async () => ({ ok: true }) });
    const id = await everyMove(t, actor);
    expect((await audits(t)).map((r) => [r.action, r.detail])).toEqual([
      ['experiments.create', { state: 'draft', rev: 1 }],
      ['experiments.replace', { state: 'draft', rev: 2 }],
      ['experiments.start', { state: 'running', rev: 3, stage: 1, limitsRev: null, waived: 0 }],
      ['experiments.shares', { state: 'running', rev: 4, stage: 2, shares: SHARES, dropped: [] }],
      [
        'experiments.stop',
        { state: 'ended', rev: 5, from: 'running', outcome: 'stopped', code: 'by_hand' },
      ],
    ]);
    for (const row of await audits(t)) {
      expect(row).toMatchObject({
        object_kind: 'experiment',
        object_id: id,
        actor_user_id: null,
        actor_staff_id: actor.staffId,
      });
    }
    expect((await outbox(t)).map(({ topic, payload }) => [topic, payload])).toEqual([
      ['experiments.create', { testId: id, state: 'draft', rev: 1 }],
      ['experiments.replace', { testId: id, state: 'draft', rev: 2 }],
      ['experiments.start', { testId: id, state: 'running', rev: 3 }],
      ['experiments.shares', { testId: id, state: 'running', rev: 4 }],
      ['experiments.stop', { testId: id, state: 'ended', rev: 5 }],
    ]);
    const kept = await events(t);
    expect(kept.map((e) => e.event)).toEqual([
      'created',
      'replaced',
      'started',
      'stage',
      'stopped',
    ]);
    for (const e of kept) expect(e).toMatchObject({ origin, staff_id: actor.staffId });
    expect(await indexRows(t)).toMatchObject([
      { test_id: id, kind: KIND, state: 'ended', outcome: 'stopped', rev: 5 },
    ]);
    await settleReports();
    expect(reports).toEqual([]);
  });

  it('killed after its first write leaves nothing', async () => {
    const id = await create(a);
    const killed = async (move: () => Promise<unknown>) => {
      dbFaults.killing = true;
      await changesNothing(a, () => expect(move()).rejects.toThrow('the process died'));
      dbFaults.killing = false;
    };
    await killed(() => create(a, { key: newId() }));
    for (const move of Object.values(movesOf(a.db, STAFF))) {
      await killed(() => move(id));
      await move(id);
    }
    expect(await read(a, id)).toMatchObject({ state: 'ended', rev: 5 });
  });

  it('that is refused leaves nothing', async () => {
    const subject = newId();
    const open = await running(a, { subject });
    const draft = await create(a, { subject });
    const noGate = await create(a, { subject: newId() });
    openGate({
      startGate: async (test) =>
        test.id === noGate ? { ok: false, code: 'limits_missing' } : { ok: true },
    });
    await changesNothing(a, async () => {
      const start = (id: string, rev: number) => startTenantTest(a.db, STAFF, id, { rev });
      expect(await code(start(draft, 1))).toBe('subject_busy');
      expect(await code(start(draft, 2))).toBe('changed_since');
      expect(await code(start(open, 2))).toBe('wrong_state');
      expect(await code(start(noGate, 1))).toBe('limits_missing');
      const { replace, shares, stop } = movesOf(a.db, STAFF);
      expect(await code(replace(open))).toBe('wrong_state');
      expect(await code(shares(draft))).toBe('wrong_state');
      expect(await code(stop(draft))).toBe('wrong_state');
      const applied = { outcome: 'applied', code: 'by_hand' } as const;
      expect(await code(stopTenantTest(a.db, STAFF, open, applied))).toBe('no_apply');
      expect(await code(create(a, { name: '' }))).toBe('invalid');
      const ofPlatform = testInput(standIns().platform.key);
      expect(await code(createTenantTest(a.db, STAFF, ofPlatform))).toBe('wrong_home');
    });
  });

  it('that says what stands already is answered and leaves nothing', async () => {
    const key = newId();
    const id = await running(a, { key });
    await setTenantShares(a.db, STAFF, id, SHARES);
    await changesNothing(a, async () => {
      expect(await setTenantShares(a.db, STAFF, id, { b: 2000, a: 8000 })).toEqual({
        stage: 2,
        rev: 3,
      });
      expect(await create(a, { key })).toBe(id);
    });
    // A key belongs to one tenant.
    expect(await create(b, { key })).not.toBe(id);
  });

  it.each([
    ['staff', STAFF],
    ['the system', SYSTEM],
  ])('start of %s needs the rev that was seen', async (_who, actor) => {
    const id = await create(a, {}, actor);
    await changesNothing(a, async () => {
      for (const opts of [undefined, {}, { now: new Date() }]) {
        expect(await refusal(startTenantTest(a.db, actor, id, opts))).toMatchObject({
          code: 'invalid',
          issues: [{ path: 'rev', code: 'required' }],
        });
      }
    });
    await startTenantTest(a.db, actor, id, { rev: 1 });
    expect(await read(a, id)).toMatchObject({ state: 'running', rev: 2 });
  });

  it('new shares and a stop may name the rev that was seen, and are refused when it is another', async () => {
    const id = await running(a);
    const shares = (next: typeof SHARES, rev?: number) =>
      setTenantShares(a.db, SYSTEM, id, next, rev === undefined ? {} : { rev });
    const stop = (rev: number) => stopTenantTest(a.db, SYSTEM, id, STOPPED, { rev });
    // Staff and a kind both saw rev 2; staff were first.
    await setTenantShares(a.db, STAFF, id, SHARES, { rev: 2 });
    await changesNothing(a, async () => {
      for (const rev of [2, 4]) {
        expect(await code(shares({ a: 6000, b: 4000 }, rev))).toBe('changed_since');
        // Also the shares it has already.
        expect(await code(shares(SHARES, rev))).toBe('changed_since');
        expect(await code(stop(rev))).toBe('changed_since');
      }
      expect(await shares(SHARES, 3)).toEqual({ stage: 2, rev: 3 });
    });
    expect(await shares({ a: 6000, b: 4000 }, 3)).toEqual({ stage: 3, rev: 4 });
    // Without a rev nothing is compared.
    expect(await shares(SHARES)).toEqual({ stage: 4, rev: 5 });
    await stop(5);
    expect(await read(a, id)).toMatchObject({ state: 'ended', rev: 6 });
    expect(await code(stop(5))).toBe('wrong_state');
  });

  it('waits for the move before it, which asks its gate in the transaction of the change', async () => {
    const id = await create(a);
    let replace: Promise<unknown> | undefined;
    let assigned: unknown;
    openGate({
      startGate: async (_test, { read }) => {
        if (read.scope !== 'tenant') throw new Error('a kind of a tenant reads the tenant');
        const [row] = await read.db.read((tx) =>
          tx.query('select pg_current_xact_id_if_assigned() as tx'),
        );
        assigned = row?.tx;
        replace = movesOf(a.db, STAFF).replace(id);
        replace.catch(() => {});
        await expect
          .poll(
            async () => {
              const [waiting] = await poolProbe<{ n: number }>(
                a.databaseId,
                `select count(*)::int as n from pg_stat_activity
                  where datname = current_database() and wait_event_type = 'Lock'
                    and query like '%tenant.experiments%for update%'`,
              );
              return waiting?.n ?? 0;
            },
            { timeout: 5_000 },
          )
          .toBeGreaterThan(0);
        return { ok: true, limitsRev: 7, waived: ['price.floor'] };
      },
    });
    await startTenantTest(a.db, STAFF, id, { rev: 1 });
    expect(await code(replace as Promise<unknown>)).toBe('wrong_state');
    // The row is locked by then, so the transaction has its number.
    expect(assigned).toEqual(expect.anything());
    expect(await read(a, id)).toMatchObject({ rev: 2, limitsRev: 7, waived: ['price.floor'] });
  });
});

describe('who may move a test', () => {
  it('is no person of the tenant', async () => {
    const key = newId();
    const id = await create(a, { key });
    await changesNothing(a, async () => {
      const forbidden = { name: 'ForbiddenError', code: 'FORBIDDEN' };
      for (const move of Object.values(movesOf(a.db, PERSON))) {
        expect(await refusal(move(id))).toMatchObject(forbidden);
        // Nor does the answer say whether there is such a test.
        expect(await refusal(move(newId()))).toMatchObject(forbidden);
      }
      expect(await refusal(create(a, {}, PERSON))).toMatchObject(forbidden);
      expect(await refusal(create(a, { key }, PERSON))).toMatchObject(forbidden);
    });
  });
});

describe('a test of another tenant', () => {
  const others: [string, () => Tenant][] = [
    ['in the same database', () => b],
    ['in the furthest database of the run', () => far],
  ];
  it.each(others)('%s is not_found for every function and stays as it is', async (_where, of) => {
    const other = of();
    const ids = [await create(other), await running(other)];
    await changesNothing(other, () =>
      changesNothing(a, async () => {
        for (const id of [...ids, newId(), 'not-an-id']) {
          for (const move of Object.values(movesOf(a.db, STAFF))) {
            expect(await code(move(id))).toBe('not_found');
          }
          expect(await readTenantTest(a.db, id)).toBeNull();
        }
      }),
    );
  });

  it('is not sent to the index for this tenant', async () => {
    const [mine, theirs] = [await newTenant(), await newTenant()];
    const [id] = [await running(mine), await running(theirs)];
    await dropIndexRows(mine);
    await dropIndexRows(theirs);
    const since = new Date(Date.now() - HOUR);
    expect(await resendIndexRows(mine.db, { since, limit: 10 })).toEqual({ sent: 1, next: null });
    expect(await indexRows(mine)).toMatchObject([{ test_id: id }]);
    expect(await indexRows(theirs)).toEqual([]);
  });
});

describe('a platform that is away after the commit', () => {
  it('does not undo the move, is reported once, and the row is written later', async () => {
    const t = await newTenant();
    dbFaults.indexPut = awayPut;
    const id = await everyMove(t, STAFF);
    await settleReports();
    expect(await read(t, id)).toMatchObject({ state: 'ended', rev: 5 });
    expect(await audits(t)).toHaveLength(5);
    expect(await indexRows(t)).toEqual([]);
    expect(reports).toHaveLength(1);
    expect(reports[0]).toContain(
      `experiments: the index row of the test ${id} of the tenant ${t.tenantId} was not written (ECONNREFUSED)`,
    );

    const since = new Date(Date.now() - HOUR);
    await expect(resendIndexRows(t.db, { since, limit: 10 })).rejects.toMatchObject({
      code: 'ECONNREFUSED',
    });
    dbFaults.indexPut = null;
    expect(await resendIndexRows(t.db, { since, limit: 10 })).toEqual({ sent: 1, next: null });
    expect(await indexRows(t)).toMatchObject([{ test_id: id, state: 'ended', rev: 5 }]);
  });
});

describe('resendIndexRows', () => {
  const since = new Date(Date.now() - HOUR);
  const long = new Date(Date.now() - 48 * HOUR);
  const setAge = (t: Tenant, id: string) =>
    asOwner(
      t,
      'update tenant.experiments set updated_at = $3 where tenant_id = $1::uuid and id = $2::uuid',
      [t.tenantId, id, long],
    );

  it('goes page by page over the open tests and those changed since', async () => {
    const t = await newTenant();
    const ids = [
      await create(t),
      await running(t, {}, long),
      await running(t),
      await everyMove(t, STAFF),
      await create(t),
    ];
    // Neither open nor changed since.
    await setAge(t, await create(t));
    await dropIndexRows(t);

    const pages: { sent: number; next: string | null }[] = [];
    let after: string | undefined;
    do {
      const page = await resendIndexRows(t.db, { since, limit: 2, ...(after ? { after } : {}) });
      pages.push(page);
      expect(await indexRows(t)).toHaveLength(pages.reduce((n, p) => n + p.sent, 0));
      after = page.next ?? undefined;
    } while (after);
    expect(pages).toEqual([
      { sent: 2, next: ids[1] },
      { sent: 2, next: ids[3] },
      { sent: 1, next: null },
    ]);
    const rows = await indexRows(t);
    expect(rows.map((r) => [r.test_id, r.state, r.outcome, r.rev])).toEqual([
      [ids[0], 'draft', null, 1],
      [ids[1], 'running', null, 2],
      [ids[2], 'running', null, 2],
      [ids[3], 'ended', 'stopped', 5],
      [ids[4], 'draft', null, 1],
    ]);

    // Again: the platform has them all, and a full last page is the last one.
    expect(await resendIndexRows(t.db, { since, limit: 5 })).toEqual({ sent: 5, next: null });
    expect(await indexRows(t)).toEqual(rows);
  });

  it('never puts a row back that is ahead', async () => {
    const t = await newTenant();
    const id = await running(t);
    await platformApi().experiment_index_put(t.tenantId, id, KIND, 'waits', null, 9);
    await resendIndexRows(t.db, { since, limit: 5 });
    expect(await indexRows(t)).toMatchObject([{ test_id: id, state: 'waits', rev: 9 }]);
  });

  it('leaves out and reports a test the index holds under another tenant', async () => {
    const t = await newTenant();
    const ids = [await running(t), await running(t)];
    await dropIndexRows(t);
    await platformApi().experiment_index_put(b.tenantId, ids[0] as string, KIND, 'draft', null, 1);
    expect(await resendIndexRows(t.db, { since, limit: 5 })).toEqual({ sent: 1, next: null });
    expect(await indexRows(t)).toMatchObject([{ test_id: ids[1] }]);
    await settleReports();
    expect(reports).toHaveLength(1);
    expect(reports[0]).toContain('(TEST_TAKEN)');
  });

  it.each([0, -1, 1.5, Number.NaN])('refuses the limit %s', async (limit) => {
    await expect(resendIndexRows(a.db, { since, limit })).rejects.toThrow(RangeError);
  });
});

describe('what is written beside a test', () => {
  it('holds nothing of what is tested, and neither does a report', async () => {
    const t = await newTenant();
    const mark = `mark${newId()}`;
    const old = { ref: `${mark} ref`, content: { [mark]: mark } };
    standInUses(`${mark} subject`, old);
    const over: Partial<TestInput> = {
      key: `${mark} key`,
      subject: `${mark} subject`,
      name: `${mark} name`,
      versions: [old, { ref: `${mark} other`, content: mark }],
      goals: [goal(`${mark} goal`)],
    };
    const id = await everyMove(t, STAFF, over);
    dbFaults.indexPut = async () => {
      throw Object.assign(new Error(`not written: ${mark}`), { code: mark, detail: mark });
    };
    await everyMove(t, SYSTEM, { ...over, key: `${mark} second` });
    await settleReports();
    expect(JSON.stringify(await read(t, id))).toContain(mark);
    const { events, audits, outbox, index } = await everything(t);
    expect([events, audits, outbox, index].map((rows) => rows.length)).toEqual([10, 10, 10, 1]);
    expect(reports).toHaveLength(1);
    expect(reports[0]).toContain('(unknown)');
    expect(JSON.stringify([events, audits, outbox, index, reports])).not.toContain(mark);
  });
});

it('a tenant test has the columns TEST_COLUMNS names, beside its tenant', async () => {
  const rows = await asOwner<{ column_name: string }>(
    a,
    `select column_name from information_schema.columns
      where table_schema = 'tenant' and table_name = 'experiments'`,
  );
  expect(['tenant_id', ...TEST_COLUMNS.split(', ')].sort()).toEqual(
    rows.map((r) => r.column_name).sort(),
  );
});

it('a dropped version is in the audit row by its key', async () => {
  const t = await newTenant();
  const id = await running(t, {
    versions: [version('first'), version('second'), version('third')],
    shares: { a: 5000, b: 2000, c: 3000 },
  });
  await setTenantShares(t.db, STAFF, id, { a: 7000, b: 0, c: 3000 });
  expect((await audits(t)).at(-1)?.detail).toMatchObject({ stage: 2, dropped: ['b'] });
});
