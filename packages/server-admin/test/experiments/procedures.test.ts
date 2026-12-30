// `experiments.*` of the staff API (TAB1S09), as the staff process serves them: the role `admin` for
// every connection that names none. Test files share one database, so a list is asked for a kind of
// this file, and the switch for `all` never leaves a transaction that is rolled back.
import { AUDIT_LOG_SOURCE, getTenantDb, platformApi, type SqlRunner, setDbRole } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, grantTenantFeature, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  copyTest,
  deleteIndexRows,
  indexOf,
  plantTest,
} from '../../../server/test/experiments/planted-tests.ts';
import {
  deletePlatformTests,
  storedPlatformTest,
} from '../../../server/test/experiments/platform-tests.ts';
import { standIns, useStandInKinds } from '../../../server/test/experiments/stand-in-kinds.ts';
import type { StaffAuditEntry } from '../../src/audit.ts';
import { deleteTenant } from '../../src/procedures/delete.ts';
import { adminTestApp, useOwnDatabase } from '../staff-tasks/beside.ts';
import { deleteTests } from './platform-home.ts';
import { testInput } from './stories/input.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
useOwnDatabase();
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

/** `authDb` runs its transactions in this one, which the case rolls back; null: as it is. */
const shared = vi.hoisted(() => ({ tx: null as SqlRunner | null }));
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    authDb: (...args: Parameters<typeof real.authDb>) => {
      const db = real.authDb(...args);
      return {
        ...db,
        transaction: <T>(fn: (tx: SqlRunner) => Promise<T>) =>
          shared.tx ? fn(shared.tx) : db.transaction(fn),
      };
    },
  };
});

/** The record of a look: how often it was asked for, and whether it fails (late, as a database does). */
const look = vi.hoisted(() => ({ fails: false, calls: 0 }));
vi.mock('../../src/experiments/staff-read.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/experiments/staff-read.ts')>();
  return {
    ...real,
    noteStaffRead: async (...args: Parameters<typeof real.noteStaffRead>) => {
      look.calls += 1;
      if (look.fails) {
        await new Promise((r) => setTimeout(r, 50));
        throw new Error('the record cannot be written');
      }
      return real.noteStaffRead(...args);
    },
  };
});

type Json = Record<string, unknown>;
const RUN = newId().replaceAll('-', '');
/** Planted in every place a version's content could leak from. */
const MARK = `mark${RUN}`;
const REASON = 'Enough was seen';
const KINDS = { platform: standIns().platform.key, tenant: standIns().tenant.key };

const staffId = newId();
const sessionOf = (roleKey: string, id = staffId) => ({
  staffId: id,
  roleKey,
  secondFactor: true as const,
});
const owner = adminTestApp({ session: sessionOf('owner'), reportError: () => {} });
type App = typeof owner;

async function ok<T = Json>(procedure: string, input: unknown, app: App = owner): Promise<T> {
  const { status, data } = await app.call(`experiments.${procedure}`, input);
  expect(status, `${procedure}: ${JSON.stringify(data)}`).toBe(200);
  return data as T;
}
/** What a refusal says: its code, then its reason or its issues as `path code`. */
async function refused(procedure: string, input: unknown, app: App = owner): Promise<string[]> {
  const { status, data } = await app.call(`experiments.${procedure}`, input);
  expect(status, `${procedure} was not refused`).toBeGreaterThanOrEqual(400);
  const { code, data: more } = data as {
    code: string;
    data?: { reason?: string; issues?: { path: string; code: string }[] };
  };
  return [
    code,
    ...(more?.reason ? [more.reason] : []),
    ...(more?.issues ?? []).map((i) => `${i.path} ${i.code}`),
  ];
}

const sql = <R extends Json = Json>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));
const staffAudit = (id: string) =>
  sql<{ action: string; target: string; detail: Json }>(
    `select action, target, detail from platform.staff_audit
      where staff_id = $1::uuid and action <> 'experiments.staff_read' and action not like 'staff_task.%' order by id`,
    [id],
  );
const tenantAudit = (tenantId: string, testId: string) =>
  getTenantDb(tenantId, 'admin').read((tx) =>
    tx.query<Json>(
      `select action, actor_user_id, actor_staff_id::text as staff_id from ${AUDIT_LOG_SOURCE} a
        where tenant_id = $1::uuid and object_id = $2 order by id`,
      [tenantId, testId],
    ),
  );

