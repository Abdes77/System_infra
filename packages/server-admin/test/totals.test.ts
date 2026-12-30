// `totalsRollups.*` of the staff API (TS9BS11, docs/design/part-32.md 4.3 "Staff"): which stored
// totals a tenant has and how they are doing, adding one by hand, rebuilding one and switching one
// off or on. Real staff sessions, tenants with a published configuration, and the real jobs that
// build and delete what a write queues. Only the named tenant is read and written, every write
// leaves the tenant's and the staff audit row, and no answer, audit row or event holds a record
// value.

import { toSchemaView } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { commitChange, getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { jobEvent } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import type { RecordTypeDef } from '@erp/records';
import { type StoredRollup, setRollupState, storedRollups } from '@erp/records/rollup-maintenance';
import { planRollups } from '@erp/records/rollup-plan';
import { publishedConfigOf, registerServerJobs } from '@erp/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  buildAll,
  definition,
  putRecords,
  record,
  startRollup,
  underLock,
} from '../../records/test/rollup/support.ts';
import { adminTestApp, type StaffTestSession, signInStaff, staffApp } from '../src/testing.ts';
import { useOwnDatabase } from './staff-tasks/beside.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
useOwnDatabase();
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const staff = staffApp();
const ACTOR = { userId: null, staffId: null, requestId: 'totals-staff-test' };
const en = (text: string) => ({ en: text });

// ---------- the configuration: the same ids in every tenant ----------

const DEAL = newId();
/** Three more types with a choice and a yes/no field each, for the limit per tenant. */
const MORE = [newId(), newId(), newId()] as const;
const F = {
  status: newId(),
  region: newId(),
  flag: newId(),
  due: newId(),
  at: newId(),
  amount: newId(),
  hours: newId(),
  note: newId(),
  score: newId(),
};
const OTHER = MORE.map(() => ({ status: newId(), flag: newId() }));

const recordType = (id: string, key: string) => ({
  id,
  kind: 'record_type',
  key,
  rev: 1,
  body: { name: en(key), pluralName: en(key), storage: 'json' },
});
const field = (id: string, typeId: string, key: string, type: string, more: object = {}) => ({
  id,
  kind: 'field',
  key: `x_${key}`,
  rev: 1,
  body: { typeId, type, name: en(key), order: 1, ...more },
});
const options = (...ids: string[]) => ({ options: ids.map((id) => ({ id, label: en(id) })) });

/** Marker texts and numbers: what records hold and no staff answer, audit row or event may. */
const MARK = {
  status: 'markerstatus',
  region: 'markerregion',
  due: '2031-07-19',
  amount: 918_273_645,
  hours: 777_123,
};
const MARKERS = [
  MARK.status,
  MARK.region,
  MARK.due,
  String(MARK.amount),
  String(MARK.amount * 3),
  String(MARK.hours),
  String(MARK.hours * 3),
];

const OBJECTS = [
  recordType(DEAL, 'x_deal'),
  field(F.status, DEAL, 'status', 'choice', options(MARK.status, 'won')),
  field(F.region, DEAL, 'region', 'text'),
  field(F.flag, DEAL, 'flag', 'boolean'),
  field(F.due, DEAL, 'due', 'date'),
  field(F.at, DEAL, 'at', 'dateTime'),
  field(F.amount, DEAL, 'amount', 'money'),
  field(F.hours, DEAL, 'hours', 'number'),
  field(F.note, DEAL, 'note', 'longText'),
  field(F.score, DEAL, 'score', 'number', { computed: { formula: 'x_hours * 2' } }),
  ...MORE.flatMap((id, i) => {
    const own = OTHER[i] as (typeof OTHER)[number];
    return [
      recordType(id, `x_more${i}`),
      field(own.status, id, `status${i}`, 'choice', options('a', 'b')),
      field(own.flag, id, `flag${i}`, 'boolean'),
    ];
  }),
];

// ---------- tenants and calls ----------

const tenants: string[] = [];
let owner: StaffTestSession;
let support: StaffTestSession;

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  owner = await signInStaff('owner');
  support = await signInStaff('support');
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.features (key) values ('core'), ('totals.rollups')
       on conflict do nothing`,
    ),
  );
}, 60_000);
afterAll(async () => {
  await closeJobsHarness();
  for (const id of tenants) await purgeTenant(id);
  resetJobs();
}, 120_000);

interface Workspace {
  tenantId: string;
  db: TenantDb;
  deal: RecordTypeDef;
}

/** Gives the tenant the feature `totals.rollups`, or takes it. */
async function setKey(tenantId: string, on: boolean): Promise<void> {
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1::uuid, $2::text::jsonb)
       on conflict (tenant_id) do update set features = excluded.features`,
      [tenantId, JSON.stringify({ core: true, 'totals.rollups': on })],
    ),
  );
}

