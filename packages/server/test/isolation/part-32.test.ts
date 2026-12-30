// K1, the stored totals of part 32 (docs/design/part-32.md 5.3, track TS9B): the ways into another
// tenant's stored totals that the generated cases do not try. Two tenants A and B publish the same
// configuration (one template: the same type and field ids), hold records with the same ids and
// different values, and have rollups with the same definitions and hashes, so nothing but the
// tenant tells their stored rows apart. They are built once; three of the tests only read or are
// refused, and the job test has a record type of its own.
//
// - two-tenants-one-template: what a member of each gets is their own live total, by session; plain
//   SQL as `erp_client` with A set reads, changes, deletes and adds nothing of B in the three tables;
// - sync-reads-own-log: B's change log names A's records; A's upkeep job applies none of them;
// - staff-ids: the staff procedures with A's tenant id and B's rollup id;
// - advice-holds-nothing: why a total was not stored is told in one word, to its author alone.
//
// Elsewhere (design 5.3): the tables' generated cases in `tables.test.ts`, the runs of the three jobs
// beside other tenants in `../isolation-jobs/totals.ts`.
import './faults.ts';
import { commitVersion } from '@erp/config/server';
import { AUDIT_LOG_SOURCE, getTenantDb, type SqlRunner, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant, withConn } from '@erp/db/testing';
import { runJob } from '@erp/jobs';
import { resetJobs } from '@erp/jobs/testing';
import { setUserRoles } from '@erp/permissions/server';
import type { RecordTypeDef, TotalsResult } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { totalsAdviceSchema } from '../../../api-contract/src/schemas/records.ts';
import { countOrCode, DENIED, inTenant } from '../../../db/test/contract/support.ts';
import { TOTALS_PLAN_FROM } from '../../../records/src/rollup/index.ts';
import { storeOf } from '../../../records/test/rollup/store-support.ts';
import {
  announce,
  buildAll,
  definition,
  putRecords,
  record,
  rollupOf,
  rowsOf,
  startRollup,
  type TestRecord,
  trace,
} from '../../../records/test/rollup/support.ts';
import { adminTestApp, useOwnDatabase } from '../../../server-admin/test/staff-tasks/beside.ts';
import { registerServerJobs, TOTALS_SYNC_JOB } from '../../src/index.ts';
import { seedTenant, signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { defaultSchemaOf } from '../../src/usage-sweep.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { callAs } from './api.ts';

vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);

useOwnDatabase();

const actor = { userId: null, staffId: null, requestId: 'k1-part-32' };
const en = (text: string) => ({ en: text });

// ---------- the configuration both tenants publish ----------

/**
 * `item` is what the reading tests ask about, `moved` the type of the job test. The others are there
 * for one advice each: `waiting` has a rollup that was never built, `behind` one with a change
 * nobody applied, `counted` is large and has none.
 */
const TYPE_KEYS = ['item', 'moved', 'waiting', 'behind', 'counted'] as const;
type TypeKey = (typeof TYPE_KEYS)[number];
const FIELDS = { region: 'text', due: 'date', hours: 'number', amount: 'money', score: 'number' };
type FieldKey = keyof typeof FIELDS;

const typeIds = Object.fromEntries(TYPE_KEYS.map((k) => [k, newId()])) as Record<TypeKey, string>;
const fieldIds = Object.fromEntries(
  TYPE_KEYS.map((t) => [t, Object.fromEntries(Object.keys(FIELDS).map((f) => [f, newId()]))]),
) as Record<TypeKey, Record<FieldKey, string>>;
const ITEM = typeIds.item;
const F = fieldIds.item;

const allow = { read: { allow: true } };
const everyType = Object.fromEntries(TYPE_KEYS.map((k) => [typeIds[k], allow]));
/** A rule on a field that is no dimension: stored totals cannot tell its records apart. */
const narrow = {
  ...everyType,
  [ITEM]: {
    read: {
      allow: true,
      when: { v: 1, root: { op: 'gte', left: { field: F.score }, right: { value: 3 } } },
    },
  },
};
const ROLES = {
  author: { id: newId(), grants: { 'config.edit.pages': true }, rules: everyType },
  narrowAuthor: { id: newId(), grants: { 'config.edit.pages': true }, rules: narrow },
  reader: { id: newId(), grants: {}, rules: everyType },
  narrowReader: { id: newId(), grants: {}, rules: narrow },
};
type Person = keyof typeof ROLES;