let undoKinds: () => void;
let mine: Awaited<ReturnType<typeof createTestTenant>>;
let other: typeof mine;
/** A tenant without `experiments.core`. */
let without: typeof mine;
const made: string[] = [];
const scopes: string[] = [];

/** What names the home of a test in every input. */
const homeOf = (home: 'platform' | 'tenant') =>
  home === 'platform' ? {} : { tenantId: mine.tenantId };
/** An input of `experiments.create` whose versions hold the mark; without goals. */
function inputOf(kind: string, over: Json = {}): Json {
  const { goals: _, ...input } = testInput(kind);
  const versions = input.versions.map((v) => ({ ...v, content: { headline: `${MARK} ${v.ref}` } }));
  return { ...input, versions, ...over };
}
async function create(home: 'platform' | 'tenant', over: Json = {}, app: App = owner) {
  const { testId } = await ok<{ testId: string }>(
    'create',
    { ...inputOf(KINDS[home]), ...homeOf(home), ...over },
    app,
  );
  made.push(testId);
  return testId;
}

beforeAll(async () => {
  undoKinds = useStandInKinds();
  [mine, other, without] = await Promise.all([
    createTestTenant(),
    createTestTenant(),
    createTestTenant(),
  ]);
  for (const { tenantId } of [mine, other]) await grantTenantFeature(tenantId, 'experiments.core');
  setDbRole('admin');
}, 60_000);
afterEach(() => {
  look.fails = false;
  look.calls = 0;
});
afterAll(async () => {
  setDbRole('client');
  undoKinds();
  await deleteTests(made);
  await deletePlatformTests();
  await deleteIndexRows([mine.tenantId, other.tenantId, without.tenantId]);
  await sql('delete from platform.experiment_index where kind like $1', [`%${RUN}`]);
  await sql('delete from platform.experiment_switches where scope = any($1::text[])', [scopes]);
});

