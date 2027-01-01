// pnpm db:reporting status [--target dev|test|split|e2e|perf]
// Whether the reporting copies of the tenant databases serve reads now (docs/design/part-32.md
// 2.13, 4.1 "Tools"). Per database id with a reporting variable (`REPORTING_TENANT_DATABASE_URL`
// for `main`, `REPORTING_TENANT_DATABASE_URL_<ID>` for the others) one line:
// `<id> configured=yes usable=<yes|no> lag=<n>s|unknown asOf=<ISO instant> reason=<reason or ->`;
// with none, `no reporting copy is configured`. The state is `reportingState` of packages/db (the
// same check the reads use); no URL is ever printed. Exits 0 in both cases, 1 with the reason on
// a bad command line.
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { commandEnv, loadReportingUrls, targetFromArgs } from '../../packages/db/src/env.ts';
import { reportingState } from '../../packages/db/src/reporting.ts';
import { refuseTypedUrls } from '../../packages/db/src/url-scrub.ts';

const USAGE = 'usage: pnpm db:reporting status [--target <t>]';
export const NONE_CONFIGURED = 'no reporting copy is configured';

/** Reads the command line: `{ command, target }`. Throws with the reason on anything else. */
export function parseReportingArgs(argv) {
  refuseTypedUrls(argv, USAGE);
  const { positionals } = parseArgs({
    args: argv,
    options: { target: { type: 'string' } },
    allowPositionals: true,
    strict: true,
  });
  const target = targetFromArgs(argv);
  const [command, ...rest] = positionals;
  if (command !== 'status') {
    throw new Error(command ? `unknown command "${command}"; ${USAGE}` : USAGE);
  }
  if (rest.length > 0) throw new Error(`unexpected argument "${rest[0]}"; ${USAGE}`);
  return { command, target };
}

/** The `REPORTING_*` variables of `env`, and nothing else. */
export function reportingVariables(env) {
  return Object.fromEntries(Object.entries(env).filter(([name]) => name.startsWith('REPORTING_')));
}

/** The line of one database id and its `reportingState`. */
export function formatState(databaseId, state) {
  const lag =
    typeof state.lagSeconds === 'number' && Number.isFinite(state.lagSeconds)
      ? `${Math.round(state.lagSeconds)}s`
      : 'unknown';
  return [
    databaseId,
    'configured=yes',
    `usable=${state.usable ? 'yes' : 'no'}`,
    `lag=${lag}`,
    `asOf=${state.asOf.toISOString()}`,
    `reason=${state.reason ?? '-'}`,
  ].join(' ');
}

/** The database ids with a reporting variable: `main` first, then the others in order. */
export function configuredIds(env) {
  return Object.keys(loadReportingUrls(env)).sort((a, b) =>
    a === 'main' ? -1 : b === 'main' ? 1 : a.localeCompare(b),
  );
}

/** Runs the command; resolves to its exit code. `io` takes the lines; `env` the process env. */
export async function main(argv, io = {}, env = process.env) {
  const out = io.out ?? ((line) => console.log(line));
  const err = io.err ?? ((line) => console.error(line));
  try {
    const args = parseReportingArgs(argv);
    const vars = { ...commandEnv(args.target, env), ...reportingVariables(env) };
    const ids = configuredIds(vars);
    if (ids.length === 0) {
      out(NONE_CONFIGURED);
      return 0;
    }
    for (const id of ids) out(formatState(id, await reportingState(id, vars)));
    return 0;
  } catch (e) {
    err(`db:reporting: ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exit(await main(process.argv.slice(2)));
}