const OBJECTS = [
  ...TYPE_KEYS.flatMap((t) => [
    {
      id: typeIds[t],
      kind: 'record_type',
      key: `x_${t}`,
      rev: 1,
      body: { name: en(t), pluralName: en(t), storage: 'json' },
    },
    ...Object.entries(FIELDS).map(([f, type], i) => ({
      id: fieldIds[t][f as FieldKey],
      kind: 'field',
      key: `x_${f}`,
      rev: 1,
      body: { typeId: typeIds[t], type, name: en(f), order: i + 1 },
    })),
  ]),
  ...Object.entries(ROLES).map(([key, { id, grants, rules }]) => ({
    id,
    kind: 'role',
    key: `x_${key.toLowerCase()}`,
    rev: 1,
    body: { name: en(key), grants, rules },
  })),
];

// ---------- the tenants ----------

interface Side {
  tenantId: string;
  host: string;
  db: TenantDb;
  /** Every region of the tenant begins with it; its hours and amounts are `scale` and more. */
  mark: string;
  scale: number;
  types: Record<TypeKey, RecordTypeDef>;
  items: TestRecord[];
  moved: TestRecord[];
  rollups: { item: string; moved: string };
  people: Partial<Record<Person, TestSession>>;
}

const RECORDS = 24;
/** The record ids both tenants have. */
const sharedIds = { item: ids(RECORDS), moved: ids(6) };
function ids(n: number): string[] {
  return Array.from({ length: n }, () => newId());
}

const itemsOf = (mark: string, scale: number, own: readonly string[]): TestRecord[] =>
  own.map((id, i) =>
    record(
      {
        ...(i % 7 === 6 ? {} : { x_region: `${mark} ${i % 3}` }),
        ...(i % 5 === 4 ? {} : { x_due: `2026-0${(i % 4) + 1}-15` }),
        x_hours: scale + i,
        x_amount: { amount: scale * 10 + i, currency: 'EUR' },
        x_score: i % 6,
      },
      { id },
    ),
  );

const created: string[] = [];
const app = testApp();
let a: Side;
let b: Side;

async function side(name: string, scale: number, extra: number, people: Person[]): Promise<Side> {
  const mark = `${name}${newId().slice(-12)}`;
  const emails = people.map((p) => `${mark}.${p.toLowerCase()}@example.test`);
  const seeded = await seedTenant({ subdomain: `k1${mark}`, plan: 'standard', users: emails });
  const { tenantId, host } = seeded;
  created.push(tenantId);
  const db = getTenantDb(tenantId);
  await commitVersion(db, actor, {
    source: 'provision',
    expectedVersion: null,
    pins: [],
    doc: { schemaVersion: 1, objects: OBJECTS },
  } as unknown as Parameters<typeof commitVersion>[2]);
  await overrideFeatures(tenantId, { builder: true, 'totals.rollups': true });
  const sessions: Side['people'] = {};
  for (const [i, person] of people.entries()) {
    const email = emails[i] as string;
    await setUserRoles(db, actor, seeded.users[email] as string, [ROLES[person].id]);
    sessions[person] = await signInAs(email, host);
  }
  const schema = await defaultSchemaOf(tenantId);
  const types = Object.fromEntries(
    TYPE_KEYS.map((k) => [k, schema.types.find((t) => t.id === typeIds[k])]),
  ) as Side['types'];

  const items = itemsOf(mark, scale, [...sharedIds.item, ...ids(extra)]);
  const moved = itemsOf(mark, scale, [...sharedIds.moved, ...ids(extra)]);
  await putRecords(db, types.item, items);
  await putRecords(db, types.moved, moved);
  const rollups = {} as Side['rollups'];
  for (const key of ['item', 'moved'] as const) {
    const f = fieldIds[key];
    const def = definition(types[key], {
      dateField: f.due,
      grain: 'day',
      dims: [f.region],
      measures: [f.amount, f.hours].sort(),
    });
    rollups[key] = await startRollup(db, def);
    await buildAll(db, rollups[key], types[key]);
  }
  return { tenantId, host, db, mark, scale, types, items, moved, rollups, people: sessions };
}

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  [a, b] = await Promise.all([
    side('alpha', 1_000, 0, ['author']),
    side('beta', 5_000_000, 5, ['author', 'narrowAuthor', 'reader', 'narrowReader']),
  ]);
}, 60_000);
afterAll(async () => {
  resetJobs();
  for (const id of created) await purgeTenant(id);
}, 60_000);