describe.each(['platform', 'tenant'] as const)('a test of the home %s', (home) => {
  it('is created, read, started, grown and stopped, each move with its staff audit row', async () => {
    const me = newId();
    const app = adminTestApp({ session: sessionOf('owner', me) });
    const at = homeOf(home);
    const input = { ...inputOf(KINDS[home]), ...at };
    const made1 = await ok<{ testId: string; rev: number }>('create', input, app);
    const { testId } = made1;
    made.push(testId);
    expect(made1).toEqual({ testId, rev: 1 });

    const draft = await ok('get', { testId: testId.toUpperCase(), ...at }, app);
    expect(draft).toMatchObject({
      scope: home,
      id: testId,
      kind: KINDS[home],
      state: 'draft',
      origin: 'staff',
      staffId: me,
      versions: [
        { key: 'a', ref: 'first', content: { headline: `${MARK} first` } },
        { key: 'b', ref: 'second', content: { headline: `${MARK} second` } },
      ],
      stages: [{ no: 1, shares: { a: 9000, b: 1000 } }],
      rev: 1,
    });
    // None were given: those of the kind.
    expect((draft.goals as Json[]).map((g) => g.key)).toEqual(['chosen_1d', 'complaint_1d']);

    const ref = { testId, ...at };
    expect(await refused('start', { ...ref, rev: 2 }, app)).toEqual(['CONFLICT', 'changed_since']);
    expect(await ok('start', { ...ref, rev: 1 }, app)).toEqual({ rev: 2 });
    expect(await refused('start', { ...ref, rev: 2 }, app)).toEqual(['CONFLICT', 'wrong_state']);

    const shares = { a: 8000, b: 2000 };
    for (const rev of [1, 3]) {
      const seen = { ...ref, rev };
      expect(await refused('setShares', { ...seen, shares }, app)).toEqual([
        'CONFLICT',
        'changed_since',
      ]);
      expect(await refused('stop', { ...seen, reason: REASON }, app)).toEqual([
        'CONFLICT',
        'changed_since',
      ]);
    }
    expect(await ok('setShares', { ...ref, shares, rev: 2 }, app)).toEqual({ stage: 2, rev: 3 });
    // The shares it has already: nothing moves.
    expect(await ok('setShares', { ...ref, shares }, app)).toEqual({ stage: 2, rev: 3 });

    const reason = `${'r'.repeat(498)}\u{1F600}!`;
    expect(await ok('stop', { ...ref, reason, rev: 3 }, app)).toEqual({ rev: 4 });
    expect(await ok('get', ref, app)).toMatchObject({
      state: 'ended',
      outcome: 'stopped',
      outcomeCode: 'by_staff',
      rev: 4,
    });

    const target = home === 'platform' ? `experiment:${testId}` : `tenant:${mine.tenantId}`;
    const rows = await staffAudit(me);
    expect(rows.map((r) => [r.action, r.target])).toEqual(
      ['create', 'start', 'setShares', 'setShares', 'stop'].map((name) => [
        `experiments.${name}`,
        target,
      ]),
    );
    if (home === 'tenant') for (const { detail } of rows) expect(detail).toMatchObject({ testId });
    expect(rows[0]?.detail.input).toMatchObject({
      kind: KINDS[home],
      versions: '[redacted]',
    });
    // Whole, although the summary of the input cuts a long text.
    expect(rows.at(-1)?.detail.reason).toBe(reason);

    if (home === 'tenant') {
      expect(await tenantAudit(mine.tenantId, testId)).toEqual(
        ['create', 'start', 'shares', 'stop'].map((name) => ({
          action: `experiments.${name}`,
          actor_user_id: null,
          staff_id: me,
        })),
      );
      expect((await indexOf(mine.tenantId))[testId]).toMatchObject({ state: 'ended', rev: 4 });
    }
  });

  it('has its events in pages, newest first, in codes', async () => {
    const at = homeOf(home);
    const testId = await create(home);
    await ok('start', { testId, ...at, rev: 1 });
    await ok('setShares', { testId, ...at, shares: { a: 6000, b: 4000 } });
    await ok('stop', { testId, ...at, reason: REASON });
    type Page = { rows: Json[]; nextCursor: string | null };
    const first = await ok<Page>('events', { testId, ...at, limit: 3 });
    expect(first.rows.map((e) => e.event)).toEqual(['stopped', 'stage', 'started']);
    expect(first.rows[0]).toEqual({
      id: expect.any(String),
      event: 'stopped',
      detail: { rev: 4, from: 'running', outcome: 'stopped', code: 'by_staff' },
      origin: 'staff',
      staffId,
      at: expect.any(String),
    });
    expect(JSON.stringify(first)).not.toContain(REASON);
    const rest = await ok<Page>('events', { testId, ...at, cursor: first.nextCursor });
    expect(rest.rows.map((e) => e.event)).toEqual(['created']);
    expect(rest.nextCursor).toBeNull();
    // The cursor of a list is none of the events, and the other way round.
    expect(await refused('list', { ...at, cursor: first.nextCursor })).toEqual([
      'VALIDATION',
      'cursor invalid_cursor',
    ]);
  });

  it('takes goals of its own, and answers the first test for a key that exists', async () => {
    const at = homeOf(home);
    const { goals } = testInput(KINDS[home]);
    const key = newId();
    const testId = await create(home, { goals, key });
    expect((await ok('get', { testId, ...at })).goals).toEqual(goals);
    await ok('start', { testId, ...at, rev: 1 });
    const again = { ...inputOf(KINDS[home]), ...at, key };
    expect(await ok('create', again)).toEqual({ testId, rev: 2 });
  });

  it('refuses what the engine refuses, in the words of the contract', async () => {
    const at = homeOf(home);
    const elsewhere = home === 'platform' ? KINDS.tenant : KINDS.platform;
    const make = (over: Json) => refused('create', { ...inputOf(KINDS[home]), ...at, ...over });
    expect(await make({ kind: 'nobody' })).toEqual(['VALIDATION', 'kind unknown_kind']);
    expect(await make({ kind: elsewhere })).toEqual(['VALIDATION', 'kind wrong_home']);
    expect(await make({ shares: { a: 9000, b: 900 }, minDays: 0 })).toEqual([
      'VALIDATION',
      'shares sum',
      'minDays range',
    ]);

    const noGate = standIns()[home === 'platform' ? 'noGatePlatform' : 'noGateTenant'].key;
    const closed = await create(home, { kind: noGate });
    expect(await refused('start', { testId: closed, ...at, rev: 1 })).toEqual([
      'CONFLICT',
      'no_guard',
    ]);
    const subject = newId();
    const [one, two] = [await create(home, { subject }), await create(home, { subject })];
    await ok('start', { testId: one, ...at, rev: 1 });
    expect(await refused('start', { testId: two, ...at, rev: 1 })).toEqual([
      'CONFLICT',
      'subject_busy',
    ]);
  });

  // The platform pool has 4 connections and no time limit: a call that asked for a second one inside
  // its transaction would hang here for ever, with the other seven.
  it('answers 8 calls of each kind at once', async () => {
    const at = homeOf(home);
    const eight = <T>(call: (n: number) => Promise<T>) =>
      Promise.all(Array.from({ length: 8 }, (_, n) => call(n)));
    const ids = await eight(() => create(home));
    expect(await eight((n) => ok('start', { testId: ids[n], ...at, rev: 1 }))).toEqual(
      ids.map(() => ({ rev: 2 })),
    );
    const shares = { a: 8000, b: 2000 };
    expect(await eight((n) => ok('setShares', { testId: ids[n], ...at, shares }))).toEqual(
      ids.map(() => ({ stage: 2, rev: 3 })),
    );
    // Eight members of the staff who have not looked at this tenant today.
    const read = await eight(async (n) => {
      const app = adminTestApp({ session: sessionOf('support', newId()) });
      const ref = { testId: ids[n], ...at };
      const [test, events] = await Promise.all([
        ok('get', ref, app),
        ok<{ rows: Json[] }>('events', ref, app),
        ok('list', at, app),
      ]);
      return [test.rev, events.rows.length];
    });
    expect(read).toEqual(ids.map(() => [3, 3]));
    // One test, eight stops: one ends it, the others wait for it and are refused. Each has a reason of
    // its own: equal requests of one member of the staff at once are one staff task.
    const stops = await eight((n) =>
      owner.call('experiments.stop', { testId: ids[0], ...at, reason: `${REASON} ${n}` }),
    );
    expect(stops.map((s) => s.status).sort()).toEqual([200, ...Array(7).fill(409)]);
    expect(await ok('get', { testId: ids[0], ...at })).toMatchObject({ state: 'ended', rev: 4 });
  }, 30_000);

  it('refuses a malformed id, cursor or reason, and knows no test of another home', async () => {
    const at = homeOf(home);
    const testId = await create(home);
    const calls: [string, Json][] = [
      ['get', {}],
      ['events', {}],
      ['start', { rev: 1 }],
      ['setShares', { shares: { a: 5000, b: 5000 } }],
      ['stop', { reason: REASON }],
    ];
    const strange =
      home === 'platform' ? { tenantId: mine.tenantId } : { tenantId: other.tenantId };
    for (const [name, more] of calls) {
      expect(await refused(name, { ...more, ...at, testId: 'x' }), name).toEqual([
        'VALIDATION',
        'testId invalid_id',
      ]);
      expect(await refused(name, { ...more, testId, tenantId: 'x' }), name).toEqual([
        'VALIDATION',
        'tenantId invalid_id',
      ]);
      expect(await refused(name, { ...more, ...at, testId: newId() }), name).toEqual(['NOT_FOUND']);
      expect(await refused(name, { ...more, ...strange, testId }), name).toEqual(['NOT_FOUND']);
      expect(await refused(name, { ...more, testId, tenantId: newId() }), name).toEqual([
        'NOT_FOUND',
      ]);
    }
    if (home === 'tenant') {
      for (const [name, more] of calls) {
        expect(await refused(name, { ...more, testId }), name).toEqual(['NOT_FOUND']);
      }
    }
    look.calls = 0;
    for (const cursor of ['', 'x', Buffer.from('null').toString('base64url')]) {
      expect(await refused('events', { ...at, testId, cursor })).toEqual([
        'VALIDATION',
        'cursor invalid_cursor',
      ]);
    }
    expect(look.calls).toBe(0);
    for (const reason of ['', ' ab ', 'r'.repeat(501)]) {
      expect(await refused('stop', { ...at, testId, reason })).toEqual([
        'VALIDATION',
        'reason length',
      ]);
    }
  });
});

