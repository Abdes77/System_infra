// pnpm finder:import: brings a release of the open data into the catalogue of places, or removes the
// files of the releases nobody can go back to (autobuild/SPEC.md Q39.202). A person runs it, or the
// monthly workflow. It never puts a release in use and never asks a question.
//
// It signs in with `FINDER_IMPORT_DATABASE_URL`, as the role `erp_finder_import`, which may note a
// release and nothing else (migration 3902); on a hosted run there is no other way. Only for a database
// of this machine it takes the owner of the tables, with the settings of `pnpm db:migrate`. It writes
// the files with the key of `FINDER_S3_*` (store.mjs), once the bucket has refused that key a tenant's
// file. What it prints holds no address and no key: of an error that carries a code only the code is
// told, because the driver's message can name the host. Names of the release go through names.mjs.
//
// Exit code: 0 done, 1 refused or failed, 2 usage.
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { commandEnv, dbTargets, isMigrateTarget, loadDbEnv } from '../../packages/db/src/env.ts';
import { connect, PoolerUrlError } from '../../packages/db/src/migrate.ts';
import { parseUrl } from '../../packages/egress/src/url.ts';
import { isMain } from '../kpi/lib.mjs';
import { cleanReleases, releasesToClean } from './clean.mjs';
import { OPEN_COUNTRIES, runImport } from './import.mjs';
import { FinderBusyError } from './lock.mjs';
import { cleanName } from './names.mjs';
import { latestRelease, openRelease } from './release.mjs';
import { readRemovals } from './removals.mjs';
import { openFinderStore } from './store.mjs';

/** @typedef {import('./import.mjs').ImportReport} ImportReport */
/** @typedef {import('./release.mjs').Report} ReleaseReport */
/** @typedef {Parameters<typeof runImport>[0]} ImportOptions */
/**
 * What a test puts in the place of the network, of the bucket, of the database and of the release.
 * @typedef {{
 *   connect?: typeof connect,
 *   get?: Parameters<typeof latestRelease>[0],
 *   client?: { send(command: unknown): Promise<unknown> },
 *   store?: ImportOptions['store'],
 *   open?: ImportOptions['open'],
 *   onPoint?: ImportOptions['onPoint'],
 *   openCountries?: string[],
 *   workDir?: string,
 * }} Seams
 */

export const USAGE = `usage:
pnpm finder:import --release <r | latest> [--countries SE,FI,...] [--if-new] [--source <folder>] [--report <file>] [--dry-run] [--target <local set>]
pnpm finder:import --clean [--dry-run] [--target <local set>]`;

const OPTIONS = /** @type {const} */ ({
  release: { type: 'string' },
  countries: { type: 'string' },
  'if-new': { type: 'boolean' },
  source: { type: 'string' },
  report: { type: 'string' },
  clean: { type: 'boolean' },
  'dry-run': { type: 'boolean' },
  target: { type: 'string' },
});
const OF_CLEAN = ['clean', 'dry-run', 'target'];
const RELEASE = /^20\d\d-\d\d-\d\d\.\d{1,3}$/;

/** Takes up to 12 GB while a release is read; always the same, so that a killed run is tidied up. */
const WORK_DIR = '.tmp/finder-import';
const BROKEN_SHOWN = 20;
/** Of a line that is no name: an error, or what a release says while it is read. */
const LINE_LENGTH = 500;

const ADDRESS = 'FINDER_IMPORT_DATABASE_URL';
const OWNERS_ADDRESS = 'MIGRATOR_PLATFORM_DATABASE_URL';
const IMPORT_ROLE = 'erp_finder_import';

const LOCKED = 'the release is in use, or was and may be again; it is not imported anew';
/** What `finder_catalogue_put` (migration 3902) refuses by name, in words. */
const REFUSED = {
  CATALOGUE_LOCKED: LOCKED,
  CATALOGUE_TOO_LARGE:
    'what the import notes of the release is larger than the database takes (CATALOGUE_TOO_LARGE)',
  TOO_MANY_CATALOGUES:
    'the database holds as many releases as it takes, and this one is new (TOO_MANY_CATALOGUES)',
};

const refuse = (what) => {
  throw new Error(what);
};

const isFolder = (path) => existsSync(path) && statSync(path).isDirectory();

