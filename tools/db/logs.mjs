// pnpm db:logs status [--tenant <uuid>] [--target dev|test|split|e2e|perf]
// pnpm db:logs switch [--target dev|test|split|e2e|perf]
// Where the tenant databases stand in the switch of the audit log to the dated tables
// (docs/design/part-11.md 2.3, 2.4 and 3.1; track T11A), and the switch itself on demand. `status`
// reads only: per tenant database its flag `logs`, then per tenant the switch wrote for, or with
// rows still in the old table, the rows the switch copied and deleted, those whose twin differs
// (`mismatched`) and those left. `switch` runs the engine of the online step `1150_logs_switch`
// (packages/db/src/logs-switch.ts) on every active tenant, as the migrator; it keeps no state, so
// a stopped run is simply started again. Every statement lives in that file; this one names no
// table of the log. Both reach the databases of the registry too (TS6BS09): `status` leaves out one
// without a URL that no tenant names, `switch` starts nothing while one in use has none. `switch`
// leaves out a tenant that is being moved to another database, with a line, and holds the tenant's
// lock against a move while it writes it (packages/db/src/move-guard.ts); a run whose lock was lost
// with its connection stops before the next batch. Exits 0 on success, 1 with the reason on a bad
// command line, any error or a tenant left out (the others are still switched).
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { targetFromArgs } from '../../packages/db/src/env.ts';
import {
  commandLogsSwitchOptions,
  listLogsTenants,
  logsSwitchStatus,
  switchLogs,
} from '../../packages/db/src/logs-switch.ts';
import { migratorDatabaseIds, registryEnv } from '../../packages/db/src/migrate-targets.ts';
import { refuseTypedUrls } from '../../packages/db/src/url-scrub.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const USAGE =
  'usage: pnpm db:logs status [--tenant <uuid>] [--target <t>] | pnpm db:logs switch [--target <t>]';

/**
 * Reads the command line: `{ command, tenantId, target }`. Throws with the reason on an unknown
 * command or option, or a malformed tenant id.
 */
export function parseLogsArgs(argv) {
  refuseTypedUrls(argv, USAGE);
  const { values, positionals } = parseArgs({
    args: argv,
    options: { target: { type: 'string' }, tenant: { type: 'string' } },
    allowPositionals: true,
    strict: true,
  });
  const target = targetFromArgs(argv);
  const [command, ...rest] = positionals;
  if (command !== 'status' && command !== 'switch') {
    throw new Error(command ? `unknown command "${command}"; ${USAGE}` : USAGE);
  }
  if (rest.length > 0) throw new Error(`unexpected argument "${rest[0]}"; ${USAGE}`);
  if (command === 'switch') {
    if (values.tenant !== undefined) throw new Error('switch takes no --tenant');
    return { command, tenantId: undefined, target };
  }
  if (values.tenant === undefined) return { command, tenantId: undefined, target };
  if (!UUID.test(values.tenant)) throw new Error(`"${values.tenant}" is not a tenant id`);
  return { command, tenantId: values.tenant.toLowerCase(), target };
}

/** The lines of `status`: per database its flag, its tenants with something to show, a summary. */
export function formatLogsStatus(databases) {
  const lines = [];
  for (const d of databases) {
    if (!d.reached) {
      lines.push(
        `database ${d.databaseId}: not reached by this target, ${d.quiet} tenant(s) not read`,
      );
      continue;
    }
    const since = d.since ? ` since ${new Date(d.since).toISOString()}` : '';
    lines.push(`database ${d.databaseId}: logs ${d.flag ?? 'not set (legacy)'}${since}`);
    for (const t of d.tenants) {
      lines.push(
        `tenant ${t.tenantId} (${t.status}): copied ${t.copied}, deleted ${t.deleted}, mismatched ${t.mismatched}, old rows ${t.old}`,
      );
    }
    lines.push(
      `database ${d.databaseId}: ${d.tenants.length} tenant(s) shown, ${d.quiet} with nothing to switch`,
    );
  }
  return lines;
}

/** The last line of `switch`. */
export function formatSwitch(r) {
  const flipped =
    r.flipped.length > 0 ? `flag set to v2 on ${r.flipped.join(', ')}` : 'no flag changed';
  return [
    `logs switch: ${flipped}; waited ${Math.round(r.waitedMs / 1000)} s; ${r.tenants.length} tenant(s): copied ${r.copied}, deleted ${r.deleted}, mismatched ${r.mismatched}`,
  ];
}

/**
 * Runs the command; resolves to its exit code. `io` takes the lines, and in `lockMs` how long to try
 * for a tenant's lock (tests); `env` the process env.
 */
export async function main(argv, io = {}, env = process.env) {
  const out = io.out ?? ((line) => console.log(line));
  const err = io.err ?? ((line) => console.error(line));
  try {
    const args = parseLogsArgs(argv);
    const vars = registryEnv(args.target, env);
    const moving = [];
    let lines;
    if (args.command === 'status') {
      const tenants = await listLogsTenants(vars, args.tenantId);
      if (args.tenantId !== undefined && tenants.length === 0) {
        throw new Error(`tenant ${args.tenantId} does not exist`);
      }
      lines = formatLogsStatus(await logsSwitchStatus(tenants, vars));
    } else {
      const databases = await migratorDatabaseIds(vars);
      const options = commandLogsSwitchOptions(vars, out, (id) => moving.push(id), io.lockMs);
      lines = formatSwitch(await switchLogs({ ...options, databases }));
    }
    for (const line of lines) out(line);
    if (moving.length > 0) {
      throw new Error(`${moving.length} tenant(s) skipped while they are being moved`);
    }
    return 0;
  } catch (e) {
    err(`db:logs: ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exit(await main(process.argv.slice(2)));
}