/** What a person of `of` gets from `records.totals`, with the members of the answer as sent. */
async function totalsAs(
  of: Side,
  person: Person,
  input: object,
  headers: Record<string, string> = {},
): Promise<TotalsResult> {
  const cookie = (of.people[person] as TestSession).cookie;
  const res = await callAs(app, { host: of.host, cookie, headers }, 'records.totals', input);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data as TotalsResult;
}

const COUNT = { fn: 'count' };
const SUMS = [COUNT, { fn: 'sum', field: F.hours }, { fn: 'sum', field: F.amount }];

// ---------- two tenants of one template ----------

/** Count and both sums per region or month, by hand from the records of one tenant. */
function byHand(items: readonly TestRecord[], keyOf: (v: TestRecord['values']) => string | null) {
  const groups = new Map<string | null, { n: number; hours: number; amount: number }>();
  for (const { values } of items) {
    const key = keyOf(values);
    const g = groups.get(key) ?? { n: 0, hours: 0, amount: 0 };
    g.n += 1;
    g.hours += values.x_hours as number;
    g.amount += (values.x_amount as { amount: number }).amount;
    groups.set(key, g);
  }
  return [...groups]
    .sort(([x], [y]) => ((x ?? '~') < (y ?? '~') ? -1 : 1))
    .map(([key, g]) => ({
      key,
      values: [g.n, g.hours, [{ currency: 'EUR', amount: g.amount }]],
    }));
}

/** The three tables of stored totals, each with the column that names the rollup. */
const TABLES = [
  ['totals_rollups', 'id', `reason = 'taken'`],
  ['totals_rollup_rows', 'rollup_id', 'n = n + 1000'],
  ['totals_rollup_members', 'rollup_id', 'version = version + 1000'],
] as const;
const KEYS = 'bucket, k1, k2, k3, k4, v';

