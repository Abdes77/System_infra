// The tables the standby copies (docs/design/part-31.md 2.2, KSB4). `standbyTables(sql)` lists every
// ordinary and partitioned table that is not a partition, outside the system schemas (the list of
// `tableNames` of tools/backup/restore.mjs), minus STANDBY_SKIP; the publication `erp_standby`
// names exactly these, `with (publish_via_partition_root = true)`, so a partition's rows travel
// through its parent. `checkPublishable(sql)` reports the listed tables logical replication cannot
// copy safely: no primary key and no other replica identity (updates and deletes are matched by
// it), or unlogged (never published). `tableDigests(sql, tables)` is the comparison of the two
// sides: per table the row count and 16 bucket sums, in one snapshot.
import { tableNames } from '../backup/restore.mjs';

/**
 * What is never copied, and why. `schema.*` matches every table of the schema; a name that does
 * not exist is ignored, so the list fits every version of the database.
 */
export const STANDBY_SKIP = Object.freeze([
  {
    name: 'meta.schema_migrations',
    reason:
      'the standby is migrated by itself, before its primary; copying the rows would collide with its own',
  },
  { name: 'standby.state', reason: 'each side keeps its own role (primary, standby or none)' },
  {
    name: 'staff_reach.*',
    reason:
      'each side keeps its own record of which role holds the staff rights there: rights are not copied, and the oid of a role is another one on another server',
  },
  {
    name: 'pgboss.*',
    reason:
      'the job queue is disposable and rebuilt after a switch (decision 016); pg-boss also makes partitions at run time',
  },
  {
    name: 'jobs.due',
    reason: 'pointers to due jobs, rebuilt after a switch (part 2, 2.12)',
  },
  {
    name: 'jobs.workers',
    reason: 'worker heartbeats, rewritten by the workers after a switch (part 2, 2.12)',
  },
  {
    name: 'feed.ticks',
    reason:
      "pointers of the change feed (part 6, 2.3) by the primary's own transaction numbers, which mean nothing on another server; emptied part by part with truncate, which a publication by the root does not send, so a copy would only grow",
  },
  {
    name: 'tenant.change_log',
    reason:
      'the change feed itself (part 6, 2.2), for the same two reasons; after a switch feed:reset raises the epoch, which is copied, and every browser reads again',
  },
  ...['tenant.totals_rollups', 'tenant.totals_rollup_rows', 'tenant.totals_rollup_members'].map(
    (name) => ({
      name,
      reason:
        "stored totals (part 32): they follow the change log, which is not copied, by the primary's own transaction numbers, so here they would call themselves complete without the last changes; without them every total is computed over the records until the daily totals.plan makes them again",
    }),
  ),
]);

/**
 * The skipped tables a database empties when it is made a standby (`standby:init`, also `--rebuild`
 * of an old primary): the change feed and the stored totals. What they hold was written while this
 * server was a primary; nothing reads it on a standby, a tenant deleted on the primary would keep
 * its rows here for good (no delete of a table that is not copied arrives), and after the next
 * switch `feed:reset` makes every browser read again anyway. Old stored totals must be gone before
 * that switch: they would answer for records that changed since. A name that does not exist is
 * ignored.
 */
export const STANDBY_EMPTIED = Object.freeze([
  'feed.ticks',
  'tenant.change_log',
  'tenant.totals_rollups',
  'tenant.totals_rollup_rows',
  'tenant.totals_rollup_members',
]);

/** The skip entry that matches `table` (`schema.table`), or undefined. */
export function skipEntryOf(table, skip = STANDBY_SKIP) {
  const schema = table.slice(0, table.indexOf('.'));
  return skip.find((s) => s.name === table || s.name === `${schema}.*`);
}

/** A list of names as one JSON parameter, read back with json_array_elements_text. */
const textArray = (list) => JSON.stringify(list);

const byCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The sorted `schema.table` names the standby copies: every ordinary and partitioned table that is
 * not a partition, outside the system schemas, minus `skip` (STANDBY_SKIP by default).
 */
export async function standbyTables(sql, skip = STANDBY_SKIP) {
  const names = await tableNames(sql);
  return names.filter((t) => !skipEntryOf(t, skip)).sort(byCodePoint);
}

/**
 * The listed tables logical replication cannot copy safely, `[{ table, problem }]` sorted by table:
 * without a primary key and with the default replica identity, with replica identity `nothing`, or
 * unlogged. Empty when every listed table can be published.
 */
