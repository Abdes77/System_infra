// pnpm feed:reset -- --all [--target dev|test|split|e2e|perf|rehearsal|jobs]
// pnpm feed:reset -- --tenant <uuid> [--target <t>]
// Raises the change feed's epoch (docs/design/part-06.md 2.2, 4.1) of every active tenant or of
// one, after a database restore or a failover: transaction numbers can repeat then, and a raised
// epoch makes every browser drop its cursor and read again. Each tenant is one `commitChange` as
// the migrator (`bumpFeedEpoch`), with its audit row. Without `--target` the databases come from
// the environment (as `pnpm db:migrate`): `tools/rehearse/restore.mjs` runs it that way against
// the restored copy. Prints one line per tenant and a last line `feed:reset <n> tenants`; exits 1
// on a bad command line or when any tenant failed (the others are still raised). A tenant in the
// window of a move to another database (`read_only`, `verifying`, `switching`) is refused and counts
// as failed; one that is only being copied is raised (after a switch to the standby every epoch must
// be), and the move then copies anew. Each tenant is raised under its lock against a move, held for
// that tenant only (packages/db/src/move-guard.ts); when that lock was lost with its connection the
// tenant counts as failed, though its epoch may be raised: raising it again is safe.
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { bumpFeedEpoch } from '../../packages/db/src/change-feed.ts';
import { commandEnv, loadDbEnv, targetFromArgs } from '../../packages/db/src/env.ts';
import { connect } from '../../packages/db/src/migrate.ts';
import { WINDOW_STATES, withToolLocks } from '../../packages/db/src/move-guard.ts';
import { refuseTypedUrls } from '../../packages/db/src/url-scrub.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const USAGE = 'usage: pnpm feed:reset -- --all | --tenant <uuid> [--target <t>]';

/**
 * Reads the command line: `{ all, tenantId, target }`. A lone `--` (pnpm passes it through) is
 * ignored. Throws with the reason on an unknown option, an argument, neither or both of `--all`
 * and `--tenant`, or a malformed tenant id.
 */
export function parseFeedResetArgs(argv) {
  refuseTypedUrls(argv, USAGE);
  const args = argv.filter((a) => a !== '--');
  const { values, positionals } = parseArgs({
    args,
    options: {
      all: { type: 'boolean' },
      tenant: { type: 'string' },
      target: { type: 'string' },
    },
    allowPositionals: true,
    strict: true,
  });
  if (positionals.length > 0) throw new Error(`unexpected argument "${positionals[0]}"; ${USAGE}`);
  const target = targetFromArgs(args);
  const all = values.all === true;
  if (all && values.tenant !== undefined)
    throw new Error(`--all and --tenant exclude each other; ${USAGE}`);
  if (!all && values.tenant === undefined) throw new Error(USAGE);
  if (all) return { all, tenantId: undefined, target };
  if (!UUID.test(values.tenant)) throw new Error(`"${values.tenant}" is not a tenant id`);
  return { all, tenantId: values.tenant.toLowerCase(), target };
}

/** The ids of the active tenants of the platform database: one read-only statement. */
export async function activeTenants(env) {
  const sql = connect(loadDbEnv('migrator', env).platformUrl);
  try {
    const rows = await sql.begin('read only', (q) =>
      q.unsafe(
        `select t.id::text as id from platform.tenants t where t.status = 'active' order by t.id`,
      ),
    );
    return rows.map((r) => String(r.id));
  } finally {
    await sql.end({ timeout: 5 });
  }
}

const reason = (e) => (e instanceof Error ? e.message : String(e));

/**
 * Runs the command; resolves to its exit code. `io` takes the lines, and in `lockMs` how long to try
 * for a tenant's lock (tests); `env` the process env.
 */
export async function main(argv, io = {}, env = process.env) {
  const out = io.out ?? ((line) => console.log(line));
  const err = io.err ?? ((line) => console.error(line));
  let args;
  let vars;
  let tenants;
  try {
    args = parseFeedResetArgs(argv);
    vars = commandEnv(args.target, env);
    tenants = args.all ? await activeTenants(vars) : [args.tenantId];
  } catch (e) {
    err(`feed:reset: ${reason(e)}`);
    return 1;
  }
  let raised = 0;
  let failed = 0;
  const locks = { refusing: WINDOW_STATES, lockMs: io.lockMs };
  await withToolLocks(vars, locks, async (guarded) => {
    for (const id of tenants) {
      try {
        const { refused, result: epoch } = await guarded(id, () => bumpFeedEpoch(id, vars));
        if (refused) {
          err(`tenant ${id}: refused: ${refused.reason}`);
          failed += 1;
          continue;
        }
        out(`tenant ${id}: epoch ${epoch}`);
        raised += 1;
      } catch (e) {
        err(`tenant ${id}: failed: ${reason(e)}`);
        failed += 1;
      }
    }
  });
  out(`feed:reset ${raised} tenants`);
  if (failed > 0) {
    err(`feed:reset: ${failed} tenant(s) failed`);
    return 1;
  }
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exit(await main(process.argv.slice(2)));
}
