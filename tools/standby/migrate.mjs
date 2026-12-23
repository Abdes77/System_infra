// Migrations reach the standby first (docs/design/part-31.md 2.4): logical replication does not copy
// changes of structure, and a primary that has a column its standby lacks stops the copy.
// `pnpm standby:migrate [--all [--parallel <n>]] [--target <t>] [--extra <kind>=<file>]`:
//   - without a standby (STANDBY_URLS unset or empty; an unset CI secret is empty) it is exactly
//     `pnpm db:migrate`: one `migrate()` of @erp/db with the environment and the arguments;
//   - with standbys: (0) a look at every standby, which refuses any database that is not one;
//     (1) each streaming standby is marked; (2) one `migrate()` of the standbys, whose environment
//     `standbyEnv` lays out like the primaries'; (3) the rows the migrations inserted there are
//     deleted, because rows of published tables come only from the primary (seeds.mjs; needs
//     STANDBY_SOURCE_URLS); (4) one `migrate()` of the primaries with the environment as it is, then
//     `standbySync` of every pair (new tables published and copied, parts, sequences; 2.5); (5) the
//     marks are cleared once the standbys caught up. A pair whose standby was never set up (before
//     its first `standby:init`) is migrated, named and otherwise left alone. The generated-migrations
//     phase (docs/design/part-33.md 2.2) is left out on both sides: it makes tables from rows and
//     writes rows that a standby gets by the copy, so no order of the two sides is right yet; a
//     pending type move waits, and `--generated` is refused;
//   - `--all` (docs/design/part-30.md 2.9, TS6BS08; the CI job) also reaches the databases only the
//     registry knows. A standby mirrors a database of the environment, so with standbys it goes to
//     the primaries' run, and a registry database the environment does not name stops everything
//     before the first stage: it would be migrated without its standby (track TS7C). `--database` is
//     refused: one primary alone would skip that order.
// The migrator is `migrate()` itself, given another environment: no second migrator. Any failure
// stops before the next stage, prints a message clean of secrets (KSB5) and exits 1. `pnpm
// db:migrate` refuses while STANDBY_URLS is set (`standbyRefusal`), so this order is not skipped.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadDbEnv, targetFromArgs } from '../../packages/db/src/env.ts';
import {
  extraFilesFromArgs,
  generatedFromArgs,
  migrate,
  migrateFlagsFromArgs,
  standbyRefusal,
} from '../../packages/db/src/migrate.ts';
import { migrationTargets } from '../../packages/db/src/migrate-targets.ts';
import { loadStandbyConfig, StandbyConfigError, standbyEnv } from './config.mjs';
import { cleanError, standbyCleaner } from './secrets.mjs';
import { openSeeds } from './seeds.mjs';
import { standbySync } from './sync.mjs';

/** The registered databases `--all` would migrate that the environment (so no standby) names. */
async function registryIds(env) {
  const { tenantUrls } = loadDbEnv('migrator', env);
  const targets = await migrationTargets(env);
  return targets.filter((t) => t.registered && !Object.hasOwn(tenantUrls, t.id)).map((t) => t.id);
}

/**
 * With `--all` the migrator answers the databases that failed instead of throwing: each is said
 * here and the run stops, as the exit code of `pnpm db:migrate --all` does.
 */
function stopAtFailed(result, say) {
  const failed = result?.failed ?? [];
  for (const { databaseId, message } of failed) {
    say(`standby:migrate: database ${databaseId} failed: ${message}`);
  }
  if (failed.length > 0) throw new Error(`${failed.length} database(s) failed`);
}

/**
 * Migrates the standbys of `env`, then its primaries, then keeps each pair in step. `env` is the
 * environment to read (only the command line passes `process.env`), `argv` the command's arguments
 * (`--all`, `--parallel`, `--target`, `--extra`), `migrateFn` the migrator (`migrate` of @erp/db; tests inject theirs),
 * `seedsFn` the steps for the rows migrations insert (`openSeeds`; tests replace its database work),
 * `registryIdsFn` the registry's databases that `env` does not name (tests inject theirs),
 * `log` receives every line, cleaned. Returns the exit code: 0 when every stage succeeded, else 1.
 */
