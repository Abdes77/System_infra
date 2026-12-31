// The seed rows of migrations on a streaming standby (docs/design/part-31.md 2.4). `standby:migrate`
// runs every migration on the standby first, so a migration that inserts rows writes them there
// too; the primary's own rows of that migration then collide with them and `disable_on_error` stops
// the copy. Rows of published tables come only from the primary, so between the migration of the
// standbys and that of the primaries the standby's own inserts are deleted. `openSeeds(pairs)`
// looks at every pair and gives `standbyMigrate` the steps:
//   - the look: a pair is either this pair's streaming standby, or a standby before its first
//     `standby:init` (role `none`, no subscription, no tenant), which is migrated and never touched
//     here; any other database is refused before anything is changed;
//   - `mark()`: the comment on the subscription, as its owner erp_replicator, holds
//     `{ phase: 'migrating', boundary }`, `boundary` = a transaction id of the standby before the
//     migration. A run that stopped or was killed leaves its mark, and the next run finishes it;
//   - `purge(applied)`: the rows written since the boundary (`xmin`) whose key the primary lacks are
//     the standby's own inserts (rows that came by the copy exist on the primary); they are deleted
//     in one transaction with the mark `{ phase: 'purged', files }`;
//   - `finish()`: the mark is cleared once the standby has applied what the primaries wrote.
// An UPDATE that arrives carries the whole row and one whose row is missing is skipped, so the
// standby's own updates converge by themselves and only its own inserts are deleted. The copy is
// never disabled or paused. `pendingSeeds` reads the mark for the switch and `standby:resume`.
import { databaseName, isTransient } from '../../packages/db/src/migrate.ts';
import { requireSource } from './config.mjs';
import { waitFor } from './pg-local.mjs';
import { closeDb, connectDb } from './roles.mjs';
import { cleanError, StandbyError, standbyCleaner } from './secrets.mjs';
import { tenantTablesWithRows } from './setup.mjs';
import { standbyStatus } from './status.mjs';
import {
  assertSameDatabase,
  assertSourceIsPrimary,
  quoteIdent,
  quoteLiteral,
  subscriptionExists,
  subscriptionName,
} from './sync.mjs';
import { standbyTables } from './tables.mjs';

const APP = 'erp-standby-migrate';
/** One `standby:migrate` at a time on a standby: a session lock of the connection the run holds. */
const LOCK = 'erp:standby:migrate';
const LOCK_WAIT_MS = 60_000;
/** Rows read on the standby, and looked up on the primary, at a time. */
const PAGE_ROWS = 1000;
/**
 * Rows the primary lacked are looked up again after this pause before they are deleted: a row can
 * arrive by the copy a moment before its transaction is visible on the primary.
 */
const SETTLE_MS = 1000;
/** Deletes can fire triggers that write rows; the purge deletes those too, in at most so many passes. */
const MAX_PASSES = 5;
const PURGE_TRIES = 5;
/**
 * Below `deadlock_timeout` (1 s), so a purge that waits for the copy's worker gives way and is
 * tried again: a deadlock could end the worker instead, and an error of the worker stops the copy.
 */
const PURGE_LOCK_TIMEOUT = '500ms';
/** How long `finish` waits for the standby to apply the primary's position. */
export const FINISH_WAIT_MS = 60_000;
/**
 * How far the standby's sequences go ahead of the primary's before it is migrated: a seed row whose
 * id comes from a sequence never takes the id of a row that is about to arrive.
 */
const SEQUENCE_GAP = 1_000_000;

const byCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const refuse = (code, message) => new StandbyError(code, message);

// ---------- the decisions (pure) ----------

/**
 * What the database behind the standby URL of `pairName` is: `'set-up'` (this pair's standby with
 * its subscription) or `'not-set-up'` (before the first `standby:init`). Anything else is refused.
 */