describe('two tenants of one template', () => {
  it('two-tenants-one-template: with the same type ids, definitions, hashes and record ids each gets their own live totals, never the other’s', async () => {
    const [ofA, ofB] = [await rollupOf(a.db, a.rollups.item), await rollupOf(b.db, b.rollups.item)];
    expect(ofA.defHash).toBe(ofB.defHash);
    expect([ofA.typeId, ofA.memberCount]).toEqual([ofB.typeId, RECORDS]);
    expect(ofA.id).not.toBe(ofB.id);

    const month = (v: TestRecord['values']) =>
      typeof v.x_due === 'string' ? `${v.x_due.slice(0, 7)}-01` : null;
    const region = (v: TestRecord['values']) => (v.x_region as string | undefined) ?? null;
    const queries = [
      [{}, () => null],
      [{ groupBy: { field: F.region } }, region],
      [{ groupBy: { field: F.due, period: 'month' } }, month],
    ] as const;
    for (const [mine, theirs] of [
      [a, b],
      [b, a],
    ] as const) {
      for (const [q, keyOf] of queries) {
        const query = { typeId: ITEM, measures: SUMS, ...q };
        const { computedAt, ...got } = await totalsAs(mine, 'author', query);
        expect(computedAt).toBeDefined();
        expect(got).toEqual({ groups: byHand(mine.items, keyOf), truncated: false });
        // Without stored totals: over the records themselves.
        expect(got).toEqual(await storeOf(mine.db, mine.types.item).totals(query as never));
        expect(JSON.stringify(got)).not.toContain(theirs.mark);
        expect(got.groups).not.toEqual(byHand(theirs.items, keyOf));
      }
      // Asking for the other's region by name finds nothing.
      const right = { value: `${theirs.mark} 1` };
      const filter = { v: 1, root: { op: 'eq', left: { field: F.region }, right } };
      const none = await totalsAs(mine, 'author', { typeId: ITEM, measures: [COUNT], filter });
      expect(none.computedAt).toBeDefined();
      expect(none.groups).toEqual([{ key: null, values: [0] }]);
    }
  });

  it('two-tenants-one-template: plain SQL as erp_client with A set reads, changes, deletes and adds none of B’s rows in the three tables, also by B’s rollup id', async () => {
    const before = await trace(b.db, b.rollups.item);
    const [mine, theirs] = [a.rollups.item, b.rollups.item];
    await inTenant(
      'client',
      'tenant',
      a.tenantId,
      async (c) => {
        for (const [table, key, change] of TABLES) {
          const t = `tenant.${table}`;
          const n = (text: string, params: unknown[]) => countOrCode(c, text, params);
          const counted = (text: string) =>
            `with x as (${text} returning 1) select count(*)::int as n from x`;
          const where = [
            ['tenant_id = $1::uuid', [b.tenantId]],
            [`${key} = $1::uuid`, [theirs]],
            [`tenant_id = $1::uuid and ${key} = $2::uuid`, [b.tenantId, theirs]],
            [`tenant_id = $1::uuid and ${key} = $2::uuid`, [a.tenantId, theirs]],
          ] as const;
          for (const [condition, params] of where) {
            const by = `${table} by ${condition}`;
            const reads = `select count(*)::int as n from ${t} where ${condition}`;
            expect(await n(reads, [...params]), by).toBe(0);
            const changes = counted(`update ${t} set ${change} where ${condition}`);
            expect(await n(changes, [...params]), `change ${by}`).toBe(0);
            const deletes = counted(`delete from ${t} where ${condition}`);
            expect(await n(deletes, [...params]), `delete ${by}`).toBe(0);
          }
          // Nothing of A is given to B, though A may change its own rows (the control).
          const own = `where ${key} = $1::uuid`;
          const moves = counted(`update ${t} set tenant_id = $2::uuid ${own}`);
          expect(await n(moves, [mine, b.tenantId]), `move ${table}`).toBe(DENIED);
          const keeps = counted(`update ${t} set ${key} = ${key} ${own}`);
          expect(await n(keeps, [mine]), `own ${table}`).toBeGreaterThan(0);
        }
        // Rows of A written as B's, into B's rollup.
        const adds = [
          `insert into tenant.totals_rollups (tenant_id, id, type_id, grain, def_hash, source, cursor_txid)
             select $1::uuid, gen_random_uuid(), type_id, 'none', $2::text, 'plan', 0
               from tenant.totals_rollups where id = $3::uuid`,
          `insert into tenant.totals_rollup_rows (tenant_id, rollup_id, n, ${KEYS})
             select $1::uuid, $2::uuid, n + 1000, ${KEYS}
               from tenant.totals_rollup_rows where rollup_id = $3::uuid`,
          `insert into tenant.totals_rollup_members (tenant_id, rollup_id, record_id, version, ${KEYS})
             select $1::uuid, $2::uuid, gen_random_uuid(), version, ${KEYS}
               from tenant.totals_rollup_members where rollup_id = $3::uuid`,
        ];
        for (const text of adds) {
          expect(await countOrCode(c, text, [b.tenantId, theirs, mine]), text).toBe(DENIED);
        }
      },
      true,
    );
    expect(await trace(b.db, theirs)).toEqual(before);
    const answer = await totalsAs(b, 'author', { typeId: ITEM, measures: SUMS });
    expect(answer.groups).toEqual(byHand(b.items, () => null));
  });
});

// ---------- the upkeep job ----------

/** Runs `totals.sync` of a tenant once, as the worker does for its schedule; what it queues next. */
async function syncOnce(tenantId: string): Promise<unknown[]> {
  const sent: unknown[] = [];
  const queue = {
    send: async (_: string, data: unknown) => {
      sent.push(data);
      return newId();
    },
    complete: async () => {},
    fail: async (_queue: string, _id: string, reason: unknown) => {
      throw new Error(`totals.sync failed: ${JSON.stringify(reason)}`);
    },
  };
  await runJob(
    {
      id: newId(),
      queue: 'bulk',
      data: { v: 1, job: TOTALS_SYNC_JOB, tenantId, ref: null, n: 0 },
      attempt: 1,
      lastAttempt: false,
      createdOn: new Date(),
    },
    { queue } as unknown as Parameters<typeof runJob>[1],
  );
  return sent;
}

