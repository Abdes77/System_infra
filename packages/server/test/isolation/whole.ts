// A fingerprint of a tenant proves "nothing of B changed" only when it holds something of every
// tenant table. Two branches that both rewrite `fingerprint` (world.ts) can be joined by git
// without a conflict into one that returns before the tables are read: every comparison is then
// equal and compares nothing. So a fingerprint is checked against the catalog, read here by a
// statement of its own, and `changed` compares only fingerprints that were checked.
import type { SqlRunner } from '@erp/db';
import { OWN_TABLES } from './own-tables.ts';

/** Entry to the text of what it holds, as `changed` compares them. */
export type Fingerprint = Record<string, string>;

/** The fingerprints `whole` checked: a copy or a part made in another way is none of them. */
const known = new WeakSet<object>();
const mark = (entries: Fingerprint): Fingerprint => {
  known.add(entries);
  return entries;
};

/**
 * The entry that says which migrations the tenant database had. Test runs of two checkouts share the
 * local databases: a run that starts with migrations of its own adds columns and tables under one that
 * is on its way, and then every tenant with rows there reads as changed.
 */
export const LEDGER = 'meta.schema_migrations';
export const LEDGER_SQL = `select count(*)::int as n, max(applied_at)::text as last from ${LEDGER}`;

/** The tables of schema `tenant` that the catalog names now. */
export async function catalogTables(c: SqlRunner): Promise<string[]> {
  const rows = await c.query<{ name: string }>(
    `select c.relname::text as name from pg_class c
      where c.relnamespace = 'tenant'::regnamespace and c.relkind in ('r', 'p')${OWN_TABLES}`,
  );
  return rows.map((r) => String(r.name));
}

const STAFF_ONLY =
  'staff code alone writes it: erp_client has no privilege on it and no function for it';

/**
 * The tables of the platform database that name a tenant and that a fingerprint leaves out, with the
 * reason. Every other one must have its entry (`whole`): a track that adds such a table adds the
 * entry to `readFingerprint` (world.ts), or a line here.
 */
export const NOT_COMPARED: Readonly<Record<string, string>> = {
  'platform.deletion_certificates': STAFF_ONLY,
  'platform.retained_archives': STAFF_ONLY,
  'platform.rollout_targets': STAFF_ONLY,
  'platform.service_credits': STAFF_ONLY,
  'platform.tenant_health': STAFF_ONLY,
  'platform.tenant_restore_runs': STAFF_ONLY,
  'platform.tenant_retention': STAFF_ONLY,
};

/**
 * The tables of schemas `platform` and `auth` with a column that names a tenant, by the catalog. It
 * knows three column names: a table that holds a tenant's id under another name (or inside text or
 * jsonb) is not found here, and its track adds the entry by hand.
 */
export async function catalogPlatformTables(c: SqlRunner): Promise<string[]> {
  const rows = await c.query<{ name: string }>(
    `select distinct n.nspname::text || '.' || c.relname::text as name
       from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
       join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
      where n.nspname in ('platform', 'auth') and c.relkind in ('r', 'p') and not c.relispartition
        and a.attname in ('tenant_id', 'organization_id', 'reference_id')`,
  );
  return rows.map((r) => String(r.name));
}

/**
 * The entries `read` gives, once they hold `tenant.<table>` for every table the catalog of
 * `tables` names both before and after the read (another test file may make or drop one meanwhile).
 * Throws with the names of the tables that are missing, and when the catalog names none. `also`
 * names entries outside schema `tenant` that it must hold as well: the reading of the platform
 * rows is a statement of its own, and one that is dropped would leave every comparison equal there.
 * `platformTables` names the tables outside it that name a tenant: each has an entry or a reason in
 * `NOT_COMPARED`.
 */
export async function whole(
  read: () => Promise<Fingerprint>,
  tables: () => Promise<string[]>,
  also: readonly string[],
  platformTables: () => Promise<string[]>,
): Promise<Fingerprint> {
  const before = await tables();
  const entries = await read();
  const after = new Set(await tables());
  const there = before.filter((t) => after.has(t));
  if (there.length === 0) throw new Error('fingerprint: the catalog names no tenant table');
  const missing = there.filter((t) => typeof entries[`tenant.${t}`] !== 'string').sort();
  if (missing.length > 0)
    throw new Error(
      `fingerprint: compares nothing of ${missing.length} of ${there.length} tenant tables: ${missing.join(', ')}`,
    );
  const named = await platformTables();
  if (named.length === 0) throw new Error('fingerprint: the catalog names no platform table');
  const must = [...also, ...named.filter((name) => !Object.hasOwn(NOT_COMPARED, name)).sort()];
  const absent = must.filter((name) => typeof entries[name] !== 'string');
  if (absent.length > 0) throw new Error(`fingerprint: compares nothing of ${absent.join(', ')}`);
  return mark(entries);
}

/** The entries of a checked fingerprint whose name `keep` takes, at least one; comparable too. */
export function partOf(fingerprint: Fingerprint, keep: (name: string) => boolean): Fingerprint {
  if (!known.has(fingerprint)) throw new Error('partOf: not a checked fingerprint');
  const entries = Object.entries(fingerprint).filter(([name]) => keep(name));
  if (entries.length === 0) throw new Error('partOf: no entry of the fingerprint is left');
  return mark(Object.fromEntries(entries));
}

/**
 * The entries of two fingerprints that differ. Throws for one that `whole` did not check. `LEDGER` is
 * named beside another entry only: it explains a difference and is none of a tenant.
 */
export function changed(before: Fingerprint, after: Fingerprint): string[] {
  for (const [name, one] of Object.entries({ before, after }))
    if (!known.has(one))
      throw new Error(`changed: "${name}" is no fingerprint that was checked against the catalog`);
  const differ = Object.keys({ ...before, ...after }).filter((k) => before[k] !== after[k]);
  return differ.some((k) => k !== LEDGER) ? differ : [];
}
