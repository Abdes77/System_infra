// Keeping a standby in step (docs/design/part-31.md 2.5): logical replication copies rows, not
// structure nor sequence values. `standbySync(pair)` runs after `standby:migrate`, at the end of
// `standby:init` and hourly from the watcher:
//   - tables: every table of `standbyTables` missing from the publication `erp_standby` is added
//     (a table that cannot be published safely stops the sync first, so a primary never gets a
//     published table whose updates it would refuse);
//   - parts: for each partitioned parent in the publication, parts the primary has and the standby
//     lacks are created there with the bound of `pg_get_expr(relpartbound, oid)` (and the
//     primary's row security and policies), parts the primary dropped are dropped there; nothing
//     else is touched;
//   - when tables were added, the subscription is refreshed with `copy_data = true`, which copies
//     the rows a new table already holds; the parts come first, so those rows find their part;
//   - sequences: each `last_value` of `pg_sequences` on the primary that is larger than the
//     standby's is set there with `setval`.
// The primary is read and changed as erp_migrator (it owns the publication, the tables and the
// sequences); the standby's parts are made as erp_migrator, its subscription and sequences are
// changed as erp_replicator (the subscription's owner, member of pg_write_all_data).
import { randomInt } from 'node:crypto';
import { closeDb, connectDb } from './roles.mjs';
import { cleanError, StandbyError, standbyCleaner } from './secrets.mjs';
import { checkPublishable, standbyTables } from './tables.mjs';

export const PUBLICATION = 'erp_standby';

/**
 * The subscription and replication-slot name of a pair: `erp_standby_<name>`, with `-` written
 * `_` (a slot name holds lower-case letters, digits and underscores only; pair names hold no `_`,
 * so two pairs never share one).
 */
export function subscriptionName(pairName) {
  return `erp_standby_${pairName.replaceAll('-', '_')}`;
}

export const quoteIdent = (name) => `"${String(name).replaceAll('"', '""')}"`;
export const quoteLiteral = (text) => `'${String(text).replaceAll("'", "''")}'`;
const qualified = (schema, name) => `${quoteIdent(schema)}.${quoteIdent(name)}`;
const byCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// ---------- the publication ----------

/** True when the publication exists in the database of `sql`. */
export async function publicationExists(sql) {
  const rows = await sql`select 1 from pg_catalog.pg_publication where pubname = ${PUBLICATION}`;
  return rows.length > 0;
}

/** The `schema.table` names of the tables the publication lists, sorted. */
export async function publishedTables(sql) {
  const rows = await sql`
    select n.nspname || '.' || c.relname as name
      from pg_catalog.pg_publication p
      join pg_catalog.pg_publication_rel pr on pr.prpubid = p.oid
      join pg_catalog.pg_class c on c.oid = pr.prrelid
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
     where p.pubname = ${PUBLICATION}`;
  return rows.map((r) => r.name).sort(byCodePoint);
}

/** `schema.table` as a quoted name; the name comes from the catalog, so it has one dot between parts. */
async function identsOf(sql, tables) {
  const rows = await sql`
    select n.nspname || '.' || c.relname as name,
           pg_catalog.quote_ident(n.nspname) || '.' || pg_catalog.quote_ident(c.relname) as ident
      from pg_catalog.pg_class c
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
     where c.relkind in ('r', 'p')
       and (n.nspname || '.' || c.relname) = any(array(select pg_catalog.json_array_elements_text(${JSON.stringify(tables)}::pg_catalog.text::pg_catalog.json)))`;
  const byName = new Map(rows.map((r) => [r.name, r.ident]));
  const missing = tables.filter((t) => !byName.has(t));
  if (missing.length > 0) throw new StandbyError('SYNC', `no such table: ${missing.join(', ')}`);
  return tables.map((t) => byName.get(t));
}

/** Refuses when a listed table cannot be published safely (KSB4, `checkPublishable`). */
export async function assertPublishable(primary) {
  const problems = await checkPublishable(primary);
  if (problems.length === 0) return;
  throw new StandbyError(
    'PUBLISHABLE',
    `tables the standby cannot copy safely (give each a primary key):\n${problems
      .map((p) => `${p.table}: ${p.problem}`)
      .join('\n')}`,
  );
}