export async function standbyMigrate({
  env,
  argv = [],
  migrateFn = migrate,
  seedsFn = openSeeds,
  registryIdsFn = registryIds,
  log = console.log,
}) {
  if (!env || typeof env !== 'object') throw new TypeError('standbyMigrate needs an env object');
  const clean = standbyCleaner(env);
  const say = (line) => log(clean(String(line)));
  let stage = 'the arguments';
  let seeds;
  try {
    const target = targetFromArgs(argv);
    const extraFiles = extraFilesFromArgs(argv);
    const generated = generatedFromArgs(argv);
    // `all` and `parallel`, each only when given: without them every call is as before.
    const flags = migrateFlagsFromArgs(argv);
    if (flags.databaseId !== undefined) {
      throw new StandbyConfigError('standby:migrate takes no --database');
    }
    // One condition decides both: db:migrate refuses exactly when there is a standby to migrate.
    if (!standbyRefusal(env)) {
      stage = 'the migration';
      const phase = generated === 'also' ? {} : { generated };
      stopAtFailed(await migrateFn({ env, target, extraFiles, ...phase, ...flags, log: say }), say);
      return 0;
    }
    stage = 'the standby configuration';
    const config = loadStandbyConfig(env);
    if (target !== undefined) {
      // A target names local databases while the standbys mirror the environment's primaries:
      // the standbys and the primaries would not be the same layout.
      throw new StandbyConfigError(
        '--target cannot be combined with STANDBY_URLS: the primaries come from the environment',
      );
    }
    if (generated === 'only') {
      throw new StandbyConfigError(
        '--generated cannot be combined with STANDBY_URLS: a standby does not get generated tables',
      );
    }
    if (flags.all) {
      stage = 'the look at the registry';
      const without = await registryIdsFn(env);
      if (without.length > 0) {
        say(
          `standby:migrate: the registry holds databases without a standby (${without.join(', ')}): ` +
            'STANDBY_URLS covers the databases of the environment only; every registry database ' +
            'needs its own standby first (track TS7C)',
        );
        return 1;
      }
    }
    const names = config.pairs.map((p) => p.name).join(', ');
    stage = 'the look at the standbys';
    seeds = await seedsFn(config.pairs, { log: say, clean });
    stage = 'the mark on the standbys';
    await seeds.mark();
    stage = 'the standbys';
    say(`standby:migrate: migrating the standbys first (${names})`);
    // Neither side runs the generated-migrations phase (see the top of this file).
    const files = { extraFiles, generated: 'skip', log: say };
    const { applied } = await migrateFn({ env: standbyEnv(config), ...files });
    stage = 'the seed rows of the standbys';
    await seeds.purge(applied);
    stage = 'the primaries';
    say('standby:migrate: migrating the primaries');
    stopAtFailed(await migrateFn({ env, target, ...files, ...flags }), say);
    const notSetUp = [];
    for (const pair of config.pairs) {
      stage = `the sync of "${pair.name}"`;
      // A standby before its first `standby:init` is migrated (init needs its migrations) but has
      // no copy to keep in step yet: its sync is skipped, never a reason to stop (TS7AS10).
      const r = await standbySync(pair, { log: say, clean, skipNotSetUp: true });
      if (r?.skipped) notSetUp.push(pair.name);
    }
    stage = 'the end of the run';
    const late = await seeds.finish();
    const notes = [];
    if (late.length > 0) notes.push(`; not caught up yet: ${late.join(', ')}`);
    if (notSetUp.length > 0) {
      notes.push(`; not set up yet: ${notSetUp.join(', ')}, run pnpm standby:init`);
    }
    say(
      `standby:migrate: ok, standbys and primaries migrated ${
        notes.length === 0 ? `and in step (${names})` : `(${names})${notes.join('')}`
      }`,
    );
    return 0;
  } catch (e) {
    const next = seeds?.unfinished() ?? '';
    say(`standby:migrate failed at ${stage}: ${cleanError(e, clean).message}${next}`);
    return 1;
  } finally {
    await seeds?.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exit(await standbyMigrate({ env: process.env, argv: process.argv.slice(2) }));
}