/** The options, or in `wrong` what is wrong with them. */
function parse(argv, openCountries) {
  let values;
  try {
    ({ values } = parseArgs({
      args: argv,
      strict: true,
      allowPositionals: false,
      options: OPTIONS,
    }));
  } catch (error) {
    return { wrong: String(error?.message).split('\n')[0] };
  }
  const { release, source, report, target } = values;
  const clean = values.clean === true;
  const wrong = (what) => ({ wrong: what });
  if (clean) {
    const other = Object.keys(values).find((name) => !OF_CLEAN.includes(name));
    if (other) return wrong(`--${other} does not go with --clean`);
  } else if (release === undefined) return wrong('--release or --clean is needed');
  else if (release !== 'latest' && !RELEASE.test(release))
    return wrong('--release is a name such as 2026-12-17.0, or latest');

  const countries = values.countries?.split(',') ?? openCountries;
  const closed = countries.find((country) => !openCountries.includes(country));
  if (closed !== undefined)
    return wrong(`--countries: "${closed}" is none of ${openCountries.join(',')}`);
  if (new Set(countries).size < countries.length) return wrong('--countries names one twice');
  if (source !== undefined) {
    if (!isFolder(source)) return wrong('--source is not a folder');
    // The newest name in the bucket says nothing about what lies in a folder.
    if (release === 'latest') return wrong('--source needs the name of its release, not latest');
  }
  // Told now and not after hours of importing.
  if (report !== undefined && (!report || isFolder(report) || !isFolder(dirname(resolve(report)))))
    return wrong('--report is not a file in a folder that is there');
  if (target !== undefined && !isMigrateTarget(target))
    return wrong(`--target is one of ${dbTargets.join(', ')}`);
  return {
    clean,
    release,
    countries,
    source,
    report,
    target,
    ifNew: values['if-new'] === true,
    dryRun: values['dry-run'] === true,
  };
}

// ---------- what is said ----------

const cleanLine = (text) => cleanName(text, LINE_LENGTH);

/** Why something failed, in one line that names no address. */
function reasonOf(error) {
  const message = String(error?.message ?? 'unknown error').split('\n')[0];
  if (Object.hasOwn(REFUSED, message)) return REFUSED[message];
  // P0001: raised by name in our own functions.
  if (error?.code === 'P0001' && /^[A-Z_]+$/.test(message)) return message;
  const code = error?.code ?? error?.cause?.code;
  if (code !== undefined) return `failed with ${code}`;
  return cleanLine(message);
}

const number = (n) => n.toLocaleString('en-US');
const sum = (list) => list.reduce((all, n) => all + n, 0);
/** The first `names` columns are texts, the others figures. */
const table = (head, rows, names = 1) =>
  [head, head.map((_, i) => (i < names ? '---' : '---:')), ...rows]
    .map((cells) => `| ${cells.join(' | ')} |`)
    .join('\n');

/**
 * The lines and tables on what was read of each country, with what was sent of it when it was.
 * @param {Record<string, { read: ReleaseReport, uploaded?: number, skipped?: number }>} countries
 */
function readReport(countries) {
  const all = Object.entries(countries);
  const reads = all.map(([, { read }]) => read);
  const sent = all.every(([, country]) => country.uploaded !== undefined);
  const reasons = Object.keys(reads[0]?.dropped ?? {});
  const dropped = (read) => sum(Object.values(read.dropped));

  const attention = [];
  const unmapped = [];
  for (const [country, { read }] of all) {
    if (read.kept === 0) attention.push(`ATTENTION: ${country} has no place in this release`);
    for (const [name, rows] of Object.entries(read.unknownDatasets))
      attention.push(
        `ATTENTION: ${country}: the dataset ${cleanName(name)} is unknown, rows left out: ${number(rows)}`,
      );
    for (const [name, rows] of Object.entries(read.otherLicences))
      attention.push(
        `ATTENTION: ${country}: not the licence on the list (${cleanName(name)}), rows left out: ${number(rows)}`,
      );
    for (const [name, places] of Object.entries(read.unmapped))
      unmapped.push([country, cleanName(name), number(places)]);
  }

  const parts = [
    attention.join('\n\n'),
    '## Countries',
    table(
      ['Country', 'Rows', 'Kept', 'Dropped', ...(sent ? ['Files uploaded', 'Files skipped'] : [])],
      [
        ...all.map(([country, { read, uploaded, skipped }]) => [
          country,
          ...[read.rows, read.kept, dropped(read)].map(number),
          ...(sent ? [number(uploaded), number(skipped)] : []),
        ]),
        [
          'All',
          number(sum(reads.map((read) => read.rows))),
          number(sum(reads.map((read) => read.kept))),
          number(sum(reads.map(dropped))),
          ...(sent
            ? ['uploaded', 'skipped'].map((what) => number(sum(all.map(([, c]) => c[what]))))
            : []),
        ],
      ],
    ),
    '## Dropped, by reason',
    table(
      ['Country', ...reasons],
      [
        ...all.map(([country, { read }]) => [
          country,
          ...reasons.map((reason) => number(read.dropped[reason])),
        ]),
        ['All', ...reasons.map((reason) => number(sum(reads.map((r) => r.dropped[reason]))))],
      ],
    ),
    '## Categories not mapped',
    unmapped.length === 0
      ? 'None.'
      : `The most frequent of each country.\n\n${table(['Country', 'Category', 'Places'], unmapped, 2)}`,
  ];
  return parts.filter(Boolean);
}

