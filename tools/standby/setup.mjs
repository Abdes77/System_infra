// Setting up a standby (docs/design/part-31.md 2.9): `pnpm standby:init [--names a,b] [--rebuild]`
// turns an empty, migrated database into a fenced standby that streams its primary by logical
// replication. In this order, per pair:
//   1. roles (`checkPairRoles`, design 2.3) and the publishable tables (KSB4), for every pair first;
//   2. the standby's applied migrations include every one of the primary's (`meta.schema_migrations`),
//      and the same role holds the staff rights on both sides (`assertPairStates` of
//      tools/db/ops-reach.mjs: the record of it is not copied, so a pair made unlike stays so), for
//      every pair first too;
//   3. the standby URL and the replicator URL reach one database (`assertSameDatabase`); the guard: the standby's `standby.state.role` is `none` and it holds no row in
//      `platform.tenants` nor in any table of schema `tenant` (counted as erp_replicator, which
//      bypasses row security; erp_migrator would count no tenant row), or `--rebuild` on a database
//      whose role is `standby`. A refused database is left exactly as it was. A standby that has its
//      subscription already is left unchanged (without `--rebuild`);
//   4. with `--rebuild`, the old subscription is dropped (and its slot on the primary when reachable);
//   5. on the standby, in one transaction that re-reads its role: role `standby` with the pair name,
//      the fence of fence.mjs (`revoke connect … from public` and every other holder, `grant connect` to
//      erp_migrator, erp_replicator and erp_backup; no application role may connect after it), and
//      every published table truncated (migrations seed some rows, which would collide with the copy),
//      and the change feed, which is not copied (what an old primary wrote into it would stay for good);
//      then the application connections still open there are ended, and with any ended the
//      transaction runs again (what such a connection wrote after the first truncate goes too); in it
//      erp_replicator also loses `EXECUTE` on standby.beat() there (`stopBeats`);
//   6. on the primary: role `primary`, `grant execute on function standby.beat() to erp_replicator`;
//   7. the publication `erp_standby` made or completed on the primary as erp_migrator;
//   8. parts mirrored; the subscription `erp_standby_<name>` made on the standby as erp_replicator
//      (`copy_data`, `run_as_owner`, `disable_on_error`, its own slot name, connection
//      STANDBY_SOURCE_URLS[name]), enabled once its slot is seen in the primary's database; then a
//      wait, printing progress, until every table is copied
//      (`pg_subscription_rel.srsubstate = 'r'`); then the sequences (`syncSequences`).
// Every message goes through the cleaner of the standby's environment (KSB5).
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkOptions } from '../backup/args.mjs';
import { assertPairStates } from '../db/ops-reach.mjs';
import { loadStandbyConfig, requireSource, StandbyConfigError } from './config.mjs';
import { endApplicationBackends, fenceDatabase, stopBeats } from './fence.mjs';
import { waitFor } from './pg-local.mjs';
import { checkPairRoles, closeDb, connectDb, StandbyRoleError } from './roles.mjs';
import { cleanError, StandbyError, shownArg, standbyCleaner } from './secrets.mjs';
import {
  assertPublishable,
  assertSameDatabase,
  ensurePublication,
  quoteIdent,
  quoteLiteral,
  subscriptionExists,
  subscriptionName,
  syncParts,
  syncSequences,
} from './sync.mjs';
import { STANDBY_EMPTIED, standbyTables } from './tables.mjs';

/** How long `init` waits for the first copy; a copy still running then goes on, and init waits again. */
export const DEFAULT_INIT_TIMEOUT_MS = 6 * 60 * 60 * 1000;
/** How long dropping the old subscription is retried while the primary's sender lets go of its slot. */
const DROP_TIMEOUT_MS = 30_000;

/** The pairs of `config` named by `names` (all when none), in the configuration's order. */
export function selectPairs(config, names) {
  if (config.pairs.length === 0) {
    throw new StandbyConfigError('no standby is configured (STANDBY_URLS is empty)');
  }
  if (!names || names.length === 0) return config.pairs;
  const known = new Set(config.pairs.map((p) => p.name));
  for (const name of names) {
    if (!known.has(name)) {
      throw new StandbyConfigError(
        `--names holds a name that is not a pair (the pairs are ${[...known].join(', ')})`,
      );
    }
  }
  return config.pairs.filter((p) => names.includes(p.name));
}

// ---------- checks before any change ----------

