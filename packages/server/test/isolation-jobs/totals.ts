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
import { getTenantDb, type TenantDb } from '@erp/db';
import type { RecordTypeDef } from '@erp/records';
import { recordTablesOf } from '@erp/records/testing';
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
  const { records } = await recordTablesOf(db);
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
};
