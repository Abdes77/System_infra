// pnpm db:ops-reach --state | --check [--target dev|test|split|e2e|perf|rehearsal|...]
// Which login role does the background work of the staff side in each tenant database (track T12H,
// packages/db/src/ops-reach.ts). Reads only, as the migrator, and never prints a URL.
// `--state`: a line `<target> <database id>: A` (or `: B`) for each tenant database; exits 0.
// `--check`: the same lines, then each difference between `erp_ops` and `erp_admin`, why `erp_ops` is
//   no safe role, each default privilege another role planted, and each table on which `erp_ops`
//   holds a right while none of its policies names it or PUBLIC. A platform database of its own is
//   checked against the fixed list of functions. Exits 1 on any of them, and in state A.
// Exits 1 with the reason on a bad command line or an error of a database.
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { commandEnv, loadDbEnv, targetFromArgs } from '../../packages/db/src/env.ts';
import { connect, reachStates, targetName } from '../../packages/db/src/migrate.ts';
import {
  formatReachDifference,
  plantedDefaults,
  reachDifference,
  tablesWithoutPolicy,
} from '../../packages/db/src/ops-reach.ts';
import { unsafeRoleReason } from '../../packages/db/src/role-safety.ts';

const USAGE = 'usage: pnpm db:ops-reach --state | --check [--target <t>]';

/** Reads the command line: `{ command: 'state' | 'check', target }`; throws with the reason. */
export function parseOpsReachArgs(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    options: {
      target: { type: 'string' },
      state: { type: 'boolean' },
      check: { type: 'boolean' },
    },
    allowPositionals: true,
    strict: true,
  });
  if (positionals.length > 0) throw new Error(`unexpected argument "${positionals[0]}"; ${USAGE}`);
  if (Boolean(values.state) === Boolean(values.check)) throw new Error(USAGE);
  return { command: values.check ? 'check' : 'state', target: targetFromArgs(argv) };
}

/** What `--check` says of the database of `sql`, one line each; empty when nothing is wrong. */
export async function checkLines(sql) {
  const differences = await reachDifference(sql);
  const lines = differences.map(formatReachDifference);
  // The check of a role reads one that does not exist as `superuser`: the line above says what is.
  const missing = differences.some((d) => d.kind === 'role' && d.object === 'erp_ops');
  const reason = missing ? null : await unsafeRoleReason(sql, 'erp_ops', 'ops');
  if (reason) lines.push(`erp_ops is not a safe role (${reason})`);
  lines.push(...(await plantedDefaults(sql)));
  for (const table of await tablesWithoutPolicy(sql)) {
    lines.push(`erp_ops holds a right on table ${table}, and no policy names it or PUBLIC`);
  }
  return lines;
}

/** Runs the command; resolves to its exit code. `io` takes the lines; `env` the process env. */
export async function main(argv, io = {}, env = process.env) {
  const out = io.out ?? ((line) => console.log(line));
  const err = io.err ?? ((line) => console.error(line));
  try {
    const { command, target } = parseOpsReachArgs(argv);
    const { platformUrl, tenantUrls } = loadDbEnv('migrator', commandEnv(target, env));
    const name = targetName(target, env);
    const states = await reachStates(name, tenantUrls);
    for (const { line } of states) out(line);
    if (command === 'state') return 0;

    let code = states.every(({ state }) => state === 'B') ? 0 : 1;
    const places = Object.entries(tenantUrls);
    if (!Object.values(tenantUrls).includes(platformUrl)) places.push(['platform', platformUrl]);
    for (const [id, url] of places) {
      const sql = connect(url);
      try {
        for (const line of await checkLines(sql)) {
          out(`${name} ${id}: ${line}`);
          code = 1;
        }
      } finally {
        await sql.end({ timeout: 5 });
      }
    }
    return code;
  } catch (e) {
    err(`db:ops-reach: ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exit(await main(process.argv.slice(2)));
}
