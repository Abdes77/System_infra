// pnpm db:parts [--target dev|test|split|e2e|perf|rehearsal|jobs] [--from YYYY-MM-DD]
//               [--retry-archive <database id>:<part>]
// Keeps the parts of the dated tables (docs/design/part-11.md 2.5, 4.1; track T11A; T11AS02a):
// runs the owner run `maintainDatedPartsOn` once on every tenant database of the target, those in
// use that only the registry knows too (`ownerTargets`, TS6BS09), on a direct connection of the
// migrator (the owner of the parts), and prints what it did, one line per part. The same run follows the files of every `pnpm db:migrate`; this command is the
// owner's daily schedule between releases. `--from` also creates the months (and
// the days that are kept) from that day (UTC) on. Exits 0 on success, 1 with the reason on a bad
// command line or any error of a database (the other databases are still called); a database of
// the registry without a migrator credential that opens is such an error.
// After the parts of every database it finishes the archive runs of old audit months
// (`finishArchiveRuns`, T11FS09): the month the lifecycle tick copied into retained files is
// dropped when those hold exactly its rows, with one line per run; a refusal leaves the part as it
// is and makes the command exit 1 at its end, so the schedule shows it. A run whose database a tenant
// is moving from or to waits, and the next command looks again. Before it drops a month it
// looks for the month's files in the ops store: OPS_S3_BUCKET (with OPS_S3_REGION and the AWS key,
// as the admin app has them), or locally the folder OPS_DIR. With neither set, or when the store does
// not answer, the month stays copied, the line says why and the command exits 1; the parts are made
// all the same. A folder nobody named is never looked in: files would seem to be missing that
// lie elsewhere. The store's code is loaded only when a copied month has files. A copied month of a
// database the command does not visit (no migrator URL here, and unknown to the registry or out of
// use there) stays; one line per run says so. Once staff found and fixed the cause,
// `--retry-archive <database id>:<part>` only puts that failed run back to `queued`: the next ticks
// copy the month again and the next `pnpm db:parts` drops it.
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import {
  finishArchiveRuns,
  retryArchiveRun,
  unreachedArchiveRuns,
} from '../../packages/db/src/archive-drop.ts';
import {
  DatedPartsError,
  formatDatedPartAction,
  maintainDatedPartsOn,
} from '../../packages/db/src/dated-parts.ts';
import { loadDbEnv, targetFromArgs } from '../../packages/db/src/env.ts';
import { connect } from '../../packages/db/src/migrate.ts';
import {
  codeSuffix,
  ownerTargets,
  registryEnv,
  TARGET_PROBLEMS,
} from '../../packages/db/src/migrate-targets.ts';
import { refuseTypedUrls } from '../../packages/db/src/url-scrub.ts';

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const ARCHIVE_RUN = /^([^:\s]+):(tenant_time\.[a-z0-9_]{1,63})$/;
const USAGE =
  'usage: pnpm db:parts [--target <t>] [--from YYYY-MM-DD | --retry-archive <database id>:<part>]';

/**
 * Reads the command line: `{ target, from, retry }` (`from` a Date at 00:00 UTC, `retry` the
 * `{ databaseId, part }` of `--retry-archive`; undefined when not given).
 */