/** A tenant with the configuration, the feature `totals.rollups` (or not) and `records` records. */
async function workspace({ key = true, records = 0 } = {}): Promise<Workspace> {
  const { tenantId } = await createTestTenant();
  tenants.push(tenantId);
  await setKey(tenantId, key);
  const db = getTenantDb(tenantId);
  await commitVersion(db, ACTOR, {
    source: 'provision',
    expectedVersion: null,
    pins: [],
    doc: { schemaVersion: 1, objects: OBJECTS },
  } as Parameters<typeof commitVersion>[2]);
  const deal = toSchemaView(await publishedConfigOf(tenantId)).types.find((t) => t.id === DEAL);
  if (!deal) throw new Error('the type is not published');
  if (records > 0) {
    await putRecords(
      db,
      deal,
      Array.from({ length: records }, () =>
        record({
          x_status: MARK.status,
          x_region: MARK.region,
          x_flag: true,
          x_due: MARK.due,
          x_amount: { amount: MARK.amount, currency: 'EUR' },
          x_hours: MARK.hours,
        }),
      ),
    );
  }
  return { tenantId, db, deal };
}

interface Listed {
  id: string;
  typeId: string;
  typeKey: string | null;
  dateField: string | null;
  grain: string;
  dims: string[];
  measures: string[];
  source: string;
  state: string;
  reason: string | null;
  rowCount: number;
  memberCount: number;
  syncedAt: string | null;
  checkedAt: string | null;
  createdAt: string;
}
type Answer = { feature: boolean; rollups: Listed[] };

/** Every answer of the staff API the tests saw, as text (`staff-no-values:`). */
const answers: string[] = [];

async function call(procedure: string, input: unknown, cookie = owner.cookie) {
  const res = await staff.call(`totalsRollups.${procedure}`, input, cookie);
  answers.push(JSON.stringify(res.data ?? null));
  return res;
}

async function ok<T>(procedure: string, input: unknown, cookie = owner.cookie): Promise<T> {
  const res = await call(procedure, input, cookie);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data as T;
}

const list = (w: Workspace) => ok<Answer>('tenant', { tenantId: w.tenantId });

interface Definition {
  typeId?: string;
  dateField?: string | null;
  dims?: string[];
  measures?: string[];
}
const requestOf = (w: Workspace, d: Definition = {}) => ({
  tenantId: w.tenantId,
  typeId: DEAL,
  dateField: null,
  dims: [],
  measures: [],
  ...d,
});
const create = async (w: Workspace, d: Definition = {}) =>
  (await ok<{ id: string }>('create', requestOf(w, d))).id;
const rebuild = async (w: Workspace, rollupId: string) =>
  (await ok<{ id: string }>('rebuild', { tenantId: w.tenantId, rollupId })).id;
const setEnabled = (w: Workspace, rollupId: string, enabled: boolean) =>
  ok('setEnabled', { tenantId: w.tenantId, rollupId, enabled });

/** The status and, for `VALIDATION`, the issues or the reason of a `CONFLICT`. */
async function refusal(procedure: string, input: unknown, cookie = owner.cookie) {
  const res = await call(procedure, input, cookie);
  const data = (res.data as { data?: { issues?: unknown; reason?: unknown } } | null)?.data;
  return { status: res.status, ...(data ?? {}) };
}
const invalid = (path: string, code = 'invalid') => ({ status: 422, issues: [{ path, code }] });
const exists = { status: 409, reason: 'exists' };

const stored = (w: Workspace): Promise<StoredRollup[]> => w.db.read((tx) => storedRollups(tx));
const rollup = async (w: Workspace, id: string) =>
  (await stored(w)).find((r) => r.id === id) as StoredRollup;
const jobs = (w: Workspace) => runJobsUntilIdle({ tenantIds: [w.tenantId] });

/** Rows of a tenant table pair (the log before and after its move), as the admin role reads them. */
async function logRows(w: Workspace, tables: readonly string[]) {
  return withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [w.tenantId]);
    const found: Record<string, unknown>[] = [];
    for (const table of tables) found.push(...(await c.query(`select * from ${table}`)));
    await c.query('rollback');
    return found;
  });
}
const auditRows = async (w: Workspace) =>
  (await logRows(w, ['tenant.audit_log', 'tenant.audit_log_v2'])).filter((r) =>
    String(r.action).startsWith('totalsRollups.'),
  );