export function seedPairKind(pairName, { role, pair, subscribed }) {
  if (role === 'standby' && pair === pairName && subscribed) return 'set-up';
  if (role === 'none' && !subscribed) return 'not-set-up';
  const why =
    role === 'standby' && pair === pairName
      ? `it has no subscription ${subscriptionName(pairName)}; run pnpm standby:init --rebuild`
      : `standby.state is ${role}${pair ? ` of "${pair}"` : ''}${subscribed ? ' with a subscription' : ''}; check STANDBY_URLS`;
  throw refuse(
    'NOT_A_STANDBY',
    `the standby of "${pairName}" is not this pair's standby: ${why} (nothing was changed)`,
  );
}

/**
 * The mark in the comment `text` of the subscription of `pairName`: null without a comment, else
 * `{ phase, boundary, files }` (`boundary` null for `purged`). A comment that is no mark is refused:
 * guessing would lose track of seed rows.
 */
export function parseSeedMark(text, pairName) {
  if (text === null || text === undefined || text === '') return null;
  let mark;
  try {
    mark = JSON.parse(text);
  } catch {
    mark = null;
  }
  const files = mark?.files ?? [];
  const boundary = mark?.boundary ?? null;
  const valid =
    (mark?.phase === 'migrating' || mark?.phase === 'purged') &&
    Array.isArray(files) &&
    files.every((f) => typeof f === 'string') &&
    (mark.phase === 'migrating'
      ? typeof boundary === 'string' && /^[0-9]{1,20}$/.test(boundary)
      : boundary === null);
  if (!valid) {
    throw refuse(
      'MARK',
      `the comment on the subscription ${subscriptionName(pairName)} is not a mark of standby:migrate; ` +
        'read it on the standby (it belongs to the unfinished migration run, if any) and correct it',
    );
  }
  return { phase: mark.phase, boundary, files };
}

/** The mark a run writes before it migrates: a boundary left by an earlier run is kept. */
export function nextMark(earlier, currentXid) {
  const mark = { phase: 'migrating', boundary: earlier?.boundary ?? currentXid };
  // Files whose rows an earlier run purged and that no run has seen arrive again.
  if (earlier && earlier.files.length > 0) mark.files = earlier.files;
  return mark;
}

/**
 * The order to delete in: every table before the tables it references. `references` is
 * `[{ child, parent }]`; tables that reference each other in a ring come in the order of `tables`.
 */
export function deleteOrder(tables, references) {
  const children = new Map(tables.map((t) => [t, []]));
  for (const { child, parent } of references) {
    if (child !== parent && children.has(child)) children.get(parent)?.push(child);
  }
  const out = new Set();
  const seen = new Set();
  const visit = (table) => {
    if (seen.has(table)) return;
    seen.add(table);
    for (const child of children.get(table)) visit(child);
    out.add(table);
  };
  for (const table of tables) visit(table);
  return [...out];
}

/**
 * The rows of `rows` (`[{ key, … }]`) that go. A table that no subscription fills holds the
 * standby's own rows only: every row goes, whatever the primary has. Of the others go those
 * whose key is not among `onPrimary` (a Set of keys).
 */
export function rowsToDelete(rows, { subscribed, onPrimary }) {
  return subscribed ? rows.filter((r) => !onPrimary.has(r.key)) : rows;
}

/**
 * The primary's address for the purge of `pair`, or null when there is nothing to purge: its standby
 * applied no file (`applied` of `migrate()`), is not ahead of its primary (`ahead`) and had no mark
 * of an earlier run. Only a purge needs STANDBY_SOURCE_URLS; without it the run stops here.
 */
export function purgeSource(pair, { earlier, ahead, applied }) {
  const database = databaseName(pair.standbyUrl);
  const needed = earlier || ahead.length > 0 || applied.some((a) => a.database === database);
  return needed ? requireSource(pair) : null;
}

/**
 * The condition "the transaction id `xid` (an expression of type xid) is at or after `boundary`"
 * (a 64-bit id as text): the distance on the 32-bit circle, so it holds across a wraparound.
 */
export function sinceBoundary(xid, boundary) {
  const start = BigInt(boundary) % 2n ** 32n;
  return `((${xid}::pg_catalog.text::pg_catalog.int8 - ${start} + 4294967296) % 4294967296) < 2147483648`;
}

