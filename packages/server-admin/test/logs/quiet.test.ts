// The staff side of the quiet audit log (TUP5S06; autobuild/SPEC.md Q47.14): the staff `audit.list`
// has every row a tenant's own readers do not get, and the row of a restore whole; the totals of a
// dry run count the members' own things for staff only, in the staff log and never in the row in
// the tenant's log, which no reader could cut later.
import {
  getTenantDb,
  type Json,
  type JsonObject,
  OUTBOX_SOURCE,
  readAuditPage,
  type TestTenant,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanDetail } from '../../src/procedures/audit.ts';
import {
  type PhaseContext,
  RESTORE_PHASES,
  type RestoreRun,
  reportTotals,
} from '../../src/restore/engine.ts';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';

interface Item {
  id: string;
  action: string;
  detail: Json;
}
interface Page {
  items: Item[];
  nextCursor: string | null;
}

const staff = staffApp();
let owner: StaffTestSession;
const tenants: TestTenant[] = [];
async function newTenant(): Promise<TestTenant> {
  const t = await createTestTenant();
  tenants.push(t);
  return t;
}
beforeAll(async () => {
  owner = await signInStaff('owner');
}, 60_000);
afterAll(async () => {
  for (const t of tenants) await purgeTenant(t.tenantId);
}, 60_000);

interface Seed {
  action: string;
  detail?: Json;
  kind?: string;
  user?: string;
}
/** Inserts rows of `t`, the first the newest; their ids. */
async function seed(t: TestTenant, rows: readonly Seed[]): Promise<string[]> {
  return withConn('admin', t.target, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    const ids: string[] = [];
    for (const [i, r] of rows.entries()) {
      const id = newId();
      await c.query(
        `insert into ${i % 2 ? 'tenant.audit_log' : 'tenant.audit_log_v2'} (tenant_id, id, at,
           actor_user_id, action, object_kind, object_id, detail, request_id)
         values ($1::uuid, $2::uuid, now() - $3::int * interval '1 millisecond', $4::uuid, $5, $6,
           $2, $7::jsonb, 'quiet')`,
        [
          t.tenantId,
          id,
          i,
          r.user ?? newId(),
          r.action,
          r.kind ?? 'personal',
          JSON.stringify(r.detail ?? {}),
        ],
      );
      ids.push(id);
    }
    await c.query('commit');
    return ids;
  });
}

/** Every row the staff list answers for `filter`, `limit` a page. */
async function walk(t: TestTenant, filter: object = {}, limit = 100): Promise<Item[]> {
  const seen: Item[] = [];
  let cursor: string | null = null;
  do {
    const res = await staff.call(
      'audit.list',
      { tenantId: t.tenantId, filter, limit, ...(cursor ? { cursor } : {}) },
      owner.cookie,
    );
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const page = res.data as Page;
    seen.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor !== null);
  return seen;
}
const idsOf = (items: readonly { id: string }[]) => items.map((i) => i.id);

/** What each reader of the shared reader gets of `t`. */
const readerIds = async (t: TestTenant, reader: 'tenant' | 'staff') =>
  idsOf(
    (await getTenantDb(t.tenantId).read((tx) => readAuditPage(tx, {}, null, 500, { reader }))).rows,
  );

const HIDDEN: readonly Seed[] = [
  { action: 'personal.changed' },
  { action: 'personal.changed', detail: { did: 'forget' } },
  { action: 'ai.action_confirm', detail: { procedure: 'personal.fields.create' } },
  { action: 'ai.action_auto', detail: { procedure: 'personal.pages.create' } },
];
/** The row of a restore with the members' own things in it. */
const RESTORED = {
  runId: newId(),
  tables: { records: { inserted: 9 }, personal_users: { inserted: 4 } },
  outbox: { setAside: 6, byTopic: { 'mail.send': 4, 'personal.swept': 2 } },
};

describe('audit.list of the staff side', () => {
  it("quiet staff: every row a tenant's own readers do not get is there", async () => {
    const t = await newTenant();
    const ids = await seed(t, [...HIDDEN, { action: 'record.update' }]);
    const seen = await walk(t);
    expect(idsOf(seen).filter((id) => ids.includes(id))).toEqual(ids);
    // The same rows, asked for as the tenant: only the ordinary one.
    expect((await readerIds(t, 'tenant')).filter((id) => ids.includes(id))).toEqual([ids.at(-1)]);
    expect(seen.find((i) => i.id === ids[2])?.action).toBe('ai.action_confirm');
  });

  it('quiet staff: with each filter and over pages', async () => {
    const t = await newTenant();
    const user = newId();
    const ids = await seed(
      t,
      HIDDEN.map((r) => ({ ...r, user })),
    );
    const from = new Date(Date.now() - 3_600_000).toISOString();
    const to = new Date(Date.now() + 3_600_000).toISOString();
    expect(idsOf(await walk(t, { action: 'personal.changed' }))).toEqual(ids.slice(0, 2));
    for (const filter of [{ actor: user }, { objectKind: 'personal' }, { actor: user, from, to }]) {
      for (const limit of [1, 3, 100]) {
        expect(idsOf(await walk(t, filter, limit)), JSON.stringify(filter)).toEqual(ids);
      }
    }
  });

  it("quiet staff: a restore's row is whole", async () => {
    const t = await newTenant();
    const [id] = await seed(t, [
      { action: 'tenant.restore.applied', kind: 'tenant_restore_run', detail: RESTORED },
    ]);
    const seen = (await walk(t, { action: 'tenant.restore.applied' })).find((i) => i.id === id);
    // As `cleanDetail` shows any row: every member by its name, a number only where it is a count.
    expect(seen?.detail).toEqual(cleanDetail(RESTORED));
    expect(seen?.detail).toMatchObject({
      tables: { personal_users: {} },
      outbox: { byTopic: { 'personal.swept': expect.anything() } },
    });
    const page = await getTenantDb(t.tenantId, 'admin').read((tx) =>
      readAuditPage(tx, {}, null, 100, { reader: 'staff' }),
    );
    expect(page.rows.find((r) => r.id === id)?.detail).toEqual(RESTORED);
  });
});

