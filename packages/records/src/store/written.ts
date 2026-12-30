// What became of a list of writes (docs/design/part-40-core.md C3, 5.4; autobuild/SPEC.md Q40.116):
// asked of the history of the records, `tenant.record_versions`, which is never swept and goes back
// together with the records in a restore. Never of `tenant.command_log`: it forgets an id after 14
// days, and a restore keeps it while it rewinds the records, so it would name writes that are gone.
//
// And whether a record is still as a write left it. A tenant restore gives every record a new, higher
// version and no history row for it (docs/DECISIONS.md KR3-2, KR3-17), so a version that is greater
// than the write's proves no change; a later row of the history does, for every write leaves one.
import { type SqlRunner, TENANT_TABLES, type TenantDb } from '@erp/db';
import { jsonRecordTable, UUID } from './get.ts';
import { movedPlacements } from './placement.ts';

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

/** The tables of the typed record types, by name; a generated one (design part-33) is known by its placement. */
const TYPED_TABLES = Object.keys(TENANT_TABLES)
  .filter((name) => /^rt_[a-z0-9_]+$/.test(name))
  .sort();

/** One table the records of a tenant stand in, and which of its rows are none. */
export interface RecordTable {
  /** As SQL text. */
  table: string;
  /**
   * The types that moved to a table of their own (records.md §1.10): what they left in the shared
   * table is as it was before the move, and no record any more.
   */
  without: readonly string[];
}

/**
 * The tables the records of the running tenant transaction stand in, whatever their type: that of
 * its layout for the `json` types, that of each type that moved to one of its own, and that of each
 * typed one. Throws outside a tenant transaction.
 */
export const recordTables = (): RecordTable[] => {
  const moved = movedPlacements();
  const own = [...moved.values()].map(({ table }) => table).sort();
  return [
    { table: jsonRecordTable(), without: [...moved.keys()].sort() },
    ...[...own, ...TYPED_TABLES].map((name) => ({ table: `tenant."${name}"`, without: [] })),
  ];
};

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
  const params: unknown[] = [
    tx.tenantId,
    writes.map((w) => w.typeId),
    writes.map((w) => w.recordId),
    writes.map((w) => w.version),
  ];
  const present = recordTables()
    .map(({ table, without }) => {
      const left =
        without.length === 0 ? '' : ` and not (r.type_id = any($${params.push(without)}::uuid[]))`;
      return `select r.version from ${table} r
                   where r.tenant_id = $1::uuid and r.id = w.record_id and r.type_id = w.type_id${left}`;
    })
    .join(' union all ');
  const rows = await tx.query<{ n: number; version: number }>(
    `select w.n::int as n, r.version
       from unnest($2::uuid[], $3::uuid[], $4::int[]) with ordinality
              as w(type_id, record_id, version, n)
       cross join lateral (${present}) r
      where not exists (select 1 from tenant.record_versions v
                         where v.tenant_id = $1::uuid and v.type_id = w.type_id
                           and v.record_id = w.record_id and v.version > w.version)`,
    params,
  );
  const found = new Map(rows.map((row) => [row.n, row.version]));
  return writes.map((_, i) => found.get(i + 1) ?? null);
}