/**
 * Makes the publication on the primary or completes it: the tables of `standbyTables` and no other
 * (one skipped since is taken out), `publish_via_partition_root = true`. Returns the tables it added
 * (all of them when it made the publication). The caller has checked `assertPublishable`.
 */
export async function ensurePublication(primary) {
  const tables = await standbyTables(primary);
  if (tables.length === 0) throw new StandbyError('SYNC', 'the primary has no table to publish');
  if (!(await publicationExists(primary))) {
    const idents = await identsOf(primary, tables);
    await primary.unsafe(
      `create publication ${quoteIdent(PUBLICATION)} for table ${idents.join(', ')}
         with (publish_via_partition_root = true)`,
    );
    return tables;
  }
  const [{ viaRoot }] = await primary`
    select pubviaroot as "viaRoot" from pg_catalog.pg_publication where pubname = ${PUBLICATION}`;
  if (!viaRoot) {
    await primary.unsafe(
      `alter publication ${quoteIdent(PUBLICATION)} set (publish_via_partition_root = true)`,
    );
  }
  const wanted = new Set(tables);
  const surplus = (await publishedTables(primary)).filter((t) => !wanted.has(t));
  if (surplus.length > 0) {
    const idents = await identsOf(primary, surplus);
    await primary.unsafe(
      `alter publication ${quoteIdent(PUBLICATION)} drop table ${idents.join(', ')}`,
    );
  }
  return addMissingTables(primary, tables);
}

async function addMissingTables(primary, tables) {
  const listed = new Set(await publishedTables(primary));
  const missing = tables.filter((t) => !listed.has(t));
  if (missing.length === 0) return [];
  const idents = await identsOf(primary, missing);
  await primary.unsafe(
    `alter publication ${quoteIdent(PUBLICATION)} add table ${idents.join(', ')}`,
  );
  return missing;
}

/** Step "tables" of a sync: the listed tables missing from the publication, added. */
export async function syncTables(primary) {
  await assertPublishable(primary);
  return addMissingTables(primary, await standbyTables(primary));
}

// ---------- parts ----------

/** The published partitioned parents of the primary, as `[schema, name]`. */
async function publishedParents(primary) {
  const rows = await primary`
    select n.nspname as schema, c.relname as name
      from pg_catalog.pg_publication p
      join pg_catalog.pg_publication_rel pr on pr.prpubid = p.oid
      join pg_catalog.pg_class c on c.oid = pr.prrelid
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
     where p.pubname = ${PUBLICATION} and c.relkind = 'p'
     order by 1, 2`;
  return rows.map((r) => [r.schema, r.name]);
}

/**
 * Every partition, at any depth, of the parents `[schema, name]` in the database of `sql`:
 * `{ name, schema, table, parent, bound, partitionBy, depth, rowSecurity, forceRowSecurity }`.
 */
async function partsOf(sql, parents) {
  if (parents.length === 0) return [];
  const rows = await sql`
    with recursive roots as (
      select c.oid
        from pg_catalog.pg_class c
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
       where (n.nspname, c.relname) in (
               select x ->> 0, x ->> 1
                 from pg_catalog.json_array_elements(${JSON.stringify(parents)}::pg_catalog.text::pg_catalog.json) x)
    ), parts as (
      select i.inhrelid as oid, i.inhparent as parent, 1 as depth
        from pg_catalog.pg_inherits i where i.inhparent in (select oid from roots)
      union all
      select i.inhrelid, i.inhparent, p.depth + 1
        from pg_catalog.pg_inherits i join parts p on i.inhparent = p.oid
    )
    select n.nspname as schema, c.relname as table,
           pn.nspname || '.' || pc.relname as parent,
           pg_catalog.quote_ident(pn.nspname) || '.' || pg_catalog.quote_ident(pc.relname) as "parentIdent",
           pg_catalog.pg_get_expr(c.relpartbound, c.oid) as bound,
           case when c.relkind = 'p' then pg_catalog.pg_get_partkeydef(c.oid) end as "partitionBy",
           p.depth, c.relrowsecurity as "rowSecurity", c.relforcerowsecurity as "forceRowSecurity",
           c.oid::pg_catalog.int8 as oid
      from parts p
      join pg_catalog.pg_class c on c.oid = p.oid
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      join pg_catalog.pg_class pc on pc.oid = p.parent
      join pg_catalog.pg_namespace pn on pn.oid = pc.relnamespace
     where c.relispartition`;
  return rows.map((r) => ({ ...r, name: `${r.schema}.${r.table}`, depth: Number(r.depth) }));
}