async function appliedMigrations(sql) {
  const rows = await sql`select kind, name, checksum from meta.schema_migrations`;
  return new Map(rows.map((r) => [`${r.kind}/${r.name}`, r.checksum]));
}

/** Refuses when the standby lacks a migration of the primary or applied one with another checksum. */
async function assertMigrations(pair, primary, standby) {
  const [onPrimary, onStandby] = await Promise.all([
    appliedMigrations(primary),
    appliedMigrations(standby),
  ]);
  const missing = [];
  const changed = [];
  for (const [key, checksum] of onPrimary) {
    if (!onStandby.has(key)) missing.push(key);
    else if (onStandby.get(key) !== checksum) changed.push(key);
  }
  if (missing.length === 0 && changed.length === 0) return;
  const parts = [];
  if (missing.length > 0) {
    parts.push(
      `it lacks ${missing.length} migration(s) of the primary: ${missing.sort().join(', ')}`,
    );
  }
  if (changed.length > 0) parts.push(`it applied other versions of: ${changed.sort().join(', ')}`);
  throw new StandbyError(
    'MIGRATIONS',
    `the standby of "${pair.name}" is not migrated like its primary: ${parts.join('; ')}. ` +
      'Migrate the standby first (pnpm standby:migrate)',
  );
}

/**
 * The tables of `platform.tenants` and schema `tenant` that hold a row: what makes a database a live
 * one. `tx` is a transaction as erp_replicator with `row_security = off`. Empty without the tables.
 */
export async function tenantTablesWithRows(tx) {
  const tables = await tx`
    select pg_catalog.quote_ident(n.nspname) || '.' || pg_catalog.quote_ident(c.relname) as ident,
           n.nspname || '.' || c.relname as name
      from pg_catalog.pg_class c
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
     where c.relkind in ('r', 'p') and not c.relispartition
       and (n.nspname = 'tenant' or (n.nspname = 'platform' and c.relname = 'tenants'))
     order by 2`;
  const withRows = [];
  // In batches, so one statement never names hundreds of tables.
  for (let i = 0; i < tables.length; i += 50) {
    const batch = tables.slice(i, i + 50);
    const rows = await tx.unsafe(
      batch
        .map(
          (t) => `select ${quoteLiteral(t.name)} as name where exists (select 1 from ${t.ident})`,
        )
        .join(' union all '),
    );
    withRows.push(...rows.map((r) => r.name));
  }
  return withRows;
}

/**
 * What the guard reads on the standby, as erp_replicator with row security off (an error if the
 * role cannot bypass it, never a silent zero): the role and pair of `standby.state`, whether the
 * pair's subscription exists, and the tables of `platform.tenants` and schema `tenant` that hold
 * a row.
 */
export async function readGuard(replicator, pairName) {
  return replicator.begin('isolation level repeatable read read only', async (tx) => {
    await tx`set local row_security = off`;
    const [state] = await tx`select role, pair from standby.state where id = 1`;
    return {
      role: state?.role ?? 'none',
      pair: state?.pair ?? null,
      subscribed: await subscriptionExists(tx, pairName),
      withRows: await tenantTablesWithRows(tx),
    };
  });
}

/**
 * The guard's decision: `'set-up'` (an empty database of role none, or `--rebuild` of this pair's
 * standby), `'unchanged'` (this pair's standby with its subscription, no `--rebuild`), or a
 * StandbyError naming why the database is refused. Pure.
 */
export function guardDecision(pairName, guard, { rebuild = false } = {}) {
  const refuse = (message) => new StandbyError('GUARD', `the standby of "${pairName}" ${message}`);
  if (guard.role === 'primary') {
    return refuse('is a primary (standby.state.role is primary); a primary is never overwritten');
  }
  if (guard.role === 'standby') {
    if (guard.pair !== pairName) {
      return refuse(`is the standby of the pair "${guard.pair ?? ''}", not of this pair`);
    }
    if (rebuild) return 'set-up';
    if (guard.subscribed) return 'unchanged';
    return refuse(
      'is a standby without its subscription; run pnpm standby:init --rebuild to copy every row again',
    );
  }
  if (guard.role !== 'none') return refuse(`has the unknown role "${guard.role}"`);
  if (guard.withRows.length > 0) {
    const shown = guard.withRows.slice(0, 5).join(', ');
    const more = guard.withRows.length > 5 ? ` and ${guard.withRows.length - 5} more` : '';
    return refuse(
      `holds data (rows in ${shown}${more}): it looks like a live database, so nothing was changed`,
    );
  }
  if (guard.subscribed) {
    return refuse(
      `has a subscription ${subscriptionName(pairName)} but no standby role; drop it before init`,
    );
  }
  return 'set-up';
}

