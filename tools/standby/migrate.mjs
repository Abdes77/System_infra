// Migrations reach the standby first (docs/design/part-31.md 2.4): logical replication does not copy
// changes of structure, and a primary that has a column its standby lacks stops the copy.
// `pnpm standby:migrate [--target <t>] [--extra <kind>=<file>]`:
//   - without a standby (STANDBY_URLS unset or empty; an unset CI secret is empty) it is exactly
//     `pnpm db:migrate`: one `migrate()` of @erp/db with the environment and the arguments;
//   - with standbys: (1) one `migrate()` of the standbys, whose environment `standbyEnv` lays out
//     like the primaries'; (2) one `migrate()` of the primaries with the environment as it is;
//     (3) `standbySync` of every pair (new tables published and copied, parts, sequences; 2.5); a
//     pair whose standby was never set up (before its first `standby:init`) is named and skipped.
// The migrator is `migrate()` itself, given another environment: no second migrator. Any failure
// stops before the next stage, prints a message clean of secrets (KSB5) and exits 1. `pnpm
// db:migrate` refuses while STANDBY_URLS is set (`standbyRefusal`), so this order is not skipped.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { targetFromArgs } from '../../packages/db/src/env.ts';
import { extraFilesFromArgs, migrate, standbyRefusal } from '../../packages/db/src/migrate.ts';
import { loadStandbyConfig, StandbyConfigError, standbyEnv } from './config.mjs';
import { cleanError, standbyCleaner } from './secrets.mjs';
import { standbySync } from './sync.mjs';

/**
 * Migrates the standbys of `env`, then its primaries, then keeps each pair in step. `env` is the
 * environment to read (only the command line passes `process.env`), `argv` the command's arguments
 * (`--target`, `--extra`), `migrateFn` the migrator (`migrate` of @erp/db; tests inject theirs),
 * `log` receives every line, cleaned. Returns the exit code: 0 when every stage succeeded, else 1.
 */
export async function standbyMigrate({ env, argv = [], migrateFn = migrate, log = console.log }) {
  if (!env || typeof env !== 'object') throw new TypeError('standbyMigrate needs an env object');
  const clean = standbyCleaner(env);
  const say = (line) => log(clean(String(line)));
  let stage = 'the arguments';
  try {
    const target = targetFromArgs(argv);
    const extraFiles = extraFilesFromArgs(argv);
    // One condition decides both: db:migrate refuses exactly when there is a standby to migrate.
    if (!standbyRefusal(env)) {
      stage = 'the migration';
      await migrateFn({ env, target, extraFiles, log: say });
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
    const names = config.pairs.map((p) => p.name).join(', ');
    stage = 'the standbys';
    say(`standby:migrate: migrating the standbys first (${names})`);
    await migrateFn({ env: standbyEnv(config), extraFiles, log: say });
    stage = 'the primaries';
    say('standby:migrate: migrating the primaries');
    await migrateFn({ env, target, extraFiles, log: say });
    const notSetUp = [];
    for (const pair of config.pairs) {
      stage = `the sync of "${pair.name}"`;
      // A standby before its first `standby:init` is migrated (init needs its migrations) but has
      // no copy to keep in step yet: its sync is skipped, never a reason to stop (TS7AS10).
      const r = await standbySync(pair, { log: say, clean, skipNotSetUp: true });
      if (r?.skipped) notSetUp.push(pair.name);
    }
    say(
      notSetUp.length === 0
        ? `standby:migrate: ok, standbys and primaries migrated and in step (${names})`
        : `standby:migrate: ok, standbys and primaries migrated (${names}); not set up yet: ${notSetUp.join(', ')}, run pnpm standby:init`,
    );
    return 0;
  } catch (e) {
    say(`standby:migrate failed at ${stage}: ${cleanError(e, clean).message}`);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exit(await standbyMigrate({ env: process.env, argv: process.argv.slice(2) }));
}