describe('list', () => {
  type Page = { rows: Json[]; nextCursor: string | null };
  const ids = ({ rows }: Page) => rows.map((r) => r.id ?? r.testId);
  /** The second of a plain minute, so the order is known. */
  const second = (n: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, n)).toISOString();

  it('without scope and tenant means the platform: full rows, by kind and state', async () => {
    const kind = `list.k${RUN}`;
    const running = await storedPlatformTest({ kind, createdAt: second(1) });
    await storedPlatformTest({
      kind,
      name: 'The newest',
      createdAt: second(2),
      state: 'ended',
      outcome: 'no_better',
      endedAt: second(9),
      stages: [
        { no: 1, from: second(3), shares: { a: 9000, b: 1000 } },
        { no: 2, from: second(4), shares: { a: 7000, b: 3000 } },
      ],
    });
    const page = await ok<Page>('list', { kind });
    expect(page.nextCursor).toBeNull();
    expect(page.rows).toHaveLength(2);
    expect(page.rows[0]).toEqual({
      scope: 'platform',
      id: expect.any(String),
      kind,
      subject: expect.any(String),
      name: 'The newest',
      state: 'ended',
      outcome: 'no_better',
      shares: { a: 7000, b: 3000 },
      rev: 2,
      createdAt: second(2),
      startedAt: expect.any(String),
      endedAt: second(9),
    });
    expect(ids(page)[1]).toBe(running.id);
    expect(await ok('list', { kind, scope: 'platform' })).toEqual(page);
    expect(ids(await ok<Page>('list', { kind, state: 'running' }))).toEqual([running.id]);
    expect(ids(await ok<Page>('list', { kind, state: 'draft' }))).toEqual([]);
    expect(look.calls).toBe(0);
  });

  it('with a tenant means that tenant alone: full rows, after the record', async () => {
    const testId = await create('tenant', { name: 'Of this tenant' });
    const strange = await plantTest(other);
    look.calls = 0;
    const page = await ok<Page>('list', { tenantId: mine.tenantId.toUpperCase() });
    expect(look.calls).toBe(1);
    expect(page.rows[0]).toEqual({
      scope: 'tenant',
      id: testId,
      kind: KINDS.tenant,
      subject: expect.any(String),
      name: 'Of this tenant',
      state: 'draft',
      outcome: null,
      shares: { a: 9000, b: 1000 },
      rev: 1,
      createdAt: expect.any(String),
      startedAt: null,
      endedAt: null,
    });
    expect(ids(page)).not.toContain(strange);
    expect(ids(await ok<Page>('list', { tenantId: other.tenantId, scope: 'tenant' }))).toEqual([
      strange,
    ]);
    const drafts = await ok<Page>('list', { tenantId: mine.tenantId, state: 'draft' });
    expect(new Set(drafts.rows.map((r) => r.state))).toEqual(new Set(['draft']));
    expect(await ok('list', { tenantId: mine.tenantId, kind: 'nobody' })).toEqual({
      rows: [],
      nextCursor: null,
    });
    // A tenant without the feature is still read.
    expect(ids(await ok<Page>('list', { tenantId: without.tenantId }))).toEqual([]);
  });

  it('with the scope tenant alone means the index of all tenants: codes only, no record', async () => {
    const kind = `index.k${RUN}`;
    const rows = [mine.tenantId, other.tenantId].map((tenantId, n) => ({
      tenantId,
      testId: newId(),
      updatedAt: second(n),
    }));
    for (const { tenantId, testId, updatedAt } of rows) {
      await sql(
        `insert into platform.experiment_index (tenant_id, test_id, kind, state, rev, updated_at)
         values ($1::uuid, $2::uuid, $3, 'running', 2, $4::timestamptz)`,
        [tenantId, testId, kind, updatedAt],
      );
    }
    const page = await ok<Page>('list', { scope: 'tenant', kind });
    expect(page).toEqual({
      rows: rows.reverse().map((row) => ({
        scope: 'index',
        ...row,
        kind,
        state: 'running',
        outcome: null,
        rev: 2,
      })),
      nextCursor: null,
    });
    expect(await ok('list', { scope: 'tenant', kind, state: 'ended' })).toMatchObject({ rows: [] });
    expect(look.calls).toBe(0);
  });

  it('has at most 50 rows and the 51st on the next page, whatever their time', async () => {
    const kind = `page.k${RUN}`;
    const [tenantTest] = await Promise.all([
      plantTest(mine, { kind }),
      storedPlatformTest({ kind }),
    ]);
    await copyTest(mine, tenantTest, 50);
    // Copies of one row, so all 51 have one time and the id decides.
    await sql(
      `insert into platform.experiments
       select r.* from platform.experiments e
        cross join generate_series(1, 50) i
        cross join lateral jsonb_populate_record(null::platform.experiments,
          to_jsonb(e) || jsonb_build_object('id', gen_random_uuid(), 'subject', i::text)) r
        where e.kind = $1`,
      [kind],
    );
    made.push(
      ...(
        await sql<{ id: string }>('select id from platform.experiments where kind = $1', [kind])
      ).map((r) => r.id),
    );
    await sql(
      `insert into platform.experiment_index (tenant_id, test_id, kind, state, rev)
       select $1::uuid, gen_random_uuid(), $2, 'running', 2 from generate_series(1, 51)`,
      [mine.tenantId, kind],
    );
    const lists = [{}, { tenantId: mine.tenantId }, { scope: 'tenant' }];
    const cursors: string[] = [];
    for (const which of lists) {
      const first = await ok<Page>('list', { ...which, kind });
      expect(first.rows).toHaveLength(50);
      const next = await ok<Page>('list', { ...which, kind, cursor: first.nextCursor });
      expect(next.rows).toHaveLength(1);
      expect(next.nextCursor).toBeNull();
      expect(new Set([...ids(first), ...ids(next)]).size).toBe(51);
      cursors.push(first.nextCursor as string);
    }
    expect((await owner.call('experiments.list', { limit: 51 })).status).toBe(400);
    // Each cursor is good for its own list alone.
    look.calls = 0;
    for (const [i, which] of lists.entries()) {
      for (const [j, cursor] of cursors.entries()) {
        if (i === j) continue;
        expect(await refused('list', { ...which, kind, cursor }), `${i} ${j}`).toEqual([
          'VALIDATION',
          'cursor invalid_cursor',
        ]);
      }
    }
    expect(look.calls).toBe(0);
  });

  it('refuses the platform with a tenant, an unknown tenant, and malformed input', async () => {
    const { tenantId } = mine;
    expect(await refused('list', { scope: 'platform', tenantId })).toEqual([
      'VALIDATION',
      'scope wrong_home',
    ]);
    expect(await refused('list', { tenantId: 'x', kind: 'A\u0000', cursor: 'x' })).toEqual([
      'VALIDATION',
      'tenantId invalid_id',
      'kind format',
      'cursor invalid_cursor',
    ]);
    expect(await refused('list', { tenantId: newId() })).toEqual(['NOT_FOUND']);
    expect(look.calls).toBe(0);
  });
});

