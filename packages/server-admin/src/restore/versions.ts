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
// - A row with a fixed key that the restore takes away could be made again at version 1: it stays
//   in its empty form (`EMPTY_FORMS`).
// - No history row is written for it: a save that is behind is merged only over a complete history
//   (`mergePlan` of `@erp/records`), so one based on a version from before the swap is refused.
// - The records of a type that moved are in a table of their own, with a number of its own; the rows it
//   left in the shared one keep their versions (`raiseVersions`).
// - The swap must hold the tenant's records lock exclusively (`LOCK_WRITERS`) from before
//   `liveVersions` to its end: a write under way would commit a version nobody counted.
import { AUDIT_LOG_SOURCE, GENERATED_TABLE_PATTERN, type JsonObject, type Row } from '@erp/db';
import { recordsLockKey } from '@erp/db/storage';

type Query = (text: string, params?: readonly unknown[]) => Promise<Row[]>;

/**
 * The lock every write of an app role holds shared (`sharedRecordsLock` of `@erp/db`; design
 * part-02 2.15), taken exclusively until the transaction ends: waits for the tenant's writes
 * under way, and later ones wait for the swap. `$1` is the tenant id.
 */
export const LOCK_WRITERS = `select pg_advisory_xact_lock(${recordsLockKey(1)})`;

/**
 * The tables of `versionedTables` whose rows the product deletes for good, and the audit action of
 * the change that does it. Its entry carries the row's last version as `detail.version`. A project of
 * the intake is deleted by a sweep, some time after the change named here, which ends its versions.
 */
export const REMOVALS: Readonly<Record<string, string>> = {
  import_schedules: 'import_schedule.remove',
  intake_projects: 'intake.project.remove',
  knowledge_playbook_overrides: 'knowledge.playbook.reset',
  knowledge_sources: 'knowledge.source.remove',
  personal_pages: 'personal.changed',
  tax_registrations: 'finance.tax.registration.remove',
};

/**
 * The restored tables whose row has a fixed key (one per tenant, or per setting) and is saved with
 * the version a client read. Such a row, made after the restore point, is gone after the restore,
 * and one made again under the same key would begin at version 1: an old version with other
 * content. So the swap leaves the row in its empty form, which every reader takes as no row, and
 * it gets the table's new version with the rest. `key`: the key's columns beside `tenant_id`;
 * `empty`: the columns the empty form sets, the others keep their defaults (`{}`: nothing bound,
 * every setting at its default).
 */
export const EMPTY_FORMS: Readonly<
  Record<string, { key: readonly string[]; empty: Readonly<Record<string, string>> }>
> = {
  // The tombstone of `resetTenantValue`.
  module_settings: { key: ['module', 'key'], empty: { cleared_at: 'now()' } },
  schedule_settings: { key: [], empty: {} },
  inbox_settings: { key: [], empty: {} },
  // No field told: `readProfile` gives an empty profile.
  knowledge_profile: { key: [], empty: {} },
  // Of no country pack (`zz` is never a country), so it says nothing of the entity's own
  // (`rowOfPack`), and a save counts its version on.
  tax_entity_settings: { key: ['legal_entity_id'], empty: { pack_id: "'zz'" } },
};

/**
 * The other restored tables with a version and a fixed key, and why a stale version does no harm
 * there: no save carries a person's content over one it did not see.
 */
export const HARMLESS_KEYS: Readonly<Record<string, string>> = {
  country_pack_entities:
    'an apply sends no content: it installs the shipped pack of the country, whatever was read',
  knowledge_playbook_overrides: 'a save sends no version: the last one stands, by design',
};

/** The two shared tables of the records: a tenant moves from one to the other with its versions. */
const RECORD_TABLES: readonly string[] = ['records', 'records_v2'];

/**
 * Whether a number given to `table` counts for `other` too: the records, and with them the versions a
 * client may hold, went from the one to the other. A type moves from a shared table into one of its
 * own, and back.
 */
function countsFor(table: string, other: string): boolean {
  const shared = (name: string) => RECORD_TABLES.includes(name);
  const own = (name: string) => GENERATED_TABLE_PATTERN.test(name);
  return (
    table === other ||
    (shared(table) && (shared(other) || own(other))) ||
    (own(table) && shared(other))
  );
}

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

/** Per table of `EMPTY_FORMS`, the keys of the tenant's live rows, before they are replaced. */
export async function fixedKeys(
  q: Query,
  tenantId: string,
  tables: readonly string[],
): Promise<Map<string, Row[]>> {
  const out = new Map<string, Row[]>();
  for (const table of tables) {
    const form = EMPTY_FORMS[table];
    if (form === undefined) continue;
    const columns = ['tenant_id', ...form.key].map(ident).join(', ');
    out.set(
      table,
      await q(`select ${columns} from tenant.${ident(table)} where tenant_id = $1::uuid`, [
        tenantId,
      ]),
    );
  }
  return out;
}

/** After the rows are replaced: the empty form of each row of `keys` the restore took away. */
export async function leaveEmptyForms(
  q: Query,
  tenantId: string,
  keys: ReadonlyMap<string, readonly Row[]>,
): Promise<void> {
  for (const [table, rows] of keys) {
    const form = EMPTY_FORMS[table];
    if (form === undefined || rows.length === 0) continue;
    const into = ['tenant_id', ...form.key, ...Object.keys(form.empty)].map(ident).join(', ');
    const from = [
      '$1::uuid',
      ...form.key.map((k) => `k.${ident(k)}`),
      ...Object.values(form.empty),
    ];
    await q(
      `insert into tenant.${ident(table)} (${into})
       select ${from.join(', ')}
         from jsonb_populate_recordset(null::tenant.${ident(table)}, $2::text::jsonb) k
       on conflict do nothing`,
      [tenantId, JSON.stringify(rows)],
    );
  }
}

