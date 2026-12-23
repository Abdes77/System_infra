// The cleanup of an old primary (docs/design/part-31.md 2.9): `pnpm standby:cleanup --old-primary
// <name>` on a database that came back after a disaster switch. The database is the primary of the
// pair `<name>` in the current environment, which is the old primary before the variables are
// swapped. It must not keep its replication slot (a slot keeps every write-ahead file on its host
// until dropped), must not serve the application roles, and is to be rebuilt as the standby of the
// new primary (`standby:init --rebuild` with the variables swapped) before anyone switches back.
//
// The work is `cleanOldPrimary` of tools/standby/switch.mjs, which a planned switch runs on its old
// primary in stage `open`: the guard (`cleanupDecision`: the pair's standby was opened as its
// primary, and this database became the primary before it did, or was cleaned up already), then the
// fence of stage `fence` (`fenceDatabase`), the publication `erp_standby` dropped and
// `standby.state.role = 'standby'` in one transaction, the application backends ended, and the slot
// `erp_standby_<name>` dropped (only that slot). Repeat-safe: a second run changes nothing and says
// so. Every line goes through the cleaner of the loaded configuration (KSB5).
//
// With `--registry` (or `--region`) the name may be a pair of the registry. After its switch the
// registry's own credentials reach the new primary, so for a pair whose row says `switched` the sides
// change places: the database to clean is the one the standby's credentials reach.
//
// `pnpm standby:cleanup --registry --retire <name> --confirm <name>` gives up the standby of a
// registry database, also one that is lost (it need not answer). On the primary the publication and
// the slot go (a slot nobody reads keeps every write-ahead file until the disk is full) and
// `standby.state.role` is `none`; then the standby's sealed credentials are deleted and its row says
// `retired`. Repeat-safe as well. The database at its host is left to the operator: the row's
// `provider_ref` names it.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { retireStandby } from '../../packages/db/src/standby-registry.ts';
import { requireSource } from './config.mjs';
import {
  commandConfig,
  loadRetirement,
  oldPrimaryRefusal,
  REGISTRY_USAGE,
  takeRegistryArgs,
} from './registry.mjs';
import { closeDb, connectDb } from './roles.mjs';
import { cleanError, StandbyConfigError, StandbyError, standbyCleaner } from './secrets.mjs';
import { selectPairs } from './setup.mjs';
import { parseStandbyArgs } from './status.mjs';
import { cleanOldPrimary, DEFAULT_WAITS, describeCleanup, dropOldSlot } from './switch.mjs';
import { assertSameDatabase, PUBLICATION, publicationExists, quoteIdent } from './sync.mjs';

export const CLEANUP_USAGE = `pnpm standby:cleanup --old-primary <name> ${REGISTRY_USAGE} | --retire <name> --confirm <name> --registry`;

const APP = 'erp-standby-cleanup';

/**
 * The options of `standby:cleanup`: `{ name }`, with `selection` when the registry is asked for and
 * `retire` for `--retire`; or undefined after printing the usage (an unknown option, a missing value,
 * `--names`, neither or both of `--old-primary` and `--retire`, or `--retire` without `--registry` or
 * without a `--confirm` that repeats the name).
 */
export function parseCleanupArgs(argv, log = console.error) {
  const from = takeRegistryArgs(argv, CLEANUP_USAGE, log);
  if (!from) return undefined;
  const parsed = parseStandbyArgs(from.rest, {
    values: ['--old-primary', '--retire', '--confirm'],
    usage: CLEANUP_USAGE,
    log,
  });
  if (!parsed) return undefined;
  const fail = (message) => {
    log(message);
    log(`usage: ${CLEANUP_USAGE}`);
    return undefined;
  };
  if (parsed.names !== undefined) return fail('--names is not an option of standby:cleanup');
  const { registry } = from.selection;
  const selection = registry ? { selection: from.selection } : {};
  const name = parsed.values['--old-primary'];
  const retired = parsed.values['--retire'];
  const confirm = parsed.values['--confirm'];
  if (retired !== undefined) {
    if (name !== undefined) return fail('--old-primary and --retire do not go together');
    if (!registry) return fail('--retire needs --registry: it gives up a standby of the registry');
    if (retired.includes(',')) return fail('--retire takes one pair name');
    if (confirm !== retired) return fail('--retire needs --confirm with the same name');
    return { name: retired, retire: true, ...selection };
  }
  if (name === undefined) return fail('--old-primary needs the name of a pair');
  if (name.includes(',')) return fail('--old-primary takes one pair name');
  if (confirm !== undefined) return fail('--confirm goes with --retire only');
  return { name, ...selection };
}

/**
 * Cleans up the old primary of the pair `name`: `url` reaches it as erp_migrator, `replicatorUrl` as
 * erp_replicator, `standbyUrl` the pair's standby as erp_migrator (see `cleanOldPrimary`). Logs one
 * line and returns the outcome (`result` `cleaned` or `unchanged`). Throws a StandbyError with a
 * clean message when it is refused or fails.
 */
