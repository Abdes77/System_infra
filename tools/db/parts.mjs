// pnpm db:parts [--target dev|test|split|e2e|perf|rehearsal|jobs] [--from YYYY-MM-DD]
// Keeps the parts of the dated tables (docs/design/part-11.md 2.5, 4.1; track T11A; T11AS02a):
// runs the owner run `maintainDatedPartsOn` once on every tenant database of the target, on a
// direct connection of the migrator (the owner of the parts), and prints what it did, one line
// per part. The same run follows the files of every `pnpm db:migrate`; this command is the
// owner's daily schedule between releases. `--from` also creates the months (and
// the days that are kept) from that day (UTC) on. Exits 0 on success, 1 with the reason on a bad
// command line or any error of a database (the other databases are still called).
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { formatDatedPartAction, maintainDatedPartsOn } from '../../packages/db/src/dated-parts.ts';
import { commandEnv, loadDbEnv, targetFromArgs } from '../../packages/db/src/env.ts';
import { connect } from '../../packages/db/src/migrate.ts';

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const USAGE = 'usage: pnpm db:parts [--target <t>] [--from YYYY-MM-DD]';

/** Reads the command line: `{ target, from }` (`from` a Date at 00:00 UTC, or undefined). */
export function parsePartsArgs(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    options: { target: { type: 'string' }, from: { type: 'string' } },
    allowPositionals: true,
    strict: true,
  });
  if (positionals.length > 0) throw new Error(`unexpected argument "${positionals[0]}"; ${USAGE}`);
  const target = targetFromArgs(argv);
  if (values.from === undefined) return { target, from: undefined };
  const m = DAY.exec(values.from);
  const from = m ? new Date(`${values.from}T00:00:00Z`) : null;
  if (
    !m ||
    !from ||
    Number.isNaN(from.getTime()) ||
    from.toISOString().slice(0, 10) !== values.from
  ) {
    throw new Error(`--from "${values.from}" is not a day YYYY-MM-DD`);
  }
  if (from.getUTCFullYear() < 1970) throw new Error('--from must be 1970-01-01 or later');
  return { target, from };
}

/** The lines of one database: one per action, or that there was nothing to do. */
export function formatActions(databaseId, rows) {
  if (rows.length === 0) return [`database ${databaseId}: nothing to do`];
  return rows.map((r) => `database ${databaseId}: ${formatDatedPartAction(r)}`);
}

/** The owner run on one database, on its own direct connection; resolves to its actions. */
export async function maintainAsMigrator(url, from) {
  const sql = connect(url);
  try {
    return await maintainDatedPartsOn(sql, { from });
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/** Runs the command; resolves to its exit code. `io` takes the lines; `env` the process env. */
export async function main(argv, io = {}, env = process.env) {
  const out = io.out ?? ((line) => console.log(line));
  const err = io.err ?? ((line) => console.error(line));
  let args;
  let urls;
  try {
    args = parsePartsArgs(argv);
    urls = loadDbEnv('migrator', commandEnv(args.target, env)).tenantUrls;
  } catch (e) {
    err(`db:parts: ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  }
  let code = 0;
  for (const [databaseId, url] of Object.entries(urls)) {
    try {
      for (const line of formatActions(databaseId, await maintainAsMigrator(url, args.from))) {
        out(line);
      }
    } catch (e) {
      const detail =
        e && typeof e === 'object' && 'detail' in e && e.detail ? ` (${e.detail})` : '';
      err(
        `db:parts: database ${databaseId}: ${e instanceof Error ? e.message : String(e)}${detail}`,
      );
      code = 1;
    }
  }
  return code;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exit(await main(process.argv.slice(2)));
}