const COMMANDS = { r: 'select', a: 'insert', w: 'update', d: 'delete', '*': 'all' };

/** The statements that give a new part the primary part's policies, read from `pg_policy`. */
async function policyStatements(primary, part) {
  const rows = await primary`
    select p.polname as name, p.polpermissive as permissive, p.polcmd as cmd,
           array(select case when r = 0 then 'public' else pg_catalog.quote_ident(a.rolname) end
                   from pg_catalog.unnest(p.polroles) r
                   left join pg_catalog.pg_roles a on a.oid = r) as roles,
           pg_catalog.pg_get_expr(p.polqual, p.polrelid) as using,
           pg_catalog.pg_get_expr(p.polwithcheck, p.polrelid) as check
      from pg_catalog.pg_policy p
     where p.polrelid = ${part.oid}::pg_catalog.oid
     order by p.polname`;
  const target = qualified(part.schema, part.table);
  return rows.map((p) => {
    let text = `create policy ${quoteIdent(p.name)} on ${target} as ${
      p.permissive ? 'permissive' : 'restrictive'
    } for ${COMMANDS[p.cmd] ?? 'all'} to ${p.roles.join(', ')}`;
    if (p.using) text += ` using (${p.using})`;
    if (p.check) text += ` with check (${p.check})`;
    return text;
  });
}

/**
 * Step "parts" of a sync: parts of published parents that the primary has and the standby lacks
 * are made on the standby, with the primary part's row security and policies; parts the standby
 * has and the primary dropped are dropped. Returns `{ created, dropped }` (`schema.table` names).
 */
export async function syncParts(primary, standby) {
  const parents = await publishedParents(primary);
  const [onPrimary, onStandby] = await Promise.all([
    partsOf(primary, parents),
    partsOf(standby, parents),
  ]);
  const standbyNames = new Set(onStandby.map((p) => p.name));
  const primaryNames = new Set(onPrimary.map((p) => p.name));
  const create = onPrimary
    .filter((p) => !standbyNames.has(p.name))
    .sort((a, b) => a.depth - b.depth || byCodePoint(a.name, b.name));
  const drop = onStandby
    .filter((p) => !primaryNames.has(p.name))
    .sort((a, b) => b.depth - a.depth || byCodePoint(a.name, b.name));
  for (const part of create) {
    const statements = [
      `create table ${qualified(part.schema, part.table)} partition of ${part.parentIdent} ${part.bound}${
        part.partitionBy ? ` partition by ${part.partitionBy}` : ''
      }`,
    ];
    if (part.rowSecurity) {
      statements.push(
        `alter table ${qualified(part.schema, part.table)} enable row level security`,
      );
    }
    if (part.forceRowSecurity) {
      statements.push(`alter table ${qualified(part.schema, part.table)} force row level security`);
    }
    statements.push(...(await policyStatements(primary, part)));
    await standby.begin(async (tx) => {
      for (const text of statements) await tx.unsafe(text);
    });
  }
  for (const part of drop) {
    await standby.unsafe(`drop table if exists ${qualified(part.schema, part.table)}`);
  }
  return { created: create.map((p) => p.name), dropped: drop.map((p) => p.name) };
}

// ---------- the subscription ----------

/** True when the subscription of `pairName` exists in the database of `sql`. */
export async function subscriptionExists(sql, pairName) {
  const rows = await sql`
    select 1 from pg_catalog.pg_subscription s
     where s.subname = ${subscriptionName(pairName)}
       and s.subdbid = (select oid from pg_catalog.pg_database where datname = pg_catalog.current_database())`;
  return rows.length > 0;
}

