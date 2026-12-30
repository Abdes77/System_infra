// Isolation entries of the jobs of stored totals (packages/server/src/jobs/totals-*.ts; see
// README.md; docs/design/part-32.md 5.3, case 2). Before each case A, B and C all hold a rollup of
// the type with the same id (the world's shared type), with the same definition, its rows and
// members, and rows of the change log for that type which nobody has applied yet. The type's text
// field is a dimension, so a stored row holds the marks of the tenant whose records it counts.
//
// `totals.sync` for A must apply A's change-log rows and no other: a run that read B's or C's log
// or records would count more than A's live records or store B's or C's marks, and one that wrote
// theirs would change them. `totals.check` gets the same stored row wrong in all three, so a run
// that compared B's or C's rollups would replace them. The events name A, B and C; the jobs read
// nothing of them. What each produced is A's rollups and rows.
//
// `totals.plan` runs on A's publish: see its entry below.
import type { DraftOp } from '@erp/config';
import { applyDraftOps, getDraft, publish } from '@erp/config/server';
import { getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { RecordTypeDef } from '@erp/records';
import { recordTablesOf } from '@erp/records/testing';
import { TOTALS_PLAN_FROM } from '../../../records/src/rollup/index.ts';
import { type StoredRollup, storedRollups } from '../../../records/src/store/rollup/index.ts';
import {
  announce,
  buildAll,
  definition,
  inChange,
  passOf,
  putRecords,
  record,
  rowsOf,
  startRollup,
} from '../../../records/test/rollup/support.ts';
import { defaultSchemaOf } from '../../src/usage-sweep.ts';
import type { JobCaseIds, JobEntry, JobInputs } from './types.ts';

const live = (db: TenantDb, typeId: string): Promise<StoredRollup[]> =>
  db.read((tx) => storedRollups(tx, { typeId, states: ['live'] }));

/** The type every tenant of the world has under the same id, as A publishes it. */
async function sharedType({ a }: JobCaseIds): Promise<RecordTypeDef> {
  const type = (await defaultSchemaOf(a.tenantId)).types.find((t) => t.id === a.sharedTypeId);
  if (!type) throw new Error('totals: the shared type is not published');
  return type;
}

/** The ids of the tenant's live records of the type. */
async function recordIds(db: TenantDb, typeId: string): Promise<string[]> {
  const { records } = await recordTablesOf(db, typeId);
  const rows = await db.read((tx) =>
    tx.query<{ id: string }>(
      `select id::text as id from ${records}
        where tenant_id = $1::uuid and type_id = $2::uuid and deleted_at is null order by id`,
      [tx.tenantId, typeId],
    ),
  );
  return rows.map((r) => r.id);
}

/** A live rollup with rows and members in each tenant, and a change of every record after it. */
async function fill(ids: JobCaseIds): Promise<void> {
  const type = await sharedType(ids);
  const key = type.fields.find((f) => f.id === ids.a.nameFieldId)?.key as string;
  for (const [tenantId, mark] of [
    [ids.a.tenantId, ids.a.subdomain],
    [ids.b.tenantId, ids.b.subdomain],
    [ids.c.tenantId, ids.c.subdomain],
  ] as const) {
    const db = getTenantDb(tenantId);
    // C is a workspace without records of its own.
    if (tenantId === ids.c.tenantId && (await recordIds(db, type.id)).length === 0) {
      await putRecords(db, type, [record({ [key]: mark }), record({ [key]: `${mark} 2` })]);
    }
    if ((await live(db, type.id)).length === 0) {
      const id = await startRollup(db, definition(type, { dims: [ids.a.nameFieldId] }));
      await buildAll(db, id, type);
    }
    await announce(db, type, await recordIds(db, type.id));
  }
}

/** A's rollups and what they hold, after a check that they count A's live records. */
async function ofA(ids: JobCaseIds, rollups: StoredRollup[]) {
  const db = getTenantDb(ids.a.tenantId);
  const own = await recordIds(db, ids.a.sharedTypeId);
  const out: unknown[] = [];
  for (const r of rollups) {
    const rows = await rowsOf(db, r.id);
    const members = await db.read((tx) =>
      tx.query<{ record_id: string }>(
        `select record_id::text as record_id from tenant.totals_rollup_members
          where rollup_id = $1::uuid order by record_id`,
        [r.id],
      ),
    );
    const counted = rows.reduce((n, row) => n + row.n, 0);
    if (counted !== own.length || members.map((m) => m.record_id).join() !== own.join()) {
      throw new Error(`A's rollup counts ${counted} records, A has ${own.length}`);
    }
    out.push({ id: r.id, state: r.state, rows, members });
  }
  return out;
}

/** Publishes one more page of the tenant: a chart of how many records `typeId` has per `fieldId`. */
async function publishChart(
  db: TenantDb,
  key: string,
  charts: { typeId: string; fieldId?: string }[],
): Promise<void> {
  const actor = { userId: null, staffId: null, requestId: `k1-${key}` };
  const draft = await getDraft(db);
  const children = charts.map(({ typeId, fieldId }) => ({
    id: newId(),
    type: fieldId ? 'chart' : 'figure',
    v: 1,
    settings: {
      typeId,
      measure: { fn: 'count' },
      ...(fieldId ? { groupBy: { field: fieldId } } : {}),
    },
  }));
  const root = { id: newId(), type: 'stack', v: 1, settings: {}, children };
  const op = {
    op: 'add',
    object: {
      id: newId(),
      kind: 'page',
      key,
      body: { title: { en: key }, params: [], vars: [], root },
    },
  } as DraftOp;
  const after = await applyDraftOps(db, actor, { expectedRev: draft?.rev ?? 0, ops: [op] });
  await publish(db, actor, { baseVersion: after.baseVersion, expectedRev: after.rev });
}

/** Says that the tenant has so many live records of the type, as `records.counts` would. */
const countAs = (tenantId: string, typeId: string, count: number) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    await c.query(
      `insert into tenant.record_counts (tenant_id, type_id, live_count, counted_at)
       values ($1::uuid, $2::uuid, $3::bigint, now())
       on conflict (tenant_id, type_id) do update set live_count = excluded.live_count`,
      [tenantId, typeId, count],
    );
    await c.query('commit');
  });