/** @param {ImportReport} report */
function importReport({ release, countries, missing, broken }) {
  const state = [];
  if (missing.length > 0) {
    state.push(`importing: ${missing.join(', ')} missing; not ready`);
    for (const country of missing) state.push(`ATTENTION: ${country} is not finished`);
  } else if (broken.length > 0) {
    state.push('importing: files are not in the store as they were written; not ready');
    for (const { country, key, found } of broken.slice(0, BROKEN_SHOWN))
      state.push(`ATTENTION: ${country}: ${key.split('/').at(-1)} is ${found}`);
    if (broken.length > BROKEN_SHOWN)
      state.push(`ATTENTION: ${number(broken.length - BROKEN_SHOWN)} more files`);
  } else state.push('ready: it can be put in use');
  return [`# Catalogue ${release}`, ...state, ...readReport(countries)].join('\n\n');
}

function failedReport({ release, countries, finished, why }) {
  return [
    `# Catalogue ${release}`,
    `ATTENTION: the import failed: ${why}`,
    ...countries
      .filter((country) => !finished.includes(country))
      .map((country) => `ATTENTION: ${country} did not finish`),
    finished.length > 0 ? `Finished: ${finished.join(', ')}.` : '',
    'The same command goes on from here.',
  ]
    .filter(Boolean)
    .join('\n\n');
}

// ---------- what is done ----------

const OF_THIS_MACHINE =
  /^(localhost\.?|127\.[\d.]+|0\.0\.0\.0|\[::1?\]|\[::ffff:(0|7f[\da-f]{2}):[\da-f]{1,4}\]|\/.*)$/i;

/**
 * The one spelling of a host: `127.1`, `0`, `2130706433` and `::ffff:7f00:1` are this machine too. An
 * empty one, as `?host=:5432` gives, is what the driver opens as localhost.
 */
function spelt(host) {
  if (host === '') return 'localhost';
  const address = `http://${host.includes(':') ? `[${host}]` : host}`;
  return (host.startsWith('/') ? null : parseUrl(address)?.hostname) ?? host;
}

const isPooler = (name) => refuse(`${name} is the address of a pooler; the direct one is needed`);

/**
 * Of the servers the driver would try, whether one is on this machine and whether one is elsewhere. The
 * driver itself is asked, which opens nothing before the first statement: a host comes from `?host=`,
 * else from the address, else from `PGHOST` of the process, each may name several, and a path is a socket.
 */
async function serversOf(platformUrl, name) {
  if (!parseUrl(platformUrl)) refuse(`${name} is not a valid address`);
  const sql = openAt(connect, platformUrl, name);
  const hosts = [sql.options.host].flat();
  await sql.end({ timeout: 0 });
  // `connect` looks at the address alone; the lock does not hold through a pooler.
  if (hosts.some((host) => host.includes('-pooler'))) isPooler(name);
  const isHere = (host) => OF_THIS_MACHINE.test(spelt(host));
  return { here: hosts.some(isHere), elsewhere: !hosts.every(isHere) };
}

/**
 * The address of the database, the variable it is from, and the store that belongs to it; `store` is
 * null for a dry run. The owner's address is only looked at for a database of this machine.
 */