const eventRows = (w: Workspace) => logRows(w, ['tenant.outbox', 'tenant.outbox_v2']);
const queued = async (w: Workspace) =>
  (await eventRows(w)).filter((r) => r.topic === 'job.totals.sync').length;
const staffRows = (w: Workspace) =>
  withConn('migrator', 'platform', (c) =>
    c.query<{ staff_id: string; action: string; target: string; detail: Record<string, unknown> }>(
      `select staff_id::text as staff_id, action, target, detail from platform.staff_audit
        where target = $1 and action like 'totalsRollups.%' order by at, id`,
      [`tenant:${w.tenantId}`],
    ),
  );

/** Everything a refused call must leave as it was. */
const snapshot = async (w: Workspace) => ({
  rollups: (await stored(w)).map((r) => ({ ...r, cursorTxid: String(r.cursorTxid) })),
  audit: (await auditRows(w)).length,
  staff: (await staffRows(w)).length,
  queued: await queued(w),
});

/** The definitions the daily plan would create next to what is stored. */
const planned = async (w: Workspace, dims: string[]) =>
  planRollups({
    types: [w.deal],
    shapes: [{ typeId: DEAL, dateField: null, dims, measures: [] }],
    roles: [],
    existing: await stored(w),
  }).create;

// ---------- the tests ----------

describe('totalsRollups.tenant', () => {
  it('staff-list: lists every rollup of the tenant, oldest first, with its type key, state, counts and times', async () => {
    const w = await workspace({ records: 3 });
    expect(await list(w)).toEqual({ feature: true, rollups: [] });
    const first = await create(w, { dateField: F.due, dims: [F.status], measures: [F.amount] });
    const gone = await startRollup(w.db, { ...definition(w.deal), typeId: newId() });
    const before = await list(w);
    expect(before.rollups.map((r) => r.id)).toEqual([first, gone]);
    expect(before.rollups[0]).toEqual({
      id: first,
      typeId: DEAL,
      typeKey: 'x_deal',
      dateField: F.due,
      grain: 'day',
      dims: [F.status],
      measures: [F.amount],
      source: 'staff',
      state: 'building',
      reason: null,
      rowCount: 0,
      memberCount: 0,
      syncedAt: null,
      checkedAt: null,
      createdAt: (await rollup(w, first)).createdAt.toISOString(),
    });
    // A type that is not in the published configuration has no key.
    expect(before.rollups[1]).toMatchObject({ typeKey: null, source: 'plan', grain: 'none' });

    await jobs(w);
    const after = (await list(w)).rollups.find((r) => r.id === first);
    expect(after).toMatchObject({ state: 'live', memberCount: 3, rowCount: 1 });
    expect(after?.syncedAt).toBe((await rollup(w, first)).syncedAt?.toISOString());
  }, 60_000);

  it('staff-list: says whether the tenant has the feature, and refuses an unknown tenant', async () => {
    const w = await workspace({ key: false });
    expect(await list(w)).toEqual({ feature: false, rollups: [] });
    expect(await refusal('tenant', { tenantId: newId() })).toEqual({ status: 404 });
    expect(await refusal('tenant', { tenantId: 'x' })).toEqual(invalid('tenantId', 'invalid_id'));
  }, 60_000);
});