// ---------- the mark ----------

async function readMark(sql, pairName) {
  const [row] = await sql`
    select pg_catalog.obj_description(s.oid, 'pg_subscription') as text
      from pg_catalog.pg_subscription s
     where s.subname = ${subscriptionName(pairName)}
       and s.subdbid = (select oid from pg_catalog.pg_database where datname = pg_catalog.current_database())`;
  return parseSeedMark(row?.text, pairName);
}

/**
 * The unfinished seeds of the pair's standby, read over `sql` (erp_migrator or erp_replicator at
 * the standby): null, or `{ phase, files }`. `migrating`: a run stopped before its purge, the
 * standby holds seed rows of its own. `files` (`<kind>/<name>`) are applied on the standby while the
 * rows they seed were purged and may not have arrived from the primary yet.
 */
export async function pendingSeeds(sql, pairName) {
  const mark = await readMark(sql, pairName);
  return mark && { phase: mark.phase, files: mark.files };
}

async function writeMark(sql, pairName, mark) {
  const text = mark ? quoteLiteral(JSON.stringify(mark)) : 'null';
  await sql.unsafe(`comment on subscription ${quoteIdent(subscriptionName(pairName))} is ${text}`);
}

// ---------- reading the two sides ----------

async function withDb(url, run) {
  const sql = connectDb(url, APP);
  try {
    return await run(sql);
  } finally {
    await closeDb(sql);
  }
}

/** `standby.state` over `sql`; role `none` in a database without it (a standby never migrated). */
async function readState(sql) {
  const [{ exists }] = await sql`
    select pg_catalog.to_regclass('standby.state') is not null as exists`;
  const [state] = exists ? await sql`select role, pair from standby.state where id = 1` : [];
  return { role: state?.role ?? 'none', pair: state?.pair ?? null };
}

const migrationsOf = async (sql) =>
  (await sql`select kind || '/' || name as file from meta.schema_migrations`).map((r) => r.file);

/** The files the standby applied and its primary did not, sorted. */
async function filesAhead(pair, standby) {
  const onStandby = await migrationsOf(standby);
  const onPrimary = new Set(await withDb(pair.primaryUrl, migrationsOf));
  return onStandby.filter((f) => !onPrimary.has(f)).sort(byCodePoint);
}

/**
 * The tables `names` in the database of `sql`, by name: `{ name, ident, only, key, columns,
 * subscribed }`. `key` lists the columns of the primary key, else of the replica identity index;
 * `columns` maps each column to its type; `subscribed` is true when the copy of the pair fills it.
 */
async function readTables(sql, names, pairName) {
  const rows = await sql`
    select n.nspname || '.' || c.relname as name,
           pg_catalog.quote_ident(n.nspname) || '.' || pg_catalog.quote_ident(c.relname) as ident,
           case when c.relkind = 'p' then '' else 'only ' end as only,
           array(select a.attname::pg_catalog.text
                   from pg_catalog.pg_index i
                   cross join lateral pg_catalog.unnest(i.indkey) with ordinality k(attnum, ord)
                   join pg_catalog.pg_attribute a on a.attrelid = c.oid and a.attnum = k.attnum
                  where i.indexrelid = (select x.indexrelid from pg_catalog.pg_index x
                                         where x.indrelid = c.oid and (x.indisprimary or x.indisreplident)
                                         order by x.indisprimary desc limit 1)
                  order by k.ord) as key,
           (select pg_catalog.json_object_agg(a.attname, pg_catalog.format_type(a.atttypid, a.atttypmod))
              from pg_catalog.pg_attribute a
             where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped) as columns,
           exists (select 1 from pg_catalog.pg_subscription_rel r
                     join pg_catalog.pg_subscription s on s.oid = r.srsubid
                    where r.srrelid = c.oid and s.subname = ${subscriptionName(pairName)}) as subscribed
      from pg_catalog.pg_class c
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
     where c.relkind in ('r', 'p')
       and (n.nspname || '.' || c.relname) = any(array(select pg_catalog.json_array_elements_text(${JSON.stringify(names)}::pg_catalog.text::pg_catalog.json)))`;
  return new Map(rows.map((r) => [r.name, { ...r, columns: r.columns ?? {} }]));
}