async function settings({ target, dryRun }, env, { client, store }) {
  const read = (name) => (env[name] ?? '').trim();
  const bucket = read('FINDER_S3_BUCKET') !== '';
  const production = ['NODE_ENV', 'APP_ENV'].some(
    (name) => read(name).toLowerCase() === 'production',
  );
  // Which release is in use stands in the database. The rows of a local set say nothing about the
  // bucket: by them the files that are in use there could be removed.
  if (target !== undefined && (bucket || production))
    refuse(
      `${bucket ? 'FINDER_S3_BUCKET is set' : 'This is production'}, but --target is a local set: ` +
        `set ${ADDRESS} and leave --target out${bucket ? ', or unset the bucket' : ''}`,
    );
  const own = target === undefined ? read(ADDRESS) : '';
  const missing = `${ADDRESS} is missing: the direct address of ${IMPORT_ROLE}, the only one for a hosted database`;
  if (own === '' && (bucket || production)) refuse(missing);
  const name = own === '' ? OWNERS_ADDRESS : ADDRESS;
  const platformUrl = own || loadDbEnv('migrator', commandEnv(target, env)).platformUrl;
  const { here, elsewhere } = await serversOf(platformUrl, name);
  // The same when the address itself is of this machine. Only a test's stand-in may be beside it.
  if (bucket && here && !client)
    refuse(
      `FINDER_S3_BUCKET is set, but ${name} is an address of this machine: ` +
        'set the one of the hosted database, or unset the bucket',
    );
  // And the other way round: a hosted database would call files ready that lie on this machine.
  if (!dryRun && !bucket && elsewhere)
    refuse('FINDER_S3_BUCKET is missing, and the database is not a local one');
  if (own === '' && elsewhere) refuse(missing);
  return { platformUrl, name, store: dryRun ? null : (store ?? openFinderStore(env, { client })) };
}

function openAt(open, platformUrl, name) {
  try {
    return open(platformUrl);
  } catch (error) {
    if (error instanceof PoolerUrlError) isPooler(name);
    throw error;
  }
}

/** Who signed in, and what of it the import must not have. A role without its line has every power. */
const WHO = `
  select session_user::text as name,
         array_remove(array[
           case when r.rolsuper then 'it is a superuser' end,
           case when r.rolbypassrls then 'it has BYPASSRLS' end,
           case when r.rolcreaterole then 'it has CREATEROLE' end,
           case when r.rolcreatedb then 'it has CREATEDB' end,
           case when r.rolreplication then 'it has REPLICATION' end,
           case when exists (select from pg_auth_members m where m.member = r.oid)
                then 'it is a member of another role' end,
           case when exists (
                  select from pg_class c join pg_namespace n on n.oid = c.relnamespace
                   where n.nspname = 'platform' and c.relname = 'tenants'
                     and has_any_column_privilege(r.oid, c.oid, 'select'))
                then 'it may read the list of tenants' end
         ], null) as powers
    from pg_roles r
   where r.rolname = session_user`;

/**
 * Throws unless the connection is that of the role of the import, with no power it must not have.
 * @param {import('postgres').Sql} sql
 * @param {string} [role] another one only in a test
 */
export async function checkRole(sql, role = IMPORT_ROLE) {
  const [who] = await sql.unsafe(WHO);
  // The owner's address put there by mistake would work, with all its rights.
  if (who?.name !== role)
    refuse(`${ADDRESS} signs in as another role than ${IMPORT_ROLE}; nothing was done`);
  if (who.powers.length > 0)
    refuse(
      `${ADDRESS} signs in as ${IMPORT_ROLE}, but that can do more than import: ` +
        `${who.powers.join(', ')}; nothing was done`,
    );
}

/** The connection; not that of a pooler, and with `ADDRESS` only of the role that is meant. */
async function signIn({ platformUrl, name }, open) {
  const sql = openAt(open, platformUrl, name);
  if (name !== ADDRESS) return sql;
  try {
    await checkRole(sql);
    return sql;
  } catch (error) {
    await sql.end({ timeout: 5 });
    throw error;
  }
}