// ---------- the slot and the old subscription ----------

/**
 * Drops the replication slot `slot` on the primary through the standby's source URL (as
 * erp_replicator, which has REPLICATION), when the slot exists and is not in use. Returns true when
 * no such slot is left.
 */
async function dropSlot(pair, slot, log, clean) {
  const sql = connectDb(pair.sourceUrl, 'erp-standby-init');
  try {
    const rows = await sql`
      select active from pg_catalog.pg_replication_slots where slot_name = ${slot}`;
    if (rows.length === 0) return true;
    if (rows[0].active) {
      log(`standby:init ${pair.name}: the slot ${slot} on the primary is in use; it was left`);
      return false;
    }
    await sql`select pg_catalog.pg_drop_replication_slot(${slot})`;
    log(`standby:init ${pair.name}: dropped the leftover slot ${slot} on the primary`);
    return true;
  } catch (e) {
    log(
      `standby:init ${pair.name}: the slot ${slot} on the primary could not be dropped ` +
        `(${cleanError(e, clean).message}); drop it there with pg_drop_replication_slot('${slot}')`,
    );
    return false;
  } finally {
    await closeDb(sql);
  }
}

/** Drops the pair's subscription on the standby, with its slot on the primary when reachable. */
async function dropSubscription(pair, replicator, log, clean) {
  const name = quoteIdent(subscriptionName(pair.name));
  await replicator.unsafe(`alter subscription ${name} disable`).simple();
  try {
    // The primary's sender may hold the slot a moment after the apply worker stopped.
    await waitFor(
      async () => {
        await replicator.unsafe(`drop subscription ${name}`).simple();
        return true;
      },
      { timeoutMs: DROP_TIMEOUT_MS, intervalMs: 500, label: 'the old subscription to drop' },
    );
    log(`standby:init ${pair.name}: dropped the old subscription and its slot`);
  } catch {
    // The primary is not reachable from the standby: drop the subscription without its slot.
    await replicator.unsafe(`alter subscription ${name} set (slot_name = none)`).simple();
    await replicator.unsafe(`drop subscription ${name}`).simple();
    log(
      `standby:init ${pair.name}: dropped the old subscription; its slot was left on the primary`,
    );
    await dropSlot(pair, subscriptionName(pair.name), log, clean);
  }
}

// ---------- the changes ----------

/**
 * On the standby, in one transaction that re-reads its role first: role `standby` with the pair
 * name, the fence, and every published table emptied, with the change feed of its own earlier time
 * as a primary (`STANDBY_EMPTIED` of tables.mjs).
 */
async function fenceAndEmpty(pair, standby, tables, expectedRole) {
  await standby.begin(async (tx) => {
    const [state] = await tx`select role, pair from standby.state where id = 1 for update`;
    if (!state || state.role !== expectedRole) {
      throw new StandbyError(
        'GUARD',
        `the role of the standby of "${pair.name}" changed while init ran; nothing was changed`,
      );
    }
    await tx`
      update standby.state set role = 'standby', pair = ${pair.name}, changed_at = now()
       where id = 1 and (role <> 'standby' or pair is distinct from ${pair.name})`;
    await fenceDatabase(tx, `the standby of "${pair.name}"`);
    await stopBeats(tx);
    const idents = await tx`
      select pg_catalog.quote_ident(n.nspname) || '.' || pg_catalog.quote_ident(c.relname) as ident
        from pg_catalog.pg_class c
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
       where c.relkind in ('r', 'p')
         and (n.nspname || '.' || c.relname) = any(array(select pg_catalog.json_array_elements_text(${JSON.stringify(tables)}::pg_catalog.text::pg_catalog.json)))`;
    if (idents.length !== tables.length) {
      throw new StandbyError(
        'MIGRATIONS',
        `the standby of "${pair.name}" lacks tables of its primary; migrate it first (pnpm standby:migrate)`,
      );
    }
    // The change feed this database wrote while it was a primary goes too (`STANDBY_EMPTIED`).
    const feed = await tx`
      select pg_catalog.quote_ident(n.nspname) || '.' || pg_catalog.quote_ident(c.relname) as ident
        from pg_catalog.pg_class c
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
       where c.relkind in ('r', 'p')
         and (n.nspname || '.' || c.relname) = any(array(select pg_catalog.json_array_elements_text(${JSON.stringify(STANDBY_EMPTIED)}::pg_catalog.text::pg_catalog.json)))`;
    await truncateAll(
      tx,
      [...idents, ...feed].map((r) => r.ident),
    );
  });
}