/** What the tenant's audit log says about versions: per table, the greatest one it names. */
export interface LoggedVersions {
  versions: TableVersions;
  /** The database's time when the log was read. */
  readAt: string;
}

/** How long before its commit an entry may have been given its time, for `loggedVersions`. */
const LATE_ENTRIES = "interval '1 hour'";

/**
 * The versions the audit log names, over all of it or only over what may have come since an earlier
 * reading: the swap reads the whole log before it holds the tenant's writers, because the log has no
 * index for this and may be long, and under the lock only its end (docs/DECISIONS.md F12-10).
 */
export async function loggedVersions(
  q: Query,
  tenantId: string,
  tables: readonly string[],
  applied: { kind: string; action: string },
  since?: LoggedVersions,
): Promise<LoggedVersions> {
  const [clock] = await q('select clock_timestamp()::text as now');
  const out: TableVersions = new Map(since?.versions ?? tables.map((t) => [t, 0]));
  const params = [since?.readAt ?? null];
  const bound = (n: number) =>
    since === undefined
      ? `$${n}::timestamptz is null`
      : `a.at > $${n}::timestamptz - ${LATE_ENTRIES}`;
  const entries = await q(
    `select a.detail -> 'versions' as versions from ${AUDIT_LOG_SOURCE} a
      where a.tenant_id = $1::uuid and a.object_kind = $2 and a.action = $3
        and a.detail ? 'versions' and ${bound(4)}`,
    [tenantId, applied.kind, applied.action, ...params],
  );
  for (const { versions } of entries) {
    for (const [table, given] of Object.entries((versions ?? {}) as JsonObject)) {
      for (const [name, before] of out) {
        if (countsFor(table, name)) out.set(name, Math.max(before, Number(given) || 0));
      }
    }
  }
  const removed = await q(
    `select a.action, max((a.detail ->> 'version')::int) as v from ${AUDIT_LOG_SOURCE} a
      where a.tenant_id = $1::uuid and a.action = any($2::text[])
        and jsonb_typeof(a.detail -> 'version') = 'number' and ${bound(3)}
      group by a.action`,
    [tenantId, Object.values(REMOVALS), ...params],
  );
  // An entry from before the version was named: every change of such a row wrote one entry of its
  // own, so it had at most as many versions as it has entries.
  const unnamed = await q(
    `with gone as (
       select distinct a.action, a.object_kind, a.object_id from ${AUDIT_LOG_SOURCE} a
        where a.tenant_id = $1::uuid and a.action = any($2::text[])
          and jsonb_typeof(a.detail -> 'version') is distinct from 'number' and ${bound(3)})
     select n.action, max(n.entries)::int as v
       from (select g.action, count(*) as entries from gone g
               join ${AUDIT_LOG_SOURCE} a
                 on a.object_kind = g.object_kind and a.object_id = g.object_id
              where a.tenant_id = $1::uuid
              group by g.action, g.object_id) n
      group by n.action`,
    [tenantId, Object.values(REMOVALS), ...params],
  );
  for (const [table, action] of Object.entries(REMOVALS)) {
    const last = Math.max(
      ...[removed, unnamed].map((rows) => Number(rows.find((r) => r.action === action)?.v ?? 0)),
    );
    const before = out.get(table);
    if (before !== undefined) out.set(table, Math.max(before, last));
  }
  return { versions: out, readAt: String(clock?.now) };
}

/**
 * Before the rows are replaced, under `LOCK_WRITERS`: per table, the greatest version a client can
 * hold. That is the greatest live one, the one an earlier swap of the tenant gave (its rows may all
 * be gone since: a restore to a time before the first record), or the last one of a row that was
 * deleted for good. `before`: what the log said when it was read before the lock.
 */
export async function liveVersions(
  q: Query,
  tenantId: string,
  tables: readonly string[],
  applied: { kind: string; action: string },
  before?: LoggedVersions,
): Promise<TableVersions> {
  const out = await greatest(q, tenantId, tables);
  const logged = await loggedVersions(q, tenantId, tables, applied, before);
  for (const [table, version] of logged.versions) {
    out.set(table, Math.max(out.get(table) ?? 0, version));
  }
  return out;
}

/**
 * After the rows are replaced: gives every row of each table of `live` one version above both the
 * greatest before the swap and the greatest restored. Answers the version per table, a table that
 * never had a row left out; a table left empty is named too, so the next swap knows its number.
 *
 * `moved`: the types with a table of their own. The rows they left in `tenant.records_v2` are not
 * raised: nobody reads them, migration 3302 refuses the write, and above the served rows they would
 * stop the cleaning, which takes such a row for a record that is missing.
 */
export async function raiseVersions(
  q: Query,
  tenantId: string,
  live: TableVersions,
  moved: readonly string[] = [],
): Promise<Record<string, number>> {
  const restored = await greatest(q, tenantId, [...live.keys()]);
  const given: Record<string, number> = {};
  for (const [table, before] of live) {
    const top = Math.max(before, restored.get(table) ?? 0);
    if (top === 0) continue;
    given[table] = top + 1;
    const left = table === 'records_v2' && moved.length > 0;
    await q(
      `update tenant.${ident(table)} set version = $2 where tenant_id = $1::uuid
         ${left ? 'and type_id <> all ($3::uuid[])' : ''}`,
      [tenantId, top + 1, ...(left ? [[...moved]] : [])],
    );
  }
  return given;
}
