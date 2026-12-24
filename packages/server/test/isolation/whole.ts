// A fingerprint of a tenant proves "nothing of B changed" only when it holds something of every
// tenant table. Two branches that both rewrite `fingerprint` (world.ts) can be joined by git
// without a conflict into one that returns before the tables are read: every comparison is then
// equal and compares nothing. So a fingerprint is checked against the catalog, read here by a
// statement of its own, and `changed` compares only fingerprints that were checked.
import type { SqlRunner } from '@erp/db';

/** Entry to the text of what it holds, as `changed` compares them. */
export type Fingerprint = Record<string, string>;

/** The fingerprints `whole` checked: a copy or a part made in another way is none of them. */
const known = new WeakSet<object>();
const mark = (entries: Fingerprint): Fingerprint => {
  known.add(entries);
  return entries;
};

/** The tables of schema `tenant` that the catalog names now. */
export async function catalogTables(c: SqlRunner): Promise<string[]> {
  const rows = await c.query<{ name: string }>(
    `select c.relname::text as name from pg_class c
      where c.relnamespace = 'tenant'::regnamespace and c.relkind in ('r', 'p')`,
  );
  return rows.map((r) => String(r.name));
}

/**
 * The entries `read` gives, once they hold `tenant.<table>` for every table the catalog of
 * `tables` names both before and after the read (another test file may make or drop one meanwhile).
 * Throws with the names of the tables that are missing, and when the catalog names none. `also`
 * names entries outside schema `tenant` that it must hold as well: the reading of the platform
 * rows is a statement of its own, and one that is dropped would leave every comparison equal there.
 */
export async function whole(
  read: () => Promise<Fingerprint>,
  tables: () => Promise<string[]>,
  also: readonly string[] = [],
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
  const absent = also.filter((name) => typeof entries[name] !== 'string');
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

/** The entries of two fingerprints that differ. Throws for one that `whole` did not check. */
export function changed(before: Fingerprint, after: Fingerprint): string[] {
  for (const [name, one] of Object.entries({ before, after }))
    if (!known.has(one))
      throw new Error(`changed: "${name}" is no fingerprint that was checked against the catalog`);
  return Object.keys({ ...before, ...after }).filter((k) => before[k] !== after[k]);
}
