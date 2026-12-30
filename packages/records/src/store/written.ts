// What became of a list of writes (docs/design/part-40-core.md C3, 5.4; autobuild/SPEC.md Q40.116):
// asked of the history of the records, `tenant.record_versions`, which is never swept and goes back
// together with the records in a restore. Never of `tenant.command_log`: it forgets an id after 14
// days, and a restore keeps it while it rewinds the records, so it would name writes that are gone.
//
// And whether a record is still as a write left it. A tenant restore gives every record a new, higher
// version and no history row for it (docs/DECISIONS.md KR3-2, KR3-17), so a version that is greater
// than the write's proves no change; a later row of the history does, for every write leaves one.
// `writesSince` names those later rows and their fields.
import { type SqlRunner, TENANT_TABLES, type TenantDb } from '@erp/db';
import type { HistoryCause } from '../contract.ts';
import { jsonRecordTable, UUID } from './get.ts';

/** The most writes one call of `writtenBy` answers for. */
export const WRITTEN_BY_MAX = 1000;

/**
 * For each of `writes` that the store made on that very record of the type: the version it wrote
 * and whether it created or changed the record, by command id. A write that was never made is not
 * in the answer; nor is a command id that stands at another record or another type, a removal, or
 * a malformed id. An id the command log had forgotten can stand in a record's history twice; the
 * first version is the answer.
 *
 * Reads by the primary key (type, record), no value of a record, and asks nothing about who may
 * see the records: for jobs, never for a procedure's answer. Only `read` of `db` is used, so a
 * caller inside a transaction can ask in it.
 */
export async function writtenBy(
  db: Pick<TenantDb, 'read'>,
  typeId: string,
  writes: readonly { recordId: string; commandId: string }[],
): Promise<Map<string, { version: number; action: 'create' | 'update' }>> {
  if (writes.length > WRITTEN_BY_MAX) {
    throw new TypeError(`writtenBy: at most ${WRITTEN_BY_MAX} writes a call`);
  }
  const asked = writes.filter((w) => UUID.test(w.recordId) && UUID.test(w.commandId));
  if (asked.length === 0 || !UUID.test(typeId)) return new Map();
  const found = await db.read((tx) =>
    tx.query<{ id: string; version: number; action: 'create' | 'update' }>(
      `select w.command_id::text as id, v.version, v.action
         from unnest($3::uuid[], $4::uuid[]) as w(record_id, command_id)
         cross join lateral (
           select version, action from tenant.record_versions
            where tenant_id = $1::uuid and type_id = $2::uuid and record_id = w.record_id
              and command_id = w.command_id and action in ('create', 'update')
            order by version limit 1) v`,
      [tx.tenantId, typeId, asked.map((w) => w.recordId), asked.map((w) => w.commandId)],
    ),
  );
  return new Map(found.map(({ id, ...write }) => [id, write]));
}

/** The tables of the typed record types, by name; a generated one (design part-33) is not among them. */
const TYPED_TABLES = Object.keys(TENANT_TABLES)
  .filter((name) => /^rt_[a-z0-9_]+$/.test(name))
  .sort();

/**
 * The tables the records of the running tenant transaction stand in, whatever their type: that of
 * its layout for the `json` types, and that of each typed one. Throws outside a tenant transaction.
 */
export const recordTables = (): string[] => [
  jsonRecordTable(),
  ...TYPED_TABLES.map((name) => `tenant."${name}"`),
];

/**
 * For each of `writes`, in their order: the version the record has now when nobody wrote it after
 * version `version`, else null, as for a record that was deleted or is not there. It is `version`
 * itself unless a restore raised the record since. One statement by the primary keys, so record and
 * history are of one moment; no value of a record. For jobs, as `writtenBy`.
 */
export async function untouchedSince(
  tx: SqlRunner & { readonly tenantId: string },
  writes: readonly { typeId: string; recordId: string; version: number }[],
): Promise<(number | null)[]> {
  if (writes.length === 0) return [];
  const present = recordTables()
    .map(
      (table) => `select r.version from ${table} r
                   where r.tenant_id = $1::uuid and r.id = w.record_id and r.type_id = w.type_id`,
    )
    .join(' union all ');
  const rows = await tx.query<{ n: number; version: number }>(
    `select w.n::int as n, r.version
       from unnest($2::uuid[], $3::uuid[], $4::int[]) with ordinality
              as w(type_id, record_id, version, n)
       cross join lateral (${present}) r
      where not exists (select 1 from tenant.record_versions v
                         where v.tenant_id = $1::uuid and v.type_id = w.type_id
                           and v.record_id = w.record_id and v.version > w.version)`,
    [
      tx.tenantId,
      writes.map((w) => w.typeId),
      writes.map((w) => w.recordId),
      writes.map((w) => w.version),
    ],
  );
  const found = new Map(rows.map((row) => [row.n, row.version]));
  return writes.map((_, i) => found.get(i + 1) ?? null);
}

/** A write of a record after a version: no value of it. */
export interface LaterWrite {
  /** The record's version after the write. */
  version: number;
  action: 'create' | 'update' | 'delete';
  /** `link`: a delete rule wrote it; `number`: the fill of a numbered field; null: neither. */
  cause: HistoryCause['kind'] | null;
  /** The ids of the fields it changed, sorted; also of those that left the type since. */
  fields: string[];
}

/** The most writes one call of `writesSince` gives: who gets so many takes the record as changed. */
export const WRITES_SINCE_MAX = 1000;

/**
 * The writes of the record after version `version`, oldest first, at most `WRITES_SINCE_MAX`, each
 * with the ids of the fields it changed: also those a reader may not see, which `store.history`
 * leaves out. No value leaves the database. A restore raises the version and leaves no row, so a
 * gap between two versions is no write. A malformed id has none. For jobs, as `writtenBy`.
 */
export async function writesSince(
  db: Pick<TenantDb, 'read'>,
  typeId: string,
  recordId: string,
  version: number,
): Promise<LaterWrite[]> {
  if (!UUID.test(typeId) || !UUID.test(recordId)) return [];
  return db.read((tx) =>
    tx.query<LaterWrite & Record<string, unknown>>(
      `select v.version, v.action, v.cause->>'kind' as cause,
              array(select jsonb_object_keys(v.changes) order by 1) as fields
         from tenant.record_versions v
        where v.tenant_id = $1::uuid and v.type_id = $2::uuid and v.record_id = $3::uuid
          and v.version > $4::int
        order by v.version
        limit ${WRITES_SINCE_MAX}`,
      [tx.tenantId, typeId, recordId, version],
    ),
  );
}