describe('the upkeep of one tenant', () => {
  it('sync-reads-own-log: change-log rows of B with A’s type id and A’s record ids are not applied by A’s job, A’s own row is', async () => {
    const type = a.types.moved;
    const id = a.rollups.moved;
    const old = await rowsOf(a.db, id);
    // Every record both have is another one in A now, and only B's log says that these ids changed.
    const news = a.moved.map((r) => ({
      ...r,
      values: { ...r.values, x_hours: 77 },
      version: 2,
    }));
    await putRecords(a.db, type, news);
    await announce(
      b.db,
      type,
      news.map((r) => r.id),
    );
    const theirs = await trace(b.db, b.rollups.moved);
    expect((await rollupOf(a.db, id)).syncedAt).toBeNull();

    const [next] = await syncOnce(a.tenantId);
    expect(next).toMatchObject({ job: TOTALS_SYNC_JOB, tenantId: a.tenantId });
    // The pass of A was completed, and found nothing to apply.
    expect((await rollupOf(a.db, id)).syncedAt).not.toBeNull();
    expect(await rowsOf(a.db, id)).toEqual(old);

    // The control: one of the same ids in A's own log, and that record alone is applied.
    await announce(
      a.db,
      type,
      news.slice(0, 1).map((r) => r.id),
    );
    await syncOnce(a.tenantId);
    const sum = (rows: typeof old) =>
      rows.reduce((s, r) => s + (r.v[fieldIds.moved.hours]?.['']?.[0] ?? 0), 0);
    const was = a.moved[0]?.values.x_hours as number;
    expect(sum(await rowsOf(a.db, id))).toBe(sum(old) - was + 77);
    // Neither run wrote to B, whose own change still waits for B's job.
    expect(await trace(b.db, b.rollups.moved)).toEqual(theirs);
  });
});

// ---------- the staff procedures ----------

/** The log row, and its event, that a staff request leaves in a tenant before it opens it (T12G). */
const ACCESS = {
  audit_log: "x.action like 'staff\\_access.%'",
  audit_log_v2: "x.action like 'staff\\_access.%'",
  outbox: "x.topic = 'staff_access.logged'",
  outbox_v2: "x.topic = 'staff_access.logged'",
} as Record<string, string>;

/**
 * The stored totals, audit rows and events of a tenant, as one hash per table; with `but` without
 * the rows of `ACCESS`.
 */
const stateOf = (tenantId: string, but?: 'access'): Promise<unknown> =>
  inTenant('migrator', 'tenant', tenantId, async (c: SqlRunner) => {
    const tables = ['audit_log', 'audit_log_v2', 'outbox', 'outbox_v2', ...TABLES.map(([t]) => t)];
    return c.query(
      tables
        .map(
          (t) =>
            `select '${t}' as name, count(*)::int as n, md5(string_agg(x::text, '|' order by x::text)) as h
               from tenant.${t} x where x.tenant_id = $1::uuid
                and not (${(but && ACCESS[t]) ?? 'false'})`,
        )
        .join(' union all '),
      [tenantId],
    );
  });

/** The procedures of the staff requests in a tenant's own log, by the access they were let in with. */
const accessesOf = (tenantId: string): Promise<{ action: string; procedure: string }[]> =>
  inTenant('admin', 'tenant', tenantId, async (c: SqlRunner) =>
    c.query(
      `select x.action, x.detail->>'procedure' as procedure from ${AUDIT_LOG_SOURCE} x
        where x.tenant_id = $1::uuid and ${ACCESS.audit_log} order by x.at, x.id`,
      [tenantId],
    ),
  );