/** The foreign keys of the database of `sql`: `{ child, parent, columns, refColumns }` by name. */
async function readReferences(sql) {
  const columns = (relation, numbers) => sql`
    array(select a.attname::pg_catalog.text
            from pg_catalog.unnest(${numbers}) with ordinality k(attnum, ord)
            join pg_catalog.pg_attribute a on a.attrelid = ${relation} and a.attnum = k.attnum
           order by k.ord)`;
  return sql`
    select cn.nspname || '.' || c.relname as child, pn.nspname || '.' || p.relname as parent,
           ${columns(sql`f.conrelid`, sql`f.conkey`)} as columns,
           ${columns(sql`f.confrelid`, sql`f.confkey`)} as "refColumns"
      from pg_catalog.pg_constraint f
      join pg_catalog.pg_class c on c.oid = f.conrelid
      join pg_catalog.pg_namespace cn on cn.oid = c.relnamespace
      join pg_catalog.pg_class p on p.oid = f.confrelid
      join pg_catalog.pg_namespace pn on pn.oid = p.relnamespace
     where f.contype = 'f' and f.conparentid = 0
     order by f.conname, f.oid`;
}

// ---------- the purge ----------

/** `alias`'s columns as one JSON array of texts: a key that reads the same on both sides. */
const jsonOf = (alias, columns) =>
  `pg_catalog.json_build_array(${columns.map((c) => `${alias}.${quoteIdent(c)}::pg_catalog.text`).join(', ')})::pg_catalog.text`;

/** A list of versions of rows (`part` = the table or partition, `at` = its ctid) as a relation. */
const versions = (parameter, more = '') =>
  `pg_catalog.json_to_recordset(${parameter}::pg_catalog.text::pg_catalog.json) as d(part pg_catalog.oid, at pg_catalog.tid, xid pg_catalog.xid${more})`;
const versionsJson = (rows) => JSON.stringify(rows.map(({ part, at, xid }) => ({ part, at, xid })));

/** The pages of `select` over `tx`, through a cursor: no table is held in memory. */
async function* pages(tx, select) {
  await tx.unsafe(`declare standby_seeds no scroll cursor for ${select}`);
  for (;;) {
    const rows = await tx.unsafe(`fetch forward ${PAGE_ROWS} from standby_seeds`);
    if (rows.length === 0) break;
    yield rows;
  }
  await tx.unsafe('close standby_seeds');
}

/**
 * Looks the `keys` (texts of `jsonOf`) of `table` up on the primary: a Map from each key it has to
 * the JSON array of the row's `values` columns. `target` is the table there, undefined when the
 * primary lacks it.
 */
async function lookUp(source, table, target, keys, values = []) {
  const found = new Map();
  if (!target) return found;
  const missing = table.key.filter((c) => !(c in target.columns));
  if (missing.length > 0) {
    throw refuse('SEEDS', `the primary's ${table.name} lacks the key column ${missing.join(', ')}`);
  }
  const match = table.key
    .map((c, i) => `t.${quoteIdent(c)} = (x.v ->> ${i})::${target.columns[c]}`)
    .join(' and ');
  for (let i = 0; i < keys.length; i += PAGE_ROWS) {
    const page = keys.slice(i, i + PAGE_ROWS);
    const rows = await source.unsafe(
      `select x.n::pg_catalog.int4 as n, ${jsonOf('t', values)} as values
         from pg_catalog.json_array_elements($1::pg_catalog.text::pg_catalog.json) with ordinality x(v, n)
         join ${target.ident} t on ${match}`,
      [`[${page.join(',')}]`],
    );
    for (const r of rows) found.set(page[r.n - 1], JSON.parse(r.values));
  }
  return found;
}

/**
 * A copied table without a key cannot be purged: a row the migration changed and one it inserted
 * look alike. So a migration that wrote to one is refused (its transaction also recorded the file).
 */