/**
 * Empties `idents` in one statement. A table of records refuses TRUNCATE by a trigger, to its owner
 * too (`platform.plan_prices`, migration 4220); what goes here is the standby's own copy, which its
 * primary fills again. So those triggers are off for this statement, in the caller's transaction, and
 * then as they were. Their DELETE and UPDATE triggers are not touched.
 */
async function truncateAll(tx, idents) {
  // tgtype: 32 is TRUNCATE. tgenabled: `O` and `A` fire here, `D` and `R` do not.
  const guards = await tx`
    select i.ident, pg_catalog.quote_ident(t.tgname) as name, t.tgenabled = 'A' as always
      from pg_catalog.json_array_elements_text(${JSON.stringify(idents)}::pg_catalog.text::pg_catalog.json) as i(ident)
      join pg_catalog.pg_trigger t on t.tgrelid = i.ident::pg_catalog.regclass
     where not t.tgisinternal and t.tgtype & 32 <> 0 and t.tgenabled in ('O', 'A')`;
  for (const g of guards) await tx.unsafe(`alter table ${g.ident} disable trigger ${g.name}`);
  await tx.unsafe(`truncate table ${idents.join(', ')}`);
  for (const g of guards) {
    await tx.unsafe(`alter table ${g.ident} enable ${g.always ? 'always ' : ''}trigger ${g.name}`);
  }
}

/**
 * Ends the application connections still open on the fenced standby: the fence refuses new ones
 * only. One of them may have written after the tables were emptied, so then they are emptied again.
 */
async function endOpenConnections(pair, standby, tables) {
  const label = `the standby of "${pair.name}"`;
  let ended;
  try {
    ended = await endApplicationBackends(standby, label);
  } catch (e) {
    throw new StandbyError(
      'FENCE',
      `${e.message}; ${label} is fenced and empty but does not copy yet: end those connections there ` +
        '(or grant pg_signal_backend to erp_migrator there), then run pnpm standby:init --names ' +
        `${pair.name} --rebuild`,
    );
  }
  if (ended > 0) await fenceAndEmpty(pair, standby, tables, 'standby');
  return ended;
}

/** On the primary: role `primary` (unchanged when it is one already) and `EXECUTE` on the beat. */
async function markPrimary(pair, primary) {
  await primary.begin(async (tx) => {
    await tx`
      update standby.state set role = 'primary', pair = ${pair.name}, changed_at = now()
       where id = 1 and (role <> 'primary' or pair is distinct from ${pair.name})`;
    await tx`grant execute on function standby.beat() to erp_replicator`;
  });
}

/**
 * Makes the subscription, first disabled: its slot, which PostgreSQL makes through the source URL,
 * must be in the primary's database before a row is copied. Two entries of STANDBY_SOURCE_URLS that
 * are swapped would otherwise fill a standby with another database's tenants, and nothing would say so.
 * The slot proves it only when it was not there before: `initPair` drops a leftover one through the
 * source URL, so a slot the primary still holds was not seen through that URL (it reaches another
 * server) and would pass for the new one.
 */
async function createSubscription(pair, primary, replicator, clean) {
  const name = subscriptionName(pair.name);
  const wrongSource = (why) =>
    new StandbyError(
      'GUARD',
      `the entry "${pair.name}" of STANDBY_SOURCE_URLS does not reach the primary's ${why}, so nothing ` +
        'was copied; correct it, then run pnpm standby:init --names ' +
        `${pair.name} --rebuild (the standby is fenced and empty)`,
    );
  const leftover = await primary`
    select 1 from pg_catalog.pg_replication_slots where slot_name = ${name}`;
  if (leftover.length > 0) {
    throw wrongSource(`server (the primary holds a slot ${name} that is not there through it)`);
  }
  await replicator
    .unsafe(
      `create subscription ${quoteIdent(name)} connection ${quoteLiteral(pair.sourceUrl)}
         publication ${quoteIdent('erp_standby')}
         with (enabled = false, copy_data = true, run_as_owner = true, disable_on_error = true,
               slot_name = ${quoteLiteral(name)})`,
    )
    .simple();
  const slot = await primary`
    select 1 from pg_catalog.pg_replication_slots
     where slot_name = ${name} and database = pg_catalog.current_database()`;
  if (slot.length === 0) {
    await dropSubscription(pair, replicator, () => {}, clean);
    throw wrongSource('database');
  }
  await replicator.unsafe(`alter subscription ${quoteIdent(name)} enable`).simple();
}

