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
// so. Every line goes through the cleaner of the standby's environment (KSB5).
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadStandbyConfig, requireSource } from './config.mjs';
import { connectDb } from './roles.mjs';
import { cleanError, StandbyConfigError, standbyCleaner } from './secrets.mjs';
import { selectPairs } from './setup.mjs';
import { parseStandbyArgs } from './status.mjs';
import { cleanOldPrimary, describeCleanup } from './switch.mjs';

export const CLEANUP_USAGE = 'pnpm standby:cleanup --old-primary <name>';

/**
 * The options of `standby:cleanup`: `{ name }`, or undefined after printing the usage (an unknown
 * option, a missing value, `--names`, or no `--old-primary`).
 */
export function parseCleanupArgs(argv, log = console.error) {
  const parsed = parseStandbyArgs(argv, {
    values: ['--old-primary'],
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
  const name = parsed.values['--old-primary'];
  if (name === undefined) return fail('--old-primary needs the name of a pair');
  if (name.includes(',')) return fail('--old-primary takes one pair name');
  return { name };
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
 * `pnpm standby:cleanup` as a function: 0 when the old primary is clean (now or already), 1 when it
 * is refused or fails, 2 for bad options. A name that is not a pair is refused before any
 * connection. `connect` and `waits` are for tests.
 */
export async function runCleanup({
  argv = [],
  env = process.env,
  log = console.log,
  connect = connectDb,
  waits,
} = {}) {
  const clean = standbyCleaner(env);
  const say = (line) => log(clean(String(line)));
  const options = parseCleanupArgs(argv, say);
  if (!options) return 2;
  try {
    const config = loadStandbyConfig(env);
    const pairs = selectPairs(config);
    const pair = pairs.find((p) => p.name === options.name);
    if (!pair) {
      // The name given is not repeated: a URL pasted there by mistake must not be printed.
      throw new StandbyConfigError(
        `--old-primary names no pair of this environment (the pairs are ${pairs.map((p) => p.name).join(', ')}); nothing was changed`,
      );
    }
    const replicatorUrl = requireSource(pair);
    await standbyCleanup({
      name: pair.name,
      url: pair.primaryUrl,
      replicatorUrl,
      standbyUrl: pair.standbyUrl,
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