async function assertKeylessUntouched(tx, table, written) {
  const [row] = await tx.unsafe(
    `select 1 from ${table.only}${table.ident} r
      where ${written}
        and r.xmin in (select m.xmin from meta.schema_migrations m) limit 1`,
  );
  if (!row) return;
  throw refuse(
    'SEEDS',
    `a migration wrote rows of ${table.name}, which has no primary key, so they cannot be told ` +
      "from the primary's rows; give it a primary key in a further migration",
  );
}

/**
 * The standby's own rows, by table name: `[{ part, at, xid, key }]` of each table that has any.
 * `written` is the condition on a row `r` of a copied table that makes it a candidate.
 */
async function findOwnRows(tx, source, { tables, targets, written, settleMs }) {
  const own = new Map();
  for (const table of tables.values()) {
    if (table.subscribed && table.key.length === 0) {
      await assertKeylessUntouched(tx, table, written);
      continue;
    }
    const select = `select r.tableoid::pg_catalog.oid::pg_catalog.text as part,
        r.ctid::pg_catalog.text as at, r.xmin::pg_catalog.text as xid, ${jsonOf('r', table.key)} as key
      from ${table.only}${table.ident} r
     where ${table.subscribed ? written : 'true'}`;
    const found = [];
    for await (const rows of pages(tx, select)) {
      found.push(...(await missingOnPrimary(source, table, targets, rows)));
    }
    if (found.length > 0) own.set(table.name, found);
  }
  if (own.size === 0) return own;
  await new Promise((resolve) => setTimeout(resolve, settleMs));
  for (const [name, rows] of own) {
    const still = await missingOnPrimary(source, tables.get(name), targets, rows);
    if (still.length > 0) own.set(name, still);
    else own.delete(name);
  }
  return own;
}

async function missingOnPrimary(source, table, targets, rows) {
  const { subscribed } = table;
  const keys = rows.map((r) => r.key);
  const onPrimary = subscribed
    ? await lookUp(source, table, targets.get(table.name), keys)
    : undefined;
  return rowsToDelete(rows, { subscribed, onPrimary });
}

/**
 * Rows that stay and reference a row that goes (a migration seeds a parent and points existing rows
 * at it) take back the primary's value of the foreign key, or null where the primary lacks the
 * column. The primary's own update of the row, whole, arrives later. Without this the delete
 * would be refused, or a cascade would delete rows whose later updates are then skipped. The rows
 * are locked as they are read: one the copy changed in between would be missed, and lost to the cascade.
 */
async function releaseReferences(tx, source, { reference, tables, targets, own }) {
  const child = tables.get(reference.child);
  const parent = tables.get(reference.parent);
  if (!child) return;
  const join = reference.columns
    .map((c, i) => `c.${quoteIdent(c)} = p.${quoteIdent(reference.refColumns[i])}`)
    .join(' and ');
  const rows = await tx.unsafe(
    `select c.tableoid::pg_catalog.oid::pg_catalog.text as part, c.ctid::pg_catalog.text as at,
            c.xmin::pg_catalog.text as xid, ${jsonOf('c', child.key)} as key
       from ${versions('$1')}
       join ${parent.only}${parent.ident} p
         on p.ctid = d.at and p.tableoid = d.part and p.xmin = d.xid
       join ${child.only}${child.ident} c on ${join}
      where not exists (select 1 from ${versions('$2')} where d.at = c.ctid and d.part = c.tableoid)
        for update of c`,
    [versionsJson(own.get(parent.name)), versionsJson(own.get(child.name) ?? [])],
  );
  if (rows.length === 0) return;
  const target = targets.get(child.name);
  const known = reference.columns.filter((c) => target && c in target.columns);
  const values = await lookUp(
    source,
    child,
    target,
    rows.map((r) => r.key),
    known,
  );
  const set = reference.columns.map((c) => {
    const at = known.indexOf(c);
    return `${quoteIdent(c)} = ${at < 0 ? 'null' : `(d.v ->> ${at})::${child.columns[c]}`}`;
  });
  await tx
    .unsafe(
      `update ${child.only}${child.ident} c set ${set.join(', ')}
         from ${versions('$1', ', v pg_catalog.json')}
        where c.ctid = d.at and c.tableoid = d.part and c.xmin = d.xid`,
      [JSON.stringify(rows.map(({ key, ...r }) => ({ ...r, v: values.get(key) ?? [] })))],
    )
    .catch((e) => {
      e.message =
        `rows of ${child.name} on the standby could not be released from the seed rows of ` +
        `${parent.name} (${reference.columns.join(', ')}): ${e.message}`;
      throw e;
    });
}