/** `alter subscription … refresh publication with (copy_data = true)`, as the subscription's owner. */
export async function refreshSubscription(replicator, pairName) {
  await replicator
    .unsafe(
      `alter subscription ${quoteIdent(subscriptionName(pairName))} refresh publication with (copy_data = true)`,
    )
    .simple();
}

// ---------- sequences ----------

async function sequenceValues(sql) {
  const rows = await sql`
    select schemaname || '.' || sequencename as name,
           pg_catalog.quote_ident(schemaname) || '.' || pg_catalog.quote_ident(sequencename) as ident,
           last_value::pg_catalog.text as value
      from pg_catalog.pg_sequences
     where schemaname not in ('pg_catalog', 'information_schema')`;
  return new Map(rows.map((r) => [r.name, r]));
}

/**
 * Step "sequences" of a sync: each sequence the primary has used (`last_value` not null, read as a
 * role that may read it) that is further than the standby's is set there with `setval`. A sequence
 * the standby lacks is skipped (the migrations check of `standby:init` and `standby:migrate` keep
 * the two alike). Returns the names it set.
 */
export async function syncSequences(primary, standbyWriter) {
  const [onPrimary, onStandby] = await Promise.all([
    sequenceValues(primary),
    sequenceValues(standbyWriter),
  ]);
  const set = [];
  for (const [name, p] of [...onPrimary].sort((a, b) => byCodePoint(a[0], b[0]))) {
    if (p.value === null) continue;
    const s = onStandby.get(name);
    if (!s) continue;
    if (s.value !== null && BigInt(s.value) >= BigInt(p.value)) continue;
    await standbyWriter`select pg_catalog.setval(${s.ident}::pg_catalog.regclass, ${p.value}::pg_catalog.int8, true)`;
    set.push(name);
  }
  return set;
}

// ---------- one database behind two URLs ----------

/**
 * Refuses unless the connections `standby` (STANDBY_URLS, erp_migrator) and `replicator`
 * (STANDBY_REPLICATOR_URLS) reach one database. The guard and the subscription are read through
 * the replicator while the truncate and the parts go through the standby URL, so two URLs naming
 * two databases would let an empty database pass the guard for a live one (review of TS7AS03).
 * The standby connection holds a transaction advisory lock with a random key; the replicator must
 * see that lock, held by that backend, in its own current database (`pg_locks` is readable by every
 * role).
 */
export async function assertSameDatabase(pairName, standby, replicator) {
  const [k1, k2] = [randomInt(1, 2 ** 31 - 1), randomInt(1, 2 ** 31 - 1)];
  const seen = await standby.begin(async (tx) => {
    await tx`select pg_catalog.pg_advisory_xact_lock(${k1}::pg_catalog.int4, ${k2}::pg_catalog.int4)`;
    const [{ pid }] = await tx`select pg_catalog.pg_backend_pid() as pid`;
    const rows = await replicator`
      select 1 from pg_catalog.pg_locks l
       where l.locktype = 'advisory' and l.granted and l.objsubid = 2
         and l.classid = ${k1}::pg_catalog.int8::pg_catalog.oid
         and l.objid = ${k2}::pg_catalog.int8::pg_catalog.oid
         and l.pid = ${pid}::pg_catalog.int4
         and l.database = (select oid from pg_catalog.pg_database
                            where datname = pg_catalog.current_database())`;
    return rows.length === 1;
  });
  if (!seen) {
    throw new StandbyError(
      'GUARD',
      `the standby URL and the replicator URL of "${pairName}" do not reach the same database; ` +
        'check STANDBY_URLS and STANDBY_REPLICATOR_URLS (nothing was changed)',
    );
  }
}

/**
 * Refuses unless `source` (the pair's entry of STANDBY_SOURCE_URLS, erp_replicator) reaches the
 * database of `primary` (erp_migrator): a beat, a look-up or a slot of another database would be taken
 * for the primary's.
 */