describe('the staff procedures of stored totals', () => {
  it('staff-ids: with A’s tenant id and B’s rollup id the four procedures show, change and create nothing of B', async () => {
    const audited: unknown[] = [];
    const staff = adminTestApp({
      session: { staffId: newId(), roleKey: 'owner', secondFactor: true },
      audit: async (entry) => void audited.push(entry),
    });
    const call = (procedure: string, input: object) =>
      staff.call(`totalsRollups.${procedure}`, { tenantId: a.tenantId, ...input });
    const theirs = b.rollups.item;
    const before = await stateOf(b.tenantId);
    const ofA = await stateOf(a.tenantId, 'access');
    const accessed = (await accessesOf(a.tenantId)).length;

    const listed = await call('tenant', { rollupId: theirs });
    expect(listed.status).toBe(200);
    const text = JSON.stringify(listed.data);
    expect(text).toContain(a.rollups.item);
    for (const mark of [...Object.values(b.rollups), b.tenantId, b.mark]) {
      expect(text).not.toContain(mark);
    }

    // As the id of a rollup, whatever is asked; as what a new one is made of.
    const none = { dateField: null, dims: [], measures: [] };
    const refused: [string, object, number][] = [
      ['rebuild', { rollupId: theirs }, 404],
      ['setEnabled', { rollupId: theirs, enabled: false }, 404],
      ['setEnabled', { rollupId: theirs, enabled: true }, 404],
      ['create', { ...none, typeId: theirs }, 422],
      ['create', { ...none, typeId: typeIds.counted, dims: [theirs] }, 422],
      ['create', { ...none, typeId: typeIds.counted, measures: [theirs] }, 422],
      ['create', { ...none, typeId: typeIds.counted, dateField: theirs }, 422],
    ];
    for (const [procedure, input, status] of refused) {
      const res = await call(procedure, input);
      expect(res.status, `${procedure} ${JSON.stringify(input)}`).toBe(status);
      expect(JSON.stringify(res.data)).not.toContain(b.mark);
    }
    // Refused is refused: nothing was written in A either, but one log row per staff request.
    expect(await stateOf(a.tenantId, 'access')).toEqual(ofA);
    expect((await accessesOf(a.tenantId)).slice(accessed)).toEqual([
      { action: 'staff_access.totals_read', procedure: 'totalsRollups.tenant' },
      ...refused.map(([procedure]) => ({
        action: 'staff_access.totals_write',
        procedure: `totalsRollups.${procedure}`,
      })),
    ]);

    // One that A may have is A's alone, with B's rollup id beside it too.
    const made = await call('create', { ...none, typeId: typeIds.counted, rollupId: theirs });
    expect(made.status, JSON.stringify(made.data)).toBe(200);
    const { id } = made.data as { id: string };
    expect(id).not.toBe(theirs);
    expect((await rollupOf(a.db, id)).source).toBe('staff');
    expect(audited.length).toBeGreaterThan(0);
    expect(await stateOf(b.tenantId)).toEqual(before);
  });
});

// ---------- the advice ----------

const PREVIEW = { 'x-config-preview': '1' };

describe('the advice of a total that is not stored', () => {
  beforeAll(async () => {
    await startRollup(b.db, definition(b.types.waiting));
    const behind = await startRollup(b.db, definition(b.types.behind));
    await buildAll(b.db, behind, b.types.behind);
    await announce(b.db, b.types.behind, [newId()]);
    await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [b.tenantId]);
      await c.query(
        `insert into tenant.record_counts (tenant_id, type_id, live_count, counted_at)
         values ($1::uuid, $2::uuid, $3::bigint, now())`,
        [b.tenantId, typeIds.counted, TOTALS_PLAN_FROM],
      );
      await c.query('commit');
    });
  });

  it('advice-holds-nothing: for every reason the advice is `reason` alone, and it is absent without the preview and for a member without a config grant', async () => {
    const item = { typeId: ITEM, measures: [COUNT] };
    const count = (key: TypeKey) => ({ typeId: typeIds[key], measures: [COUNT] });
    const score = { op: 'gte', left: { field: F.score }, right: { value: 4 } };
    const CASES: Record<string, [Person, object]> = {
      preparing: ['author', count('waiting')],
      behind: ['author', count('behind')],
      scope: ['narrowAuthor', item],
      filter: ['author', { ...item, filter: { v: 1, root: score } }],
      group: ['author', { ...item, groupBy: { field: 'ownerId' } }],
      measure: ['author', { ...item, measures: [{ fn: 'sum', field: F.score }] }],
      none: ['author', count('counted')],
    };
    // A reason added later needs a case here.
    expect(Object.keys(CASES).sort()).toEqual([...totalsAdviceSchema.options].sort());

    for (const [reason, [person, query]] of Object.entries(CASES)) {
      const { advice, ...told } = await totalsAs(b, person, query, PREVIEW);
      expect(advice, reason).toEqual({ reason });
      expect(Object.keys(advice ?? {})).toEqual(['reason']);
      // The rest is the plain answer, which says nothing of stored totals.
      const plain = await totalsAs(b, person, query);
      expect(Object.keys(plain).sort()).toEqual(['groups', 'truncated']);
      expect(told, reason).toEqual(plain);
      // A member without a `config.*` grant, under the same read rule (else `scope` would not
      // arise), asks in vain, with either value of the header.
      const member = person === 'narrowAuthor' ? 'narrowReader' : 'reader';
      for (const header of [PREVIEW, { 'x-config-preview': 'live' }]) {
        expect(await totalsAs(b, member, query, header), reason).toEqual(plain);
      }
    }
  });
});