/** One purge in one transaction of the standby (`tx`), read against the primary (`source`). */
async function purgeOnce(tx, source, { pair, files, settleMs }) {
  // A purge deletes on this pair's standby only; the row lock holds off a switch until the commit.
  const [state] = await tx`select role, pair from standby.state where id = 1 for share`;
  const mark = await readMark(tx, pair.name);
  if (state?.role !== 'standby' || state.pair !== pair.name || mark?.phase !== 'migrating') {
    throw refuse('GUARD', `the standby of "${pair.name}" changed while standby:migrate ran`);
  }
  const names = await standbyTables(tx);
  const tables = await readTables(tx, names, pair.name);
  const targets = await readTables(source, names, pair.name);
  const references = await readReferences(tx);
  const order = deleteOrder(names, references);
  const deleted = {};
  // The first pass takes every row since the boundary; the next ones only rows this transaction
  // wrote itself, so rows that come and go on a busy primary never keep the purge going.
  let written = sinceBoundary('r.xmin', mark.boundary);
  for (let pass = 1; ; pass++) {
    const own = await findOwnRows(tx, source, { tables, targets, written, settleMs });
    if (own.size === 0) break;
    if (pass > MAX_PASSES) {
      throw refuse('SEEDS', `deleting seed rows keeps writing rows: ${[...own.keys()].join(', ')}`);
    }
    for (const name of order) {
      if (!own.has(name)) continue;
      for (const reference of references) {
        if (reference.parent === name) {
          await releaseReferences(tx, source, { reference, tables, targets, own });
        }
      }
      const table = tables.get(name);
      const result = await tx
        .unsafe(
          `delete from ${table.only}${table.ident} r using ${versions('$1')}
            where r.ctid = d.at and r.tableoid = d.part and r.xmin = d.xid`,
          [versionsJson(own.get(name))],
        )
        .catch((e) => {
          e.message =
            `the seed rows of ${name} on the standby could not be deleted: ${e.message} (when this ` +
            `returns, pnpm standby:init --names ${pair.name} --rebuild copies the standby anew)`;
          throw e;
        });
      if (result.count > 0) deleted[name] = (deleted[name] ?? 0) + result.count;
    }
    const [{ xid }] =
      await tx`select pg_catalog.pg_current_xact_id()::pg_catalog.xid::pg_catalog.text as xid`;
    written = `r.xmin = '${xid}'::pg_catalog.xid`;
  }
  await writeMark(tx, pair.name, { phase: 'purged', files });
  return deleted;
}

async function purgePair(sql, pair, sourceUrl, options) {
  return withDb(sourceUrl, async (source) => {
    // On another database every row would look absent.
    await withDb(pair.primaryUrl, (primary) => assertSourceIsPrimary(pair.name, primary, source));
    // Read committed on both sides: each look-up sees every row the primary has at that moment.
    const attempt = () =>
      source.begin('isolation level read committed read only', async (reader) => {
        await reader`set local row_security = off`;
        return sql.begin('isolation level read committed', async (tx) => {
          await tx`set local row_security = off`;
          await tx.unsafe(`set local lock_timeout = '${PURGE_LOCK_TIMEOUT}'`);
          for (const side of [tx, reader]) {
            await side.unsafe(`set local datestyle = 'ISO, YMD'; set local extra_float_digits = 1`);
          }
          return purgeOnce(tx, reader, { pair, ...options });
        });
      });
    for (let n = 1; ; n++) {
      try {
        return await attempt();
      } catch (e) {
        if (n >= PURGE_TRIES || !isTransient(e)) throw e;
      }
    }
  });
}