describe('totalsRollups.create', () => {
  it('staff-create: stores a staff definition with the grain of its date field, which the queued job builds', async () => {
    const w = await workspace({ records: 3 });
    const made = [
      await create(w, { dims: [F.region, F.status], measures: [F.hours, F.amount] }),
      await create(w, { dateField: F.at }),
      await create(w, { dateField: 'createdAt', dims: ['ownerId'] }),
      await create(w, { dateField: F.due, dims: [F.flag] }),
    ];
    const rows = await stored(w);
    expect(rows.map((r) => r.id)).toEqual(made);
    expect(rows.map((r) => [r.source, r.state, r.grain])).toEqual([
      ['staff', 'building', 'none'],
      ['staff', 'building', 'hour'],
      ['staff', 'building', 'hour'],
      ['staff', 'building', 'day'],
    ]);
    // Stored as the plan stores them, so an equal planned definition is the same one.
    expect(rows[0]?.dims).toEqual([F.region, F.status].sort());
    expect(rows[0]?.measures).toEqual([F.hours, F.amount].sort());
    expect(rows[0]?.defHash).toBe(
      definition(w.deal, {
        dims: [F.region, F.status].sort(),
        measures: [F.hours, F.amount].sort(),
      }).defHash,
    );
    expect(await queued(w)).toBe(4);

    await jobs(w);
    expect((await stored(w)).map((r) => [r.state, r.memberCount])).toEqual(
      made.map(() => ['live', 3]),
    );
  }, 60_000);

  it('staff-create: a tenant without the feature may be prepared; nothing is built and the daily check switches it off', async () => {
    const w = await workspace({ key: false, records: 3 });
    const id = await create(w, { dims: [F.status] });
    await jobs(w);
    expect(await rollup(w, id)).toMatchObject({ state: 'building', memberCount: 0 });
    await queueJob(w, 'totals.check');
    await jobs(w);
    expect(await rollup(w, id)).toMatchObject({ state: 'disabled', reason: 'feature_off' });
  }, 60_000);

  it('staff-create-refused: names the first member the record type does not allow, and writes nothing', async () => {
    const w = await workspace();
    const before = await snapshot(w);
    const elsewhere = OTHER[0] as (typeof OTHER)[number];
    const cases: [Definition, string][] = [
      [{ typeId: newId() }, 'typeId'],
      [{ typeId: 'no id' }, 'typeId'],
      // Fields of another type, of no type, and names that are no field.
      [{ dims: [elsewhere.status] }, 'dims.0'],
      [{ dims: [F.status, elsewhere.flag] }, 'dims.1'],
      [{ measures: [elsewhere.flag] }, 'measures.0'],
      [{ dateField: elsewhere.status }, 'dateField'],
      [{ dims: ['constructor'] }, 'dims.0'],
      [{ dims: ['__proto__'] }, 'dims.0'],
      [{ dims: ['id'] }, 'dims.0'],
      // A computed field is in no stored total.
      [{ dims: [F.score] }, 'dims.0'],
      [{ measures: [F.hours, F.score] }, 'measures.1'],
      [{ dateField: F.score }, 'dateField'],
      // A field of the wrong class.
      [{ dims: [F.note] }, 'dims.0'],
      [{ measures: [F.region] }, 'measures.0'],
      [{ dateField: F.status }, 'dateField'],
      // Twice the same, and too many.
      [{ dims: [F.status, F.status] }, 'dims.1'],
      [{ measures: [F.hours, F.hours] }, 'measures.1'],
      [{ dims: [F.status, F.region, F.flag, F.due, 'ownerId'] }, 'dims'],
      [{ measures: Array.from({ length: 11 }, () => F.hours) }, 'measures'],
      // The first wrong member, in the order of the input.
      [{ dateField: F.note, dims: [F.score] }, 'dateField'],
      [{ dims: [F.score], measures: [F.score] }, 'dims.0'],
    ];
    for (const [d, path] of cases) {
      expect(await refusal('create', requestOf(w, d)), JSON.stringify(d)).toEqual(invalid(path));
    }
    expect(await refusal('create', { ...requestOf(w), tenantId: 'x' })).toEqual(
      invalid('tenantId', 'invalid_id'),
    );
    expect(await refusal('create', { ...requestOf(w), tenantId: newId() })).toEqual({
      status: 404,
    });
    expect(await snapshot(w)).toEqual(before);
  }, 60_000);

  it('staff-create-refused: a definition an active rollup has is CONFLICT, whatever the order of its members', async () => {
    const w = await workspace();
    await create(w, { dims: [F.status, F.region], measures: [F.amount, F.hours] });
    await startRollup(w.db, definition(w.deal, { dims: [F.flag] }));
    const before = await snapshot(w);
    const same = { dims: [F.region, F.status], measures: [F.hours, F.amount] };
    expect(await refusal('create', requestOf(w, same))).toEqual(exists);
    // Also one the plan made.
    expect(await refusal('create', requestOf(w, { dims: [F.flag] }))).toEqual(exists);
    expect(await snapshot(w)).toEqual(before);
  }, 60_000);

  it('staff-create-refused: at most 8 active rollups per type and 24 per tenant', async () => {
    const w = await workspace();
    const eight = (status: string, flag: string) => [
      [],
      [status],
      [flag],
      ['ownerId'],
      [status, flag],
      [status, 'ownerId'],
      [flag, 'ownerId'],
      [status, flag, 'ownerId'],
    ];
    const made: string[] = [];
    for (const dims of eight(F.status, F.flag)) made.push(await create(w, { dims }));
    const ninth = requestOf(w, { dims: [F.region] });
    expect(await refusal('create', ninth)).toEqual(invalid('typeId'));
    // A duplicate is told as such even at the limit.
    expect(await refusal('create', requestOf(w, { dims: [F.flag] }))).toEqual(exists);

    for (const i of [0, 1]) {
      const own = OTHER[i] as (typeof OTHER)[number];
      for (const dims of eight(own.status, own.flag)) {
        await create(w, { typeId: MORE[i] as string, dims });
      }
    }
    const before = await snapshot(w);
    expect(before.rollups).toHaveLength(24);
    expect(await refusal('create', requestOf(w, { typeId: MORE[2] }))).toEqual(invalid('tenantId'));
    expect(await snapshot(w)).toEqual(before);
    // A rollup that is switched off counts no more.
    await setEnabled(w, made[0] as string, false);
    await create(w, { typeId: MORE[2] });
  }, 120_000);
});