describe('the record of a look', () => {
  it('is written by each of the three reads, once a day', async () => {
    const me = newId();
    const app = adminTestApp({ session: sessionOf('support', me) });
    const testId = await create('tenant');
    const { tenantId } = mine;
    look.calls = 0;
    await ok('get', { testId, tenantId }, app);
    await ok('events', { testId, tenantId }, app);
    await ok('list', { tenantId }, app);
    expect(look.calls).toBe(3);
    const noted = await sql(
      `select target from platform.staff_audit
        where staff_id = $1::uuid and action = 'experiments.staff_read'`,
      [me],
    );
    expect(noted).toEqual([{ target: `tenant:${tenantId}` }]);
  });

  it('that cannot be written answers nothing of the test', async () => {
    const name = `Name ${RUN}`;
    const testId = await create('tenant', { name });
    const { tenantId } = mine;
    look.fails = true;
    for (const [procedure, input] of [
      ['list', { tenantId }],
      ['get', { testId, tenantId }],
      ['events', { testId, tenantId }],
    ] as const) {
      const { status, data } = await owner.call(`experiments.${procedure}`, input);
      expect(status, procedure).toBe(500);
      const said = JSON.stringify(data);
      for (const part of [RUN, testId, 'draft', 'created', KINDS.tenant]) {
        expect(said, procedure).not.toContain(part);
      }
    }
    // What is no tenant's test needs no record.
    await ok('list', { limit: 1 });
    await ok('list', { scope: 'tenant', limit: 1 });
  });
});