/**
 * Waits until every table of the pair's subscription is copied (`srsubstate = 'r'`), printing
 * progress when it changes. A subscription that an error disabled stops the wait at once.
 */
export async function waitUntilCopied(pair, replicator, { log, timeoutMs }) {
  const name = subscriptionName(pair.name);
  let last = '';
  const outcome = await waitFor(
    async () => {
      const [row] = await replicator`
        select s.subenabled as enabled,
               count(r.srrelid)::pg_catalog.int4 as total,
               count(r.srrelid) filter (where r.srsubstate = 'r')::pg_catalog.int4 as ready
          from pg_catalog.pg_subscription s
          left join pg_catalog.pg_subscription_rel r on r.srsubid = s.oid
         where s.subname = ${name}
           and s.subdbid = (select oid from pg_catalog.pg_database where datname = pg_catalog.current_database())
         group by s.subenabled`;
      if (!row) return { missing: true };
      if (!row.enabled) return { disabled: true };
      const line = `standby:init ${pair.name}: ${row.ready} of ${row.total} tables copied`;
      if (line !== last) {
        last = line;
        log(line);
      }
      return row.total > 0 && row.ready === row.total ? { done: true } : false;
    },
    { timeoutMs, intervalMs: 500, label: `the first copy of "${pair.name}"` },
  ).catch((e) => {
    throw new StandbyError(
      'TIMEOUT',
      `${e.message}; the copy goes on, run pnpm standby:init --names ${pair.name} again to wait for it`,
    );
  });
  if (outcome.missing) {
    throw new StandbyError('SUBSCRIPTION', `the subscription ${name} of "${pair.name}" is gone`);
  }
  if (outcome.disabled) {
    throw new StandbyError(
      'SUBSCRIPTION',
      `the subscription ${name} of "${pair.name}" was disabled by an error (see the standby's log); ` +
        'fix the cause, then run pnpm standby:init --names ' +
        `${pair.name} --rebuild`,
    );
  }
}

// ---------- one pair, all pairs ----------

async function initPair(pair, { rebuild, log, timeoutMs, clean }) {
  const primary = connectDb(pair.primaryUrl, 'erp-standby-init');
  const standby = connectDb(pair.standbyUrl, 'erp-standby-init');
  const replicator = connectDb(pair.replicatorUrl, 'erp-standby-init');
  try {
    const [own] = await primary`select role from standby.state where id = 1`;
    if (own?.role === 'standby') {
      throw new StandbyError(
        'GUARD',
        `the primary of "${pair.name}" is itself a standby (standby.state.role is standby); check the URLs`,
      );
    }
    await assertSameDatabase(pair.name, standby, replicator);
    const guard = await readGuard(replicator, pair.name);
    const decision = guardDecision(pair.name, guard, { rebuild });
    if (decision instanceof Error) throw decision;
    if (decision === 'unchanged') {
      log(`standby:init ${pair.name}: already a standby with its subscription; nothing changed`);
      await waitUntilCopied(pair, replicator, { log, timeoutMs });
      return { name: pair.name, outcome: 'unchanged' };
    }
    if (guard.subscribed) await dropSubscription(pair, replicator, log, clean);
    const tables = await standbyTables(primary);
    await fenceAndEmpty(pair, standby, tables, guard.role);
    log(`standby:init ${pair.name}: standby fenced and ${tables.length} tables emptied`);
    const ended = await endOpenConnections(pair, standby, tables);
    if (ended > 0) {
      log(
        `standby:init ${pair.name}: ${ended} application connection(s) ended on the standby, tables emptied again`,
      );
    }
    await markPrimary(pair, primary);
    const added = await ensurePublication(primary);
    if (added.length > 0) log(`standby:init ${pair.name}: ${added.length} tables published`);
    const parts = await syncParts(primary, standby);
    if (parts.created.length + parts.dropped.length > 0) {
      log(
        `standby:init ${pair.name}: ${parts.created.length} part(s) created, ${parts.dropped.length} dropped`,
      );
    }
    const slot = subscriptionName(pair.name);
    const leftover = await primary`
      select 1 from pg_catalog.pg_replication_slots where slot_name = ${slot}`;
    if (leftover.length > 0 && !(await dropSlot(pair, slot, log, clean))) {
      throw new StandbyError(
        'SLOT',
        `the primary of "${pair.name}" has a replication slot ${slot} in use or unreachable; ` +
          `drop it there with pg_drop_replication_slot('${slot}'), then run init again`,
      );
    }
    await createSubscription(pair, primary, replicator, clean);
    log(`standby:init ${pair.name}: subscription ${slot} created, copying`);
    await waitUntilCopied(pair, replicator, { log, timeoutMs });
    const sequences = await syncSequences(primary, replicator);
    log(
      `standby:init ${pair.name}: every table copied, ${sequences.length} sequence(s) set; the standby streams`,
    );
    return {
      name: pair.name,
      outcome: rebuild && guard.role === 'standby' ? 'rebuilt' : 'created',
    };
  } finally {
    await Promise.all([closeDb(primary), closeDb(standby), closeDb(replicator)]);
  }
}