export function parsePartsArgs(argv) {
  // `--retry-archive` takes a value with ":"; a password stands before an "@" only.
  refuseTypedUrls(
    argv.filter((arg) => /@|:\/\//.test(arg)),
    USAGE,
  );
  const { values, positionals } = parseArgs({
    args: argv,
    options: {
      target: { type: 'string' },
      from: { type: 'string' },
      'retry-archive': { type: 'string' },
    },
    allowPositionals: true,
    strict: true,
  });
  if (positionals.length > 0) throw new Error(`unexpected argument "${positionals[0]}"; ${USAGE}`);
  const target = targetFromArgs(argv);
  const asked = values['retry-archive'];
  if (asked !== undefined) {
    const run = ARCHIVE_RUN.exec(asked);
    if (!run) {
      throw new Error(
        `--retry-archive "${asked}" is not <database id>:tenant_time.<name>; ${USAGE}`,
      );
    }
    if (values.from !== undefined) throw new Error(`--retry-archive takes no --from; ${USAGE}`);
    return { target, from: undefined, retry: { databaseId: run[1], part: run[2] } };
  }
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

const WAITS = {
  deletion: 'waits for a deletion',
  move: 'waits for the move of a tenant from or to this database',
  lock: 'waits for a lock',
  other_run: 'waits for another run',
};

/** The settings that name an ops store, one of which the drop of a month needs. */
const STORES = ['OPS_S3_BUCKET', 'OPS_DIR'];

/** The look for the files of a month in the ops store the environment names; null without one. */
function lookInStore() {
  if (!STORES.some((name) => (process.env[name] ?? '').trim())) return null;
  return async (month, query) => {
    const { archiveLook } = await import(
      '../../packages/server-admin/src/lifecycle/archive-look.ts'
    );
    return archiveLook()(month, query);
  };
}

/** What is said of a copied month whose database the command does not visit. */
const UNREACHED = 'stays copied, not dropped: no migrator URL of this database here';

/** The line of one archive run: `database <id>: archive <part>: dropped <rows> rows`. */
export function formatArchiveRun(run) {
  const head = `database ${run.databaseId}: archive ${run.part}:`;
  switch (run.outcome) {
    case 'dropped':
      return `${head} dropped ${run.rows} rows`;
    case 'refused':
      return `${head} refused ${run.code}${run.detail ? ` (${run.detail})` : ''}`;
    case 'waits':
      return `${head} ${WAITS[run.for]}`;
    case 'unseen':
      return run.why === 'no_store'
        ? `${head} not dropped: no ops store here to look for its files in (set OPS_S3_BUCKET)`
        : `${head} not dropped: its files could not be looked for (${run.message})`;
    default:
      return `${head} ${run.message}`;
  }
}

/** `--retry-archive`: puts one failed run back to `queued`; resolves to the exit code. */
async function retryArchive(env, retry, out, err) {
  const head = `database ${retry.databaseId}: archive ${retry.part}:`;
  if (await retryArchiveRun({ env, ...retry })) {
    out(`${head} queued again`);
    return 0;
  }
  err(`db:parts: ${head} no failed run`);
  return 1;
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

const messageOf = (e) => (e instanceof Error ? e.message : String(e));

/**
 * Why the owner run of a database failed. With the URL of the registry (`sealed`) the driver's own
 * message is left out: it can name the host.
 */
function failureOf(e, sealed) {
  if (sealed && !(e instanceof DatedPartsError)) return `the owner run failed${codeSuffix(e)}`;
  const detail = e && typeof e === 'object' && 'detail' in e && e.detail ? ` (${e.detail})` : '';
  return `${messageOf(e)}${detail}`;
}

/**
 * Runs the command; resolves to its exit code. `io` takes the lines, and `look` in place of the look
 * in the ops store that the process's settings name; `env` the process env.
 */
export async function main(argv, io = {}, env = process.env) {
  const out = io.out ?? ((line) => console.log(line));
  const err = io.err ?? ((line) => console.error(line));
  let args;
  let dbEnv;
  let urls;
  try {
    args = parsePartsArgs(argv);
    dbEnv = registryEnv(args.target, env);
    urls = loadDbEnv('migrator', dbEnv).tenantUrls;
    if (args.retry) return await retryArchive(dbEnv, args.retry, out, err);
  } catch (e) {
    err(`db:parts: ${messageOf(e)}`);
    return 1;
  }
  let code = 0;
  let targets;
  try {
    targets = await ownerTargets(dbEnv);
  } catch (e) {
    // The parts of the databases the environment names need no platform database.
    err(`db:parts: ${messageOf(e)}`);
    code = 1;
    targets = Object.entries(urls).map(([id, url]) => ({ id, url }));
  }
  for (const { id: databaseId, url, problem } of targets) {
    if (url === null) {
      err(`db:parts: database ${databaseId}: ${TARGET_PROBLEMS[problem]}`);
      code = 1;
      continue;
    }
    try {
      for (const line of formatActions(databaseId, await maintainAsMigrator(url, args.from))) {
        out(line);
      }
    } catch (e) {
      const sealed = !Object.hasOwn(urls, databaseId);
      err(`db:parts: database ${databaseId}: ${failureOf(e, sealed)}`);
      code = 1;
    }
  }
  try {
    const look = io.look === undefined ? lookInStore() : io.look;
    for (const run of await finishArchiveRuns({ env: dbEnv, look })) {
      const failed = ['refused', 'unseen', 'error'].includes(run.outcome);
      if (failed) code = 1;
      (failed ? err : out)(failed ? `db:parts: ${formatArchiveRun(run)}` : formatArchiveRun(run));
    }
    for (const { databaseId, part } of await unreachedArchiveRuns(dbEnv)) {
      out(`database ${databaseId}: archive ${part}: ${UNREACHED}`);
    }
  } catch (e) {
    err(`db:parts: archive runs: ${messageOf(e)}`);
    code = 1;
  }
  return code;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exit(await main(process.argv.slice(2)));
}