describe('totalsRollups.rebuild', () => {
  it('staff-rebuild: replaces a rollup by a new one with a new id, which the job builds while the old data goes', async () => {
    const w = await workspace({ records: 3 });
    const old = await startRollup(
      w.db,
      definition(w.deal, { dims: [F.status], measures: [F.amount] }),
    );
    await queueJob(w, 'totals.sync');
    await jobs(w);
    expect(await rollup(w, old)).toMatchObject({ state: 'live', memberCount: 3 });

    const made = await rebuild(w, old);
    expect(made).not.toBe(old);
    expect(await rollup(w, made)).toMatchObject({
      state: 'building',
      source: 'plan',
      dims: [F.status],
      measures: [F.amount],
      memberCount: 0,
    });
    expect(await rollup(w, old)).toMatchObject({ state: 'disabled', reason: 'rebuild' });
    await jobs(w);
    expect(await rollup(w, made)).toMatchObject({ state: 'live', memberCount: 3, rowCount: 1 });
    expect(await rollup(w, old)).toMatchObject({ memberCount: 0, rowCount: 0 });

    // The replaced row does not forbid the definition: switched off as unused, the plan makes it again.
    await underLock(w.db, made, (tx) => setRollupState(tx, [made], 'disabled', 'unused'));
    expect((await planned(w, [F.status])).length).toBe(1);
  }, 60_000);

  it('staff-rebuild: also one that is failed or switched off', async () => {
    const w = await workspace({ records: 3 });
    const failed = await create(w, { dims: [F.status] });
    await underLock(w.db, failed, (tx) => setRollupState(tx, [failed], 'failed', 'data'));
    const again = await rebuild(w, failed);
    expect(again).not.toBe(failed);
    await setEnabled(w, again, false);
    const third = await rebuild(w, again);
    await jobs(w);
    expect(await rollup(w, third)).toMatchObject({ state: 'live', memberCount: 3 });
    expect((await stored(w)).filter((r) => r.state === 'live')).toHaveLength(1);
  }, 60_000);

  it('staff-rebuild: an unknown id is NOT_FOUND, a type that is gone VALIDATION, an active equal one CONFLICT, and nothing changes', async () => {
    const w = await workspace({ records: 3 });
    const gone = await startRollup(w.db, { ...definition(w.deal), typeId: newId() });
    const off = await create(w, { dims: [F.status] });
    await jobs(w);
    // Switched off with its data still there, then the same definition again.
    await underLock(w.db, off, (tx) => setRollupState(tx, [off], 'disabled', 'staff'));
    await create(w, { dims: [F.status] });
    const before = await snapshot(w);
    for (const rollupId of [newId(), 'no id']) {
      expect(await refusal('rebuild', { tenantId: w.tenantId, rollupId })).toEqual({ status: 404 });
    }
    expect(await refusal('rebuild', { tenantId: w.tenantId, rollupId: gone })).toEqual(
      invalid('rollupId'),
    );
    expect(await refusal('rebuild', { tenantId: w.tenantId, rollupId: off })).toEqual(exists);
    expect(
      await refusal('setEnabled', { tenantId: w.tenantId, rollupId: off, enabled: true }),
    ).toEqual(exists);
    expect(await snapshot(w)).toEqual(before);
  }, 60_000);
});

