// What became of a list of writes (docs/design/part-40-core.md C3, 5.4; autobuild/SPEC.md Q40.116):
// asked of the history of the records, `tenant.record_versions`, which is never swept and goes back
// together with the records in a restore. Never of `tenant.command_log`: it forgets an id after 14
// days, and a restore keeps it while it rewinds the records, so it would name writes that are gone.
import type { TenantDb } from '@erp/db';
import { UUID } from './get.ts';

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
 * see the records: for jobs, never for a procedure's answer.
 */
export async function writtenBy(
  db: TenantDb,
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