/**
 * Sets up the standbys of `config` (all pairs, or those of `names`) in design 2.9's order. Roles,
 * sources, publishable tables, migrations and the state of both sides (which role holds the staff
 * rights) are checked for every pair before any pair changes. Returns
 * `[{ name, outcome }]`, outcome `created`, `rebuilt` or `unchanged`. Throws a StandbyError with a
 * clean message.
 */
export async function standbyInit(
  config,
  { names, rebuild = false, log = console.log, timeoutMs = DEFAULT_INIT_TIMEOUT_MS } = {},
) {
  const clean = config.clean ?? standbyCleaner();
  try {
    const pairs = selectPairs(config, names);
    for (const pair of pairs) requireSource(pair);
    const items = [];
    for (const pair of pairs) items.push(...(await checkPairRoles(pair, clean)));
    if (items.length > 0) throw new StandbyRoleError(items);
    for (const pair of pairs) {
      const primary = connectDb(pair.primaryUrl, 'erp-standby-init');
      const standby = connectDb(pair.standbyUrl, 'erp-standby-init');
      try {
        await assertPublishable(primary);
        await assertMigrations(pair, primary, standby);
      } finally {
        await Promise.all([closeDb(primary), closeDb(standby)]);
      }
    }
    await assertPairStates(pairs);
    const out = [];
    for (const pair of pairs) {
      const log2 = (line) => log(clean(line));
      out.push(await initPair(pair, { rebuild, log: log2, timeoutMs, clean }));
    }
    return out;
  } catch (e) {
    if (e instanceof StandbyRoleError) {
      const copy = new StandbyRoleError(e.items.map((i) => clean(i)));
      copy.stack = `${copy.name}: ${copy.message}`;
      throw copy;
    }
    throw cleanError(e, clean);
  }
}

export const INIT_USAGE = 'pnpm standby:init [--names <pair>,<pair>] [--rebuild]';

/** The options of `standby:init`: `{ names, rebuild }`, or undefined after printing the usage. */
export function parseInitArgs(argv, log = console.error) {
  const flags = [];
  let names;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--names' || arg.startsWith('--names=')) {
      const value = arg === '--names' ? argv[++i] : arg.slice('--names='.length);
      if (!value || value.startsWith('--')) {
        log('--names needs a list of pair names');
        log(`usage: ${INIT_USAGE}`);
        return undefined;
      }
      names = value
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    } else {
      flags.push(arg);
    }
  }
  if (!checkOptions(flags.map(shownArg), ['--rebuild'], INIT_USAGE, log)) return undefined;
  return { names, rebuild: flags.includes('--rebuild') };
}

/** `pnpm standby:init`: 0 when every pair streams, 1 on a refusal or failure, 2 for a bad option. */
export async function runInit({ argv = [], env = process.env, log = console.log, timeoutMs } = {}) {
  const clean = standbyCleaner(env);
  const options = parseInitArgs(argv, (line) => log(clean(line)));
  if (!options) return 2;
  try {
    const config = loadStandbyConfig(env);
    await standbyInit(config, { ...options, log, timeoutMs });
    return 0;
  } catch (e) {
    const message = e instanceof StandbyRoleError ? e.message : cleanError(e, clean).message;
    log(`standby:init failed: ${clean(message)}`);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exit(await runInit({ argv: process.argv.slice(2) }));
}