// ---------- the sequences ----------

/** Moves the standby's sequences SEQUENCE_GAP ahead of the primary's (never back). */
async function advanceSequences(pair, replicator) {
  const read = (sql) => sql`
    select schemaname || '.' || sequencename as name,
           pg_catalog.quote_ident(schemaname) || '.' || pg_catalog.quote_ident(sequencename) as ident,
           coalesce(last_value, start_value)::pg_catalog.text as value,
           max_value::pg_catalog.text as max, increment_by > 0 as ascending
      from pg_catalog.pg_sequences
     where schemaname not in ('pg_catalog', 'information_schema')`;
  const onPrimary = new Map((await withDb(pair.primaryUrl, read)).map((r) => [r.name, r]));
  for (const s of await read(replicator)) {
    const p = onPrimary.get(s.name);
    if (!p?.ascending) continue;
    const goal = BigInt(p.value) + BigInt(SEQUENCE_GAP);
    if (goal > BigInt(s.max) || BigInt(s.value) >= goal) continue;
    await replicator`select pg_catalog.setval(${s.ident}::pg_catalog.regclass, ${String(goal)}::pg_catalog.int8, true)`;
  }
}

// ---------- the steps of standby:migrate ----------

/**
 * Refuses a database of role `none` that holds tenants: a live one behind a wrong address, which no
 * migration may reach by this way, or a restored copy; `standby:init` refuses it as well.
 */
async function assertNoTenants(sql) {
  const withRows = await sql.begin('read only', async (tx) => {
    await tx`set local row_security = off`;
    return tenantTablesWithRows(tx);
  });
  if (withRows.length === 0) return;
  throw refuse(
    'GUARD',
    `it holds data (rows in ${withRows.slice(0, 5).join(', ')}) and was never set up as a standby, so it ` +
      'looks like a live database; check STANDBY_URLS (nothing was changed)',
  );
}

/** Looks at the standby of `pair`; for a set-up pair the run keeps the connection and its lock. */
async function look(pair) {
  const sql = connectDb(pair.replicatorUrl, APP);
  try {
    const kind = await withDb(pair.standbyUrl, async (standby) => {
      await assertSameDatabase(pair.name, standby, sql);
      const state = await readState(standby);
      return seedPairKind(pair.name, {
        ...state,
        subscribed: await subscriptionExists(sql, pair.name),
      });
    });
    if (kind === 'not-set-up') {
      await assertNoTenants(sql);
      await closeDb(sql);
      return null;
    }
    await waitFor(
      async () => {
        const [row] = await sql`
          select pg_catalog.pg_try_advisory_lock(pg_catalog.hashtextextended(${LOCK}, 0)) as held`;
        return row.held;
      },
      { timeoutMs: LOCK_WAIT_MS, label: `another standby:migrate on "${pair.name}" to end` },
    );
    const earlier = await readMark(sql, pair.name);
    return { pair, sql, earlier, marked: false, lacking: (earlier?.files.length ?? 0) > 0 };
  } catch (e) {
    await closeDb(sql);
    throw new StandbyError(e.code ?? 'FAILED', `the standby of "${pair.name}": ${e.message}`);
  }
}

/** Waits until the standby has applied a beat made on the primary now; why not, or undefined. */
async function catchUp(pair, clean, timeoutMs) {
  // The beat is a row of the primary: it arrives after everything written before it (as the switch).
  const beatAt = await withDb(requireSource(pair), async (source) => {
    const [row] = await source`select beat_at as "beatAt" from standby.beat()`;
    return row.beatAt.getTime();
  });
  const status = await waitFor(
    async () => {
      const s = await standbyStatus(pair, { clean });
      if (s.state === 'disabled' || s.state === 'broken') return s;
      return s.state === 'streaming' && Date.parse(s.dataUpTo) >= beatAt ? s : false;
    },
    { timeoutMs, intervalMs: 250, label: 'the standby to apply what the primary wrote' },
  );
  if (status.state === 'streaming') return undefined;
  // An app row with a seed's key, written before the purge, stops the copy again after a resume.
  return `the copy is ${status.state}; run pnpm standby:resume, or pnpm standby:init --rebuild when it stops again`;
}

