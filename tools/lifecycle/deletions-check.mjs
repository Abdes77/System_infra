// pnpm deletions:check [--url <platform database URL>]: the workspaces that were deleted and stand in
// the platform database again (docs/RUNBOOK.md, "After a restore: deleted workspaces that stand
// again"). It compares the list of finished deletions in the ops store (`deletions/` of
// OPS_S3_BUCKET, which no restore of a database touches) with the database: the one of `--url`, for
// a copy that serves nobody yet, else the one erp_admin of the environment uses. It only reads;
// deleting a workspace again stays with staff, in the admin app.
//
// Prints one line per workspace and the counts. Exit 0 when none stands again, 1 when one does, 2
// when it could not compare. Without OPS_S3_BUCKET it refuses, for an empty local folder would say
// "none"; `--local` reads the local folder on purpose. The URL is never printed.
import { fileURLToPath } from 'node:url';
import { commandEnv, loadDbEnv } from '../../packages/db/src/env.ts';
import { connect } from '../../packages/db/src/migrate.ts';
import { returnedTenants } from '../../packages/server-admin/src/lifecycle/deleted.ts';
import { opsStore } from '../../packages/server-admin/src/lifecycle/ops-store.ts';

const USAGE = 'usage: pnpm deletions:check [--url <platform database URL>] [--local]';

/** The options of the command line; throws on anything else. */
export function readArgs(argv) {
  const out = { url: undefined, local: false };
  const rest = argv.filter((a) => a !== '--');
  for (let i = 0; i < rest.length; i += 1) {
    if (rest[i] === '--local') out.local = true;
    else if (rest[i] === '--url' && rest[i + 1]) out.url = rest[++i];
    else throw new Error(USAGE);
  }
  return out;
}

/** The connection to `url`; an address that is none is said without it. */
function open(url) {
  try {
    return connect(url);
  } catch (error) {
    if (error instanceof TypeError) {
      throw new Error('deletions:check: the URL is not a database URL');
    }
    throw error;
  }
}

/** Runs the tool; answers what `returnedTenants` found. `sql` and `store` are seams of the tests. */
export async function runDeletionsCheck({
  argv = [],
  env = process.env,
  log = console.log,
  sql,
  store,
} = {}) {
  const { url, local } = readArgs(argv);
  if (!store && !local && String(env.OPS_S3_BUCKET ?? '').trim() === '') {
    throw new Error(
      'deletions:check: OPS_S3_BUCKET is not set, so the list of deletions cannot be read (--local reads the local folder)',
    );
  }
  const list = store ?? opsStore();
  if (!list) throw new Error('deletions:check: there is no store to read the list from');
  const target = url ?? loadDbEnv('admin', commandEnv(undefined, env)).platformUrl;
  const db = sql ?? open(target);
  try {
    const runner = { query: async (text, params = []) => [...(await db.unsafe(text, params))] };
    // Also with an empty list the answer is about a database that was reached and holds workspaces.
    await runner.query('select 1 from platform.tenants limit 1');
    const found = await returnedTenants(list, runner);
    for (const t of found.returned) {
      log(`deleted before, stands again: ${t.subdomain} (${t.tenantId}), ${t.status}`);
    }
    if (found.uncertified.length > 0) {
      log(
        `deletions without a certificate in this database: ${found.uncertified.length} (their copy: deletions/<workspace id>/ of the store)`,
      );
    }
    log(
      `deletions on the list: ${found.listed}; workspaces that stand again: ${found.returned.length}`,
    );
    return found;
  } finally {
    if (!sql) await db.end({ timeout: 5 });
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  runDeletionsCheck({ argv: process.argv.slice(2) }).then(
    (found) => process.exit(found.returned.length > 0 ? 1 : 0),
    (error) => {
      // A driver's message may name the host and the user, never the password.
      console.error(String(error?.message || error?.code || 'error'));
      process.exit(2);
    },
  );
}