const events =
  (topic: string): JobEntry['events'] =>
  ({ a, b, c }) => [
    { topic, payload: {} },
    { topic, payload: { tenantId: a.tenantId } },
    { topic, payload: { tenantId: b.tenantId, typeId: b.typeId } },
    { topic, payload: { tenantId: c.tenantId } },
  ];

export const jobs: JobInputs = {
  'totals.sync': {
    setup: async (ids) => {
      await fill(ids);
      // One record of A is not counted yet, so A's run has something to add.
      const db = getTenantDb(ids.a.tenantId);
      const [rollup] = await live(db, ids.a.sharedTypeId);
      const type = await sharedType(ids);
      const key = type.fields.find((f) => f.id === ids.a.nameFieldId)?.key as string;
      const added = record({ [key]: `added ${ids.a.subdomain}` });
      await putRecords(db, type, [added]);
      await announce(db, type, [added.id]);
      if (!rollup) throw new Error('totals.sync: A has no live rollup');
    },
    events: events('job.totals.sync'),
    produced: async (ids) => {
      const db = getTenantDb(ids.a.tenantId);
      const rollups = await live(db, ids.a.sharedTypeId);
      const { horizon } = await passOf(db);
      if (rollups.length !== 1 || rollups.some((r) => r.syncedAt === null)) {
        throw new Error("A's rollup is not live and up to date after its run");
      }
      if (rollups.some((r) => r.cursorTxid > horizon)) throw new Error("A's cursor is wrong");
      return ofA(ids, rollups);
    },
  },
  'totals.check': {
    setup: async (ids) => {
      await fill(ids);
      for (const { tenantId } of [ids.a, ids.b, ids.c]) {
        await inChange(getTenantDb(tenantId), (tx) =>
          tx.query(
            `update tenant.totals_rollup_rows set n = n + 1000 where tenant_id = $1::uuid
                and rollup_id in (select id from tenant.totals_rollups
                                   where tenant_id = $1::uuid and state = 'live')`,
            [tx.tenantId],
          ),
        );
      }
    },
    events: events('job.totals.check'),
    produced: async (ids) => {
      const db = getTenantDb(ids.a.tenantId);
      const all = await db.read((tx) => storedRollups(tx, { typeId: ids.a.sharedTypeId }));
      const replaced = all.filter((r) => r.reason === 'mismatch');
      const building = all.filter((r) => r.state === 'building');
      if (replaced.length !== 1 || building.length !== 1) {
        throw new Error("A's wrong rollup was not replaced");
      }
      // The new one is built from A's records alone.
      const type = await sharedType(ids);
      for (const r of building) await buildAll(db, r.id, type);
      return ofA(ids, await live(db, type.id));
    },
  },
  // A, B and C have the shared type, A and B each a type of their own. B's page shows its own type
  // and the shared type per name; the shared type is large in B and C, small in A. A's page shows
  // A's own type and a figure of the shared one. So a run that read B's pages or B's or C's counts
  // would plan more for A than the one rollup of A's own type, and one that wrote to B or C would
  // change them. The first publish is A's own; the events name B's version and B's and C's ids.
  'totals.plan': {
    setup: async ({ a, b, c }) => {
      const own = { typeId: b.typeId, fieldId: b.fieldId };
      const shared = { typeId: b.sharedTypeId, fieldId: b.nameFieldId };
      await publishChart(getTenantDb(b.tenantId), 'x_k1_totals', [own, shared]);
      await countAs(b.tenantId, b.typeId, TOTALS_PLAN_FROM);
      await countAs(b.tenantId, b.sharedTypeId, TOTALS_PLAN_FROM);
      await countAs(c.tenantId, a.sharedTypeId, TOTALS_PLAN_FROM);
      await countAs(a.tenantId, a.typeId, TOTALS_PLAN_FROM);
      await countAs(a.tenantId, a.sharedTypeId, TOTALS_PLAN_FROM - 1);
    },
    prepare: ({ a }) =>
      publishChart(getTenantDb(a.tenantId), 'x_k1_totals', [
        { typeId: a.typeId, fieldId: a.fieldId },
        { typeId: a.sharedTypeId },
      ]),
    events: ({ a, b, c }) => [
      { topic: 'config.published', payload: { version: b.latestVersion, source: 'publish' } },
      { topic: 'config.published', payload: { version: b.version, source: b.tenantId } },
      { topic: 'config.published', payload: { version: 1, source: c.tenantId } },
      { topic: 'job.totals.plan', payload: { tenantId: b.tenantId, typeId: b.typeId } },
      { topic: 'job.totals.plan', payload: { tenantId: a.tenantId } },
    ],
    produced: async ({ a }) => {
      const all = await getTenantDb(a.tenantId).read((tx) => storedRollups(tx));
      // The cases above leave A a rollup of the shared type, per name; the plan does not need it.
      const needed = all.filter((r) => r.unneededSince === null && r.state !== 'disabled');
      const defs = needed.map(({ typeId, dateField, dims, measures }) => ({
        typeId,
        dateField,
        dims,
        measures,
      }));
      const want = [{ typeId: a.typeId, dateField: null, dims: [a.fieldId], measures: [] }];
      if (JSON.stringify(defs) !== JSON.stringify(want)) {
        throw new Error(`A's plan has ${defs.length} rollups, not the one of its own page`);
      }
      // `cursorTxid` is a bigint, which no JSON holds.
      return all.map((r) => ({ ...r, cursorTxid: r.cursorTxid.toString() }));
    },
  },
};