describe('a tenant without the feature', () => {
  it('gets no test and starts none, but its tests are read and stopped', async () => {
    const { tenantId } = without;
    const off = ['CONFLICT', 'feature_off'];
    expect(await refused('create', { ...inputOf(KINDS.tenant), tenantId })).toEqual(off);
    const testId = await plantTest(without);
    expect(await refused('start', { testId, tenantId, rev: 2 })).toEqual(off);
    expect(await ok('get', { testId, tenantId })).toMatchObject({ id: testId, state: 'running' });
    expect(await ok('stop', { testId, tenantId, reason: REASON })).toEqual({ rev: 3 });
  });
});

describe('who may', () => {
  const writes = async (): Promise<[string, Json][]> => {
    const testId = await create('platform');
    return [
      ['create', inputOf(KINDS.platform)],
      ['start', { testId, rev: 1 }],
      ['setShares', { testId, shares: { a: 5000, b: 5000 } }],
      ['stop', { testId, reason: REASON }],
      ['switch', { scope: `kind:who.k${RUN}`, off: true, reason: REASON }],
    ];
  };

  it('support reads, and is refused every write with no audit row', async () => {
    const written: StaffAuditEntry[] = [];
    const support = adminTestApp({
      session: sessionOf('support', newId()),
      audit: async (entry) => void written.push(entry),
    });
    const calls = await writes();
    const testId = calls[1]?.[1].testId;
    for (const [name, input] of calls) {
      expect(await refused(name, input, support), name).toEqual(['FORBIDDEN']);
    }
    expect(await ok('get', { testId }, support)).toMatchObject({ state: 'draft', rev: 1 });
    await ok('events', { testId }, support);
    await ok('list', {}, support);
    expect(written).toEqual([]);
    const scope = `kind:who.k${RUN}`;
    expect(
      await sql('select 1 from platform.experiment_switches where scope = $1', [scope]),
    ).toEqual([]);
  });

  it('a role with experiments.manage and no experiments.limits makes every write', async () => {
    const manager = adminTestApp({
      session: sessionOf('manager', newId()),
      rolePermissions: () => ['experiments.manage'],
    });
    for (const [name, input] of await writes()) {
      const { testId } = await ok(name, input, manager);
      if (name === 'create') made.push(testId as string);
    }
    scopes.push(`kind:who.k${RUN}`);
    expect(await refused('list', {}, manager)).toEqual(['FORBIDDEN']);
  });
});