/** The report of a dry run; `personal` with what the members' own things add to it. */
const report = (personal: boolean): JsonObject => ({
  tables: {
    records: { removed: 3, added: 2, kept: 10 },
    users: { removed: 0, added: 1, kept: 4 },
    ...(personal
      ? {
          personal_users: { removed: 5, added: 6, kept: 7 },
          personal_values: { removed: 50, added: 60, kept: 70 },
        }
      : {}),
  },
  outbox: {
    setAside: personal ? 13 : 4,
    byTopic: {
      'mail.send': 4,
      ...(personal ? { 'personal.changed': 8, 'personal.swept': 1 } : {}),
    },
    ids: [],
  },
  objects: { checked: true, missing: 1, missingIds: [], newerKept: 2, newerIds: [] },
  access: { tenantRolesChanged: ['x'], roleDefinitionsChanged: [{ id: 'a' }, { id: 'b' }] },
});
const REST = { objectsMissing: 1, objectsNewer: 2, usersChanged: 1, rolesChanged: 2 };
const PLAIN = { tables: 2, removed: 3, added: 3, kept: 14, setAside: 4, ...REST };
const FULL = { tables: 4, removed: 58, added: 69, kept: 91, setAside: 13, ...REST };

describe('the totals of a dry run', () => {
  it("quiet totals: the members' own things are in the sums for staff only", () => {
    expect(reportTotals(report(true))).toEqual(FULL);
    expect(reportTotals(report(true), {})).toEqual(FULL);
    expect(reportTotals(report(true), { forTenant: false })).toEqual(FULL);
    // The number of tables is that of the database's, not of anybody's rows.
    expect(reportTotals(report(true), { forTenant: true })).toEqual({ ...PLAIN, tables: 4 });
  });

  it('quiet totals: without personal rows both read the same, and an empty report gives zeros', () => {
    for (const forTenant of [true, false]) {
      expect(reportTotals(report(false), { forTenant })).toEqual(PLAIN);
      expect(Object.values(reportTotals({}, { forTenant }))).toEqual(Array(9).fill(0));
    }
  });

  it("quiet totals: the end of a dry run writes the tenant's row and its event without them, the staff row with them", async () => {
    const t = await newTenant();
    const run = {
      id: newId(),
      tenantId: t.tenantId,
      dryRun: true,
      requestedBy: owner.staffId,
      phaseCursor: {},
      report: report(true),
    } as unknown as RestoreRun;
    // The engine's own last phase; the snapshot it would close was never opened.
    const finishing = RESTORE_PHASES.finishing;
    if (!finishing) throw new Error('the engine has no finishing phase');
    const done = await finishing({
      run,
      now: () => new Date(),
      closeSnapshot: async () => {},
      saveCursor: async () => {},
      outOfTime: () => false,
    } as unknown as PhaseContext);
    expect(done).toMatchObject({ next: 'done' });
    const want = { runId: run.id, totals: { ...PLAIN, tables: 4 } };
    const page = await getTenantDb(t.tenantId, 'admin').read((tx) =>
      readAuditPage(tx, { action: 'tenant.restore.previewed' }, null, 10, { reader: 'staff' }),
    );
    expect(page.rows.map((r) => r.detail)).toEqual([want]);
    const events = await getTenantDb(t.tenantId, 'admin').read((tx) =>
      tx.query<{ payload: Json }>(
        `select o.payload from ${OUTBOX_SOURCE} o
          where o.tenant_id = $1::uuid and o.topic = 'tenant.restore.previewed'`,
        [tx.tenantId],
      ),
    );
    expect(events.map((e) => e.payload)).toEqual([want]);
    const [logged] = await withConn('admin', 'platform', (c) =>
      c.query<{ detail: { totals: unknown } }>(
        `select detail from platform.staff_audit
          where action = 'tenantRestore.finished' and detail->>'runId' = $1`,
        [run.id],
      ),
    );
    expect(logged?.detail.totals).toEqual(FULL);
  });
});