/** Reads and counts, in a folder of its own, because it holds no lock. */
async function countOnly({ release, countries, source, removed, log, open, workDir }) {
  mkdirSync(workDir, { recursive: true });
  const folder = mkdtempSync(join(workDir, 'dry-run-'));
  try {
    const opened = await open({ release, source, countries, workDir: folder, removed, log });
    try {
      const read = {};
      for (const country of countries) read[country] = { read: await opened.report(country) };
      return read;
    } finally {
      opened.close();
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

async function importOnce({ wanted, sql, store, log, error, seams }) {
  const { countries, source, ifNew, dryRun } = wanted;
  const { open = openRelease, openCountries = OPEN_COUNTRIES, workDir = WORK_DIR } = seams;
  const release = wanted.release === 'latest' ? await latestRelease(seams.get) : wanted.release;
  const [row] = await sql.unsafe(
    `select state, cleaned_at is not null as cleaned
       from platform.finder_catalogues where release = $1`,
    [release],
  );
  if (ifNew && ['ready', 'active', 'old'].includes(row?.state)) {
    log(
      row.cleaned
        ? `${release} is not new: it was imported before and its files were removed; nothing done`
        : `${release} is not new: it is ${row.state}; nothing done`,
    );
    return 0;
  }
  if (!row?.cleaned && ['active', 'old'].includes(row?.state)) refuse(LOCKED);

  const progress = (line) => log(cleanLine(line));
  if (dryRun) {
    const removed = await readRemovals((text) => sql.unsafe(text));
    const read = await countOnly({
      release,
      countries,
      source,
      removed,
      log: progress,
      open,
      workDir,
    });
    log(
      [`# Catalogue ${release}`, 'dry run: nothing was written', ...readReport(read)].join('\n\n'),
    );
    return 0;
  }

  /** Prints the report and writes the file that is wanted; false when that failed. */
  const tell = (report) => {
    log(report);
    if (wanted.report === undefined) return true;
    try {
      writeFileSync(wanted.report, `${report}\n`);
      return true;
    } catch (failed) {
      error(`finder:import: the report was not written: ${reasonOf(failed)}`);
      return false;
    }
  };
  let begun = false;
  const finished = [];
  let result;
  try {
    result = await runImport({
      release,
      source,
      countries,
      openCountries,
      store,
      sql,
      workDir,
      log: progress,
      open,
      onPoint: async (point, country) => {
        if (point === 'row') begun = true;
        if (point === 'country-after') finished.push(country);
        await seams.onPoint?.(point, country);
      },
    });
  } catch (failed) {
    // Before that it was refused and nothing was done, so there is nothing to report on.
    if (begun) tell(failedReport({ release, countries, finished, why: reasonOf(failed) }));
    throw failed;
  }
  const told = tell(importReport(result.report));
  return told && result.report.broken.length === 0 ? 0 : 1;
}

async function clean({ dryRun, sql, store, log }) {
  if (!dryRun) {
    const cleaned = await cleanReleases({ sql, store, log });
    if (cleaned.length === 0) log('no release to remove');
    return 0;
  }
  const found = await releasesToClean(sql);
  for (const { release, state, marked, files } of found)
    log(
      marked
        ? `${release}: marked before; would remove what is left of its files`
        : `${release} (${state}): would remove its files, ${files} of them in complete countries`,
    );
  if (found.length === 0) log('no release to remove');
  log('dry run: nothing was removed');
  return 0;
}

/**
 * Runs the command and gives its exit code; it never throws.
 *
 * @param {{
 *   argv: string[],
 *   env?: Record<string, string | undefined>,
 *   log?: (line: string) => void,
 *   error?: (line: string) => void,
 *   seams?: Seams,
 * }} options `env`: every setting is read from it, none from `process.env` besides
 * @returns {Promise<0 | 1 | 2>}
 */
export async function placesImport({
  argv,
  env = process.env,
  log = (line) => console.log(line),
  error = (line) => console.error(line),
  seams = {},
}) {
  const wanted = parse(argv, seams.openCountries ?? OPEN_COUNTRIES);
  if ('wrong' in wanted) {
    error(`finder:import: ${cleanLine(wanted.wrong)}`);
    error(USAGE);
    return 2;
  }
  let sql;
  try {
    const { store, ...address } = await settings(wanted, env, seams);
    sql = await signIn(address, seams.connect ?? connect);
    return wanted.clean
      ? await clean({ dryRun: wanted.dryRun, sql, store, log })
      : await importOnce({ wanted, sql, store, log, error, seams });
  } catch (failed) {
    error(
      failed instanceof FinderBusyError
        ? 'another import or clean is running'
        : `finder:import: ${reasonOf(failed)}`,
    );
    return 1;
  } finally {
    await sql?.end({ timeout: 5 });
  }
}

if (isMain(import.meta.url)) process.exitCode = await placesImport({ argv: process.argv.slice(2) });