describe('switch', () => {
  const kind = `off.k${RUN}`;
  const isOff = (k: string, tenantId: string | null) =>
    platformApi('client').experiment_off(k, tenantId);
  async function turn(scope: string, off: boolean, app: App = owner) {
    scopes.push(scope.toLowerCase());
    return ok('switch', { scope, off, reason: `  ${REASON} ` }, app);
  }

  it('switches one kind off and on again, and no neighbour', async () => {
    const me = newId();
    const app = adminTestApp({ session: sessionOf('owner', me) });
    const scope = `kind:${kind}`;
    expect(await turn(scope, true, app)).toEqual({
      scope,
      tenantId: null,
      off: true,
      reason: REASON,
      setBy: me,
      at: expect.any(String),
    });
    expect(await isOff(kind, null)).toBe(true);
    expect(await isOff(kind, mine.tenantId)).toBe(true);
    expect(await isOff(`${kind}x`, mine.tenantId)).toBe(false);
    expect(await turn(scope, false, app)).toMatchObject({ off: false });
    expect(await isOff(kind, null)).toBe(false);
    // The row stays.
    expect(
      await sql('select off, reason from platform.experiment_switches where scope = $1', [scope]),
    ).toEqual([{ off: false, reason: REASON }]);
    const rows = await staffAudit(me);
    expect(rows.map((r) => [r.action, r.target, r.detail.reason])).toEqual([
      ['experiments.switch', `experiment_switch:${scope}`, REASON],
      ['experiments.switch', `experiment_switch:${scope}`, REASON],
    ]);
  });

  it('switches one tenant off and on again, and no neighbour', async () => {
    const { tenantId } = mine;
    expect(await turn(`tenant:${tenantId.toUpperCase()}`, true)).toMatchObject({
      scope: `tenant:${tenantId}`,
      tenantId,
      off: true,
    });
    expect(await isOff(kind, tenantId)).toBe(true);
    expect(await isOff(kind, other.tenantId)).toBe(false);
    expect(await isOff(kind, null)).toBe(false);
    await turn(`tenant:${tenantId}`, false);
    expect(await isOff(kind, tenantId)).toBe(false);
  });

  it('takes 8 calls for one tenant at once, and says what the row says', async () => {
    const scope = `tenant:${other.tenantId}`;
    const answers = await Promise.all(
      Array.from({ length: 8 }, (_, n) => turn(scope, n % 2 === 0)),
    );
    const [row] = await sql<{ off: boolean }>(
      'select off from platform.experiment_switches where scope = $1',
      [scope],
    );
    expect(answers.map((a) => a.off)).toEqual([true, false, true, false, true, false, true, false]);
    expect(await isOff(kind, other.tenantId)).toBe(row?.off);
    await turn(scope, false);
    expect(await isOff(kind, other.tenantId)).toBe(false);
  }, 30_000);

  it('switches everything off and on again', async () => {
    // Asked inside the transaction that is rolled back: committed, it would switch testing off for
    // the files that run beside this one. The function is the one `platformApi('client')` calls.
    // Its audit rows are not kept: the app writes each once more on a connection of its own, which
    // would wait for this transaction.
    const app = adminTestApp({ session: sessionOf('owner'), audit: async () => {} });
    await withConn('admin', 'platform', async (c) => {
      const answers = async () => {
        const [row] = await c.query<{ any: boolean; tenant: boolean }>(
          `select platform_api.experiment_off($1::text, null) as any,
                  platform_api.experiment_off($1::text, $2::uuid) as tenant`,
          [kind, mine.tenantId],
        );
        return [row?.any, row?.tenant];
      };
      await c.query('begin');
      shared.tx = c;
      try {
        await turn('all', false, app);
        expect(await answers()).toEqual([false, false]);
        expect(await turn('all', true, app)).toMatchObject({
          scope: 'all',
          tenantId: null,
          off: true,
        });
        expect(await answers()).toEqual([true, true]);
        await turn('all', false, app);
        expect(await answers()).toEqual([false, false]);
      } finally {
        shared.tx = null;
        await c.query('rollback');
        scopes.splice(0, scopes.length, ...scopes.filter((scope) => scope !== 'all'));
      }
    });
  });

  it('refuses a scope that is none, a reason too short or too long, and an unknown tenant', async () => {
    const tries = (scope: string, reason = REASON) =>
      refused('switch', { scope, off: true, reason });
    const bad = ['', 'All', 'kind:', 'kind:A', `kind:${'k'.repeat(81)}`, 'tenant:x', newId()];
    for (const scope of bad)
      expect(await tries(scope), scope).toEqual(['VALIDATION', 'scope format']);
    expect(await tries(`kind:${kind}`, 'no')).toEqual(['VALIDATION', 'reason length']);
    expect(await tries(`kind:${kind}`, 'r'.repeat(501))).toEqual(['VALIDATION', 'reason length']);
    const me = newId();
    const app = adminTestApp({ session: sessionOf('owner', me) });
    const scope = `tenant:${newId()}`;
    expect(await refused('switch', { scope, off: true, reason: REASON }, app)).toEqual([
      'NOT_FOUND',
    ]);
    expect(await staffAudit(me)).toEqual([]);
  });

  it('leaves no switch of a tenant that is being deleted: it waits, and finds none', async () => {
    const { tenantId } = await createTestTenant();
    const scope = `tenant:${tenantId}`;
    let answer: Promise<string[]> = Promise.resolve([]);
    await deleteTenant(tenantId, async (tx) => {
      const [own] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
      answer = refused('switch', { scope, off: true, reason: REASON });
      answer.catch(() => {});
      await expect
        .poll(
          () =>
            // Not an index built concurrently by another file, which waits for every open one.
            sql(
              `select 1 from pg_locks
                where not granted and locktype <> 'virtualxid' and $1::int = any(pg_blocking_pids(pid))`,
              [own?.pid],
            ),
          { timeout: 20_000, interval: 20 },
        )
        .toHaveLength(1);
    });
    expect(await answer).toEqual(['NOT_FOUND']);
    expect(
      await sql('select 1 from platform.experiment_switches where scope = $1', [scope]),
    ).toEqual([]);
  });
});

it('the content of a version is in no staff audit row, no index row and no list over all tenants', async () => {
  // The cases above made tests with the mark in both homes; one more of a tenant, started.
  const testId = await create('tenant');
  await ok('start', { testId, tenantId: mine.tenantId, rev: 1 });
  expect(JSON.stringify(await ok('get', { testId, tenantId: mine.tenantId }))).toContain(MARK);
  expect(
    await sql(
      'select detail from platform.staff_audit x where staff_id = $1::uuid and x::text like $2',
      [staffId, `%${MARK}%`],
    ),
  ).toEqual([]);
  expect(
    await sql('select 1 from platform.experiment_index x where x::text like $1', [`%${MARK}%`]),
  ).toEqual([]);
  let cursor: string | null = null;
  let seen = false;
  do {
    const page: { rows: Json[]; nextCursor: string | null } = await ok('list', {
      scope: 'tenant',
      kind: KINDS.tenant,
      ...(cursor === null ? {} : { cursor }),
    });
    expect(JSON.stringify(page)).not.toContain(MARK);
    seen ||= page.rows.some((row) => row.testId === testId);
    cursor = page.nextCursor;
  } while (cursor !== null && !seen);
  expect(seen).toBe(true);
});