describe('totalsRollups.setEnabled', () => {
  it('staff-switch: off deletes its data and keeps the plan from making it again; on rebuilds it under a new id', async () => {
    const w = await workspace({ records: 3 });
    const old = await create(w, { dims: [F.status] });
    await jobs(w);
    await setEnabled(w, old, false);
    expect(await rollup(w, old)).toMatchObject({ state: 'disabled', reason: 'staff' });
    await jobs(w);
    expect(await rollup(w, old)).toMatchObject({ memberCount: 0, rowCount: 0 });
    expect(await planned(w, [F.status])).toEqual([]);
    // Off again: nothing to do, and the reason stays.
    await setEnabled(w, old, false);
    expect(await rollup(w, old)).toMatchObject({ state: 'disabled', reason: 'staff' });

    await setEnabled(w, old, true);
    const made = (await stored(w)).filter((r) => r.state === 'building');
    expect(made).toHaveLength(1);
    expect(made[0]?.id).not.toBe(old);
    expect(made[0]).toMatchObject({ dims: [F.status], source: 'staff' });
    const id = made[0]?.id as string;
    // On again: it stays the rollup it is.
    await setEnabled(w, id, true);
    expect((await stored(w)).filter((r) => r.state === 'building').map((r) => r.id)).toEqual([id]);
    await jobs(w);
    expect(await rollup(w, id)).toMatchObject({ state: 'live', memberCount: 3 });
  }, 60_000);

  it('staff-switch: off holds for a rollup the plan switched off as unused', async () => {
    const w = await workspace({ records: 3 });
    const old = await startRollup(w.db, definition(w.deal, { dims: [F.status] }));
    await underLock(w.db, old, (tx) => setRollupState(tx, [old], 'disabled', 'unused'));
    expect(await planned(w, [F.status])).toHaveLength(1);

    await setEnabled(w, old, false);
    const rows = await stored(w);
    expect(rows.map((r) => [r.state, r.reason, r.dims])).toEqual([
      ['disabled', 'staff', [F.status]],
    ]);
    expect(rows[0]?.id).not.toBe(old);
    expect(await planned(w, [F.status])).toEqual([]);
    expect((await staffRows(w)).at(-1)?.detail).toMatchObject({ newRollupId: rows[0]?.id });
  }, 60_000);

  // TS9BS16 (reported by TS9BS11): the row staff switched off stays until its data is deleted.
  it('staff-switch: off, then on before the data is deleted: the old row does not hold the definition off once the newer rollup is gone', async () => {
    const w = await workspace({ records: 3 });
    const old = await startRollup(w.db, definition(w.deal, { dims: [F.status] }));
    await buildAll(w.db, old, w.deal);
    await setEnabled(w, old, false);
    await setEnabled(w, old, true);
    const [off, on] = await stored(w);
    expect([off?.id, off?.state, off?.reason, off?.memberCount]).toEqual([
      old,
      'disabled',
      'staff',
      3,
    ]);
    expect(on).toMatchObject({ state: 'building', dims: [F.status] });
    expect(await planned(w, [F.status])).toEqual([]);

    const next = on?.id as string;
    await underLock(w.db, next, (tx) => setRollupState(tx, [next], 'disabled', 'unused'));
    expect(await planned(w, [F.status])).toHaveLength(1);
    // Staff's "off" of the newer one is the last word again.
    await setEnabled(w, next, false);
    expect(await planned(w, [F.status])).toEqual([]);
  }, 60_000);

  it('staff-switch: off is the last word also when it is asked of the older row that says so already', async () => {
    const w = await workspace({ records: 3 });
    const old = await startRollup(w.db, definition(w.deal, { dims: [F.status] }));
    await buildAll(w.db, old, w.deal);
    await setEnabled(w, old, false);
    // Nothing newer: asked again, it changes nothing.
    await setEnabled(w, old, false);
    expect((await stored(w)).map((r) => r.id)).toEqual([old]);
    await setEnabled(w, old, true);
    const next = (await stored(w)).at(-1)?.id as string;
    await underLock(w.db, next, (tx) => setRollupState(tx, [next], 'disabled', 'unused'));
    expect(await planned(w, [F.status])).toHaveLength(1);

    await setEnabled(w, old, false);
    expect(await planned(w, [F.status])).toEqual([]);
    const rows = await stored(w);
    expect(rows.at(-1)).toMatchObject({ state: 'disabled', reason: 'staff', dims: [F.status] });
    // Once held off, asking the older row again stores no further one.
    await setEnabled(w, old, false);
    expect((await stored(w)).map((r) => r.id)).toEqual(rows.map((r) => r.id));
  }, 60_000);

  it('staff-switch: off holds when the feature comes back, and leaves the successor of a replaced rollup on', async () => {
    const w = await workspace({ key: false, records: 3 });
    const off = await create(w, { dims: [F.status] });
    const kept = await create(w, { dims: [F.flag] });
    await queueJob(w, 'totals.check');
    await jobs(w);
    expect((await stored(w)).map((r) => r.reason)).toEqual(['feature_off', 'feature_off']);
    await setEnabled(w, off, false);

    await setKey(w.tenantId, true);
    await queueJob(w, 'totals.plan');
    await jobs(w);
    const live = (await stored(w)).filter((r) => r.state === 'live');
    expect(live.map((r) => r.dims)).toEqual([[F.flag]]);
    expect(live[0]?.id).not.toBe(kept);

    // The rollup a rebuild replaced is off already: switching it off does not touch its successor.
    const first = live[0]?.id as string;
    const next = await rebuild(w, first);
    await setEnabled(w, first, false);
    expect(await rollup(w, next)).toMatchObject({ state: 'building' });
    expect(await rollup(w, first)).toMatchObject({ state: 'disabled', reason: 'rebuild' });
  }, 60_000);

  it('staff-switch: a rollup that a save switches off at the same moment is CONFLICT busy, and nothing is kept of the request', async () => {
    const w = await workspace();
    const id = await create(w, { dims: [F.status] });
    const before = await snapshot(w);
    // A save that changes a computed value takes no lock on the totals (`switchOffRollupsOf`).
    await withConn('admin', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [w.tenantId]);
      await c.query(
        `update tenant.totals_rollups set state = 'disabled', reason = 'config'
          where tenant_id = $1::uuid and id = $2::uuid`,
        [w.tenantId, id],
      );
      const [me] = await c.query<{ pid: number }>('select pg_backend_pid() as pid');
      const answer = refusal('setEnabled', { tenantId: w.tenantId, rollupId: id, enabled: false });
      const deadline = Date.now() + 8_000;
      for (;;) {
        const [row] = await c.query<{ n: number }>(
          `select count(*)::int as n from pg_locks
            where not granted and $1::int = any(pg_blocking_pids(pid))`,
          [me?.pid],
        );
        if (Number(row?.n) > 0) break;
        if (Date.now() > deadline) throw new Error('the request never waited for the save');
        await new Promise((r) => setTimeout(r, 25));
      }
      await c.query('commit');
      expect(await answer).toEqual({ status: 409, reason: 'busy' });
    });
    expect(await rollup(w, id)).toMatchObject({ state: 'disabled', reason: 'config' });
    const { audit, staff: kept, queued: sent } = before;
    expect(await snapshot(w)).toMatchObject({ audit, staff: kept, queued: sent });
    // Asked again, it holds: the daily plan does not bring the definition back.
    await setEnabled(w, id, false);
    expect(await planned(w, [F.status])).toEqual([]);
  }, 60_000);

  it('staff-switch: on is refused at the limit of the type, and an unknown id is NOT_FOUND', async () => {
    const w = await workspace();
    const off = await create(w, { dims: [F.region] });
    await setEnabled(w, off, false);
    for (const dims of [[], [F.status], [F.flag], ['ownerId'], [F.status, F.flag]]) {
      await create(w, { dims });
    }
    for (const dims of [[F.status, 'ownerId'], [F.flag, 'ownerId'], ['createdBy']]) {
      await create(w, { dims });
    }
    const before = await snapshot(w);
    expect(
      await refusal('setEnabled', { tenantId: w.tenantId, rollupId: off, enabled: true }),
    ).toEqual(invalid('rollupId'));
    for (const rollupId of [newId(), 'no id']) {
      for (const enabled of [true, false]) {
        expect(await refusal('setEnabled', { tenantId: w.tenantId, rollupId, enabled })).toEqual({
          status: 404,
        });
      }
    }
    expect(await snapshot(w)).toEqual(before);
  }, 60_000);
});