/**
 * Looks at every pair of `pairs`, changing nothing, and returns the steps of `standbyMigrate` (see
 * the head of this file). Refuses unless each is this pair's streaming standby or a standby not set
 * up yet. `log` gets lines; the caller cleans them and every error. `close()` ends the connections.
 */
export async function openSeeds(
  pairs,
  {
    log = () => {},
    clean = standbyCleaner(),
    settleMs = SETTLE_MS,
    finishWaitMs = FINISH_WAIT_MS,
  } = {},
) {
  const runs = [];
  const close = () => Promise.all(runs.map((r) => closeDb(r.sql)));
  try {
    for (const pair of pairs) {
      const run = await look(pair);
      if (run) runs.push(run);
    }
  } catch (e) {
    await close();
    throw e;
  }
  const names = (list) => list.map((r) => r.pair.name).join(', ');

  return {
    close,

    /** Step 1: marks every set-up standby, before it is migrated. */
    async mark() {
      for (const run of runs) {
        const { pair, sql, earlier } = run;
        if (earlier) {
          log(`standby:migrate ${pair.name}: finishing an earlier run that stopped`);
        }
        await advanceSequences(pair, sql);
        await sql.begin(async (tx) => {
          const [{ xid }] =
            await tx`select pg_catalog.pg_current_xact_id()::pg_catalog.text as xid`;
          await writeMark(tx, pair.name, nextMark(earlier, xid));
        });
        run.marked = true;
      }
    },

    /**
     * Step 3: deletes the standbys' own rows. `applied` is the list of `migrate()`. A pair whose
     * standby applied no file, had no mark and is not ahead of its primary is not scanned; its
     * mark is cleared.
     */
    async purge(applied) {
      for (const run of runs) {
        const { pair, sql, earlier } = run;
        const ahead = await filesAhead(pair, sql);
        const sourceUrl = purgeSource(pair, { earlier, ahead, applied });
        if (sourceUrl === null) {
          await writeMark(sql, pair.name, null);
          run.marked = false;
          continue;
        }
        const files = [...new Set([...(earlier?.files ?? []), ...ahead])].sort(byCodePoint);
        const deleted = await purgePair(sql, pair, sourceUrl, { files, settleMs });
        run.lacking = files.length > 0;
        const counts = Object.entries(deleted).map(([table, n]) => `${table} ${n}`);
        log(
          `standby:migrate ${pair.name}: ${
            counts.length > 0
              ? `seed rows deleted on the standby (${counts.join(', ')}); the primary's rows replace them`
              : 'no seed rows of its own on the standby'
          }`,
        );
      }
    },

    /**
     * Step 5: clears each mark once the standby has caught up. Never fails the run: a mark that
     * stays is cleared by the next one. Returns the names of the pairs whose mark stays.
     */
    async finish() {
      for (const run of runs) {
        const { pair, sql } = run;
        if (!run.marked) continue;
        let why;
        try {
          why = await catchUp(pair, clean, finishWaitMs);
          if (!why) await writeMark(sql, pair.name, null);
        } catch (e) {
          why = cleanError(e, clean).message;
        }
        if (why) {
          log(
            `standby:migrate ${pair.name}: the mark of this run stays (${why}); the next pnpm standby:migrate clears it`,
          );
        } else run.marked = false;
      }
      return runs.filter((r) => r.marked).map((r) => r.pair.name);
    },

    /** What the last line of a failed run adds: how to go on, and why not to switch over. */
    unfinished() {
      const open = runs.filter((r) => r.marked);
      if (open.length === 0) return '';
      const lacking = open.filter((r) => r.lacking);
      return lacking.length > 0
        ? `; run pnpm standby:migrate again and do not switch over before: the standby (${names(lacking)}) lacks rows that its applied files seed`
        : `; run pnpm standby:migrate again to finish: the standby (${names(open)}) may hold seed rows of its own`;
    },
  };
}