export async function checkPublishable(sql, skip = STANDBY_SKIP) {
  const tables = await standbyTables(sql, skip);
  if (tables.length === 0) return [];
  const rows = await sql`
    select n.nspname || '.' || c.relname as table,
           c.relpersistence as persistence,
           c.relreplident as identity,
           exists (select 1 from pg_catalog.pg_index i
                    where i.indrelid = c.oid and i.indisprimary) as "hasKey"
      from pg_catalog.pg_class c
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
     where c.relkind in ('r', 'p')
       and (n.nspname || '.' || c.relname) = any(array(select pg_catalog.json_array_elements_text(${textArray(tables)}::pg_catalog.text::pg_catalog.json)))`;
  const out = [];
  for (const r of rows) {
    if (r.persistence === 'u') {
      out.push({ table: r.table, problem: 'unlogged: logical replication does not publish it' });
    } else if (r.identity === 'n') {
      out.push({
        table: r.table,
        problem: 'replica identity nothing: its updates and deletes cannot be copied',
      });
    } else if (r.identity === 'd' && !r.hasKey) {
      out.push({
        table: r.table,
        problem:
          'no primary key and no replica identity full: its updates and deletes cannot be matched',
      });
    }
  }
  return out.sort((a, b) => byCodePoint(a.table, b.table));
}

export const DIGEST_BUCKETS = 16;

/**
 * Per table of `tables` (`schema.table`): `{ rows, sums }`, the row count and 16 bucket sums. A
 * row's bucket comes from a hash of its primary key's text (of the whole row for a table without
 * one), and a bucket's sum is the sum of `hashtextextended(row::text, 0)` of its rows, as decimal
 * text. Read in one read-only, repeatable-read transaction with `row_security = off` (the caller
 * connects as a superuser or a BYPASSRLS role; erp_migrator is bound by forced row security and
 * would see no tenant rows) and fixed output settings, so both sides print every value alike.
 * A table that does not exist fails the call.
 */
export async function tableDigests(sql, tables) {
  const wanted = [...new Set(tables)].sort(byCodePoint);
  if (wanted.length === 0) return {};
  return sql.begin('isolation level repeatable read read only', async (tx) => {
    await tx`set local row_security = off`;
    for (const [name, value] of [
      ['TimeZone', 'UTC'],
      ['DateStyle', 'ISO, YMD'],
      ['IntervalStyle', 'postgres'],
      ['extra_float_digits', '1'],
      ['bytea_output', 'hex'],
    ]) {
      await tx`select pg_catalog.set_config(${name}, ${value}, true)`;
    }
    const found = await tx`
      select n.nspname || '.' || c.relname as name,
             pg_catalog.quote_ident(n.nspname) || '.' || pg_catalog.quote_ident(c.relname) as ident,
             array(select pg_catalog.quote_ident(a.attname)
                     from pg_catalog.pg_index i
                     cross join lateral pg_catalog.unnest(i.indkey) with ordinality k(attnum, ord)
                     join pg_catalog.pg_attribute a on a.attrelid = c.oid and a.attnum = k.attnum
                    where i.indrelid = c.oid and i.indisprimary
                    order by k.ord) as key
        from pg_catalog.pg_class c
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
       where c.relkind in ('r', 'p')
         and (n.nspname || '.' || c.relname) = any(array(select pg_catalog.json_array_elements_text(${textArray(wanted)}::pg_catalog.text::pg_catalog.json)))`;
    const byName = new Map(found.map((t) => [t.name, t]));
    const missing = wanted.filter((t) => !byName.has(t));
    if (missing.length > 0) throw new Error(`no such table: ${missing.join(', ')}`);
    const out = {};
    for (const name of wanted) {
      const t = byName.get(name);
      const row = 'standby_digest_row';
      const keyText =
        t.key.length > 0
          ? `row(${t.key.map((c) => `${row}.${c}`).join(', ')})::pg_catalog.text`
          : `row(${row}.*)::pg_catalog.text`;
      const buckets = await tx.unsafe(
        `select (pg_catalog.hashtextextended(${keyText}, 0) & ${DIGEST_BUCKETS - 1})::pg_catalog.int4 as b,
                count(*)::pg_catalog.text as n,
                sum(pg_catalog.hashtextextended(row(${row}.*)::pg_catalog.text, 0))::pg_catalog.text as s
           from ${t.ident} ${row}
          group by 1`,
      );
      const sums = Array.from({ length: DIGEST_BUCKETS }, () => '0');
      let rows = 0;
      for (const b of buckets) {
        sums[b.b] = b.s;
        rows += Number(b.n);
      }
      out[name] = { rows, sums };
    }
    return out;
  });
}