describe('who may, and what is kept of it', () => {
  it('staff-other-tenant: a rollup of another tenant is NOT_FOUND, and nothing of either changes', async () => {
    const a = await workspace({ records: 3 });
    const b = await workspace({ records: 3 });
    // The same definition in both, from the same configuration ids.
    const mine = await create(a, { dims: [F.status] });
    const theirs = await create(b, { dims: [F.status] });
    const off = await create(b, { dims: [F.flag] });
    await jobs(a);
    await jobs(b);
    await setEnabled(b, off, false);
    const before = [await snapshot(a), await snapshot(b)];
    for (const rollupId of [theirs, off]) {
      const ids = { tenantId: a.tenantId, rollupId };
      expect(await refusal('rebuild', ids)).toEqual({ status: 404 });
      expect(await refusal('setEnabled', { ...ids, enabled: false })).toEqual({ status: 404 });
      expect(await refusal('setEnabled', { ...ids, enabled: true })).toEqual({ status: 404 });
    }
    expect([await snapshot(a), await snapshot(b)]).toEqual(before);
    const listed = await list(a);
    expect(listed.rollups.map((r) => r.id)).toEqual([mine]);
    expect(JSON.stringify(listed)).not.toContain(theirs);
  }, 60_000);

  it('staff-support-refused: support may read and not write; without a session nothing answers', async () => {
    const w = await workspace();
    const id = await create(w, { dims: [F.status] });
    const writes: [string, unknown][] = [
      ['create', requestOf(w, { dims: [F.flag] })],
      ['rebuild', { tenantId: w.tenantId, rollupId: id }],
      ['setEnabled', { tenantId: w.tenantId, rollupId: id, enabled: false }],
    ];
    const before = await snapshot(w);
    expect((await ok<Answer>('tenant', { tenantId: w.tenantId }, support.cookie)).rollups).toEqual(
      (await list(w)).rollups,
    );
    for (const [procedure, input] of writes) {
      expect(await refusal(procedure, input, support.cookie), procedure).toEqual({ status: 403 });
    }
    for (const [procedure, input] of [['tenant', { tenantId: w.tenantId }], ...writes] as const) {
      expect((await call(procedure, input, '')).status, procedure).toBe(401);
    }
    const without = adminTestApp({
      session: { staffId: 'staff-1', roleKey: 'nobody', secondFactor: true },
      rolePermissions: () => ['usage.read'],
    });
    const refused = await without.call('totalsRollups.tenant', { tenantId: w.tenantId });
    expect(refused.status).toBe(403);
    expect(await snapshot(w)).toEqual(before);
    expect((await staffRows(w)).filter((r) => r.staff_id !== owner.staffId)).toEqual([]);
  }, 60_000);

  it("staff-audit: each write leaves the tenant's and the staff audit row with ids only and queues totals.sync; a read leaves none", async () => {
    const w = await workspace();
    const id = await create(w, { dims: [F.status], measures: [F.amount] });
    const next = await rebuild(w, id);
    await setEnabled(w, next, false);
    await setEnabled(w, next, true);
    await list(w);
    const last = (await stored(w)).find((r) => r.state === 'building')?.id as string;

    const tenant = await auditRows(w);
    const byTime = [...tenant].sort((x, y) => (String(x.id) < String(y.id) ? -1 : 1));
    expect(
      byTime.map((r) => [r.action, r.object_kind, r.object_id, r.actor_staff_id, r.actor_user_id]),
    ).toEqual(
      [
        ['totalsRollups.create', 'totals', w.tenantId],
        ['totalsRollups.rebuild', 'totals_rollup', id],
        ['totalsRollups.setEnabled', 'totals_rollup', next],
        ['totalsRollups.setEnabled', 'totals_rollup', next],
      ].map((row) => [...row, owner.staffId, null]),
    );
    expect(byTime.map((r) => r.detail)).toEqual([
      { rollupId: id, typeId: DEAL },
      { rollupId: id, newRollupId: next },
      { rollupId: next, enabled: false },
      { rollupId: next, enabled: true, newRollupId: last },
    ]);

    const rows = await staffRows(w);
    expect(rows.map((r) => [r.action, r.staff_id])).toEqual(
      ['create', 'rebuild', 'setEnabled', 'setEnabled'].map((name) => [
        `totalsRollups.${name}`,
        owner.staffId,
      ]),
    );
    expect(rows.map((r) => [r.detail.rollupId, r.detail.newRollupId])).toEqual([
      [id, undefined],
      [id, next],
      [next, undefined],
      [next, last],
    ]);
    expect(rows[0]?.detail.input).toEqual(requestOf(w, { dims: [F.status], measures: [F.amount] }));
    expect(await queued(w)).toBe(4);
  }, 60_000);

  it('staff-no-values: no answer, audit row or event holds a value of a record', async () => {
    const w = await workspace({ records: 3 });
    answers.length = 0;
    const id = await create(w, {
      dateField: F.due,
      dims: [F.status, F.region],
      measures: [F.amount, F.hours],
    });
    await jobs(w);
    // The values are in the stored rows the answers are about.
    const [row] = await logRows(w, ['tenant.totals_rollup_rows']);
    for (const value of [MARK.status, MARK.region, MARK.amount * 3, MARK.hours * 3]) {
      expect(JSON.stringify(row)).toContain(String(value));
    }
    await list(w);
    const next = await rebuild(w, id);
    await jobs(w);
    await setEnabled(w, next, false);
    await setEnabled(w, next, true);
    await jobs(w);
    await list(w);
    await refusal('create', requestOf(w, { dims: [F.score] }));
    expect(answers.length).toBeGreaterThan(6);
    const kept = [
      ...answers,
      JSON.stringify(await logRows(w, ['tenant.audit_log', 'tenant.audit_log_v2'])),
      JSON.stringify(await eventRows(w)),
      JSON.stringify(await staffRows(w)),
    ].join('\n');
    for (const marker of MARKERS) expect(kept).not.toContain(marker);
  }, 60_000);
});

/** Queues a tenant job as a change of the tenant does. */
async function queueJob(w: Workspace, job: string): Promise<void> {
  await commitChange(w.db, {
    actor: ACTOR,
    action: 'totalstest.enqueue',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => null,
    audit: () => ({}),
    events: () => [jobEvent(job, {})],
  });
}