export async function standbyCleanup({
  name,
  url,
  replicatorUrl,
  standbyUrl,
  log = console.log,
  clean = standbyCleaner(),
  connect = connectDb,
  waits = {},
}) {
  try {
    const out = await cleanOldPrimary({ name, url, replicatorUrl, standbyUrl }, { connect, waits });
    log(clean(`standby:cleanup ${name}: ${describeCleanup(name, out)}`));
    return out;
  } catch (e) {
    throw cleanError(e, clean);
  }
}

/**
 * Retires a standby of the registry; `target` is what `loadRetirement` gives. The row is locked for
 * the whole run, so neither a switch nor the watcher changes it meanwhile, and it says `retired` only
 * when nothing of the copy is left on the primary. Logs one line and returns `{ was, publication,
 * slot, credentials }`. Throws a StandbyError with a clean message when it is refused or fails.
 */
export async function standbyRetire(
  { name, databaseId, primaryUrl, sourceUrl, platform, clean },
  { log = console.log, connect = connectDb, waits = {} } = {},
) {
  const label = `the primary of "${name}"`;
  const refuse = (message) => new StandbyError('GUARD', `${message}; nothing was changed`);
  const [registry, primary, replicator] = [platform.url, primaryUrl, sourceUrl].map((url) =>
    connect(url, APP),
  );
  try {
    const out = { publication: 'none', slot: 'none' };
    const { was, credentials } = await retireStandby(registry, databaseId, async (state) => {
      if (state === 'switched') throw refuse(oldPrimaryRefusal(name));
      try {
        await assertSameDatabase(name, primary, replicator);
      } catch (e) {
        if (!(e instanceof StandbyError)) throw e;
        throw refuse(
          `the registry's credentials of ${databaseId} for migrator and replicator do not reach the same database`,
        );
      }
      await primary.begin(async (tx) => {
        const [own] = await tx`select role, pair from standby.state where id = 1 for update`;
        const role = own?.role ?? 'none';
        if (role !== 'none' && (role !== 'primary' || own.pair !== name)) {
          throw refuse(
            `${label} is not this pair's primary (standby.state.role is ${role} of "${own.pair ?? ''}")`,
          );
        }
        if (await publicationExists(tx)) {
          await tx.unsafe(`drop publication ${quoteIdent(PUBLICATION)}`);
          out.publication = 'dropped';
        }
        await tx`
          update standby.state set role = 'none', pair = null, changed_at = now()
           where id = 1 and role <> 'none'`;
      });
      const { slotMs } = { ...DEFAULT_WAITS, ...waits };
      out.slot = await dropOldSlot(replicator, name, label, slotMs, { givenUp: true });
    });
    const changed = was !== 'retired' || credentials > 0 || Object.values(out).includes('dropped');
    log(
      clean(
        `standby:cleanup ${name}: ${
          changed
            ? `the standby is retired: publication ${out.publication}, slot ${out.slot}, ${credentials} sealed credential(s) deleted (it was ${was}). Its database is still at its host, as provider_ref of platform.database_standbys says; "${name}" has no standby now`
            : 'the standby was retired already; nothing changed'
        }`,
      ),
    );
    return { was, credentials, ...out };
  } catch (e) {
    throw cleanError(e, clean);
  } finally {
    await Promise.all([registry, primary, replicator].map((sql) => closeDb(sql)));
  }
}

/**
 * `pnpm standby:cleanup` as a function: 0 when the old primary is clean (now or already) or the
 * standby is retired, 1 when it is refused or fails, 2 for bad options. A name that is not a pair is
 * refused before any connection to one. `connect`, `waits` and `load` (for `commandConfig`) are for
 * tests.
 */
export async function runCleanup({
  argv = [],
  env = process.env,
  log = console.log,
  connect = connectDb,
  waits,
  load = commandConfig,
} = {}) {
  let clean = standbyCleaner(env);
  const say = (line) => log(clean(String(line)));
  const options = parseCleanupArgs(argv, say);
  if (!options) return 2;
  try {
    if (options.retire) {
      const { region } = options.selection;
      const target = await loadRetirement(env, options.name, { region, connect });
      clean = target.clean;
      await standbyRetire(target, { log: say, connect, waits });
      return 0;
    }
    const config = await load(env, { ...options.selection, purpose: 'rebuild' });
    clean = config.clean;
    const pairs = selectPairs(config);
    const pair = pairs.find((p) => p.name === options.name);
    if (!pair) {
      // The name given is not repeated: a URL pasted there by mistake must not be printed.
      throw new StandbyConfigError(
        `--old-primary names no pair of this environment${options.selection ? ' or the registry' : ''} (the pairs are ${pairs.map((p) => p.name).join(', ')}); nothing was changed`,
      );
    }
    const replicatorUrl = requireSource(pair);
    // The databases themselves still decide (`cleanupDecision`): a wrong row cleans nothing.
    const swapped = pair.registered && pair.state === 'switched';
    await standbyCleanup({
      name: pair.name,
      url: swapped ? pair.standbyUrl : pair.primaryUrl,
      replicatorUrl: swapped ? pair.replicatorUrl : replicatorUrl,
      standbyUrl: swapped ? pair.primaryUrl : pair.standbyUrl,
      log: say,
      clean,
      connect,
      waits,
    });
    return 0;
  } catch (e) {
    say(`standby:cleanup refused: ${cleanError(e, clean).message}`);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exit(await runCleanup({ argv: process.argv.slice(2) }));
}
