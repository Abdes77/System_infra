// The versions of the rows a restore puts back (need A12-54-3; docs/DECISIONS.md KR3-1 to KR3-6).
// A client saves with the version it read (`expectedVersion`), so a version must never come back
// with other content. A restore brings old rows with their old versions; this step of the swap
// gives every row of a table that has such a column one version above all the tenant ever had
// there: the greatest live before the swap, the greatest restored and the one the last swaps gave.
// - One number per table answers for a row on both sides, for one the restore removes (its version
//   is below the number, which the swap's entry remembers, so it comes back above it later) and
//   for one that had been deleted live (a deleted row keeps its version).
// - A row deleted for good leaves no version in its table; the audit entry of the change that
//   deleted it names the last one (`REMOVALS`).
// - No history row is written for it: a save that is behind is merged only over a complete history
//   (`mergePlan` of `@erp/records`), so one based on a version from before the swap is refused.
// - The swap must hold the tenant's records lock exclusively (`LOCK_WRITERS`) from before
//   `liveVersions` to its end: a write under way would commit a version nobody counted.
import { AUDIT_LOG_SOURCE, type JsonObject, type Row } from '@erp/db';

type Query = (text: string, params?: readonly unknown[]) => Promise<Row[]>;

/**
 * The lock every write of an app role holds shared (`sharedRecordsLock` of `@erp/db`; design
 * part-02 2.15), taken exclusively until the transaction ends: waits for the tenant's writes
 * under way, and later ones wait for the swap. `$1` is the tenant id.
 */
export const LOCK_WRITERS = `select pg_advisory_xact_lock(hashtextextended('erp.records:' || ($1::uuid)::text, 0))`;

/**
 * The tables of `versionedTables` whose rows the product deletes for good, and the audit action of
 * the change that does it. Its entry carries the row's last version as `detail.version`.
 */
export const REMOVALS: Readonly<Record<string, string>> = {
  import_schedules: 'import_schedule.remove',
  knowledge_playbook_overrides: 'knowledge.playbook.reset',
  knowledge_sources: 'knowledge.source.remove',
};

/** The two tables of the records: a tenant moves from one to the other with its versions. */
const RECORD_TABLES: readonly string[] = ['records', 'records_v2'];

/** Per table of schema `tenant`, a version of its rows. */
export type TableVersions = Map<string, number>;

/**
 * The tables among `replaced` (the manifest's kind `restore`) whose rows carry a version a client
 * can hold: a whole-number column `version` outside the primary key. In a key it is history (`record_versions`,
 * `config_versions`). Of the two record tables only the one the tenant's layout (`records`) reads:
 * the old one of a `split` tenant is guarded, and a new one left by a revert must stay behind the
 * old one, because the next move to it copies only the rows with a lower version there.
 */
export async function versionedTables(
  q: Query,
  replaced: readonly string[],
  records: string,
): Promise<string[]> {
  const rows = await q(
    `select c.relname::text as name
       from pg_catalog.pg_class c
       join pg_catalog.pg_namespace n on n.oid = c.relnamespace
       join pg_catalog.pg_attribute a on a.attrelid = c.oid and a.attname = 'version'
        and a.attnum > 0 and not a.attisdropped
        and a.atttypid in ('int4'::regtype, 'int8'::regtype)
      where n.nspname = 'tenant' and c.relkind in ('r', 'p') and not c.relispartition
        and c.relname::text = any($1::text[])
        and not exists (select 1 from pg_catalog.pg_index i
                         where i.indrelid = c.oid and i.indisprimary
                           and a.attnum = any(i.indkey::int2[]))
      order by 1`,
    [[...replaced]],
  );
  const unread = records === 'split' ? 'records' : 'records_v2';
  return rows.map((r) => String(r.name)).filter((t) => t !== unread);
}

const ident = (name: string): string => `"${name.replaceAll('"', '""')}"`;

/** The greatest version of the tenant's rows, deleted ones too, per table; 0 without a row. */
async function greatest(
  q: Query,
  tenantId: string,
  tables: readonly string[],
): Promise<TableVersions> {
  const out: TableVersions = new Map();
  for (const table of tables) {
    const [row] = await q(
      `select coalesce(max(t.version), 0) as v from tenant.${ident(table)} t
        where t.tenant_id = $1::uuid`,
      [tenantId],
    );
    out.set(table, Number(row?.v ?? 0));
  }
  return out;
}

/**
 * Before the rows are replaced, under `LOCK_WRITERS`: per table, the greatest version a client can
 * hold. That is the greatest live one, the one an earlier swap of the tenant gave (its rows may all
 * be gone since: a restore to a time before the first record), or the last one of a row that was
 * deleted for good.
 */
export async function liveVersions(
  q: Query,
  tenantId: string,
  tables: readonly string[],
  applied: { kind: string; action: string },
): Promise<TableVersions> {
  const out = await greatest(q, tenantId, tables);
  const entries = await q(
    `select a.detail -> 'versions' as versions from ${AUDIT_LOG_SOURCE} a
      where a.tenant_id = $1::uuid and a.object_kind = $2 and a.action = $3
        and a.detail ? 'versions'`,
    [tenantId, applied.kind, applied.action],
  );
  for (const { versions } of entries) {
    for (const [table, given] of Object.entries((versions ?? {}) as JsonObject)) {
      for (const name of RECORD_TABLES.includes(table) ? RECORD_TABLES : [table]) {
        const before = out.get(name);
        if (before !== undefined) out.set(name, Math.max(before, Number(given) || 0));
      }
    }
  }
  const removed = await q(
    `select a.action, max((a.detail ->> 'version')::int) as v from ${AUDIT_LOG_SOURCE} a
      where a.tenant_id = $1::uuid and a.action = any($2::text[])
        and jsonb_typeof(a.detail -> 'version') = 'number'
      group by a.action`,
    [tenantId, Object.values(REMOVALS)],
  );
  for (const [table, action] of Object.entries(REMOVALS)) {
    const last = Number(removed.find((r) => r.action === action)?.v ?? 0);
    const before = out.get(table);
    if (before !== undefined) out.set(table, Math.max(before, last));
  }
  return out;
}

/**
 * After the rows are replaced: gives every row of each table of `live` one version above both the
 * greatest before the swap and the greatest restored. Answers the version per table, a table that
 * never had a row left out; a table left empty is named too, so the next swap knows its number.
 */
export async function raiseVersions(
  q: Query,
  tenantId: string,
  live: TableVersions,
): Promise<Record<string, number>> {
  const restored = await greatest(q, tenantId, [...live.keys()]);
  const given: Record<string, number> = {};
  for (const [table, before] of live) {
    const top = Math.max(before, restored.get(table) ?? 0);
    if (top === 0) continue;
    given[table] = top + 1;
    await q(`update tenant.${ident(table)} set version = $2 where tenant_id = $1::uuid`, [
      tenantId,
      top + 1,
    ]);
  }
  return given;
}