export async function assertSourceIsPrimary(pairName, primary, source) {
  try {
    await assertSameDatabase(pairName, primary, source);
  } catch (e) {
    if (!(e instanceof StandbyError)) throw e;
    throw new StandbyError(
      'GUARD',
      `the entry "${pairName}" of STANDBY_SOURCE_URLS does not reach the primary's database`,
    );
  }
}

// ---------- the whole sync ----------

/**
 * Brings the standby of `pair` in step with its primary (design 2.5). Returns
 * `{ partsCreated, partsDropped, tablesAdded, sequencesSet }`, each a list of `schema.name`.
 * A pair without its publication or subscription is refused (`pnpm standby:init` sets it up).
 * With `skipNotSetUp`, a standby that was never set up (`standby.state.role` is `none` and it has
 * no subscription of the pair: a new standby before its first `standby:init`, which `standby:migrate`
 * migrates first) is left as it is and the result has `skipped: 'not-set-up'` and empty lists
 * (TS7AS10). Every error is a StandbyError with a clean message.
 */
export async function standbySync(
  pair,
  { log = () => {}, clean = standbyCleaner(), skipNotSetUp = false } = {},
) {
  const primary = connectDb(pair.primaryUrl, 'erp-standby-sync');
  const standby = connectDb(pair.standbyUrl, 'erp-standby-sync');
  const replicator = connectDb(pair.replicatorUrl, 'erp-standby-sync');
  try {
    await assertSameDatabase(pair.name, standby, replicator);
    // Parts are dropped on the standby: only on a database that is this pair's standby.
    const [state] = await standby`select role, pair from standby.state where id = 1`;
    if (state?.role !== 'standby' || state?.pair !== pair.name) {
      if (
        skipNotSetUp &&
        (state?.role ?? 'none') === 'none' &&
        !(await subscriptionExists(replicator, pair.name))
      ) {
        log(`standby sync ${pair.name}: not set up yet; pnpm standby:init sets up the copy`);
        return {
          skipped: 'not-set-up',
          partsCreated: [],
          partsDropped: [],
          tablesAdded: [],
          sequencesSet: [],
        };
      }
      throw new StandbyError(
        'NOT_SET_UP',
        `the standby of "${pair.name}" is not this pair's standby (standby.state is ` +
          `${state?.role ?? 'none'}${state?.pair ? ` of "${state.pair}"` : ''}); run pnpm standby:init`,
      );
    }
    if (!(await publicationExists(primary))) {
      throw new StandbyError(
        'NOT_SET_UP',
        `the primary of "${pair.name}" has no publication ${PUBLICATION}; run pnpm standby:init`,
      );
    }
    if (!(await subscriptionExists(replicator, pair.name))) {
      throw new StandbyError(
        'NOT_SET_UP',
        `the standby of "${pair.name}" has no subscription ${subscriptionName(pair.name)}; run pnpm standby:init`,
      );
    }
    const tablesAdded = await syncTables(primary);
    const { created, dropped } = await syncParts(primary, standby);
    if (tablesAdded.length > 0) {
      // A disabled subscription cannot be refreshed; `pnpm standby:resume` refreshes it after
      // enabling it, so the added tables are copied then (TS7AS05).
      const [sub] = await replicator`
        select subenabled as enabled from pg_catalog.pg_subscription
         where subname = ${subscriptionName(pair.name)}
           and subdbid = (select oid from pg_catalog.pg_database where datname = pg_catalog.current_database())`;
      if (sub?.enabled) await refreshSubscription(replicator, pair.name);
      else {
        log(
          `standby sync ${pair.name}: the subscription is disabled; pnpm standby:resume copies the added tables`,
        );
      }
    }
    const sequencesSet = await syncSequences(primary, replicator);
    const result = {
      partsCreated: created,
      partsDropped: dropped,
      tablesAdded,
      sequencesSet,
    };
    log(
      `standby sync ${pair.name}: ${created.length} part(s) created, ${dropped.length} dropped, ` +
        `${tablesAdded.length} table(s) added, ${sequencesSet.length} sequence(s) set`,
    );
    return result;
  } catch (e) {
    throw cleanError(e, clean);
  } finally {
    await Promise.all([closeDb(primary), closeDb(standby), closeDb(replicator)]);
  }
}
